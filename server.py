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

import ipaddress
import mimetypes
import socket
import threading
import webbrowser
from contextlib import asynccontextmanager

import uvicorn
from fastapi import FastAPI, HTTPException, Request, Response
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from starlette.exceptions import HTTPException as StarletteHTTPException

from backend import config, db, translate
from backend.api import admin_router, public_router

_db_initialized = False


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


@asynccontextmanager
async def lifespan(_app: FastAPI):
    _ensure_upload_dirs()
    _init_db_once()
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
    response = await call_next(request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "SAMEORIGIN")
    response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    path = request.url.path
    if path in ("/", "/index.html") or path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate, max-age=0"
    elif path.startswith(("/css/", "/js/")):
        # ETag doğrulamalı yeniden kontrol: mobil tarayıcılarda eski CSS/JS önbellekte kalmaz
        response.headers["Cache-Control"] = "no-cache"
    elif path.startswith(("/assets/", "/OPTIMIZED/", "/optimized/")):
        response.headers["Cache-Control"] = "public, max-age=86400"
    return response


_NOT_FOUND_HTML = """<!DOCTYPE html>
<html lang="tk">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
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

# Linux bulut konteynerlerinde 3D .glb ve modern medya MIME türlerini garanti altına al
mimetypes.add_type("model/gltf-binary", ".glb")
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


@app.get("/", include_in_schema=False)
@app.get("/index.html", include_in_schema=False)
def serve_index() -> FileResponse:
    index_path = config.BASE_DIR / "index.html"
    if not index_path.exists():
        raise HTTPException(status_code=404, detail="index.html not found")
    return FileResponse(str(index_path), media_type="text/html; charset=utf-8")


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
    print(f"E-poçta 2FA: {'AÇYK -> ' + config.ADMIN_CODE_EMAIL if (config.SMTP_USER and config.SMTP_PASS and config.ADMIN_CODE_EMAIL) else 'TEST MODY (kod konsola ýazylar)'}")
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
