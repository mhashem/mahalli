//! The life of the server: start, get ready, work, stop.
use std::net::SocketAddr;
use std::time::Duration;

use anyhow::Context;
use axum::Router;
use mahalli_api::WhatsApp;
use metrics_exporter_prometheus::PrometheusHandle;
use tokio::net::TcpListener;
use tokio::signal::unix::{Signal, SignalKind, signal};
use tokio::time::timeout;
use tokio_util::sync::CancellationToken;
use tokio_util::task::TaskTracker;

use crate::config::Config;
use crate::database::{Database, LONGEST_CALL};
use crate::jobs::Jobs;
use crate::{app, health, metrics, whatsapp};

/// A little more than the longest call. `stop_grace_period` in `compose.yaml` must be longer still.
const LONGEST_STOP: Duration = LONGEST_CALL.saturating_add(Duration::from_secs(5));

pub async fn run(mut config: Config) -> anyhow::Result<()> {
    // First of all, so a stop that comes early is not lost.
    let mut asked_to_stop = StopSignals::new()?;
    let handle = metrics::install()?;
    let server = Server::start(&mut config, &handle).await?;
    let outcome = tokio::select! {
        outcome = work(&server, handle) => outcome,
        () = asked_to_stop.next() => Ok(()),
    };
    stop(server).await;
    outcome
}

async fn stop(server: Server) {
    let finished = timeout(LONGEST_STOP, server.stop()).await.is_ok();
    tracing::info!(finished, "stopped");
}

struct Server {
    stop: CancellationToken,
    listeners: TaskTracker,
    jobs: Jobs,
    database: Database,
    whatsapp: Option<WhatsApp>,
}

impl Server {
    /// Answers from now on, though without a database it can only say so.
    async fn start(config: &mut Config, handle: &PrometheusHandle) -> anyhow::Result<Self> {
        let (public, internal) = (
            listen(config.listen).await?,
            listen(config.internal_listen).await?,
        );
        let (at, internal_at) = (public.local_addr()?, internal.local_addr()?);
        let database = Database::new(config.database.clone());
        let settings = config.whatsapp.take();
        let whatsapp = settings.map(|s| whatsapp::build(s, &database)).transpose()?;
        let inside =
            health::routes(database.clone()).merge(metrics::routes(handle.clone(), database.clone()));

        let (stop, listeners) = (CancellationToken::new(), TaskTracker::new());
        listeners.spawn(serve(
            public,
            app::app(config, database.clone(), whatsapp.clone()),
            stop.clone(),
        ));
        listeners.spawn(serve(internal, inside, stop.clone()));
        tracing::info!(public = %at, internal = %internal_at, "listening");
        Ok(Self {
            jobs: Jobs::new(stop.clone()),
            stop,
            listeners,
            database,
            whatsapp,
        })
    }

    /// Takes nothing new, and lets what runs finish.
    async fn stop(self) {
        tracing::info!("stopping");
        self.stop.cancel();
        self.listeners.close();
        tokio::join!(self.listeners.wait(), self.jobs.finish());
        self.database.close().await;
    }
}

/// Goes on until it is dropped, or something is wrong that waiting does not cure.
async fn work(server: &Server, handle: PrometheusHandle) -> anyhow::Result<()> {
    let Server { database, jobs, .. } = server;
    database.prepare().await.context("cannot prepare the database")?;
    jobs.every("metrics", Duration::from_secs(5), move || {
        let handle = handle.clone();
        async move { handle.run_upkeep() }
    });
    if let Some(whatsapp) = &server.whatsapp {
        whatsapp::start(jobs, database, whatsapp);
    }
    tracing::info!(whatsapp = server.whatsapp.is_some(), "ready");
    database.watch().await;
    Ok(())
}

async fn listen(address: SocketAddr) -> anyhow::Result<TcpListener> {
    TcpListener::bind(address)
        .await
        .with_context(|| format!("cannot listen on {address}"))
}

async fn serve(listener: TcpListener, app: Router, stop: CancellationToken) {
    // The login limit counts by the address of the caller.
    let app = app.into_make_service_with_connect_info::<SocketAddr>();
    let served = axum::serve(listener, app)
        .with_graceful_shutdown(stop.cancelled_owned())
        .await;
    if let Err(error) = served {
        tracing::error!(%error, "a listener ended");
    }
}

struct StopSignals {
    terminate: Signal,
    interrupt: Signal,
}

impl StopSignals {
    fn new() -> std::io::Result<Self> {
        Ok(Self {
            terminate: signal(SignalKind::terminate())?,
            interrupt: signal(SignalKind::interrupt())?,
        })
    }

    async fn next(&mut self) {
        tokio::select! {
            _ = self.terminate.recv() => {}
            _ = self.interrupt.recv() => {}
        }
    }
}
