use super::*;
use axum::{extract::Query, response::Html};
use base64::{
    engine::general_purpose::{STANDARD, URL_SAFE_NO_PAD},
    Engine,
};
use ring::{
    aead::{Aad, LessSafeKey, Nonce, UnboundKey, AES_256_GCM},
    rand::{SecureRandom, SystemRandom},
};
use std::{
    collections::HashMap,
    sync::Mutex,
    time::{Instant, SystemTime, UNIX_EPOCH},
};
use url::Url;

const API: &str = "https://api.canva.com/rest/v1";
const OFF: ErrMsg = ErrMsg(
    StatusCode::SERVICE_UNAVAILABLE,
    "Canva ist auf dem Teamserver noch nicht eingerichtet.",
);
const REMOTE: ErrMsg = ErrMsg(
    StatusCode::BAD_GATEWAY,
    "Canva ist gerade nicht erreichbar. Bitte erneut versuchen.",
);
const LOGIN: ErrMsg = ErrMsg(
    StatusCode::CONFLICT,
    "Bitte Canva in den Einstellungen erneut verbinden.",
);
const INVALID: ErrMsg = ErrMsg(
    StatusCode::BAD_REQUEST,
    "Der Bestätigungscode ist ungültig oder abgelaufen. Bitte erneut verbinden.",
);

pub struct Canva {
    id: String,
    password: String,
    redirect: String,
    key: LessSafeKey,
    http: reqwest::Client,
    pending: Mutex<HashMap<String, Pending>>,
}
struct Pending {
    expires: Instant,
    session: String,
    verifier: String,
    confirmation: Option<(String, String)>,
}
pub fn configured() -> Option<Canva> {
    let get = |k| env::var(k).ok().filter(|v| !v.trim().is_empty());
    let id = get("CANVA_CLIENT_ID")?;
    let password = get("CANVA_CLIENT_SECRET")?;
    let redirect = get("CANVA_REDIRECT_URI")?;
    let url = Url::parse(&redirect).ok()?;
    if !(url.scheme() == "https"
        || (url.scheme() == "http" && matches!(url.host_str(), Some("127.0.0.1" | "localhost"))))
        || url.path() != "/api/canva/callback"
        || url.query().is_some()
        || url.fragment().is_some()
        || !url.username().is_empty()
        || url.password().is_some()
    {
        return None;
    }
    let key = STANDARD.decode(get("PRODO_CANVA_KEY")?).ok()?;
    Some(Canva {
        id,
        password,
        redirect,
        key: LessSafeKey::new(UnboundKey::new(&AES_256_GCM, &key).ok()?),
        http: reqwest::Client::builder()
            .redirect(reqwest::redirect::Policy::none())
            .timeout(Duration::from_secs(12))
            .build()
            .ok()?,
        pending: Mutex::new(HashMap::new()),
    })
}
fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
}
fn code(s: &str) -> bool {
    !s.is_empty()
        && s.len() <= 128
        && s.bytes()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'-' | b'_'))
}
fn text<'a>(v: &'a Value, k: &str) -> &'a str {
    v[k].as_str().unwrap_or_default()
}
fn review_status(status: &str) -> bool {
    matches!(
        status,
        "draft" | "review" | "changes" | "approved" | "published"
    )
}
fn valid_feedback(d: &Value) -> bool {
    d.get("feedback").is_none_or(|notes| {
        notes.as_array().is_some_and(|notes| {
            notes.len() <= 100
                && notes.iter().all(|note| {
                    note.as_object().is_some_and(|obj| obj.len() == 4)
                        && Uuid::parse_str(text(note, "author")).is_ok()
                        && note["at"]
                            .as_u64()
                            .is_some_and(|at| (1..=8640000000000000).contains(&at))
                        && review_status(text(note, "status"))
                        && !text(note, "text").trim().is_empty()
                        && text(note, "text").encode_utf16().count() <= 500
                })
        })
    })
}

