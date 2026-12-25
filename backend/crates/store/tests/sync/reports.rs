//! A report must say what `domain::fold` says of the same events, however they came.
use std::collections::BTreeMap;
use std::fmt::Debug;

use mahalli_domain::event::{Body, Pay, ShopEvent};
use mahalli_domain::state::{Sale, State, fold};
use mahalli_store::reports::{self, Days, Invoice, Summary};
use sqlx::PgPool;
use time::{Date, Duration, OffsetDateTime};
use uuid::Uuid;

use crate::histories::Dice;
use crate::world::{START, World, sale};

const HISTORIES: u64 = 25;
const CALLS: usize = 14;
/// Beirut in January, where every one of these histories lies.
const OFFSET: Duration = Duration::hours(2);

fn local(at: i64) -> OffsetDateTime {
    OffsetDateTime::from_unix_timestamp(at / 1000).unwrap() + OFFSET
}

fn day(n: i64) -> Date {
    local(START).date() + Duration::days(n)
}

/// The owner, a cashier, someone of another account, and nobody at all.
async fn people(world: &World) -> [Uuid; 4] {
    let user = "insert into users (account_id, name, role, pin_salt, pin_hash)
                values ($1, 'rana', 'cashier', $2, $3) returning id";
    let mut ids = [world.actor.user_id, Uuid::nil(), Uuid::nil(), Uuid::from_u128(4)];
    let other = "insert into accounts (name) values ('other') returning id";
    let other: Uuid = sqlx::query_scalar(other).fetch_one(&world.db).await.unwrap();
    for (n, account) in [(1, world.actor.account_id), (2, other)] {
        ids[n] = sqlx::query_scalar(user)
            .bind(account)
            .bind(vec![0_u8; 16])
            .bind(vec![0_u8; 32])
            .fetch_one(&world.db)
            .await
            .unwrap();
    }
    ids
}

/// Several sellers, and more names of goods than a report lists.
fn vary(events: &mut [ShopEvent], dice: &mut Dice, people: &[Uuid; 4]) {
    for event in events {
        event.by = people[usize::try_from(dice.int(0, 3)).unwrap()];
        if let Body::Sold(sold) = &mut event.body {
            for line in &mut sold.lines {
                line.name = format!("{} {}", line.item_id, line.price % 6);
            }
        }
    }
}

struct Shop {
    branch: Uuid,
    state: State,
}

impl Shop {
    async fn read(world: &World) -> Self {
        let events = crate::tables::events(&world.db, world.branch).await;
        Self {
            branch: world.branch,
            state: fold(&events),
        }
    }

    fn sales(&self, days: Days) -> impl Iterator<Item = (Uuid, &Sale)> {
        let within = move |s: &&Sale| (days.from..=days.to).contains(&local(s.at).date());
        self.state.sales.values().filter(within).map(|s| (self.branch, s))
    }
}

/// One way a report divides the sales: its rows add up to all of them, and each is what the sales with its key make.
fn assert_divided<K: Ord + Debug>(
    rows: impl IntoIterator<Item = (K, i64)>,
    live: &[(Uuid, &Sale)],
    key: impl Fn(Uuid, &Sale) -> K,
    about: &str,
) {
    let rows: Vec<(K, i64)> = rows.into_iter().collect();
    let sales: i64 = live.iter().map(|(_, s)| s.sold.total).sum();
    assert_eq!(rows.iter().map(|x| x.1).sum::<i64>(), sales, "{about}");
    let mut real = BTreeMap::new();
    for (branch, sale) in live {
        *real.entry(key(*branch, sale)).or_default() += sale.sold.total;
    }
    let some = |rows: Vec<(K, i64)>| {
        rows.into_iter()
            .filter(|x| x.1 != 0)
            .collect::<BTreeMap<K, i64>>()
    };
    assert_eq!(some(rows), some(real.into_iter().collect()), "{about}");
}

