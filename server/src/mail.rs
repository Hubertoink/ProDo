//! Mail is optional. Only the authenticated account holder can bind a recovery address.
use super::*;
use deadpool_postgres::GenericClient;
use lettre::{
    message::Mailbox,
    transport::smtp::{
        authentication::Credentials,
        client::{Certificate, Tls, TlsParameters},
    },
    Address, AsyncSmtpTransport, AsyncTransport, Message, Tokio1Executor,
};

const OFF: ErrMsg = ErrMsg(
    StatusCode::SERVICE_UNAVAILABLE,
    "E-Mail-Versand ist nicht eingerichtet.",
);
const UNSENT: ErrMsg = ErrMsg(
    StatusCode::BAD_GATEWAY,
    "Versand fehlgeschlagen. Bitte später erneut versuchen.",
);
const EXPIRED: ErrMsg = ErrMsg(
    StatusCode::BAD_REQUEST,
    "Code oder Link ungültig oder abgelaufen.",
);
const OP: &str = "operator"; // Team account IDs are UUIDs.
pub struct Mailer {
    smtp: AsyncSmtpTransport<Tokio1Executor>,
    from: Mailbox,
    origin: String,
}
fn address(value: &str) -> Res<Address> {
    let v = value.trim();
    if v.len() > 254 || !v.is_ascii() || v.chars().any(|c| c.is_control() || c.is_whitespace()) {
        return Err(BAD);
    }
    v.parse().map_err(|_| BAD)
}
impl Mailer {
    pub fn configured() -> Option<Arc<Self>> {
        let config = |key| env::var(key).ok().filter(|v| !v.is_empty());
        let password = config("PRODO_SMTP_PASSWORD")?;
        let host = config("PRODO_SMTP_HOST").expect("PRODO_SMTP_HOST fehlt");
        let user = config("PRODO_SMTP_USER").expect("PRODO_SMTP_USER fehlt");
        let from = address(&config("PRODO_MAIL_FROM").expect("PRODO_MAIL_FROM fehlt"))
            .ok()
            .expect("PRODO_MAIL_FROM ungültig");
        let url = url::Url::parse(&config("PRODO_PUBLIC_URL").expect("PRODO_PUBLIC_URL fehlt"))
            .expect("PRODO_PUBLIC_URL ungültig");
        assert!(
            url.scheme() == "https"
                && url.has_host()
                && url.username().is_empty()
                && url.password().is_none()
                && url.path() == "/"
                && url.query().is_none()
                && url.fragment().is_none(),
            "PRODO_PUBLIC_URL muss eine HTTPS-Basisadresse sein"
        );
        let mut tls = TlsParameters::builder(host.clone());
        if let Some(path) = config("PRODO_SMTP_CA") {
            tls = tls.add_root_certificate(
                Certificate::from_pem(&std::fs::read(path).expect("SMTP CA fehlt"))
                    .expect("SMTP CA ungültig"),
            );
        }
        let smtp = AsyncSmtpTransport::<Tokio1Executor>::relay(&host)
            .expect("SMTP Host ungültig")
            .port(
                config("PRODO_SMTP_PORT")
                    .map(|v| v.parse().expect("SMTP Port ungültig"))
                    .unwrap_or(465),
            )
            .tls(Tls::Wrapper(tls.build().expect("SMTP TLS")))
            .credentials(Credentials::new(user, password))
            .timeout(Some(Duration::from_secs(10)))
            .build();
        Some(Arc::new(Self {
            smtp,
            from: Mailbox::new(Some("ProDo".into()), from),
            origin: url.origin().ascii_serialization(),
        }))
    }
    pub async fn check(&self) {
        let ok = matches!(
            tokio::time::timeout(Duration::from_secs(15), self.smtp.test_connection()).await,
            Ok(Ok(true))
        );
        eprintln!("ProDo SMTP login {}", if ok { "OK" } else { "failed" });
    }
    async fn send(&self, to: Address, subject: &str, body: String) -> Res<()> {
        let msg=Message::builder().from(self.from.clone()).to(to.into()).subject(subject)
            .body(format!("{body}\n\nFalls du diese Nachricht nicht erwartet hast, kannst du sie ignorieren.\n\nProDo\n{}",self.origin)).map_err(|_| BAD)?;
        if !matches!(
            tokio::time::timeout(Duration::from_secs(18), self.smtp.send(msg)).await,
            Ok(Ok(_))
        ) {
            eprintln!("ProDo SMTP delivery failed");
            return Err(UNSENT);
        }
        Ok(())
    }
}
pub async fn status(State(app): State<App>) -> Reply {
    Ok(Json(json!({"enabled":app.mail.is_some()})))
}
pub type Delivery = Option<(Arc<Mailer>, Address)>;
pub async fn invite_to<C: GenericClient>(
    app: &App,
    db: &C,
    owner: &str,
    email: Option<&str>,
) -> Res<Delivery> {
    let Some(email) = email.map(str::trim).filter(|e| !e.is_empty()) else {
        return Ok(None);
    };
    let mail = app.mail.clone().ok_or(OFF)?;
    let to = address(email)?;
    auth::rate_limit(db, &format!("invite.{owner}")).await?;
    auth::rate_limit(db, &format!("to.{}", digest(email.to_lowercase()))).await?;
    Ok(Some((mail, to)))
}
pub async fn invitation(delivery: Delivery, code: String, mut result: Value) -> Reply {
    if let Some((mail, to)) = delivery {
        let sent=mail.send(to,"Deine Einladung zu ProDo",format!("Du wurdest zu einem Team in ProDo eingeladen.\n\nZugang einrichten\n{}/?einladung#code={code}\n\nAlternativ kannst du diesen Code bei der Registrierung eingeben\n{code}\n\nDie Einladung gilt einmalig für sieben Tage. Gib sie nicht weiter.",mail.origin)).await.is_ok();
        result["sent"] = json!(sent);
        if sent {
            return Ok(Json(result));
        }
    }
    result["code"] = json!(code);
    Ok(Json(result))
}

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "lowercase")]
pub enum AccountAction {
    Status,
    Start { email: String, password: String },
    Verify { code: String },
}
#[derive(Deserialize)]
pub struct AccountRequest {
    operator: bool,
    #[serde(flatten)]
    action: AccountAction,
}
pub async fn account(
    State(app): State<App>,
    h: HeaderMap,
    Json(input): Json<AccountRequest>,
) -> Reply {
    let mail = app.mail.clone().ok_or(OFF)?;
    let mut db = app.db().await?;
    let tx = db.transaction().await?;
    auth::lock(&tx).await?;
    let (owner, row) = if input.operator {
        operator::require(&tx, &h).await?;
        (
            OP.to_owned(),
            tx.query_one(
                "SELECT password,recovery_email FROM operator_account WHERE id=1",
                &[],
            )
            .await?,
        )
    } else {
        let a = auth::actor(&tx, &h).await?;
        if a.readonly {
            return Err(FORBIDDEN);
        }
        let row = tx
            .query_one(
                "SELECT password,recovery_email FROM accounts WHERE id=$1",
                &[&a.id],
            )
            .await?;
        (a.id, row)
    };
    match input.action {
        AccountAction::Status => return Ok(Json(json!({"email":row.get::<_,Option<String>>(1)}))),
        AccountAction::Start { email, password } => {
            let to = address(&email)?;
            auth::rate_limit(&tx, &format!("verify.{owner}")).await?;
            auth::rate_limit(&tx, &format!("to.{}", digest(email.trim().to_lowercase()))).await?;
            if auth::password(&app, password, Some(row.get(0)))
                .await
                .is_err()
            {
                tx.commit().await?;
                return Err(ErrMsg(
                    StatusCode::FORBIDDEN,
                    "Das aktuelle Passwort stimmt nicht.",
                ));
            }
            let code = secret()[..12].to_ascii_uppercase();
            store(&tx, &owner, "verify", &code, &to.to_string()).await?;
            tx.commit().await?;
            drop(db);
            mail.send(to,"ProDo · E-Mail-Adresse bestätigen",format!("Dein Bestätigungscode für ProDo lautet\n\n{code}\n\nGib ihn innerhalb von 15 Minuten in deinem Konto ein. Teile ihn mit niemandem.")).await?;
        }
        AccountAction::Verify { code } => {
            auth::rate_limit(&tx, &format!("confirm.{owner}")).await?;
            let hash = digest(code.trim().to_ascii_uppercase());
            let Some(r)=tx.query_opt("SELECT email FROM mail_tokens WHERE owner=$1 AND purpose='verify' AND digest=$2 AND expires>now()", &[&owner,&hash]).await? else {
                tx.commit().await?;
                return Err(EXPIRED)
            };
            let email: String = r.get(0);
            if input.operator {
                tx.execute(
                    "UPDATE operator_account SET recovery_email=$1 WHERE id=1",
                    &[&email],
                )
                .await?;
            } else {
                tx.execute(
                    "UPDATE accounts SET recovery_email=$1 WHERE id=$2",
                    &[&email, &owner],
                )
                .await?;
            }
            tx.execute("DELETE FROM mail_tokens WHERE owner=$1", &[&owner])
                .await?;
            tx.commit().await?;
        }
    }
    Ok(Json(json!({"ok":true})))
}
async fn store<C: GenericClient>(
    tx: &C,
    owner: &str,
    purpose: &str,
    code: &str,
    email: &str,
) -> Res<()> {
    tx.execute("DELETE FROM mail_tokens WHERE expires<=now()", &[])
        .await?;
    tx.execute("INSERT INTO mail_tokens(owner,purpose,digest,email,expires) VALUES($1,$2,$3,$4,now()+interval '15 minutes')
                ON CONFLICT(owner,purpose) DO UPDATE SET digest=EXCLUDED.digest,email=EXCLUDED.email,expires=EXCLUDED.expires",
                &[&owner,&purpose,&digest(code),&email]).await?;
    Ok(())
}
#[derive(Deserialize)]
pub struct Forgot {
    login: String,
    operator: bool,
}
pub async fn forgot(State(app): State<App>, Json(input): Json<Forgot>) -> Reply {
    let mail = app.mail.clone().ok_or(OFF)?;
    let login = input.login.trim().to_lowercase();
    if !(3..=128).contains(&login.len()) {
        return Err(BAD);
    }
    let db = app.db().await?;
    auth::rate_limit(&db, "forgot.global").await?;
    drop(db);
    // Keep SMTP and account lookup outside the HTTP response path.
    tokio::spawn(async move {
        let _ = send_reset(&app, mail, &login, input.operator).await;
    });
    Ok(Json(json!({"ok":true})))
}
async fn send_reset(app: &App, mail: Arc<Mailer>, login: &str, operator: bool) -> Res<()> {
    let mut db = app.db().await?;
    let tx = db.transaction().await?;
    auth::lock(&tx).await?;
    let row=if operator {
        tx.query_opt("SELECT 'operator'::text,recovery_email FROM operator_account WHERE login=$1",&[&login]).await?
    } else {
        tx.query_opt("SELECT a.id,a.recovery_email FROM accounts a JOIN teams t ON a.team_id=t.id WHERE a.login=$1 AND a.active AND t.active",&[&login]).await?
    }.ok_or(BAD)?;
    let owner: String = row.get(0);
    let email = row.get::<_, Option<String>>(1).ok_or(BAD)?;
    // Repeated requests cannot invalidate a link during the cooldown.
    let key = format!("forgot.{owner}");
    tx.execute("DELETE FROM login_attempts WHERE expires<=now()", &[])
        .await?;
    if tx.execute("INSERT INTO login_attempts VALUES($1,now()+interval '2 minutes',1) ON CONFLICT DO NOTHING",&[&key]).await?!=1 {return Ok(())}
    let code = secret();
    store(&tx, &owner, "reset", &code, &email).await?;
    tx.commit().await?;
    drop(db);
    let area = if operator {
        "Betreiberkonto"
    } else {
        "Teamkonto"
    };
    mail.send(address(&email)?,"ProDo · Passwort zurücksetzen",format!("Für dein {area} wurde ein neues Passwort angefordert.\n\nPasswort festlegen\n{}/?passwort#code={code}\n\nDieser Link gilt einmalig für 15 Minuten. Gib ihn nicht weiter. Dein Passwort bleibt bis zur Bestätigung unverändert.",mail.origin)).await
}
#[derive(Deserialize)]
pub struct Reset {
    code: String,
    password: String,
}
pub async fn reset(State(app): State<App>, Json(input): Json<Reset>) -> Reply {
    if input.code.len() != 64 || !(12..=256).contains(&input.password.len()) {
        return Err(BAD);
    }
    let mut db = app.db().await?;
    let tx = db.transaction().await?;
    auth::lock(&tx).await?;
    let row=tx.query_opt("DELETE FROM mail_tokens WHERE digest=$1 AND purpose='reset' AND expires>now() RETURNING owner,email",&[&digest(input.code)]).await?.ok_or(EXPIRED)?;
    let owner: String = row.get(0);
    let email: String = row.get(1);
    let hash = auth::password(&app, input.password, None).await?;
    let operator = owner == OP;
    let mut team = None;
    let login_key = if operator {
        let row=tx.query_opt("UPDATE operator_account SET password=$1 WHERE recovery_email=$2 AND id=1 RETURNING login",&[&hash,&email]).await?.ok_or(EXPIRED)?;
        tx.execute("DELETE FROM operator_sessions", &[]).await?;
        format!("operator.{}", digest(row.get::<_, String>(0)))
    } else {
        let row=tx.query_opt("UPDATE accounts SET password=$1 WHERE id=$2 AND active AND recovery_email=$3 AND team_id IN(SELECT id FROM teams WHERE active) RETURNING login,team_id",&[&hash,&owner,&email]).await?.ok_or(EXPIRED)?;
        tx.execute("DELETE FROM sessions WHERE account=$1", &[&owner])
            .await?;
        app.keys.forget_account(&owner)?;
        team = Some(row.get::<_, String>(1));
        digest(row.get::<_, String>(0))
    };
    tx.execute("DELETE FROM mail_tokens WHERE owner=$1", &[&owner])
        .await?;
    tx.execute(
        "DELETE FROM login_attempts WHERE account_hash=$1",
        &[&login_key],
    )
    .await?;
    tx.commit().await?;
    if let Some(id) = team {
        app.changed(&id)
    }
    Ok(Json(json!({"operator":operator})))
}
