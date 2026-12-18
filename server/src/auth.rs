use super::*;
use argon2::{
    password_hash::{rand_core::OsRng, SaltString},
    Argon2, PasswordHash, PasswordHasher, PasswordVerifier,
};
use deadpool_postgres::GenericClient;
pub struct Actor {
    pub id: String,
    pub role: String,
    pub scope: Option<String>,
    pub readonly: bool,
}
impl Actor {
    pub fn writer(&self) -> Res<()> {
        if self.readonly || self.role == "guest" {
            Err(FORBIDDEN)
        } else {
            Ok(())
        }
    }
    fn admin(&self) -> Res<()> {
        if self.readonly || self.role != "admin" {
            Err(FORBIDDEN)
        } else {
            Ok(())
        }
    }
    pub fn allows(&self, project: &str) -> bool {
        self.scope.as_deref().is_none_or(|s| s == project)
    }
}
pub(super) fn token(headers: &HeaderMap) -> Res<&str> {
    headers
        .get(header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.strip_prefix("Bearer "))
        .ok_or(UNAUTHORIZED)
}
pub async fn lookup<C: GenericClient>(db: &C, token: &str) -> Res<Actor> {
    let r=db.query_opt("SELECT a.id,role,scope,readonly FROM accounts a JOIN sessions s ON a.id=s.account WHERE digest=$1 AND a.active AND expires>now()", &[&digest(token)]).await?.ok_or(UNAUTHORIZED)?;
    Ok(Actor {
        id: r.get(0),
        role: r.get(1),
        scope: r.get(2),
        readonly: r.get(3),
    })
}
pub async fn actor<C: GenericClient>(db: &C, h: &HeaderMap) -> Res<Actor> {
    lookup(db, token(h)?).await
}
pub async fn lock<C: GenericClient>(db: &C) -> Res<()> {
    db.query_one("SELECT tick FROM clock WHERE id=1 FOR UPDATE", &[])
        .await?;
    Ok(())
}
pub async fn tick<C: GenericClient>(db: &C) -> Res<i64> {
    Ok(db
        .query_one(
            "UPDATE clock SET tick=tick+1 WHERE id=1 RETURNING tick",
            &[],
        )
        .await?
        .get(0))
}
async fn issue<C: GenericClient>(db: &C, id: &str, readonly: bool) -> Reply {
    let key = secret();
    db.execute("DELETE FROM sessions WHERE expires<=now()", &[])
        .await?;
    db.execute("INSERT INTO sessions VALUES($1,$2,now()+CASE WHEN $3 THEN interval '30 days' ELSE interval '7 days' END,$3)",&[&digest(&key),&id,&readonly]).await?;
    Ok(Json(json!({"token":key,"id":id})))
}
#[derive(Deserialize)]
pub struct Credentials {
    login: String,
    password: String,
    #[serde(default)]
    name: String,
    #[serde(default)]
    code: String,
}
async fn password(app: &App, pw: String, check: Option<String>) -> Res<String> {
    let permit = app
        .hash_slots
        .clone()
        .try_acquire_owned()
        .map_err(|_| BUSY)?;
    tokio::task::spawn_blocking(move || {
        let _hold = permit;
        if let Some(hash) = check {
            let parsed = PasswordHash::new(&hash).map_err(|_| FAILED)?;
            Argon2::default()
                .verify_password(pw.as_bytes(), &parsed)
                .map_err(|_| UNAUTHORIZED)?;
            return Ok(hash);
        }
        let salt = SaltString::generate(&mut OsRng);
        Argon2::default()
            .hash_password(pw.as_bytes(), &salt)
            .map(|h| h.to_string())
            .map_err(|_| FAILED)
    })
    .await
    .map_err(|_| FAILED)?
}
pub async fn register(State(app): State<App>, Json(c): Json<Credentials>) -> Reply {
    let name = c.name.trim();
    let login = c.login.trim().to_lowercase();
    if !(3..=128).contains(&login.len())
        || !(12..=256).contains(&c.password.len())
        || name.is_empty()
        || name.len() > 100
    {
        return Err(BAD);
    }
    let mut db = app.db().await?;
    let tx = db.transaction().await?;
    lock(&tx).await?;
    let initial = tx
        .query_opt("SELECT 1 FROM accounts LIMIT 1", &[])
        .await?
        .is_none();
    let (role, scope): (String, Option<String>) = if initial {
        let setup = env::var("PRODO_SETUP_TOKEN").unwrap_or_default();
        if setup.len() < 24 || digest(c.code.trim()) != digest(setup) {
            return Err(FORBIDDEN);
        }
        ("admin".into(), None)
    } else {
        let r = tx
            .query_opt(
                "DELETE FROM invites WHERE digest=$1 AND expires>now() RETURNING role,scope",
                &[&digest(c.code.trim())],
            )
            .await?
            .ok_or(FORBIDDEN)?;
        (r.get(0), r.get(1))
    };
    let hash = password(&app, c.password, None).await?;
    let id = Uuid::new_v4().to_string();
    tx.execute(
        "INSERT INTO accounts(id,login,name,password,role,scope) VALUES($1,$2,$3,$4,$5,$6)",
        &[&id, &login, &name, &hash, &role, &scope],
    )
    .await?;
    let revision = tick(&tx).await?;
    if initial {
        sync::seed(&tx, &id, revision).await?;
    }
    let result = issue(&tx, &id, false).await?;
    tx.commit().await?;
    app.changed();
    Ok(result)
}
pub async fn login(State(app): State<App>, Json(c): Json<Credentials>) -> Reply {
    if c.password.len() > 256 || c.login.len() > 128 {
        return Err(UNAUTHORIZED);
    }
    let db = app.db().await?;
    let account = digest(c.login.trim().to_lowercase());
    db.execute("DELETE FROM login_attempts WHERE expires <= now()", &[])
        .await?;
    let row = db.query_one(
        "INSERT INTO login_attempts VALUES($1, now() + interval '5 minutes', 1)
         ON CONFLICT(account_hash) DO UPDATE SET attempts=login_attempts.attempts+1 RETURNING attempts",
        &[&account],
    ).await?;
    if row.get::<_, i32>(0) > 12 {
        return Err(BUSY);
    }
    let row = db
        .query_opt(
            "SELECT id,password FROM accounts WHERE login=$1 AND active",
            &[&c.login.trim().to_lowercase()],
        )
        .await?;
    let Some(row) = row else {
        let _ = password(&app, c.password, None).await;
        return Err(UNAUTHORIZED);
    };
    password(&app, c.password, Some(row.get(1))).await?;
    db.execute(
        "DELETE FROM login_attempts WHERE account_hash=$1",
        &[&account],
    )
    .await?;
    issue(&db, row.get::<_, &str>(0), false).await
}
pub async fn logout(State(app): State<App>, headers: HeaderMap) -> Reply {
    app.db()
        .await?
        .execute(
            "DELETE FROM sessions WHERE digest=$1",
            &[&digest(token(&headers)?)],
        )
        .await?;
    app.keys.forget(&headers)?;
    Ok(Json(json!({"ok":true})))
}
#[derive(Deserialize)]
pub struct Access {
    role: String,
    scope: Option<String>,
    id: Option<String>,
    active: Option<bool>,
}
async fn validate<C: GenericClient>(db: &C, a: &Access) -> Res<()> {
    if !matches!(a.role.as_str(), "member" | "guest" | "admin") {
        return Err(BAD);
    }
    if let Some(p) = &a.scope {
        if a.role == "admin"
            || db
                .query_opt("SELECT 1 FROM objects WHERE id=$1 AND kind='project'", &[p])
                .await?
                .is_none()
        {
            return Err(BAD);
        }
    }
    Ok(())
}
pub async fn invite(State(app): State<App>, h: HeaderMap, Json(a): Json<Access>) -> Reply {
    let db = app.db().await?;
    actor(&db, &h).await?.admin()?;
    validate(&db, &a).await?;
    let code = secret();
    db.execute(
        "INSERT INTO invites VALUES($1,$2,$3,now()+interval '7 days')",
        &[&digest(&code), &a.role, &a.scope],
    )
    .await?;
    Ok(Json(json!({"code":code})))
}
pub async fn access(State(app): State<App>, h: HeaderMap, Json(a): Json<Access>) -> Reply {
    let mut db = app.db().await?;
    let tx = db.transaction().await?;
    lock(&tx).await?;
    let admin = actor(&tx, &h).await?;
    admin.admin()?;
    validate(&tx, &a).await?;
    let id = a.id.ok_or(BAD)?;
    if id == admin.id {
        return Err(BAD);
    }
    let active = a.active.ok_or(BAD)?;
    if tx
        .execute(
            "UPDATE accounts SET role=$1,scope=$2,active=$3 WHERE id=$4",
            &[&a.role, &a.scope, &active, &id],
        )
        .await?
        != 1
    {
        return Err(BAD);
    }
    if !active {
        tx.execute("DELETE FROM sessions WHERE account=$1", &[&id])
            .await?;
    }
    if !active || a.role == "guest" {
        app.keys.forget_account(&id)?;
    }
    tick(&tx).await?;
    tx.commit().await?;
    app.changed();
    Ok(Json(json!({"ok":true})))
}
pub async fn mcp_token(State(app): State<App>, h: HeaderMap, Json(payload): Json<Value>) -> Reply {
    let db = app.db().await?;
    let user = actor(&db, &h).await?;
    if user.readonly {
        return Err(FORBIDDEN);
    }
    db.execute(
        "DELETE FROM sessions WHERE account=$1 AND readonly",
        &[&user.id],
    )
    .await?;
    if payload["revoke"] == true {
        return Ok(Json(json!({"ok":true})));
    }
    issue(&db, &user.id, true).await
}
