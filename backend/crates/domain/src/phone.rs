//! One way to write each phone number, however people type it.

const LEBANON: &str = "961";

/// A phone in E.164: `+`, country code, number.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Phone(String);

impl Phone {
    /// Reads `03 123 456`, `+961 3 123456`, `009613123456` and the like. A number without a country code is
    /// Lebanese. `None` when it cannot be a phone.
    pub fn parse(typed: &str) -> Option<Self> {
        let typed: String = typed
            .chars()
            .filter(|c| !is_separator(*c))
            .map(ascii_digit)
            .collect();
        let (international, digits) = split_prefix(&typed);
        if !digits.bytes().all(|b| b.is_ascii_digit()) {
            return None;
        }
        match digits.strip_prefix(LEBANON) {
            Some(national) if international || digits.len() > 8 => lebanese(national),
            _ if international => foreign(digits),
            _ => lebanese(digits),
        }
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }
}

/// What was typed of a phone, in a form that is found inside the stored one: digits, without the zeros that
/// are only dialled. `None` when it is not a phone.
pub fn part(typed: &str) -> Option<String> {
    let digits: String = typed
        .chars()
        .filter(|c| !is_separator(*c) && *c != '+')
        .map(ascii_digit)
        .collect();
    let digits = without_dialled_zero(typed, digits.trim_start_matches('0'));
    let fits = !digits.is_empty() && digits.bytes().all(|b| b.is_ascii_digit());
    fits.then_some(digits)
}

/// `+961 03 …`: people write the zero after the country code too. Without a sign that a country code was meant,
/// 9610 can be the middle of a number and stays.
fn without_dialled_zero(typed: &str, digits: &str) -> String {
    let (international, _) = split_prefix(typed.trim_start_matches(is_separator));
    match digits.strip_prefix(LEBANON).and_then(|n| n.strip_prefix('0')) {
        Some(national) if international || digits.len() > 8 => format!("{LEBANON}{national}"),
        _ => digits.to_owned(),
    }
}

/// Turns Arabic and Persian digits into 0-9 and leaves every other character.
pub fn ascii_digit(c: char) -> char {
    let value = match c {
        '\u{0660}'..='\u{0669}' => u32::from(c) - 0x0660,
        '\u{06f0}'..='\u{06f9}' => u32::from(c) - 0x06f0,
        _ => return c,
    };
    char::from_digit(value, 10).unwrap_or(c)
}

/// Spaces, dashes, dots, brackets, and the invisible direction marks that come with a copied Arabic text.
fn is_separator(c: char) -> bool {
    c.is_whitespace()
        || matches!(c, '-' | '.' | '(' | ')' | '\u{200e}' | '\u{200f}' | '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}')
}

fn split_prefix(typed: &str) -> (bool, &str) {
    match typed.strip_prefix('+').or_else(|| typed.strip_prefix("00")) {
        Some(digits) => (true, digits),
        None => (false, typed),
    }
}

/// Seven digits after the zero that is only dialled inside the country, or eight for the 7x and 8x mobiles.
fn lebanese(national: &str) -> Option<Phone> {
    let number = national.strip_prefix('0').unwrap_or(national);
    let fits = match number.len() {
        7 => !number.starts_with('0'),
        8 => number.starts_with(['7', '8']),
        _ => false,
    };
    fits.then(|| Phone(format!("+{LEBANON}{number}")))
}

fn foreign(digits: &str) -> Option<Phone> {
    let fits = (8..=15).contains(&digits.len()) && !digits.starts_with('0');
    fits.then(|| Phone(format!("+{digits}")))
}
