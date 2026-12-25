//! Lists that grow without end are given in pages: `?cursor=&limit=` in, `{"items":[],"next":null}` out.
use serde::Serialize;

use crate::error::{ApiError, Result};

const USUAL: i64 = 50;
const MOST: i64 = 200;

#[derive(Serialize)]
pub struct Page<T> {
    items: Vec<T>,
    /// The cursor of the page after this one, if there is more.
    next: Option<String>,
}

pub fn size(asked: Option<i64>) -> Result<i64> {
    match asked.unwrap_or(USUAL) {
        size @ 1..=MOST => Ok(size),
        _ => Err(ApiError::BadRequest("الصفحة من 1 لـ 200")),
    }
}

impl<T> Page<T> {
    /// From one row more than `size`, when there are that many: that is how we know there is a next page.
    pub fn new<R>(
        mut rows: Vec<R>,
        size: i64,
        cursor: impl Fn(&R) -> String,
        to_item: impl Fn(R) -> T,
    ) -> Self {
        let size = usize::try_from(size).unwrap_or(usize::MAX);
        let more = rows.len() > size;
        rows.truncate(size);
        Self {
            next: rows.last().filter(|_| more).map(cursor),
            items: rows.into_iter().map(to_item).collect(),
        }
    }
}
