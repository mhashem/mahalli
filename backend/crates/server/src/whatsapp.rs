//! WhatsApp in this program: its settings, its parts and its jobs. Without keys there is none of it.
use std::sync::Arc;
use std::time::Duration;

use anyhow::Context;
use mahalli_api::{Clock, WhatsApp};
use mahalli_domain::phone::Phone;
use mahalli_whatsapp::{Assistant, Claude, Keys, MetaMessenger, MetaSettings};

use crate::config::Reader;
use crate::database::Database;
use crate::jobs::Jobs;

/// Long enough for Meta on a bad day, short enough for a stop.
const TIMEOUT: Duration = Duration::from_secs(10);
/// How many questions, and how many messages, are worked on at once. One slow call then holds up only its own.
const AT_ONCE: usize = 3;

pub struct Settings {
    /// The phone that people write to.
    phone: String,
    app_secret: String,
    verify_token: String,
    meta: MetaSettings,
    /// Key and model.
    assistant: Option<(String, String)>,
}

/// Any of them turns WhatsApp on, and then it needs all.
const KEYS: [&str; 5] = [
    "WHATSAPP_PHONE_NUMBER_ID",
    "WHATSAPP_PHONE_NUMBER",
    "WHATSAPP_TOKEN",
    "WHATSAPP_APP_SECRET",
    "WHATSAPP_VERIFY_TOKEN",
];

/// `Some(None)` when no key is set. `None` when something is wrong, which `settings` then holds.
pub fn read<F: Fn(&str) -> Option<String>>(settings: &mut Reader<F>) -> Option<Option<Settings>> {
    if KEYS.iter().all(|name| (settings.setting)(name).is_none()) {
        return Some(None);
    }
    let [id, our_phone, token, app_secret, verify_token] = KEYS;
    let sender_id = settings.take(id, None, number);
    let our_phone = settings.take(our_phone, None, phone);
    let token = settings.take(token, None, text);
    let app_secret = settings.take(app_secret, None, text);
    let verify_token = settings.take(verify_token, None, text);
    let version = settings.take("WHATSAPP_API_VERSION", Some("v24.0"), version);
    let url = settings.take("WHATSAPP_API_URL", Some("https://graph.facebook.com"), address);
    let template = settings.take("WHATSAPP_TEMPLATE", Some("daily_summary"), text);
    let language = settings.take("WHATSAPP_TEMPLATE_LANGUAGE", Some("ar"), text);
    let model = settings.take("ASSISTANT_MODEL", Some("claude-haiku-5-5"), text);
    let assistant = (settings.setting)("ANTHROPIC_API_KEY");
    Some(Some(Settings {
        phone: our_phone?,
        app_secret: app_secret?,
        verify_token: verify_token?,
        meta: MetaSettings {
            url: url?,
            version: version?,
            sender_id: sender_id?,
            token: token?,
            template: template?,
            language: language?,
            timeout: TIMEOUT,
        },
        assistant: assistant.zip(model),
    }))
}

fn text(value: &str) -> Result<String, String> {
    Ok(value.to_owned())
}

fn is_number(value: &str) -> bool {
    !value.is_empty() && value.bytes().all(|b| b.is_ascii_digit())
}

fn number(value: &str) -> Result<String, String> {
    let why = "must be digits alone; it is an id at Meta, not the phone";
    is_number(value).then(|| value.to_owned()).ok_or(why.into())
}

fn phone(value: &str) -> Result<String, String> {
    Phone::parse(value)
        .map(|phone| phone.as_str().to_owned())
        .ok_or("must be a phone with its country, like +961 1 000 000".into())
}

fn version(value: &str) -> Result<String, String> {
    let parts = value.strip_prefix('v').and_then(|v| v.split_once('.'));
    let fits = parts.is_some_and(|(a, b)| is_number(a) && is_number(b));
    fits.then(|| value.to_owned())
        .ok_or("must look like v24.0".into())
}

/// The token goes there, so only this machine is spoken to in the open.
fn address(value: &str) -> Result<String, String> {
    let fits = value.starts_with("https://") || value.starts_with("http://127.0.0.1:");
    let address = value.trim_end_matches('/').to_owned();
    fits.then_some(address).ok_or("must start with https://".into())
}

pub fn build(settings: Settings, database: &Database) -> anyhow::Result<WhatsApp> {
    let keys = Keys {
        phone_number_id: settings.meta.sender_id.clone(),
        phone: settings.phone,
        app_secret: settings.app_secret,
        verify_token: settings.verify_token,
    };
    let messenger = MetaMessenger::new(settings.meta).context("cannot make calls to Meta")?;
    let assistant = settings
        .assistant
        .map(|(key, model)| Claude::new(key, model))
        .transpose()
        .context("cannot make calls to the assistant")?
        .map(|claude| Arc::new(claude) as Arc<dyn Assistant>);
    Ok(WhatsApp::new(
        database.whatsapp.clone(),
        Clock::system(),
        keys,
        Arc::new(messenger),
        assistant,
    ))
}

pub fn start(jobs: &Jobs, database: &Database, whatsapp: &WhatsApp) {
    let start = Start {
        jobs,
        database,
        whatsapp,
    };
    let second = Duration::from_secs(1);
    for _ in 0..AT_ONCE {
        start.every("whatsapp questions", second, |w| async move {
            w.answer_questions().await;
        });
        start.every("whatsapp messages", second, |w| async move {
            w.send_messages().await;
        });
    }
    start.every("whatsapp summaries", second * 60, |w| async move {
        w.queue_summaries().await;
    });
    start.every(
        "whatsapp tidying",
        second * 3600,
        |w| async move { w.tidy().await },
    );
}

struct Start<'a> {
    jobs: &'a Jobs,
    database: &'a Database,
    whatsapp: &'a WhatsApp,
}

impl Start<'_> {
    /// While the database is away a round does nothing.
    fn every<F>(&self, name: &'static str, pause: Duration, round: impl Fn(WhatsApp) -> F + Send + 'static)
    where
        F: Future<Output = ()> + Send + 'static,
    {
        let (database, whatsapp) = (self.database.clone(), self.whatsapp.clone());
        self.jobs.every(name, pause, move || {
            let work = database.is_up().then(|| round(whatsapp.clone()));
            async {
                if let Some(work) = work {
                    work.await;
                }
            }
        });
    }
}
