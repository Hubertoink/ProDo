//! Only admins can explicitly save team credentials.
//! Older clients and unconfigured servers retain temporary session overrides.
use super::*;
use std::{collections::HashMap, sync::Mutex, time::Instant};

struct Personal {
    owner: String,
    value: String,
    expires: Instant,
}
#[derive(Clone, Default)]
pub struct SessionKeys(Arc<Mutex<HashMap<(String, String), Personal>>>);

impl SessionKeys {
    pub fn new() -> Self {
        let keys = Self::default();
        let data = Arc::downgrade(&keys.0);
        tokio::spawn(async move {
            loop {
                tokio::time::sleep(Duration::from_secs(60)).await;
                let Some(keys) = data.upgrade() else { break };
                let Ok(mut map) = keys.lock() else { break };
                map.retain(|_, k| k.expires > Instant::now());
            }
        });
        keys
    }
    pub fn personal(&self, h: &HeaderMap, service: &str) -> Res<Option<String>> {
        let id = digest(auth::token(h)?);
        Ok(self
            .0
            .lock()
            .map_err(|_| FAILED)?
            .get(&(id, service.to_owned()))
            .filter(|k| k.expires > Instant::now())
            .map(|k| k.value.clone()))
    }
    pub fn forget(&self, h: &HeaderMap) -> Res<()> {
        let session = digest(auth::token(h)?);
        self.0
            .lock()
            .map_err(|_| FAILED)?
            .retain(|(id, _), _| id != &session);
        Ok(())
    }
    pub fn forget_account(&self, owner: &str) -> Res<()> {
        self.0
            .lock()
            .map_err(|_| FAILED)?
            .retain(|_, k| k.owner != owner);
        Ok(())
    }
}
pub fn configured(service: &str, team: &str) -> Res<String> {
    let variable = providers::env_name(service).ok_or(BAD)?;
    if team != "default" {
        return Ok(String::new());
    }
    Ok(env::var(variable).unwrap_or_default().trim().to_owned())
}
const UNAVAILABLE: ErrMsg = ErrMsg(
    StatusCode::SERVICE_UNAVAILABLE,
    "Der gespeicherte API-Key ist nicht verfügbar. Bitte die Serverkonfiguration prüfen.",
);

fn context(user: &auth::Actor, service: &str) -> String {
    format!("provider:{}:{}", user.team, service)
}

pub async fn resolve(app: &App, user: &auth::Actor, h: &HeaderMap, service: &str) -> Res<String> {
    if let Some(key) = app.keys.personal(h, service)? {
        return Ok(key);
    }
    if let Some(row) = app
        .db()
        .await?
        .query_opt(
            "SELECT credentials FROM team_provider_keys WHERE team=$1 AND service=$2",
            &[&user.team, &service],
        )
        .await?
    {
        let cipher = app.provider_cipher.as_ref().ok_or(UNAVAILABLE)?;
        return match cipher.open(&context(user, service), row.get(0)) {
            Some(Value::String(key)) => Ok(key),
            _ => Err(UNAVAILABLE),
        };
    }
    configured(service, &user.team)
}

async fn info(
    db: &deadpool_postgres::Client,
    app: &App,
    h: &HeaderMap,
    service: &str,
    user: &auth::Actor,
) -> Reply {
    let saved = db
        .query_opt(
            "SELECT 1 FROM team_provider_keys WHERE team=$1 AND service=$2",
            &[&user.team, &service],
        )
        .await?
        .is_some();
    let personal = app.keys.personal(h, service)?.is_some();
    let mut result = json!({
        "personal":personal,
        "configured":personal || saved || !configured(service,&user.team)?.is_empty(),
        "canStore":app.provider_cipher.is_some(),
        "saved":saved,
    });
    if service == "openai" {
        result["model"] = json!(providers::model());
    } else {
        result["pexels"] = json!(!configured("pexels", &user.team)?.is_empty());
    }
    Ok(Json(result))
}
pub async fn status(
    State(app): State<App>,
    axum::Extension(service): axum::Extension<&'static str>,
    h: HeaderMap,
) -> Reply {
    let db = app.db().await?;
    let user = auth::actor(&db, &h).await?;
    user.writer()?;
    info(&db, &app, &h, service, &user).await
}

#[derive(Deserialize)]
pub struct KeyInput {
    key: String,
    #[serde(default)]
    persist: bool,
}

pub async fn configure(
    State(app): State<App>,
    axum::Extension(service): axum::Extension<&'static str>,
    h: HeaderMap,
    Json(input): Json<KeyInput>,
) -> Reply {
    let mut db = app.db().await?;
    let tx = db.transaction().await?;
    auth::lock(&tx).await?;
    let user = auth::actor(&tx, &h).await?;
    user.writer()?;
    let key = input.key.trim();
    if key.len() > 1024 || !key.bytes().all(|b| b.is_ascii_graphic()) {
        return Err(BAD);
    }
    let slot = (digest(auth::token(&h)?), service.to_owned());
    if input.persist {
        user.admin()?;
        if key.is_empty() {
            tx.execute(
                "DELETE FROM team_provider_keys WHERE team=$1 AND service=$2",
                &[&user.team, &service],
            )
            .await?;
        } else {
            let cipher = app.provider_cipher.as_ref().ok_or(UNAVAILABLE)?;
            let credentials = cipher.seal(&context(&user, service), &json!(key))?;
            tx.execute(
                "INSERT INTO team_provider_keys(team,service,credentials) VALUES($1,$2,$3)
                 ON CONFLICT(team,service) DO UPDATE SET credentials=excluded.credentials",
                &[&user.team, &service, &credentials],
            )
            .await?;
        }
    }
    if input.persist || key.is_empty() {
        app.keys.0.lock().map_err(|_| FAILED)?.remove(&slot);
    } else {
        let record = Personal {
            owner: user.id.clone(),
            value: key.to_owned(),
            expires: Instant::now() + Duration::from_secs(3600),
        };
        app.keys.0.lock().map_err(|_| FAILED)?.insert(slot, record);
    }
    tx.commit().await?;
    info(&db, &app, &h, service, &user).await
}
