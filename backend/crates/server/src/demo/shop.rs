//! The demo account: its branches, people and goods. All names, phones and barcodes are made up.
use anyhow::Context;
use mahalli_api::AppState;
use mahalli_domain::event::{Category, ItemInfo};
use serde_json::{Value, json};
use time::OffsetDateTime;
use uuid::Uuid;

use super::caller::{Portal, text};
use super::month::{Branch, Month};

pub const OWNER_PHONE: &str = "03 000 100";
pub const MANAGER_PHONE: &str = "03 000 101";
const RATE: i64 = 89_500;

pub struct Person {
    pub name: &'static str,
    pub pin: String,
}

impl Person {
    fn new(name: &'static str) -> Self {
        let pin = format!("{:04}", rand::random::<u32>() % 10_000);
        Self { name, pin }
    }
}

/// Opens the shop and lives through its month. Gives who can sell at the tills.
pub async fn open(state: AppState, password: &str, now: OffsetDateTime) -> anyhow::Result<Vec<Person>> {
    let people = ["كريم", "رنا", "علي", "مايا"].map(Person::new);
    let [owner, manager, first_cashier, second_cashier] = &people;
    let (portal, me) = sign_up(state, owner, password)
        .await
        .context("no demo was made")?;
    let shop = Shop {
        portal,
        month: Month::new(now, RATE),
        owner: text(&me, "/user/id")?.parse()?,
        square: text(&me, "/branches/0/id")?.to_owned(),
    };
    let filled = async {
        let pin = json!({ "pin": owner.pin });
        shop.portal.patch(&format!("/users/{}", shop.owner), &pin).await?;
        shop.fill_square(manager, first_cashier, password).await?;
        shop.fill_harbour(second_cashier).await
    };
    filled
        .await
        .context("the demo stopped halfway: its account is there, but not all of its month")?;
    Ok(people.into())
}

struct Shop {
    portal: Portal,
    month: Month,
    owner: Uuid,
    /// The branch that the account began with.
    square: String,
}

impl Shop {
    async fn fill_square(&self, manager: &Person, seller: &Person, password: &str) -> anyhow::Result<()> {
        let manager = json!({ "name": manager.name, "role": "manager", "phone": MANAGER_PHONE,
            "password": password, "pin": manager.pin, "branchIds": [self.square] });
        let manager = add(&self.portal, "/users", &manager).await?;
        let sellers = [cashier(&self.portal, seller, &self.square).await?, manager];
        let mut till = self.portal.link_till(&self.square, "الكاسة").await?;
        till.sync(&self.month.goods(&goods(), self.owner)).await?;
        let branch = Branch {
            seed: 1,
            sales: 48,
            sellers,
        };
        till.sync(&self.month.of(&branch, &goods())).await
    }

    /// Starts with a copy of the goods of the first branch.
    async fn fill_harbour(&self, seller: &Person) -> anyhow::Result<()> {
        let mut harbour = branch("فرع المينا", "المينا");
        harbour["copyItemsFrom"] = json!(self.square);
        let harbour = add(&self.portal, "/branches", &harbour).await?.to_string();
        let sellers = [cashier(&self.portal, seller, &harbour).await?, self.owner];
        let mut till = self.portal.link_till(&harbour, "الكاسة").await?;
        let branch = Branch {
            seed: 2,
            sales: 30,
            sellers,
        };
        till.sync(&self.month.of(&branch, &goods())).await
    }
}

fn branch(name: &str, area: &str) -> Value {
    json!({ "name": name, "area": area, "rate": RATE, "openU": 10_000, "openL": 3_000_000 })
}

async fn sign_up(state: AppState, owner: &Person, password: &str) -> anyhow::Result<(Portal, Value)> {
    let account = json!({
        "account": "دكّان الضيعة (تجربة)", "name": owner.name, "phone": OWNER_PHONE, "password": password,
        "branch": branch("فرع الساحة", "الساحة"),
    });
    Portal::sign_up(state, &account).await
}

