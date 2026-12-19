use base64::{engine::general_purpose::STANDARD, Engine};
use reqwest::{Client, Response};
use serde_json::{json, Value};
use std::time::Duration;
#[cfg(windows)]
mod winhttp;
#[cfg(windows)]
pub use winhttp::proxy_address;
type Result<T> = std::result::Result<T, &'static str>;
const NET: &str = "Dienst nicht erreichbar. Bitte Verbindung prüfen.";
const FORMAT: &str = "Die Antwort des Dienstes ist ungültig.";
const AUTH: &str =
    "Proxy-Anmeldung erforderlich (HTTP 407). Windows-Anmeldung und Freigabe prüfen.";
const FILTER: &str = "Unerwartete Antwort. Bitte Anmeldeseite oder Netzwerkfilter prüfen.";
const BLOCKED: &str = "Zugriff verweigert (HTTP 403). Berechtigung und Netzwerkfreigabe prüfen.";

async fn send(
    request: reqwest::RequestBuilder,
    proxy: Option<&str>,
    seconds: u64,
) -> Result<Response> {
    let response = transport(request, proxy, seconds).await?;
    match response.status().as_u16() {
        407 => Err(AUTH),
        403 => Err(BLOCKED),
        300..=399 => Err(FILTER),
        _ => Ok(response),
    }
}
async fn transport(
    request: reqwest::RequestBuilder,
    proxy: Option<&str>,
    seconds: u64,
) -> Result<Response> {
    let timeout = Duration::from_secs(seconds);
    #[cfg(windows)]
    let response = winhttp::send(
        request
            .build()
            .map_err(|_| "Ungültige Anfrage oder API-Schlüssel.")?,
        proxy,
        timeout,
    )
    .await?;
    #[cfg(not(windows))]
    let response = {
        let _ = proxy;
        request.timeout(timeout).send().await.map_err(|_| NET)?
    };
    Ok(response)
}
fn canva_code(value: &str) -> bool {
    (1..=128).contains(&value.len())
        && value
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'-' | b'_'))
}

// The short token is not a design ID.
pub fn is_canva_shortlink(url: &reqwest::Url) -> bool {
    let path = url.path().strip_prefix('/').unwrap_or_default();
    url.scheme() == "https"
        && url.host_str() == Some("canva.link")
        && url.username().is_empty()
        && url.password().is_none()
        && url.port().is_none()
        && url.as_str().len() <= 2048
        && canva_code(path.strip_suffix('/').unwrap_or(path))
}

fn preview_path(url: &reqwest::Url) -> Result<(&str, String)> {
    let parts: Vec<_> = url.path().trim_matches('/').split('/').collect();
    if url.as_str().len() > 8192
        || url.scheme() != "https"
        || !matches!(url.host_str(), Some("www.canva.com" | "canva.com"))
        || url.port().is_some()
        || !url.username().is_empty()
        || url.password().is_some()
        || !(2..=4).contains(&parts.len())
        || parts[0] != "design"
        || !parts.iter().skip(1).all(|p| canva_code(p))
    {
        return Err(FORMAT);
    }
    let id = parts[1];
    let mut public = format!("https://www.canva.com/design/{id}");
    if let Some(key) = parts
        .get(2)
        .filter(|k| !matches!(**k, "edit" | "view" | "watch"))
    {
        public.push('/');
        public.push_str(key);
    }
    public.push_str("/view");
    Ok((id, public))
}

