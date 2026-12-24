//! The rules the database keeps by itself, even against a mistake in our code.
use sqlx::PgPool;

/// Two accounts: `1` has a branch and an owner, `2` has a branch.
const SEED: &str = "
insert into accounts (id, name) values
  ('00000000-0000-0000-0000-0000000000a1', 'one'), ('00000000-0000-0000-0000-0000000000a2', 'two');
insert into branches (id, account_id, name, area) values
  ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000a1', 'b', ''),
  ('00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-0000000000a2', 'b', '');
insert into users (id, account_id, name, role, phone, password_hash) values
  ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000a1', 'u', 'owner', '+9613000001', 'x');
insert into devices (id, branch_id, name, number, token_hash) values
  ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000b1', 'd', 1, sha256('d'));
insert into events (branch_id, seq, id, at, by_user, body) values
  ('00000000-0000-0000-0000-0000000000b1', 1, '00000000-0000-0000-0000-0000000000e1', now(),
   '00000000-0000-0000-0000-0000000000c1', '{\"type\": \"rateSet\", \"rate\": 1}');
";

#[sqlx::test]
async fn the_database_refuses_what_the_rules_forbid(db: PgPool) {
    sqlx::raw_sql(SEED).execute(&db).await.unwrap();
    for (rule, sql) in [
        (
            "branches_name_check",
            "insert into branches (account_id, name, area) values ('00000000-0000-0000-0000-0000000000a1', ' ', '')",
        ),
        (
            "branches_account_id_fkey",
            "insert into branches (account_id, name, area) values (gen_random_uuid(), 'b', '')",
        ),
        (
            "users_phone_key",
            "insert into users (account_id, name, role, phone, password_hash) values
             ('00000000-0000-0000-0000-0000000000a2', 'u', 'owner', '+9613000001', 'x')",
        ),
        ("users_phone_check", "update users set phone = '03000001'"),
        ("users_role_check", "update users set role = 'admin'"),
        (
            "users_portal_needs_password",
            "update users set password_hash = null",
        ),
        ("users_portal_needs_password", "update users set phone = null"),
        ("users_cashier_has_pin_only", "update users set role = 'cashier'"),
        ("users_pin_check", "update users set pin_salt = sha256('s')"),
        (
            "user_branches_branch_id_account_id_fkey",
            "insert into user_branches (user_id, branch_id, account_id) values
             ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000b2',
              '00000000-0000-0000-0000-0000000000a1')",
        ),
        (
            "user_branches_user_id_account_id_fkey",
            "insert into user_branches (user_id, branch_id, account_id) values
             ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000b2',
              '00000000-0000-0000-0000-0000000000a2')",
        ),
        (
            "sessions_token_hash_check",
            "insert into sessions (token_hash, user_id, expires_at) values
             ('raw token', '00000000-0000-0000-0000-0000000000c1', now())",
        ),
        (
            "devices_token_hash_check",
            "update devices set token_hash = 'raw token'",
        ),
        (
            "devices_branch_id_number_key",
            "insert into devices (branch_id, name, number, token_hash) values
             ('00000000-0000-0000-0000-0000000000b1', 'd', 1, sha256('e'))",
        ),
        (
            "events_branch_id_id_key",
            "insert into events (branch_id, seq, id, at, by_user, body)
             select branch_id, 2, id, at, by_user, body from events",
        ),
        (
            "events_pkey",
            "insert into events (branch_id, seq, id, at, by_user, body)
             select branch_id, seq, gen_random_uuid(), at, by_user, body from events",
        ),
        (
            "subscriptions_discount_has_an_end",
            "insert into subscriptions (account_id, trial_ends, discount_pct) values
             ('00000000-0000-0000-0000-0000000000a1', now(), 50)",
        ),
        ("launch_offer_check", "update launch_offer set taken = places + 1"),
        ("events_body_check", "update events set body = '{}'"),
    ] {
        let refused = sqlx::raw_sql(sql).execute(&db).await.expect_err(rule);
        let named = refused.as_database_error().and_then(|e| e.constraint());
        assert_eq!(named, Some(rule), "{refused}");
    }
}
