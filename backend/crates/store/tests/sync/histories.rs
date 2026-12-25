//! Random days of three tills. After every call the read tables must say what `domain::fold` says of the events.
use mahalli_domain::event::{Body, ShopEvent};
use mahalli_domain::money::{Cash, change, pay_off, to_lira, worth};
use mahalli_store::devices::Till;
use rand::rngs::StdRng;
use rand::{RngExt, SeedableRng};
use serde_json::{Value, json};
use sqlx::PgPool;

use crate::world::{START, World, item, undone};

const HISTORIES: u64 = 60;
const CALLS: usize = 14;

pub struct Dice(StdRng);

impl Dice {
    pub fn new(seed: u64) -> Self {
        Self(StdRng::seed_from_u64(seed))
    }

    pub fn int(&mut self, from: i64, to: i64) -> i64 {
        self.0.random_range(from..=to)
    }
    fn chance(&mut self, percent: i64) -> bool {
        self.int(1, 100) <= percent
    }
    /// Few ids, so that events meet: an item removed and saved again, a sale id used twice, a refund of nothing.
    fn one_of(&mut self, letter: char, many: i64) -> String {
        format!("{letter}{}", self.int(1, many))
    }
    fn event<'a>(&mut self, all: &'a [ShopEvent]) -> Option<&'a ShopEvent> {
        let last = i64::try_from(all.len()).unwrap() - 1;
        (last >= 0).then(|| &all[usize::try_from(self.int(0, last)).unwrap()])
    }

    fn sale(&mut self) -> Value {
        let lines: Vec<(i64, i64)> = (0..self.int(1, 4))
            .map(|_| (self.int(1, 5), self.int(0, 900)))
            .collect();
        let discount = if self.chance(40) { self.int(0, 100) } else { 0 };
        let full: i64 = lines.iter().map(|(qty, price)| qty * price).sum();
        let total = (full * (100 - discount) + 50) / 100;
        let rate = 89_500;
        let (pay, paid) = match self.int(1, 10) {
            1..=3 => ("debt", Cash::default()),
            4 => ("card", Cash::default()),
            5..=7 => (
                "usd",
                Cash {
                    u: total + self.int(0, 3) * 250,
                    l: 0,
                },
            ),
            _ => (
                "lbp",
                Cash {
                    u: 0,
                    l: to_lira(total, rate) + self.int(0, 2) * 100_000,
                },
            ),
        };
        let cash = pay == "usd" || pay == "lbp";
        let back = if cash {
            change(total, paid, rate)
        } else {
            Cash::default()
        };
        let customer = (pay == "debt" || self.chance(10)).then(|| self.one_of('c', 3));
        let lines: Vec<Value> = lines
            .iter()
            .map(|(qty, price)| json!({ "itemId": self.one_of('i', 4), "name": "n", "qty": qty, "price": price, "cost": price / 2 }))
            .collect();
        json!({ "type": "sold", "saleId": self.one_of('s', 15), "no": self.int(900, 2000), "lines": lines,
                "discount": discount, "total": total, "rate": rate, "pay": pay, "customerId": customer,
                "paidU": paid.u, "paidL": paid.l, "backU": back.u, "backL": back.l })
    }

    /// The same with notes in either currency or both, and now and then without, as older tills send it.
    fn paid(&mut self, mut body: Value) -> Value {
        let (due, rate) = (self.int(1, 900), self.int(1, 100_000));
        body["amount"] = json!(due);
        if self.chance(30) {
            return body;
        }
        let paid = Cash {
            u: self.int(0, 2) * 300,
            l: self.int(0, 3) * 20_000,
        };
        let (amount, back) = pay_off(due, paid, rate);
        body["amount"] = json!(amount);
        body["notes"] =
            json!({ "paidU": paid.u, "paidL": paid.l, "backU": back.u, "backL": back.l, "rate": rate });
        body
    }

    fn debt_before(&mut self) -> Value {
        let (u, l, rate) = (self.int(0, 900), self.int(0, 9) * 1000, self.int(1, 100_000));
        let amount = worth(Cash { u, l }, rate);
        json!({ "type": "debtBefore", "customerId": self.one_of('c', 3), "amount": amount, "owedU": u, "owedL": l,
                "rate": rate })
    }

    fn body(&mut self) -> Value {
        match self.int(1, 58) {
            1..=4 => {
                let id = self.one_of('i', 4);
                item(&id, self.int(1, 900))
            }
            5 => json!({ "type": "itemRemoved", "itemId": self.one_of('i', 4) }),
            6..=8 => json!({ "type": "stockCounted", "itemId": self.one_of('i', 4), "qty": self.int(0, 20) }),
            9 | 10 => {
                json!({ "type": "stockReceived", "itemId": self.one_of('i', 4), "qty": self.int(0, 20) })
            }
            11 | 12 => {
                json!({ "type": "customerSaved", "customerId": self.one_of('c', 3), "name": self.one_of('n', 9) })
            }
            13 | 14 => {
                let id = self.one_of('c', 3);
                self.paid(json!({ "type": "debtPaid", "customerId": id }))
            }
            15 => {
                let kind = self.one_of('k', 3);
                self.paid(json!({ "type": "spent", "kind": kind }))
            }
            16 => {
                json!({ "type": "supplierBilled", "name": self.one_of('f', 2), "amount": self.int(0, 900) })
            }
            17 => {
                let name = self.one_of('f', 2);
                self.paid(json!({ "type": "supplierPaid", "name": name }))
            }
            18 => {
                json!({ "type": "shiftClosed", "countedU": self.int(0, 900), "countedL": self.int(0, 900) })
            }
            19 => json!({ "type": "rateSet", "rate": self.int(1, 100_000) }),
            20 => {
                json!({ "type": "optionsSet", "options": { "print": self.chance(50), "cashierDiscount": self.chance(50),
                    "blindCount": self.chance(50) } })
            }
            46 | 47 => self.debt_before(),
            48 | 49 => {
                json!({ "type": "cashTaken", "tookU": self.int(0, 900), "tookL": self.int(0, 900), "note": "n",
                        "rate": self.int(1, 100_000) })
            }
            21..=30 | 50..=54 => json!({ "type": "refunded", "saleId": self.one_of('s', 15) }),
            _ => self.sale(),
        }
    }

    /// What a till sends next: new events, mostly followed by taking the last one back, and some it sent before.
    pub fn call(&mut self, world: &World, sent: &mut Vec<ShopEvent>) -> Vec<ShopEvent> {
        let mut call = Vec::new();
        for _ in 0..self.int(1, 7) {
            let event = if self.chance(8) && !sent.is_empty() {
                self.event(sent).unwrap().clone()
            } else {
                let last = if self.chance(75) {
                    sent.last()
                } else {
                    self.event(sent)
                };
                let body = last.filter(|_| self.chance(25)).map(undone);
                // Two or three days, and not in order
                let at = START + self.int(0, 60) * 3_600_000;
                let body = body.unwrap_or_else(|| self.body());
                world.event_at(at, body)
            };
            sent.push(event.clone());
            call.push(event);
        }
        call
    }
}