// Only contact fixed Canva endpoints. Inspect one redirect without following it.
// Neither the resolved share URL nor its tracking parameters are returned to ProDo.
pub async fn canva_preview(link: &str, proxy: Option<&str>) -> Result<String> {
    if link.len() > 2048 {
        return Err(FORMAT);
    }
    let mut url = reqwest::Url::parse(link).map_err(|_| FORMAT)?;
    let http = Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|_| NET)?;
    if is_canva_shortlink(&url) {
        let token = url.path().trim_matches('/');
        let request = http.get(format!("https://canva.link/{token}"));
        let reply = transport(request, proxy, 5).await?;
        if !matches!(reply.status().as_u16(), 301 | 302 | 303 | 307 | 308) {
            return Err(FORMAT);
        }
        let location = reply
            .headers()
            .get(reqwest::header::LOCATION)
            .and_then(|v| v.to_str().ok())
            .ok_or(FORMAT)?;
        url = reqwest::Url::parse(location).map_err(|_| FORMAT)?;
    }
    let (id, public) = preview_path(&url)?;
    let request = http
        .get("https://api.canva.com/_spi/presentation/_oembed")
        .query(&[("url", public)]);
    let data = parse(send(request, proxy, 8).await?).await?;
    let thumb = data["thumbnail_url"].as_str().ok_or(FORMAT)?;
    if thumb.starts_with(&format!("https://www.canva.com/design/{id}/screen?"))
        || thumb.starts_with("https://document-export.canva.com/")
    {
        Ok(thumb.to_owned())
    } else {
        Err(FORMAT)
    }
}