async fn cashier(portal: &Portal, person: &Person, branch: &str) -> anyhow::Result<Uuid> {
    let body = json!({ "name": person.name, "role": "cashier", "pin": person.pin, "branchIds": [branch] });
    add(portal, "/users", &body).await
}

async fn add(portal: &Portal, path: &str, body: &Value) -> anyhow::Result<Uuid> {
    let answer = portal.post(path, body).await?;
    text(&answer, "/id")?.parse().context("not an id")
}

/// Name, category, price and cost in cents, and the count at which to order again.
type Row = (&'static str, Category, i64, i64, i64);

/// Those that sell most come first.
const GOODS: [Row; 36] = [
    ("خبز عربي", Category::Bakery, 75, 60, 20),
    ("مي صغيرة نص ليتر", Category::Drinks, 25, 14, 24),
    ("بيض كرتونة 30", Category::Food, 450, 380, 4),
    ("لبنة 500 غ", Category::Dairy, 325, 255, 5),
    ("حليب ليتر", Category::Dairy, 180, 140, 8),
    ("كولا تنكة", Category::Drinks, 75, 52, 24),
    ("شيبس وسط", Category::Food, 60, 41, 15),
    ("كعكة بسمسم", Category::Bakery, 100, 70, 6),
    ("بن مطحون 200 غ", Category::Food, 350, 265, 5),
    ("لبن 1 كغ", Category::Dairy, 220, 170, 6),
    ("شوكولا لوح", Category::Food, 90, 62, 12),
    ("عصير برتقال ليتر", Category::Drinks, 210, 155, 6),
    ("سكر 1 كغ", Category::Food, 130, 102, 8),
    ("رز 1 كغ", Category::Food, 190, 148, 8),
    ("جبنة عكاوي 500 غ", Category::Dairy, 480, 375, 4),
    ("مناقيش زعتر", Category::Bakery, 120, 70, 5),
    ("محارم علبة", Category::Clean, 110, 78, 8),
    ("معكرونة 500 غ", Category::Food, 115, 82, 8),
    ("مي كبيرة 6 قناني", Category::Drinks, 200, 150, 8),
    ("تونا علبة", Category::Food, 175, 128, 8),
    ("علكة", Category::Other, 30, 18, 20),
    ("توست", Category::Bakery, 160, 120, 4),
    ("زيت دوّار الشمس ليتر", Category::Food, 290, 235, 5),
    ("شاي 100 ظرف", Category::Food, 380, 290, 3),
    ("سائل جلي", Category::Clean, 220, 160, 4),
    ("برغل 1 كغ", Category::Food, 170, 125, 4),
    ("عدس 1 كغ", Category::Food, 230, 175, 4),
    ("حمص حب 1 كغ", Category::Food, 250, 190, 4),
    ("رب البندورة", Category::Food, 140, 102, 5),
    ("زعتر 250 غ", Category::Food, 300, 210, 3),
    ("زيت زيتون ليتر", Category::Food, 950, 760, 2),
    ("كلور ليتر", Category::Clean, 125, 85, 4),
    ("صابون بلدي", Category::Clean, 150, 100, 4),
    ("مسحوق غسيل 1 كغ", Category::Clean, 420, 325, 3),
    ("بطاريات قلم 4", Category::Other, 250, 165, 3),
    ("شمع", Category::Other, 100, 62, 3),
];

/// The barcodes begin with 2, which is kept for a shop's own use: they are of no real product.
pub fn goods() -> Vec<ItemInfo> {
    let numbered = GOODS.iter().zip(1..);
    numbered
        .map(|(&(name, cat, price, cost, min), n)| ItemInfo {
            id: format!("demo-{n}"),
            name: name.into(),
            cat,
            price,
            cost,
            min,
            barcode: format!("20000000{n:04}"),
        })
        .collect()
}
