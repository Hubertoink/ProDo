//! The operator can provision or suspend a team, but never receives a team session.
use super::*;
use deadpool_postgres::GenericClient;

fn bootstrap() -> Option<String> {
    env::var("PRODO_OPERATOR_TOKEN")
        .ok()
        .filter(|v| v.len() >= 32 && Some(v) != env::var("PRODO_SETUP_TOKEN").ok().as_ref())
}

pub async fn status(State(app): State<App>) -> Reply {
    let exists = app
        .db()
        .await?
        .query_opt("SELECT 1 FROM operator_account", &[])
        .await?
        .is_some();
    Ok(Json(
        json!({"configured":exists,"enabled":exists || bootstrap().is_some()}),
    ))
}

#[derive(Deserialize)]
pub struct SignIn {
    login: String,
    password: String,
    #[serde(default)]
    code: Option<String>,
}

pub async fn login(State(app): State<App>, Json(input): Json<SignIn>) -> Reply {
    let name = input.login.trim().to_lowercase();
    if !(3..=128).contains(&name.len()) || !(12..=256).contains(&input.password.len()) {
        return Err(BAD);
    }
    let mut db = app.db().await?;
    let key = format!("operator.{}", digest(&name));
    auth::rate_limit(&db, &key).await?;
    let hash = if let Some(code) = input.code {
        if digest(code.trim()) != digest(bootstrap().ok_or(FORBIDDEN)?) {
            return Err(FORBIDDEN);
        }
        let hash = auth::password(&app, input.password, None).await?;
        if db.execute("INSERT INTO operator_account(id,login,password) VALUES(1,$1,$2) ON CONFLICT DO NOTHING",&[&name,&hash]).await?!=1 {return Err(FORBIDDEN)}
        hash
    } else {
        let row = db
            .query_opt(
                "SELECT login,password FROM operator_account WHERE id=1",
                &[],
            )
            .await?
            .ok_or(UNAUTHORIZED)?;
        let hash = auth::password(&app, input.password, Some(row.get(1))).await?;
        if row.get::<_, &str>(0) != name {
            return Err(UNAUTHORIZED);
        }
        hash
    };
    let tx = db.transaction().await?;
    auth::lock(&tx).await?;
    tx.query_opt(
        "SELECT 1 FROM operator_account WHERE id=1 AND password=$1",
        &[&hash],
    )
    .await?
    .ok_or(UNAUTHORIZED)?;
    tx.execute("DELETE FROM login_attempts WHERE account_hash=$1", &[&key])
        .await?;
    tx.execute("DELETE FROM operator_sessions WHERE expires<=now()", &[])
        .await?;
    let token = secret();
    tx.execute(
        "INSERT INTO operator_sessions(digest,expires) VALUES($1,now()+interval '1 hour')",
        &[&digest(&token)],
    )
    .await?;
    tx.commit().await?;
    Ok(Json(json!({"token":token})))
}

pub async fn logout(State(app): State<App>, h: HeaderMap) -> Reply {
    app.db()
        .await?
        .execute(
            "DELETE FROM operator_sessions WHERE digest=$1",
            &[&digest(auth::token(&h)?)],
        )
        .await?;
    Ok(Json(json!({"ok":true})))
}

pub(super) async fn require<C: GenericClient>(db: &C, h: &HeaderMap) -> Res<()> {
    db.query_opt(
        "SELECT 1 FROM operator_sessions WHERE digest=$1 AND expires>now()",
        &[&digest(auth::token(h)?)],
    )
    .await?
    .ok_or(UNAUTHORIZED)?;
    Ok(())
}

