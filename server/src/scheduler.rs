//! Execute the exact same fixed rule engine as the desktop. Board data is passed
//! as JSON, never evaluated as code. No filesystem, modules or network in the VM.
use super::*;
use rquickjs::{Context, Function, Runtime};
use std::time::Instant;

fn run(payload: String) -> Result<String, rquickjs::Error> {
    let rt = Runtime::new()?;
    rt.set_memory_limit(96 * 1024 * 1024);
    rt.set_max_stack_size(512 * 1024);
    let start = Instant::now();
    rt.set_interrupt_handler(Some(Box::new(move || {
        start.elapsed() > Duration::from_secs(2)
    })));
    let context = Context::full(&rt)?;
    context.with(|ctx| {
        let global = ctx.globals();
        global.set("payload", payload)?;
        global.set(
            "uuid",
            Function::new(ctx.clone(), || Uuid::new_v4().to_string())?,
        )?;
        ctx.eval::<(), _>(include_str!("../../ui/engine.js"))?;
        ctx.eval::<String, _>(
            r#"
 (()=>{
  const {board,boardId,objects,now,users,locations}=JSON.parse(payload);
  const columns=objects.filter(o=>o.kind==='column').map(o=>({...o.body,id:o.id,cards:[]}));
  const map=new Map(columns.map(k=>[k.id,k]));
  for(const o of objects)if(o.kind==='card')map.get(o.parent).cards.push({...o.body,id:o.id});
  const b={...board,id:boardId,columns};
  if(!Flow.timers(b,{now,users,locations:()=>locations,uid:uuid}))return '';
  delete b.columns;
  delete b.id;
  const cards=columns.flatMap(k=>k.cards.map(({id,...body},pos)=>({id,body,pos,parent:k.id})));
  return JSON.stringify({board:b,cards});
 })()"#,
        )
    })
}
pub fn start(app: App) {
    tokio::spawn(async move {
        loop {
            if sweep(&app).await.is_err() {
                eprintln!("Zeitpläne konnten nicht geladen werden.")
            }
            tokio::time::sleep(Duration::from_secs(20)).await;
        }
    });
}
async fn sweep(app: &App) -> Res<()> {
    let ids=app.db().await?.query("SELECT id,team_id FROM objects WHERE team_id IN (SELECT id FROM teams WHERE active) AND kind='board' AND (body->'rules' @> '[{\"trigger\":\"schedule\",\"enabled\":true}]' OR body->'rules' @> '[{\"trigger\":\"due\",\"enabled\":true}]')",&[]).await?;
    for row in ids {
        let id: String = row.get(0);
        if process(app, &id, row.get(1)).await.is_err() {
            eprintln!("Workflow-Fehler auf Board {id}")
        }
    }
    Ok(())
}
async fn process(app: &App, id: &str, team: &str) -> Res<()> {
    let mut db = app.db().await?;
    let tx = db.transaction().await?;
    // Optimistic snapshot. Claim the team revision only if there really is a run.
    let Some(initial) = tx
        .query_opt("SELECT tick FROM teams WHERE id=$1 AND active", &[&team])
        .await?
    else {
        return Ok(());
    };
    let tick: i64 = initial.get(0);
    let Some(row)=tx.query_opt("SELECT project,actor,body,to_char(now() AT TIME ZONE 'Europe/Berlin','YYYY-MM-DD\"T\"HH24:MI') FROM objects b WHERE id=$1 AND kind='board' AND team_id=$2
        AND b.body->>'archived' IS DISTINCT FROM 'true'
        AND NOT EXISTS (SELECT 1 FROM objects p WHERE p.id=b.project AND p.body->>'archived'='true')",&[&id,&team]).await? else{return Ok(())};
    let project: &str = row.get(0);
    let actor: &str = row.get(1);
    let board: Value = row.get(2);
    let now: &str = row.get(3);
    let users: Vec<String> = tx
        .query(
            "SELECT id FROM accounts WHERE active AND team_id=$2 AND (scope IS NULL OR scope=$1)",
            &[&project, &team],
        )
        .await?
        .iter()
        .map(|r| r.get(0))
        .collect();
    let objects:Vec<Value>=tx.query("SELECT id,parent,pos,kind,body FROM objects WHERE team_id=$2 AND (parent=$1 OR parent IN (SELECT id FROM objects WHERE parent=$1 AND kind='column' AND team_id=$2)) ORDER BY pos,id",&[&id,&team]).await?.iter().map(|r|json!({"id":r.get::<_,String>(0),"parent":r.get::<_,String>(1),"pos":r.get::<_,i64>(2),"kind":r.get::<_,String>(3),"body":r.get::<_,Value>(4)})).collect();
    let locations: Vec<Value> = tx.query(
        "SELECT o.id,c.parent,c.id,c.body->>'done'='true' FROM objects o
         JOIN objects c ON o.parent=c.id AND c.team_id=o.team_id
         WHERE o.team_id=$3 AND o.project=$1 AND o.kind='card' AND c.parent<>$2",
         &[&project,&id,&team]
    ).await?.iter().map(|r| json!([r.get::<_,String>(0), {
        "board":r.get::<_,String>(1), "column":r.get::<_,String>(2), "done":r.get::<_,bool>(3)
    }])).collect();
    let input =
        json!({"board":board,"boardId":id,"objects":objects,"now":now,"users":users,"locations":locations})
            .to_string();
    let output = tokio::task::spawn_blocking(move || run(input))
        .await
        .map_err(|_| FAILED)?
        .map_err(|_| BAD)?;
    if output.is_empty() {
        return Ok(());
    }
    let result: Value = serde_json::from_str(&output).map_err(|_| BAD)?;
    auth::lock(&tx).await?;
    if tx
        .query_one(
            "SELECT CASE WHEN active THEN tick ELSE -1 END FROM teams WHERE id=$1",
            &[&team],
        )
        .await?
        .get::<_, i64>(0)
        != tick
    {
        return Ok(());
    }
    let rev = auth::tick(&tx, &team).await?;
    let updated = &result["board"];
    if !sync::shape("board", updated) {
        return Err(BAD);
    }
    tx.execute(
        "UPDATE objects SET body=$1,rev=$2 WHERE id=$3 AND team_id=$4",
        &[updated, &rev, &id, &team],
    )
    .await?;
    let old: std::collections::HashMap<&str, &Value> = objects
        .iter()
        .map(|v| (v["id"].as_str().unwrap(), v))
        .collect();
    for item in result["cards"].as_array().ok_or(BAD)? {
        let cid = item["id"].as_str().ok_or(BAD)?;
        let parent = item["parent"].as_str().ok_or(BAD)?;
        let pos = item["pos"].as_i64().ok_or(BAD)?;
        let body = &item["body"];
        if !sync::shape("card", body) || !old.get(parent).is_some_and(|o| o["kind"] == "column") {
            return Err(BAD);
        }
        if let Some(prior) = old.get(cid) {
            if prior["parent"] != parent || prior["body"] != *body || prior["pos"] != pos {
                tx.execute("UPDATE objects SET parent=$2,pos=$3,body=$4,rev=$5 WHERE id=$1 AND kind='card' AND project=$6 AND team_id=$7",&[&cid,&parent,&pos,body,&rev,&project,&team]).await?;
            }
        } else {
            tx.execute(
                "INSERT INTO objects(id,project,parent,kind,pos,body,rev,actor,team_id) VALUES($1,$2,$3,'card',$4,$5,$6,$7,$8)",
                &[&cid, &project, &parent, &pos, body, &rev, &actor,&team],
            )
            .await?;
        }
    }
    tx.commit().await?;
    app.changed(team);
    Ok(())
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn scheduled_completion_checks_location_of_prerequisite() {
        let board = json!({"rules":[{"id":"rule","name":"Freigabe","trigger":"schedule","enabled":true,
            "next":"2026-01-05T08:30","interval":7,"to":"open","actions":[{"kind":"move","value":"done"}]}]});
        let mut payload = json!({
            "board":board,"boardId":"home","now":"2026-01-05T08:40","users":[],
            "locations":[["prerequisite",{"board":"other","column":"review","done":false}]],
            "objects":[
                {"kind":"column","id":"open","body":{"done":false}},
                {"kind":"column","id":"done","body":{"done":true}},
                {"kind":"card","id":"task","parent":"open","body":{"title":"Veröffentlichen","depends":["prerequisite"]}}
            ]
        });
        for (kind, target, expected) in [
            ("board", "other", "done"),
            ("column", "review", "done"),
            ("board", "wrong", "open"),
            ("column", "wrong", "open"),
        ] {
            payload["objects"][2]["body"]["dependencyConditions"] =
                json!({"prerequisite":{"kind":kind,"target":target}});
            let result: Value = serde_json::from_str(&run(payload.to_string()).unwrap()).unwrap();
            assert_eq!(result["cards"][0]["parent"], expected);
            assert!(result["board"].get("id").is_none());
        }
    }
    #[test]
    fn schedule_once() {
        let k = Uuid::new_v4().to_string();
        let board = json!({"rules":[{"id":"r","name":"Montag","trigger":"schedule","enabled":true,"next":"2026-01-05T08:30","interval":7,"actions":[{"kind":"create","dest":k,"value":"Check {datum}"}]}]});
        let mut payload = json!({"board":board,"objects":[{"kind":"column","id":k,"body":{"done":false}}],"now":"2026-01-05T08:40","users":[]});
        let result: Value = serde_json::from_str(&run(payload.to_string()).unwrap()).unwrap();
        assert_eq!(result["cards"][0]["body"]["title"], "Check 2026-01-05");
        payload["board"] = result["board"].clone();
        assert!(run(payload.to_string()).unwrap().is_empty());
    }
}
