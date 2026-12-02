//! The player page for chord clips (PLAN R88).
//!
//! The video site's embedded player refuses a page that sends no HTTP Referer ("Error 153, video player configuration error"),
//! and a page on a custom scheme (`tauri://localhost`, what the shell uses on macOS, iOS and Linux) sends none. So the shell
//! serves one tiny static page from a real http origin, `http://127.0.0.1:<random port>/player.html?v=<id>&start=<s>&end=<e>`,
//! which contains only the site's player frame and passes the player's status messages on to the app. The app frames that
//! page; the player then sees an `http://127.0.0.1:<port>` referrer, and the app's own origin (and everything stored under
//! it) does not change.
//!
//! The listener starts the first time the page asks for the address (`video_host`, after the player pressed a video button
//! and read the notice), never earlier. It binds the loopback address only and answers exactly one thing: `GET /player.html`
//! with a video id of 11 characters `[A-Za-z0-9_-]` and, optionally, whole-second `start` and `end`. Every other path, method
//! or parameter is refused; there is no directory serving and no other route. The page it returns is assembled from a fixed
//! template plus those validated values, so nothing the request says reaches the page as markup. The listener stops when the
//! app exits.

use std::collections::hash_map::RandomState;
use std::hash::{BuildHasher, Hasher};
use std::io::{Read, Write};
use std::net::{Ipv4Addr, SocketAddr, SocketAddrV4, TcpListener, TcpStream};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

/// Names of the commands of this module, for the build script's ACL manifest and the capability file.
pub const COMMANDS: &[&str] = &["video_host"];

/// The one path that is served.
pub const PAGE_PATH: &str = "/player.html";
/// The latest start or end the app offers (`MAX_START_SEC` in `src/store/chord-videos.ts`): a day less a second.
pub const MAX_SECONDS: u32 = 86_399;
/// The only host the page frames.
pub const EMBED_ORIGIN: &str = "https://www.youtube-nocookie.com";

const MAX_HEAD_BYTES: usize = 8192;
const MAX_CONNECTIONS: usize = 8;
const IO_TIMEOUT: Duration = Duration::from_secs(3);

/// True for a video id as the site issues it: 11 characters of `[A-Za-z0-9_-]`.
pub fn valid_video_id(s: &str) -> bool {
    s.len() == 11 && s.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}

/// Whole seconds: 1 to 5 ASCII digits, at most [`MAX_SECONDS`]. No sign, no space, no exponent.
pub fn parse_seconds(s: &str) -> Option<u32> {
    if s.is_empty() || s.len() > 5 || !s.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    s.parse::<u32>().ok().filter(|n| *n <= MAX_SECONDS)
}

/// What a request may ask for.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ClipRequest {
    pub video_id: String,
    pub start: Option<u32>,
    pub end: Option<u32>,
}

/// Reads the target of a request line (`/player.html?v=...&start=...&end=...`). Strict: the exact path, only the keys `v`,
/// `start` and `end`, each at most once, no percent-escapes, no fragment, an `end` after the start.
pub fn parse_target(target: &str) -> Result<ClipRequest, &'static str> {
    if !target.is_ascii() || target.bytes().any(|b| b <= b' ' || b == 0x7f || b == b'%' || b == b'#' || b == b'\\') {
        return Err("bad target");
    }
    let (path, query) = match target.split_once('?') {
        Some((p, q)) => (p, q),
        None => (target, ""),
    };
    if path != PAGE_PATH {
        return Err("not found");
    }
    let (mut v, mut start, mut end): (Option<&str>, Option<&str>, Option<&str>) = (None, None, None);
    if !query.is_empty() {
        for pair in query.split('&') {
            let Some((k, val)) = pair.split_once('=') else { return Err("bad query") };
            let slot = match k {
                "v" => &mut v,
                "start" => &mut start,
                "end" => &mut end,
                _ => return Err("bad query"),
            };
            if slot.is_some() {
                return Err("bad query");
            }
            *slot = Some(val);
        }
    }
    let video_id = v.filter(|s| valid_video_id(s)).ok_or("bad video id")?.to_string();
    let start = match start {
        Some(s) => Some(parse_seconds(s).ok_or("bad start")?),
        None => None,
    };
    let end = match end {
        Some(s) => Some(parse_seconds(s).ok_or("bad end")?),
        None => None,
    };
    if let Some(e) = end {
        if e <= start.unwrap_or(0) {
            return Err("bad end");
        }
    }
    Ok(ClipRequest { video_id, start, end })
}

