//! Checks on what people type. Each gives back the clean value or says what to write instead.
use std::ops::RangeInclusive;

use mahalli_domain::phone::{Phone, ascii_digit};
use time::OffsetDateTime;

use crate::error::{ApiError, Result};

const LONGEST_NAME: usize = 80;
const PASSWORD_LENGTH: RangeInclusive<usize> = 8..=128;
/// Lira for a dollar, cents and lira: far above any real shop, far below where adding could overflow.
const RATE: RangeInclusive<i64> = 1..=10_000_000;
const DRAWER_CENTS: RangeInclusive<i64> = 0..=100_000_000;
const DRAWER_LIRA: RangeInclusive<i64> = 0..=1_000_000_000_000;
/// What a plan can cost or a payment can be, and how many months it can be for.
const PRICE_CENTS: RangeInclusive<i64> = 0..=100_000_000;
const MONTHS: RangeInclusive<i32> = 1..=60;
/// How many accounts a launch offer can be for.
const PLACES: RangeInclusive<i32> = 0..=1_000_000;
const PERCENT: RangeInclusive<i32> = 0..=100;

pub fn name(typed: &str) -> Result<String> {
    let name = text(typed)?;
    if name.is_empty() {
        Err(ApiError::BadRequest("اكتب الاسم"))
    } else {
        Ok(name)
    }
}

/// A line that may be empty.
pub fn text(typed: &str) -> Result<String> {
    let text = typed.trim();
    if text.chars().count() > LONGEST_NAME || text.chars().any(char::is_control) {
        return Err(ApiError::BadRequest("اكتب شي أقصر، لحد 80 حرف"));
    }
    Ok(text.to_owned())
}

pub fn phone(typed: &str) -> Result<Phone> {
    Phone::parse(typed).ok_or(ApiError::BadRequest("اكتب رقم التلفون متل 03 123 456"))
}

pub fn new_password(typed: &str) -> Result<&str> {
    if PASSWORD_LENGTH.contains(&typed.chars().count()) {
        Ok(typed)
    } else {
        Err(ApiError::BadRequest("كلمة السر بدّها 8 حروف وطالع"))
    }
}

/// Four digits, Arabic or not.
pub fn pin(typed: &str) -> Result<String> {
    let digits: String = typed.chars().map(ascii_digit).collect();
    if digits.len() == 4 && digits.bytes().all(|b| b.is_ascii_digit()) {
        Ok(digits)
    } else {
        Err(ApiError::BadRequest("الرمز 4 أرقام"))
    }
}

pub fn rate(lira: i64) -> Result<i64> {
    within(lira, &RATE, "اكتب سعر الدولار بالليرة")
}

pub fn drawer_cents(cents: i64) -> Result<i64> {
    within(cents, &DRAWER_CENTS, "اكتب قديش في دولار بالدرج")
}

pub fn drawer_lira(lira: i64) -> Result<i64> {
    within(lira, &DRAWER_LIRA, "اكتب قديش في ليرة بالدرج")
}

pub fn price_cents(cents: i64) -> Result<i64> {
    within(cents, &PRICE_CENTS, "اكتب المبلغ بالدولار")
}

pub fn months(months: i32) -> Result<i32> {
    within(months, &MONTHS, "اكتب كم شهر، من 1 لـ 60")
}

pub fn places(places: i32) -> Result<i32> {
    within(places, &PLACES, "اكتب لكم محل العرض، من 0 لـ 1,000,000")
}

pub fn percent(pct: i32) -> Result<i32> {
    within(pct, &PERCENT, "الحسم من 0 لـ 100")
}

/// A moment in Unix milliseconds, from 1970 on: the database cannot hold every one that Rust can.
pub fn moment(millis: i64) -> Result<OffsetDateTime> {
    const WRONG: &str = "التاريخ مش مظبوط";
    let millis = within(millis, &(0..=i64::MAX), WRONG)?;
    OffsetDateTime::from_unix_timestamp_nanos(i128::from(millis) * 1_000_000)
        .map_err(|_| ApiError::BadRequest(WRONG))
}

fn within<T: PartialOrd>(value: T, allowed: &RangeInclusive<T>, message: &'static str) -> Result<T> {
    if allowed.contains(&value) {
        Ok(value)
    } else {
        Err(ApiError::BadRequest(message))
    }
}
