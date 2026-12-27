"""
Ýagty Şäher — Ayarlar (config.py)
---------------------------------
Tüm ayarlar .env dosyasından veya ortam değişkenlerinden okunur.
Örnek için: .env.example
"""

from __future__ import annotations

import os
import secrets
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent


def _load_dotenv(path: Path) -> None:
    """Basit .env okuyucu (ek paket gerektirmez). Mevcut ortam değişkenlerini ezmez."""
    if not path.is_file():
        return
    for raw in path.read_text(encoding="utf-8-sig").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        value = value.strip()
        if len(value) >= 2 and value[0] == value[-1] and value[0] in "\"'":
            value = value[1:-1]
        os.environ.setdefault(key, value)


_load_dotenv(BASE_DIR / ".env")


def _resolve_dir(env_name: str, default: Path) -> Path:
    raw = os.getenv(env_name, "").strip()
    if not raw:
        return default
    p = Path(raw).expanduser()
    return p if p.is_absolute() else (BASE_DIR / p)


# Kalıcı disk (Render / Railway) desteği: STORAGE_DIR veya ayrı DATA_DIR / UPLOAD_DIR tanımlanabilir.
_STORAGE_ROOT = _resolve_dir("STORAGE_DIR", BASE_DIR)
DATA_DIR = _resolve_dir("DATA_DIR", _STORAGE_ROOT / "data")
UPLOAD_DIR = _resolve_dir("UPLOAD_DIR", _STORAGE_ROOT / "uploads")


def _bool(name: str, default: bool = False) -> bool:
    val = os.getenv(name)
    if val is None:
        return default
    return val.strip().lower() in ("1", "true", "yes", "on")


def _int(name: str, default: int) -> int:
    try:
        return int(os.getenv(name, str(default)))
    except ValueError:
        return default


# --- Sunucu ------------------------------------------------------------------
_IS_CLOUD_HTTPS = bool(
    os.getenv("RENDER")
    or os.getenv("RENDER_EXTERNAL_URL")
    or os.getenv("RAILWAY_ENVIRONMENT")
    or os.getenv("RAILWAY_PUBLIC_DOMAIN")
    or os.getenv("FLY_APP_NAME")
    or os.getenv("KOYEB_PUBLIC_DOMAIN")
    or os.getenv("DYNO")
)
HOST = os.getenv("HOST", "0.0.0.0" if _IS_CLOUD_HTTPS else "127.0.0.1")
PORT = _int("PORT", 8000)
# Kanonik site adresi (OG önizleme, canonical ve sitemap.xml için; ör. https://yagtysaher.tm)
SITE_URL = (
    os.getenv("SITE_URL", "").strip()
    or os.getenv("RENDER_EXTERNAL_URL", "").strip()
    or (f"https://{os.getenv('RAILWAY_PUBLIC_DOMAIN', '').strip()}" if os.getenv("RAILWAY_PUBLIC_DOMAIN", "").strip() else "")
).rstrip("/")
# Üretimde (HTTPS arkasında) 1 yapın; yerelde / LAN HTTP (192.168.x.x) için 0 bırakın.
COOKIE_SECURE = _bool("COOKIE_SECURE", _IS_CLOUD_HTTPS)
# LAN HTTP erişimi ve normal gezinme uyumu için SameSite=Lax (isteğe göre Strict).
_RAW_SAMESITE = os.getenv("COOKIE_SAMESITE", "lax").strip().lower()
COOKIE_SAMESITE = _RAW_SAMESITE if _RAW_SAMESITE in ("lax", "strict") else "lax"
# Geliştirme modunda tarayıcı otomatik açılır.
OPEN_BROWSER = _bool("OPEN_BROWSER", not _IS_CLOUD_HTTPS)
# Ters vekil (Nginx/Caddy/Render/Railway) arkasında gerçek istemci IP'si için güvenilen proxy IP'leri.
FORWARDED_ALLOW_IPS = os.getenv("FORWARDED_ALLOW_IPS", "*" if _IS_CLOUD_HTTPS else "127.0.0.1")

# --- E-posta (doğrulama kodu) --------------------------------------------------
# Öncelik (MAIL_PROVIDER=auto):
#   1) Resend HTTP API (RESEND_API_KEY) — port 443 HTTPS, Render/bulut ücretsiz katman uyumlu
#   2) Brevo HTTP API (BREVO_API_KEY)   — port 443 HTTPS
#   3) Klasik SMTP (SMTP_USER/SMTP_PASS) — yerel/VPS veya ücretli bulut planı
MAIL_PROVIDER = os.getenv("MAIL_PROVIDER", "auto").strip().lower()
RESEND_API_KEY = os.getenv("RESEND_API_KEY", "").strip()
RESEND_FROM = os.getenv("RESEND_FROM", "").strip() or "Yagty Saher <onboarding@resend.dev>"
BREVO_API_KEY = os.getenv("BREVO_API_KEY", "").strip()
BREVO_FROM_EMAIL = os.getenv("BREVO_FROM_EMAIL", "").strip()
BREVO_FROM_NAME = os.getenv("BREVO_FROM_NAME", "Yagty Saher").strip() or "Yagty Saher"