// Other people's notes can only be carried over unchanged from this card and design.
pub fn feedback_authors(links: &Value, old: Option<&Value>, actor: &str) -> bool {
    let previous = old.and_then(Value::as_array);
    links.as_array().into_iter().flatten().all(|d| {
        d["feedback"].as_array().into_iter().flatten().all(|note| {
            text(note, "author") == actor
                || previous.into_iter().flatten().any(|saved| {
                    saved["id"] == d["id"]
                        && saved["url"] == d["url"]
                        && saved["feedback"]
                            .as_array()
                            .is_some_and(|notes| notes.contains(note))
                })
        })
    })
}
pub fn valid_links(value: Option<&Value>) -> bool {
    let Some(value) = value else { return true };
    let Some(links) = value.as_array() else {
        return false;
    };
    links.len() <= 12
        && links.iter().all(|d| {
            let link = text(d, "url");
            let id = text(d, "id");
            d.as_object().is_some_and(|o| {
                o.keys().all(|k| {
                    matches!(
                        k.as_str(),
                        "url"
                            | "id"
                            | "title"
                            | "by"
                            | "at"
                            | "status"
                            | "version"
                            | "cover"
                            | "preview"
                            | "feedback"
                    )
                })
            }) && d["url"].is_string()
                && d["id"].is_string()
                && (d["cover"].is_null() || d["cover"].is_boolean())
                && (d.get("preview").is_none()
                    || d["preview"]
                        .as_str()
                        .is_some_and(|s| s.len() <= 65000 && auth::validate_photo(s).is_ok()))
                && (code(id) || id.is_empty())
                && (if link.is_empty() {
                    !id.is_empty()
                } else {
                    link.len() <= 2048
                        && Url::parse(link).is_ok_and(|url| {
                            if providers::is_canva_shortlink(&url) {
                                return id.is_empty();
                            }
                            url.scheme() == "https"
                                && url.username().is_empty()
                                && url.password().is_none()
                                && url.port().is_none()
                                && matches!(url.host_str(), Some("www.canva.com" | "canva.com"))
                                && (url.path().starts_with("/design/")
                                    || url.path().starts_with("/d/"))
                                && url.path().split('/').nth(2).is_some_and(|s| {
                                    code(s)
                                        && (id.is_empty()
                                            || (url.path().starts_with("/design/") && id == s))
                                })
                        })
                })
                && !text(d, "title").trim().is_empty()
                && text(d, "title").len() <= 640
                && review_status(text(d, "status"))
                && valid_feedback(d)
                && (d["by"].is_null() || Uuid::parse_str(text(d, "by")).is_ok())
                && (d["at"].is_null() || d["at"].is_u64())
                && (d["version"].is_null() || d["version"].is_u64())
        })
}
impl Canva {
    fn encrypt(&self, account: &str, data: &Value) -> Res<Vec<u8>> {
        let mut nonce = [0u8; 12];
        SystemRandom::new().fill(&mut nonce).map_err(|_| FAILED)?;
        let mut bytes = serde_json::to_vec(data).map_err(|_| FAILED)?;
        self.key
            .seal_in_place_append_tag(
                Nonce::assume_unique_for_key(nonce),
                Aad::from(account.as_bytes()),
                &mut bytes,
            )
            .map_err(|_| FAILED)?;
        Ok([nonce.as_slice(), &bytes].concat())
    }
    fn decrypt(&self, account: &str, mut bytes: Vec<u8>) -> Res<Value> {
        if bytes.len() < 12 {
            return Err(LOGIN);
        }
        let (prefix, data) = bytes.split_at_mut(12);
        let nonce = Nonce::try_assume_unique_for_key(prefix).map_err(|_| LOGIN)?;
        let open = self
            .key
            .open_in_place(nonce, Aad::from(account.as_bytes()), data)
            .map_err(|_| LOGIN)?;
        serde_json::from_slice(open).map_err(|_| LOGIN)
    }
    fn start(&self, session: String) -> Reply {
        let state = secret();
        let verifier = secret();
        let challenge = URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()));
        let mut url =
            Url::parse("https://www.canva.com/api/oauth/authorize").map_err(|_| FAILED)?;
        url.query_pairs_mut().extend_pairs([
            ("response_type", "code"),
            ("client_id", self.id.as_str()),
            ("code_challenge", &challenge),
            ("code_challenge_method", "s256"),
            ("scope", "design:meta:read folder:read"),
            ("redirect_uri", &self.redirect),
            ("state", &state),
        ]);
        let mut pending = self.pending.lock().map_err(|_| FAILED)?;
        pending.retain(|_, p| p.expires > Instant::now() && p.session != session);
        if pending.len() >= 256 {
            return Err(BUSY);
        }
        pending.insert(
            state,
            Pending {
                session,
                expires: Instant::now() + Duration::from_secs(300),
                verifier,
                confirmation: None,
            },
        );
        Ok(Json(json!({"url":url.as_str()})))
    }
    fn take(&self, session: &str, pin: &str) -> Res<(String, String)> {
        let mut pending = self.pending.lock().map_err(|_| FAILED)?;
        let state = pending
            .iter()
            .find(|(_, p)| {
                p.expires > Instant::now() && p.session == session && p.confirmation.is_some()
            })
            .map(|(k, _)| k.clone())
            .ok_or(INVALID)?;
        let entry = pending.remove(&state).ok_or(INVALID)?;
        let (expected, auth_code) = entry.confirmation.ok_or(INVALID)?;
        if pin != expected {
            return Err(INVALID);
        }
        Ok((entry.verifier, auth_code))
    }
    async fn tokens(&self, params: &[(&str, &str)]) -> Res<Value> {
        let res = self
            .http
            .post(format!("{API}/oauth/token"))
            .basic_auth(&self.id, Some(&self.password))
            .form(params)
            .send()
            .await
            .map_err(|_| REMOTE)?;
        if res.status().is_client_error() {
            return Err(LOGIN);
        }
        let mut data = res
            .error_for_status()
            .map_err(|_| REMOTE)?
            .json::<Value>()
            .await
            .map_err(|_| REMOTE)?;
        if text(&data, "access_token").is_empty() || text(&data, "refresh_token").is_empty() {
            return Err(REMOTE);
        }
        data["expires"] = json!(now() + data["expires_in"].as_u64().unwrap_or(300));
        Ok(data)
    }
    async fn get(&self, token: &str, path: &str, params: &[(&str, &str)]) -> Res<Value> {
        let res = self
            .http
            .get(format!("{API}/{path}"))
            .bearer_auth(token)
            .query(params)
            .send()
            .await
            .map_err(|_| REMOTE)?;
        match res.status().as_u16() {
            200 => res.json().await.map_err(|_| REMOTE),
            401 => Err(LOGIN),
            403 | 404 => Err(ErrMsg(
                StatusCode::FORBIDDEN,
                "In Canva fehlt der Zugriff oder der Eintrag wurde entfernt.",
            )),
            429 => Err(BUSY),
            _ => Err(REMOTE),
        }
    }
    async fn access(&self, app: &App, account: &str) -> Res<String> {
        // Serialize refreshes. Canva accepts each refresh token only once.
        let mut db = app.db().await?;
        let tx = db.transaction().await?;
        let row = tx
            .query_opt(
                "SELECT credentials FROM canva_accounts WHERE account=$1 FOR UPDATE",
                &[&account],
            )
            .await?
            .ok_or(LOGIN)?;
        let mut data = self.decrypt(account, row.get(0))?;
        if now() + 90 >= data["expires"].as_u64().unwrap_or(0) {
            data = self
                .tokens(&[
                    ("grant_type", "refresh_token"),
                    ("refresh_token", text(&data, "refresh_token")),
                ])
                .await?;
            let sealed = self.encrypt(account, &data)?;
            tx.execute(
                "UPDATE canva_accounts SET credentials=$2 WHERE account=$1",
                &[&account, &sealed],
            )
            .await?;
        }
        tx.commit().await?;
        Ok(text(&data, "access_token").to_owned())
    }
}

