use std::time::Duration;

use axum::Json;
use axum::http::{HeaderName, StatusCode, header};
use axum::response::{IntoResponse, Response};
use mahalli_store::Error as StoreError;
use serde_json::json;

/// How long a caller waits when the database had no room for the call.
const WAIT_FOR_ROOM: Duration = Duration::from_secs(5);

/// Every refusal the API gives. The texts are shown to people as they are: see `design/voice.md`.
#[derive(Debug)]
pub enum ApiError {
    BadRequest(&'static str),
    Unauthorized(&'static str),
    Forbidden(&'static str),
    NotFound,
    Conflict(&'static str),
    /// A till's copy of the events is of another list than ours: it pulls all of it again.
    LogChanged,
    TooLarge,
    TooMany {
        wait: Duration,
    },
    /// It may work a little later, with nothing changed.
    Unavailable,
    Internal,
}

pub type Result<T> = std::result::Result<T, ApiError>;

impl ApiError {
    pub const SIGN_IN: Self = Self::Unauthorized("فوت من جديد برقمك وكلمة السر");
    pub const WRONG_LOGIN: Self = Self::Unauthorized("رقم التلفون أو كلمة السر غلط");
    pub const NOT_YOURS: Self = Self::Forbidden("هيدي بدّها صاحب المحل");

    fn parts(&self) -> (StatusCode, &'static str, &'static str) {
        match self {
            Self::BadRequest(message) => (StatusCode::BAD_REQUEST, "bad_request", message),
            Self::Unauthorized(message) => (StatusCode::UNAUTHORIZED, "unauthorized", message),
            Self::Forbidden(message) => (StatusCode::FORBIDDEN, "forbidden", message),
            Self::NotFound => (StatusCode::NOT_FOUND, "not_found", "ما لقيناها"),
            Self::Conflict(message) => (StatusCode::CONFLICT, "conflict", message),
            Self::LogChanged => (StatusCode::CONFLICT, "log_changed", "عم نرجّع نجيب كل شي من الأول"),
            Self::TooLarge => (StatusCode::PAYLOAD_TOO_LARGE, "too_large", "كتير كبير، ابعت أقل"),
            Self::TooMany { .. } => (
                StatusCode::TOO_MANY_REQUESTS,
                "too_many",
                "جرّبت كتير، نطور شوي وارجع جرّب",
            ),
            Self::Unavailable => (
                StatusCode::SERVICE_UNAVAILABLE,
                "unavailable",
                "السيرفر مش جاهز هلّق، جرّب بعد شوي",
            ),
            Self::Internal => (
                StatusCode::INTERNAL_SERVER_ERROR,
                "internal",
                "صار غلط من عنّا، جرّب بعد شوي",
            ),
        }
    }
}

/// For the command line, where there is nobody to send a response to.
impl std::fmt::Display for ApiError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        let (_, code, message) = self.parts();
        write!(f, "{code}: {message}")
    }
}

impl std::error::Error for ApiError {}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        let (status, code, message) = self.parts();
        let body = Json(json!({ "error": { "code": code, "message": message } }));
        match self {
            Self::TooMany { wait } => (status, [retry_after(wait)], body).into_response(),
            Self::Unavailable => (status, [retry_after(WAIT_FOR_ROOM)], body).into_response(),
            _ => (status, body).into_response(),
        }
    }
}

fn retry_after(wait: Duration) -> (HeaderName, String) {
    (header::RETRY_AFTER, wait.as_secs().max(1).to_string())
}

impl From<StoreError> for ApiError {
    fn from(error: StoreError) -> Self {
        match error {
            StoreError::NotFound => Self::NotFound,
            StoreError::Forbidden => Self::Forbidden("هالفرع مش معطى إلك"),
            StoreError::PhoneTaken => Self::Conflict("هالرقم مستعمل، جرّب رقم تاني"),
            StoreError::LastOwner => Self::Conflict("لازم يضل في صاحب محل واحد عالقليلة"),
            StoreError::IncompleteUser => {
                Self::BadRequest("الكاشير بدّو رمز من 4 أرقام، وغيرو بدّو رقم تلفون وكلمة سر")
            }
            StoreError::PlanRetired => Self::Conflict("هالاشتراك وقف، نقّي غيرو"),
            StoreError::EndlessDiscount => Self::BadRequest("اكتب لأيمتى الحسم"),
            StoreError::OfferTaken => Self::Conflict("في محلات أكتر من هيك أخدت العرض، اكتب رقم أكبر"),
            StoreError::PasswordChanged => Self::SIGN_IN,
            StoreError::LogChanged => Self::LogChanged,
            StoreError::Busy => Self::TooMany {
                wait: Duration::from_secs(2),
            },
            StoreError::TooMany { wait } => Self::TooMany { wait },
            StoreError::Unavailable => no_room(),
            StoreError::Database(error) => broken(&error.to_string()),
        }
    }
}

fn no_room() -> ApiError {
    tracing::warn!("no connection to the database was free in time");
    ApiError::Unavailable
}

fn broken(error: &str) -> ApiError {
    tracing::error!(error, "database");
    ApiError::Internal
}
