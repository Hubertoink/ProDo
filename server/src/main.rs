use axum::{
    extract::{ws::Message, DefaultBodyLimit, State, WebSocketUpgrade},
    http::{header, HeaderMap, HeaderValue, Method, StatusCode},
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use deadpool_postgres::{Manager, Pool};
use serde::Deserialize;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{env, path::PathBuf, sync::Arc, time::Duration};
use tokio::sync::{broadcast, Semaphore};
use tokio_postgres::NoTls;
use tower_http::{cors::CorsLayer, services::ServeDir, set_header::SetResponseHeaderLayer};
use uuid::Uuid;
mod auth;
mod impacto;
mod canva;
mod credentials;
mod mail;
mod openai_keys;
mod operator;
mod scheduler;
mod sync;

#[derive(Clone)]
struct App {
    pool: Pool,
    changes: broadcast::Sender<String>,
    files: PathBuf,
    hash_slots: Arc<Semaphore>,
    api_slots: Arc<Semaphore>,
    keys: openai_keys::SessionKeys,
    provider_cipher: Option<Arc<credentials::Cipher>>,
    canva: Option<Arc<canva::Canva>>,
    mail: Option<Arc<mail::Mailer>>,
}
struct ErrMsg(StatusCode, &'static str);
impl IntoResponse for ErrMsg {
    fn into_response(self) -> Response {
        (self.0, Json(json!({"error":self.1}))).into_response()
    }
}
type Res<T> = Result<T, ErrMsg>;
type Reply = Res<Json<Value>>;
const BAD: ErrMsg = ErrMsg(StatusCode::BAD_REQUEST, "Ungültige Eingabe.");
const FORBIDDEN: ErrMsg = ErrMsg(StatusCode::FORBIDDEN, "Keine Berechtigung.");
const UNAUTHORIZED: ErrMsg = ErrMsg(StatusCode::UNAUTHORIZED, "Bitte erneut anmelden.");
const BUSY: ErrMsg = ErrMsg(
    StatusCode::TOO_MANY_REQUESTS,
    "Bitte später erneut versuchen.",
);
const FAILED: ErrMsg = ErrMsg(StatusCode::INTERNAL_SERVER_ERROR, "Server nicht verfügbar.");
impl From<tokio_postgres::Error> for ErrMsg {
    fn from(e: tokio_postgres::Error) -> Self {
        if e.code() == Some(&tokio_postgres::error::SqlState::UNIQUE_VIOLATION) {
            return ErrMsg(StatusCode::CONFLICT, "Eintrag bereits vorhanden.");
        }
        eprintln!("PostgreSQL: {:?}", e.code());
        FAILED
    }
}
impl App {
    async fn db(&self) -> Res<deadpool_postgres::Client> {
        self.pool.get().await.map_err(|_| FAILED)
    }
    fn changed(&self, team: &str) {
        let _ = self.changes.send(team.to_owned());
    }
}
fn digest(s: impl AsRef<[u8]>) -> String {
    format!("{:x}", Sha256::digest(s))
}
fn secret() -> String {
    format!("{}{}", Uuid::new_v4().simple(), Uuid::new_v4().simple())
}
async fn health(State(app): State<App>) -> Reply {
    app.db().await?.simple_query("SELECT 1").await?;
    Ok(Json(json!({"ok":true})))
}
async fn events(State(app): State<App>, ws: WebSocketUpgrade) -> Response {
    ws.max_message_size(512).on_upgrade(move |mut socket| async move {
        let Ok(Some(Ok(Message::Text(token))))=tokio::time::timeout(Duration::from_secs(8),socket.recv()).await else{return};
        let Ok(db)=app.db().await else{return};
        let mut rx=app.changes.subscribe();
        let Ok(actor)=auth::lookup(&db,token.as_str()).await else{return};
        drop(db);
        loop {
            tokio::select!{
                event=rx.recv()=>{
                    if let Ok(team)=event {if team!=actor.team {continue;}}
                    if socket.send(Message::Text("sync".into())).await.is_err(){break}
                    let Ok(db)=app.db().await else {break};
                    if auth::lookup(&db,token.as_str()).await.is_err(){break}
                },
                _=tokio::time::sleep(Duration::from_secs(25))=>if socket.send(Message::Ping(Default::default())).await.is_err(){break},
                m=socket.recv()=>if !matches!(m,Some(Ok(Message::Pong(_)))){break}
            }
        }
    })
}
async fn external(
    State(app): State<App>,
    headers: HeaderMap,
    Json(request): Json<Value>,
) -> Res<Response> {
    let actor = auth::actor(&app.db().await?, &headers).await?;
    actor.writer()?;
    let slot = app
        .api_slots
        .clone()
        .try_acquire_owned()
        .map_err(|_| BUSY)?;
    let service = request["service"].as_str().ok_or(BAD)?;
    let key = openai_keys::resolve(&app, &actor, &headers, service).await?;
    if key.is_empty() {
        return Err(ErrMsg(
            StatusCode::SERVICE_UNAVAILABLE,
            "Der Server hat keinen API-Schlüssel für diesen Dienst.",
        ));
    }
    if service == "openai" && request["stream"] == true {
        let (tx, rx) =
            tokio::sync::mpsc::channel::<std::result::Result<String, std::convert::Infallible>>(24);
        tokio::spawn(async move {
            let _slot = slot;
            tokio::select! {
              _=tx.closed()=>{},
              res=providers::stream(&key,&request["input"],|summary|{
                  let _=tx.try_send(Ok(format!("{}\n",json!({"summary":summary}))));
              })=>{
                 let line=match res{Ok(v)=>json!({"result":v}),Err(error)=>json!({"error":error})};
                 let _=tx.send(Ok(format!("{line}\n"))).await;
              }
            }
        });
        return Ok((
            [
                (header::CONTENT_TYPE, "application/x-ndjson"),
                (header::HeaderName::from_static("x-accel-buffering"), "no"),
            ],
            axum::body::Body::from_stream(tokio_stream::wrappers::ReceiverStream::new(rx)),
        )
            .into_response());
    }
    match providers::run(service, &key, &request["input"]).await {
        Ok(v) => Ok(Json(v).into_response()),
        Err(message) => Err(ErrMsg(StatusCode::BAD_GATEWAY, message)),
    }
}
#[tokio::main]
async fn main() {
    let config = env::var("DATABASE_URL")
        .expect("DATABASE_URL fehlt")
        .parse()
        .expect("DATABASE_URL ungültig");
    let pool = Pool::builder(Manager::new(config, NoTls))
        .max_size(12)
        .build()
        .unwrap();
    let app = App {
        pool,
        changes: broadcast::channel(64).0,
        files: env::var("PRODO_FILES").unwrap_or("files".into()).into(),
        hash_slots: Arc::new(Semaphore::new(3)),
        api_slots: Arc::new(Semaphore::new(3)),
        keys: openai_keys::SessionKeys::new(),
        provider_cipher: credentials::Cipher::from_env("PRODO_PROVIDER_KEY").map(Arc::new),
        canva: canva::configured().map(Arc::new),
        mail: mail::Mailer::configured(),
    };
    tokio::fs::create_dir_all(&app.files).await.unwrap();
    for _ in 0..30 {
        if app.db().await.is_ok() {
            break;
        }
        tokio::time::sleep(Duration::from_secs(2)).await;
    }
    app.pool
        .get()
        .await
        .expect("PostgreSQL fehlt")
        .batch_execute(include_str!("../schema.sql"))
        .await
        .unwrap();
    scheduler::start(app.clone());
    if let Some(mail) = app.mail.clone() {
        tokio::spawn(async move { mail.check().await });
    }
    let cors = CorsLayer::new()
        .allow_origin([
            HeaderValue::from_static("http://tauri.localhost"),
            HeaderValue::from_static("https://tauri.localhost"),
            HeaderValue::from_static("tauri://localhost"),
        ])
        .allow_methods([Method::POST, Method::GET])
        .allow_headers([header::AUTHORIZATION, header::CONTENT_TYPE]);
    let ui = env::var("PRODO_UI").unwrap_or_else(|_| "ui".into());
    let keys = |service: &'static str| {
        get(openai_keys::status)
            .post(openai_keys::configure)
            .layer::<_, std::convert::Infallible>(axum::Extension(service))
            .layer(DefaultBodyLimit::max(4096))
    };
    let router=Router::new()
        .route("/health",get(health))
        .route("/api/impacto/code",post(impacto::code).layer(DefaultBodyLimit::max(1024)))
        .route("/api/impacto/bridge",post(impacto::bridge).layer(DefaultBodyLimit::max(32768)))
        .route("/api/canva",post(canva::handle).layer(DefaultBodyLimit::max(16*1024)))
        .route("/api/canva/callback",get(canva::callback))
        .route("/api/mail",get(mail::status).post(mail::account).layer(DefaultBodyLimit::max(4096)))
        .route("/api/forgot",post(mail::forgot).layer(DefaultBodyLimit::max(4096)))
        .route("/api/reset",post(mail::reset).layer(DefaultBodyLimit::max(4096)))
        .route("/api/operator",get(operator::status).post(operator::login).layer(DefaultBodyLimit::max(4096)))
        .route("/api/operator/logout",post(operator::logout))
        .route("/api/operator/teams",get(operator::list).post(operator::change).layer(DefaultBodyLimit::max(4096)))
        .route("/api/register",post(auth::register))
        .route("/api/login",post(auth::login))
        .route("/api/logout",post(auth::logout))
        .route("/api/avatar",post(auth::avatar).layer(DefaultBodyLimit::max(64*1024)))
        .route("/api/invite",post(auth::invite))
        .route("/api/access",post(auth::access))
        .route("/api/mcp",post(auth::mcp_token))
        .route("/api/events",get(events))
        .route("/api/provider",post(external).layer(DefaultBodyLimit::max(256*1024)))
        .route("/api/openai-key",keys("openai"))
        .route("/api/pexafy-key",keys("pexafy"))
        .route("/api/project/delete",post(sync::delete_project).layer(DefaultBodyLimit::max(4096)))
        .route("/api/sync",get(sync::snapshot).post(sync::apply).layer(DefaultBodyLimit::max(48*1024*1024)))
        .fallback_service(ServeDir::new(ui))
        .layer(SetResponseHeaderLayer::overriding(header::CACHE_CONTROL,HeaderValue::from_static("no-store")))
        .layer(SetResponseHeaderLayer::overriding(header::X_CONTENT_TYPE_OPTIONS,HeaderValue::from_static("nosniff")))
        .layer(SetResponseHeaderLayer::overriding(header::CONTENT_SECURITY_POLICY,HeaderValue::from_static("default-src 'self'; connect-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://document-export.canva.com https://www.canva.com/design/; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'")))
        .layer(cors).with_state(app);
    let bind = env::var("PRODO_BIND").unwrap_or_else(|_| "127.0.0.1:8080".into());
    let listener = tokio::net::TcpListener::bind(&bind).await.unwrap();
    println!("ProDo {bind}");
    axum::serve(listener, router).await.unwrap();
}
