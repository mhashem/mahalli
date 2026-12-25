//! Every route is in one of the tables below, or the first test fails. A route that takes an id must be
//! in `AIMED`, once for each place an id can go, and is then called with the ids of another account.
use std::collections::BTreeSet;

use mahalli_api::{Auth, routes};
use serde_json::{Value, json};
use sqlx::PgPool;

use crate::support::{ADMIN_PHONE, PASSWORD, Server, branch, cashier};

/// Things of another account.
struct Theirs {
    branch: String,
    user: String,
    device: String,
}

struct Aimed {
    route: (&'static str, &'static str),
    call: fn(&Theirs) -> (String, Value),
}

const OPEN: &[(&str, &str)] = &[("POST", "/signup"), ("POST", "/login"), ("POST", "/admin/login")];

/// Called by Meta, who signs each call. Without keys they are not there.
const META: &[(&str, &str)] = &[("GET", "/webhook/whatsapp"), ("POST", "/webhook/whatsapp")];

/// Routes of the platform admin, who belongs to no account and may see each of them.
const ADMIN: &[(&str, &str)] = &[
    ("POST", "/admin/logout"),
    ("GET", "/admin/me"),
    ("GET", "/admin/overview"),
    ("GET", "/admin/accounts"),
    ("GET", "/admin/accounts/{id}"),
    ("PATCH", "/admin/accounts/{id}"),
    ("PATCH", "/admin/accounts/{id}/subscription"),
    ("GET", "/admin/accounts/{id}/payments"),
    ("POST", "/admin/accounts/{id}/payments"),
    ("GET", "/admin/plans"),
    ("POST", "/admin/plans"),
    ("PATCH", "/admin/plans/{id}"),
    ("GET", "/admin/offer"),
    ("PATCH", "/admin/offer"),
    ("GET", "/admin/audit"),
];

/// Routes that take no id at all: they can only ever speak about the caller.
const NO_IDS: &[(&str, &str)] = &[
    ("POST", "/logout"),
    ("GET", "/me"),
    ("POST", "/me/password"),
    ("GET", "/me/summary"),
    ("PATCH", "/me/summary"),
    ("GET", "/branches"),
    ("GET", "/users"),
    ("GET", "/device"),
    ("GET", "/reports/attention"),
    // the branch comes from the till's token
    ("POST", "/sync"),
];

const AIMED: &[Aimed] = &[
    Aimed {
        route: ("POST", "/branches"),
        call: |t| {
            let mut body = branch("فرع");
            body["copyItemsFrom"] = json!(t.branch);
            ("/branches".into(), body)
        },
    },
    Aimed {
        route: ("PATCH", "/branches/{id}"),
        call: |t| (format!("/branches/{}", t.branch), json!({ "name": "x" })),
    },
    Aimed {
        route: ("POST", "/users"),
        call: |t| ("/users".into(), cashier(&[&t.branch])),
    },
    Aimed {
        route: ("PATCH", "/users/{id}"),
        call: |t| (format!("/users/{}", t.user), json!({ "active": false })),
    },
    Aimed {
        route: ("GET", "/branches/{id}/devices"),
        call: |t| (format!("/branches/{}/devices", t.branch), Value::Null),
    },
    Aimed {
        route: ("POST", "/branches/{id}/devices"),
        call: |t| (format!("/branches/{}/devices", t.branch), json!({ "name": "x" })),
    },
    Aimed {
        route: ("DELETE", "/devices/{id}"),
        call: |t| (format!("/devices/{}", t.device), Value::Null),
    },
    Aimed {
        route: ("GET", "/reports/summary"),
        call: |t| (format!("/reports/summary?branch={}", t.branch), Value::Null),
    },
    Aimed {
        route: ("GET", "/reports/invoices"),
        call: |t| (format!("/reports/invoices?branch={}", t.branch), Value::Null),
    },
    Aimed {
        route: ("GET", "/reports/invoices.csv"),
        call: |t| (format!("/reports/invoices.csv?branch={}", t.branch), Value::Null),
    },
];