// A short-lived code binds the external browser to the original ProDo session.
// No credentials are returned to the WebView, browser storage or card data.
pub async fn callback(
    State(app): State<App>,
    Query(q): Query<HashMap<String, String>>,
) -> Res<Response> {
    let cfg = app.canva.as_ref().ok_or(OFF)?;
    let mut pending = cfg.pending.lock().map_err(|_| FAILED)?;
    let p = pending
        .get_mut(q.get("state").ok_or(INVALID)?)
        .filter(|p| p.expires > Instant::now() && p.confirmation.is_none())
        .ok_or(INVALID)?;
    let code = q
        .get("code")
        .filter(|c| !c.is_empty() && c.len() <= 4096)
        .ok_or(ErrMsg(
            StatusCode::BAD_REQUEST,
            "Canva-Anmeldung abgebrochen. Du kannst dieses Fenster schließen.",
        ))?;
    let pin = secret()[..12].to_uppercase();
    p.confirmation = Some((pin.clone(), code.clone()));
    let body = format!(
        r#"<!doctype html><html lang="de"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>ProDo · Canva</title><style>body{{font:16px/1.6 system-ui;color:#252339;background:linear-gradient(125deg,#ede7ff,#e1f6fc);display:grid;place-items:center;min-height:100vh;margin:0}}main{{background:white;border-radius:22px;margin:16px;padding:32px;max-width:380px}}code{{display:block;background:#f4f1ff;color:#583ba7;letter-spacing:2px;text-align:center;padding:14px;border-radius:10px;font-size:21px;user-select:all}}</style><main><b>ProDo · Canva</b><h2>Fast geschafft</h2><p>Kopiere diesen Code in das ProDo-Fenster, in dem du die Verbindung gestartet hast.</p><code>{pin}</code><p>Der Code gilt einmalig. Gib ihn nicht an andere weiter.</p></main></html>"#
    );
    Ok((
        [
            (header::CACHE_CONTROL, "no-store"),
            (header::REFERRER_POLICY, "no-referrer"),
        ],
        Html(body),
    )
        .into_response())
}

