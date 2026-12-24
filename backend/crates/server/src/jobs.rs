//! Work that nobody waits for, such as sending messages from a queue.
use std::time::Duration;

use tokio::time::sleep;
use tokio_util::sync::CancellationToken;
use tokio_util::task::TaskTracker;

/// Jobs that run next to the server and end with it. A new one is one more [`Self::every`] in `run.rs`.
pub struct Jobs {
    stop: CancellationToken,
    running: TaskTracker,
}

impl Jobs {
    pub fn new(stop: CancellationToken) -> Self {
        Self {
            stop,
            running: TaskTracker::new(),
        }
    }

    /// Runs `round` now and again `pause` after it ended, so it never overlaps itself. A stop lets the
    /// round that runs finish and starts no other, so keep a round to a few seconds. One that panics is
    /// logged and does not end the job.
    pub fn every<F>(&self, name: &'static str, pause: Duration, mut round: impl FnMut() -> F + Send + 'static)
    where
        F: Future<Output = ()> + Send + 'static,
    {
        let stop = self.stop.clone();
        self.running.spawn(async move {
            while !stop.is_cancelled() {
                if let Err(error) = tokio::spawn(round()).await {
                    tracing::error!(name, %error, "a job failed");
                }
                stop.run_until_cancelled(sleep(pause)).await;
            }
        });
    }

    /// Waits for the rounds that still run. Only ends after the stop.
    pub async fn finish(&self) {
        self.running.close();
        self.running.wait().await;
    }
}

#[cfg(test)]
mod tests {
    use std::sync::Arc;
    use std::sync::atomic::{AtomicU32, Ordering};

    use super::*;

    const SECOND: Duration = Duration::from_secs(1);

    fn counting() -> (CancellationToken, Jobs, Arc<AtomicU32>) {
        let stop = CancellationToken::new();
        (stop.clone(), Jobs::new(stop), Arc::default())
    }

    #[tokio::test(start_paused = true)]
    async fn a_job_runs_again_and_again_until_the_stop() {
        let (stop, jobs, rounds) = counting();
        let count = rounds.clone();
        jobs.every("count", SECOND * 10, move || {
            count.fetch_add(1, Ordering::Relaxed);
            async {}
        });
        sleep(SECOND * 25).await;
        assert_eq!(rounds.load(Ordering::Relaxed), 3);
        stop.cancel();
        jobs.finish().await;
        sleep(SECOND * 25).await;
        assert_eq!(rounds.load(Ordering::Relaxed), 3);
    }

    #[tokio::test(start_paused = true)]
    async fn the_stop_waits_for_the_round_that_runs() {
        let (stop, jobs, done) = counting();
        let count = done.clone();
        jobs.every("slow", SECOND, move || {
            let count = count.clone();
            async move {
                sleep(SECOND * 5).await;
                count.fetch_add(1, Ordering::Relaxed);
            }
        });
        sleep(SECOND).await;
        stop.cancel();
        assert_eq!(done.load(Ordering::Relaxed), 0);
        jobs.finish().await;
        assert_eq!(done.load(Ordering::Relaxed), 1);
    }

    #[tokio::test(start_paused = true)]
    async fn a_round_that_panics_does_not_end_the_job() {
        let (_stop, jobs, rounds) = counting();
        let count = rounds.clone();
        jobs.every("bad", SECOND, move || {
            let nth = count.fetch_add(1, Ordering::Relaxed);
            async move { assert!(nth > 0, "the first round fails") }
        });
        sleep(SECOND * 3).await;
        assert!(rounds.load(Ordering::Relaxed) >= 2);
    }
}