fn assert_same(got: &Summary, shops: &[Shop], days: Days, about: &str) {
    let live: Vec<(Uuid, &Sale)> = shops
        .iter()
        .flat_map(|s| s.sales(days))
        .filter(|(_, s)| !s.refunded)
        .collect();
    let sales: i64 = live.iter().map(|(_, s)| s.sold.total).sum();
    let lines = live.iter().flat_map(|(_, s)| &s.sold.lines);
    let cost: i64 = lines.map(|l| l.qty * l.cost).sum();
    let spent = shops.iter().flat_map(|s| &s.state.spent);
    let spent: i64 = spent
        .filter(|x| (days.from..=days.to).contains(&local(x.at).date()))
        .map(|x| x.amount)
        .sum();
    let count = i64::try_from(live.len()).unwrap();
    assert_eq!(
        (got.sales, got.profit, got.spent, got.count),
        (sales, sales - cost, spent, count),
        "{about}"
    );
    assert_divided(got.days.clone(), &live, |_, s| local(s.at).date(), about);
    assert_divided(
        got.hours.clone(),
        &live,
        |_, s| i16::from(local(s.at).hour()),
        about,
    );
    let pay = got.pay.iter().map(|(pay, n)| (pay.as_str(), *n));
    assert_divided(pay, &live, |_, s| s.sold.pay.as_str(), about);
    let users = got.users.iter().map(|(person, n)| (person.id, *n));
    assert_divided(users, &live, |_, s| s.by, about);
    let branches = got.branches.iter().map(|b| (b.id, b.sales));
    assert_divided(branches, &live, |branch, _| branch, about);
    assert_products(got, &live, about);
    let products: i64 = got.top.iter().map(|x| x.sales).sum();
    assert_eq!(products + got.others.sales, sales, "{about}");
}

fn assert_products(got: &Summary, live: &[(Uuid, &Sale)], about: &str) {
    let mut goods: BTreeMap<&str, (i64, i64)> = BTreeMap::new();
    for (_, sale) in live {
        for (line, amount) in sale.sold.lines.iter().zip(sale.sold.line_totals()) {
            let sums = goods.entry(&line.name).or_default();
            *sums = (sums.0 + line.qty, sums.1 + amount);
        }
    }
    let mut goods: Vec<(&str, i64, i64)> = goods.into_iter().map(|(name, (q, s))| (name, q, s)).collect();
    goods.sort_by_key(|(name, qty, sales)| (-qty, -sales, *name));
    let (top, others) = goods.split_at(goods.len().min(10));
    let listed: Vec<(&str, i64, i64)> = got
        .top
        .iter()
        .map(|x| (x.name.as_str(), x.qty, x.sales))
        .collect();
    assert_eq!(listed, top, "{about}: top");
    let others = others.iter().fold((0, 0), |sum, x| (sum.0 + x.1, sum.1 + x.2));
    assert_eq!((got.others.qty, got.others.sales), others, "{about}: others");
}

/// Every invoice, page after page, must be every sale once, the newest first.
async fn assert_invoices(world: &World, branch: Option<Uuid>, shops: &[Shop], days: Days, about: &str) {
    let mut got: Vec<Invoice> = Vec::new();
    loop {
        let after = got.last().map(Invoice::place);
        let page = reports::invoices(&world.db, &world.actor, branch, days, after, 7)
            .await
            .unwrap();
        let last = page.len() < 7;
        got.extend(page);
        if last {
            break;
        }
    }
    assert!(
        got.is_sorted_by_key(|x| std::cmp::Reverse(x.at)),
        "{about}: not newest first"
    );
    let mut listed: Vec<_> = got
        .iter()
        .map(|x| {
            (
                x.branch.id,
                x.sale_id.as_str(),
                x.no,
                x.total,
                x.refunded,
                x.by.id,
            )
        })
        .collect();
    let mut real: Vec<_> = shops
        .iter()
        .flat_map(|s| s.sales(days))
        .map(|(b, s)| {
            (
                b,
                s.sold.sale_id.as_str(),
                s.sold.no,
                s.sold.total,
                s.refunded,
                s.by,
            )
        })
        .collect();
    listed.sort_unstable();
    real.sort_unstable();
    assert_eq!(listed, real, "{about}: invoices");
}

