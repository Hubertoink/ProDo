//! Ephemeral key overrides belong to a single authenticated session.
//! They are never serialized to the database or returned to the frontend.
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
fn info(app: &App, h: &HeaderMap, service: &str, team: &str) -> Reply {
    let personal = app.keys.personal(h, service)?.is_some();
    let mut result =
        json!({"personal":personal,"configured":personal||!configured(service,team)?.is_empty()});
    if service == "openai" {
        result["model"] = json!(providers::model());
    } else {
        result["pexels"] = json!(!configured("pexels", team)?.is_empty());
    }
    Ok(Json(result))
}
pub async fn status(
    State(app): State<App>,
    axum::Extension(service): axum::Extension<&'static str>,
    h: HeaderMap,
) -> Reply {
    let user = auth::actor(&app.db().await?, &h).await?;
    user.writer()?;
    info(&app, &h, service, &user.team)
}
pub async fn configure(
    State(app): State<App>,
    axum::Extension(service): axum::Extension<&'static str>,
    h: HeaderMap,
    Json(input): Json<Value>,
) -> Reply {
    let user = auth::actor(&app.db().await?, &h).await?;
    user.writer()?;
    let key = input["key"].as_str().ok_or(BAD)?.trim();
    let slot = (digest(auth::token(&h)?), service.to_string());
    if key.is_empty() {
        app.keys.0.lock().map_err(|_| FAILED)?.remove(&slot);
    } else {
        if key.len() > 1024 || !key.bytes().all(|b| b.is_ascii_graphic()) {
            return Err(BAD);
        }
        let record = Personal {
            owner: user.id,
            value: key.to_owned(),
            expires: Instant::now() + Duration::from_secs(3600),
        };
        app.keys.0.lock().map_err(|_| FAILED)?.insert(slot, record);
    }
    info(&app, &h, service, &user.team)
}
