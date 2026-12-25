//! The invoices as a file for a spreadsheet, with the columns of the till's own file (`web/src/domain/report.ts`).
//!
//! It is read from the database in parts as it is sent, so its length costs no memory, and a slow line keeps no
//! connection to the database busy.
use axum::body::Body;
use axum::extract::State;
use axum::http::header;
use axum::response::{IntoResponse, Response};
use futures_util::stream;
use mahalli_domain::event::Pay;
use mahalli_domain::invoice::invoice_label;
use mahalli_domain::money::to_lira;
use mahalli_store::reports::{self, Days, Invoice, Place};
use mahalli_store::{Actor, Error};
use uuid::Uuid;

use super::{Asked, write_day};
use crate::auth::SignedIn;
use crate::error::Result;
use crate::extract::Params;
use crate::state::AppState;

/// Excel takes a file for UTF-8 only with the mark in front.
const HEAD: &str =
    "\u{feff}الفرع,فاتورة,التاريخ,مين باع,كيف دفع,المجموع بالدولار,سعر الصرف,المجموع بالليرة,مرتجعة\r\n";
/// Invoices in memory at once.
const PART: i64 = 1000;

pub async fn get(
    State(app): State<AppState>,
    who: SignedIn,
    Params(asked): Params<Asked>,
) -> Result<Response> {
    let days = asked.days(&app, &who.actor).await?;
    let source = Source {
        app,
        actor: who.actor,
        branch: asked.branch,
        days,
    };
    // Read before the answer begins, so a refusal is still an error and not half a file.
    let first = source.part(None).await?;
    let file = File {
        source,
        text: HEAD.to_owned(),
        rows: Some(first),
        sum: 0,
    };
    let name = format!(
        "attachment; filename=\"mahalli-{}-{}.csv\"",
        write_day(days.from),
        write_day(days.to)
    );
    let headers = [
        (header::CONTENT_TYPE, "text/csv; charset=utf-8".to_owned()),
        (header::CONTENT_DISPOSITION, name),
    ];
    let body = Body::from_stream(stream::try_unfold(file, File::next));
    Ok((headers, body).into_response())
}

struct Source {
    app: AppState,
    actor: Actor,
    branch: Option<Uuid>,
    days: Days,
}

impl Source {
    async fn part(&self, after: Option<Place>) -> mahalli_store::Result<Vec<Invoice>> {
        reports::invoices(&self.app.db, &self.actor, self.branch, self.days, after, PART).await
    }
}

struct File {
    source: Source,
    /// What comes before the next rows.
    text: String,
    /// The rows to write next. `None`: the file is complete.
    rows: Option<Vec<Invoice>>,
    /// Cents of the sales that count.
    sum: i64,
}

impl File {
    /// An error cuts the download off, so the browser says that it failed.
    async fn next(mut self) -> std::result::Result<Option<(String, Self)>, Error> {
        let Some(rows) = self.rows.take() else {
            return Ok(None);
        };
        let mut text = std::mem::take(&mut self.text);
        for invoice in &rows {
            write_row(&mut text, invoice);
            self.sum += if invoice.refunded { 0 } else { invoice.total };
        }
        let is_full = i64::try_from(rows.len()) == Ok(PART);
        if let Some(last) = rows.last().filter(|_| is_full) {
            let next = self.source.part(Some(last.place())).await;
            self.rows =
                Some(next.inspect_err(|error| tracing::error!(%error, "a file of invoices was cut off"))?);
        } else {
            text += &format!("مجموع المبيعات,,,,,{},,,\r\n", dollars(self.sum));
        }
        Ok(Some((text, self)))
    }
}

fn write_row(text: &mut String, x: &Invoice) {
    let cells = [
        cell(&x.branch.name),
        invoice_label(x.no),
        x.local_time.clone(),
        cell(x.by.name.as_deref().unwrap_or("مش معروف")),
        pay_name(x.pay).to_owned(),
        dollars(x.total),
        x.rate.to_string(),
        to_lira(x.total, x.rate).to_string(),
        if x.refunded { "إيه" } else { "" }.to_owned(),
    ];
    *text += &cells.join(",");
    *text += "\r\n";
}

const fn pay_name(pay: Pay) -> &'static str {
    match pay {
        Pay::Usd => "كاش دولار",
        Pay::Lbp => "كاش ليرة",
        Pay::Card => "بطاقة",
        Pay::Debt => "عالدفتر",
    }
}

/// For a sum of zero or more.
fn dollars(cents: i64) -> String {
    format!("{}.{:02}", cents / 100, cents % 100)
}

const fn starts_formula(c: char) -> bool {
    matches!(c, '=' | '+' | '-' | '@' | '\t' | '\r' | '＝' | '＋' | '－' | '＠')
}

/// Where a program may cut a line into cells, whatever the quotes say: that depends on the country it is set to.
const fn ends_cell(c: char) -> bool {
    matches!(c, ',' | ';' | '\t' | '\r' | '\n' | '"')
}

/// A text that people typed. What would begin a formula gets a `'` before it, so a name can never run.
fn cell(typed: &str) -> String {
    let mut safe = String::with_capacity(typed.len());
    let mut at_start = true;
    for c in typed.chars() {
        if at_start && starts_formula(c) {
            safe.push('\'');
        }
        at_start = ends_cell(c);
        safe.push(c);
    }
    if safe.contains(ends_cell) {
        format!("\"{}\"", safe.replace('"', "\"\""))
    } else {
        safe
    }
}
