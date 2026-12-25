//! Reads the part of a branch's state that some events touch.
use std::collections::HashSet;

use mahalli_domain::event::{Body, ItemInfo, Options};
use mahalli_domain::state::{Customer, Drawer, Item, Sale, State, Supplier};
use sqlx::PgConnection;
use uuid::Uuid;

use super::tally::Tally;
use super::touched::Touched;
use crate::Result;
use crate::events::Stored;

/// What is in the sales that are named becomes part of `touched`.
pub async fn load(conn: &mut PgConnection, branch_id: Uuid, touched: &mut Touched) -> Result<Tally> {
    let mut tally = Tally {
        state: shop(conn, branch_id).await?,
        ..Tally::default()
    };
    sales(conn, branch_id, touched, &mut tally).await?;
    items(conn, branch_id, &touched.items, &mut tally).await?;
    customers(conn, branch_id, &touched.customers, &mut tally).await?;
    suppliers(conn, branch_id, &touched.suppliers, &mut tally).await?;
    Ok(tally)
}

fn keys(set: &HashSet<String>) -> Vec<&str> {
    set.iter().map(String::as_str).collect()
}

#[derive(sqlx::FromRow)]
struct ShopRow {
    shop: Option<String>,
    rate: i64,
    print: bool,
    cashier_discount: bool,
    blind_count: bool,
    open_u: i64,
    open_l: i64,
    sales_u: i64,
    sales_l: i64,
    debts: i64,
    debts_l: i64,
    out: i64,
    out_l: i64,
    taken_u: i64,
    taken_l: i64,
    last_no: i64,
}

async fn shop(conn: &mut PgConnection, branch_id: Uuid) -> Result<State> {
    let row: Option<ShopRow> = sqlx::query_as(
        "select shop, rate, print, cashier_discount, blind_count, open_u, open_l, sales_u, sales_l, debts, debts_l, out,
           out_l, taken_u, taken_l, last_no
         from shop_state where branch_id = $1",
    )
    .bind(branch_id)
    .fetch_optional(conn)
    .await?;
    Ok(row.map_or_else(State::default, ShopRow::into_state))
}

impl ShopRow {
    fn into_state(self) -> State {
        State {
            shop: self.shop,
            rate: self.rate,
            options: Options {
                print: self.print,
                cashier_discount: self.cashier_discount,
                blind_count: self.blind_count,
            },
            drawer: Drawer {
                open_u: self.open_u,
                open_l: self.open_l,
                sales_u: self.sales_u,
                sales_l: self.sales_l,
                debts_u: self.debts,
                debts_l: self.debts_l,
                out_u: self.out,
                out_l: self.out_l,
                taken_u: self.taken_u,
                taken_l: self.taken_l,
            },
            last_no: self.last_no,
            ..State::default()
        }
    }
}

#[derive(sqlx::FromRow)]
struct SaleRow {
    refunded: bool,
    #[sqlx(flatten)]
    stored: Stored,
}

async fn sales(
    conn: &mut PgConnection,
    branch_id: Uuid,
    touched: &mut Touched,
    tally: &mut Tally,
) -> Result<()> {
    if touched.sales.is_empty() {
        return Ok(());
    }
    let rows: Vec<SaleRow> = sqlx::query_as(
        "select s.refunded, e.seq, e.id, (extract(epoch from e.at) * 1000)::bigint as at, e.by_user, e.body
         from sales s join events e on e.branch_id = s.branch_id and e.seq = s.seq
         where s.branch_id = $1 and s.sale_id = any($2)",
    )
    .bind(branch_id)
    .bind(keys(&touched.sales))
    .fetch_all(conn)
    .await?;
    for SaleRow { refunded, stored } in rows {
        let seq = stored.seq;
        let event = stored.into_event();
        let Body::Sold(sold) = event.body else { continue };
        touched.add_sale(&sold);
        tally.sales.insert(sold.sale_id.clone(), seq);
        let sale = Sale {
            id: event.id,
            at: event.at,
            by: event.by,
            refunded,
            sold,
        };
        tally.state.sales.insert(sale.sold.sale_id.clone(), sale);
    }
    Ok(())
}

#[derive(sqlx::FromRow)]
struct ItemRow {
    seq: i64,
    stock: Option<i64>,
    #[sqlx(json)]
    info: ItemInfo,
}

async fn items(
    conn: &mut PgConnection,
    branch_id: Uuid,
    ids: &HashSet<String>,
    tally: &mut Tally,
) -> Result<()> {
    if ids.is_empty() {
        return Ok(());
    }
    let rows: Vec<ItemRow> = sqlx::query_as(
        "select seq, stock, jsonb_build_object('id', id, 'name', name, 'cat', cat, 'price', price, 'cost', cost,
           'min', min, 'barcode', barcode) as info
         from items where branch_id = $1 and id = any($2)",
    )
    .bind(branch_id)
    .bind(keys(ids))
    .fetch_all(conn)
    .await?;
    for ItemRow { seq, stock, info } in rows {
        tally.items.insert(info.id.clone(), seq);
        tally.state.items.insert(info.id.clone(), Item { info, stock });
    }
    Ok(())
}

async fn customers(
    conn: &mut PgConnection,
    branch_id: Uuid,
    ids: &HashSet<String>,
    tally: &mut Tally,
) -> Result<()> {
    if ids.is_empty() {
        return Ok(());
    }
    let rows: Vec<(String, i64, String, i64)> =
        sqlx::query_as("select id, seq, name, balance from customers where branch_id = $1 and id = any($2)")
            .bind(branch_id)
            .bind(keys(ids))
            .fetch_all(conn)
            .await?;
    for (id, seq, name, balance) in rows {
        tally.customers.insert(id.clone(), seq);
        let customer = Customer {
            id: id.clone(),
            name,
            moves: Vec::new(),
            balance,
        };
        tally.state.customers.insert(id, customer);
    }
    Ok(())
}

async fn suppliers(
    conn: &mut PgConnection,
    branch_id: Uuid,
    names: &HashSet<String>,
    tally: &mut Tally,
) -> Result<()> {
    if names.is_empty() {
        return Ok(());
    }
    let rows: Vec<(String, i64, i64)> =
        sqlx::query_as("select name, seq, owed from suppliers where branch_id = $1 and name = any($2)")
            .bind(branch_id)
            .bind(keys(names))
            .fetch_all(conn)
            .await?;
    for (name, seq, owed) in rows {
        tally.suppliers.insert(name.clone(), seq);
        let supplier = Supplier {
            name: name.clone(),
            owed,
            moves: Vec::new(),
        };
        tally.state.suppliers.insert(name, supplier);
    }
    Ok(())
}
