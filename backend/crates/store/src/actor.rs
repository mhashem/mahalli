use mahalli_domain::permissions::Role;
use uuid::Uuid;

/// The signed-in user a call is made for. The account always comes from here, never from a request, so one
/// account cannot reach another's data by sending its ids.
#[derive(Debug, Clone, Copy, sqlx::FromRow)]
pub struct Actor {
    pub account_id: Uuid,
    pub user_id: Uuid,
    #[sqlx(try_from = "String")]
    pub role: Role,
}
