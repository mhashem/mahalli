//! What an owner asks over WhatsApp. Reading it needs no model: a digit or a common word is enough, and what is not
//! clear is `None`.

use crate::phone::ascii_digit;

/// One of our reports.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Question {
    Today,
    Yesterday,
    LowStock,
}

/// Words as [`words`] leaves them.
const TODAY: &[&str] = &[
    "اليوم",
    "لليوم",
    "باليوم",
    "today",
    "todays",
    "lyom",
    "alyom",
    "elyom",
    "lyoum",
    "elyoum",
];
const YESTERDAY: &[&str] = &[
    "مبارح",
    "امبارح",
    "لمبارح",
    "البارح",
    "البارحه",
    "امس",
    "yesterday",
    "yesterdays",
    "mbere7",
    "mbareh",
    "mbare7",
    "embere7",
    "embare7",
    "embareh",
];
const LOW_STOCK: &[&str] = &[
    "ناقص",
    "ناقصنا",
    "ناقصني",
    "ناقصه",
    "نواقص",
    "النواقص",
    "يخلص",
    "بيخلص",
    "يخلصوا",
    "خلصان",
    "خلصانين",
    "مخزون",
    "المخزون",
    "stock",
    "ne2es",
    "na2es",
];
/// Before "yesterday" it makes it the day before, which is not a report.
const EARLIER: &[&str] = &["اول", "قبل", "before", "awwal", "awal"];

impl Question {
    pub const ALL: [Self; 3] = [Self::Today, Self::Yesterday, Self::LowStock];

    /// What a text asks for, when that is clear.
    #[must_use]
    pub fn read(text: &str) -> Option<Self> {
        let words = words(text);
        let words: Vec<&str> = words.split_whitespace().collect();
        if let [only] = words[..]
            && let Some(question) = by_digit(only)
        {
            return Some(question);
        }
        // "And" is written into the word: ومبارح.
        let is_in = |word: &str, list: &[&str]| {
            list.contains(&word) || word.strip_prefix('و').is_some_and(|word| list.contains(&word))
        };
        let has = |list: &[&str]| words.iter().any(|word| is_in(word, list));
        // Only as a question: alone it also means "enough".
        let ran_out = has(&["شو"]) && has(&["خلص", "خلصت", "خلصوا"]);
        if ran_out || has(LOW_STOCK) {
            return Some(Self::LowStock);
        }
        match (has(TODAY), has(YESTERDAY) && !has(EARLIER)) {
            (true, false) if !has(YESTERDAY) => Some(Self::Today),
            (false, true) => Some(Self::Yesterday),
            _ => None,
        }
    }

    /// The word an assistant must pick, to the letter.
    #[must_use]
    pub const fn name(self) -> &'static str {
        match self {
            Self::Today => "today",
            Self::Yesterday => "yesterday",
            Self::LowStock => "low_stock",
        }
    }

    #[must_use]
    pub fn named(name: &str) -> Option<Self> {
        Self::ALL.into_iter().find(|question| question.name() == name)
    }
}

fn by_digit(word: &str) -> Option<Question> {
    match word {
        "1" => Some(Question::Today),
        "2" => Some(Question::Yesterday),
        "3" => Some(Question::LowStock),
        _ => None,
    }
}

/// The words of a text with one space between them, each in one way of writing.
fn words(text: &str) -> String {
    let letters = text.chars().filter(|c| !is_mark(*c)).flat_map(char::to_lowercase);
    letters
        .map(plain)
        .map(|c| if c.is_alphanumeric() { c } else { ' ' })
        .collect()
}

/// The vowels and the long line of Arabic, the invisible marks of direction, and what makes a digit a picture.
const fn is_mark(c: char) -> bool {
    matches!(c, '\u{0640}' | '\u{061c}' | '\u{064b}'..='\u{065f}' | '\u{0670}' | '\u{200b}'..='\u{200f}' | '\u{202a}'..='\u{202e}'
        | '\u{2066}'..='\u{2069}' | '\u{fe0f}' | '\u{20e3}')
}

fn plain(c: char) -> char {
    match c {
        'أ' | 'إ' | 'آ' | 'ٱ' => 'ا',
        'ة' => 'ه',
        'ى' => 'ي',
        _ => ascii_digit(c),
    }
}
