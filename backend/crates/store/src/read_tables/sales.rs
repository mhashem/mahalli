//! The sales, their lines, and the sums of each day.
//!
//! A sale that changes is taken out of its day, written again and put back in, so the sums always follow the rows.
use mahalli_domain::state::Sale;
use sqlx::PgConnection;
use uuid::Uuid;

use super::tally::Tally;
use super::write::column;
use crate::Result;

/// Sales in one statement.
const PART: usize = 1000;

pub async fn clear(conn: &mut PgConnection, branch_id: Uuid) -> Result<()> {
    for delete in [
        "delete from day_sales where branch_id = $1",
        "delete from day_items where branch_id = $1",
        "delete from sale_lines where branch_id = $1",
        "delete from sales where branch_id = $1",
    ] {
        sqlx::query(delete).bind(branch_id).execute(&mut *conn).await?;
    }
    Ok(())
}

/// Makes the rows of the named sales what the tally says; one that is not in it goes away.
pub async fn replace(conn: &mut PgConnection, branch_id: Uuid, named: &[&str], tally: &Tally) -> Result<()> {
    for part in named.chunks(PART) {
        remove(conn, branch_id, part).await?;
        let rows: Vec<(i64, &Sale)> = part
            .iter()
            .filter_map(|id| Some((*tally.sales.get(*id)?, tally.state.sales.get(*id)?)))
            .collect();
        if rows.is_empty() {
            continue;
        }
        insert(conn, branch_id, &rows).await?;
        insert_lines(conn, branch_id, &rows).await?;
        add_to_days(conn, branch_id, &column(&rows, |(seq, _)| *seq), 1).await?;
    }
    Ok(())
}

async fn remove(conn: &mut PgConnection, branch_id: Uuid, sale_ids: &[&str]) -> Result<()> {
    let old: Vec<i64> =
        sqlx::query_scalar("select seq from sales where branch_id = $1 and sale_id = any($2)")
            .bind(branch_id)
            .bind(sale_ids)
            .fetch_all(&mut *conn)
            .await?;
    if old.is_empty() {
        return Ok(());
    }
    add_to_days(conn, branch_id, &old, -1).await?;
    for delete in [
        "delete from day_sales where branch_id = $1 and count = 0
           and day in (select day from sales where branch_id = $1 and seq = any($2))",
        "delete from day_items where branch_id = $1 and count = 0
           and day in (select day from sales where branch_id = $1 and seq = any($2))",
        "delete from sales where branch_id = $1 and seq = any($2)",
    ] {
        sqlx::query(delete)
            .bind(branch_id)
            .bind(&old)
            .execute(&mut *conn)
            .await?;
    }
    Ok(())
}

/// Adds these sales to the sums of their days (`sign` 1), or takes them off (`sign` -1).
async fn add_to_days(conn: &mut PgConnection, branch_id: Uuid, seqs: &[i64], sign: i64) -> Result<()> {
    for add in [
        "insert into day_sales as d (branch_id, day, hour, pay, by_user, count, sales, cost)
         select branch_id, day, hour, pay, by_user, $3 * count(*), $3 * sum(total), $3 * sum(cost)
         from sales where branch_id = $1 and seq = any($2) and not refunded
         group by branch_id, day, hour, pay, by_user
         on conflict (branch_id, day, hour, pay, by_user) do update
           set count = d.count + excluded.count, sales = d.sales + excluded.sales, cost = d.cost + excluded.cost",
        "insert into day_items as d (branch_id, day, item_id, name, count, qty, sales, cost)
         select s.branch_id, s.day, l.item_id, l.name, $3 * count(*), $3 * sum(l.qty), $3 * sum(l.amount),
           $3 * sum(l.qty * l.cost)
         from sales s join sale_lines l on l.branch_id = s.branch_id and l.seq = s.seq
         where s.branch_id = $1 and s.seq = any($2) and not s.refunded
         group by s.branch_id, s.day, l.item_id, l.name
         on conflict (branch_id, day, item_id, name) do update
           set count = d.count + excluded.count, qty = d.qty + excluded.qty, sales = d.sales + excluded.sales,
             cost = d.cost + excluded.cost",
    ] {
        sqlx::query(add)
            .bind(branch_id)
            .bind(seqs)
            .bind(sign)
            .execute(&mut *conn)
            .await?;
    }
    Ok(())
}

