//! The settings, all from the environment. `.env.example` explains each.
use std::net::SocketAddr;
use std::path::PathBuf;

use axum::http::Uri;
use mahalli_store::PgConnectOptions;

use crate::caller::TrustedProxies;
use crate::whatsapp;

pub struct Config {
    pub database: PgConnectOptions,
    pub listen: SocketAddr,
    pub internal_listen: SocketAddr,
    /// Without it the server answers only the API, as when Vite serves the web app in development.
    pub web_dir: Option<PathBuf>,
    /// Whether people reach us over https.
    pub https: bool,
    pub trusted_proxies: TrustedProxies,
    /// `None`: off.
    pub whatsapp: Option<whatsapp::Settings>,
}

impl Config {
    /// Everything that is wrong comes back at once, by name. Never the value: it could be a secret.
    pub fn read(setting: impl Fn(&str) -> Option<String>) -> Result<Self, Vec<String>> {
        let mut settings = Reader {
            setting,
            wrong: Vec::new(),
        };
        let database = settings.take("DATABASE_URL", None, database);
        let listen = settings.take("LISTEN", Some("0.0.0.0:8080"), address);
        let internal_listen = settings.take("INTERNAL_LISTEN", Some(INTERNAL), address);
        let web_dir = settings.take("WEB_DIR", Some(""), web_dir);
        let https = settings.take("PUBLIC_URL", Some("http://localhost:8080"), is_https);
        let trusted_proxies = settings.take("TRUSTED_PROXIES", Some(""), str::parse);
        let whatsapp = whatsapp::read(&mut settings);
        let config = (|| {
            Some(Self {
                database: database?,
                listen: listen?,
                internal_listen: internal_listen?,
                web_dir: web_dir?,
                https: https?,
                trusted_proxies: trusted_proxies?,
                whatsapp: whatsapp?,
            })
        })();
        config.ok_or(settings.wrong)
    }
}

const INTERNAL: &str = "127.0.0.1:9090";

pub fn internal_address(setting: impl Fn(&str) -> Option<String>) -> Result<SocketAddr, String> {
    address(setting("INTERNAL_LISTEN").as_deref().unwrap_or(INTERNAL))
        .map_err(|why| format!("INTERNAL_LISTEN: {why}"))
}

/// The database alone, for a command that needs nothing else.
pub fn database_options(setting: impl Fn(&str) -> Option<String>) -> Result<PgConnectOptions, String> {
    let url = setting("DATABASE_URL").ok_or("DATABASE_URL: is not set")?;
    database(&url).map_err(|why| format!("DATABASE_URL: {why}"))
}

pub struct Reader<F> {
    pub setting: F,
    wrong: Vec<String>,
}

impl<F: Fn(&str) -> Option<String>> Reader<F> {
    pub fn take<T>(
        &mut self,
        name: &str,
        otherwise: Option<&str>,
        read: impl Fn(&str) -> Result<T, String>,
    ) -> Option<T> {
        let value = (self.setting)(name).or(otherwise.map(str::to_owned));
        let read = value.ok_or("is not set".to_owned()).and_then(|v| read(&v));
        read.map_err(|why| self.wrong.push(format!("{name}: {why}"))).ok()
    }
}

fn database(url: &str) -> Result<PgConnectOptions, String> {
    let ours = url.starts_with("postgres://") || url.starts_with("postgresql://");
    ours.then(|| url.parse().ok())
        .flatten()
        .ok_or("must look like postgres://user:password@host:5432/name".into())
}

fn address(value: &str) -> Result<SocketAddr, String> {
    value
        .parse()
        .map_err(|_| "must be an IP address and a port, like 0.0.0.0:8080".into())
}

fn web_dir(value: &str) -> Result<Option<PathBuf>, String> {
    if value.is_empty() {
        return Ok(None);
    }
    let dir = PathBuf::from(value);
    if dir.join("index.html").is_file() {
        Ok(Some(dir))
    } else {
        Err("has no index.html in it; build the web app first, or leave it empty".into())
    }
}

fn is_https(url: &str) -> Result<bool, String> {
    let url = url.parse::<Uri>().ok();
    match url.as_ref().and_then(Uri::scheme_str) {
        Some("https") => Ok(true),
        Some("http") => Ok(false),
        _ => Err("must start with https:// or http://".into()),
    }
}
