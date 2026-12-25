//! The number of an invoice as people see it. A till makes it: its own number times a million, plus its own counter.

const SERIES: i64 = 1_000_000;

/// `2-1003` is the invoice 1003 of till 2. Those from before tills had their own are shown as they are. The marks around
/// it keep its order among Arabic words, and keep a spreadsheet from reading a date.
#[must_use]
pub fn invoice_label(no: i64) -> String {
    if no < SERIES {
        no.to_string()
    } else {
        format!("\u{2066}{}-{}\u{2069}", no / SERIES, no % SERIES)
    }
}
