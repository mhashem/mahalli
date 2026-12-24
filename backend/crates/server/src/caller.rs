//! Whose request it is when a proxy of ours stands in between. The login limit counts by this address, so
//! a caller who could choose it could guess passwords without end.
use std::net::{IpAddr, SocketAddr};
use std::str::FromStr;
use std::sync::Arc;

use axum::extract::{ConnectInfo, Request, State};
use axum::http::{HeaderMap, HeaderName, HeaderValue};
use axum::middleware::Next;
use axum::response::Response;
use ipnet::IpNet;

const FORWARDED_FOR: HeaderName = HeaderName::from_static("x-forwarded-for");

/// The networks whose word on `X-Forwarded-For` is taken. None, unless the setting names them.
#[derive(Clone)]
pub struct TrustedProxies(Arc<[IpNet]>);

impl FromStr for TrustedProxies {
    type Err = String;

    /// Addresses or networks with commas between them: `172.30.0.2, 10.0.0.0/8`.
    fn from_str(list: &str) -> Result<Self, String> {
        let names = list.split(',').map(str::trim).filter(|name| !name.is_empty());
        let networks = names.map(|name| name.parse().or_else(|_| name.parse::<IpAddr>().map(IpNet::from)));
        let networks: Result<_, _> = networks.collect();
        networks
            .map(Self)
            .map_err(|_| "must be IP addresses or networks with commas between them, like 10.0.0.0/8".into())
    }
}

impl TrustedProxies {
    fn has(&self, address: IpAddr) -> bool {
        self.0.iter().any(|network| network.contains(&address))
    }

    /// Each proxy adds the address it saw to the end of the list. So we walk back through our own proxies,
    /// and the first address that is not one of them is the caller; anything before it is the caller's word.
    fn caller(&self, peer: IpAddr, headers: &HeaderMap) -> Option<IpAddr> {
        if !self.has(peer.to_canonical()) {
            return None;
        }
        let lines = headers.get_all(FORWARDED_FOR).iter().rev();
        lines
            .flat_map(|line| line.to_str().unwrap_or_default().rsplit(','))
            .map(|address| address.trim().parse::<IpAddr>().map(|a| a.to_canonical()))
            .find(|address| !address.as_ref().is_ok_and(|a| self.has(*a)))?
            .ok()
    }
}

/// Leaves in `X-Forwarded-For` the one address we stand behind, or nothing. What comes after this layer
/// can believe the header.
pub async fn settle(State(proxies): State<TrustedProxies>, mut request: Request, next: Next) -> Response {
    let peer = request.extensions().get::<ConnectInfo<SocketAddr>>();
    let caller = peer.and_then(|peer| proxies.caller(peer.0.ip(), request.headers()));
    let headers = request.headers_mut();
    headers.remove(FORWARDED_FOR);
    if let Some(value) = caller.and_then(|address| HeaderValue::try_from(address.to_string()).ok()) {
        headers.insert(FORWARDED_FOR, value);
    }
    next.run(request).await
}
