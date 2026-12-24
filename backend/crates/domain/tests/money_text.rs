//! Money in a text, the same as `usd` and `lbp` in `web/src/domain/money.ts`.
use mahalli_domain::money::{lbp_text, usd_text};

#[test]
fn money_is_written_as_the_till_writes_it() {
    for (cents, text) in [
        (0, "$0.00"),
        (5, "$0.05"),
        (99_999, "$999.99"),
        (100_000, "$1,000.00"),
        (123_456_789, "$1,234,567.89"),
        (-250, "-$2.50"),
    ] {
        assert_eq!(usd_text(cents), format!("\u{2066}{text}\u{2069}"));
    }
    for (lira, text) in [
        (0, "0"),
        (1000, "1,000"),
        (100_000, "100,000"),
        (-2_000_000, "-2,000,000"),
    ] {
        assert_eq!(lbp_text(lira), format!("\u{2066}{text}\u{2069} ل.ل"));
    }
}
