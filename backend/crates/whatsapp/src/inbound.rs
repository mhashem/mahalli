//! What people wrote, out of a call of Meta's.
use mahalli_domain::phone::Phone;
use serde_json::Value;

/// More than any question needs.
const LONGEST_TEXT: usize = 1000;
const LONGEST_ID: usize = 200;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Inbound {
    /// Meta's id of the message. The same one can come more than once.
    pub id: String,
    pub phone: Phone,
    /// Empty for a picture, a voice message and the like.
    pub text: String,
}

/// The messages to our number. What is not as expected is left out, so that it cannot hold up the rest.
#[must_use]
pub fn read(body: &[u8], phone_number_id: &str) -> Vec<Inbound> {
    let body: Value = serde_json::from_slice(body).unwrap_or_default();
    list(&body["entry"])
        .flat_map(|entry| list(&entry["changes"]))
        .map(|change| &change["value"])
        .filter(|value| value["metadata"]["phone_number_id"] == phone_number_id)
        .flat_map(|value| list(&value["messages"]))
        .filter_map(message)
        .collect()
}

fn list(value: &Value) -> impl Iterator<Item = &Value> {
    value.as_array().into_iter().flatten()
}

fn message(message: &Value) -> Option<Inbound> {
    // A thumb under our answer is not a question.
    if message["type"] == "reaction" {
        return None;
    }
    let id = message["id"].as_str()?;
    let fits = (1..=LONGEST_ID).contains(&id.len()) && !id.contains('\0');
    let phone = Phone::parse(&format!("+{}", message["from"].as_str()?))?;
    let text = message["text"]["body"]
        .as_str()
        .or_else(|| message["button"]["text"].as_str())
        .unwrap_or_default();
    fits.then(|| Inbound {
        id: id.to_owned(),
        phone,
        // PostgreSQL cannot store a zero in a text.
        text: text.chars().filter(|c| *c != '\0').take(LONGEST_TEXT).collect(),
    })
}