fn design(v: &Value) -> Value {
    json!({"id":v["id"],"title":v["title"],"updated":v["updated_at"],"thumbnail":v["thumbnail"]["url"]})
}
pub async fn handle(State(app): State<App>, h: HeaderMap, Json(input): Json<Value>) -> Reply {
    let a = auth::actor(&app.db().await?, &h).await?;
    if a.readonly {
        return Err(FORBIDDEN);
    }
    let op = text(&input, "op");
    if op == "preview" {
        let _slot = app
            .api_slots
            .clone()
            .try_acquire_owned()
            .map_err(|_| BUSY)?;
        let thumbnail = providers::canva_preview(text(&input, "link"), None)
            .await
            .ok();
        return Ok(Json(json!({"thumbnail":thumbnail})));
    }
    let row=app.db().await?.query_one(
        "SELECT s.enabled,s.folder,c.canva_team FROM accounts a LEFT JOIN canva_settings s ON s.team=a.team_id LEFT JOIN canva_accounts c ON c.account=a.id WHERE a.id=$1 AND a.team_id=$2",
        &[&a.id,&a.team]).await?;
    let enabled = row.get::<_, Option<bool>>(0).unwrap_or_default();
    let folder = row.get::<_, Option<String>>(1).unwrap_or_default();
    let linked = row.get::<_, Option<String>>(2);
    if op == "status" {
        return Ok(Json(
            json!({"configured":app.canva.is_some(),"enabled":enabled,"folder":folder,"canvaTeam":linked,"connected":linked.is_some()}),
        ));
    }
    let cfg = app.canva.as_ref().ok_or(OFF)?;
    let _slot = app
        .api_slots
        .clone()
        .try_acquire_owned()
        .map_err(|_| BUSY)?;
    let ok = || Ok(Json(json!({"ok":true})));
    if op == "settings" {
        if a.role != "admin" {
            return Err(FORBIDDEN);
        }
        let active = input["enabled"].as_bool().ok_or(BAD)?;
        let folder = text(&input, "folder");
        if !folder.is_empty() && !code(folder) {
            return Err(BAD);
        }
        app.db().await?.execute("INSERT INTO canva_settings (team,folder,enabled) VALUES($1,$2,$3) ON CONFLICT(team) DO UPDATE SET folder=$2, enabled=$3",&[&a.team,&folder,&active]).await?;
        return ok();
    }
    if op == "disconnect" {
        let deleted = app
            .db()
            .await?
            .query_opt(
                "DELETE FROM canva_accounts WHERE account=$1 RETURNING credentials",
                &[&a.id],
            )
            .await?;
        let mut revoked = false;
        if let Some(data) = deleted.and_then(|r| cfg.decrypt(&a.id, r.get(0)).ok()) {
            revoked = cfg
                .http
                .post(format!("{API}/oauth/revoke"))
                .basic_auth(&cfg.id, Some(&cfg.password))
                .form(&[("token", text(&data, "refresh_token"))])
                .send()
                .await
                .is_ok_and(|r| r.status().is_success());
        }
        return Ok(Json(json!({"revoked":revoked})));
    }
    if !enabled {
        return Err(FORBIDDEN);
    }
    let session = digest(auth::token(&h)?);
    if op == "start" {
        return cfg.start(session);
    }
    if op == "connect" {
        let (verifier, auth_code) = cfg.take(&session, text(&input, "pin"))?;
        let data = cfg
            .tokens(&[
                ("grant_type", "authorization_code"),
                ("code", &auth_code),
                ("code_verifier", &verifier),
                ("redirect_uri", &cfg.redirect),
            ])
            .await?;
        let me = cfg
            .get(text(&data, "access_token"), "users/me", &[])
            .await?;
        let team_id = text(&me["team_user"], "team_id");
        if team_id.is_empty() {
            return Err(REMOTE);
        }
        let sealed = cfg.encrypt(&a.id, &data)?;
        app.db().await?.execute("INSERT INTO canva_accounts(account,canva_team,credentials) VALUES($1,$2,$3) ON CONFLICT(account) DO UPDATE SET canva_team=$2,credentials=$3",&[&a.id,&team_id,&sealed]).await?;
        return ok();
    }
    let token = cfg.access(&app, &a.id).await?;
    let id = text(&input, "id");
    if op == "design" && code(id) {
        let res = cfg.get(&token, &format!("designs/{id}"), &[]).await?;
        let d = &res["design"];
        let mut out = design(d);
        out["view"] = d["urls"]["view_url"].clone();
        out["edit"] = d["urls"]["edit_url"].clone();
        return Ok(Json(out));
    }
    let mut params = vec![("limit", "18")];
    let cursor = text(&input, "cursor");
    if !cursor.is_empty() {
        params.push(("continuation", cursor))
    }
    let path = match op {
        "folder" if code(id) => {
            params.push(("item_types", "folder,design"));
            format!("folders/{id}/items")
        }
        "list" => {
            let own = text(&input, "ownership");
            if !matches!(own, "any" | "shared" | "owned") {
                return Err(BAD);
            }
            params.extend([("ownership", own), ("sort_by", "modified_descending")]);
            let query = text(&input, "query");
            if !query.is_empty() {
                params.push(("query", query))
            }
            "designs".to_owned()
        }
        _ => return Err(BAD),
    };
    let res = cfg.get(&token, &path, &params).await?;
    let mut items = Vec::new();
    for item in res["items"].as_array().ok_or(REMOTE)? {
        if op == "list" {
            items.push(design(item))
        } else if item["type"] == "design" {
            items.push(design(&item["design"]))
        } else if item["type"] == "folder" {
            let f = &item["folder"];
            items.push(json!({"folder":true,"id":f["id"],"title":f["name"]}))
        }
    }
    Ok(Json(json!({"items":items,"cursor":res["continuation"]})))
}