/// The page, with the three validated values and the script's nonce put in. The values are digits and `[A-Za-z0-9_-]`, so none
/// can open a tag or an attribute.
pub fn render_page(req: &ClipRequest, nonce: &str) -> String {
    let n = |o: Option<u32>| o.map(|v| v.to_string()).unwrap_or_default();
    PAGE_TEMPLATE
        .replace("{{NONCE}}", nonce)
        .replace("{{ID}}", &req.video_id)
        .replace("{{START}}", &n(req.start))
        .replace("{{END}}", &n(req.end))
}

/// The page's own content security policy: the player frame and its own script and style, nothing else.
pub fn page_csp(nonce: &str) -> String {
    format!("default-src 'none'; script-src 'nonce-{nonce}'; style-src 'nonce-{nonce}'; frame-src {EMBED_ORIGIN}; base-uri 'none'; form-action 'none'")
}

const PAGE_TEMPLATE: &str = r#"<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="strict-origin-when-cross-origin">
<title>Player</title>
<style nonce="{{NONCE}}">html,body{margin:0;height:100%;background:#000;overflow:hidden}iframe{position:absolute;inset:0;width:100%;height:100%;border:0}</style>
</head>
<body data-v="{{ID}}" data-start="{{START}}" data-end="{{END}}">
<script nonce="{{NONCE}}">
(function () {
  var YT = 'https://www.youtube-nocookie.com';
  var d = document.body.dataset;
  var q = [];
  if (d.start) q.push('start=' + d.start);
  if (d.end) q.push('end=' + d.end);
  q.push('autoplay=1', 'rel=0', 'playsinline=1', 'enablejsapi=1', 'origin=' + encodeURIComponent(location.origin));
  var f = document.createElement('iframe');
  f.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-presentation');
  f.setAttribute('allow', 'autoplay; encrypted-media; picture-in-picture');
  f.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
  f.setAttribute('title', 'Video');
  f.src = YT + '/embed/' + d.v + '?' + q.join('&');
  var heard = false;
  function listen() {
    try { f.contentWindow.postMessage('{"event":"listening","id":1,"channel":"widget"}', YT); } catch (e) { /* the frame is not there yet */ }
  }
  f.addEventListener('load', listen);
  var timer = setInterval(function () { if (heard) clearInterval(timer); else listen(); }, 500);
  function toParent(o) {
    var s = JSON.stringify(o);
    var to = (location.ancestorOrigins && location.ancestorOrigins[0]) || '*';
    try { parent.postMessage(s, to); } catch (e) { try { parent.postMessage(s, '*'); } catch (e2) { /* no parent */ } }
  }
  // Only the player's own messages, and only their status: an error code, the moment, a state.
  window.addEventListener('message', function (e) {
    if (e.origin !== YT || e.source !== f.contentWindow) return;
    var m;
    try { m = typeof e.data === 'string' ? JSON.parse(e.data) : e.data; } catch (x) { return; }
    if (!m || typeof m !== 'object') return;
    var out = null;
    if (m.event === 'onError') out = { event: 'onError', info: typeof m.info === 'number' ? m.info : null };
    else if (m.event === 'infoDelivery' || m.event === 'initialDelivery') {
      var t = m.info && typeof m.info === 'object' ? m.info.currentTime : undefined;
      out = { event: m.event, info: typeof t === 'number' && isFinite(t) ? { currentTime: t } : null };
    } else if (m.event === 'onReady' || m.event === 'onApiChange') out = { event: m.event, info: null };
    else if (m.event === 'onStateChange') out = { event: m.event, info: typeof m.info === 'number' ? m.info : null };
    if (!out) return;
    heard = true;
    toParent(out);
  });
  document.body.appendChild(f);
})();
</script>
</body>
</html>
"#;

/// A reply ready to write: status line, headers and body.
#[derive(Debug, PartialEq, Eq)]
pub struct Reply {
    pub status: u16,
    pub reason: &'static str,
    pub headers: Vec<(&'static str, String)>,
    pub body: Vec<u8>,
}

fn plain(status: u16, reason: &'static str) -> Reply {
    Reply {
        status,
        reason,
        headers: vec![
            ("Content-Type", "text/plain; charset=utf-8".into()),
            ("Cache-Control", "no-store".into()),
            ("X-Content-Type-Options", "nosniff".into()),
            ("Content-Security-Policy", "default-src 'none'".into()),
        ],
        body: reason.as_bytes().to_vec(),
    }
}

/// The answer to the head of one request (everything up to the blank line), for a listener on `port`. Pure.
pub fn respond(head: &[u8], port: u16, nonce: &str) -> Reply {
    let Ok(text) = std::str::from_utf8(head) else { return plain(400, "Bad Request") };
    let mut lines = text.split("\r\n");
    let request_line = lines.next().unwrap_or("");
    let parts: Vec<&str> = request_line.split(' ').collect();
    let [method, target, version] = parts[..] else { return plain(400, "Bad Request") };
    if version != "HTTP/1.1" && version != "HTTP/1.0" {
        return plain(400, "Bad Request");
    }
    // The address must be the one the listener has (a page on another name that resolves here is refused: no DNS rebinding).
    let mut host: Option<&str> = None;
    for line in lines {
        if line.is_empty() {
            break;
        }
        let Some((name, value)) = line.split_once(':') else { return plain(400, "Bad Request") };
        if name.eq_ignore_ascii_case("host") {
            if host.is_some() {
                return plain(400, "Bad Request");
            }
            host = Some(value.trim());
        }
    }
    if host != Some(format!("127.0.0.1:{port}").as_str()) {
        return plain(421, "Misdirected Request");
    }
    if method != "GET" {
        let mut r = plain(405, "Method Not Allowed");
        r.headers.push(("Allow", "GET".into()));
        return r;
    }
    match parse_target(target) {
        Ok(req) => Reply {
            status: 200,
            reason: "OK",
            headers: vec![
                ("Content-Type", "text/html; charset=utf-8".into()),
                ("Cache-Control", "no-store".into()),
                ("X-Content-Type-Options", "nosniff".into()),
                ("Referrer-Policy", "strict-origin-when-cross-origin".into()),
                ("Content-Security-Policy", page_csp(nonce)),
            ],
            body: render_page(&req, nonce).into_bytes(),
        },
        Err("not found") => plain(404, "Not Found"),
        Err(_) => plain(400, "Bad Request"),
    }
}

/// Writes a reply and closes (no keep-alive: one request per connection).
fn write_reply(stream: &mut TcpStream, r: &Reply) {
    let mut out = format!("HTTP/1.1 {} {}\r\nContent-Length: {}\r\nConnection: close\r\n", r.status, r.reason, r.body.len());
    for (k, v) in &r.headers {
        out.push_str(k);
        out.push_str(": ");
        out.push_str(v);
        out.push_str("\r\n");
    }
    out.push_str("\r\n");
    let _ = stream.write_all(out.as_bytes());
    let _ = stream.write_all(&r.body);
    let _ = stream.flush();
}

/// Reads one request head (up to the blank line, at most [`MAX_HEAD_BYTES`]) and answers it.
fn handle(mut stream: TcpStream, port: u16, nonce: &str) {
    let _ = stream.set_read_timeout(Some(IO_TIMEOUT));
    let _ = stream.set_write_timeout(Some(IO_TIMEOUT));
    let mut buf = Vec::with_capacity(512);
    let mut chunk = [0u8; 512];
    loop {
        match stream.read(&mut chunk) {
            Ok(0) | Err(_) => return,
            Ok(n) => buf.extend_from_slice(&chunk[..n]),
        }
        if let Some(i) = buf.windows(4).position(|w| w == b"\r\n\r\n") {
            buf.truncate(i + 4);
            break;
        }
        if buf.len() > MAX_HEAD_BYTES {
            write_reply(&mut stream, &plain(431, "Request Header Fields Too Large"));
            return;
        }
    }
    write_reply(&mut stream, &respond(&buf, port, nonce));
}

/// Accepts on `listener` until `stop` is set. Each connection is answered on a thread of its own, at most [`MAX_CONNECTIONS`] at once.
pub fn serve(listener: TcpListener, stop: Arc<AtomicBool>, nonce: String) {
    let port = listener.local_addr().map(|a| a.port()).unwrap_or(0);
    let active = Arc::new(AtomicUsize::new(0));
    for conn in listener.incoming() {
        if stop.load(Ordering::SeqCst) {
            return;
        }
        let Ok(stream) = conn else { continue };
        if active.fetch_add(1, Ordering::SeqCst) >= MAX_CONNECTIONS {
            active.fetch_sub(1, Ordering::SeqCst);
            continue; // dropped: the connection closes
        }
        let (active, nonce) = (active.clone(), nonce.clone());
        std::thread::spawn(move || {
            handle(stream, port, &nonce);
            active.fetch_sub(1, Ordering::SeqCst);
        });
    }
}

fn fresh_nonce() -> String {
    let nanos = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_nanos() as u64).unwrap_or(0);
    let word = |salt: u64| {
        let mut h = RandomState::new().build_hasher();
        h.write_u64(nanos ^ salt);
        h.finish()
    };
    format!("{:016x}{:016x}", word(1), word(2))
}

struct Running {
    port: u16,
    stop: Arc<AtomicBool>,
}

/// The listener of the player page: not started until the first `video_host`, stopped at exit.
#[derive(Default)]
pub struct VideoHost {
    running: Mutex<Option<Running>>,
}

impl VideoHost {
    /// The origin of the listener (`http://127.0.0.1:<port>`), starting it the first time.
    pub fn origin(&self) -> Result<String, String> {
        let mut guard = self.running.lock().map_err(|_| "video host: lock".to_string())?;
        if let Some(r) = guard.as_ref() {
            return Ok(format!("http://127.0.0.1:{}", r.port));
        }
        let listener = TcpListener::bind(SocketAddrV4::new(Ipv4Addr::LOCALHOST, 0)).map_err(|e| format!("video host: {e}"))?;
        let port = listener.local_addr().map_err(|e| format!("video host: {e}"))?.port();
        let stop = Arc::new(AtomicBool::new(false));
        let (flag, nonce) = (stop.clone(), fresh_nonce());
        std::thread::Builder::new()
            .name("video-host".into())
            .spawn(move || serve(listener, flag, nonce))
            .map_err(|e| format!("video host: {e}"))?;
        *guard = Some(Running { port, stop });
        Ok(format!("http://127.0.0.1:{port}"))
    }

    /// Stops the listener (the app is exiting). A later `origin` starts a new one.
    pub fn shutdown(&self) {
        let Ok(mut guard) = self.running.lock() else { return };
        if let Some(r) = guard.take() {
            r.stop.store(true, Ordering::SeqCst);
            // The accept call only returns for a connection: make one so the thread sees the flag and ends.
            let _ = TcpStream::connect_timeout(&SocketAddr::from((Ipv4Addr::LOCALHOST, r.port)), Duration::from_millis(500));
        }
    }
}

/// The address of the player page's listener, for the app to frame. Starts it the first time.
#[tauri::command]
pub fn video_host(host: tauri::State<'_, VideoHost>) -> Result<String, String> {
    host.origin()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::Value;

    const ID: &str = "PhgZDrnb6D0";

    fn head(line: &str, host: &str) -> Vec<u8> {
        format!("{line}\r\nHost: {host}\r\nAccept: */*\r\n\r\n").into_bytes()
    }
    fn get(target: &str) -> Reply {
        respond(&head(&format!("GET {target} HTTP/1.1"), "127.0.0.1:4000"), 4000, "abc")
    }

    #[test]
    fn video_ids_are_eleven_url_safe_characters() {
        assert!(valid_video_id(ID));
        assert!(valid_video_id("-_-_-_-_-_-"));
        for bad in ["", "short", "PhgZDrnb6D0x", "PhgZDrnb6D ", "PhgZDrnb6D\n", "PhgZDrnb6D.", "PhgZDrnb6D/", "PhgZDrnb6D\"", "PhgZDrnb6D<", "ÄhgZDrnb6D0", "PhgZDrnb6D%", "../../etc/p"] {
            assert!(!valid_video_id(bad), "{bad:?}");
        }
    }

    #[test]
    fn seconds_are_plain_whole_numbers_within_a_day() {
        assert_eq!(parse_seconds("0"), Some(0));
        assert_eq!(parse_seconds("41"), Some(41));
        assert_eq!(parse_seconds("86399"), Some(86_399));
        for bad in ["", "86400", "-1", "+1", "1.5", "1e3", " 1", "1 ", "٣", "0x10", "123456", "99999"] {
            assert_eq!(parse_seconds(bad), None, "{bad:?}");
        }
    }

    #[test]
    fn a_good_request_gets_the_page_with_its_values_only() {
        let r = get(&format!("{PAGE_PATH}?v={ID}&start=41&end=60"));
        assert_eq!(r.status, 200);
        let body = String::from_utf8(r.body).unwrap();
        assert!(body.contains(&format!("data-v=\"{ID}\" data-start=\"41\" data-end=\"60\"")));
        assert!(body.contains("nonce=\"abc\""));
        assert!(!body.contains("{{"), "every placeholder is filled");
        let csp = &r.headers.iter().find(|(k, _)| *k == "Content-Security-Policy").unwrap().1;
        assert_eq!(csp, "default-src 'none'; script-src 'nonce-abc'; style-src 'nonce-abc'; frame-src https://www.youtube-nocookie.com; base-uri 'none'; form-action 'none'");
        assert!(r.headers.iter().any(|(k, v)| *k == "Cache-Control" && v == "no-store"));
        assert!(r.headers.iter().any(|(k, v)| *k == "X-Content-Type-Options" && v == "nosniff"));
    }

    #[test]
    fn start_and_end_are_optional_and_end_follows_start() {
        let r = get(&format!("{PAGE_PATH}?v={ID}"));
        assert_eq!(r.status, 200);
        assert!(String::from_utf8(r.body).unwrap().contains("data-start=\"\" data-end=\"\""));
        assert_eq!(get(&format!("{PAGE_PATH}?v={ID}&start=10")).status, 200);
        assert_eq!(get(&format!("{PAGE_PATH}?v={ID}&end=10")).status, 200);
        assert_eq!(get(&format!("{PAGE_PATH}?v={ID}&start=10&end=10")).status, 400);
        assert_eq!(get(&format!("{PAGE_PATH}?v={ID}&start=10&end=5")).status, 400);
        assert_eq!(get(&format!("{PAGE_PATH}?v={ID}&end=0")).status, 400);
    }

    #[test]
    fn hostile_targets_are_refused_and_never_reach_the_page() {
        let hostile = [
            PAGE_PATH.to_string(),
            format!("{PAGE_PATH}?v="),
            format!("{PAGE_PATH}?v=short"),
            format!("{PAGE_PATH}?v={ID}&v={ID}"),
            format!("{PAGE_PATH}?v={ID}&start=1&start=2"),
            format!("{PAGE_PATH}?v={ID}&autoplay=1"),
            format!("{PAGE_PATH}?v={ID}&start="),
            format!("{PAGE_PATH}?v={ID}&start=-1"),
            format!("{PAGE_PATH}?v={ID}&start=86400"),
            format!("{PAGE_PATH}?v={ID}&start=1e3"),
            format!("{PAGE_PATH}?v={ID}&end=abc"),
            format!("{PAGE_PATH}?v={ID}&&start=1"),
            format!("{PAGE_PATH}?v={ID}&start"),
            format!("{PAGE_PATH}?v={ID}#x"),
            format!("{PAGE_PATH}?v=%50hgZDrnb6D0"),
            format!("{PAGE_PATH}?v=\"><script>alert(1)</script>"),
            format!("{PAGE_PATH}?v=PhgZDrnb6D0%22%3E"),
            format!("{PAGE_PATH}?v={ID}\\x"),
            format!("{PAGE_PATH}?v=ÄhgZDrnb6D0"),
            format!("{PAGE_PATH}?v=../../etc/pw"),
            format!("{PAGE_PATH}/?v={ID}"),
            format!("{PAGE_PATH}/../player.html?v={ID}"),
        ];
        for t in hostile {
            let r = get(&t);
            assert!(r.status == 400 || r.status == 404, "{t:?} gave {}", r.status);
            let body = String::from_utf8(r.body).unwrap();
            assert!(!body.contains("<script") && !body.contains("<html"), "{t:?}");
        }
    }

    #[test]
    fn nothing_but_the_page_is_served() {
        for t in ["/", "/index.html", "/favicon.ico", "/player", "/Player.html", "/player.html.map", "/../src-tauri/Cargo.toml", "/etc/passwd", "//player.html", "/assets/", "http://127.0.0.1:4000/player.html", "*"] {
            let r = get(t);
            assert!(r.status == 404 || r.status == 400, "{t:?} gave {}", r.status);
        }
    }

    #[test]
    fn only_get_is_answered() {
        for m in ["POST", "PUT", "DELETE", "HEAD", "OPTIONS", "TRACE", "CONNECT", "get", "PATCH"] {
            let r = respond(&head(&format!("{m} {PAGE_PATH}?v={ID} HTTP/1.1"), "127.0.0.1:4000"), 4000, "abc");
            assert_eq!(r.status, 405, "{m}");
            assert!(r.headers.iter().any(|(k, v)| *k == "Allow" && v == "GET"));
        }
    }

    #[test]
    fn the_host_must_be_the_listener_address() {
        let line = format!("GET {PAGE_PATH}?v={ID} HTTP/1.1");
        for host in ["localhost:4000", "127.0.0.1", "127.0.0.1:4001", "evil.example:4000", "127.0.0.1:4000.evil.example", "[::1]:4000", "0.0.0.0:4000", ""] {
            assert_eq!(respond(&head(&line, host), 4000, "abc").status, 421, "{host:?}");
        }
        assert_eq!(respond(format!("{line}\r\n\r\n").as_bytes(), 4000, "abc").status, 421, "no host header");
        let twice = format!("{line}\r\nHost: 127.0.0.1:4000\r\nHost: evil.example\r\n\r\n");
        assert_eq!(respond(twice.as_bytes(), 4000, "abc").status, 400);
        let mixed = format!("{line}\r\nhOsT: 127.0.0.1:4000\r\n\r\n");
        assert_eq!(respond(mixed.as_bytes(), 4000, "abc").status, 200);
    }

    #[test]
    fn malformed_heads_are_refused() {
        for raw in [
            &b""[..],
            b"\r\n\r\n",
            b"GET\r\n\r\n",
            b"GET /player.html\r\nHost: 127.0.0.1:4000\r\n\r\n",
            b"GET /player.html HTTP/2\r\nHost: 127.0.0.1:4000\r\n\r\n",
            b"GET  /player.html HTTP/1.1\r\nHost: 127.0.0.1:4000\r\n\r\n",
            b"GET /player.html HTTP/1.1 extra\r\nHost: 127.0.0.1:4000\r\n\r\n",
            b"GET /player.html HTTP/1.1\r\nno colon here\r\n\r\n",
            b"\xff\xfe\xfd",
        ] {
            assert_eq!(respond(raw, 4000, "abc").status, 400, "{:?}", String::from_utf8_lossy(raw));
        }
    }

    #[test]
    fn the_page_template_has_no_remote_script_and_only_the_player_frame() {
        let page = render_page(&ClipRequest { video_id: ID.into(), start: Some(1), end: None }, "n");
        assert!(!page.contains("src=\"http") && !page.contains("<script src") && !page.contains("<link"));
        assert_eq!(page.matches("<script").count(), 1);
        assert!(page.contains("https://www.youtube-nocookie.com"));
        assert!(!page.contains("www.youtube.com"));
        assert!(page.contains("e.origin !== YT || e.source !== f.contentWindow"), "only the player's own messages are passed on");
    }

    fn exchange(port: u16, raw: &[u8]) -> String {
        let mut s = TcpStream::connect(("127.0.0.1", port)).unwrap();
        s.set_read_timeout(Some(Duration::from_secs(5))).unwrap();
        s.write_all(raw).unwrap();
        let mut out = Vec::new();
        let _ = s.read_to_end(&mut out);
        String::from_utf8_lossy(&out).into_owned()
    }

    #[test]
    fn the_listener_is_loopback_only_serves_one_page_and_stops() {
        let host = VideoHost::default();
        let origin = host.origin().unwrap();
        let port: u16 = origin.strip_prefix("http://127.0.0.1:").unwrap().parse().unwrap();
        assert!(port > 1024);
        assert_eq!(host.origin().unwrap(), origin, "one listener");
        let ok = exchange(port, &head(&format!("GET {PAGE_PATH}?v={ID}&start=3 HTTP/1.1"), &format!("127.0.0.1:{port}")));
        assert!(ok.starts_with("HTTP/1.1 200 OK\r\n"), "{ok}");
        assert!(ok.contains("Content-Type: text/html; charset=utf-8\r\n") && ok.contains("Connection: close\r\n"));
        assert!(ok.contains(&format!("data-v=\"{ID}\"")));
        let nf = exchange(port, &head("GET /Cargo.toml HTTP/1.1", &format!("127.0.0.1:{port}")));
        assert!(nf.starts_with("HTTP/1.1 404 "), "{nf}");
        let post = exchange(port, &head(&format!("POST {PAGE_PATH}?v={ID} HTTP/1.1"), &format!("127.0.0.1:{port}")));
        assert!(post.starts_with("HTTP/1.1 405 "), "{post}");
        // A head that never ends is cut off, not buffered without limit.
        let big = exchange(port, &[b"GET /player.html HTTP/1.1\r\nX: ".as_slice(), &vec![b'a'; 20_000]].concat());
        assert!(big.starts_with("HTTP/1.1 431 "), "{big}");
        // The socket is the loopback one.
        let local: SocketAddr = TcpStream::connect(("127.0.0.1", port)).unwrap().peer_addr().unwrap();
        assert!(local.ip().is_loopback());
        host.shutdown();
        std::thread::sleep(Duration::from_millis(200));
        assert!(TcpStream::connect(("127.0.0.1", port)).is_err(), "the listener is closed after shutdown");
        assert_ne!(host.origin().unwrap_or_default(), "", "it can start again");
        host.shutdown();
    }

    #[test]
    fn the_command_is_in_the_build_script_and_the_capability() {
        let build = include_str!("../build.rs");
        let cap: Value = serde_json::from_str(include_str!("../capabilities/default.json")).unwrap();
        let granted: Vec<&str> = cap["permissions"].as_array().unwrap().iter().filter_map(Value::as_str).collect();
        for c in COMMANDS {
            assert!(build.contains(&format!("\"{c}\"")), "{c} missing from build.rs");
            assert!(granted.contains(&format!("allow-{}", c.replace('_', "-")).as_str()), "{c} missing from capabilities/default.json");
        }
    }

    #[test]
    fn app_transport_security_allows_local_networking_only() {
        for plist in [include_str!("../Info.plist"), include_str!("../Info.ios.plist")] {
            // Compare without whitespace: a Windows checkout may hold CRLF line ends.
            let flat: String = plist.split_whitespace().collect();
            assert!(flat.contains("<key>NSAllowsLocalNetworking</key><true/>"));
            assert!(!plist.contains("NSAllowsArbitraryLoads"), "no broader exception");
        }
    }

    #[test]
    fn the_shell_may_frame_only_the_loopback_player_page() {
        let conf: Value = serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        assert_eq!(conf["app"]["security"]["csp"]["frame-src"], "http://127.0.0.1:*");
        let nonce = fresh_nonce();
        assert_eq!(nonce.len(), 32);
        assert_ne!(nonce, fresh_nonce());
    }
}