#[sqlx::test]
async fn a_report_says_what_the_events_add_up_to(db: PgPool) {
    let mut world = World::new(db).await;
    let people = people(&world).await;
    let mut shops: Vec<Shop> = Vec::new();
    for seed in 0..HISTORIES {
        let mut dice = Dice::new(1000 + seed);
        let till = world.till().await;
        let mut sent = Vec::new();
        for _ in 0..CALLS {
            let mut call = dice.call(&world, &mut sent);
            vary(&mut call, &mut dice, &people);
            world.send(till, &call).await;
        }
        shops.push(Shop::read(&world).await);
        // a day, two days, a week, a month, and the longest there is
        for (from, to) in [(0, 0), (1, 1), (1, 2), (-4, 2), (-1, 29), (-390, 9)] {
            let days = Days {
                from: day(from),
                to: day(to),
            };
            let about = format!("seed {seed}, days {from} to {to}");
            let one = reports::summary(&world.db, &world.actor, Some(world.branch), days)
                .await
                .unwrap();
            assert_same(&one, &shops[shops.len() - 1..], days, &about);
            assert_invoices(
                &world,
                Some(world.branch),
                &shops[shops.len() - 1..],
                days,
                &about,
            )
            .await;
            let all = reports::summary(&world.db, &world.actor, None, days)
                .await
                .unwrap();
            assert_same(&all, &shops, days, &about);
        }
        let days = Days {
            from: day(0),
            to: day(2),
        };
        assert_invoices(&world, None, &shops, days, &format!("seed {seed}, every branch")).await;
        world = world.next().await;
    }
    let days = Days {
        from: day(0),
        to: day(9),
    };
    let all = reports::summary(&world.db, &world.actor, None, days)
        .await
        .unwrap();
    assert!(
        all.others.sales > 0 && all.count > 100,
        "too few sales to say much: {}",
        all.count
    );
    let name = |id: Uuid| {
        let (person, _) = all.users.iter().find(|(p, _)| p.id == id).unwrap();
        person.name.as_deref()
    };
    assert_eq!(people.map(name), [Some("owner"), Some("rana"), None, None]);
    let invoices = reports::invoices(&world.db, &world.actor, None, days, None, 100)
        .await
        .unwrap();
    assert!(invoices.iter().all(|x| x.by.name.as_deref() == name(x.by.id)));
}

#[sqlx::test]
async fn a_report_agrees_with_itself_while_tills_sell(db: PgPool) {
    let world = World::new(db).await;
    let till = world.till().await;
    let days = Days {
        from: day(0),
        to: day(0),
    };
    let sell = async {
        for n in 0..150 {
            world.taken(till, sale(&format!("s{n}"), &["a", "b"], None)).await;
        }
    };
    let read = async {
        for _ in 0..150 {
            let got = reports::summary(&world.db, &world.actor, None, days)
                .await
                .unwrap();
            assert_eq!(got.top.iter().map(|x| x.sales).sum::<i64>(), got.sales);
            assert_eq!(
                got.pay.iter().find(|x| x.0 == Pay::Usd).unwrap().1,
                got.count * 200
            );
        }
    };
    futures::future::join(sell, read).await;
}

#[sqlx::test]
async fn costs_beyond_all_sense_do_not_stop_the_report(db: PgPool) {
    let world = World::new(db).await;
    let till = world.till().await;
    let days = Days {
        from: day(0),
        to: day(0),
    };
    // The most that `check` takes in one sale; 200 of them do not fit in a bigint.
    let mut most = sale("s", &["a"; 500], None);
    for line in most["lines"].as_array_mut().unwrap() {
        line["qty"] = 1_000_000.into();
        line["price"] = 0.into();
        line["cost"] = 100_000_000.into();
    }
    most["total"] = 0.into();
    most["paidU"] = 0.into();
    let event = world.taken(till, most).await;
    world.taken(till, sale("good", &["a"], None)).await;
    sqlx::query("update day_sales set cost = cost * 200 where branch_id = $1")
        .bind(world.branch)
        .execute(&world.db)
        .await
        .unwrap();
    assert!(mahalli_domain::check::read(&serde_json::to_value(&event).unwrap(), START).is_ok());
    let got = reports::summary(&world.db, &world.actor, None, days)
        .await
        .unwrap();
    assert_eq!((got.sales, got.count, got.profit), (100, 2, 100 - i64::MAX));
}
