"""
Ýagty Şäher — Ana Web Sunucusu (server.py)
------------------------------------------
Statik site (index.html, css, js, assets, OPTIMIZED, uploads) +
SQLite tabanlı katalog, site ayarları ve 1 Müdür + 3 Admin yönetim API'si.

Çalıştırma (yerel):
  python manage.py create-director   # ilk kurulumda 1 kez
  python server.py

Çalıştırma (Linux sunucu / üretim):
  uvicorn server:app --host 127.0.0.1 --port 8000 --proxy-headers --forwarded-allow-ips=127.0.0.1
"""

from __future__ import annotations

import asyncio
import gzip
import html as html_lib
import ipaddress
import json
import logging
import mimetypes
import re
import socket
import threading
import webbrowser
from contextlib import asynccontextmanager
from datetime import datetime, timezone

import uvicorn
from fastapi import FastAPI, HTTPException, Request, Response
from fastapi.responses import HTMLResponse, JSONResponse, PlainTextResponse
from fastapi.staticfiles import StaticFiles
from starlette.exceptions import HTTPException as StarletteHTTPException
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from backend import config, db, mailer, translate
from backend.api import admin_router, public_router

log = logging.getLogger("ys.server")

_db_initialized = False
_index_cache: tuple[tuple[int, int], str] | None = None

_SAFE_HOST_RE = re.compile(r"^[A-Za-z0-9.\-\[\]:]{1,253}$")
_COMPRESSIBLE_EXACT = frozenset({
    "application/javascript",
    "application/json",
    "application/wasm",
    "application/xml",
    "image/svg+xml",
    "model/gltf-binary",
})
_GZIP_MIN_BYTES = 500
_GZIP_MAX_BYTES = 20 * 1024 * 1024

_CSP_HTML = (
    "default-src 'self'; "
    "script-src 'self' 'wasm-unsafe-eval'; "
    "worker-src 'self' blob:; "
    "style-src 'self' 'unsafe-inline'; "
    "font-src 'self' data:; "
    "img-src 'self' data: blob:; "
    "media-src 'self' blob:; "
    "connect-src 'self' data: blob:; "
    "frame-ancestors 'self'; "
    "object-src 'none'; "
    "base-uri 'self'; "
    "form-action 'self'"
)

_FAVICON_SVG = (
    "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 36 36'>"
    "<rect width='36' height='36' rx='12' fill='#0c0b0a'/>"
    "<circle cx='18' cy='18' r='14.5' stroke='#D9BE89' stroke-opacity='0.45' stroke-width='1' fill='none'/>"
    "<path d='M18 7V11.5M12 14.5C12 12.8 14.5 11.5 18 11.5C21.5 11.5 24 12.8 24 14.5' "
    "stroke='#EFE0C2' stroke-width='1.2' stroke-linecap='round' fill='none'/>"
    "<path d='M11.5 14.5H24.5L22.2 20H13.8L11.5 14.5Z' stroke='#D9BE89' stroke-width='1.15' stroke-linejoin='round' fill='none'/>"
    "<path d='M14.8 20L18 27.5L21.2 20' stroke='#EFE0C2' stroke-width='1.15' stroke-linejoin='round' fill='none'/>"
    "</svg>"
)


