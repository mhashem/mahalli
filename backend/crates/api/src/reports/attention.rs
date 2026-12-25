use axum::Json;
use axum::extract::State;
use mahalli_domain::money::{lbp_text, to_lira, usd_text};
use mahalli_store::reports::{self, Alert, Debt, LowItem, ShortDrawer, SilentTill};
use serde::Serialize;
use uuid::Uuid;

use super::Person;
use crate::auth::SignedIn;
use crate::branches::millis;
use crate::error::Result;
use crate::state::AppState;

#[derive(Serialize)]
pub struct Attention {
    counts: Counts,
    items: Vec<Item>,
}

#[derive(Serialize)]
struct Counts {
    offline: i64,
    short_drawer: i64,
    low_stock: i64,
    debt: i64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Item {
    #[serde(flatten)]
    about: About,
    branch_id: Uuid,
    branch_name: String,
    text: String,
}

#[derive(Serialize)]
#[serde(tag = "kind", rename_all = "snake_case", rename_all_fields = "camelCase")]
enum About {
    Offline {
        device_id: Uuid,
        name: String,
        last_seen_at: Option<i64>,
        pending: i32,
    },
    ShortDrawer {
        at: i64,
        by: Person,
        diff_u: i64,
        diff_l: i64,
    },
    LowStock {
        item_id: String,
        name: String,
        stock: i64,
        min: i64,
    },
    Debt {
        customer_id: String,
        name: String,
        balance: i64,
        /// For the text only.
        #[serde(skip)]
        rate: i64,
        since: i64,
    },
}

pub async fn get(State(app): State<AppState>, who: SignedIn) -> Result<Json<Attention>> {
    let found = reports::attention(&app.db, &who.actor, app.clock.now()).await?;
    let counts = Counts {
        offline: found.offline.count,
        short_drawer: found.short_drawer.count,
        low_stock: found.low_stock.count,
        debt: found.debt.count,
    };
    let mut items = Vec::new();
    add(&mut items, found.offline);
    add(&mut items, found.short_drawer);
    add(&mut items, found.low_stock);
    add(&mut items, found.debt);
    Ok(Json(Attention { counts, items }))
}

fn add<T: Into<About>>(items: &mut Vec<Item>, alert: Alert<T>) {
    items.extend(alert.named.into_iter().map(|(branch, what)| {
        let about: About = what.into();
        Item {
            text: about.text(),
            about,
            branch_id: branch.id,
            branch_name: branch.name,
        }
    }));
}

impl About {
    /// In the words of design/voice.md.
    fn text(&self) -> String {
        match self {
            Self::Offline {
                name,
                last_seen_at: Some(_),
                ..
            } => format!("{} بلا اتصال من أكتر من يوم", apart(name)),
            Self::Offline { name, .. } => format!("{} انربط وما اتصل بعد", apart(name)),
            Self::ShortDrawer { diff_u, diff_l, .. } => {
                let short_u = (*diff_u < 0).then(|| usd_text(-diff_u));
                let short_l = (*diff_l < 0).then(|| lbp_text(-diff_l));
                let short: Vec<String> = short_u.into_iter().chain(short_l).collect();
                format!("الدرج طلع ناقص {}", short.join(" و"))
            }
            Self::LowStock { name, stock, .. } => low_stock_text(name, *stock),
            Self::Debt {
                name, balance, rate, ..
            } => {
                let (name, owes) = (apart(name), usd_text(*balance));
                let lira = lbp_text(to_lira(*balance, *rate));
                format!("{name} عليه {owes} ({lira})، وما دفع من أكتر من 3 أسابيع")
            }
        }
    }
}

pub(crate) fn low_stock_text(name: &str, stock: i64) -> String {
    if stock <= 0 {
        format!("{} خلص", apart(name))
    } else {
        format!("{} قرّب يخلص، باقي {stock}", apart(name))
    }
}

/// A name in its own direction, so an English one does not turn the words around it.
pub(crate) fn apart(name: &str) -> String {
    format!("\u{2068}{name}\u{2069}")
}

impl From<SilentTill> for About {
    fn from(till: SilentTill) -> Self {
        Self::Offline {
            device_id: till.id,
            name: till.name,
            last_seen_at: till.last_seen_at.map(millis),
            pending: till.pending,
        }
    }
}

impl From<ShortDrawer> for About {
    fn from(drawer: ShortDrawer) -> Self {
        Self::ShortDrawer {
            at: millis(drawer.at),
            by: drawer.by.into(),
            diff_u: drawer.diff_u,
            diff_l: drawer.diff_l,
        }
    }
}

impl From<LowItem> for About {
    fn from(item: LowItem) -> Self {
        Self::LowStock {
            item_id: item.id,
            name: item.name,
            stock: item.stock,
            min: item.min,
        }
    }
}

impl From<Debt> for About {
    fn from(debt: Debt) -> Self {
        Self::Debt {
            customer_id: debt.id,
            name: debt.name,
            balance: debt.balance,
            rate: debt.rate,
            since: millis(debt.since),
        }
    }
}
