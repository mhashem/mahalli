//! The words that go out. Every number in them comes from `mahalli_store::reports`, as in the portal.
use mahalli_domain::money::usd_text;
use mahalli_domain::question::Question;
use mahalli_store::reports::{self, BranchSales, Days, Summary};
use mahalli_store::whatsapp::summaries::Due;
use mahalli_store::{Actor, PgPool, Result, branches};
use mahalli_whatsapp::one_line;
use time::{Date, OffsetDateTime};

use crate::reports::attention::{apart, low_stock_text};
use crate::reports::write_day;

pub const MENU: &str = "أهلا! ابعتلي رقم:\n1 مبيعات اليوم\n2 مبيعات مبارح\n3 شو قرّب يخلص";
/// The same for everyone we do not answer, whatever the reason.
pub const STRANGER: &str =
    "أهلا! هالرقم لأصحاب المحلات اللي عنّا. إذا إنت منهم، ابعت من نفس التلفون اللي بتفوت فيه عالحساب";
/// Once in an hour, and then nothing until it is over.
pub const ENOUGH: &str = "سألتنا كتير بهالساعة، نطور شوي وارجع اسألنا";
const NO_BRANCH: &str = "ما في فرع معطى إلك بعد، احكي صاحب المحل";

/// Meta takes 4096 letters in a text and about 1000 in a template: these keep us under both.
const MOST_LINES: usize = 25;
const MOST_IN_TEMPLATE: usize = 8;
const LONGEST_NAME: usize = 40;

pub async fn answer(db: &PgPool, actor: &Actor, question: Question, now: OffsetDateTime) -> Result<String> {
    let today = reports::today(db, actor, None, now).await?;
    match question {
        Question::Today => sales(db, actor, "مبيعات اليوم", today).await,
        Question::Yesterday => sales(db, actor, "مبيعات مبارح", before(today)).await,
        Question::LowStock => low_stock(db, actor, now).await,
    }
}

fn before(day: Date) -> Date {
    day.previous_day().unwrap_or(day)
}

async fn of_day(db: &PgPool, actor: &Actor, day: Date) -> Result<Summary> {
    reports::summary(db, actor, None, Days { from: day, to: day }).await
}

async fn sales(db: &PgPool, actor: &Actor, title: &str, day: Date) -> Result<String> {
    let sum = of_day(db, actor, day).await?;
    if sum.branches.is_empty() {
        return Ok(NO_BRANCH.into());
    }
    let mut lines = vec![
        format!("{title}، {}", write_day(day)),
        format!("المجموع: {}", usd_text(sum.sales)),
        format!("الفواتير: {}", sum.count),
        format!("الربح قبل المصاريف: {}", usd_text(sum.profit)),
        format!("المصاريف: {}", usd_text(sum.spent)),
    ];
    if sum.branches.len() > 1 {
        lines.push(String::new());
        lines.extend(
            sum.branches
                .iter()
                .take(MOST_LINES)
                .map(|b| format!("• {}", of_branch(b))),
        );
        lines.extend(more(sum.branches.len(), MOST_LINES));
    }
    Ok(lines.join("\n"))
}

fn of_branch(branch: &BranchSales) -> String {
    format!("{}: {}", apart(&short(&branch.name)), usd_text(branch.sales))
}

async fn low_stock(db: &PgPool, actor: &Actor, now: OffsetDateTime) -> Result<String> {
    let has_several = match branches::list(db, actor).await?.len() {
        0 => return Ok(NO_BRANCH.into()),
        count => count > 1,
    };
    let found = reports::attention(db, actor, now).await?.low_stock;
    if found.count == 0 {
        return Ok("ما في شي قرّب يخلص".into());
    }
    let mut lines = vec![format!("بدّها طلب: {}", found.count)];
    lines.extend(found.named.iter().take(MOST_LINES).map(|(branch, item)| {
        let text = low_stock_text(&short(&item.name), item.stock);
        if has_several {
            format!("• {text} ({})", apart(&short(&branch.name)))
        } else {
            format!("• {text}")
        }
    }));
    lines.extend(more(usize::try_from(found.count).unwrap_or_default(), MOST_LINES));
    Ok(lines.join("\n"))
}

fn more(all: usize, shown: usize) -> Option<String> {
    (all > shown).then(|| format!("وفي {} غيرهم", all - shown))
}

/// What goes in the places of the template in docs/whatsapp.md, in its order. An hour before noon is for the day that
/// ended, a later one for the day that runs.
pub async fn summary(db: &PgPool, due: &Due) -> Result<Vec<String>> {
    let day = if due.hour < 12 { before(due.day) } else { due.day };
    let sum = of_day(db, &due.actor, day).await?;
    let mut branches: Vec<String> = sum
        .branches
        .iter()
        .take(MOST_IN_TEMPLATE)
        .map(|b| one_line(&of_branch(b)))
        .collect();
    branches.extend(more(sum.branches.len(), MOST_IN_TEMPLATE));
    Ok(vec![
        one_line(&short(&due.name)),
        write_day(day),
        usd_text(sum.sales),
        sum.count.to_string(),
        branches.join("، "),
    ])
}

fn short(name: &str) -> String {
    let mut short: String = name.chars().take(LONGEST_NAME).collect();
    if short.len() < name.len() {
        short.push('…');
    }
    short
}
