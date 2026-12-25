//! Making the read tables again from the events, and how days are cut.
use mahalli_store::read_tables;
use serde_json::{Value, json};
use sqlx::PgPool;

use crate::tables::dump;
use crate::world::{World, item, sale, undone};

async fn a_shop(db: PgPool) -> World {
    let world = World::new(db).await;
    let till = world.till().await;
    for body in [
        item("i", 100),
        item("gone", 5),
        json!({ "type": "itemRemoved", "itemId": "gone" }),
        json!({ "type": "stockCounted", "itemId": "i", "qty": 10 }),
        json!({ "type": "customerSaved", "customerId": "c", "name": "c" }),
        sale("s1", &["i", "j"], None),
        sale("s2", &["i"], Some("c")),
        sale("s3", &["i"], None),
        json!({ "type": "refunded", "saleId": "s3" }),
        json!({ "type": "debtPaid", "customerId": "c", "amount": 40 }),
        json!({ "type": "spent", "kind": "k", "amount": 7 }),
        json!({ "type": "supplierBilled", "name": "f", "amount": 70 }),
        json!({ "type": "cashTaken", "tookU": 3, "tookL": 4000, "note": "n", "rate": 89_500 }),
        json!({ "type": "shiftClosed", "countedU": 1, "countedL": 2 }),
    ] {
        world.taken(till, body).await;
    }
    let last = world.taken(till, sale("s4", &["i"], None)).await;
    world.taken(till, undone(&last)).await;
    world
}

#[sqlx::test]
async fn a_rebuild_changes_nothing_when_all_is_well(db: PgPool) {
    let world = a_shop(db).await;
    let before = dump(&world.db).await;
    assert!(
        before.iter().all(|rows| *rows != json!([])),
        "every table has rows"
    );
    read_tables::rebuild(&world.db, world.branch).await.unwrap();
    assert_eq!(dump(&world.db).await, before);
}

#[sqlx::test]
async fn a_rebuild_repairs_a_branch_and_leaves_the_others(db: PgPool) {
    let world = a_shop(db.clone()).await;
    let (first, whole) = (world.branch, dump(&db).await);
    for sql in [
        "update sales set total = 1, refunded = true",
        "delete from sale_lines where n = 1",
        "update items set stock = 99",
        "update customers set balance = 5",
        "delete from day_sales",
        "update day_items set qty = 7",
        "delete from shop_state",
        "insert into items select branch_id, 'x', 99, name, cat, price, cost, min, barcode, stock from items",
    ] {
        sqlx::query(sql).execute(&db).await.unwrap();
    }
    let second = world.next().await;
    let state = "select to_jsonb(s) from shop_state s where branch_id = $1";
    let other: Value = sqlx::query_scalar(state)
        .bind(second.branch)
        .fetch_one(&db)
        .await
        .unwrap();
    assert_eq!(read_tables::branches(&db).await.unwrap(), [first, second.branch]);

    read_tables::rebuild(&db, first).await.unwrap();
    let after: Value = sqlx::query_scalar(state)
        .bind(second.branch)
        .fetch_one(&db)
        .await
        .unwrap();
    assert_eq!(after, other);
    sqlx::query("delete from shop_state where branch_id = $1")
        .bind(second.branch)
        .execute(&db)
        .await
        .unwrap();
    assert_eq!(dump(&db).await, whole);
}

#[sqlx::test]
async fn a_branch_that_is_not_there_cannot_be_rebuilt(db: PgPool) {
    let missing = read_tables::rebuild(&db, uuid::Uuid::new_v4()).await;
    assert!(matches!(missing, Err(mahalli_store::Error::NotFound)));
}

#[sqlx::test]
async fn days_and_hours_are_those_of_the_branch_also_when_the_clock_changes(db: PgPool) {
    let world = World::new(db).await;
    let till = world.till().await;
    // Beirut is 2 hours ahead of UTC, and 3 from the 29th of March 2026 at midnight.
    let sales = [
        ("a", 1_774_646_940_000, "2026-03-27", 23), // 27 March 21:29 UTC
        ("b", 1_774_650_600_000, "2026-03-28", 0),  // 27 March 22:30 UTC
        ("c", 1_774_733_340_000, "2026-03-28", 23), // 28 March 21:29 UTC
        ("d", 1_774_737_000_000, "2026-03-29", 1),  // 28 March 22:30 UTC
        ("e", 1_774_816_200_000, "2026-03-29", 23), // 29 March 20:30 UTC
        ("f", 1_774_819_800_000, "2026-03-30", 0),  // 29 March 21:30 UTC
    ];
    let events: Vec<_> = sales
        .iter()
        .map(|(id, at, ..)| world.event_at(*at, sale(id, &["i"], None)))
        .collect();
    world.send(till, &events).await;
    let kept: Vec<(String, String, i32)> =
        sqlx::query_as("select sale_id, day::text, hour::int from sales order by seq")
            .fetch_all(&world.db)
            .await
            .unwrap();
    let expected = sales.map(|(id, _, day, hour)| (id.to_owned(), day.to_owned(), hour));
    assert_eq!(kept, expected);
    world.assert_adds_up("days").await;
}

#[sqlx::test]
async fn a_day_of_the_largest_sales_still_has_its_sums(db: PgPool) {
    let world = World::new(db).await;
    let till = world.till().await;
    let line = json!({ "itemId": "i", "name": "i", "qty": 1_000_000, "price": 0, "cost": 100_000_000 });
    let events: Vec<_> = (0..200)
        .map(|n| {
            let mut sold = sale(&format!("s{n}"), &[], None);
            sold["lines"] = json!(vec![line.clone(); 500]);
            world.event(sold)
        })
        .collect();
    world.send(till, &events).await;
    assert_eq!(
        world
            .count("select count(*) from sales where branch_id = $1")
            .await,
        200
    );
    world.taken(till, undone(&events[0])).await;
}

/// Large events are read a few at a time.
#[sqlx::test]
async fn a_branch_that_takes_many_parts_to_read_adds_up(db: PgPool) {
    let world = World::new(db).await;
    let till = world.till().await;
    for n in 0..60 {
        let mut sold = sale(&format!("s{n}"), &[], None);
        let line = json!({ "itemId": "i", "name": "\u{1}".repeat(200), "qty": 1, "price": 0, "cost": 0 });
        sold["lines"] = json!(vec![line; 500]);
        world.taken(till, sold).await;
    }
    let edit = world.taken(till, item("i", 100)).await;
    world.taken(till, undone(&edit)).await;
    world.assert_adds_up("large events").await;
}