async fn live(world: &World, seed: u64) {
    let mut dice = Dice::new(seed);
    let mut tills: Vec<(Till, Vec<ShopEvent>)> = Vec::new();
    for _ in 0..3 {
        tills.push((world.till().await, Vec::new()));
    }
    for n in 0..CALLS {
        if n == CALLS / 2 {
            // The first till is replaced; the new one knows, sends and takes back what the old one did.
            world.revoke(tills[0].0).await;
            tills[0].0 = world.till().await;
        }
        let which = usize::try_from(dice.int(0, 2)).unwrap();
        let (till, sent) = &mut tills[which];
        let call = dice.call(world, sent);
        world.send(*till, &call).await;
        world.assert_adds_up(&format!("seed {seed}, call {n}")).await;
    }
}

#[sqlx::test]
async fn read_tables_say_what_the_events_add_up_to(db: PgPool) {
    let mut world = World::new(db).await;
    for seed in 0..HISTORIES {
        live(&world, seed).await;
        world = world.next().await;
    }
    let undone = world
        .count("select count(*) from events where type = 'undone' and $1::uuid is not null")
        .await;
    assert!(undone > 500, "only {undone} were taken back");
    let sales = "select count(*) from sales where refunded and $1::uuid is not null";
    let refunded = world.count(sales).await;
    assert!(refunded > 100, "only {refunded} were refunded");
}

#[test]
fn a_random_sale_is_one_the_server_takes() {
    let mut dice = Dice::new(1);
    for _ in 0..2000 {
        let mut sale = dice.sale();
        sale["id"] = json!(uuid::Uuid::nil());
        sale["by"] = json!(uuid::Uuid::nil());
        sale["at"] = json!(START);
        let event = mahalli_domain::check::read(&sale, START).unwrap();
        assert!(matches!(event.body, Body::Sold(_)));
    }
}