SMTP_HOST = os.getenv("SMTP_HOST", "smtp.gmail.com").strip()
SMTP_PORT = _int("SMTP_PORT", 465)
SMTP_USER = os.getenv("SMTP_USER", "").strip()
SMTP_PASS = os.getenv("SMTP_PASS", "").strip()
SMTP_FROM = os.getenv("SMTP_FROM", SMTP_USER).strip()
# Tüm giriş kodları bu adrese gider (Müdür onayı gibi çalışır).
ADMIN_CODE_EMAIL = (
    os.getenv("ADMIN_CODE_EMAIL", "").strip()
    or os.getenv("ADMIN_OWNER_EMAIL", "").strip()
    or SMTP_USER
)
_HAS_MAIL_TRANSPORT = bool(
    RESEND_API_KEY
    or BREVO_API_KEY
    or (SMTP_USER and SMTP_PASS)
)
# E-posta sağlayıcısı ayarlı değilse kod sunucu konsoluna yazılır (SADECE geliştirme için).
DEV_PRINT_CODES = _bool("DEV_PRINT_CODES", not _HAS_MAIL_TRANSPORT)

# --- Gemini (otomatik çeviri) ------------------------------------------------
GEMINI_API_KEY = os.getenv("GEMINI_API_KEY", "")
GEMINI_MODEL = os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite")

# --- Bulut / Render ilk Müdür hesabı (isteğe bağlı, sadece DB'de Müdür yoksa) -
DIRECTOR_USERNAME = os.getenv("DIRECTOR_USERNAME", "").strip()
DIRECTOR_PASSWORD = os.getenv("DIRECTOR_PASSWORD", "").strip()
DIRECTOR_DISPLAY_NAME = os.getenv("DIRECTOR_DISPLAY_NAME", "").strip()

# --- Güvenlik kuralları --------------------------------------------------------
MAX_ADMINS = 3  # + 1 Müdür (3 sabit Admin Bölmesi: 1, 2, 3)
ADMIN_SLOTS = (1, 2, 3)
CODE_TTL_SECONDS = 10 * 60
REQUEST_TTL_SECONDS = 10 * 60
APPROVED_CLAIM_GRACE_SECONDS = 180
ONLINE_THRESHOLD_SECONDS = 45
CODE_RESEND_COOLDOWN = 60
CODE_MAX_SENDS = 3
FAILS_PER_STAGE = 5
LOCK_FIRST_SECONDS = 5 * 60   # ilk 5 yanlış -> 5 dk
LOCK_LATER_SECONDS = 15 * 60  # sonraki her 5 yanlış -> 15 dk
LOCK_RESET_AFTER = 24 * 3600  # 24 saat temiz kalırsa sayaç sıfırlanır

SESSION_SHORT_SECONDS = 12 * 3600          # "beni hatırla" yok
SESSION_REMEMBER_SECONDS = 7 * 24 * 3600    # "beni hatırla" var
SESSION_TRUSTED_SECONDS = 365 * 24 * 3600   # Müdürün güvenilir cihazı
DEVICE_COOKIE_SECONDS = 400 * 24 * 3600     # tarayıcıların izin verdiği en uzun süre

SESSION_COOKIE = "ys_admin"
DEVICE_COOKIE = "ys_device"
CSRF_HEADER = "x-ys-request"

# --- Yükleme limitleri ---------------------------------------------------------
MAX_IMAGE_BYTES = 8 * 1024 * 1024
MAX_MODEL_BYTES = 50 * 1024 * 1024
MAX_VIDEO_BYTES = 150 * 1024 * 1024

CATEGORIES = ("crystal", "modern", "duplex", "sconce")


def _load_secret() -> str:
    env_secret = os.getenv("SECRET_KEY", "").strip()
    if len(env_secret) >= 32:
        return env_secret
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    path = DATA_DIR / "secret.key"
    if path.is_file():
        value = path.read_text(encoding="ascii").strip()
        if len(value) >= 32:
            return value
    value = secrets.token_hex(32)
    path.write_text(value, encoding="ascii")
    try:
        os.chmod(path, 0o600)
    except OSError:
        pass
    return value


SECRET_KEY = _load_secret()
