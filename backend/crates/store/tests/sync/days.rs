//! Where one day ends and the next begins.
use mahalli_store::reports::{self, Days};
use serde_json::{Value, json};
use sqlx::PgPool;
use time::macros::{date, datetime};
use time::{Date, OffsetDateTime};

use crate::world::{START, World, sale, undone};

/// Sells once at each of these moments, and gives the days and the hours that have a sale.
async fn sold_on(
    world: &World,
    days: Days,
    moments: &[OffsetDateTime],
) -> (Vec<(Date, i64)>, Vec<(i16, i64)>) {
    let till = world.till().await;
    for (n, moment) in moments.iter().enumerate() {
        let event = world.event_at(
            moment.unix_timestamp() * 1000,
            sale(&format!("{moment}{n}"), &["a"], None),
        );
        world.send(till, &[event]).await;
    }
    let got = reports::summary(&world.db, &world.actor, Some(world.branch), days)
        .await
        .unwrap();
    let some = |(_, sales): &(_, i64)| *sales > 0;
    (
        got.days.into_iter().filter(some).collect(),
        got.hours.into_iter().filter(|(_, sales)| *sales > 0).collect(),
    )
}

#[sqlx::test]
async fn half_past_eleven_and_half_past_midnight_are_two_days(db: PgPool) {
    let world = World::new(db).await;
    let days = Days {
        from: date!(2026 - 01 - 01),
        to: date!(2026 - 01 - 31),
    };
    let moments = [datetime!(2026-01-10 21:30 UTC), datetime!(2026-01-10 22:30 UTC)];
    let (sold, hours) = sold_on(&world, days, &moments).await;
    assert_eq!(sold, [(date!(2026 - 01 - 10), 100), (date!(2026 - 01 - 11), 100)]);
    assert_eq!(hours, [(0, 100), (23, 100)]);
    // Each of the two days alone has its own sale only
    for day in [date!(2026 - 01 - 10), date!(2026 - 01 - 11)] {
        let only = Days { from: day, to: day };
        let got = reports::summary(&world.db, &world.actor, None, only)
            .await
            .unwrap();
        assert_eq!((got.sales, got.days), (100, vec![(day, 100)]));
        assert_eq!(
            reports::invoices(&world.db, &world.actor, None, only, None, 9)
                .await
                .unwrap()
                .len(),
            1
        );
    }
}

/// Beirut goes from 23:59 on Saturday 28 March to 01:00 on Sunday, and is an hour closer to UTC no more.
#[sqlx::test]
async fn the_day_summer_time_begins_starts_at_one(db: PgPool) {
    let world = World::new(db).await;
    let days = Days {
        from: date!(2026 - 03 - 27),
        to: date!(2026 - 03 - 30),
    };
    let moments = [
        datetime!(2026-03-28 21:30 UTC), // 23:30 on the 28th
        datetime!(2026-03-28 22:30 UTC), // 01:30 on the 29th
        datetime!(2026-03-29 20:30 UTC), // 23:30 on the 29th
        datetime!(2026-03-29 21:30 UTC), // 00:30 on the 30th
    ];
    let (sold, hours) = sold_on(&world, days, &moments).await;
    let expected = [
        (date!(2026 - 03 - 28), 100),
        (date!(2026 - 03 - 29), 200),
        (date!(2026 - 03 - 30), 100),
    ];
    assert_eq!(sold, expected);
    assert_eq!(hours, [(0, 100), (1, 100), (23, 200)]);
}

/// At midnight after Saturday 24 October the clock goes back to 23:00, still Saturday.
#[sqlx::test]
async fn the_day_summer_time_ends_has_25_hours(db: PgPool) {
    let world = World::new(db).await;
    let days = Days {
        from: date!(2026 - 10 - 24),
        to: date!(2026 - 10 - 25),
    };
    let moments = [
        datetime!(2026-10-23 21:30 UTC), // 00:30 on the 24th
        datetime!(2026-10-24 20:30 UTC), // 23:30, the first time
        datetime!(2026-10-24 21:30 UTC), // 23:30, the second time
        datetime!(2026-10-24 22:30 UTC), // 00:30 on the 25th
    ];
    let (sold, hours) = sold_on(&world, days, &moments).await;
    assert_eq!(sold, [(date!(2026 - 10 - 24), 300), (date!(2026 - 10 - 25), 100)]);
    assert_eq!(hours, [(0, 200), (23, 200)]);
}

#[sqlx::test]
async fn today_is_a_day_of_the_branch(db: PgPool) {
    let world = World::new(db).await;
    let today = async |now| reports::today(&world.db, &world.actor, None, now).await.unwrap();
    assert_eq!(
        today(datetime!(2026-07-01 20:59 UTC)).await,
        date!(2026 - 07 - 01)
    );
    assert_eq!(
        today(datetime!(2026-07-01 21:00 UTC)).await,
        date!(2026 - 07 - 02)
    );
}

/// As on the till: a sale counts on the day it was sold or not at all, whenever it is given back. The day of the refund
/// does not go down, and undoing the refund brings the sale back to its own day.
#[sqlx::test]
async fn a_refund_on_another_day_takes_the_sale_off_the_day_it_was_sold(db: PgPool) {
    const DAY: i64 = 86_400_000;
    let world = World::new(db).await;
    let till = world.till().await;
    let days = Days {
        from: date!(2026 - 01 - 02),
        to: date!(2026 - 01 - 03),
    };
    let sales = async || {
        let got = reports::summary(&world.db, &world.actor, None, days)
            .await
            .unwrap();
        let top: i64 = got.top.iter().map(|x| x.sales).sum();
        assert_eq!((top, got.count * 100), (got.sales, got.sales));
        got.days.iter().map(|x| x.1).collect::<Vec<_>>()
    };
    let refund = world.event_at(START + DAY, json!({ "type": "refunded", "saleId": "s1" }));
    let send = async |at: i64, body: Value| world.send(till, &[world.event_at(at, body)]).await;
    send(START, sale("s1", &["a"], None)).await;
    send(START, sale("s2", &["a"], None)).await;
    send(START + DAY, sale("s3", &["a"], None)).await;
    assert_eq!(sales().await, [200, 100]);
    world.send(till, std::slice::from_ref(&refund)).await;
    assert_eq!(sales().await, [100, 100]);
    send(START + DAY, undone(&refund)).await;
    assert_eq!(sales().await, [200, 100]);
}