pub async fn list(State(app): State<App>, h: HeaderMap) -> Reply {
    let db = app.db().await?;
    require(&db, &h).await?;
    let teams:Vec<Value>=db.query(
        "SELECT t.id,t.name,t.active,
         EXISTS(SELECT 1 FROM accounts WHERE team_id=t.id),
         EXISTS(SELECT 1 FROM invites WHERE team_id=t.id AND expires>now() AND role='admin')
         FROM teams t ORDER BY t.created,t.id",&[]).await?.iter()
        .map(|r|json!({"id":r.get::<_,&str>(0),"name":r.get::<_,&str>(1),"active":r.get::<_,bool>(2),"claimed":r.get::<_,bool>(3),"invited":r.get::<_,bool>(4)})).collect();
    Ok(Json(json!({"teams":teams})))
}

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "lowercase", deny_unknown_fields)]
pub enum Change {
    Create { name: String, email: Option<String> },
    Rename { id: String, name: String },
    Reissue { id: String, email: Option<String> },
    Suspend { id: String },
    Resume { id: String },
}
fn team_name(value: &str) -> Res<&str> {
    let name = value.trim();
    if name.is_empty() || name.len() > 160 || name.chars().any(char::is_control) {
        Err(BAD)
    } else {
        Ok(name)
    }
}
pub async fn change(State(app): State<App>, h: HeaderMap, Json(change): Json<Change>) -> Reply {
    let mut db = app.db().await?;
    let tx = db.transaction().await?;
    auth::lock(&tx).await?;
    require(&tx, &h).await?;
    let id = match &change {
        Change::Create { name, .. } => {
            let id = Uuid::new_v4().to_string();
            tx.execute(
                "INSERT INTO teams(id,name) VALUES($1,$2)",
                &[&id, &team_name(name)?],
            )
            .await?;
            id
        }
        Change::Rename { id, .. }
        | Change::Reissue { id, .. }
        | Change::Suspend { id }
        | Change::Resume { id } => id.clone(),
    };
    let active: bool = tx
        .query_opt("SELECT active FROM teams WHERE id=$1", &[&id])
        .await?
        .ok_or(BAD)?
        .get(0);
    let result = json!({"id":id});
    let mut invite = None;
    match change {
        Change::Create { email, .. } | Change::Reissue { email, .. } => {
            // Never provide a path to join an established team.
            if !active
                || id == "default"
                || tx
                    .query_opt("SELECT 1 FROM accounts WHERE team_id=$1 LIMIT 1", &[&id])
                    .await?
                    .is_some()
            {
                return Err(FORBIDDEN);
            }
            tx.execute("DELETE FROM invites WHERE team_id=$1", &[&id])
                .await?;
            let code = secret();
            tx.execute("INSERT INTO invites(digest,role,expires,team_id) VALUES($1,'admin',now()+interval '7 days',$2)",&[&digest(&code),&id]).await?;
            invite = Some((
                mail::invite_to(&app, &tx, "operator", email.as_deref()).await?,
                code,
            ));
        }
        Change::Rename { name, .. } => {
            tx.execute(
                "UPDATE teams SET name=$2,tick=tick+1 WHERE id=$1",
                &[&id, &team_name(&name)?],
            )
            .await?;
        }
        Change::Suspend { .. } | Change::Resume { .. } => {
            let next = matches!(change, Change::Resume { .. });
            tx.execute(
                "UPDATE teams SET active=$2,tick=tick+1 WHERE id=$1",
                &[&id, &next],
            )
            .await?;
            if !next {
                tx.execute("DELETE FROM mail_tokens WHERE owner IN(SELECT id FROM accounts WHERE team_id=$1)", &[&id]).await?;
                tx.execute("DELETE FROM invites WHERE team_id=$1", &[&id])
                    .await?;
                tx.execute("DELETE FROM sessions WHERE account IN(SELECT id FROM accounts WHERE team_id=$1)",&[&id]).await?;
                for r in tx
                    .query("SELECT id FROM accounts WHERE team_id=$1", &[&id])
                    .await?
                {
                    app.keys.forget_account(r.get(0))?;
                }
            }
        }
    }
    tx.commit().await?;
    drop(db);
    app.changed(&id);
    if let Some((delivery, code)) = invite {
        return mail::invitation(delivery, code, result).await;
    }
    Ok(Json(result))
}
