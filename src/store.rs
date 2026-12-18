//! Atomic SQLite snapshot of local data, offline team cache and merge base.
use rusqlite::{params, Connection, Result};
use serde::Serialize;

#[derive(Debug, Serialize)]
pub struct Snapshot {
    revision: i64,
    data: Option<String>,
}

pub fn prepare(conn: &Connection) -> Result<()> {
    conn.execute_batch(
        "PRAGMA journal_mode=WAL;
         CREATE TABLE IF NOT EXISTS workspace (
           id INTEGER PRIMARY KEY CHECK(id=1),
           revision INTEGER NOT NULL,
           data TEXT CHECK(data IS NULL OR (json_valid(data) AND json_type(data)='object'))
         );
         INSERT OR IGNORE INTO workspace VALUES(1,0,NULL);",
    )
}

pub fn read(conn: &Connection) -> Result<Snapshot> {
    conn.query_row(
        "SELECT revision, data FROM workspace WHERE id=1",
        [],
        |row| {
            Ok(Snapshot {
                revision: row.get(0)?,
                data: row.get(1)?,
            })
        },
    )
}

// A second instance cannot silently overwrite a newer revision.
pub fn write(conn: &mut Connection, revision: i64, data: &str) -> Result<i64> {
    conn.query_row(
        "UPDATE workspace SET revision=revision+1, data=?1
         WHERE id=1 AND revision=?2 RETURNING revision",
        params![data, revision],
        |row| row.get(0),
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn new_workspace_and_revision_guard() -> Result<()> {
        let mut db = Connection::open_in_memory()?;
        prepare(&db)?;
        assert!(read(&db)?.data.is_none());
        assert_eq!(write(&mut db, 0, r#"{"name":"Fälligkeit"}"#)?, 1);
        assert!(write(&mut db, 0, "{}").is_err());
        assert!(write(&mut db, 1, "bad").is_err());
        assert!(write(&mut db, 1, "[]").is_err());
        prepare(&db)?;
        let saved = read(&db)?;
        assert_eq!(saved.revision, 1);
        assert_eq!(saved.data.as_deref(), Some(r#"{"name":"Fälligkeit"}"#));
        Ok(())
    }
}
