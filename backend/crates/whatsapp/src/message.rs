use serde::{Deserialize, Serialize};

/// What we send. It waits in the outbox in this shape.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Message {
    /// Meta takes it only within 24 hours after the person wrote to us.
    Text { body: String },
    /// The approved template of the daily summary, with what goes in its places. It may go out at any time.
    Summary { params: Vec<String> },
}

/// A text for one place of a template, where Meta refuses line breaks, tabs, many spaces and nothing at all.
#[must_use]
pub fn one_line(text: &str) -> String {
    let text = text.replace(char::is_control, " ");
    let words: Vec<&str> = text.split_whitespace().collect();
    if words.is_empty() {
        "-".into()
    } else {
        words.join(" ")
    }
}