pub fn env_name(service: &str) -> Option<&'static str> {
    match service {
        "openai" => Some("OPENAI_API_KEY"),
        "pexels" => Some("PEXELS_API_KEY"),
        "pexafy" => Some("PEXAFY_API_KEY"),
        _ => None,
    }
}
async fn parse(reply: Response) -> Result<Value> {
    match reply.status().as_u16() {
        200..=299 => reply.json().await.map_err(|_| FORMAT),
        401 => Err("API-Schlüssel oder Berechtigung prüfen."),
        429 => Err("Anfragelimit oder Guthaben erschöpft."),
        _ => Err("Der Dienst konnte die Anfrage nicht ausführen. Modell und Eingabe prüfen."),
    }
}
pub async fn run(service: &str, key: &str, input: &Value) -> Result<Value> {
    run_via(service, key, input, None).await
}
pub async fn run_via(
    service: &str,
    key: &str,
    input: &Value,
    proxy: Option<&str>,
) -> Result<Value> {
    if key.trim().is_empty() {
        return Err("Bitte zuerst den API-Schlüssel hinterlegen.");
    }
    let client = Client::builder()
        .timeout(Duration::from_secs(60))
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|_| NET)?;
    match service {
        "pexels" | "pexafy" => photos(&client, service, key, input, proxy).await,
        "openai" => stream_via(key, input, |_| {}, proxy).await,
        _ => Err("Unbekannter Dienst."),
    }
}
pub fn model() -> String {
    std::env::var("PRODO_MODEL")
        .ok()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| "gpt-6.3-astra".into())
}
fn object(properties: Value) -> Value {
    let required = properties
        .as_object()
        .unwrap()
        .keys()
        .cloned()
        .collect::<Vec<_>>();
    json!({"type":"object","properties":properties,"required":required,"additionalProperties":false})
}
fn kind(values: &str) -> Value {
    json!({"type":"string","enum":values.split('|').collect::<Vec<_>>()})
}
fn request(input: &Value) -> Value {
    let s = json!({"type":"string"});
    let n = json!({"type":"integer"});
    let items = json!({"type":"array","items":s});
    let column = object(json!({"ref":s,"title":s,"done":{"type":"boolean"}}));
    let step = object(
        json!({"kind":kind("assign|label|due|workdays|item|move|create|archive|sort"),"value":s,"dest":s,"owner":s}),
    );
    let types = vec![
        object(json!({"kind":kind("project"),"ref":s,"title":s})),
        object(
            json!({"kind":kind("board"),"ref":s,"project":s,"title":s,"layout":kind("kanban|todo"),"columns":{"type":"array","items":column}}),
        ),
        object(
            json!({"kind":kind("column"),"ref":s,"board":s,"title":s,"done":{"type":"boolean"}}),
        ),
        object(
            json!({"kind":kind("create"),"ref":s,"column":s,"title":s,"description":s,"due":s,"who":items,"label":s,"items":items}),
        ),
        object(json!({"kind":kind("move"),"card":s,"column":s})),
        object(json!({"kind":kind("rename"),"card":s,"title":s})),
        object(json!({"kind":kind("archive"),"card":s})),
        object(
            json!({"kind":kind("edit"),"card":s,"field":kind("description|result|due|label|assign|unassign|item|depends"),"value":s}),
        ),
        object(json!({"kind":kind("sort"),"column":s})),
        object(json!({"kind":kind("order"),"column":s,"position":n})),
        object(
            json!({"kind":kind("workflow"),"rule":s,"board":s,"title":s,"trigger":kind("enter|created|moved|updated|completed|checked|schedule|due|button|bulk"),"to":s,"condition":kind("|open|done|unassigned|late|undated"),"label":s,"person":s,"interval":n,"next":s,"offset":n,"time":s,"steps":{"type":"array","items":step}}),
        ),
    ];
    let spec = object(json!({"summary":s,"actions":{"type":"array","items":{"anyOf":types}}}));
    let id = model();
    let effort = if input["effort"] == "high" {
        "high"
    } else {
        "medium"
    };
    let mut body = json!({
    "model":id,"store":false,"instructions":include_str!("instructions.txt"),"input":input.to_string(),
    "tools":[{"type":"function","name":"propose","description":"Strukturierter ProDo-Entwurf mit abhängigen Projekt-, Board-, Aufgaben- und Workflow-Werkzeugen. Erst nach Freigabe wirksam.","strict":true,"parameters":spec}],
    "tool_choice":{"type":"function","name":"propose"},"parallel_tool_calls":false
    });
    if id.starts_with("gpt-6") || id.starts_with("gpt-5") {
        body["reasoning"] = json!({"effort":effort});
    }
    body
}
fn decode(arguments: &str) -> Result<Value> {
    let v: Value = serde_json::from_str(arguments).map_err(|_| FORMAT)?;
    if !v["summary"].is_string() || !v["actions"].as_array().is_some_and(|x| x.len() <= 150) {
        return Err(FORMAT);
    }
    Ok(v)
}
fn extract(reply: &Value) -> Result<Value> {
    let call = reply["output"]
        .as_array()
        .and_then(|a| {
            a.iter()
                .find(|c| c["type"] == "function_call" && c["name"] == "propose")
        })
        .ok_or(FORMAT)?;
    decode(call["arguments"].as_str().ok_or(FORMAT)?)
}
// Return only the user-facing summary. Partial tool arguments are never executable.
fn preview(text: &str) -> Option<String> {
    let first = text
        .trim_start()
        .strip_prefix('{')?
        .trim_start()
        .strip_prefix("\"summary\"")?
        .trim_start()
        .strip_prefix(':')?
        .trim_start();
    if !first.starts_with('"') {
        return None;
    }
    let mut escaped = false;
    for (i, c) in first.char_indices().skip(1) {
        if !escaped && c == '"' {
            return serde_json::from_str(&first[..=i]).ok();
        }
        escaped = !escaped && c == '\\';
    }
    serde_json::from_str(&format!("{first}\"")).ok()
}
pub async fn stream(key: &str, input: &Value, emit: impl FnMut(String)) -> Result<Value> {
    stream_via(key, input, emit, None).await
}
pub async fn stream_via(
    key: &str,
    input: &Value,
    mut emit: impl FnMut(String),
    proxy: Option<&str>,
) -> Result<Value> {
    if key.trim().is_empty() {
        return Err("API-Key fehlt.");
    }
    if input.to_string().len() > 215000 || !input["prompt"].is_string() {
        return Err("Auftrag oder Kontext zu groß. Bitte ein einzelnes Board wählen oder einen neuen Chat starten.");
    }
    let mut body = request(input);
    body["stream"] = json!(true);
    let client = Client::builder()
        .timeout(Duration::from_secs(240))
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|_| NET)?;
    let mut response = send(
        client
            .post("https://api.openai.com/v1/responses")
            .bearer_auth(key)
            .json(&body),
        proxy,
        240,
    )
    .await?;
    if !response.status().is_success() {
        return parse(response).await;
    }
    let mut buf = Vec::new();
    let mut args = String::new();
    let mut last = 0;
    while let Some(bytes) = response.chunk().await.map_err(|_| NET)? {
        buf.extend_from_slice(&bytes);
        if buf.len() > 4_000_000 || args.len() > 1_000_000 {
            return Err(FORMAT);
        }
        let mut start = 0;
        for i in 0..buf.len() {
            if buf[i] != b'\n' {
                continue;
            }
            let line = std::str::from_utf8(&buf[start..i])
                .map_err(|_| FORMAT)?
                .trim();
            start = i + 1;
            let Some(json) = line.strip_prefix("data:") else {
                continue;
            };
            if json.trim() == "[DONE]" {
                continue;
            }
            let event: Value = serde_json::from_str(json.trim()).map_err(|_| FORMAT)?;
            match event["type"].as_str() {
                Some("response.function_call_arguments.delta") => {
                    args.push_str(event["delta"].as_str().ok_or(FORMAT)?);
                    if let Some(text) = preview(&args) {
                        if text.len() > last {
                            last = text.len();
                            emit(text)
                        }
                    }
                }
                Some("response.completed") => return extract(&event["response"]),
                Some("response.failed" | "response.incomplete" | "error") => {
                    return Err(
                        "Anfrage nicht vollständig. Auftrag verkleinern oder Modellzugang prüfen.",
                    )
                }
                _ => {}
            }
        }
        buf.drain(..start);
    }
    Err(NET)
}
fn photo_request(client: &Client, service: &str, key: &str, q: &str) -> reqwest::RequestBuilder {
    if service == "pexafy" {
        client
            .get("https://api.pexafy.com/api/v1/search/photos")
            .header("x-api-key", key)
            .query(&[
                ("q", q),
                ("source", "Pexels"),
                ("orientation", "landscape"),
                ("per_page", "6"),
            ])
    } else {
        client
            .get("https://api.pexels.com/v1/search")
            .header("Authorization", key)
            .query(&[
                ("query", q),
                ("orientation", "landscape"),
                ("per_page", "6"),
                ("locale", "de-DE"),
            ])
    }
}
// Only load files from Pexels' image host, even when a search index supplies the URL.
// Keys belong on the search request only. The client also disables redirects.
fn photo_fields<'a>(service: &str, photo: &'a Value) -> Option<(&'a str, &'a str, &'a str)> {
    let (src, by, page) = if service == "pexafy" {
        if !photo["source"].as_str()?.eq_ignore_ascii_case("Pexels") {
            return None;
        }
        (
            photo["urls"]["regular"]
                .as_str()
                .or_else(|| photo["urls"]["small"].as_str())?,
            photo["photographer_full_name"]
                .as_str()
                .or_else(|| photo["photographer_username"].as_str()),
            photo["source_image_url"].as_str(),
        )
    } else {
        (
            photo["src"]["large"].as_str()?,
            photo["photographer"].as_str(),
            photo["url"].as_str(),
        )
    };
    if !src.starts_with("https://images.pexels.com/") {
        return None;
    }
    Some((
        src,
        by.filter(|s| !s.trim().is_empty()).unwrap_or("Unbekannt"),
        page.filter(|s| s.starts_with("https://www.pexels.com/"))
            .unwrap_or("https://www.pexels.com/"),
    ))
}

