use axum::Router;
use axum::handler::Handler;
use axum::http::Method;
use axum::middleware::from_fn;
use axum::routing::{MethodFilter, on};

use crate::auth;
use crate::state::AppState;

/// Who can call a route. The extractor in its handler enforces it; a test checks that the two agree.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Auth {
    /// Anyone.
    Open,
    /// A user with a session cookie.
    User,
    /// A platform admin with a session cookie of their own.
    Admin,
    /// A till with a bearer token.
    Device,
    /// Meta, which signs what it sends.
    Meta,
}

#[derive(Debug, Clone)]
pub struct Route {
    pub method: Method,
    pub path: &'static str,
    pub auth: Auth,
}

/// An axum router that remembers what is in it. Axum cannot list its routes, and the tests need the list.
#[derive(Default)]
pub struct Routes {
    router: Router<AppState>,
    list: Vec<Route>,
}

impl Routes {
    pub fn get<H: Handler<T, AppState>, T: 'static>(
        self,
        path: &'static str,
        auth: Auth,
        handler: H,
    ) -> Self {
        self.add(Method::GET, MethodFilter::GET, path, auth, handler)
    }

    pub fn post<H: Handler<T, AppState>, T: 'static>(
        self,
        path: &'static str,
        auth: Auth,
        handler: H,
    ) -> Self {
        self.add(Method::POST, MethodFilter::POST, path, auth, handler)
    }

    pub fn patch<H: Handler<T, AppState>, T: 'static>(
        self,
        path: &'static str,
        auth: Auth,
        handler: H,
    ) -> Self {
        self.add(Method::PATCH, MethodFilter::PATCH, path, auth, handler)
    }

    pub fn delete<H: Handler<T, AppState>, T: 'static>(
        self,
        path: &'static str,
        auth: Auth,
        handler: H,
    ) -> Self {
        self.add(Method::DELETE, MethodFilter::DELETE, path, auth, handler)
    }

    fn add<H: Handler<T, AppState>, T: 'static>(
        mut self,
        method: Method,
        filter: MethodFilter,
        path: &'static str,
        auth: Auth,
        handler: H,
    ) -> Self {
        let mut route = on(filter, handler);
        // A till sends a token and Meta a signature, not a cookie, so no other site can make a browser speak for them.
        if method != Method::GET && !matches!(auth, Auth::Device | Auth::Meta) {
            route = route.route_layer(from_fn(auth::require_our_header));
        }
        self.router = self.router.route(path, route);
        self.list.push(Route { method, path, auth });
        self
    }

    pub fn merge(mut self, other: Self) -> Self {
        self.router = self.router.merge(other.router);
        self.list.extend(other.list);
        self
    }

    pub fn list(&self) -> &[Route] {
        &self.list
    }

    pub fn into_router(self) -> Router<AppState> {
        self.router
    }
}
