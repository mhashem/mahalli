//! A cable between the program and PostgreSQL that a test can pull, because the real one is shared.
use std::net::SocketAddr;
use std::sync::Arc;

use sqlx::PgPool;
use tokio::io::copy_bidirectional;
use tokio::net::{TcpListener, TcpSocket, TcpStream};
use tokio::sync::watch;
use tokio::task::JoinHandle;

use crate::support::url;

pub struct Cable {
    address: SocketAddr,
    target: String,
    database: String,
    login: String,
    frozen: Arc<watch::Sender<bool>>,
    listener: Option<JoinHandle<()>>,
    cut: Arc<watch::Sender<u32>>,
}

impl Cable {
    /// The address exists, but nothing answers there until [`Self::plug_in`].
    pub fn unplugged(db: &PgPool) -> Self {
        let url = url(db);
        let (login, rest) = url.strip_prefix("postgres://").unwrap().split_once('@').unwrap();
        let (target, database) = rest.split_once('/').unwrap();
        let free = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        Self {
            address: free.local_addr().unwrap(),
            target: target.to_owned(),
            database: database.to_owned(),
            login: login.to_owned(),
            frozen: Arc::new(watch::Sender::new(false)),
            listener: None,
            cut: Arc::new(watch::Sender::new(0)),
        }
    }

    pub fn plugged_in(db: &PgPool) -> Self {
        let mut cable = Self::unplugged(db);
        cable.plug_in();
        cable
    }

    pub fn url(&self) -> String {
        format!("postgres://{}@{}/{}", self.login, self.address, self.database)
    }

    pub fn plug_in(&mut self) {
        let socket = TcpSocket::new_v4().unwrap();
        socket.set_reuseaddr(true).unwrap();
        socket.bind(self.address).unwrap();
        let listener = socket.listen(64).unwrap();
        let (target, frozen, cut) = (self.target.clone(), self.frozen.clone(), self.cut.clone());
        self.listener = Some(tokio::spawn(accept(listener, target, frozen, cut)));
    }

    /// As when PostgreSQL stops: open connections end and new ones are refused.
    pub async fn pull(&mut self) {
        let listener = self.listener.take().unwrap();
        listener.abort();
        let _ = listener.await;
        self.cut.send_modify(|n| *n += 1);
    }

    /// As when the machine of the database hangs: connections stay open and nothing comes back.
    pub fn freeze(&self, frozen: bool) {
        self.frozen.send_replace(frozen);
        self.cut_if_thawed(frozen);
    }

    fn cut_if_thawed(&self, frozen: bool) {
        if !frozen {
            self.cut.send_modify(|n| *n += 1);
        }
    }
}

async fn accept(
    listener: TcpListener,
    target: String,
    frozen: Arc<watch::Sender<bool>>,
    cut: Arc<watch::Sender<u32>>,
) {
    while let Ok((client, _)) = listener.accept().await {
        let (target, mut frozen, mut cut) = (target.clone(), frozen.subscribe(), cut.subscribe());
        tokio::spawn(async move {
            tokio::select! {
                () = carry(client, target, &mut frozen) => {}
                _ = cut.changed() => {}
            }
        });
    }
}

async fn carry(mut client: TcpStream, target: String, frozen: &mut watch::Receiver<bool>) {
    if !*frozen.borrow() {
        let mut server = TcpStream::connect(target).await.unwrap();
        tokio::select! {
            _ = copy_bidirectional(&mut client, &mut server) => return,
            _ = frozen.wait_for(|frozen| *frozen) => {}
        }
    }
    // Holds the connection open in silence until it is cut.
    std::future::pending::<()>().await;
}
