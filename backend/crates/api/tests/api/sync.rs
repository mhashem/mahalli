//! `POST /sync`: once, in order, and the same for every till.
use std::time::Instant;

use futures::future::join_all;
use serde_json::{Value, json};
use sqlx::PgPool;

use crate::support::Server;
use crate::till::{Till, event, id, sale};

/// Puts the database back to when each branch had `length` events, as a backup would.
async fn restore(server: &Server, length: i64) {
    for sql in [
        "delete from events where seq > $1",
        "update branches set last_seq = least(last_seq, $1)",
    ] {
        sqlx::query(sql).bind(length).execute(&server.db).await.unwrap();
    }
    for branch in mahalli_store::read_tables::branches(&server.db).await.unwrap() {
        mahalli_store::read_tables::rebuild(&server.db, branch)
            .await
            .unwrap();
    }
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn what_was_sent_comes_back_the_same(db: PgPool) {
    let server = Server::new(db);
    let owner = server.owner("03 000 001").await;
    let mut till = Till::enrol(&server, &owner, &owner.first_branch().await).await;
    let sent = [
        event(
            &server,
            json!({ "type": "itemSaved", "item": { "id": "i1", "name": "خبز 🍞", "cat": "bakery",
                "price": 75, "cost": 60, "min": 5, "barcode": "528" } }),
        ),
        event(
            &server,
            json!({ "type": "stockCounted", "itemId": "i1", "qty": 9 }),
        ),
        sale(&server, 1),
    ];
    let answer = till.sync(&sent).await;
    assert_eq!(answer["accepted"], json!(sent.each_ref().map(id)));
    assert_eq!((&answer["rejected"], &answer["retry"]), (&json!([]), &json!([])));
    assert_eq!((&answer["more"], till.seqs()), (&json!(false), vec![1, 2, 3, 4]));
    assert_eq!(till.log[0]["event"]["type"], "branchOpened");
    let back: Vec<_> = till.log[1..].iter().map(|x| x["event"].clone()).collect();
    assert_eq!(back, sent);
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn a_batch_sent_again_and_from_8_connections_at_once_is_stored_once(db: PgPool) {
    let server = Server::new(db);
    let owner = server.owner("03 000 001").await;
    let mut till = Till::enrol(&server, &owner, &owner.first_branch().await).await;
    let batch: Vec<Value> = (0..40).map(|n| sale(&server, n)).collect();
    let ids: Vec<&Value> = batch.iter().map(id).collect();
    for reply in join_all((0..8).map(|_| till.post(till.body(&batch)))).await {
        assert_eq!((reply.status, &reply.body["accepted"]), (200, &json!(ids)));
    }
    for _ in 0..3 {
        assert_eq!(till.post(till.body(&batch)).await.body["accepted"], json!(ids));
    }
    let twice_in_one_call = [batch[0].clone(), batch[0].clone()];
    till.sync(&twice_in_one_call).await;
    assert_eq!(till.seqs(), (1..=41).collect::<Vec<_>>());
    assert_eq!(json!(till.ids()[1..]), json!(ids));
    assert_eq!(server.count("select count(*) from sales").await, 40);
    assert_eq!(
        server.count("select sum(sales)::bigint from day_sales").await,
        40 * 300
    );
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn tills_that_send_at_once_end_with_the_same_list(db: PgPool) {
    let server = Server::new(db);
    let owner = server.owner("03 000 001").await;
    let branch = owner.first_branch().await;
    let mut tills = [
        Till::enrol(&server, &owner, &branch).await,
        Till::enrol(&server, &owner, &branch).await,
    ];
    let mut sent: [Vec<Value>; 2] = [vec![], vec![]];
    join_all(tills.iter_mut().zip(&mut sent).map(async |(till, sent)| {
        for n in 0..10 {
            let batch: Vec<Value> = (0..7).map(|i| sale(&server, n * 7 + i)).collect();
            till.sync(&batch).await;
            sent.extend(batch.iter().map(|e| id(e).clone()));
        }
    }))
    .await;
    for till in &mut tills {
        till.sync(&[]).await;
    }
    let [a, b] = &tills;
    assert_eq!(a.log, b.log);
    assert_eq!(a.seqs(), (1..=141).collect::<Vec<_>>());
    for own in &sent {
        let kept: Vec<_> = a.ids().into_iter().filter(|x| own.contains(&json!(x))).collect();
        assert_eq!(json!(kept), json!(own), "each till's events stay in their order");
    }
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn a_long_list_comes_down_in_parts(db: PgPool) {
    let server = Server::new(db);
    let owner = server.owner("03 000 001").await;
    let branch = owner.first_branch().await;
    let mut till = Till::enrol(&server, &owner, &branch).await;
    for part in 0..3 {
        let batch: Vec<Value> = (0..500).map(|n| sale(&server, part * 500 + n)).collect();
        till.sync(&batch).await;
    }
    let mut new = Till::enrol(&server, &owner, &branch).await;
    let first = new.sync(&[]).await;
    assert_eq!(
        (first["events"].as_array().unwrap().len(), &first["more"]),
        (1000, &json!(true))
    );
    assert_eq!(new.log, till.log);
    assert_eq!(new.log.len(), 1501);
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn after_a_backup_is_put_back_nothing_is_lost_or_doubled(db: PgPool) {
    let server = Server::new(db);
    let owner = server.owner("03 000 001").await;
    let mut till = Till::enrol(&server, &owner, &owner.first_branch().await).await;
    let mut own: Vec<Value> = (0..10).map(|n| sale(&server, n)).collect();
    till.sync(&own).await;
    restore(&server, 5).await;

    own.push(sale(&server, 10));
    till.post(till.body(&own[10..])).await.refused(409, "log_changed");
    assert_eq!(
        server.count("select count(*) from events").await,
        5,
        "nothing is stored"
    );
    // Another till can make the log as long as before: the number alone does not show it.
    let mut other = Till::enrol(&server, &owner, &owner.first_branch().await).await;
    let theirs: Vec<Value> = (0..20).map(|n| sale(&server, n)).collect();
    other.sync(&theirs).await;
    till.post(till.body(&own[10..])).await.refused(409, "log_changed");
    let mut lying = till.body(&[]);
    lying["afterMark"] = Value::Null;
    till.post(lying).await.refused(409, "log_changed");

    till.log.clear();
    till.sync(&own).await;
    other.sync(&[]).await;
    assert_eq!(till.log, other.log);
    assert_eq!(till.seqs(), (1..=32).collect::<Vec<_>>());
    let mut ids: Vec<_> = till.ids()[1..].iter().map(|x| json!(x).to_string()).collect();
    let mut all: Vec<_> = own.iter().chain(&theirs).map(|e| id(e).to_string()).collect();
    ids.sort();
    all.sort();
    assert_eq!(ids, all);
    assert_eq!(server.count("select count(*) from sales").await, 31);
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn the_same_event_on_the_same_number_after_a_backup_is_still_another_list(db: PgPool) {
    let server = Server::new(db);
    let owner = server.owner("03 000 001").await;
    let branch = owner.first_branch().await;
    let mut till = Till::enrol(&server, &owner, &branch).await;
    let sales: Vec<Value> = (0..3).map(|n| sale(&server, n)).collect();
    till.sync(&sales).await;
    let mut up_to_date = Till::enrol(&server, &owner, &branch).await;
    up_to_date.sync(&[]).await;
    assert_eq!(up_to_date.log, till.log, "every till gets the same marks");

    restore(&server, 1).await;
    let swapped = [&sale(&server, 9), &sales[1], &sales[2]].map(Clone::clone);
    let mut other = Till::enrol(&server, &owner, &branch).await;
    other.sync(&swapped).await;
    // Number 4 is the same sale again, but number 2 is not.
    assert_eq!(other.ids()[3], till.ids()[3]);
    till.post(till.body(&[])).await.refused(409, "log_changed");
    till.log.clear();
    till.sync(&sales).await;
    assert_eq!(till.log.len(), 5);
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn five_hundred_events_are_stored_quickly(db: PgPool) {
    let server = Server::new(db);
    let owner = server.owner("03 000 001").await;
    let mut till = Till::enrol(&server, &owner, &owner.first_branch().await).await;
    let mut took = Vec::new();
    for round in 0..7 {
        let batch: Vec<Value> = (0..500).map(|n| sale(&server, round * 500 + n)).collect();
        let start = Instant::now();
        till.sync(&batch).await;
        took.push(start.elapsed().as_millis());
    }
    println!("sync of 500 sales with 3 lines each, 7 times, in ms: {took:?}");
    took.sort_unstable();
    let limit = if cfg!(debug_assertions) { 2000 } else { 150 };
    assert!(took[3] < limit, "{took:?}");
}

/// Sales as large as the rules allow come down in answers of a few megabytes, whatever their number.
#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn large_events_come_down_in_smaller_parts(db: PgPool) {
    let server = Server::new(db);
    let owner = server.owner("03 000 001").await;
    let branch = owner.first_branch().await;
    let mut till = Till::enrol(&server, &owner, &branch).await;
    let largest = |n: u32| {
        let mut sold = sale(&server, n);
        let line = json!({ "itemId": "i", "name": "\u{1}".repeat(200), "qty": 1, "price": 0, "cost": 0 });
        sold["lines"] = json!(vec![line; 500]);
        for amount in ["total", "paidU", "backU"] {
            sold[amount] = json!(0);
        }
        sold
    };
    for n in 0..6 {
        till.sync(&[largest(n * 2), largest(n * 2 + 1)]).await;
    }
    let mut new = Till::enrol(&server, &owner, &branch).await;
    let first = new.sync(&[]).await;
    assert_eq!(first["more"], true);
    let size = first.to_string().len();
    assert!(
        (1_000_000..5_000_000).contains(&size),
        "{size} bytes in one answer"
    );
    assert_eq!((new.log.len(), new.log == till.log), (13, true));
}
