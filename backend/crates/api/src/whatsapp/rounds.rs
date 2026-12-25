//! The work behind the webhook. Each function is one short round of a background job and can run on several servers at
//! once. An error is logged and what it was about comes again by itself.
use std::time::Instant;

use mahalli_domain::phone::Phone;
use mahalli_domain::question::Question;
use mahalli_store::whatsapp::inbox::{self, Received};
use mahalli_store::whatsapp::outbox::{self, Failed, NewMessage, Reader, Waiting};
use mahalli_store::whatsapp::summaries::{self, Due};
use mahalli_store::whatsapp::{self as store, Writer};
use mahalli_store::{Actor, Result};
use mahalli_whatsapp::{Message, SendError};
use serde_json::json;
use time::{Duration, OffsetDateTime};

use super::{WhatsApp, answer};
use crate::reports::write_day;

/// A round starts nothing new after this, so a stop does not wait long.
const ROUND: std::time::Duration = std::time::Duration::from_secs(5);
/// For one person in an hour, so that nobody can make us work, or pay, without end.
const MOST_ANSWERS: i32 = 20;
const FIRST_WAIT: Duration = Duration::seconds(10);
const LONGEST_WAIT: Duration = Duration::hours(1);

impl WhatsApp {
    /// Writes an answer to each question that waits.
    pub async fn answer_questions(&self) {
        log("whatsapp questions", self.answer_all().await);
    }

    /// Sends what waits in the outbox.
    pub async fn send_messages(&self) {
        log("whatsapp messages", self.send_all().await);
    }

    /// Writes the daily summary of everyone whose hour has come. One that was missed goes out late, on the same day.
    pub async fn queue_summaries(&self) {
        log("whatsapp summaries", self.queue_all().await);
    }

    /// Deletes what is old. Once an hour is enough.
    pub async fn tidy(&self) {
        let given_up = store::tidy(&self.0.db, self.0.clock.now()).await;
        if let Ok(count @ 1..) = given_up {
            tracing::warn!(count, "whatsapp messages were never sent");
        }
        log("whatsapp tidying", given_up.map(|_| ()));
    }

    async fn answer_all(&self) -> Result<()> {
        let start = Instant::now();
        while start.elapsed() < ROUND
            && let Some(question) = inbox::take(&self.0.db, self.0.clock.now()).await?
        {
            // One that cannot be answered now does not hold up the ones behind it.
            log("a whatsapp question", self.answer_one(&question).await);
        }
        Ok(())
    }

    async fn answer_one(&self, question: &Received) -> Result<()> {
        let now = self.0.clock.now();
        let phone = &question.phone;
        // A key that was used already keeps the same line from being said again.
        let (key, reader, body) = match store::wrote(&self.0.db, phone, now).await? {
            Some(writer) if writer.asked > MOST_ANSWERS => {
                let hour = writer.hour_began.unix_timestamp();
                let key = format!("enough:{}:{hour}", writer.actor.user_id);
                (key, Reader::anyone(), answer::ENOUGH.into())
            }
            Some(Writer { actor, .. }) => {
                let reader = Reader::of(&self.0.db, &actor).await?;
                let body = self.reply(&actor, &question.body, now).await?;
                (format!("answer:{}", question.id), reader, body)
            }
            None => {
                let key = format!("stranger:{phone}:{}", write_day(now.date()));
                (key, Reader::anyone(), answer::STRANGER.into())
            }
        };
        let new = NewMessage {
            key,
            phone: phone.clone(),
            reader,
            message: json!(Message::Text { body }),
        };
        inbox::answer(&self.0.db, &question.id, &new, now).await
    }

    async fn reply(&self, actor: &Actor, text: &str, now: OffsetDateTime) -> Result<String> {
        match self.understand(text).await {
            Some(asked) => answer::answer(&self.0.db, actor, asked, now).await,
            None => Ok(answer::MENU.into()),
        }
    }

    /// The assistant is asked only when our own words do not do, and only a name of our own is taken from it.
    async fn understand(&self, text: &str) -> Option<Question> {
        let read = Question::read(text);
        let Some(assistant) = self
            .0
            .assistant
            .as_ref()
            .filter(|_| read.is_none() && !text.is_empty())
        else {
            return read;
        };
        let chosen = assistant.choose(text).await;
        let chosen = chosen.inspect_err(|error| tracing::warn!(%error, "the menu instead"));
        Question::named(&chosen.ok()?)
    }

    async fn send_all(&self) -> Result<()> {
        let start = Instant::now();
        while start.elapsed() < ROUND
            && let Some(waiting) = outbox::take(&self.0.db, self.0.clock.now()).await?
        {
            self.send_one(waiting).await?;
        }
        Ok(())
    }

    async fn send_one(&self, waiting: Waiting) -> Result<()> {
        let Waiting { id, tries, .. } = waiting;
        let sent = self.hand_over(waiting).await;
        let now = self.0.clock.now();
        let Err(error) = sent else {
            return outbox::sent(&self.0.db, id, now).await;
        };
        let how = match &error {
            SendError::NotNow { wait, .. } => Failed::NotTaken(Some(wait_after(tries, *wait))),
            SendError::Unclear { .. } => Failed::Unclear(wait_after(tries, None)),
            SendError::Refused { .. } => Failed::NotTaken(None),
        };
        tracing::warn!(id, tries, %error, "a whatsapp message did not go");
        outbox::failed(&self.0.db, id, &error.to_string(), how, now).await
    }

    async fn hand_over(&self, waiting: Waiting) -> std::result::Result<(), SendError> {
        let refused = |why: &str| SendError::Refused { why: why.into() };
        if !waiting.is_theirs {
            return Err(refused("it is not for them any more"));
        }
        let phone = Phone::parse(&waiting.phone).ok_or_else(|| refused("cannot be read"))?;
        let message = serde_json::from_value(waiting.message).map_err(|_| refused("cannot be read"))?;
        self.0.messenger.send(&phone, &message).await
    }

    async fn queue_all(&self) -> Result<()> {
        let now = self.0.clock.now();
        for due in summaries::due(&self.0.db, now).await? {
            log("a daily summary", self.queue_one(&due).await);
        }
        Ok(())
    }

    async fn queue_one(&self, due: &Due) -> Result<()> {
        let reader = Reader::of(&self.0.db, &due.actor).await?;
        let params = answer::summary(&self.0.db, due).await?;
        let new = NewMessage {
            key: format!("summary:{}:{}", due.actor.user_id, write_day(due.day)),
            phone: due.phone.clone(),
            reader,
            message: json!(Message::Summary { params }),
        };
        summaries::queue(&self.0.db, due, &new, self.0.clock.now()).await
    }
}

/// Twice as long after each try, or as long as Meta asked for.
fn wait_after(tries: i32, asked: Option<std::time::Duration>) -> Duration {
    let doubled = FIRST_WAIT * 2_i32.pow(tries.clamp(1, 10).unsigned_abs() - 1);
    let asked = asked.and_then(|wait| wait.try_into().ok()).unwrap_or_default();
    doubled.max(asked).min(LONGEST_WAIT)
}

fn log(what: &'static str, outcome: Result<()>) {
    if let Err(error) = outcome {
        tracing::error!(what, %error, "it did not work, and is tried again");
    }
}