async fn insert(conn: &mut PgConnection, branch_id: Uuid, rows: &[(i64, &Sale)]) -> Result<()> {
    sqlx::query(
        "insert into sales (branch_id, seq, sale_id, at, day, hour, by_user, no, total, cost, discount, rate, pay,
           customer_id, paid_u, paid_l, back_u, back_l, refunded)
         select b.id, new.seq, new.sale_id, t.at, (t.at at time zone b.timezone)::date,
           extract(hour from t.at at time zone b.timezone)::smallint, new.by_user, new.no, new.total, new.cost,
           new.discount, new.rate, new.pay, new.customer_id, new.paid_u, new.paid_l, new.back_u, new.back_l,
           new.refunded
         from branches b
           cross join unnest($2::bigint[], $3::text[], $4::bigint[], $5::uuid[], $6::bigint[], $7::bigint[],
             $8::bigint[], $9::bigint[], $10::bigint[], $11::text[], $12::text[], $13::bigint[], $14::bigint[],
             $15::bigint[], $16::bigint[], $17::boolean[])
             as new (seq, sale_id, ms, by_user, no, total, cost, discount, rate, pay, customer_id, paid_u, paid_l,
               back_u, back_l, refunded)
           cross join lateral to_timestamp(new.ms / 1000.0) as t (at)
         where b.id = $1",
    )
    .bind(branch_id)
    .bind(column(rows, |(seq, _)| *seq))
    .bind(column(rows, |(_, x)| x.sold.sale_id.as_str()))
    .bind(column(rows, |(_, x)| x.at))
    .bind(column(rows, |(_, x)| x.by))
    .bind(column(rows, |(_, x)| x.sold.no))
    .bind(column(rows, |(_, x)| x.sold.total))
    .bind(column(rows, |(_, x)| cost(x)))
    .bind(column(rows, |(_, x)| x.sold.discount))
    .bind(column(rows, |(_, x)| x.sold.rate))
    .bind(column(rows, |(_, x)| x.sold.pay.as_str()))
    .bind(column(rows, |(_, x)| x.sold.customer_id.as_deref()))
    .bind(column(rows, |(_, x)| x.sold.paid_u))
    .bind(column(rows, |(_, x)| x.sold.paid_l))
    .bind(column(rows, |(_, x)| x.sold.back_u))
    .bind(column(rows, |(_, x)| x.sold.back_l))
    .bind(column(rows, |(_, x)| x.refunded))
    .execute(conn)
    .await?;
    Ok(())
}

fn cost(sale: &Sale) -> i64 {
    sale.sold.lines.iter().map(|l| l.qty * l.cost).sum()
}

async fn insert_lines(conn: &mut PgConnection, branch_id: Uuid, rows: &[(i64, &Sale)]) -> Result<()> {
    let lines: Vec<_> = rows
        .iter()
        .flat_map(|(seq, sale)| {
            let lines = (1_i32..).zip(&sale.sold.lines).zip(sale.sold.line_totals());
            lines.map(|((n, line), amount)| (*seq, n, line, amount))
        })
        .collect();
    sqlx::query(
        "insert into sale_lines (branch_id, seq, n, item_id, name, qty, price, cost, amount)
         select $1, * from unnest($2::bigint[], $3::integer[], $4::text[], $5::text[], $6::bigint[], $7::bigint[],
           $8::bigint[], $9::bigint[])",
    )
    .bind(branch_id)
    .bind(column(&lines, |(seq, ..)| *seq))
    .bind(column(&lines, |(_, n, ..)| *n))
    .bind(column(&lines, |(_, _, l, _)| l.item_id.as_str()))
    .bind(column(&lines, |(_, _, l, _)| l.name.as_str()))
    .bind(column(&lines, |(_, _, l, _)| l.qty))
    .bind(column(&lines, |(_, _, l, _)| l.price))
    .bind(column(&lines, |(_, _, l, _)| l.cost))
    .bind(column(&lines, |(.., amount)| *amount))
    .execute(conn)
    .await?;
    Ok(())
}
