//! Who may take back what, and what is left after it.
use mahalli_store::sync::{Incoming, Verdict};
use serde_json::json;
use sqlx::PgPool;

use crate::world::{World, is_sale, item, sale, too_early, undone};

fn refused(verdicts: &[Verdict]) -> &str {
    match verdicts {
        [Verdict::Rejected(why)] => why,
        other => panic!("not refused: {other:?}"),
    }
}

#[sqlx::test]
async fn a_till_takes_back_only_what_it_or_a_revoked_one_did(db: PgPool) {
    let world = World::new(db).await;
    let (a, b) = (world.till().await, world.till().await);
    let sold = world.taken(a, sale("s1", &["i"], None)).await;
    let missing = world.event(json!({ "type": "spent", "kind": "", "amount": 1 }));
    let before = world.count("select last_seq from branches where id = $1").await;
    let state = crate::tables::dump(&world.db).await;

    let foreign = world.send(b, &[world.event(undone(&sold))]).await;
    assert_eq!(refused(&foreign), "eventId: made by another device");
    let nothing = world.send(a, &[world.event(undone(&missing))]).await;
    assert_eq!(refused(&nothing), "eventId: no such event");
    assert_eq!(
        world.count("select last_seq from branches where id = $1").await,
        before
    );
    assert_eq!(crate::tables::dump(&world.db).await, state);

    world.revoke(a).await;
    world.taken(b, undone(&sold)).await;
    assert_eq!(
        world
            .count("select count(*) from sales where branch_id = $1")
            .await,
        0
    );
    world.assert_adds_up("after").await;
}

#[sqlx::test]
async fn an_event_of_another_branch_cannot_be_taken_back(db: PgPool) {
    let first = World::new(db).await;
    let sold = first.taken(first.till().await, sale("s1", &["i"], None)).await;
    let second = first.next().await;
    let verdicts = second
        .send(second.till().await, &[second.event(undone(&sold))])
        .await;
    assert_eq!(refused(&verdicts), "eventId: no such event");
}

#[sqlx::test]
async fn the_opening_of_a_branch_stays(db: PgPool) {
    let world = World::new(db).await;
    let till = world.till().await;
    let opened = crate::tables::events(&world.db, world.branch).await.remove(0);
    let verdicts = world.send(till, &[world.event(undone(&opened))]).await;
    assert_eq!(refused(&verdicts), "eventId: the opening of a branch stays");
    let own = world
        .taken(
            till,
            json!({ "type": "branchOpened", "name": "b", "rate": 1, "openU": 0, "openL": 0 }),
        )
        .await;
    let verdicts = world.send(till, &[world.event(undone(&own))]).await;
    assert_eq!(refused(&verdicts), "eventId: the opening of a branch stays");
}

#[sqlx::test]
async fn taking_back_what_must_wait_waits_too(db: PgPool) {
    let world = World::new(db).await;
    let till = world.till().await;
    let early = world.event(sale("s1", &["i"], None));
    let back = world.event(undone(&early));
    let back_again = world.event(undone(&back));
    let fine = world.event(sale("s2", &["i"], None));
    let ok = |e: &mahalli_domain::event::ShopEvent| Incoming {
        id: Some(e.id),
        event: Ok(e.clone()),
    };
    let incoming = vec![too_early(&early), ok(&back), ok(&back_again), ok(&fine)];
    let verdicts = world.send_read(till, incoming).await;
    assert_eq!(
        verdicts,
        [Verdict::Retry, Verdict::Retry, Verdict::Retry, Verdict::Accepted]
    );
    // a day later the same ones are fine
    let verdicts = world.send(till, &[early, back, back_again]).await;
    assert_eq!(
        verdicts,
        [Verdict::Accepted, Verdict::Accepted, Verdict::Accepted]
    );
    assert_eq!(
        world
            .count("select count(*) from sales where branch_id = $1")
            .await,
        1
    );
    world.assert_adds_up("after").await;
}

#[sqlx::test]
async fn what_came_after_an_old_sale_is_worked_out_again(db: PgPool) {
    let world = World::new(db).await;
    let till = world.till().await;
    world.taken(till, item("i", 100)).await;
    world
        .taken(till, json!({ "type": "stockCounted", "itemId": "i", "qty": 10 }))
        .await;
    let mistakes = [
        world.taken(till, sale("s1", &["i", "i"], None)).await,
        world
            .taken(
                till,
                json!({ "type": "customerSaved", "customerId": "c", "name": "c" }),
            )
            .await,
        world.taken(till, sale("s2", &["i"], Some("c"))).await,
        world
            .taken(
                till,
                json!({ "type": "shiftClosed", "countedU": 200, "countedL": 0 }),
            )
            .await,
        world.taken(till, sale("s2", &["i"], Some("c"))).await, // the same sale under another event id
        world
            .taken(till, json!({ "type": "refunded", "saleId": "s2" }))
            .await,
        world.taken(till, item("i", 900)).await,
    ];
    for event in &mistakes {
        world.taken(till, undone(event)).await;
        world.assert_adds_up(&format!("without {event:?}")).await;
        world.taken(till, undone(event)).await;
        world.assert_adds_up("taken back twice").await;
    }
    assert_eq!(
        world.count("select stock from items where branch_id = $1").await,
        10
    );
    assert!(is_sale(&mistakes[0]));
}

/// Each of these alone, between a sale and taking it back, makes the sale more than something to subtract.
#[sqlx::test]
async fn a_sale_is_taken_back_right_whatever_came_after_it(db: PgPool) {
    let mut world = World::new(db).await;
    for after in [
        vec![json!({ "type": "stockCounted", "itemId": "counted", "qty": 3 })],
        vec![json!({ "type": "stockReceived", "itemId": "not counted", "qty": 3 })],
        vec![json!({ "type": "customerSaved", "customerId": "c", "name": "c" })],
        vec![json!({ "type": "shiftClosed", "countedU": 5, "countedL": 0 })],
        vec![json!({ "type": "branchOpened", "name": "b", "rate": 1, "openU": 5, "openL": 0 })],
        vec![json!({ "type": "refunded", "saleId": "s1" })],
        vec![sale("s1", &["counted"], None)],
        vec![
            json!({ "type": "itemRemoved", "itemId": "counted" }),
            item("counted", 7),
        ],
        vec![sale("s2", &["counted"], None), item("counted", 7)],
    ] {
        for customer in [None, Some("c")] {
            let till = world.till().await;
            for body in [
                item("counted", 100),
                item("not counted", 100),
                json!({ "type": "stockCounted", "itemId": "counted", "qty": 10 }),
            ] {
                world.taken(till, body).await;
            }
            let sold = world
                .taken(till, sale("s1", &["counted", "not counted"], customer))
                .await;
            for body in &after {
                world.taken(till, body.clone()).await;
            }
            world.taken(till, undone(&sold)).await;
            world.assert_adds_up(&format!("{customer:?}, {after:?}")).await;
            world = world.next().await;
        }
    }
}
