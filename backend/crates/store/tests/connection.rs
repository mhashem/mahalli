//! What our own connections ask of PostgreSQL.
use sqlx::PgPool;

/// Compiling a query takes longer than any of ours runs: it was more than half of the time of the accounts list.
#[sqlx::test]
async fn postgres_does_not_compile_our_queries(db: PgPool) {
    let options = db.connect_options().as_ref().clone();
    let ours = mahalli_store::pool(options.options([("statement_timeout", "1234")]), 1);
    let show = async |setting: &'static str| -> String {
        sqlx::query_scalar(setting).fetch_one(&ours).await.unwrap()
    };
    assert_eq!(show("show jit").await, "off");
    assert_eq!(
        show("show statement_timeout").await,
        "1234ms",
        "what the caller asked for stays"
    );
}
