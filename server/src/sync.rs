use super::*;
use axum::extract::Query;
use base64::{engine::general_purpose::STANDARD, Engine};
use deadpool_postgres::GenericClient;
use std::collections::HashSet;
const CONFLICT: ErrMsg = ErrMsg(StatusCode::CONFLICT, "Eine neuere Version liegt vor.");

pub async fn seed<C: GenericClient>(db: &C, team: &str, actor: &str, rev: i64) -> Res<()> {
    let project = Uuid::new_v4().to_string();
    let board = Uuid::new_v4().to_string();
    let mut list = vec![
        (
            project.clone(),
            project.clone(),
            "project",
            json!({"name":"Unser Projekt"}),
        ),
        (
            board.clone(),
            project.clone(),
            "board",
            json!({"name":"Aufgaben","theme":0,"favorite":false,"rules":[]}),
        ),
    ];
    for (i, name) in ["Offen", "In Arbeit", "In Prüfung", "Erledigt"]
        .iter()
        .enumerate()
    {
        list.push((
            Uuid::new_v4().to_string(),
            board.clone(),
            "column",
            json!({"name":name,"color":i,"done":i==3}),
        ));
    }
    for (i, (id, parent, kind, body)) in list.into_iter().enumerate() {
        let pos = i as i64;
        db.execute(
            "INSERT INTO objects(id,project,parent,kind,pos,body,rev,actor,team_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)",
            &[&id, &project, &parent, &kind, &pos, &body, &rev, &actor,&team],
        )
        .await?;
    }
    Ok(())
}
#[derive(Deserialize)]
pub struct Since {
    since: Option<i64>,
}
pub async fn snapshot(State(app): State<App>, h: HeaderMap, Query(s): Query<Since>) -> Reply {
    let mut db = app.db().await?;
    let tx = db
        .build_transaction()
        .isolation_level(tokio_postgres::IsolationLevel::RepeatableRead)
        .read_only(true)
        .start()
        .await?;
    let a = auth::actor(&tx, &h).await?;
    let tick: i64 = tx
        .query_one("SELECT tick FROM teams WHERE id=$1", &[&a.team])
        .await?
        .get(0);
    if s.since == Some(tick) {
        return Ok(Json(json!({"tick":tick})));
    }
    let mut people = vec![];
    for row in tx
        .query(
            "SELECT id,name,role,scope,active,photo FROM accounts WHERE team_id=$2 ORDER BY (id=$1) DESC,name,id",
            &[&a.id,&a.team],
        )
        .await?
    {
        let mut p = json!({"id":row.get::<_,String>(0),"name":row.get::<_,String>(1),"active":row.get::<_,bool>(4)});
        if !a.readonly {
            if let Some(photo) = row.get::<_, Option<&str>>(5) {
                p["photo"] = json!(photo);
            }
        }
        if a.role == "admin" && !a.readonly {
            p["role"] = json!(row.get::<_, String>(2));
            p["scope"] = json!(row.get::<_, Option<String>>(3));
        }
        people.push(p);
    }
    // Sync needs the full tree for restoration. Read-only MCP sessions only
    // receive active boards, including their columns and cards.
    let entries = tx
        .query(
            "SELECT o.id,o.project,o.parent,o.kind,o.pos,o.body,o.rev FROM objects o
             WHERE o.team_id=$2 AND ($1::text IS NULL OR o.project=$1)
             AND (NOT $3 OR NOT EXISTS (
               SELECT 1 FROM objects a WHERE a.team_id=o.team_id AND a.kind IN ('project','board')
               AND a.body->>'archived'='true' AND a.id IN (o.project,o.id,o.parent,
                 (SELECT c.parent FROM objects c WHERE c.id=o.parent AND o.kind='card'))
             ))
             ORDER BY o.pos,o.id",
            &[&a.scope, &a.team, &a.readonly],
        )
        .await?;
    let mut me=json!({"id":a.id,"role":a.role,"scope":a.scope,"team":a.team,"teamName":a.team_name});
    if !a.readonly && a.role!="guest" && impacto::enabled() {
        me["impactEnabled"]=json!(true);
        me["impact"]=impacto::links(&tx,&a).await?;
    }
    tx.commit().await?;
    let mut items = Vec::new();
    for row in entries {
        let mut body: Value = row.get(5);
        let kind: &str = row.get(3);
        if kind == "card" {
            if a.readonly {
                if let Some(fields) = body.as_object_mut() {
                    fields.remove("canva");
                }
                body["image"] = json!("");
                body["files"] = json!([]);
            } else {
                load_file(&app, &a.team, &mut body["image"], true).await?;
                if let Some(files) = body["files"].as_array_mut() {
                    for f in files {
                        load_file(&app, &a.team, &mut f["data"], false).await?;
                    }
                }
            }
        }
        items.push(json!({"id":row.get::<_,String>(0),"project":row.get::<_,String>(1),"parent":row.get::<_,String>(2),"kind":kind,"pos":row.get::<_,i64>(4),"body":body,"rev":row.get::<_,i64>(6)}));
    }
    Ok(Json(
        json!({"tick":tick,"me":me,"people":people,"items":items}),
    ))
}
fn directory(app: &App, team: &str) -> PathBuf {
    if team == "default" {
        app.files.clone()
    } else {
        app.files.join(team)
    }
}
async fn load_file(app: &App, team: &str, v: &mut Value, image: bool) -> Res<()> {
    if let Some(hash) = v.as_str().and_then(|s| s.strip_prefix("file:")) {
        if hash.len() != 64 || !hash.bytes().all(|b| b.is_ascii_hexdigit()) {
            return Err(FAILED);
        }
        let bytes = tokio::fs::read(directory(app, team).join(hash))
            .await
            .map_err(|_| FAILED)?;
        let prefix = if image {
            "data:image/webp;base64,"
        } else {
            "data:application/octet-stream;base64,"
        };
        *v = Value::String(format!("{}{}", prefix, STANDARD.encode(bytes)));
    }
    Ok(())
}
async fn store_file(app: &App, team: &str, v: &mut Value, image: bool) -> Res<()> {
    let text = v.as_str().ok_or(BAD)?;
    if image
        && matches!(
            text,
            "" | "assets/berglicht.jpg" | "assets/forma.svg" | "assets/type.svg"
        )
    {
        return Ok(());
    }
    let prefix = if image {
        "data:image/webp;base64,"
    } else {
        "data:application/octet-stream;base64,"
    };
    let bytes = STANDARD
        .decode(text.strip_prefix(prefix).ok_or(BAD)?)
        .map_err(|_| BAD)?;
    if bytes.len() > 8 * 1024 * 1024 {
        return Err(BAD);
    }
    let hash = digest(&bytes);
    let dir = directory(app, team);
    tokio::fs::create_dir_all(&dir).await.map_err(|_| FAILED)?;
    let path = dir.join(&hash);
    if !path.exists() {
        let temp = dir.join(secret());
        tokio::fs::write(&temp, &bytes).await.map_err(|_| FAILED)?;
        tokio::fs::rename(temp, path).await.map_err(|_| FAILED)?;
    }
    *v = Value::String(format!("file:{hash}"));
    Ok(())
}
#[derive(Deserialize)]
pub struct Entry {
    id: String,
    project: String,
    parent: String,
    kind: String,
    pos: i64,
    body: Value,
    rev: i64,
    #[serde(default)]
    deleted: bool,
}
fn is_id(s: &str) -> bool {
    Uuid::parse_str(s).is_ok_and(|id| id.to_string() == s)
}
fn valid_str(v: &Value, max: usize) -> bool {
    v.as_str().is_some_and(|s| s.len() <= max)
}
fn strings(v: &Value) -> bool {
    v.as_array()
        .is_some_and(|arr| arr.iter().all(|x| x.as_str().is_some_and(is_id)))
}
fn valid_dependencies(card: &Value) -> bool {
    if card.get("depends").is_some() && !strings(&card["depends"]) {
        return false;
    }
    let Some(conditions) = card.get("dependencyConditions") else {
        return true;
    };
    let Some(conditions) = conditions.as_object() else {
        return false;
    };
    let ids: HashSet<_> = card["depends"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
        .collect();
    conditions.iter().all(|(id, rule)| {
        ids.contains(id.as_str())
            && matches!(rule["kind"].as_str(), Some("board" | "column"))
            && rule["target"].as_str().is_some_and(is_id)
    })
}
fn date(v: &Value) -> bool {
    v.as_str().is_some_and(|s| {
        s.is_empty()
            || (s.len() == 10
                && s.bytes().enumerate().all(|(i, b)| {
                    if i == 4 || i == 7 {
                        b == b'-'
                    } else {
                        b.is_ascii_digit()
                    }
                }))
    })
}
fn valid_rule(r: &Value) -> bool {
    if let Some(actions) = r["actions"].as_array() {
        return r["id"].as_str().is_some_and(is_id)
            && r["enabled"].is_boolean()
            && valid_str(&r["name"], 320)
            && matches!(
                r["trigger"].as_str(),
                Some(
                    "enter"
                        | "created"
                        | "moved"
                        | "completed"
                        | "updated"
                        | "checked"
                        | "due"
                        | "schedule"
                        | "button"
                        | "bulk"
                )
            )
            && (1..=12).contains(&actions.len())
            && actions.iter().all(|a| {
                matches!(
                    a["kind"].as_str(),
                    Some(
                        "assign"
                            | "due"
                            | "workdays"
                            | "move"
                            | "item"
                            | "create"
                            | "label"
                            | "archive"
                            | "sort"
                    )
                ) && valid_str(&a["value"], 960)
            });
    }
    matches!(r["action"].as_str(), Some("assign" | "due" | "label"))
        && valid_str(&r["value"], 100)
        && r["to"].as_str().is_some_and(is_id)
}
fn valid_custom_labels(value: &Value) -> bool {
    let Some(labels) = value.as_array() else {
        return false;
    };
    let mut names = HashSet::new();
    labels.len() <= 100
        && labels.iter().all(|label| {
            let Some(name) = label["name"].as_str() else {
                return false;
            };
            let Some(color) = label["color"].as_str() else {
                return false;
            };
            label.as_object().is_some_and(|obj| obj.len() == 2)
                && !name.trim().is_empty()
                && name.trim() == name
                && name.len() <= 80
                && name.encode_utf16().count() <= 32
                && names.insert(name.to_lowercase())
                && color.len() == 7
                && color.starts_with('#')
                && color.as_bytes()[1..].iter().all(u8::is_ascii_hexdigit)
        })
}
pub(super) fn shape(kind: &str, v: &Value) -> bool {
    if !v.is_object() || v.get("id").is_some() {
        return false;
    }
    if kind != "card" && !valid_str(&v["name"], 400) {
        return false;
    }
    match kind {
        "project" => {
            v.get("customLabels").is_none_or(valid_custom_labels)
                && v.get("archived").is_none_or(Value::is_boolean)
        }
        "board" => {
            (v.get("layout").is_none() || matches!(v["layout"].as_str(), Some("kanban" | "todo")))
                && v.get("archived").is_none_or(Value::is_boolean)
                && v["theme"].as_u64().is_some_and(|x| x < 6)
                && v["rules"]
                    .as_array()
                    .is_some_and(|a| a.iter().all(valid_rule))
        }
        "column" => v["color"].as_u64().is_some_and(|x| x < 6) && v["done"].is_boolean(),
        "card" => {
            valid_str(&v["title"], 1024)
                && valid_str(&v["description"], 64000)
                && valid_str(&v["result"], 64000)
                && valid_str(&v["label"], 80)
                && strings(&v["who"])
                && valid_dependencies(v)
                && canva::valid_links(v.get("canva"))
                && date(&v["completed"])
                && (v["due"].is_null() || date(&v["due"]))
                && (v["start"].is_null() || (date(&v["start"])
                    && !v["start"].as_str().unwrap_or_default().is_empty()
                    && v["start"].as_str() <= v["due"].as_str()))
                && v.get("milestone").is_none_or(|m| m.is_boolean() && (m==false ||
                    (v["start"].is_null() && v["due"].as_str().is_some_and(|s| !s.is_empty()))))
                && v["items"].as_array().is_some_and(|a| {
                    a.iter()
                        .all(|i| valid_str(&i["text"], 1000) && i["done"].is_boolean())
                })
                && v["comments"].as_array().is_some_and(|a| {
                    a.iter().all(|c| {
                        valid_str(&c["text"], 6000) && c["author"].as_str().is_some_and(is_id)
                    })
                })
        }
        _ => false,
    }
}
async fn check_project_deletion<C: GenericClient>(db: &C, a: &auth::Actor, id: &str) -> Res<()> {
    a.admin()?;
    if a.scope.is_some()
        || db
            .query_opt(
                "SELECT 1 WHERE (SELECT count(*) FROM objects WHERE kind='project' AND team_id=$2)<=1
                 OR EXISTS(SELECT 1 FROM accounts WHERE scope=$1 AND team_id=$2)
                 OR EXISTS(SELECT 1 FROM invites WHERE scope=$1 AND team_id=$2 AND expires>now())",
                &[&id, &a.team],
            )
            .await?
            .is_some()
    {
        return Err(ErrMsg(
            StatusCode::FORBIDDEN,
            "Das letzte Projekt und Projekte mit zugeordneten Konten oder offenen Einladungen können nicht gelöscht werden.",
        ));
    }
    Ok(())
}

#[derive(Deserialize)]
pub struct DeleteProject {
    id: String,
    tick: i64,
}

// A project can contain work by many authors. Delete the entire tree atomically
// only after checking the exact team revision shown to the administrator.
pub async fn delete_project(
    State(app): State<App>,
    h: HeaderMap,
    Json(input): Json<DeleteProject>,
) -> Reply {
    let mut db = app.db().await?;
    let tx = db.transaction().await?;
    auth::lock(&tx).await?;
    let a = auth::actor(&tx, &h).await?;
    check_project_deletion(&tx, &a, &input.id).await?;
    let tick = auth::tick(&tx, &a.team).await?;
    if tick - 1 != input.tick {
        return Err(CONFLICT);
    }
    let count = tx
        .execute(
            "DELETE FROM objects WHERE team_id=$1 AND project=$2",
            &[&a.team, &input.id],
        )
        .await?;
    if count == 0 {
        return Err(BAD);
    }
    tx.commit().await?;
    app.changed(&a.team);
    Ok(Json(json!({"tick":tick})))
}

pub async fn apply(State(app): State<App>, h: HeaderMap, Json(entries): Json<Vec<Entry>>) -> Reply {
    if entries.is_empty() || entries.len() > 10000 {
        return Err(BAD);
    }
    let mut db = app.db().await?;
    let tx = db.transaction().await?;
    auth::lock(&tx).await?;
    let a = auth::actor(&tx, &h).await?;
    a.writer()?;
    let rev = auth::tick(&tx, &a.team).await?;
    let mut ids = HashSet::new();
    for mut item in entries {
        if !is_id(&item.id)
            || !is_id(&item.parent)
            || !is_id(&item.project)
            || !ids.insert(item.id.clone())
        {
            return Err(BAD);
        }
        if !a.allows(&item.project) {
            return Err(FORBIDDEN);
        }
        let prev = tx
            .query_opt(
                "SELECT rev,project,kind,actor,team_id,body->'canva',body->'archived' FROM objects WHERE id=$1",
                &[&item.id],
            )
            .await?;
        if let Some(r) = &prev {
            if r.get::<_, &str>(4) != a.team
                || r.get::<_, &str>(1) != item.project
                || r.get::<_, &str>(2) != item.kind
            {
                return Err(FORBIDDEN);
            }
            if item.deleted && item.kind != "column" && r.get::<_, &str>(3) != a.id {
                return Err(FORBIDDEN);
            }
        }
        if prev.as_ref().map(|r| r.get::<_, i64>(0)).unwrap_or(0) != item.rev {
            return Err(CONFLICT);
        }
        if item.deleted {
            if item.rev == 0 {
                return Err(BAD);
            }
            if item.kind == "project" {
                check_project_deletion(&tx, &a, &item.id).await?;
            }
            tx.execute(
                "DELETE FROM objects WHERE id=$1 AND team_id=$2",
                &[&item.id, &a.team],
            )
            .await?;
            continue;
        }
        if !shape(&item.kind, &item.body) {
            return Err(BAD);
        }
        if item.kind == "project" && a.scope.is_some() {
            let old = prev.as_ref().and_then(|row| row.get::<_, Option<Value>>(6));
            if (old == Some(json!(true))) != (item.body["archived"] == true) {
                return Err(FORBIDDEN);
            }
        }
        if item.kind == "card" {
            let old = prev.as_ref().and_then(|row| row.get::<_, Option<Value>>(5));
            if !canva::feedback_authors(&item.body["canva"], old.as_ref(), &a.id) {
                return Err(FORBIDDEN);
            }
            store_file(&app, &a.team, &mut item.body["image"], true).await?;
            if !item.body["files"].is_null() {
                let files = item.body["files"].as_array_mut().ok_or(BAD)?;
                for f in files {
                    if !valid_str(&f["name"], 512) {
                        return Err(BAD);
                    }
                    store_file(&app, &a.team, &mut f["data"], false).await?;
                }
            }
        }
        tx.execute("INSERT INTO objects(id,project,parent,kind,pos,body,rev,actor,team_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT(id) DO UPDATE SET parent=$3,pos=$5,body=$6,rev=$7,actor=$8 WHERE objects.team_id=$9",
            &[&item.id,&item.project,&item.parent,&item.kind,&item.pos,&item.body,&rev,&a.id,&a.team]).await?;
    }
    // Validate the final hierarchy after the entire batch, including moves and deletes.
    let broken=tx.query_opt("SELECT 1 FROM objects o LEFT JOIN objects p ON p.id=o.parent AND p.project=o.project AND p.team_id=o.team_id
        WHERE o.team_id=$1 AND (p.id IS NULL OR CASE o.kind
          WHEN 'project' THEN o.id<>o.project OR o.parent<>o.id
          WHEN 'board' THEN p.kind<>'project'
          WHEN 'column' THEN p.kind<>'board'
          WHEN 'card' THEN p.kind<>'column' ELSE true END
          OR (o.kind IN ('project','board') AND NOT EXISTS (SELECT 1 FROM objects child WHERE child.team_id=o.team_id AND child.parent=o.id AND child.id<>o.id))
          OR (o.kind='board' AND o.body->>'layout'='todo' AND NOT (
            SELECT COUNT(*)=2 AND COUNT(DISTINCT child.body->>'done')=2
            FROM objects child WHERE child.team_id=o.team_id AND child.parent=o.id AND child.kind='column'
          ))) LIMIT 1",&[&a.team]).await?;
    if broken.is_some() {
        return Err(BAD);
    }
    // Validate relationships after all cards have been placed, including new
    // projects copied from templates where targets can follow the source.
    let invalid = tx.query_opt(
        "SELECT 1 FROM objects o
         CROSS JOIN LATERAL jsonb_each(CASE WHEN o.kind='card' THEN o.body->'dependencyConditions' END) AS rule
         LEFT JOIN objects c ON c.id=rule.key AND c.kind='card' AND c.project=o.project AND c.team_id=o.team_id
         LEFT JOIN objects t ON t.id=rule.value->>'target' AND t.kind=rule.value->>'kind' AND t.project=o.project AND t.team_id=o.team_id
         WHERE o.team_id=$1 AND o.kind='card' AND (c.id IS NULL OR c.id=o.id OR t.id IS NULL) LIMIT 1", &[&a.team]
    ).await?;
    if invalid.is_some() {
        return Err(BAD);
    }
    tx.commit().await?;
    app.changed(&a.team);
    Ok(Json(json!({"tick":rev})))
}
