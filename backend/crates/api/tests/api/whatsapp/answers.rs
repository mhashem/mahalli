use std::sync::Arc;
use std::time::Duration;

use mahalli_domain::money::usd_text;
use serde_json::json;
use sqlx::PgPool;

use super::world::{Says, World, sell, text_of};
use crate::support::{PASSWORD, branch, cashier, manager};

const DAY: Duration = Duration::from_secs(24 * 3600);
const OWNER: &str = "9613000001";
const MANAGER: &str = "9613000002";

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn the_answers_equal_the_reports(db: PgPool) {
    let world = World::new(db);
    let owner = world.server.owner("03 000 001").await;
    let first = owner.first_branch().await;
    let second = owner.create("/branches", branch("فرع تاني")).await;
    sell(&world.server, &owner, &first, 1_234, 4).await;
    sell(&world.server, &owner, &second, 70_000, 0).await;
    let today = owner.get("/reports/summary").await.body;
    assert_eq!(today["sales"], 71_234);

    let same_numbers = |text: &str| {
        let branches = today["branches"].as_array().unwrap();
        for sum in branches.iter().chain([&today]) {
            let sales = usd_text(sum["sales"].as_i64().unwrap());
            assert!(text.contains(&sales), "{sales} is missing in: {text}");
        }
        for sum in branches {
            assert!(text.contains(sum["name"].as_str().unwrap()), "{text}");
        }
        for name in ["profit", "spent"] {
            assert!(
                text.contains(&usd_text(today[name].as_i64().unwrap())),
                "{name}: {text}"
            );
        }
        assert!(text.contains("2026-01-01"), "{text}");
    };
    same_numbers(&world.ask(OWNER, "1").await);
    let empty = world.ask(OWNER, "٢").await;
    assert!(
        empty.contains(&usd_text(0)) && empty.contains("2025-12-31"),
        "{empty}"
    );

    let attention = owner.get("/reports/attention").await.body;
    let low = world.ask(OWNER, "شو ناقصنا؟").await;
    assert!(
        low.contains(&attention["counts"]["low_stock"].to_string()),
        "{low}"
    );
    let items = attention["items"].as_array().unwrap();
    for item in items.iter().filter(|x| x["kind"] == "low_stock") {
        assert!(low.contains(item["text"].as_str().unwrap()), "{low}");
        assert!(low.contains(item["branchName"].as_str().unwrap()), "{low}");
    }

    world.server.pass(DAY);
    same_numbers(&world.ask(OWNER, "مبارح").await);
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn one_shop_is_not_listed_twice_and_a_full_shelf_is_said(db: PgPool) {
    let world = World::new(db);
    let owner = world.server.owner("03 000 001").await;
    sell(&world.server, &owner, &owner.first_branch().await, 500, 50).await;
    let text = world.ask(OWNER, "1").await;
    assert_eq!(text.matches(&usd_text(500)).count(), 1, "{text}");
    assert!(!text.contains("الفرع الأول"), "{text}");
    assert!(world.ask(OWNER, "3").await.contains("ما في شي"));
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn a_manager_gets_only_their_branches(db: PgPool) {
    let world = World::new(db);
    let owner = world.server.owner("03 000 001").await;
    let first = owner.first_branch().await;
    let second = owner.create("/branches", branch("فرع تاني")).await;
    sell(&world.server, &owner, &first, 1_100, 4).await;
    sell(&world.server, &owner, &second, 70_000, 0).await;
    owner.create("/users", manager("03 000 002", &[&first])).await;
    owner.create("/users", manager("03 000 003", &[])).await;

    let text = world.ask(MANAGER, "1").await;
    assert!(text.contains(&usd_text(1_100)), "{text}");
    let low = world.ask(MANAGER, "3").await;
    assert!(low.contains("باقي 4") && !low.contains("خلص\n"), "{low}");
    for text in [text, low] {
        for theirs in ["فرع تاني", "700", "711"] {
            assert!(!text.contains(theirs), "{text}");
        }
    }
    let without = world.ask("9613000003", "1").await;
    assert!(!without.contains('$'), "{without}");
}

/// Everyone who is not an owner or manager now gets the same words, so nobody learns which phones we know.
#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn a_stranger_gets_one_line_a_day_and_learns_nothing(db: PgPool) {
    let world = World::new(db);
    let owner = world.server.owner("03 000 001").await;
    let first = owner.first_branch().await;
    sell(&world.server, &owner, &first, 1_234, 4).await;
    let line = world.ask("9613999999", "1").await;
    assert!(
        !line.contains('\n') && !line.contains(|c: char| c.is_numeric()),
        "{line}"
    );
    for id in ["b", "c"] {
        world.receive(id, "9613999999", "3").await;
    }
    world.work().await;
    assert_eq!(world.sent.take(), []);
    world.server.pass(DAY);
    assert_eq!(world.ask("9613999999", "1").await, line);

    let user = owner.create("/users", manager("03 000 002", &[&first])).await;
    let mut with_phone = cashier(&[&first]);
    with_phone["phone"] = json!("03 000 003");
    owner.create("/users", with_phone).await;
    owner
        .patch(&format!("/users/{user}"), json!({ "active": false }))
        .await;
    assert_eq!(world.ask(MANAGER, "1").await, line, "turned off");
    assert_eq!(world.ask("9613000003", "1").await, line, "a cashier");
    world.server.run("update accounts set active = false").await;
    assert_eq!(world.ask(OWNER, "1").await, line, "a stopped account");
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn without_an_assistant_other_words_get_the_menu(db: PgPool) {
    let world = World::new(db);
    world.server.owner("03 000 001").await;
    for text in ["مرحبا", "", "قديش بعنا هالشهر"] {
        let menu = world.ask(OWNER, text).await;
        assert!(["1", "2", "3"].iter().all(|n| menu.contains(n)), "{menu}");
        assert!(!menu.contains('$'), "{menu}");
    }
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn an_assistant_can_only_pick_one_of_our_reports(db: PgPool) {
    let world = World::new(db.clone());
    let owner = world.server.owner("03 000 001").await;
    sell(&world.server, &owner, &owner.first_branch().await, 1_234, 4).await;
    let menu = world.ask(OWNER, "مرحبا").await;
    let today = world.ask(OWNER, "1").await;
    let low = world.ask(OWNER, "3").await;
    let answer = async |says: Result<&'static str, ()>, text: &str| {
        let world = World::with_assistant(db.clone(), Some(Arc::new(Says(says))));
        world.ask(OWNER, text).await
    };
    assert_eq!(answer(Ok("today"), "كيف الشغل").await, today);
    assert_eq!(answer(Ok("low_stock"), "كيف الشغل").await, low);
    for other in ["", "none", "month", "today, $900.00", "بعت بـ 900 دولار", "Today"] {
        assert_eq!(answer(Ok(other), "كيف الشغل").await, menu, "{other}");
    }
    assert_eq!(answer(Err(()), "كيف الشغل").await, menu);
    assert_eq!(
        answer(Ok("today"), "3").await,
        low,
        "it is not asked when the words are clear"
    );
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn a_long_answer_still_fits_in_a_message(db: PgPool) {
    let world = World::new(db);
    let owner = world.server.owner("03 000 001").await;
    let long = "ط".repeat(80);
    for _ in 0..40 {
        let id = owner.create("/branches", branch(&long)).await;
        sell(&world.server, &owner, &id, 100, 1).await;
    }
    for question in ["1", "3"] {
        let text = world.ask(OWNER, question).await;
        assert!(text.encode_utf16().count() <= 4096, "{}", text.len());
        assert!(text.contains("غير"), "it says that there is more: {text}");
    }
    let signed_in = world.server.sign_in("03 000 001", &PASSWORD).await;
    assert_eq!(signed_in.get("/reports/summary").await.body["sales"], 4_000);
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn a_manager_of_several_branches_gets_those_they_have_now(db: PgPool) {
    let world = World::new(db);
    let owner = world.server.owner("03 000 001").await;
    let first = owner.first_branch().await;
    let second = owner.create("/branches", branch("فرع تاني")).await;
    let third = owner.create("/branches", branch("فرع تالت")).await;
    for (id, total) in [(&first, 1_100), (&second, 2_200), (&third, 70_000)] {
        sell(&world.server, &owner, id, total, 4).await;
    }
    let user = owner
        .create("/users", manager("03 000 002", &[&first, &second]))
        .await;
    let both = world.ask(MANAGER, "1").await;
    for sales in [1_100, 2_200, 3_300] {
        assert!(both.contains(&usd_text(sales)), "{both}");
    }
    assert!(
        !both.contains("تالت") && !both.contains(&usd_text(73_300)),
        "{both}"
    );

    // Lost between the question and the answer, and then between the answer and its sending.
    world.receive("lost.1", MANAGER, "1").await;
    let path = format!("/users/{user}");
    let give = async |branches: &[&String]| {
        let reply = owner.patch(&path, json!({ "branchIds": branches })).await;
        assert_eq!(reply.status, 200, "{}", reply.body);
    };
    give(&[&first]).await;
    world.work().await;
    let left = text_of(&world.sent.take()[0].1);
    assert!(
        left.contains(&usd_text(1_100)) && !left.contains(&usd_text(2_200)),
        "{left}"
    );

    world.receive("lost.2", MANAGER, "1").await;
    world.whatsapp.answer_questions().await;
    give(&[&second]).await;
    world.whatsapp.send_messages().await;
    assert_eq!(world.sent.take(), []);
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn an_answer_that_waited_is_not_sent_to_someone_stopped_since(db: PgPool) {
    let world = World::new(db);
    let owner = world.server.owner("03 000 001").await;
    let first = owner.first_branch().await;
    owner.create("/users", manager("03 000 002", &[&first])).await;
    let changes = [
        "update users set active = false where role = 'manager'",
        "update users set active = true, phone = '+9613000009' where role = 'manager'",
        "update users set phone = '+9613000002' where role = 'manager'; update accounts set active = false",
    ];
    for (n, change) in changes.into_iter().enumerate() {
        world.receive(&format!("late.{n}"), MANAGER, "1").await;
        world.whatsapp.answer_questions().await;
        world.server.run(change).await;
        world.whatsapp.send_messages().await;
        assert_eq!(world.sent.take(), [], "{change}");
        world
            .server
            .run("update users set active = true, phone = '+9613000002' where role = 'manager'")
            .await;
    }
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn after_20_answers_in_an_hour_comes_one_line_and_then_silence(db: PgPool) {
    let world = World::with_assistant(db, Some(Arc::new(Says(Ok("today")))));
    let owner = world.server.owner("03 000 001").await;
    let first = owner.first_branch().await;
    owner.create("/users", manager("03 000 002", &[&first])).await;
    for n in 0..20 {
        let text = world.ask(OWNER, if n % 2 == 0 { "1" } else { "كيف الشغل" }).await;
        assert!(text.contains("2026-01-01"), "{n}: {text}");
    }
    let enough = world.ask(OWNER, "1").await;
    assert!(!enough.contains('$') && !enough.contains('\n'), "{enough}");
    let silent = async |id: &str| {
        world.receive(id, OWNER, "1").await;
        world.work().await;
        assert_eq!(world.sent.take(), [], "{id}");
    };
    silent("a").await;
    world.server.pass(Duration::from_secs(3599));
    silent("b").await;
    assert!(world.ask(MANAGER, "1").await.contains('$'), "each has their own");
    world.server.pass(Duration::from_secs(1));
    assert!(world.ask(OWNER, "1").await.contains('$'));
}