async fn photo_data(client: &Client, src: &str, proxy: Option<&str>) -> Result<String> {
    const LIMIT: usize = 4_000_000;
    let mut res = send(client.get(src), proxy, 15).await?;
    if !res.status().is_success() || res.content_length().unwrap_or(0) > LIMIT as u64 {
        return Err(FORMAT);
    }
    let mut bytes = Vec::new();
    while let Some(part) = res.chunk().await.map_err(|_| NET)? {
        if bytes.len() + part.len() > LIMIT {
            return Err(FORMAT);
        }
        bytes.extend_from_slice(&part);
    }
    let mime = if bytes.starts_with(&[0xff, 0xd8, 0xff]) {
        "jpeg"
    } else if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        "png"
    } else if bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WEBP") {
        "webp"
    } else {
        return Err(FILTER);
    };
    Ok(format!(
        "data:image/{mime};base64,{}",
        STANDARD.encode(bytes)
    ))
}

async fn photos(
    client: &Client,
    service: &str,
    key: &str,
    input: &Value,
    proxy: Option<&str>,
) -> Result<Value> {
    let q = input["query"]
        .as_str()
        .map(str::trim)
        .filter(|s| !s.is_empty() && s.chars().count() <= 96)
        .ok_or("Bitte Suchbegriff eingeben.")?;
    let result = parse(send(photo_request(client, service, key, q), proxy, 60).await?).await?;
    let rows = result[if service == "pexafy" {
        "data"
    } else {
        "photos"
    }]
    .as_array()
    .ok_or(FORMAT)?;
    let mut list = vec![];
    let mut problem = "Die Fotos konnten nicht geladen werden. Bitte erneut versuchen.";
    for photo in rows.iter().take(6) {
        let Some((src, by, url)) = photo_fields(service, photo) else {
            continue;
        };
        match photo_data(client, src, proxy).await {
            Ok(image) => list.push(json!({"by":by,"url":url,"image":image})),
            Err(message) => {
                problem = message;
                if matches!(message, AUTH | BLOCKED | FILTER) {
                    break;
                }
            }
        }
    }
    if !rows.is_empty() && list.is_empty() {
        return Err(problem);
    }
    Ok(json!(list))
}
/// User-initiated test of a saved credential. Never send a prompt or board.
#[cfg(windows)]
pub async fn test_access(service: &str, key: &str, proxy: Option<&str>) -> Result<()> {
    let client = Client::new();
    match service {
        "openai" => {
            let request = client
                .get("https://api.openai.com/v1/models")
                .bearer_auth(key);
            let result = parse(send(request, proxy, 20).await?).await?;
            let model = model();
            if result["data"]
                .as_array()
                .ok_or(FORMAT)?
                .iter()
                .any(|m| m["id"] == model)
            {
                Ok(())
            } else {
                Err("Schlüssel akzeptiert. Das eingestellte Modell fehlt in der Modellliste.")
            }
        }
        "pexafy" => {
            let request = photo_request(&client, service, key, "Natur");
            let result = parse(send(request, proxy, 20).await?).await?;
            let src = result["data"]
                .as_array()
                .ok_or(FORMAT)?
                .iter()
                .find_map(|p| photo_fields(service, p))
                .ok_or("Keine passenden Pexels-Fotos in der Testsuche.")?
                .0;
            photo_data(&client, src, proxy).await.map(|_| ())
        }
        _ => Err("Unbekannter Dienst."),
    }
}

