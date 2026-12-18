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

import threading
import webbrowser
from contextlib import asynccontextmanager

import uvicorn
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from backend import config, db, translate
from backend.api import admin_router, public_router


def _ensure_upload_dirs() -> None:
    for sub in ("images", "models", "videos"):
        (config.UPLOAD_DIR / sub).mkdir(parents=True, exist_ok=True)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    _ensure_upload_dirs()
    db.init_db()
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
    return response


@app.get("/api/health", include_in_schema=False)
def health() -> dict[str, bool]:
    return {"ok": True}


app.include_router(public_router)
app.include_router(admin_router)

_ensure_upload_dirs()
for folder_name in ("css", "js", "assets", "OPTIMIZED", "uploads"):
    folder_path = config.BASE_DIR / folder_name
    if folder_path.is_dir():
        app.mount(f"/{folder_name}", StaticFiles(directory=str(folder_path)), name=folder_name)


@app.get("/", include_in_schema=False)
@app.get("/index.html", include_in_schema=False)
def serve_index() -> FileResponse:
    index_path = config.BASE_DIR / "index.html"
    if not index_path.exists():
        raise HTTPException(status_code=404, detail="index.html not found")
    return FileResponse(str(index_path), media_type="text/html; charset=utf-8")


def _open_browser_soon(port: int) -> None:
    try:
        webbrowser.open(f"http://127.0.0.1:{port}")
    except Exception:
        pass


if __name__ == "__main__":
    db.init_db()
    with db.get_db() as conn:
        has_director = bool(conn.execute("SELECT 1 FROM users WHERE role = 'director'").fetchone())
        product_count = conn.execute("SELECT COUNT(*) FROM products").fetchone()[0]

    print("=" * 60)
    print("Ýagty Şäher saýty başlady!")
    print(f"Salgy      : http://{config.HOST}:{config.PORT}")
    print(f"Harytlar   : {product_count} önüm (SQLite)")
    print(f"E-poçta 2FA: {'AÇYK -> ' + config.ADMIN_CODE_EMAIL if (config.SMTP_USER and config.SMTP_PASS) else 'TEST MODY (kod konsola ýazylar)'}")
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
        "server:app",
        host=config.HOST,
        port=config.PORT,
        reload=False,
        proxy_headers=True,
        forwarded_allow_ips=config.FORWARDED_ALLOW_IPS,
    )
