//! Writes a tally to its tables, all but the sales. Each table takes one statement, however many rows there are.
use mahalli_domain::event::ShopEvent;
use mahalli_domain::state::{Item, Shift, State};
use sqlx::PgConnection;
use uuid::Uuid;

use super::tally::Tally;
use super::touched::Touched;
use crate::Result;

/// One column of some rows, to send as an array.
pub fn column<'a, T, C>(rows: &'a [T], value: impl Fn(&'a T) -> C) -> Vec<C> {
    rows.iter().map(value).collect()
}

/// Empties every table that `write` fills.
pub async fn clear(conn: &mut PgConnection, branch_id: Uuid) -> Result<()> {
    for delete in [
        "delete from customer_moves where branch_id = $1",
        "delete from customers where branch_id = $1",
        "delete from items where branch_id = $1",
        "delete from suppliers where branch_id = $1",
        "delete from expenses where branch_id = $1",
        "delete from cash_taken where branch_id = $1",
        "delete from shifts where branch_id = $1",
        "delete from shop_state where branch_id = $1",
    ] {
        sqlx::query(delete).bind(branch_id).execute(&mut *conn).await?;
    }
    Ok(())
}

/// Forgets what these events moved in the customers' debts.
pub async fn remove_moves(conn: &mut PgConnection, branch_id: Uuid, of: &[(i64, ShopEvent)]) -> Result<()> {
    if of.is_empty() {
        return Ok(());
    }
    sqlx::query("delete from customer_moves where branch_id = $1 and seq = any($2)")
        .bind(branch_id)
        .bind(column(of, |(seq, _)| *seq))
        .execute(conn)
        .await?;
    Ok(())
}

/// Puts every row of the tally in place of the one that is there. An item that was touched and is not in the state
/// any more was removed.
pub async fn write(conn: &mut PgConnection, branch_id: Uuid, tally: &Tally, touched: &Touched) -> Result<()> {
    shop(conn, branch_id, &tally.state).await?;
    remove_items(conn, branch_id, tally, touched).await?;
    items(conn, branch_id, tally).await?;
    customers(conn, branch_id, tally).await?;
    moves(conn, branch_id, tally).await?;
    suppliers(conn, branch_id, tally).await?;
    expenses(conn, branch_id, tally).await?;
    cash_taken(conn, branch_id, tally).await?;
    shifts(conn, branch_id, &tally.shifts).await
}

async fn shop(conn: &mut PgConnection, branch_id: Uuid, state: &State) -> Result<()> {
    let State { options, drawer, .. } = state;
    sqlx::query(
        "insert into shop_state (branch_id, shop, rate, print, cashier_discount, blind_count, open_u, open_l, sales_u,
           sales_l, debts, debts_l, out, out_l, taken_u, taken_l, last_no)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)
         on conflict (branch_id) do update set shop = excluded.shop, rate = excluded.rate, print = excluded.print,
           cashier_discount = excluded.cashier_discount, blind_count = excluded.blind_count,
           open_u = excluded.open_u, open_l = excluded.open_l, sales_u = excluded.sales_u,
           sales_l = excluded.sales_l, debts = excluded.debts, debts_l = excluded.debts_l, out = excluded.out,
           out_l = excluded.out_l, taken_u = excluded.taken_u, taken_l = excluded.taken_l, last_no = excluded.last_no",
    )
    .bind(branch_id)
    .bind(&state.shop)
    .bind(state.rate)
    .bind(options.print)
    .bind(options.cashier_discount)
    .bind(options.blind_count)
    .bind(drawer.open_u)
    .bind(drawer.open_l)
    .bind(drawer.sales_u)
    .bind(drawer.sales_l)
    .bind(drawer.debts_u)
    .bind(drawer.debts_l)
    .bind(drawer.out_u)
    .bind(drawer.out_l)
    .bind(drawer.taken_u)
    .bind(drawer.taken_l)
    .bind(state.last_no)
    .execute(conn)
    .await?;
    Ok(())
}

