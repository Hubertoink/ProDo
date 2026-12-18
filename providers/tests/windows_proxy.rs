#![cfg(windows)]
use providers::{network_test, proxy_address};
use std::io::{Read, Write};
use std::net::TcpListener;

fn runtime() -> tokio::runtime::Runtime {
    tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .unwrap()
}

#[test]
fn rejects_credentials_and_proxy_lists() {
    assert_eq!(proxy_address("").unwrap(), None);
    assert_eq!(
        proxy_address("http://proxy.it:8080").unwrap().as_deref(),
        Some("proxy.it:8080")
    );
    for addr in [
        "http://user:pass@proxy:80",
        "http://proxy:3128/foo",
        "http://one;two:80",
        "file:///tmp/x",
        "http://proxy:0",
        "http://proxy:65536",
        "http://x:80\r\nfoo:80",
        "http://x:1?token=2",
        "http://host:80#123",
    ] {
        assert!(proxy_address(addr).is_err());
    }
}

#[test]
fn explicit_proxy_sees_connect_only_and_no_fallback() {
    let rt = runtime();
    for (service, host) in [
        ("openai", "api.openai.com"),
        ("pexafy", "api.pexafy.com"),
        ("images", "images.pexels.com"),
        ("chat", "api.openai.com"),
        ("search", "api.pexafy.com"),
        ("direct", "api.pexels.com"),
    ] {
        let proxy = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = format!("http://{}", proxy.local_addr().unwrap());
        let worker = std::thread::spawn(move || {
            let (mut socket, _) = proxy.accept().unwrap();
            socket
                .set_read_timeout(Some(std::time::Duration::from_secs(5)))
                .unwrap();
            let mut headers = vec![];
            while !headers.ends_with(b"\r\n\r\n") && headers.len() < 8192 {
                let mut byte = [0];
                socket.read_exact(&mut byte).unwrap();
                headers.push(byte[0]);
            }
            socket.write_all(b"HTTP/1.1 407 Proxy Authentication Required\r\nProxy-Authenticate: Basic realm=\"test\"\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").unwrap();
            String::from_utf8(headers).unwrap()
        });
        let result = rt.block_on(async {
            match service {
                "chat" => providers::stream_via(
                    "test-secret",
                    &serde_json::json!({"prompt":"test-text"}),
                    |_| {},
                    Some(&address),
                )
                .await
                .map(|_| ()),
                "search" | "direct" => providers::run_via(
                    if service == "direct" {
                        "pexels"
                    } else {
                        "pexafy"
                    },
                    "test-secret",
                    &serde_json::json!({"query":"test-text"}),
                    Some(&address),
                )
                .await
                .map(|_| ()),
                _ => network_test(service, &address).await,
            }
        });
        assert!(result.unwrap_err().contains("407"), "{service} {result:?}");
        let raw = worker.join().unwrap();
        assert!(raw.starts_with(&format!("CONNECT {host}:443 ")));
        assert!(!raw.to_lowercase().contains("authorization:"));
        assert!(!raw.contains("test-secret") && !raw.contains("test-text"));
    }
}

#[test]
#[ignore = "Live keyless connectivity check"]
fn live_system_proxy() {
    let rt = runtime();
    for service in ["openai", "pexafy", "images"] {
        let result = rt.block_on(network_test(service, ""));
        println!("{service} {result:?}");
        result.unwrap();
    }
}