/// Fixed public requests only. No workspace data, user input or API credentials.
#[cfg(windows)]
pub async fn network_test(service: &str, proxy: &str) -> Result<()> {
    let client = Client::new();
    let work = async {
        let url = match service {
            "openai" => "https://api.openai.com/v1/models",
            "pexafy" => concat!(
                "https://api.pexafy.com/api/v1/search/photos",
                "?q=test&source=Pexels&orientation=landscape&per_page=6"
            ),
            "images" => {
                let src = "https://images.pexels.com/photos/414171/pexels-photo-414171.jpeg?w=40";
                return photo_data(&client, src, Some(proxy)).await.map(|_| ());
            }
            _ => return Err("Unbekannter Dienst."),
        };
        let mut reply = send(client.get(url), Some(proxy), 20).await?;
        if reply.status() != 401 {
            return Err(FILTER);
        }
        let mut bytes = Vec::new();
        while let Some(part) = reply.chunk().await.map_err(|_| NET)? {
            if bytes.len() + part.len() > 65536 {
                return Err(FILTER);
            }
            bytes.extend_from_slice(&part);
        }
        let error: Value = serde_json::from_slice(&bytes).map_err(|_| FILTER)?;
        match service {
            "openai" if error["error"]["type"] == "invalid_request_error" => Ok(()),
            "pexafy" if error["error"]["code"] == "UNAUTHORIZED" => Ok(()),
            _ => Err(FILTER),
        }
    };
    tokio::time::timeout(Duration::from_secs(20), work)
        .await
        .map_err(|_| "Zeitüberschreitung. Netzwerk und Proxy prüfen.")?
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn canva_shortlinks() {
        let valid = |s: &str| is_canva_shortlink(&reqwest::Url::parse(s).unwrap());
        assert!(valid("https://canva.link/abc123xyz98765"));
        assert!(valid("https://canva.link/AbC_12-3/?utm_source=share#page"));
        for link in [
            "http://canva.link/abc",
            "https://canva.link.example.org/abc",
            "https://user@canva.link/abc",
            "https://canva.link:8000/abc",
            "https://canva.link/",
            "https://canva.link/abc/def",
            "https://canva.link/abc%2Fdef",
            "https://canva.link/abc//",
        ] {
            assert!(!valid(link), "{link}");
        }
    }
    #[test]
    fn preview_accepts_only_canva_design_targets() {
        let url =
            reqwest::Url::parse("https://www.canva.com/design/DA123/key/edit?tracking=foo#page")
                .unwrap();
        assert_eq!(
            preview_path(&url).unwrap(),
            (
                "DA123",
                "https://www.canva.com/design/DA123/key/view".into()
            )
        );
        for target in [
            "https://canva.link/next",
            "https://www.canva.com/login",
            "https://canva.com@invalid.example/design/DA123",
            "http://canva.com/design/DA123",
            "https://canva.com/design/DA123/%2F",
        ] {
            assert!(preview_path(&reqwest::Url::parse(target).unwrap()).is_err());
        }
    }
    #[test]
    fn pexafy_search_and_credits() {
        assert_eq!(env_name("pexafy"), Some("PEXAFY_API_KEY"));
        let client = Client::new();
        let request = photo_request(&client, "pexafy", "test-key", "Bühne & Licht")
            .build()
            .unwrap();
        assert_eq!(request.url().host_str(), Some("api.pexafy.com"));
        assert_eq!(request.url().path(), "/api/v1/search/photos");
        assert_eq!(request.headers()["x-api-key"], "test-key");
        assert!(request.headers().get("Authorization").is_none());
        assert!(!request.url().as_str().contains("test-key"));
        let params = request
            .url()
            .query_pairs()
            .collect::<std::collections::HashMap<_, _>>();
        assert_eq!(params["q"], "Bühne & Licht");
        assert_eq!(params["source"], "Pexels");
        assert_eq!(params["orientation"], "landscape");
        let src = "https://images.pexels.com/photos/42/test.jpeg?w=1280";
        let url = "https://www.pexels.com/photo/42";
        let mut sample = json!({"source":"Pexels","urls":{"regular":src},"photographer_full_name":"Sam","source_image_url":url});
        assert_eq!(photo_fields("pexafy", &sample), Some((src, "Sam", url)));
        sample["urls"]["regular"] = json!("https://images.pexels.com.fake/test");
        assert!(photo_fields("pexafy", &sample).is_none());
        assert_eq!(
            photo_fields(
                "pexels",
                &json!({"src":{"large":src},"url":url,"photographer":"Sam"})
            ),
            Some((src, "Sam", url))
        );
    }
    #[test]
    fn structured_stream_and_reasoning() {
        let payload = request(&json!({"prompt":"Übergabe"}));
        if model().starts_with("gpt-6") {
            assert_eq!(payload["reasoning"]["effort"], "medium");
            assert_eq!(
                request(&json!({"effort":"high"}))["reasoning"]["effort"],
                "high"
            );
        }
        let params = &payload["tools"][0]["parameters"];
        assert_eq!(params["required"][0], "summary");
        assert!(
            params["properties"]["actions"]["items"]["anyOf"]
                .as_array()
                .unwrap()
                .len()
                >= 11
        );
        assert_eq!(preview(r#"{"summary":"Über"#).as_deref(), Some("Über"));
        assert_eq!(
            preview(r#"{"summary":"Prüfung","actions":[{"kind":"project"}]}"#).as_deref(),
            Some("Prüfung")
        );
        assert!(preview(r#"{"actions":[]}"#).is_none());
    }
    #[test]
    fn no_implicit_tool_calls() {
        assert_eq!(request(&json!({}))["store"], false);
        assert!(extract(&json!({"output":[{"type":"function_call","name":"delete"}]})).is_err());
        let item = json!({"summary":"Ergebnis","actions":[]});
        assert_eq!(extract(&json!({"output":[{"type":"function_call","name":"propose","arguments":item.to_string()}]})).unwrap(),item);
    }
}