async fn remove_items(
    conn: &mut PgConnection,
    branch_id: Uuid,
    tally: &Tally,
    touched: &Touched,
) -> Result<()> {
    let is_gone = |id: &&String| tally.state.items.get(id).is_none();
    let gone: Vec<&str> = touched.items.iter().filter(is_gone).map(String::as_str).collect();
    if gone.is_empty() {
        return Ok(());
    }
    sqlx::query("delete from items where branch_id = $1 and id = any($2)")
        .bind(branch_id)
        .bind(gone)
        .execute(conn)
        .await?;
    Ok(())
}

async fn items(conn: &mut PgConnection, branch_id: Uuid, tally: &Tally) -> Result<()> {
    let rows: Vec<&Item> = tally.state.items.values().collect();
    if rows.is_empty() {
        return Ok(());
    }
    sqlx::query(
        "insert into items (branch_id, id, seq, name, cat, price, cost, min, barcode, stock)
         select $1, * from unnest($2::text[], $3::bigint[], $4::text[], $5::text[], $6::bigint[], $7::bigint[],
           $8::bigint[], $9::text[], $10::bigint[])
         on conflict (branch_id, id) do update set seq = excluded.seq, name = excluded.name, cat = excluded.cat,
           price = excluded.price, cost = excluded.cost, min = excluded.min, barcode = excluded.barcode,
           stock = excluded.stock",
    )
    .bind(branch_id)
    .bind(column(&rows, |x| x.info.id.as_str()))
    .bind(column(&rows, |x| tally.items.get(&x.info.id).copied()))
    .bind(column(&rows, |x| x.info.name.as_str()))
    .bind(column(&rows, |x| x.info.cat.as_str()))
    .bind(column(&rows, |x| x.info.price))
    .bind(column(&rows, |x| x.info.cost))
    .bind(column(&rows, |x| x.info.min))
    .bind(column(&rows, |x| x.info.barcode.as_str()))
    .bind(column(&rows, |x| x.stock))
    .execute(conn)
    .await?;
    Ok(())
}

async fn customers(conn: &mut PgConnection, branch_id: Uuid, tally: &Tally) -> Result<()> {
    let rows: Vec<_> = tally.state.customers.values().collect();
    if rows.is_empty() {
        return Ok(());
    }
    sqlx::query(
        "insert into customers (branch_id, id, seq, name, balance)
         select $1, * from unnest($2::text[], $3::bigint[], $4::text[], $5::bigint[])
         on conflict (branch_id, id) do update set seq = excluded.seq, name = excluded.name,
           balance = excluded.balance",
    )
    .bind(branch_id)
    .bind(column(&rows, |x| x.id.as_str()))
    .bind(column(&rows, |x| tally.customers.get(&x.id).copied()))
    .bind(column(&rows, |x| x.name.as_str()))
    .bind(column(&rows, |x| x.balance))
    .execute(conn)
    .await?;
    Ok(())
}

async fn moves(conn: &mut PgConnection, branch_id: Uuid, tally: &Tally) -> Result<()> {
    let rows = &tally.moves;
    if rows.is_empty() {
        return Ok(());
    }
    sqlx::query(
        "insert into customer_moves (branch_id, seq, customer_id, text, amount, at)
         select $1, seq, customer_id, text, amount, to_timestamp(at / 1000.0)
         from unnest($2::bigint[], $3::text[], $4::text[], $5::bigint[], $6::bigint[])
           as new (seq, customer_id, text, amount, at)",
    )
    .bind(branch_id)
    .bind(column(rows, |(seq, ..)| *seq))
    .bind(column(rows, |(_, customer_id, _)| customer_id.as_str()))
    .bind(column(rows, |(.., x)| x.text.as_str()))
    .bind(column(rows, |(.., x)| x.amount))
    .bind(column(rows, |(.., x)| x.at))
    .execute(conn)
    .await?;
    Ok(())
}

async fn suppliers(conn: &mut PgConnection, branch_id: Uuid, tally: &Tally) -> Result<()> {
    let rows: Vec<_> = tally.state.suppliers.values().collect();
    if rows.is_empty() {
        return Ok(());
    }
    sqlx::query(
        "insert into suppliers (branch_id, name, seq, owed)
         select $1, * from unnest($2::text[], $3::bigint[], $4::bigint[])
         on conflict (branch_id, name) do update set seq = excluded.seq, owed = excluded.owed",
    )
    .bind(branch_id)
    .bind(column(&rows, |x| x.name.as_str()))
    .bind(column(&rows, |x| tally.suppliers.get(&x.name).copied()))
    .bind(column(&rows, |x| x.owed))
    .execute(conn)
    .await?;
    Ok(())
}

