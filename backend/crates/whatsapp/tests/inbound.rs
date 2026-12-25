//! What is taken from a call of Meta's, and whose call it is.
use mahalli_whatsapp::inbound::{self, Inbound};
use mahalli_whatsapp::signature::is_signed;
use serde_json::{Value, json};

const OURS: &str = "1000001";

fn call(number: &str, messages: &Value) -> Vec<u8> {
    let value = json!({ "messaging_product": "whatsapp", "metadata": { "phone_number_id": number }, "messages": messages });
    json!({ "object": "whatsapp_business_account",
            "entry": [{ "id": "1", "changes": [{ "field": "messages", "value": value }] }] })
    .to_string()
    .into_bytes()
}

fn texts(found: &[Inbound]) -> Vec<(&str, &str, &str)> {
    found
        .iter()
        .map(|x| (x.id.as_str(), x.phone.as_str(), x.text.as_str()))
        .collect()
}

/// The example is made with `openssl dgst -sha256 -hmac key`, not with our own code.
#[test]
fn a_signature_is_the_hmac_of_the_body() {
    let body = b"The quick brown fox jumps over the lazy dog";
    let right = "sha256=f7bc83f430538424b13298e6aa6fb143ef4d59a14946175997479dbc2d1a3cd8";
    assert!(is_signed("key", body, Some(right)));
    assert!(!is_signed("another", body, Some(right)));
    assert!(!is_signed("key", b"another body", Some(right)));
    let last_changed = format!("{}9", &right[..right.len() - 1]);
    let first_changed = right.replace("=f7", "=e7");
    let wrong = [
        "",
        "sha256=",
        &right[..right.len() - 2],
        &right[..right.len() - 1],
        &right["sha256=".len()..],
        &last_changed,
        &first_changed,
        "sha256=zz",
        &format!("{right}00"),
    ];
    for header in wrong {
        assert!(!is_signed("key", body, Some(header)), "{header}");
    }
    assert!(!is_signed("key", body, None));
}

#[test]
fn it_reads_texts_and_buttons() {
    let found = inbound::read(
        &call(
            OURS,
            &json!([
                { "id": "a", "from": "9613000001", "timestamp": "1", "type": "text", "text": { "body": "1" } },
                { "id": "b", "from": "9613000001", "type": "button", "button": { "text": "مبارح", "payload": "x" } },
                { "id": "c", "from": "9613000001", "type": "image", "image": { "id": "5" } },
            ]),
        ),
        OURS,
    );
    let phone = "+9613000001";
    assert_eq!(
        texts(&found),
        [("a", phone, "1"), ("b", phone, "مبارح"), ("c", phone, "")]
    );
}

#[test]
fn it_leaves_what_is_not_a_question_to_us() {
    let good = json!({ "id": "a", "from": "9613000001", "type": "text", "text": { "body": "1" } });
    assert_eq!(inbound::read(&call("1000002", &json!([good])), OURS).len(), 0);
    let bad = json!([
        { "from": "9613000001", "type": "text" },
        { "id": "b", "type": "text", "text": { "body": "1" } },
        { "id": "c", "from": "nobody", "type": "text", "text": { "body": "1" } },
        { "id": "d", "from": "9613000001", "type": "reaction", "reaction": { "emoji": "👍" } },
        { "id": "x".repeat(201), "from": "9613000001", "type": "text", "text": { "body": "1" } },
        { "id": "e\u{0}", "from": "9613000001", "type": "text", "text": { "body": "1" } },
        7,
        good,
    ]);
    assert_eq!(
        texts(&inbound::read(&call(OURS, &bad), OURS)),
        [("a", "+9613000001", "1")]
    );
    for body in [
        "",
        "[]",
        "{}",
        "not json",
        r#"{"entry":[{"changes":[{"value":{"statuses":[{}]}}]}]}"#,
    ] {
        assert_eq!(inbound::read(body.as_bytes(), OURS).len(), 0, "{body}");
    }
}

#[test]
fn a_text_is_made_fit_to_store() {
    let long = format!("a\u{0}b{}", "ي".repeat(5000));
    let message = json!([{ "id": "a", "from": "9613000001", "type": "text", "text": { "body": long } }]);
    let found = inbound::read(&call(OURS, &message), OURS);
    assert!(found[0].text.starts_with("abي"));
    assert_eq!(found[0].text.chars().count(), 1000);
}
