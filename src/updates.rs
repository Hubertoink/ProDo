use serde_json::{json, Value};
use std::time::{Duration, Instant};
use tauri::{ipc::Channel, AppHandle};
use tauri_plugin_updater::{Update, UpdaterExt};

const UNAVAILABLE: &str =
    "GitHub ist gerade nicht erreichbar. Prüfe deine Verbindung und versuche es erneut.";
const INVALID: &str = "Die Update-Daten passen nicht zu dieser Installation.";
static INSTALL: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

fn platform(app: &AppHandle) -> &'static str {
    #[cfg(target_os = "linux")]
    {
        use tauri::Manager;
        if app.env().appimage.is_some() {
            return "appimage";
        }
        // Never replace a package manager's executable, even when run as root.
        "arch"
    }
    #[cfg(not(target_os = "linux"))]
    {
        let _ = app;
        if std::env::current_exe()
            .ok()
            .and_then(|p| p.parent().map(|dir| dir.join("Uninstall.exe").exists()))
            .unwrap_or(false)
        {
            "windows"
        } else {
            "portable"
        }
    }
}

fn approved(version: &str, url: &str) -> bool {
    let parts: Vec<_> = version.split('.').collect();
    if parts.len() != 3
        || parts
            .iter()
            .any(|s| s.is_empty() || !s.bytes().all(|c| c.is_ascii_digit()))
    {
        return false;
    }
    let file = if cfg!(target_os = "linux") {
        "x86_64.AppImage"
    } else {
        "Setup-x64.exe"
    };
    url == format!(
        "https://github.com/Hubertoink/ProDo/releases/download/v{version}/ProDo-{version}-{file}"
    )
}

async fn latest(app: &AppHandle) -> Result<Option<Update>, String> {
    let client = app
        .updater_builder()
        .timeout(Duration::from_secs(15))
        .build()
        .map_err(|_| INVALID)?;
    let result = client.check().await.map_err(|_| UNAVAILABLE)?;
    if let Some(update) = &result {
        if !approved(&update.version, update.download_url.as_str()) || update.signature.is_empty() {
            return Err(INVALID.into());
        }
    }
    Ok(result)
}

#[tauri::command]
pub async fn check_update(app: AppHandle) -> Result<Value, String> {
    let release = latest(&app).await?.map(|update| {
        json!({
            "version":update.version,
            "notes":update.body.unwrap_or_default().chars().take(2400).collect::<String>()
        })
    });
    Ok(json!({"platform":platform(&app),"release":release}))
}

#[tauri::command]
pub async fn install_update(
    app: AppHandle,
    version: String,
    progress: Channel<Value>,
) -> Result<(), String> {
    let _guard = INSTALL
        .try_lock()
        .map_err(|_| "Ein Update läuft bereits.")?;
    if platform(&app) == "arch" {
        return Err("Bitte über pacman aktualisieren.".into());
    }
    // Never accept a URL, a signing key or installer arguments from the webview.
    let mut update = latest(&app)
        .await?
        .filter(|u| u.version == version)
        .ok_or("Das verfügbare Update hat sich geändert. Bitte erneut prüfen.")?;
    update.timeout = Some(Duration::from_secs(300));
    let mut received = 0u64;
    let mut last = Instant::now();
    let bytes = update
        .download(
            |chunk, total| {
                received += chunk as u64;
                if last.elapsed() >= Duration::from_millis(80) || Some(received) == total {
                    last = Instant::now();
                    let _ = progress.send(json!({"received":received,"total":total}));
                }
            },
            || {
                let _ = progress.send(json!({"phase":"verify"}));
            },
        )
        .await
        .map_err(|_| {
            "Download oder Signaturprüfung fehlgeschlagen. Es wurde nichts installiert."
        })?;
    let _ = progress.send(json!({"phase":"install"}));
    update
        .install(bytes)
        .map_err(|_| "Installation fehlgeschlagen. Prüfe Schreibrechte und Speicherplatz.")?;
    #[cfg(target_os = "linux")]
    app.request_restart();
    Ok(())
}

#[cfg(test)]
mod tests {
    #[test]
    fn release_paths_are_fixed() {
        let name = if cfg!(target_os = "linux") {
            "x86_64.AppImage"
        } else {
            "Setup-x64.exe"
        };
        let expected = format!(
            "https://github.com/Hubertoink/ProDo/releases/download/v1.6.1/ProDo-1.6.1-{name}"
        );
        assert!(super::approved("1.6.1", &expected));
        assert!(!super::approved("1.6.2", &expected));
        assert!(!super::approved(
            "1.6.1",
            &expected.replace("Hubertoink", "other")
        ));
        assert!(!super::approved("1.6.1", &(expected + "?other")));
        assert!(!super::approved("1.6.1-beta.1", ""));
    }
}
