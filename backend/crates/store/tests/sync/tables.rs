//! Reads the read tables back into the JSON that `domain::state::State` is written as, without our own code.
use mahalli_domain::event::ShopEvent;
use mahalli_domain::state::fold;
use serde_json::Value;
use sqlx::PgPool;
use uuid::Uuid;

const STATE: &str = "
select jsonb_build_object(
  'shop', s.shop, 'rate', s.rate, 'lastNo', s.last_no,
  'options', jsonb_build_object('print', s.print, 'cashierDiscount', s.cashier_discount, 'blindCount', s.blind_count),
  'drawer', jsonb_build_object('openU', s.open_u, 'openL', s.open_l, 'salesU', s.sales_u, 'salesL', s.sales_l,
    'debtsU', s.debts, 'debtsL', s.debts_l, 'outU', s.out, 'outL', s.out_l, 'takenU', s.taken_u, 'takenL', s.taken_l),
  'items', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'cat', cat, 'price', price,
      'cost', cost, 'min', min, 'barcode', barcode, 'stock', stock) order by seq), '[]')
    from items where branch_id = $1),
  'customers', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'balance', balance, 'moves', (
      select coalesce(jsonb_agg(jsonb_build_object('text', text, 'amount', amount,
        'at', (extract(epoch from at) * 1000)::bigint) order by m.seq), '[]')
      from customer_moves m where m.branch_id = $1 and m.customer_id = c.id)) order by seq), '[]')
    from customers c where branch_id = $1),
  'suppliers', (select coalesce(jsonb_agg(jsonb_build_object('name', name, 'owed', owed) order by seq), '[]')
    from suppliers where branch_id = $1),
  'spent', (select coalesce(jsonb_agg(jsonb_build_object('kind', kind, 'amount', amount,
      'at', (extract(epoch from at) * 1000)::bigint) order by seq), '[]')
    from expenses where branch_id = $1),
  'taken', (select coalesce(jsonb_agg(jsonb_build_object('u', u, 'l', l, 'note', note, 'rate', rate,
      'at', (extract(epoch from at) * 1000)::bigint) order by seq), '[]')
    from cash_taken where branch_id = $1),
  'shifts', (select coalesce(jsonb_agg(jsonb_build_object('at', (extract(epoch from at) * 1000)::bigint, 'by', by_user,
      'expectedU', expected_u, 'expectedL', expected_l, 'countedU', counted_u, 'countedL', counted_l,
      'takenU', taken_u, 'takenL', taken_l) order by seq), '[]')
    from shifts where branch_id = $1),
  'sales', (select coalesce(jsonb_agg(jsonb_build_object('type', 'sold',
      'id', (select e.id from events e where e.branch_id = $1 and e.seq = v.seq),
      'at', (extract(epoch from at) * 1000)::bigint, 'by', by_user, 'saleId', sale_id, 'no', no, 'discount', discount,
      'total', total, 'rate', rate, 'pay', pay, 'customerId', customer_id, 'paidU', paid_u, 'paidL', paid_l,
      'backU', back_u, 'backL', back_l, 'refunded', refunded, 'lines', (
        select jsonb_agg(jsonb_build_object('itemId', item_id, 'name', name, 'qty', qty, 'price', price, 'cost', cost)
          order by n)
        from sale_lines l where l.branch_id = $1 and l.seq = v.seq)) order by seq), '[]')
    from sales v where branch_id = $1)
) from shop_state s where s.branch_id = $1";

