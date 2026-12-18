use base64::{engine::general_purpose::STANDARD, Engine};
use serde_json::Value;

#[cfg(any(windows, target_os = "linux"))]
fn entry(service: &str) -> Result<keyring::Entry, String> {
    let id = providers::env_name(service).ok_or("Unbekannter Dienst")?;
    keyring::Entry::new("ProDo", id)
        .map_err(|_| "Schlüsselverwaltung nicht verfügbar.".into())
}
fn key(service: &str) -> Option<String> {
    #[cfg(any(windows, target_os = "linux"))]
    if let Some(key) = entry(service).ok().and_then(|v| v.get_password().ok()) {
        return Some(key);
    }
    std::env::var(providers::env_name(service)?)
        .ok()
        .filter(|s| !s.trim().is_empty())
}
#[tauri::command]
pub fn set_key(service: String, value: String) -> Result<(), String> {
    #[cfg(any(windows, target_os = "linux"))]
    {
        let item = entry(&service)?;
        let result = if value.trim().is_empty() {
            item.delete_credential()
        } else {
            item.set_password(value.trim())
        };
        result.map_err(|_| "Schlüssel konnte nicht geändert werden. Prüfe, ob die Schlüsselverwaltung entsperrt ist.".into())
    }
    #[cfg(not(any(windows, target_os = "linux")))]
    {
        let _ = (service, value);
        Err("Bitte die Umgebungsvariable verwenden.".into())
    }
}
#[tauri::command]
pub fn has_key(service: String) -> bool {
    key(&service).is_some()
}
#[tauri::command]
pub async fn provider(service: String, input: Value) -> Result<Value, String> {
    let secret =
        key(&service).ok_or("Bitte in den Einstellungen einen API-Schlüssel hinterlegen.")?;
    providers::run(&service, &secret, &input)
        .await
        .map_err(String::from)
}
#[tauri::command]
pub async fn save_as(name: String, encoded: String) -> Result<bool, String> {
    let file = std::path::Path::new(&name)
        .file_name()
        .and_then(|s| s.to_str())
        .ok_or("Ungültiger Dateiname")?;
    if file.contains(['\\', '/', ':']) || file.chars().any(|c| c.is_control()) {
        return Err("Ungültiger Dateiname".into());
    }
    let bytes = STANDARD.decode(encoded).map_err(|_| "Datei fehlerhaft")?;
    let Some(handle) = rfd::AsyncFileDialog::new()
        .set_file_name(file)
        .save_file()
        .await
    else {
        return Ok(false);
    };
    handle
        .write(&bytes)
        .await
        .map_err(|_| "Speichern fehlgeschlagen")?;
    Ok(true)
}
use std::collections::HashMap;
use std::sync::{LazyLock, Mutex};
use tokio::sync::oneshot;
static REQUESTS: LazyLock<Mutex<HashMap<String, oneshot::Sender<()>>>> =
    LazyLock::new(Default::default);
#[tauri::command]
pub fn ai_model() -> String {
    providers::model()
}
#[tauri::command]
pub fn stop_ai(id: String) {
    if let Ok(mut map) = REQUESTS.lock() {
        if let Some(tx) = map.remove(&id) {
            let _ = tx.send(());
        }
    }
}
#[tauri::command]
pub async fn ai_stream(
    id: String,
    input: Value,
    updates: tauri::ipc::Channel<String>,
) -> Result<Value, String> {
    let secret = key("openai").ok_or("Bitte einen API-Key hinterlegen.")?;
    let (tx, rx) = oneshot::channel();
    REQUESTS
        .lock()
        .map_err(|_| "Anfrage fehlgeschlagen")?
        .insert(id.clone(), tx);
    let result = tokio::select! {
    _=rx=>Err("Abgebrochen".into()),
    r=providers::stream(&secret,&input,|text|{let _=updates.send(text);})=>r.map_err(String::from),
    };
    stop_ai(id);
    result
}
