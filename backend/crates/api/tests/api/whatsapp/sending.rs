use std::time::Duration;

use serde_json::json;
use sqlx::PgPool;

use super::meta::{Answer, FakeMeta};
use super::world::World;

const SECOND: Duration = Duration::from_secs(1);
const HOUR: Duration = Duration::from_secs(3600);
const OWNER: &str = "9613000001";

/// A world whose owner has just asked something, with this fake Meta to answer to.
async fn asked(db: PgPool, answers: &[Answer]) -> (World, FakeMeta) {
    let (meta, messenger) = FakeMeta::start(answers).await;
    let world = World::sending_with(db, messenger, None);
    world.server.owner("03 000 001").await;
    world.receive("wamid.1", OWNER, "مرحبا").await;
    world.whatsapp.answer_questions().await;
    (world, meta)
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn meta_gets_the_documented_request(db: PgPool) {
    let (world, meta) = asked(db, &[]).await;
    world.whatsapp.send_messages().await;
    let owner = world
        .server
        .sign_in("03 000 001", &crate::support::PASSWORD)
        .await;
    let reply = owner.patch("/me/summary", json!({ "hour": 0 })).await;
    assert_eq!(reply.status, 200, "{}", reply.body);
    world.whatsapp.queue_summaries().await;
    world.whatsapp.send_messages().await;

    let seen = meta.seen();
    assert_eq!(seen.len(), 2);
    for request in &seen {
        assert_eq!(request.line, "POST /v24.0/1000001/messages");
        assert_eq!(request.authorization, "Bearer a made up access token");
        assert_eq!(request.content_type, "application/json");
    }
    let menu = seen[0].body["text"]["body"].clone();
    assert!(menu.as_str().unwrap().contains('1'));
    let text = json!({
        "messaging_product": "whatsapp", "recipient_type": "individual", "to": OWNER,
        "type": "text", "text": { "preview_url": false, "body": menu },
    });
    assert_eq!(seen[0].body, text);
    let parameters = seen[1].body["template"]["components"][0]["parameters"].clone();
    let texts = parameters.as_array().unwrap();
    assert_eq!(texts.len(), 5);
    assert!(texts.iter().all(|x| x["type"] == "text" && x["text"].is_string()));
    let template = json!({
        "messaging_product": "whatsapp", "recipient_type": "individual", "to": OWNER,
        "type": "template", "template": {
            "name": "daily_summary", "language": { "code": "ar" },
            "components": [{ "type": "body", "parameters": parameters }],
        },
    });
    assert_eq!(seen[1].body, template);
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn a_429_a_500_and_a_timeout_are_tried_again_until_it_is_sent_once(db: PgPool) {
    let answers = [
        Answer::Refuse(429, 130_429),
        Answer::Refuse(500, 1),
        Answer::Silence,
    ];
    let (world, meta) = asked(db, &answers).await;
    let mut tries = Vec::new();
    for second in 0..200 {
        let before = meta.seen().len();
        world.whatsapp.send_messages().await;
        if meta.seen().len() > before {
            tries.push(second);
        }
        world.server.pass(SECOND);
    }
    assert_eq!(tries, [0, 10, 30, 70], "each wait is twice the one before");
    assert_eq!(meta.taken(), 1);
    let seen = meta.seen();
    assert!(seen.iter().all(|x| x.body == seen[0].body));
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn it_waits_as_long_as_meta_asks(db: PgPool) {
    let (world, meta) = asked(db, &[Answer::RefuseFor(429, "120")]).await;
    world.whatsapp.send_messages().await;
    world.server.pass(119 * SECOND);
    world.whatsapp.send_messages().await;
    assert_eq!(meta.seen().len(), 1);
    world.server.pass(SECOND);
    world.whatsapp.send_messages().await;
    assert_eq!((meta.seen().len(), meta.taken()), (2, 1));
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn what_meta_will_never_take_is_not_tried_again(db: PgPool) {
    let (world, meta) = asked(db, &[Answer::Refuse(400, 131_026)]).await;
    for _ in 0..3 {
        world.whatsapp.send_messages().await;
        world.server.pass(HOUR);
    }
    assert_eq!((meta.seen().len(), meta.taken()), (1, 0));
}

/// Meta takes a free text only within a day of the question, and an old number helps nobody.
#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn after_a_day_it_gives_up(db: PgPool) {
    let (world, meta) = asked(db, &[Answer::Refuse(503, 0); 100]).await;
    for _ in 0..24 {
        world.whatsapp.send_messages().await;
        world.server.pass(HOUR);
    }
    let tries = meta.seen().len();
    assert!(tries >= 20, "{tries}");
    world.server.pass(HOUR);
    world.whatsapp.send_messages().await;
    assert_eq!(meta.seen().len(), tries);
}

/// It had taken a question and a message when it died.
#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn what_a_server_that_died_had_taken_is_done_by_the_next(db: PgPool) {
    use mahalli_store::whatsapp::{inbox, outbox};
    let (world, meta) = asked(db.clone(), &[]).await;
    world.receive("wamid.2", OWNER, "مرحبا").await;
    let now = time::OffsetDateTime::from_unix_timestamp(world.server.now_ms() / 1000).unwrap();
    assert!(inbox::take(&db, now).await.unwrap().is_some());
    assert!(outbox::take(&db, now).await.unwrap().is_some());
    world.work().await;
    assert_eq!(meta.seen().len(), 0, "they may still be at work");
    world.server.pass(61 * SECOND);
    world.work().await;
    assert_eq!(meta.taken(), 2);
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn two_servers_send_a_message_once(db: PgPool) {
    let (world, meta) = asked(db, &[]).await;
    for n in 0..9 {
        world.receive(&format!("wamid.x{n}"), OWNER, "مرحبا").await;
    }
    let (a, b) = (world.whatsapp.clone(), world.whatsapp.clone());
    tokio::join!(a.answer_questions(), b.answer_questions());
    tokio::join!(a.send_messages(), b.send_messages());
    assert_eq!(meta.seen().len(), 10);
}

/// Each try may have been taken, so a day of these must not become a day of repeats.
#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn a_meta_that_never_answers_gets_it_twice_at_most(db: PgPool) {
    let (world, meta) = asked(db, &[Answer::Silence; 10]).await;
    for _ in 0..5 {
        world.whatsapp.send_messages().await;
        world.server.pass(HOUR);
    }
    assert_eq!(meta.seen().len(), 2);
    let kept = "select count(*) from whatsapp_outbox where message is not null";
    assert_eq!(world.server.count(kept).await, 0);
}

/// The server dies each time between sending and writing down that it was sent.
#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn servers_that_die_after_sending_repeat_it_once(db: PgPool) {
    use mahalli_store::whatsapp::outbox;
    let (world, _) = asked(db.clone(), &[]).await;
    let mut taken = 0;
    for _ in 0..5 {
        let now = time::OffsetDateTime::from_unix_timestamp(world.server.now_ms() / 1000).unwrap();
        taken += i32::from(outbox::take(&db, now).await.unwrap().is_some());
        world.server.pass(61 * SECOND);
    }
    assert_eq!(taken, 2);
}

/// Nothing left this machine, so there is nothing to repeat and it goes on trying.
#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn a_meta_that_nobody_reaches_is_tried_until_it_is_back(db: PgPool) {
    let nobody = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let address = nobody.local_addr().unwrap();
    drop(nobody);
    let messenger = FakeMeta::at(&address.to_string());
    let world = World::sending_with(db, messenger, None);
    world.receive("wamid.1", OWNER, "1").await;
    world.whatsapp.answer_questions().await;
    for _ in 0..10 {
        world.whatsapp.send_messages().await;
        world.server.pass(HOUR);
    }
    let waiting = "select tries::int8 from whatsapp_outbox where next_try_at is not null";
    assert_eq!(world.server.count(waiting).await, 10);
}