class SelectiveGZipMiddleware:
    """Sıkıştırılabilir yanıtları (HTML/CSS/JS/JSON/SVG/GLB) gzip ile sıkıştırır;
    video/mp4, JPEG/PNG/WebP ve 206 Partial Content aralık akışlarına dokunmaz."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    @staticmethod
    def _is_compressible(content_type: str) -> bool:
        mime = content_type.split(";", 1)[0].strip().lower()
        return mime.startswith("text/") or mime in _COMPRESSIBLE_EXACT

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http" or scope.get("method") == "HEAD":
            await self.app(scope, receive, send)
            return

        accept_enc = ""
        for k, v in scope.get("headers") or ():
            if k.lower() == b"accept-encoding":
                accept_enc = v.decode("latin-1", "ignore").lower()
                break
        if "gzip" not in accept_enc:
            await self.app(scope, receive, send)
            return

        start_message: Message | None = None
        should_compress = False
        body_chunks: list[bytes] = []
        body_size = 0
        passed_through = False

        async def send_wrapper(message: Message) -> None:
            nonlocal start_message, should_compress, body_size, passed_through

            if message["type"] == "http.response.start":
                status = message.get("status", 200)
                raw_headers = list(message.get("headers") or ())
                hdrs = {k.lower(): v.decode("latin-1", "ignore") for k, v in raw_headers}
                ctype = hdrs.get(b"content-type", "")
                already_enc = b"content-encoding" in hdrs
                has_range = b"content-range" in hdrs
                clen_raw = hdrs.get(b"content-length", "")
                clen = int(clen_raw) if clen_raw.isdigit() else None

                if (
                    status == 200
                    and not already_enc
                    and not has_range
                    and self._is_compressible(ctype)
                    and (clen is None or (_GZIP_MIN_BYTES <= clen <= _GZIP_MAX_BYTES))
                ):
                    should_compress = True
                    start_message = message
                    return

                passed_through = True
                await send(message)
                return

            if message["type"] == "http.response.body":
                if not should_compress or passed_through:
                    await send(message)
                    return

                chunk = message.get("body", b"")
                more = bool(message.get("more_body", False))
                body_chunks.append(chunk)
                body_size += len(chunk)

                if body_size > _GZIP_MAX_BYTES:
                    passed_through = True
                    should_compress = False
                    if start_message is not None:
                        await send(start_message)
                        start_message = None
                    await send({"type": "http.response.body", "body": b"".join(body_chunks), "more_body": more})
                    body_chunks.clear()
                    return

                if more:
                    return

                raw_body = b"".join(body_chunks)
                body_chunks.clear()
                assert start_message is not None
                orig_headers = list(start_message.get("headers") or ())

                if len(raw_body) < _GZIP_MIN_BYTES:
                    await send(start_message)
                    await send({"type": "http.response.body", "body": raw_body, "more_body": False})
                    return

                if len(raw_body) > 32768:
                    compressed = await asyncio.to_thread(gzip.compress, raw_body, 6)
                else:
                    compressed = gzip.compress(raw_body, compresslevel=6)
                if len(compressed) >= len(raw_body):
                    await send(start_message)
                    await send({"type": "http.response.body", "body": raw_body, "more_body": False})
                    return

                new_headers: list[tuple[bytes, bytes]] = []
                vary_values: list[str] = []
                for k, v in orig_headers:
                    kl = k.lower()
                    if kl == b"content-length":
                        continue
                    if kl == b"vary":
                        vary_values.append(v.decode("latin-1", "ignore"))
                        continue
                    new_headers.append((k, v))

                if not any("accept-encoding" in v.lower() for v in vary_values):
                    vary_values.append("Accept-Encoding")
                new_headers.append((b"vary", ", ".join(vary_values).encode("latin-1")))
                new_headers.append((b"content-encoding", b"gzip"))
                new_headers.append((b"content-length", str(len(compressed)).encode("ascii")))

                await send({"type": "http.response.start", "status": start_message["status"], "headers": new_headers})
                await send({"type": "http.response.body", "body": compressed, "more_body": False})
                return

            await send(message)

        await self.app(scope, receive, send_wrapper)


def _is_https_request(request: Request) -> bool:
    xfp = request.headers.get("x-forwarded-proto", "").split(",")[0].strip().lower()
    if xfp in ("https", "http"):
        return xfp == "https"
    return request.url.scheme == "https"


def _public_base_url(request: Request) -> str:
    if config.SITE_URL.startswith(("http://", "https://")):
        return config.SITE_URL
    proto = "https" if _is_https_request(request) else "http"
    xfh = request.headers.get("x-forwarded-host", "").split(",")[0].strip() if config._IS_CLOUD_HTTPS else ""
    host = xfh or request.headers.get("host", "").strip()
    if host and _SAFE_HOST_RE.fullmatch(host):
        return f"{proto}://{host}"
    return f"{proto}://127.0.0.1:{config.PORT}"


def _safe_json_ld_str(val: str) -> str:
    return json.dumps(val, ensure_ascii=False).replace("</", "<\\/")


def _render_index_html(request: Request) -> str:
    global _index_cache
    index_path = config.BASE_DIR / "index.html"
    if not index_path.is_file():
        raise HTTPException(status_code=404, detail="index.html not found")
    st = index_path.stat()
    sig = (st.st_mtime_ns, st.st_size)
    if _index_cache is None or _index_cache[0] != sig:
        _index_cache = (sig, index_path.read_text(encoding="utf-8"))
    html_text = _index_cache[1]
    base = _public_base_url(request)
    safe_base = html_lib.escape(base, quote=True)
    safe_home = f"{safe_base}/"
    safe_og_img = f"{safe_base}/assets/images/studio-avize1-dual.jpg"
    html_text = html_text.replace('<link rel="canonical" href="/" />', f'<link rel="canonical" href="{safe_home}" />', 1)
    html_text = html_text.replace('<meta property="og:url" content="/" />', f'<meta property="og:url" content="{safe_home}" />', 1)
    html_text = html_text.replace(
        '<meta property="og:image" content="assets/images/studio-avize1-dual.jpg" />',
        f'<meta property="og:image" content="{safe_og_img}" />',
        1,
    )
    html_text = html_text.replace(
        '<meta name="twitter:image" content="assets/images/studio-avize1-dual.jpg" />',
        f'<meta name="twitter:image" content="{safe_og_img}" />',
        1,
    )
    html_text = html_text.replace(
        '"url": "/",',
        f'"url": "{safe_home}",',
        1,
    )
    html_text = html_text.replace(
        '"image": "assets/images/studio-avize1-dual.jpg",',
        f'"image": "{safe_og_img}",',
        1,
    )
    try:
        if _db_initialized and db.DB_PATH.is_file():
            with db.get_db() as conn:
                s = db.get_settings(conn)
            phone_clean = re.sub(r"[^\d+]", "", str(s.get("phone") or "").strip())
            if phone_clean:
                html_text = html_text.replace(
                    '"telephone": "+99363752949",',
                    f'"telephone": {_safe_json_ld_str(phone_clean)},',
                    1,
                )
            addr_obj = s.get("address")
            addr_tm = str(addr_obj.get("tm") if isinstance(addr_obj, dict) else "").strip()
            if addr_tm:
                html_text = html_text.replace(
                    '"streetAddress": "Halkalaýyn köçesi, «Aýdyň mekan» bazary",',
                    f'"streetAddress": {_safe_json_ld_str(addr_tm)},',
                    1,
                )
    except Exception:
        pass
    return html_text


def _ensure_upload_dirs() -> None:
    for sub in ("images", "models", "videos"):
        (config.UPLOAD_DIR / sub).mkdir(parents=True, exist_ok=True)


def _init_db_once() -> None:
    global _db_initialized
    if not _db_initialized:
        db.init_db()
        _db_initialized = True


def _detect_lan_ipv4() -> str | None:
    """Makinenin mevcut yerel LAN IPv4 adresini (RFC1918) otomatik algılar."""
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            s.connect(("10.255.255.255", 1))
            candidate = s.getsockname()[0]
        ip = ipaddress.ip_address(candidate)
        if ip.is_private and not ip.is_loopback and not ip.is_link_local:
            return candidate
    except OSError:
        pass
    try:
        for info in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET):
            candidate = info[4][0]
            try:
                ip = ipaddress.ip_address(candidate)
            except ValueError:
                continue
            if ip.is_private and not ip.is_loopback and not ip.is_link_local:
                return candidate
    except OSError:
        pass
    return None


def _configure_app_logging() -> None:
    ys_logger = logging.getLogger("ys")
    ys_logger.setLevel(logging.INFO)
    if not ys_logger.handlers:
        handler = logging.StreamHandler()
        handler.setFormatter(logging.Formatter("%(levelname)s [%(name)s] %(message)s"))
        ys_logger.addHandler(handler)
    ys_logger.propagate = False


@asynccontextmanager
async def lifespan(_app: FastAPI):
    _configure_app_logging()
    _ensure_upload_dirs()
    _init_db_once()
    diag = mailer.get_mail_diagnostics()
    if diag["configured"]:
        log.info(
            "E-posta 2FA hazır: provider=%s (providers=%s) -> %s",
            diag["active_provider"],
            ",".join(diag["providers"]),
            diag["recipient"],
        )
    else:
        log.warning(
            "E-posta 2FA yapılandırılmadı (providers=%s, recipient_set=%s, DEV_PRINT_CODES=%s)",
            ",".join(diag["providers"]) or "none",
            diag["recipient_set"],
            config.DEV_PRINT_CODES,
        )
    yield


app = FastAPI(
    title="Ýagty Şäher Showroom",
    docs_url=None,
    redoc_url=None,
    openapi_url=None,
    lifespan=lifespan,
)


@app.middleware("http")
async def security_and_cache_headers(request: Request, call_next):
    try:
        response = await call_next(request)
    except Exception:
        log.exception("Unhandled server error on %s %s", request.method, request.url.path)
        if request.url.path.startswith("/api/"):
            response = JSONResponse(status_code=500, content={"detail": {"error": "server_error"}})
        else:
            response = PlainTextResponse("Internal Server Error", status_code=500)

    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "SAMEORIGIN")
    response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    response.headers.setdefault("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
    if _is_https_request(request):
        response.headers.setdefault("Strict-Transport-Security", "max-age=31536000; includeSubDomains")

    ctype = (response.headers.get("content-type") or "").lower()
    if ctype.startswith("text/html"):
        response.headers.setdefault("Content-Security-Policy", _CSP_HTML)

    path = request.url.path
    if path in ("/", "/index.html") or path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate, max-age=0"
    elif path.startswith("/js/vendor/"):
        # Üçüncü parti sabit kütüphaneler ve Draco WASM decoder -> 7 gün önbellek
        response.headers["Cache-Control"] = "public, max-age=604800"
    elif path.startswith(("/css/", "/js/")):
        # ETag doğrulamalı yeniden kontrol: mobil tarayıcılarda eski CSS/JS önbellekte kalmaz
        response.headers["Cache-Control"] = "no-cache"
    elif path.startswith("/uploads/") or path.startswith("/assets/fonts/"):
        # Yüklenen dosyalar rastgele UUID adına, yerel fontlar sabit sürüm adına sahiptir -> uzun önbellek
        response.headers["Cache-Control"] = "public, max-age=31536000, immutable"
    elif path.startswith(("/assets/", "/OPTIMIZED/", "/optimized/", "/models_3d_new/")) or path in (
        "/favicon.ico",
        "/favicon.svg",
        "/robots.txt",
        "/sitemap.xml",
    ):
        response.headers["Cache-Control"] = "public, max-age=86400"
    return response


# Dış katman: HTML/CSS/JS/JSON/GLB yanıtlarını sıkıştırır, video Range/JPEG'e dokunmaz
app.add_middleware(SelectiveGZipMiddleware)


_NOT_FOUND_HTML = """<!DOCTYPE html>
<html lang="tk">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="robots" content="noindex" />
  <title>404 — Ýagty Şäher</title>
  <style>
    *{box-sizing:border-box;margin:0;padding:0}
    body{min-height:100vh;display:grid;place-items:center;padding:24px;background:radial-gradient(circle at 50% 25%,#1e1913 0%,#0c0b0a 70%);color:#f4eee4;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;text-align:center}
    .card{max-width:480px;padding:40px 32px;border-radius:26px;background:rgba(24,21,17,.92);border:1px solid rgba(217,190,137,.28);box-shadow:0 24px 64px rgba(0,0,0,.6)}
    .code{font-size:3.6rem;letter-spacing:.08em;color:#e7cf9e;font-family:Georgia,serif;line-height:1}
    h1{margin:14px 0 10px;font-size:1.35rem;font-weight:500;color:#f6efe2}
    p{color:rgba(244,238,228,.76);font-size:.94rem;line-height:1.6;margin-bottom:24px}
    .actions{display:flex;flex-wrap:wrap;gap:10px;justify-content:center}
    a{display:inline-flex;align-items:center;justify-content:center;padding:11px 22px;border-radius:999px;font-size:.9rem;font-weight:600;text-decoration:none;transition:transform .2s ease}
    .primary{background:linear-gradient(135deg,#efe0c2,#d4b47c);color:#14120f}
    .soft{border:1px solid rgba(217,190,137,.36);color:#efe0c2;background:rgba(217,190,137,.08)}
    a:hover{transform:translateY(-1px)}
  </style>
</head>
<body>
  <main class="card">
    <div class="code">404</div>
    <h1>Sahypa tapylmady · Страница не найдена · Page Not Found</h1>
    <p>Gözleýän sahypaňyz ýok ýa-da göçürilen bolmagy mümkin. «Ýagty Şäher» baş sahypasyna we kolleksiýa dolanyp bilersiňiz.</p>
    <div class="actions">
      <a class="primary" href="/">Baş sahypa / На главную</a>
      <a class="soft" href="/#catalog">Kolleksiýa / Каталог</a>
    </div>
  </main>
</body>
</html>"""


@app.exception_handler(StarletteHTTPException)
async def custom_http_exception_handler(request: Request, exc: StarletteHTTPException):
    if exc.status_code == 404 and not request.url.path.startswith("/api/"):
        accept = request.headers.get("accept", "")
        if "text/html" in accept or "*/*" in accept or not accept:
            return HTMLResponse(content=_NOT_FOUND_HTML, status_code=404)
    return JSONResponse(status_code=exc.status_code, content={"detail": exc.detail})


@app.get("/api/health", include_in_schema=False)
def health() -> dict[str, bool]:
    return {"ok": True}


@app.head("/api/health", include_in_schema=False)
def health_head() -> Response:
    return Response(status_code=200)


app.include_router(public_router)
app.include_router(admin_router)

# Linux bulut konteynerlerinde 3D .glb, Draco .wasm, yerel .woff2 ve modern medya MIME türlerini garanti altına al
mimetypes.add_type("model/gltf-binary", ".glb")
mimetypes.add_type("application/wasm", ".wasm")
mimetypes.add_type("font/woff2", ".woff2")
mimetypes.add_type("image/webp", ".webp")
mimetypes.add_type("video/mp4", ".mp4")
mimetypes.add_type("video/webm", ".webm")

_ensure_upload_dirs()
for folder_name in ("css", "js", "assets"):
    folder_path = config.BASE_DIR / folder_name
    if folder_path.is_dir():
        app.mount(f"/{folder_name}", StaticFiles(directory=str(folder_path)), name=folder_name)
app.mount("/uploads", StaticFiles(directory=str(config.UPLOAD_DIR)), name="uploads")

# Linux büyük/küçük harf duyarlılığına karşı hem kanonik /OPTIMIZED hem /optimized bağla
_optimized_dir = next(
    (p for p in (config.BASE_DIR / "OPTIMIZED", config.BASE_DIR / "optimized") if p.is_dir()),
    None,
)
if _optimized_dir is not None:
    app.mount("/OPTIMIZED", StaticFiles(directory=str(_optimized_dir)), name="OPTIMIZED")
    app.mount("/optimized", StaticFiles(directory=str(_optimized_dir)), name="optimized")

_models_new_dir = config.BASE_DIR / "models_3d_new"
_models_new_dir.mkdir(parents=True, exist_ok=True)
app.mount("/models_3d_new", StaticFiles(directory=str(_models_new_dir)), name="models_3d_new")


@app.get("/favicon.ico", include_in_schema=False)
@app.get("/favicon.svg", include_in_schema=False)
def serve_favicon() -> Response:
    return Response(content=_FAVICON_SVG, media_type="image/svg+xml")


@app.head("/favicon.ico", include_in_schema=False)
@app.head("/favicon.svg", include_in_schema=False)
def serve_favicon_head() -> Response:
    return Response(status_code=200, media_type="image/svg+xml")


@app.get("/robots.txt", include_in_schema=False)
def serve_robots(request: Request) -> PlainTextResponse:
    base = _public_base_url(request)
    body = f"User-agent: *\nAllow: /\nDisallow: /api/\nSitemap: {base}/sitemap.xml\n"
    return PlainTextResponse(content=body)


@app.head("/robots.txt", include_in_schema=False)
def serve_robots_head() -> Response:
    return Response(status_code=200, media_type="text/plain; charset=utf-8")


@app.get("/sitemap.xml", include_in_schema=False)
def serve_sitemap(request: Request) -> Response:
    base = html_lib.escape(_public_base_url(request), quote=True)
    index_path = config.BASE_DIR / "index.html"
    mtime = index_path.stat().st_mtime if index_path.is_file() else datetime.now(timezone.utc).timestamp()
    lastmod = datetime.fromtimestamp(mtime, tz=timezone.utc).strftime("%Y-%m-%d")
    xml = (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
        "  <url>\n"
        f"    <loc>{base}/</loc>\n"
        f"    <lastmod>{lastmod}</lastmod>\n"
        "    <changefreq>weekly</changefreq>\n"
        "    <priority>1.0</priority>\n"
        "  </url>\n"
        "</urlset>\n"
    )
    return Response(content=xml, media_type="application/xml; charset=utf-8")


@app.head("/sitemap.xml", include_in_schema=False)
def serve_sitemap_head() -> Response:
    return Response(status_code=200, media_type="application/xml; charset=utf-8")


@app.get("/", include_in_schema=False)
@app.get("/index.html", include_in_schema=False)
def serve_index(request: Request) -> HTMLResponse:
    return HTMLResponse(content=_render_index_html(request))


@app.head("/", include_in_schema=False)
@app.head("/index.html", include_in_schema=False)
def serve_index_head() -> Response:
    index_path = config.BASE_DIR / "index.html"
    if not index_path.exists():
        raise HTTPException(status_code=404, detail="index.html not found")
    return Response(status_code=200, media_type="text/html; charset=utf-8")


def _open_browser_soon(port: int) -> None:
    try:
        webbrowser.open(f"http://127.0.0.1:{port}")
    except Exception:
        pass


if __name__ == "__main__":
    _init_db_once()
    with db.get_db() as conn:
        has_director = bool(conn.execute("SELECT 1 FROM users WHERE role = 'director'").fetchone())
        product_count = conn.execute("SELECT COUNT(*) FROM products").fetchone()[0]

    print("=" * 60)
    print("Ýagty Şäher saýty başlady!")
    if config.HOST in ("0.0.0.0", "::", ""):
        lan_ip = _detect_lan_ipv4()
        print(f"Yerel      : http://127.0.0.1:{config.PORT}")
        if lan_ip:
            print(f"LAN Wi-Fi  : http://{lan_ip}:{config.PORT}")
        else:
            print(f"Salgy      : http://{config.HOST}:{config.PORT}")
    else:
        print(f"Salgy      : http://{config.HOST}:{config.PORT}")
    print(f"Harytlar   : {product_count} önüm (SQLite)")
    mail_provider = mailer.active_provider()
    print(
        f"E-poçta 2FA: {'AÇYK [' + mail_provider.upper() + '] -> ' + config.ADMIN_CODE_EMAIL if (mailer.is_configured() and config.ADMIN_CODE_EMAIL) else 'TEST MODY (kod konsola ýazylar)'}"
    )
    print(f"Terjime AI : {'AÇYK (' + config.GEMINI_MODEL + ')' if translate.is_enabled() else 'ÝAPYK (GEMINI_API_KEY ýok)'}")
    if not has_director:
        print("-" * 60)
        print("[!] Heniz Müdür hasaby döredilmedi!")
        print("    Başga terminalda şu buýrugy ýerine ýetiriň:")
        print("      python manage.py create-director")
    print("=" * 60)

    if config.OPEN_BROWSER:
        threading.Timer(1.2, _open_browser_soon, args=(config.PORT,)).start()

    uvicorn.run(
        app,
        host=config.HOST,
        port=config.PORT,
        reload=False,
        proxy_headers=True,
        forwarded_allow_ips=config.FORWARDED_ALLOW_IPS,
    )
