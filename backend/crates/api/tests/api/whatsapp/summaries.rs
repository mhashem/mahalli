use std::time::Duration;

use mahalli_domain::money::usd_text;
use mahalli_whatsapp::Message;
use serde_json::{Value, json};
use sqlx::PgPool;

use super::world::{OUR_PHONE, World, sell};
use crate::support::{Client, PASSWORD, Server, branch, manager};

const HOUR: Duration = Duration::from_secs(3600);

async fn choose(who: &Client<'_>, hour: Value) {
    let reply = who.patch("/me/summary", json!({ "hour": hour })).await;
    assert_eq!((reply.status, &reply.body["hour"]), (200, &hour));
    assert_eq!(who.get("/me/summary").await.body, reply.body);
}

impl World {
    /// One round, and what came of it: to whom and with which words.
    async fn round(&self) -> Vec<(String, Vec<String>)> {
        self.whatsapp.queue_summaries().await;
        self.whatsapp.send_messages().await;
        let sent = self.sent.take().into_iter();
        sent.map(|(phone, message)| match message {
            Message::Summary { params } => (phone.as_str().to_owned(), params),
            Message::Text { body } => unreachable!("{body}"),
        })
        .collect()
    }
}

/// The tests begin at 10 in the morning in Beirut.
#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn it_goes_out_once_a_day_at_the_hour_that_each_chose(db: PgPool) {
    let world = World::new(db);
    let owner = world.server.owner("03 000 001").await;
    let first = owner.first_branch().await;
    let second = owner.create("/branches", branch("فرع تاني")).await;
    let broken = "update branches set name = E'فرع\\nتاني' where name = 'فرع تاني'";
    world.server.run(broken).await;
    sell(&world.server, &owner, &first, 1_234, 4).await;
    sell(&world.server, &owner, &second, 70_000, 0).await;
    owner.create("/users", manager("03 000 002", &[&first])).await;
    let manager = world.server.sign_in("03 000 002", &PASSWORD).await;
    let none = json!({ "hour": null, "waitingForMessage": false, "ourPhone": OUR_PHONE });
    assert_eq!(owner.get("/me/summary").await.body, none);
    world.greet("9613000001").await;
    world.greet("9613000002").await;
    choose(&owner, json!(21)).await;
    choose(&manager, json!(22)).await;

    world.server.pass(11 * HOUR - Duration::from_secs(1));
    assert_eq!(world.round().await, []);
    world.server.pass(Duration::from_secs(1));
    let sent = world.round().await;
    assert_eq!(sent.len(), 1);
    let (phone, params) = &sent[0];
    assert_eq!(phone, "+9613000001");
    assert_eq!(params[..4], ["سامي", "2026-01-01", &usd_text(71_234), "2"]);
    for part in ["الفرع الأول", "فرع تاني", &usd_text(1_234), &usd_text(70_000)] {
        assert!(params[4].contains(part), "{part} is missing in {}", params[4]);
    }
    assert!(!params[4].contains('\n'), "Meta refuses a line break here");
    assert_eq!(world.round().await, []);

    world.server.pass(HOUR);
    let sent = world.round().await;
    assert_eq!(sent.len(), 1);
    assert_eq!(
        (sent[0].0.as_str(), &sent[0].1[2]),
        ("+9613000002", &usd_text(1_234))
    );
    assert!(!sent[0].1[4].contains("تاني"));
    world.server.pass(23 * HOUR);
    assert_eq!(world.round().await[0].1[1], "2026-01-02");
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn two_servers_at_once_send_one(db: PgPool) {
    let world = World::new(db);
    for n in 1..=5 {
        let owner = world.server.owner(&format!("03 000 00{n}")).await;
        choose(&owner, json!(21)).await;
        world.greet(&format!("961300000{n}")).await;
    }
    world.server.pass(11 * HOUR);
    let (a, b) = (world.whatsapp.clone(), world.whatsapp.clone());
    tokio::join!(a.queue_summaries(), b.queue_summaries());
    tokio::join!(a.send_messages(), b.send_messages());
    assert_eq!(world.sent.take().len(), 5);
    assert_eq!(world.round().await, []);
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn a_server_that_was_down_at_the_hour_sends_it_the_same_day(db: PgPool) {
    let world = World::new(db);
    let owner = world.server.owner("03 000 001").await;
    world.greet("9613000001").await;
    choose(&owner, json!(19)).await;
    // Down from before 19:00 until 23:30.
    world.server.pass(13 * HOUR + HOUR / 2);
    assert_eq!(world.round().await[0].1[1], "2026-01-01");
    // Down from then on, over all of the next evening: that one is left out.
    world.server.pass(25 * HOUR);
    assert_eq!(world.round().await, []);
    world.server.pass(19 * HOUR);
    assert_eq!(world.round().await[0].1[1], "2026-01-03");
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn in_the_morning_it_tells_of_yesterday(db: PgPool) {
    let world = World::new(db);
    let owner = world.server.owner("03 000 001").await;
    sell(&world.server, &owner, &owner.first_branch().await, 1_234, 4).await;
    world.greet("9613000001").await;
    choose(&owner, json!(8)).await;
    assert_eq!(
        world.round().await[0].1[1..3],
        ["2025-12-31".to_owned(), usd_text(0)]
    );
    world.server.pass(22 * HOUR);
    assert_eq!(
        world.round().await[0].1[1..3],
        ["2026-01-01".to_owned(), usd_text(1_234)]
    );
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn it_stops_when_they_say_so_or_are_turned_off(db: PgPool) {
    let world = World::new(db);
    let owner = world.server.owner("03 000 001").await;
    let first = owner.first_branch().await;
    let user = owner.create("/users", manager("03 000 002", &[&first])).await;
    let manager = world.server.sign_in("03 000 002", &PASSWORD).await;
    world.greet("9613000001").await;
    world.greet("9613000002").await;
    choose(&manager, json!(12)).await;
    choose(&owner, json!(12)).await;
    choose(&owner, Value::Null).await;
    owner
        .patch(&format!("/users/{user}"), json!({ "active": false }))
        .await;
    world.server.pass(5 * HOUR);
    assert_eq!(world.round().await, []);
    for hour in [json!(24), json!(-1), json!("9"), json!(1.5)] {
        let reply = owner.patch("/me/summary", json!({ "hour": hour })).await;
        reply.refused(400, "bad_request");
    }
    owner
        .patch("/me/summary", json!({}))
        .await
        .refused(400, "bad_request");
}

/// In Lebanon midnight is left out in the spring, and the hour before it comes twice in the autumn.
#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn a_night_that_changes_the_clock_has_one_summary(db: PgPool) {
    let world = World::new(db);
    let at_midnight = world.server.owner("03 000 001").await;
    world.server.owner("03 000 002").await;
    world.greet("9613000001").await;
    world.greet("9613000002").await;
    choose(&at_midnight, json!(0)).await;
    let round = async || {
        let sent = world.round().await.into_iter();
        sent.map(|(phone, params)| (phone, params[1].clone()))
            .collect::<Vec<_>>()
    };
    let of = |phone: &str, day: &str| vec![(phone.to_owned(), day.to_owned())];
    let (midnight, eleven) = ("+9613000001", "+9613000002");
    assert_eq!(round().await, of(midnight, "2025-12-31"));

    world
        .server
        .pass(86 * 24 * HOUR + 14 * HOUR - Duration::from_secs(1));
    assert_eq!(round().await, of(midnight, "2026-03-27"));
    // From 23:59:59 on the 28th to 01:00:00 on the 29th.
    world.server.pass(Duration::from_secs(1));
    assert_eq!(round().await, of(midnight, "2026-03-28"));
    world.server.pass(22 * HOUR);
    assert_eq!(round().await, []);

    // 22:00 on the 24th of October.
    world.server.pass(209 * 24 * HOUR - HOUR);
    assert_eq!(round().await, of(midnight, "2026-10-23"));
    let hour =
        "insert into whatsapp_summaries (user_id, hour) select id, 23 from users where phone = '+9613000002'";
    world.server.run(hour).await;
    assert_eq!(round().await, []);
    world.server.pass(HOUR);
    assert_eq!(round().await, of(eleven, "2026-10-24"));
    // 23:00 again.
    world.server.pass(HOUR);
    assert_eq!(round().await, []);
    world.server.pass(HOUR);
    assert_eq!(round().await, of(midnight, "2026-10-24"));
}

/// Nobody checks at sign-up whose phone it is, so an hour alone must not make us write to it.
#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn only_a_phone_that_wrote_to_us_gets_it(db: PgPool) {
    let world = World::new(db);
    let waiting = json!({ "hour": 8, "waitingForMessage": true, "ourPhone": OUR_PHONE });
    let ready = json!({ "hour": 8, "waitingForMessage": false, "ourPhone": OUR_PHONE });
    // Before anyone had this phone here, so it says nothing about who signs up with it.
    world.greet("9613000001").await;
    let owner = world.server.owner("03 000 001").await;
    let state = async || owner.get("/me/summary").await.body;
    let chosen = owner.patch("/me/summary", json!({ "hour": 8 })).await;
    assert_eq!((chosen.status, &chosen.body), (200, &waiting));
    assert_eq!(world.round().await, []);
    world.greet("9613000001").await;
    assert_eq!(state().await, ready);
    assert_eq!(world.round().await.len(), 1);

    let id = owner.get("/me").await.id_at("/user/id");
    let move_to = async |phone: &str| {
        let reply = owner
            .patch(&format!("/users/{id}"), json!({ "phone": phone }))
            .await;
        assert_eq!(reply.status, 200, "{}", reply.body);
    };
    move_to("03 000 001").await;
    assert_eq!(state().await, ready, "it is the same phone");
    // Away and back: whoever has it now is asked again.
    for phone in ["03 000 002", "03 000 001"] {
        move_to(phone).await;
        world.server.pass(24 * HOUR);
        assert_eq!(state().await, waiting, "{phone}");
        assert_eq!(world.round().await, [], "{phone}");
    }
    world.greet("9613000001").await;
    assert_eq!(world.round().await.len(), 1);
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn without_whatsapp_there_is_no_hour_to_choose(db: PgPool) {
    let server = Server::new(db);
    let owner = server.owner("03 000 001").await;
    assert_eq!(owner.get("/me/summary").await.status, 404);
    let reply = owner.patch("/me/summary", json!({ "hour": 8 })).await;
    assert_eq!(reply.status, 404);
    assert_eq!(server.guest().get("/me/summary").await.status, 401);
}
