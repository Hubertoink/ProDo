#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use rusqlite::Connection;
use std::sync::Mutex;
use tauri::{Manager, State};

#[cfg(not(feature = "smoke"))]
mod desktop;
mod store;
#[cfg(not(feature = "smoke"))]
mod updates;
type Database = Mutex<Connection>;

#[tauri::command]
fn read_workspace(db: State<'_, Database>) -> Result<store::Snapshot, String> {
    let conn = db.lock().map_err(|_| "Datenbank gesperrt")?;
    store::read(&conn).map_err(|e| e.to_string())
}

#[tauri::command]
fn write_workspace(db: State<'_, Database>, revision: i64, data: String) -> Result<i64, String> {
    let mut conn = db.lock().map_err(|_| "Datenbank gesperrt")?;
    store::write(&mut conn, revision, &data).map_err(|e| e.to_string())
}

#[cfg(feature = "smoke")]
#[tauri::command]
fn check_result(report: String) {
    std::fs::write("target/native-check.log", &report).unwrap();
    std::process::exit(if report.starts_with("OK") { 0 } else { 1 });
}

fn main() {
    #[allow(unused_mut)]
    let mut context = tauri::generate_context!();
    let builder = tauri::Builder::default();
    #[cfg(feature = "smoke")]
    let builder = {
        context.config_mut().app.windows[0].visible = false;
        std::thread::spawn(|| {
            std::thread::sleep(std::time::Duration::from_secs(30));
            check_result("Timeout".into());
        });
        builder
            .on_page_load(|webview, payload| {
                if matches!(payload.event(), tauri::webview::PageLoadEvent::Finished) {
                    webview.eval(include_str!("../tests/native.js")).unwrap();
                }
            })
            .invoke_handler(tauri::generate_handler![
                read_workspace,
                write_workspace,
                check_result
            ])
    };
    #[cfg(not(feature = "smoke"))]
    let builder = builder
        .plugin(tauri_plugin_updater::Builder::new().build())
        .invoke_handler(tauri::generate_handler![
            updates::check_update,
            updates::install_update,
            read_workspace,
            write_workspace,
            desktop::set_key,
            desktop::has_key,
            desktop::team_session,
            desktop::provider_proxy,
            desktop::save_provider_proxy,
            desktop::test_provider_network,
            desktop::test_provider_access,
            desktop::open_canva,
            desktop::open_impacto,
            desktop::canva_preview,
            desktop::provider,
            desktop::ai_model,
            desktop::ai_stream,
            desktop::stop_ai,
            desktop::save_as
        ]);
    builder
        .setup(|app| {
            if cfg!(feature = "isolated-preview") && app.config().identifier != "studio.prodo.canvatest" {
                return Err("Für die Testversion ist ein separater Datenordner erforderlich.".into());
            }
            #[cfg(feature = "smoke")]
            let db = Connection::open_in_memory()?;
            #[cfg(not(feature = "smoke"))]
            let db = {
                let dir = app.path().app_local_data_dir()?;
                std::fs::create_dir_all(&dir)?;
                Connection::open(dir.join("prodo.sqlite3"))?
            };
            store::prepare(&db)?;
            app.manage(Mutex::new(db));
            Ok(())
        })
        .run(context)
        .expect("ProDo konnte nicht starten");
}
