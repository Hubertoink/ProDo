use base64::{engine::general_purpose::STANDARD, Engine};
use serde_json::Value;

#[cfg(any(windows, target_os = "linux"))]
fn entry(service: &str) -> Result<keyring::Entry, String> {
    let id = providers::env_name(service).ok_or("Unbekannter Dienst")?;
    keyring::Entry::new("ProDo", id).map_err(|_| "Schlüsselverwaltung nicht verfügbar.".into())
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

#[cfg(windows)]
fn proxy_entry() -> Result<keyring::Entry, String> {
    keyring::Entry::new("ProDo", "WINDOWS_PROVIDER_PROXY")
        .map_err(|_| "Windows-Anmeldeinformationsverwaltung nicht verfügbar.".into())
}

// Keep the override local to this Windows account. Never sync it with a team.
#[tauri::command]
pub fn provider_proxy() -> Result<Option<String>, String> {
    #[cfg(windows)]
    match proxy_entry()?.get_password() {
        Ok(addr) => {
            providers::proxy_address(&addr)?;
            Ok(Some(addr))
        }
        Err(keyring::Error::NoEntry) => Ok(Some(String::new())),
        Err(_) => Err("Proxy-Einstellung konnte nicht gelesen werden.".into()),
    }
    #[cfg(not(windows))]
    Ok(None)
}

#[tauri::command]
pub fn save_provider_proxy(proxy: String) -> Result<(), String> {
    #[cfg(windows)]
    {
        if providers::proxy_address(&proxy)?.is_some() {
            proxy_entry()?.set_password(proxy.trim())
        } else {
            match proxy_entry()?.delete_credential() {
                Err(keyring::Error::NoEntry) => Ok(()),
                result => result,
            }
        }
        .map_err(|_| "Proxy-Einstellung konnte nicht gespeichert werden.".into())
    }
    #[cfg(not(windows))]
    {
        let _ = proxy;
        Err("Nur unter Windows verfügbar.".into())
    }
}

#[tauri::command]
pub async fn test_provider_access(service: String) -> Result<(), String> {
    #[cfg(windows)]
    {
        let secret = key(&service).ok_or("Bitte zuerst den Schlüssel speichern.")?;
        providers::test_access(&service, &secret, provider_proxy()?.as_deref())
            .await
            .map_err(String::from)
    }
    #[cfg(not(windows))]
    {
        let _ = service;
        Err("Nur unter Windows verfügbar.".into())
    }
}

#[tauri::command]
pub async fn test_provider_network(service: String, proxy: String) -> Result<(), String> {
    #[cfg(windows)]
    {
        providers::network_test(&service, &proxy)
            .await
            .map_err(String::from)
    }
    #[cfg(not(windows))]
    {
        let _ = (service, proxy);
        Err("Nur unter Windows verfügbar.".into())
    }
}
#[tauri::command]
pub async fn provider(service: String, input: Value) -> Result<Value, String> {
    let secret =
        key(&service).ok_or("Bitte in den Einstellungen einen API-Schlüssel hinterlegen.")?;
    providers::run_via(&service, &secret, &input, provider_proxy()?.as_deref())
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
    let proxy = provider_proxy()?;
    let (tx, rx) = oneshot::channel();
    REQUESTS
        .lock()
        .map_err(|_| "Anfrage fehlgeschlagen")?
        .insert(id.clone(), tx);
    let result = tokio::select! {
    _=rx=>Err("Abgebrochen".into()),
    r=providers::stream_via(&secret,&input,|text|{let _=updates.send(text);},proxy.as_deref())=>r.map_err(String::from),
    };
    stop_ai(id);
    result
}
