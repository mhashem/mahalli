//! A list with keys, in the order things were added.

use std::collections::{BTreeMap, HashMap};

use serde::{Serialize, Serializer};

/// Like an `IndexMap`, but removing does not shift what comes after, however long the list is.
#[derive(Debug, Clone)]
pub struct Keyed<V> {
    places: HashMap<String, u64>,
    rows: BTreeMap<u64, V>,
    next: u64,
}

impl<V> Keyed<V> {
    #[must_use]
    pub fn get(&self, key: &str) -> Option<&V> {
        self.rows.get(self.places.get(key)?)
    }

    pub fn get_mut(&mut self, key: &str) -> Option<&mut V> {
        self.rows.get_mut(self.places.get(key)?)
    }

    /// In place of the one with the same key, or at the end.
    pub fn insert(&mut self, key: String, value: V) {
        let next = self.next;
        let place = *self.places.entry(key).or_insert(next);
        self.next += u64::from(place == next);
        self.rows.insert(place, value);
    }

    pub fn remove(&mut self, key: &str) -> Option<V> {
        self.rows.remove(&self.places.remove(key)?)
    }

    pub fn values(&self) -> impl Iterator<Item = &V> {
        self.rows.values()
    }
}

impl<V> Default for Keyed<V> {
    fn default() -> Self {
        Self {
            places: HashMap::new(),
            rows: BTreeMap::new(),
            next: 0,
        }
    }
}

/// The same things in the same order; the numbers behind them do not matter.
impl<V: PartialEq> PartialEq for Keyed<V> {
    fn eq(&self, other: &Self) -> bool {
        self.values().eq(other.values())
    }
}

impl<V: Serialize> Serialize for Keyed<V> {
    fn serialize<S: Serializer>(&self, to: S) -> Result<S::Ok, S::Error> {
        to.collect_seq(self.values())
    }
}