#[test]
fn every_route_is_in_a_table() {
    let aimed: Vec<_> = AIMED.iter().map(|a| a.route).collect();
    let tables: BTreeSet<_> = [OPEN, META, ADMIN, NO_IDS, &aimed].concat().into_iter().collect();
    let routes = routes();
    let real: BTreeSet<_> = routes
        .list()
        .iter()
        .map(|r| (r.method.as_str(), r.path))
        .collect();
    assert_eq!(real, tables);

    for (auth, table) in [(Auth::Open, OPEN), (Auth::Meta, META), (Auth::Admin, ADMIN)] {
        let labelled = routes.list().iter().filter(|r| r.auth == auth);
        let labelled: BTreeSet<_> = labelled.map(|r| (r.method.as_str(), r.path)).collect();
        assert_eq!(
            labelled,
            table.iter().copied().collect(),
            "who may call a route is a decision, written here"
        );
    }
    assert!(
        NO_IDS.iter().all(|(_, path)| !path.contains('{')),
        "a path with an id belongs in AIMED"
    );
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn without_a_session_every_route_answers_401(db: PgPool) {
    let server = Server::new(db);
    let guests = [
        server.guest(),
        server
            .guest()
            .with_header("cookie", "mahalli_session=made-up")
            .with_header("authorization", "Bearer x"),
    ];
    for route in routes()
        .list()
        .iter()
        .filter(|r| !matches!(r.auth, Auth::Open | Auth::Meta))
    {
        let path = route.path.replace("{id}", "00000000-0000-4000-8000-000000000000");
        for guest in &guests {
            guest
                .call(route.method.as_str(), &path, &json!({}))
                .await
                .refused(401, "unauthorized");
        }
    }
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn an_id_of_another_account_is_not_found(db: PgPool) {
    let server = Server::new(db);
    let victim = server.owner("03 000 001").await;
    let branch = victim.first_branch().await;
    let theirs = Theirs {
        user: victim.create("/users", cashier(&[&branch])).await,
        device: victim.enrol(&branch).await.0,
        branch,
    };
    let everything = async || {
        let devices = victim
            .get(&format!("/branches/{}/devices", theirs.branch))
            .await
            .body;
        [
            victim.get("/me").await.body,
            victim.get("/users").await.body,
            devices,
        ]
    };
    let before = everything().await;

    let stranger = server.owner("03 000 002").await;
    for aimed in AIMED {
        let (path, body) = (aimed.call)(&theirs);
        let reply = stranger.call(aimed.route.0, &path, &body).await;
        assert_eq!(
            (reply.status, &reply.body["error"]["code"]),
            (404, &json!("not_found")),
            "{:?}",
            aimed.route
        );
    }
    assert_eq!(everything().await, before);
    // A mistyped path is not found either, so the same calls must work for the one whose ids they are.
    for aimed in AIMED {
        let (path, body) = (aimed.call)(&theirs);
        let reply = victim.call(aimed.route.0, &path, &body).await;
        assert!(
            (200..300).contains(&reply.status),
            "{:?}: {}",
            aimed.route,
            reply.body
        );
    }
    let own = stranger.get("/users").await.id_at("/0/id");
    let reply = stranger
        .patch(&format!("/users/{own}"), json!({ "branchIds": [theirs.branch] }))
        .await;
    reply.refused(404, "not_found");
}

/// Signed in as an owner and as an admin, every route opens for one of the two at most.
#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn a_route_is_guarded_the_way_its_label_says(db: PgPool) {
    let server = Server::new(db);
    server.owner("03 000 001").await;
    let admin = server.admin().await;
    admin.post("/admin/logout", json!({})).await;
    for route in routes()
        .list()
        .iter()
        .filter(|r| !matches!(r.auth, Auth::Open | Auth::Meta))
    {
        let path = route.path.replace("{id}", "00000000-0000-4000-8000-000000000000");
        let method = route.method.as_str();
        // Signing out is one of the routes, so each turn signs in again.
        let owner = server.sign_in("03 000 001", &PASSWORD).await;
        let admin = server.guest().admin_login(ADMIN_PHONE, &PASSWORD).await;
        let admin = server.guest().with_cookie(&admin);
        for (caller, may_call) in [(&owner, Auth::User), (&admin, Auth::Admin)] {
            if route.auth == may_call && method != "GET" {
                let unmarked = caller.clone().without_header("x-mahalli");
                unmarked
                    .call(method, &path, &json!({}))
                    .await
                    .refused(403, "forbidden");
            }
            let reply = caller.call(method, &path, &json!({})).await;
            assert_eq!(
                reply.status == 401,
                route.auth != may_call,
                "{method} {path} for {may_call:?}: {}",
                reply.body
            );
        }
    }
}
