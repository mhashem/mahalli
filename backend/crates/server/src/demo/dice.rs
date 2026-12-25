//! Numbers that look random and are the same each time, so every demo is the same shop.

pub struct Dice(u64);

impl Dice {
    pub const fn new(seed: u64) -> Self {
        Self(seed)
    }

    /// From 0 to one less than `sides`. This is SplitMix64.
    pub fn roll(&mut self, sides: usize) -> usize {
        self.0 = self.0.wrapping_add(0x9e37_79b9_7f4a_7c15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
        let sides = u64::try_from(sides.max(1)).unwrap_or(u64::MAX);
        usize::try_from((z ^ (z >> 31)) % sides).unwrap_or_default()
    }

    pub fn between(&mut self, least: i64, most: i64) -> i64 {
        let sides = usize::try_from(most - least + 1).unwrap_or(1);
        least + i64::try_from(self.roll(sides)).unwrap_or_default()
    }

    /// True this many times out of a hundred.
    pub fn chance(&mut self, percent: usize) -> bool {
        self.roll(100) < percent
    }
}

#[cfg(test)]
mod tests {
    use super::Dice;

    #[test]
    fn rolls_repeat_and_stay_in_range() {
        let rolls = || {
            let mut dice = Dice::new(7);
            (0..1000).map(|_| dice.between(3, 6)).collect::<Vec<_>>()
        };
        assert_eq!(rolls(), rolls());
        for n in 3..=6 {
            assert!(rolls().contains(&n), "{n}");
        }
        assert!(rolls().iter().all(|n| (3..=6).contains(n)));
    }
}
