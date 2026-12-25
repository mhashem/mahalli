//! `GET /reports/invoices.csv`, as a spreadsheet reads it.
use serde_json::{Value, json};
use sqlx::PgPool;

use crate::reports::sold;
use crate::support::{Client, Server};
use crate::till::{Till, event};

async fn rename(owner: &Client<'_>, name: &str) {
    let id = owner.get("/me").await.id_at("/user/id");
    let reply = owner
        .patch(&format!("/users/{id}"), json!({ "name": name }))
        .await;
    assert_eq!(reply.status, 200, "{}", reply.body);
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn the_file_has_every_invoice_and_their_sum(db: PgPool) {
    let server = Server::new(db);
    let owner = server.owner("03 000 001").await;
    let sami = owner.get("/me").await.id_at("/user/id");
    let mut till = Till::enrol(&server, &owner, &owner.first_branch().await).await;
    let sales = [
        sold(&server, &sami, 1001, "usd", 123_456),
        sold(&server, "77aa77aa-0000-4000-8000-000000000001", 1002, "debt", 5),
        sold(&server, &sami, 2_001_003, "card", 700),
        event(&server, json!({ "type": "refunded", "saleId": "s2001003" })),
    ];
    till.sync(&sales).await;

    let file = owner
        .get("/reports/invoices.csv?from=2025-12-31&to=2026-01-01")
        .await;
    assert_eq!(file.status, 200);
    assert_eq!(file.headers["content-type"], "text/csv; charset=utf-8");
    assert_eq!(
        file.headers["content-disposition"],
        "attachment; filename=\"mahalli-2025-12-31-2026-01-01.csv\""
    );
    let expected = "\u{feff}الفرع,فاتورة,التاريخ,مين باع,كيف دفع,المجموع بالدولار,سعر الصرف,المجموع بالليرة,مرتجعة\r\n\
         الفرع الأول,\u{2066}2-1003\u{2069},2026-01-01 10:00,سامي,بطاقة,7.00,89500,627000,إيه\r\n\
         الفرع الأول,1002,2026-01-01 10:00,مش معروف,عالدفتر,0.05,89500,4000,\r\n\
         الفرع الأول,1001,2026-01-01 10:00,سامي,كاش دولار,1234.56,89500,110493000,\r\n\
         مجموع المبيعات,,,,,1234.61,,,\r\n";
    assert_eq!(file.body, json!(expected));
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn no_name_can_run_as_a_formula_or_break_out_of_its_cell(db: PgPool) {
    let server = Server::new(db);
    let owner = server.owner("03 000 001").await;
    let sami = owner.get("/me").await.id_at("/user/id");
    let mut till = Till::enrol(&server, &owner, &owner.first_branch().await).await;
    till.sync(&[sold(&server, &sami, 1001, "usd", 100)]).await;
    for (name, cell) in [
        ("=1+1", "'=1+1"),
        ("+1", "'+1"),
        ("-1", "'-1"),
        ("@SUM(A1)", "'@SUM(A1)"),
        ("＝1+1", "'＝1+1"),
        (
            "=HYPERLINK(\"http://x\",\"y\")",
            "\"'=HYPERLINK(\"\"http://x\"\",\"\"y\"\")\"",
        ),
        // where lists are separated by a semicolon, Excel cuts there too
        ("رنا;=1+1", "\"رنا;'=1+1\""),
        ("رنا,\"=1+1", "\"رنا,\"\"'=1+1\""),
        ("سامي - المحل", "سامي - المحل"),
    ] {
        rename(&owner, name).await;
        let file = owner.get("/reports/invoices.csv").await.body;
        let row = file.as_str().unwrap().lines().nth(1).unwrap().to_owned();
        assert_eq!(
            row,
            format!("الفرع الأول,1001,2026-01-01 10:00,{cell},كاش دولار,1.00,89500,90000,"),
            "{name}"
        );
    }
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn a_file_without_sales_has_a_head_and_a_zero(db: PgPool) {
    let server = Server::new(db);
    let owner = server.owner("03 000 001").await;
    let file: Value = owner.get("/reports/invoices.csv").await.body;
    let lines: Vec<&str> = file.as_str().unwrap().lines().collect();
    assert_eq!((lines.len(), lines[1]), (2, "مجموع المبيعات,,,,,0.00,,,"));
}
