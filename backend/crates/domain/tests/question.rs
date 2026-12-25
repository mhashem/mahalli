//! What people write to the shop's WhatsApp number, and which report it asks for.
use mahalli_domain::question::Question::{self, LowStock, Today, Yesterday};

#[test]
fn a_digit_in_either_script_picks_a_report() {
    for (texts, question) in [
        (["1", "١", "۱", " 1. ", "1️⃣", "\u{200f}1\u{200f}"], Today),
        (["2", "٢", "۲", "(2)", "2️⃣", "2\n"], Yesterday),
        (["3", "٣", "۳", "3!", "3️⃣", "٣."], LowStock),
    ] {
        for text in texts {
            assert_eq!(Question::read(text), Some(question), "{text:?}");
        }
    }
}

#[test]
fn words_pick_a_report() {
    for (texts, question) in [
        (
            &[
                "قديش بعنا اليوم؟",
                "مبيعات اليَوم",
                "Today",
                "sales today?",
                "adde b3na lyom",
                "واليوم؟",
            ][..],
            Today,
        ),
        (
            &[
                "مبارح",
                "قديش بعت امبارح",
                "مبيعات أمس",
                "البارحة",
                "YESTERDAY'S sales",
                "mbere7",
                "ومبارح؟",
                "مبيعات لمبارح",
                "م\u{61c}بارح",
            ],
            Yesterday,
        ),
        (
            &[
                "شو ناقصنا",
                "شو قرّب يخلص؟",
                "شو خلص اليوم",
                "المخزون",
                "النواقص",
                "low stock",
            ],
            LowStock,
        ),
    ] {
        for text in texts {
            assert_eq!(Question::read(text), Some(question), "{text:?}");
        }
    }
}

#[test]
fn anything_else_picks_none() {
    for text in [
        "",
        "   ",
        "0",
        "4",
        "12",
        "11",
        "1 2",
        "مرحبا",
        "خلص شكرا",
        "قديش بعنا هالشهر",
        "أول مبارح",
        "اليوم أحسن من مبارح؟",
        "قديش بعنا اليوم ومبارح",
        "👍",
    ] {
        assert_eq!(Question::read(text), None, "{text:?}");
    }
}

#[test]
fn a_name_must_be_exactly_one_of_ours() {
    for question in Question::ALL {
        assert_eq!(Question::named(question.name()), Some(question));
    }
    for name in [
        "",
        "Today",
        "today\n",
        " today",
        "sales are $500",
        "month",
        "today yesterday",
    ] {
        assert_eq!(Question::named(name), None, "{name:?}");
    }
}