async fn expenses(conn: &mut PgConnection, branch_id: Uuid, tally: &Tally) -> Result<()> {
    let rows = &tally.spent;
    if rows.is_empty() {
        return Ok(());
    }
    sqlx::query(
        "insert into expenses (branch_id, seq, at, day, by_user, kind, amount)
         select b.id, new.seq, t.at, (t.at at time zone b.timezone)::date, new.by_user, new.kind, new.amount
         from branches b
           cross join unnest($2::bigint[], $3::bigint[], $4::uuid[], $5::text[], $6::bigint[])
             as new (seq, ms, by_user, kind, amount)
           cross join lateral to_timestamp(new.ms / 1000.0) as t (at)
         where b.id = $1",
    )
    .bind(branch_id)
    .bind(column(rows, |(seq, ..)| *seq))
    .bind(column(rows, |(.., x)| x.at))
    .bind(column(rows, |(_, by, _)| *by))
    .bind(column(rows, |(.., x)| x.kind.as_str()))
    .bind(column(rows, |(.., x)| x.amount))
    .execute(conn)
    .await?;
    Ok(())
}

async fn cash_taken(conn: &mut PgConnection, branch_id: Uuid, tally: &Tally) -> Result<()> {
    let rows = &tally.taken;
    if rows.is_empty() {
        return Ok(());
    }
    sqlx::query(
        "insert into cash_taken (branch_id, seq, at, day, by_user, u, l, note, rate)
         select b.id, new.seq, t.at, (t.at at time zone b.timezone)::date, new.by_user, new.u, new.l, new.note, new.rate
         from branches b
           cross join unnest($2::bigint[], $3::bigint[], $4::uuid[], $5::bigint[], $6::bigint[], $7::text[],
             $8::bigint[]) as new (seq, ms, by_user, u, l, note, rate)
           cross join lateral to_timestamp(new.ms / 1000.0) as t (at)
         where b.id = $1",
    )
    .bind(branch_id)
    .bind(column(rows, |(seq, ..)| *seq))
    .bind(column(rows, |(.., x)| x.at))
    .bind(column(rows, |(_, by, _)| *by))
    .bind(column(rows, |(.., x)| x.u))
    .bind(column(rows, |(.., x)| x.l))
    .bind(column(rows, |(.., x)| x.note.as_str()))
    .bind(column(rows, |(.., x)| x.rate))
    .execute(conn)
    .await?;
    Ok(())
}

async fn shifts(conn: &mut PgConnection, branch_id: Uuid, rows: &[(i64, Shift)]) -> Result<()> {
    if rows.is_empty() {
        return Ok(());
    }
    sqlx::query(
        "insert into shifts (branch_id, seq, at, day, by_user, expected_u, expected_l, counted_u, counted_l,
           taken_u, taken_l)
         select b.id, new.seq, t.at, (t.at at time zone b.timezone)::date, new.by_user, new.expected_u,
           new.expected_l, new.counted_u, new.counted_l, new.taken_u, new.taken_l
         from branches b
           cross join unnest($2::bigint[], $3::bigint[], $4::uuid[], $5::bigint[], $6::bigint[], $7::bigint[],
             $8::bigint[], $9::bigint[], $10::bigint[])
             as new (seq, ms, by_user, expected_u, expected_l, counted_u, counted_l, taken_u, taken_l)
           cross join lateral to_timestamp(new.ms / 1000.0) as t (at)
         where b.id = $1",
    )
    .bind(branch_id)
    .bind(column(rows, |(seq, _)| *seq))
    .bind(column(rows, |(_, x)| x.at))
    .bind(column(rows, |(_, x)| x.by))
    .bind(column(rows, |(_, x)| x.expected_u))
    .bind(column(rows, |(_, x)| x.expected_l))
    .bind(column(rows, |(_, x)| x.counted_u))
    .bind(column(rows, |(_, x)| x.counted_l))
    .bind(column(rows, |(_, x)| x.taken_u))
    .bind(column(rows, |(_, x)| x.taken_l))
    .execute(conn)
    .await?;
    Ok(())
}
