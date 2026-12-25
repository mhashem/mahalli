use mahalli_domain::phone::{self, Phone};

fn parsed(typed: &str) -> Option<String> {
    Phone::parse(typed).map(|p| p.as_str().to_owned())
}

#[test]
fn the_ways_people_type_a_lebanese_phone_are_one_phone() {
    for typed in [
        "03 123 456",
        "+961 3 123456",
        "009613123456",
        "3123456",
        "9613123456",
        "+961 03 123 456",
        "03-123-456",
        "(03) 123.456",
        "٠٣ ١٢٣ ٤٥٦",
        "۰۳۱۲۳۴۵۶",
        "+٩٦١ ٣ ١٢٣٤٥٦",
        "\u{202a}+961 3 123 456\u{202c}",
    ] {
        assert_eq!(parsed(typed).as_deref(), Some("+9613123456"), "{typed}");
    }
}

#[test]
fn eight_digit_mobiles_keep_all_their_digits() {
    for typed in ["71 000 001", "+961 71 000 001", "0096171000001", "96171000001"] {
        assert_eq!(parsed(typed).as_deref(), Some("+96171000001"), "{typed}");
    }
}

#[test]
fn a_phone_from_another_country_needs_its_country_code() {
    assert_eq!(parsed("+33 1 00 00 00 00").as_deref(), Some("+33100000000"));
    assert_eq!(parsed("0033100000000").as_deref(), Some("+33100000000"));
}

#[test]
fn what_is_not_a_phone_is_refused() {
    for typed in [
        "",
        "+",
        "03",
        "03 123 45",
        "03 123 4567",
        "+961 3 12345",
        "+961 71 000 0011",
        "abc",
        "03 123 45x",
        "03+123456",
        "+0 123 456 789",
        "+1234567890123456",
    ] {
        assert_eq!(parsed(typed), None, "{typed}");
    }
}

#[test]
fn a_part_of_a_phone_is_found_in_the_stored_one() {
    for typed in ["03 123", "3 123456", "+961 3 123", "00961 3 1", "٠٣ ١٢٣", "456"] {
        let part = phone::part(typed).unwrap();
        assert!("+9613123456".contains(&part), "{typed}: {part}");
    }
    // The zero that is only dialled inside the country, typed after the country code.
    for typed in ["+961 03 123456", "00961 03 123", "961 03 123 456", "+961 03"] {
        let part = phone::part(typed).unwrap();
        assert!("+9613123456".contains(&part), "{typed}: {part}");
    }
    assert_eq!(
        phone::part("9610").as_deref(),
        Some("9610"),
        "the middle of a number"
    );
    for typed in ["", "0", "دكان 3", "3a"] {
        assert_eq!(phone::part(typed), None, "{typed}");
    }
}
