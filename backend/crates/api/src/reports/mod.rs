//! What owners and managers see of their shops. The numbers are `mahalli_store::reports`.
pub(crate) mod attention;
mod csv;
mod invoices;
mod summary;

use mahalli_store::Actor;
use mahalli_store::reports::{self, Days};
use serde::{Deserialize, Serialize};
use time::Date;
use time::format_description::BorrowedFormatItem;
use time::macros::format_description;
use uuid::Uuid;

use crate::error::{ApiError, Result};
use crate::router::{Auth, Routes};
use crate::state::AppState;

const DAY: &[BorrowedFormatItem<'_>] = format_description!("[year]-[month]-[day]");
const DAY_LENGTH: usize = "2026-01-31".len();
/// A year and a month, to compare a year with.
const MOST_DAYS: i64 = 400;

pub fn routes() -> Routes {
    Routes::default()
        .get("/reports/summary", Auth::User, summary::get)
        .get("/reports/invoices", Auth::User, invoices::get)
        .get("/reports/invoices.csv", Auth::User, csv::get)
        .get("/reports/attention", Auth::User, attention::get)
}

/// What every report but `attention` can be asked for.
#[derive(Deserialize)]
struct Asked {
    from: Option<String>,
    to: Option<String>,
    branch: Option<Uuid>,
}

impl Asked {
    /// Until today when no end is given, and that day alone when no beginning is.
    async fn days(&self, app: &AppState, actor: &Actor) -> Result<Days> {
        let from = self.from.as_deref().map(read_day).transpose()?;
        let to = match self.to.as_deref() {
            Some(typed) => read_day(typed)?,
            None => reports::today(&app.db, actor, self.branch, app.clock.now()).await?,
        };
        let from = from.unwrap_or(to);
        if (0..MOST_DAYS).contains(&(to - from).whole_days()) {
            Ok(Days { from, to })
        } else {
            Err(ApiError::BadRequest("اختار من يوم لـ 400 يوم، الأول قبل الآخر"))
        }
    }
}

fn read_day(typed: &str) -> Result<Date> {
    // The length keeps out signs, and with them years that the database does not have.
    let day = Date::parse(typed, DAY).ok().filter(|_| typed.len() == DAY_LENGTH);
    day.ok_or(ApiError::BadRequest("اكتب النهار متل 2026-01-31"))
}

pub(crate) fn write_day(day: Date) -> String {
    format!("{:04}-{:02}-{:02}", day.year(), u8::from(day.month()), day.day())
}

#[derive(Serialize)]
struct Person {
    id: Uuid,
    name: Option<String>,
}

impl From<reports::Person> for Person {
    fn from(person: reports::Person) -> Self {
        Self {
            id: person.id,
            name: person.name,
        }
    }
}