/// Rows where the days, or the lines, say something else than the sales they come from.
const WRONG_DAYS: &str = "
with real as (
  select s.* from sales s where s.branch_id = $1 and not s.refunded
), by_day as (
  select (r.at at time zone b.timezone)::date as day, extract(hour from r.at at time zone b.timezone)::int as hour,
    pay, by_user, count(*) as count, sum(total) as sales,
    sum((select sum(qty * cost) from sale_lines l where l.branch_id = $1 and l.seq = r.seq)) as cost
  from real r join branches b on b.id = r.branch_id group by 1, 2, 3, 4
), by_item as (
  select (r.at at time zone b.timezone)::date as day, item_id, l.name, count(*) as count, sum(qty) as qty,
    sum(amount) as sales, sum(qty * l.cost) as cost
  from real r join branches b on b.id = r.branch_id
    join sale_lines l on l.branch_id = $1 and l.seq = r.seq group by 1, 2, 3
), kept_days as (
  select day, hour::int, pay, by_user, count::bigint, sales::numeric, cost::numeric from day_sales where branch_id = $1
), kept_items as (
  select day, item_id, name, count::bigint, qty::numeric, sales::numeric, cost::numeric from day_items where branch_id = $1
)
select (select count(*) from (table by_day except table kept_days) x)
  + (select count(*) from (table kept_days except table by_day) x)
  + (select count(*) from (table by_item except table kept_items) x)
  + (select count(*) from (table kept_items except table by_item) x)
  + (select count(*) from sales s where s.branch_id = $1
     and total <> (select sum(amount) from sale_lines l where l.branch_id = $1 and l.seq = s.seq))";

pub async fn events(db: &PgPool, branch: Uuid) -> Vec<ShopEvent> {
    let list: Vec<Value> = sqlx::query_scalar(
        "select body || jsonb_build_object('id', id, 'by', by_user, 'at', (extract(epoch from at) * 1000)::bigint)
         from events where branch_id = $1 order by seq",
    )
    .bind(branch)
    .fetch_all(db)
    .await
    .unwrap();
    list.into_iter()
        .map(|e| serde_json::from_value(e).unwrap())
        .collect()
}

pub async fn assert_add_up(db: &PgPool, branch: Uuid, about: &str) {
    let mut expected = serde_json::to_value(fold(&events(db, branch).await)).unwrap();
    // no report reads the rate and the notes of these, nor the moves of a supplier: the tables leave them in the events
    let moves = expected["customers"].as_array_mut().unwrap().iter_mut();
    let moves = moves.flat_map(|c| c["moves"].as_array_mut().unwrap());
    let moves: Vec<&mut Value> = moves.collect();
    for one in moves {
        let one = one.as_object_mut().unwrap();
        one.remove("rate");
        one.remove("notes");
    }
    let suppliers = expected["suppliers"].as_array_mut().unwrap().iter_mut();
    suppliers.for_each(|x| drop(x.as_object_mut().unwrap().remove("moves")));
    let spent = expected["spent"].as_array_mut().unwrap().iter_mut();
    spent.for_each(|x| drop(x.as_object_mut().unwrap().remove("rate")));
    let kept: Value = sqlx::query_scalar(STATE)
        .bind(branch)
        .fetch_one(db)
        .await
        .unwrap();
    for (key, value) in expected.as_object().unwrap() {
        assert_eq!(&kept[key], value, "{about}: {key}");
    }
    assert_eq!(kept, expected, "{about}");
    let wrong: i64 = sqlx::query_scalar(WRONG_DAYS)
        .bind(branch)
        .fetch_one(db)
        .await
        .unwrap();
    assert_eq!(wrong, 0, "{about}: the days");
}

/// Every row of every read table, to see whether anything moved.
pub async fn dump(db: &PgPool) -> Vec<Value> {
    let mut all = Vec::new();
    for table in [
        "shop_state",
        "items",
        "customers",
        "customer_moves",
        "suppliers",
        "expenses",
        "cash_taken",
        "shifts",
        "sales",
        "sale_lines",
        "day_sales",
        "day_items",
    ] {
        let sql = format!(
            "select coalesce(jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text), '[]') from {table} t"
        );
        all.push(
            sqlx::query_scalar(sqlx::AssertSqlSafe(sql))
                .fetch_one(db)
                .await
                .unwrap(),
        );
    }
    all
}
