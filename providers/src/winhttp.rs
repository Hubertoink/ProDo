//! Windows desktop only. Keep the OS proxy/PAC, authentication and certificate policies.
//! Synchronous handles stay on one blocking worker. The bounded body keeps SSE streaming.
use super::{Result, NET};
use reqwest::{Body, Request, Response};
use std::{
    ffi::c_void,
    ptr::{null, null_mut},
    time::{Duration, Instant},
};
use tokio::sync::{mpsc, oneshot};
use tokio_stream::wrappers::ReceiverStream;
use windows_sys::Win32::Networking::WinHttp::*;

const TIMEOUT: &str = "Zeitüberschreitung. Bitte Netzwerk und Proxy prüfen.";
const INVALID: &str = "Bitte den HTTP-Proxy der IT ohne Anmeldedaten oder Pfad eintragen, z. B. http://proxy.example.org:8080.";

pub fn proxy_address(value: &str) -> Result<Option<String>> {
    let value = value.trim();
    if value.is_empty() {
        return Ok(None);
    }
    let addr = value.strip_prefix("http://").ok_or(INVALID)?;
    let (host, port) = addr.rsplit_once(':').ok_or(INVALID)?;
    if addr.len() > 260
        || host.is_empty()
        || host.split('.').any(|label| {
            label.is_empty()
                || label.len() > 63
                || !label
                    .bytes()
                    .all(|c| c.is_ascii_alphanumeric() || c == b'-' || c == b'_')
        })
        || !port.bytes().all(|c| c.is_ascii_digit())
        || port.parse::<u16>().unwrap_or_default() == 0
    {
        return Err(INVALID);
    }
    Ok(Some(addr.to_owned()))
}

fn last_error() -> &'static str {
    match std::io::Error::last_os_error().raw_os_error().unwrap_or_default() as u32 {
        ERROR_WINHTTP_TIMEOUT => TIMEOUT,
        ERROR_WINHTTP_NAME_NOT_RESOLVED => "Servername nicht auflösbar. DNS und Proxy prüfen.",
        ERROR_WINHTTP_LOGIN_FAILURE => super::AUTH,
        ERROR_WINHTTP_SECURE_FAILURE | ERROR_WINHTTP_SECURE_FAILURE_PROXY |
        ERROR_WINHTTP_SECURE_CHANNEL_ERROR | ERROR_WINHTTP_SECURE_INVALID_CA |
        ERROR_WINHTTP_SECURE_CERT_DATE_INVALID | ERROR_WINHTTP_SECURE_CERT_CN_INVALID |
        ERROR_WINHTTP_SECURE_INVALID_CERT | ERROR_WINHTTP_SECURE_CERT_REVOKED |
        ERROR_WINHTTP_SECURE_CERT_REV_FAILED | ERROR_WINHTTP_SECURE_CERT_WRONG_USAGE =>
            "TLS-Zertifikat konnte nicht geprüft werden. Bitte die IT um Prüfung der Zertifikatskette bitten.",
        ERROR_WINHTTP_AUTODETECTION_FAILED | ERROR_WINHTTP_AUTO_PROXY_SERVICE_ERROR |
        ERROR_WINHTTP_BAD_AUTO_PROXY_SCRIPT | ERROR_WINHTTP_UNABLE_TO_DOWNLOAD_SCRIPT =>
            "Automatische Proxy-Konfiguration fehlgeschlagen. Bitte die IT um Prüfung der PAC-Einstellungen bitten.",
        _ => "Keine Verbindung. Windows-Proxy und Netzwerkfreigabe prüfen.",
    }
}
fn check(ok: i32) -> Result<()> {
    if ok == 0 {
        Err(last_error())
    } else {
        Ok(())
    }
}
struct Handle(*mut c_void);
impl Handle {
    fn new(raw: *mut c_void) -> Result<Self> {
        if raw.is_null() {
            Err(last_error())
        } else {
            Ok(Self(raw))
        }
    }
}
impl Drop for Handle {
    fn drop(&mut self) {
        // Each successful WinHttpOpen* or Connect transfers exactly one handle to us.
        unsafe {
            WinHttpCloseHandle(self.0);
        }
    }
}
fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain([0]).collect()
}

type ResponseMeta = (u16, Option<String>);

