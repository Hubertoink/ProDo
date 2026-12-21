//! Personal, revocable links. The bridge never accepts a ProDo account or team
//! ID from ImpactO. Only a signed-in writer can issue the one-time pairing code.
use super::*;
use deadpool_postgres::GenericClient;
fn origin() -> Option<String> {
    let url = url::Url::parse(&env::var("IMPACTO_URL").ok()?).ok()?;
    if url.scheme() != "https"
        && !(url.scheme() == "http" && matches!(url.host_str(), Some("localhost" | "127.0.0.1")))
    {
        return None;
    }
    Some(url.origin().ascii_serialization())
}
pub fn enabled() -> bool {
    origin().is_some() && env::var("IMPACTO_BRIDGE_KEY").is_ok_and(|s| s.len() >= 32)
}
pub async fn links<C: GenericClient>(db: &C, a: &auth::Actor) -> Res<Value> {
    let Some(pair) = db
        .query_opt(
            "SELECT tenant FROM impact_accounts WHERE account=$1",
            &[&a.id],
        )
        .await?
    else {
        return Ok(Value::Null);
    };
    let tenant: String = pair.get(0);
    let mut boards = json!({});
    for row in db.query("SELECT l.board,l.details,l.item FROM impact_boards l JOIN objects b ON b.id=l.board AND b.team_id=l.team
        WHERE l.team=$1 AND l.tenant=$2 AND ($3::text IS NULL OR b.project=$3)",&[&a.team,&tenant,&a.scope]).await?{
        let mut detail:Value=row.get(1);
        detail["item"]=json!(row.get::<_,String>(2));
        boards[row.get::<_,&str>(0)]=detail;
    }
    Ok(json!({"url":origin(),"boards":boards}))
}
pub async fn code(State(app): State<App>, h: HeaderMap, Json(input): Json<Value>) -> Reply {
    if !enabled() {
        return Err(FORBIDDEN);
    }
    let mut db = app.db().await?;
    let tx = db.transaction().await?;
    auth::lock(&tx).await?;
    let a = auth::actor(&tx, &h).await?;
    a.writer()?;
    tx.execute(
        "DELETE FROM impact_codes WHERE account=$1 OR expires<=now()",
        &[&a.id],
    )
    .await?;
    if input["disconnect"] == true {
        tx.execute("DELETE FROM impact_accounts WHERE account=$1", &[&a.id])
            .await?;
        auth::tick(&tx, &a.team).await?;
        tx.commit().await?;
        app.changed(&a.team);
        return Ok(Json(json!({"ok":true})));
    }
    if tx
        .query_opt("SELECT 1 FROM impact_accounts WHERE account=$1", &[&a.id])
        .await?
        .is_some()
    {
        return Err(FORBIDDEN);
    }
    let code = Uuid::new_v4().simple().to_string();
    tx.execute(
        "INSERT INTO impact_codes VALUES($1,$2,now()+interval '10 minutes')",
        &[&a.id, &digest(&code)],
    )
    .await?;
    tx.commit().await?;
    Ok(Json(json!({"code":code,"url":origin()})))
}
fn id(s: &str) -> Res<&str> {
    if Uuid::parse_str(s).is_ok_and(|u| u.to_string() == s) {
        Ok(s)
    } else {
        Err(BAD)
    }
}
#[derive(Deserialize)]
pub struct Input {
    tenant: String,
    person: String,
    action: String,
    #[serde(default)]
    item: String,
    #[serde(default)]
    target: String,
    #[serde(default)]
    code: String,
    #[serde(default)]
    details: Value,
}
const TAKEN: ErrMsg = ErrMsg(
    StatusCode::CONFLICT,
    "Maßnahme oder Board ist bereits verknüpft.",
);
async fn summary<C: GenericClient>(db: &C, team: &str, board: &str) -> Res<Value> {
    // Resolve prerequisites across boards, but return aggregate counts only.
    let r=db.query_one("WITH tasks AS (
        SELECT c.body->>'due' AS due, k.body->>'done'='true' AS done, k.body->>'name' AS lane,
        EXISTS(SELECT 1 FROM jsonb_array_elements_text(c.body->'depends') dep(id)
          JOIN objects v ON v.id=dep.id AND v.team_id=c.team_id AND v.project=c.project
          JOIN objects l ON l.id=v.parent AND l.team_id=c.team_id
          WHERE CASE c.body->'dependencyConditions'->dep.id->>'kind'
          WHEN 'column' THEN l.id<> (c.body->'dependencyConditions'->dep.id->>'target')
          WHEN 'board' THEN l.parent<> (c.body->'dependencyConditions'->dep.id->>'target')
          ELSE l.body->>'done'<>'true' END) AS blocked
        FROM objects c JOIN objects k
        ON k.id=c.parent AND k.team_id=c.team_id
        WHERE k.parent=$1 AND c.kind='card' AND c.team_id=$2 AND c.body->>'archived' IS DISTINCT FROM 'true')
        SELECT count(*),count(*) FILTER(WHERE done),count(*) FILTER(WHERE NOT done AND blocked),
        min(NULLIF(due,'')) FILTER(WHERE NOT done),count(*) FILTER(WHERE NOT done AND lane='In Arbeit') FROM tasks",&[&board,&team]).await?;
    Ok(
        json!({"total":r.get::<_,i64>(0),"done":r.get::<_,i64>(1),"blocked":r.get::<_,i64>(2),"next":r.get::<_,Option<String>>(3),"active":r.get::<_,i64>(4)}),
    )
}
pub async fn bridge(State(app): State<App>, h: HeaderMap, Json(input): Json<Input>) -> Reply {
    if !enabled() || auth::token(&h)? != env::var("IMPACTO_BRIDGE_KEY").map_err(|_| FORBIDDEN)? {
        return Err(FORBIDDEN);
    }
    let tenant = id(&input.tenant)?;
    let person = id(&input.person)?;
    let op = input.action.as_str();
    let mut db = app.db().await?;
    let tx = db.transaction().await?;
    if !matches!(op, "read" | "status" | "options" | "overview") {
        auth::lock(&tx).await?;
    }
    if op == "pair" {
        let r = tx
            .query_opt(
                "DELETE FROM impact_codes WHERE digest=$1 AND expires>now() RETURNING account",
                &[&digest(&input.code)],
            )
            .await?
            .ok_or(ErrMsg(
                StatusCode::BAD_REQUEST,
                "Code ungültig oder abgelaufen.",
            ))?;
        let account: String = r.get(0);
        tx.execute(
            "INSERT INTO impact_accounts(account,tenant,person) VALUES($1,$2,$3)",
            &[&account, &tenant, &person],
        )
        .await?;
    }
    let Some(r)=tx.query_opt("SELECT a.id,a.scope,a.team_id,t.name,a.role,a.active AND t.active FROM impact_accounts p
      JOIN accounts a ON p.account=a.id JOIN teams t ON a.team_id=t.id WHERE p.tenant=$1 AND p.person=$2",&[&tenant,&person]).await?
      else{return Ok(Json(json!({"connected":false})))};
    let actor: String = r.get(0);
    let scope: Option<String> = r.get(1);
    let team: String = r.get(2);
    if op == "disconnect" {
        tx.execute("DELETE FROM impact_accounts WHERE account=$1", &[&actor])
            .await?;
        tx.execute("DELETE FROM impact_codes WHERE account=$1", &[&actor])
            .await?;
        tx.execute("UPDATE teams SET tick=tick+1 WHERE id=$1", &[&team])
            .await?;
        tx.commit().await?;
        app.changed(&team);
        return Ok(Json(json!({"connected":false})));
    }
    if !r.get::<_, bool>(5) || r.get::<_, &str>(4) == "guest" {
        return Ok(Json(json!({"connected":false,"suspended":true})));
    }
    let mut out = json!({"connected":true,"team":r.get::<_,String>(3)});
    if op == "pair" || op == "status" {
        if op == "pair" {
            auth::tick(&tx, &team).await?;
            tx.commit().await?;
            app.changed(&team);
        }
        return Ok(Json(out));
    }
    if op == "overview" {
        // One aggregate per linked, non-archived board. ImpactO intersects the
        // result with the caller's visible measures before returning it.
        let mut totals = json!({});
        for row in tx.query("SELECT l.item, count(c.id),count(c.id) FILTER(WHERE k.body->>'done'='true')
          FROM impact_boards l
          JOIN objects b ON b.id=l.board AND b.team_id=l.team
          JOIN objects p ON p.id=b.project AND p.team_id=l.team
          LEFT JOIN objects k ON k.parent=b.id AND k.kind='column' AND k.team_id=l.team
          LEFT JOIN objects c ON c.parent=k.id AND c.kind='card' AND c.team_id=l.team
            AND c.body->>'archived' IS DISTINCT FROM 'true'
          WHERE l.team=$1 AND l.tenant=$2 AND ($3::text IS NULL OR b.project=$3)
            AND b.body->>'archived' IS DISTINCT FROM 'true' AND p.body->>'archived' IS DISTINCT FROM 'true'
          GROUP BY l.item",&[&team,&tenant,&scope]).await? {
            totals[row.get::<_,&str>(0)]=json!({"total":row.get::<_,i64>(1),"done":row.get::<_,i64>(2)});
        }
        out["totals"] = totals;
        return Ok(Json(out));
    }
    let item = id(&input.item)?;
    if let Some(owner) = input.details["owner"].as_str() {
        if tx
            .query_opt(
                "SELECT 1 FROM accounts WHERE team_id=$1 AND id=$2 AND active AND role<>'guest'",
                &[&team, &owner],
            )
            .await?
            .is_none()
        {
            return Err(BAD);
        }
    }
    let old = tx
        .query_opt(
            "SELECT b.id,b.project,b.body->>'name',p.body->>'name',l.details,
        (b.body->>'archived'='true' OR p.body->>'archived'='true') IS TRUE
        FROM impact_boards l JOIN objects b ON b.id=l.board JOIN objects p ON p.id=b.project
        WHERE l.team=$1 AND l.tenant=$2 AND l.item=$3 AND b.team_id=$1 AND p.team_id=$1",
            &[&team, &tenant, &item],
        )
        .await?;
    if let Some(ref row) = old {
        if scope.as_ref().is_some_and(|s| s != row.get::<_, &str>(1)) {
            out["restricted"] = json!(true);
            return Ok(Json(out));
        }
        let board: String = row.get(0);
        if op == "read" {
            let archived = row.get::<_, bool>(5);
            out["link"] = json!({"id":board,"name":row.get::<_,String>(2),"project":row.get::<_,String>(3),"archived":archived,"details":row.get::<_,Value>(4)});
            if !archived {
                out["progress"] = summary(&tx, &team, &board).await?
            }
            return Ok(Json(out));
        }
        if input.target != board || !matches!(op, "unlink" | "refresh") {
            return Err(TAKEN);
        }
        if op == "unlink" {
            tx.execute(
                "DELETE FROM impact_boards WHERE board=$1 AND team=$2",
                &[&board, &team],
            )
            .await?;
        } else {
            if row.get::<_, bool>(5) {
                return Err(FORBIDDEN);
            }
            tx.execute(
                "UPDATE impact_boards SET details=$1 WHERE board=$2 AND team=$3",
                &[&input.details, &board, &team],
            )
            .await?;
        }
        auth::tick(&tx, &team).await?;
        tx.commit().await?;
        app.changed(&team);
        return Ok(Json(out));
    }
    if op == "read" {
        return Ok(Json(out));
    }
    let options=tx.query("SELECT p.id,p.body->>'name',b.id,b.body->>'name',l.board IS NULL
      FROM objects p JOIN objects b ON b.parent=p.id AND b.team_id=p.team_id AND b.kind='board'
      LEFT JOIN impact_boards l ON l.board=b.id
      WHERE p.team_id=$1 AND p.kind='project' AND ($2::text IS NULL OR p.id=$2)
        AND p.body->>'archived' IS DISTINCT FROM 'true' AND b.body->>'archived' IS DISTINCT FROM 'true'
      ORDER BY p.pos,b.pos",&[&team,&scope]).await?;
    if op == "options" {
        out["createProject"] = json!(scope.is_none());
        out["people"]=Value::Array(tx.query("SELECT id,name FROM accounts WHERE team_id=$1 AND active AND role<>'guest' ORDER BY name",&[&team]).await?.iter()
           .map(|r|json!({"id":r.get::<_,String>(0),"name":r.get::<_,String>(1)})).collect());
        out["boards"]=Value::Array(options.iter().map(|r|json!({"project":r.get::<_,String>(0),"group":r.get::<_,String>(1),"id":r.get::<_,String>(2),"name":r.get::<_,String>(3),"free":r.get::<_,bool>(4)})).collect());
        return Ok(Json(out));
    }
    let rev = auth::tick(&tx, &team).await?;
    let board = if op == "existing" {
        if !options
            .iter()
            .any(|r| r.get::<_, &str>(2) == input.target && r.get::<_, bool>(4))
        {
            return Err(FORBIDDEN);
        }
        input.target.clone()
    } else {
        let title = input.details["title"]
            .as_str()
            .filter(|s| !s.trim().is_empty())
            .ok_or(BAD)?;
        let name: String = title.chars().take(80).collect();
        let uuid = || Uuid::new_v4().to_string();
        let mut rows = vec![];
        let project = if op == "project" && scope.is_none() {
            let pid = uuid();
            rows.push((pid.clone(), pid.clone(), "project", json!({"name":name})));
            pid
        } else if op == "board" && options.iter().any(|r| r.get::<_, &str>(0) == input.target) {
            input.target.clone()
        } else {
            return Err(FORBIDDEN);
        };
        let bid = uuid();
        rows.push((
            bid.clone(),
            project.clone(),
            "board",
            json!({"name":name,"theme":0,"favorite":false,"rules":[]}),
        ));
        for (i, label) in ["Offen", "In Arbeit", "In Prüfung", "Erledigt"]
            .iter()
            .enumerate()
        {
            rows.push((
                uuid(),
                bid.clone(),
                "column",
                json!({"name":label,"color":i,"done":i==3}),
            ));
        }
        for (oid, parent, kind, body) in rows {
            if !sync::shape(kind, &body) {
                return Err(BAD);
            }
            tx.execute("INSERT INTO objects(id,project,parent,kind,pos,body,rev,actor,team_id)
            SELECT $1,$2,$3,$4,coalesce(max(pos)+1,0),$5,$6,$7,$8 FROM objects WHERE team_id=$8 AND kind=$4 AND (parent=$3 OR $4='project')",
              &[&oid,&project,&parent,&kind,&body,&rev,&actor,&team]).await?;
        }
        bid
    };
    tx.execute(
        "INSERT INTO impact_boards(board,team,tenant,item,details) VALUES($1,$2,$3,$4,$5)",
        &[&board, &team, &tenant, &item, &input.details],
    )
    .await?;
    tx.commit().await?;
    app.changed(&team);
    out["board"] = json!(board);
    Ok(Json(out))
}