fn transfer(
    req: Request,
    proxy: Option<String>,
    deadline: Instant,
    meta: &mut Option<oneshot::Sender<Result<ResponseMeta>>>,
    data: mpsc::Sender<std::io::Result<Vec<u8>>>,
) -> Result<()> {
    let url = req.url();
    let host = wide(url.host_str().ok_or(NET)?);
    let path = wide(&match url.query() {
        Some(q) => format!("{}?{q}", url.path()),
        None => url.path().to_owned(),
    });
    let method = wide(req.method().as_str());
    let mut headers = String::new();
    for (name, value) in req.headers() {
        headers.push_str(name.as_str());
        headers.push_str(": ");
        headers.push_str(value.to_str().map_err(|_| "Ungültiger API-Schlüssel.")?);
        headers.push_str("\r\n");
    }
    let headers = wide(&headers);
    let body = match req.body() {
        Some(b) => b.as_bytes().ok_or(NET)?,
        None => &[],
    };
    let size = u32::try_from(body.len()).map_err(|_| NET)?;
    let proxy = proxy.as_deref().map(wide);
    let mode = if proxy.is_some() {
        WINHTTP_ACCESS_TYPE_NAMED_PROXY
    } else {
        WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY
    };
    let millis = deadline
        .saturating_duration_since(Instant::now())
        .as_millis()
        .clamp(1, 240000) as i32;
    // All buffers stay alive until their synchronous calls return. SendRequest also
    // needs the POST body through ReceiveResponse. Handles drop in reverse order.
    unsafe {
        let session = Handle::new(WinHttpOpen(
            wide("ProDo").as_ptr(),
            mode,
            proxy.as_ref().map_or(null(), |v| v.as_ptr()),
            null(),
            0,
        ))?;
        check(WinHttpSetTimeouts(
            session.0,
            millis.min(15000),
            millis.min(20000),
            millis.min(30000),
            millis,
        ))?;
        let conn = Handle::new(WinHttpConnect(session.0, host.as_ptr(), 443, 0))?;
        let request = Handle::new(WinHttpOpenRequest(
            conn.0,
            method.as_ptr(),
            path.as_ptr(),
            null(),
            null(),
            null(),
            WINHTTP_FLAG_SECURE | WINHTTP_FLAG_ESCAPE_DISABLE,
        ))?;
        let disable = WINHTTP_DISABLE_REDIRECTS | WINHTTP_DISABLE_COOKIES;
        check(WinHttpSetOption(
            request.0,
            WINHTTP_OPTION_DISABLE_FEATURE,
            (&disable as *const u32).cast(),
            4,
        ))?;
        if meta.as_ref().is_none_or(|tx| tx.is_closed()) || Instant::now() >= deadline {
            return Err(TIMEOUT);
        }
        check(WinHttpSendRequest(
            request.0,
            headers.as_ptr(),
            (headers.len() - 1) as u32,
            if size == 0 {
                null()
            } else {
                body.as_ptr().cast()
            },
            size,
            size,
            0,
        ))?;
        check(WinHttpReceiveResponse(request.0, null_mut()))?;
        let mut status = 0u32;
        let mut len = 4u32;
        check(WinHttpQueryHeaders(
            request.0,
            WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER,
            null(),
            (&mut status as *mut u32).cast(),
            &mut len,
            null_mut(),
        ))?;
        // Keep redirects disabled. Expose only Canva's short-link destination for validation.
        let location = if (300..400).contains(&status) && super::is_canva_shortlink(url) {
            let mut buffer = vec![0u16; 8193];
            let mut size = (buffer.len() * 2) as u32;
            check(WinHttpQueryHeaders(
                request.0,
                WINHTTP_QUERY_LOCATION,
                null(),
                buffer.as_mut_ptr().cast(),
                &mut size,
                null_mut(),
            ))?;
            Some(String::from_utf16(&buffer[..size as usize / 2]).map_err(|_| NET)?)
        } else {
            None
        };
        if meta
            .take()
            .ok_or(NET)?
            .send(Ok((status as u16, location)))
            .is_err()
        {
            return Ok(());
        }
        let mut buf = [0u8; 16384];
        while !data.is_closed() {
            let mut n = 0u32;
            if Instant::now() >= deadline
                || WinHttpReadData(request.0, buf.as_mut_ptr().cast(), buf.len() as u32, &mut n)
                    == 0
            {
                let _ = data.blocking_send(Err(std::io::Error::other(NET)));
                break;
            }
            if n == 0 || data.blocking_send(Ok(buf[..n as usize].to_vec())).is_err() {
                break;
            }
        }
    }
    Ok(())
}

pub async fn send(req: Request, proxy: Option<&str>, timeout: Duration) -> Result<Response> {
    let proxy = proxy_address(proxy.unwrap_or_default())?;
    let (tx, rx) = oneshot::channel();
    let (body, stream) = mpsc::channel(4);
    let deadline = Instant::now() + timeout;
    tokio::task::spawn_blocking(move || {
        let mut meta = Some(tx);
        if let Err(e) = transfer(req, proxy, deadline, &mut meta, body) {
            if let Some(tx) = meta {
                let _ = tx.send(Err(e));
            }
        }
    });
    let (status, location) = tokio::time::timeout(timeout, rx)
        .await
        .map_err(|_| TIMEOUT)?
        .map_err(|_| NET)??;
    let mut builder = http::Response::builder().status(status);
    if let Some(location) = location {
        builder = builder.header(http::header::LOCATION, location);
    }
    let response = builder
        .body(Body::wrap_stream(ReceiverStream::new(stream)))
        .map_err(|_| NET)?;
    Ok(response.into())
}
