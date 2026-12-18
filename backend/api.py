"""
Ýagty Şäher — API uçları (api.py)

Herkese açık:
  GET  /api/catalog            -> ürün listesi
  GET  /api/settings           -> telefon, adres, saatler, video

Admin (çerez oturumu + X-YS-Request başlığı):
  POST /api/admin/login        -> kullanıcı adı + şifre  (kod e-postaya gider)
  POST /api/admin/verify       -> 6 haneli kod
  POST /api/admin/resend       -> kodu yeniden gönder
  POST /api/admin/logout
  GET  /api/admin/me
  POST /api/admin/password     -> kendi şifresini değiştir
  ...  /api/admin/products     -> ürün ekle / düzenle / stok / sil      (Admin + Müdür)
  POST /api/admin/upload/{kind}-> image | model (Admin) · video | poster (Müdür)
  POST /api/admin/translate    -> TM -> RU/EN (Gemini)
  ...  /api/admin/settings | users | devices | audit                     (sadece Müdür)
"""

from __future__ import annotations

import json
import re
import secrets
import sqlite3
import time
import uuid
from collections import defaultdict, deque
from typing import Any
from urllib.parse import urlparse

from fastapi import APIRouter, Depends, File, HTTPException, Request, Response, UploadFile
from pydantic import BaseModel, Field

from . import config, db, mailer, security, translate

public_router = APIRouter(prefix="/api")
admin_router = APIRouter(prefix="/api/admin")


# ===========================================================================
# Yardımcılar
# ===========================================================================


def fail(status: int, error: str, **extra: Any) -> HTTPException:
    return HTTPException(status_code=status, detail={"error": error, **extra})


def client_ip(request: Request) -> str:
    return (request.client.host if request.client else "") or "unknown"


def user_agent(request: Request) -> str:
    return request.headers.get("user-agent", "")[:300]


def _norm_host(value: str) -> str:
    value = value.strip().lower()
    if value.endswith(":80"):
        return value[:-3]
    if value.endswith(":443"):
        return value[:-4]
    return value


def check_csrf(request: Request) -> None:
    """Çerezle kimlik doğrulanan isteklerde başka sitelerden gelen sahte istekleri engeller."""
    if request.method in ("GET", "HEAD", "OPTIONS"):
        return
    if request.headers.get(config.CSRF_HEADER) != "1":
        raise fail(403, "csrf")
    origin = request.headers.get("origin")
    if origin:
        host = request.headers.get("host", "")
        if _norm_host(urlparse(origin).netloc) != _norm_host(host):
            raise fail(403, "csrf")


def set_cookie(response: Response, name: str, value: str, max_age: int | None) -> None:
    response.set_cookie(
        name, value, max_age=max_age, httponly=True, secure=config.COOKIE_SECURE,
        samesite="strict", path="/",
    )


def public_user(user: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": user["id"],
        "username": user["username"],
        "display_name": user["display_name"],
        "role": user["role"],
    }


def current_user(request: Request) -> dict[str, Any]:
    check_csrf(request)
    with db.get_db() as conn:
        user = security.load_session(conn, request.cookies.get(config.SESSION_COOKIE))
    if not user:
        raise fail(401, "not_authenticated")
    return user


def director_only(user: dict[str, Any] = Depends(current_user)) -> dict[str, Any]:
    if user["role"] != "director":
        raise fail(403, "director_only")
    return user


# ===========================================================================
# Herkese açık uçlar
# ===========================================================================

PUBLIC_SETTING_KEYS = (
    "phone", "whatsapp", "address", "hours", "instagram",
    "hero_video", "hero_poster", "atelier_image",
    "banner_badge", "banner_title", "banner_accent", "banner_desc",
)


@public_router.get("/catalog")
def public_catalog(response: Response) -> dict[str, Any]:
    response.headers["Cache-Control"] = "no-store"
    with db.get_db() as conn:
        return {"products": db.list_products(conn)}


@public_router.get("/settings")
def public_settings(response: Response) -> dict[str, Any]:
    response.headers["Cache-Control"] = "no-store"
    with db.get_db() as conn:
        data = db.get_settings(conn)
    return {"settings": {k: data.get(k) for k in PUBLIC_SETTING_KEYS}}


# ===========================================================================
# Giriş / çıkış
# ===========================================================================


class LoginIn(BaseModel):
    username: str = Field(min_length=1, max_length=64)
    password: str = Field(min_length=1, max_length=256)
    remember: bool = False
    trust_device: bool = False


class VerifyIn(BaseModel):
    challenge: str = Field(min_length=10, max_length=100)
    code: str = Field(min_length=6, max_length=6)


class ChallengeIn(BaseModel):
    challenge: str = Field(min_length=10, max_length=100)


def _locked(seconds: int) -> HTTPException:
    return fail(429, "locked", retry_after=seconds)


def _finish_login(
    conn: sqlite3.Connection, response: Response, request: Request, user_row: sqlite3.Row,
    remember: bool, trust_device: bool, via: str,
) -> dict[str, Any]:
    ip, ua = client_ip(request), user_agent(request)
    is_director = user_row["role"] == "director"
    if is_director and trust_device:
        ttl, persistent = config.SESSION_TRUSTED_SECONDS, True
    elif remember:
        ttl, persistent = config.SESSION_REMEMBER_SECONDS, True
    else:
        ttl, persistent = config.SESSION_SHORT_SECONDS, False

    token = security.create_session(conn, user_row["id"], ttl, persistent, ip, ua)
    conn.execute("UPDATE users SET last_login_at = ? WHERE id = ?", (time.time(), user_row["id"]))
    set_cookie(response, config.SESSION_COOKIE, token, ttl if persistent else None)

    if is_director and trust_device and via == "code":
        device_token = security.new_token()
        now = time.time()
        conn.execute(
            "INSERT INTO trusted_devices(user_id, token_hash, label, created_at, last_used_at, ip) VALUES (?, ?, ?, ?, ?, ?)",
            (user_row["id"], security.token_hash(device_token), security.describe_user_agent(ua), now, now, ip),
        )
        set_cookie(response, config.DEVICE_COOKIE, device_token, config.DEVICE_COOKIE_SECONDS)
    elif is_director and via == "trusted_device":
        dev_tok = request.cookies.get(config.DEVICE_COOKIE)
        if dev_tok:
            set_cookie(response, config.DEVICE_COOKIE, dev_tok, config.DEVICE_COOKIE_SECONDS)

    user = {k: user_row[k] for k in ("id", "username", "display_name", "role")}
    db.audit(conn, user, "login", details={"via": via, "remember": persistent, "device": security.describe_user_agent(ua)}, ip=ip)
    return {"step": "done", "user": public_user(user)}


@admin_router.post("/login")
def login(body: LoginIn, request: Request, response: Response) -> dict[str, Any]:
    check_csrf(request)
    ip, ua = client_ip(request), user_agent(request)
    username = body.username.strip()
    keys = security.throttle_keys(username, ip)

    with db.get_db() as conn:
        with db.transaction(conn):
            remaining = security.lock_remaining(conn, keys)
            if remaining:
                raise _locked(remaining)

            row = conn.execute("SELECT * FROM users WHERE username = ? AND is_active = 1", (username,)).fetchone()
            ok = security.verify_password(body.password, row["password_hash"]) if row else False
            if not row:
                security.burn_password_time(body.password)
            if not ok:
                lock_for = security.register_failure(conn, keys)
                db.audit(conn, None, "login_failed", target=username[:64], details={"step": "password"}, ip=ip)
                if lock_for:
                    lock_error = _locked(lock_for)
                else:
                    lock_error = None
                left = min(security.attempts_left(conn, k) for k in keys)
        if not ok:
            if lock_error:
                raise lock_error
            raise fail(401, "invalid_credentials", attempts_left=left)

        with db.transaction(conn):
            # Müdürün güvenilir cihazı: şifre doğruysa kod istenmez
            if row["role"] == "director":
                device_id = security.find_trusted_device(conn, row["id"], request.cookies.get(config.DEVICE_COOKIE))
                if device_id:
                    conn.execute("UPDATE trusted_devices SET last_used_at = ?, ip = ? WHERE id = ?", (time.time(), ip, device_id))
                    security.clear_failures(conn, keys)
                    return _finish_login(conn, response, request, row, True, True, "trusted_device")

            challenge_id = secrets.token_urlsafe(24)
            code = security.new_code()
            now = time.time()
            conn.execute(
                "INSERT INTO login_challenges(id, user_id, code_hash, created_at, expires_at, last_sent_at, remember, trust_device, ip, user_agent)"
                " VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                (challenge_id, row["id"], security.code_hash(challenge_id, code), now, now + config.CODE_TTL_SECONDS,
                 now, int(body.remember), int(body.trust_device and row["role"] == "director"), ip, ua),
            )

        try:
            mailer.send_login_code(code, row["display_name"], row["role"], ip,
                                   security.describe_user_agent(ua), config.CODE_TTL_SECONDS // 60)
        except mailer.MailError:
            with db.transaction(conn):
                conn.execute("DELETE FROM login_challenges WHERE id = ?", (challenge_id,))
            raise fail(503, "mail_failed")

    return {
        "step": "code",
        "challenge": challenge_id,
        "expires_in": config.CODE_TTL_SECONDS,
        "resend_in": config.CODE_RESEND_COOLDOWN,
        "sent_to": mailer.mask_email(config.ADMIN_CODE_EMAIL),
    }


def _load_challenge(conn: sqlite3.Connection, challenge_id: str) -> sqlite3.Row:
    ch = conn.execute(
        "SELECT c.*, u.username, u.display_name, u.role, u.is_active FROM login_challenges c"
        " JOIN users u ON u.id = c.user_id WHERE c.id = ?",
        (challenge_id,),
    ).fetchone()
    if not ch or ch["used"] or ch["expires_at"] < time.time() or not ch["is_active"]:
        raise fail(400, "challenge_expired")
    return ch


@admin_router.post("/verify")
def verify(body: VerifyIn, request: Request, response: Response) -> dict[str, Any]:
    check_csrf(request)
    ip = client_ip(request)
    error: HTTPException | None = None
    with db.get_db() as conn:
        with db.transaction(conn):
            ch = _load_challenge(conn, body.challenge)
            keys = security.throttle_keys(ch["username"], ip)
            remaining = security.lock_remaining(conn, keys)
            if remaining:
                raise _locked(remaining)

            code = body.code.strip()
            if code.isdigit() and secrets.compare_digest(security.code_hash(ch["id"], code), ch["code_hash"]):
                conn.execute("UPDATE login_challenges SET used = 1 WHERE id = ?", (ch["id"],))
                security.clear_failures(conn, keys)
                user_row = conn.execute("SELECT * FROM users WHERE id = ?", (ch["user_id"],)).fetchone()
                return _finish_login(conn, response, request, user_row, bool(ch["remember"]), bool(ch["trust_device"]), "code")

            attempts = ch["attempts"] + 1
            conn.execute(
                "UPDATE login_challenges SET attempts = ?, used = CASE WHEN ? >= ? THEN 1 ELSE used END WHERE id = ?",
                (attempts, attempts, config.FAILS_PER_STAGE, ch["id"]),
            )
            lock_for = security.register_failure(conn, keys)
            db.audit(conn, None, "login_failed", target=ch["username"], details={"step": "code"}, ip=ip)
            if lock_for:
                error = _locked(lock_for)
            elif attempts >= config.FAILS_PER_STAGE:
                error = fail(400, "challenge_expired")
            else:
                error = fail(401, "invalid_code", attempts_left=min(security.attempts_left(conn, k) for k in keys))
    raise error


@admin_router.post("/resend")
def resend(body: ChallengeIn, request: Request) -> dict[str, Any]:
    check_csrf(request)
    with db.get_db() as conn:
        with db.transaction(conn):
            ch = _load_challenge(conn, body.challenge)
            now = time.time()
            wait = int(ch["last_sent_at"] + config.CODE_RESEND_COOLDOWN - now)
            if wait > 0:
                raise fail(429, "resend_wait", retry_after=wait)
            if ch["send_count"] >= config.CODE_MAX_SENDS:
                raise fail(429, "resend_limit")
            code = security.new_code()
            conn.execute(
                "UPDATE login_challenges SET code_hash = ?, last_sent_at = ?, send_count = send_count + 1,"
                " expires_at = ? WHERE id = ?",
                (security.code_hash(ch["id"], code), now, now + config.CODE_TTL_SECONDS, ch["id"]),
            )
        try:
            mailer.send_login_code(code, ch["display_name"], ch["role"], client_ip(request),
                                   security.describe_user_agent(user_agent(request)), config.CODE_TTL_SECONDS // 60)
        except mailer.MailError:
            raise fail(503, "mail_failed")
    return {"ok": True, "expires_in": config.CODE_TTL_SECONDS, "resend_in": config.CODE_RESEND_COOLDOWN}


@admin_router.post("/logout")
def logout(request: Request, response: Response) -> dict[str, Any]:
    check_csrf(request)
    token = request.cookies.get(config.SESSION_COOKIE)
    if token:
        with db.get_db() as conn:
            with db.transaction(conn):
                user = security.load_session(conn, token)
                conn.execute("DELETE FROM sessions WHERE token_hash = ?", (security.token_hash(token),))
                if user:
                    db.audit(conn, user, "logout", ip=client_ip(request))
    response.delete_cookie(config.SESSION_COOKIE, path="/")
    return {"ok": True}


def _session_payload(request: Request, response: Response, user: dict[str, Any]) -> dict[str, Any]:
    if user["session_persistent"]:
        tok = request.cookies.get(config.SESSION_COOKIE)
        if tok:
            set_cookie(response, config.SESSION_COOKIE, tok, user["session_ttl"])
    trusted = False
    dev_tok = request.cookies.get(config.DEVICE_COOKIE)
    with db.get_db() as conn:
        admin_count = conn.execute("SELECT COUNT(*) FROM users WHERE role = 'admin'").fetchone()[0]
        if dev_tok and user["role"] == "director":
            dev_id = security.find_trusted_device(conn, user["id"], dev_tok)
            if dev_id:
                trusted = True
                set_cookie(response, config.DEVICE_COOKIE, dev_tok, config.DEVICE_COOKIE_SECONDS)
    return {
        "authenticated": True,
        "user": public_user(user),
        "trusted_device": trusted,
        "features": {
            "translate": translate.is_enabled(),
            "max_admins": config.MAX_ADMINS,
            "admin_count": admin_count,
            "limits": {
                "image_mb": config.MAX_IMAGE_BYTES // (1024 * 1024),
                "model_mb": config.MAX_MODEL_BYTES // (1024 * 1024),
                "video_mb": config.MAX_VIDEO_BYTES // (1024 * 1024),
            },
        },
    }


@admin_router.get("/session")
def session_status(request: Request, response: Response) -> dict[str, Any]:
    """Ziyaretçiler için konsolda 401 hatası üretmeden oturum durumunu kontrol eder."""
    response.headers["Cache-Control"] = "no-store"
    with db.get_db() as conn:
        user = security.load_session(conn, request.cookies.get(config.SESSION_COOKIE))
    if not user:
        return {"authenticated": False}
    return _session_payload(request, response, user)


@admin_router.get("/me")
def me(request: Request, response: Response, user: dict[str, Any] = Depends(current_user)) -> dict[str, Any]:
    response.headers["Cache-Control"] = "no-store"
    return _session_payload(request, response, user)


class PasswordIn(BaseModel):
    current: str = Field(min_length=1, max_length=256)
    new: str = Field(min_length=1, max_length=256)


@admin_router.post("/password")
def change_password(body: PasswordIn, request: Request, user: dict[str, Any] = Depends(current_user)) -> dict[str, Any]:
    problem = security.password_problem(body.new)
    if problem:
        raise fail(400, problem)
    ip = client_ip(request)
    keys = [f"pw:{user['id']}"]
    with db.get_db() as conn:
        with db.transaction(conn):
            remaining = security.lock_remaining(conn, keys)
            if remaining:
                raise _locked(remaining)
            row = conn.execute("SELECT password_hash FROM users WHERE id = ?", (user["id"],)).fetchone()
            ok = security.verify_password(body.current, row["password_hash"])
            if ok:
                conn.execute(
                    "UPDATE users SET password_hash = ?, password_changed_at = ? WHERE id = ?",
                    (security.hash_password(body.new), time.time(), user["id"]),
                )
                # Diğer tüm oturumları kapat (bu oturum açık kalır)
                conn.execute("DELETE FROM sessions WHERE user_id = ? AND token_hash != ?", (user["id"], user["session_hash"]))
                security.clear_failures(conn, keys)
                db.audit(conn, user, "password_changed", ip=ip)
            else:
                security.register_failure(conn, keys)
    if not ok:
        raise fail(400, "wrong_current_password")
    return {"ok": True}


# ===========================================================================
# Ürünler
# ===========================================================================

IMAGE_PATH_RE = re.compile(r"^(assets/images/[\w.\-]+|/uploads/images/[\w.\-]+)$")
GLB_PATH_RE = re.compile(r"^(OPTIMIZED/avize[123]\.glb|/uploads/models/[\w.\-]+\.glb)$")
VIDEO_PATH_RE = re.compile(r"^(assets/videos/[\w.\-]+|/uploads/videos/[\w.\-]+)$")


class I18nText(BaseModel):
    tm: str = Field(default="", max_length=4000)
    ru: str = Field(default="", max_length=4000)
    en: str = Field(default="", max_length=4000)


class ProductIn(BaseModel):
    sku: str = Field(default="", max_length=40)
    category: str
    image: str = Field(max_length=300)
    glbPath: str | None = Field(default=None, max_length=300)
    model3d: str | None = None
    price: str = Field(default="", max_length=40)
    power: str = Field(default="", max_length=80)
    dimensions: str = Field(default="", max_length=80)
    area: str = Field(default="", max_length=40)
    name: I18nText
    material: I18nText = I18nText()
    desc: I18nText = I18nText()
    in_stock: bool = True
    featured: bool = False
    contain: bool = False
    sort_order: int | None = None


def _clean_product(body: ProductIn) -> dict[str, Any]:
    if body.category not in config.CATEGORIES:
        raise fail(400, "invalid_category")
    if not IMAGE_PATH_RE.match(body.image):
        raise fail(400, "invalid_image")
    if body.glbPath and not GLB_PATH_RE.match(body.glbPath):
        raise fail(400, "invalid_model")
    if body.model3d not in (None, "", "1", "2", "3"):
        raise fail(400, "invalid_model")
    if not body.name.tm.strip():
        raise fail(400, "name_required")
    for field in ("name",):
        for lang in ("tm", "ru", "en"):
            if len(getattr(getattr(body, field), lang)) > 120:
                raise fail(400, "name_too_long")
    data = {
        "sku": body.sku.strip(),
        "category": body.category,
        "image": body.image,
        "glbPath": body.glbPath or None,
        "model3d": body.model3d or None,
        "price": body.price.strip(),
        "power": body.power.strip(),
        "dimensions": body.dimensions.strip(),
        "area": body.area.strip(),
        "name": {k: v.strip() for k, v in body.name.model_dump().items()},
        "material": {k: v.strip() for k, v in body.material.model_dump().items()},
        "desc": {k: v.strip() for k, v in body.desc.model_dump().items()},
        "featured": body.featured,
        "contain": body.contain,
    }
    return data


def _get_product(conn: sqlite3.Connection, product_id: str) -> sqlite3.Row:
    row = conn.execute("SELECT * FROM products WHERE id = ?", (product_id,)).fetchone()
    if not row:
        raise fail(404, "product_not_found")
    return row


@admin_router.get("/products")
def admin_products(user: dict[str, Any] = Depends(current_user)) -> dict[str, Any]:
    with db.get_db() as conn:
        rows = conn.execute("SELECT * FROM products ORDER BY sort_order ASC, created_at ASC").fetchall()
        out = []
        for r in rows:
            item = db.product_row_to_dict(r)
            item["_updated_at"] = r["updated_at"]
            item["_updated_by"] = r["updated_by"]
            out.append(item)
    return {"products": out}


@admin_router.post("/products")
def create_product(body: ProductIn, request: Request, user: dict[str, Any] = Depends(current_user)) -> dict[str, Any]:
    data = _clean_product(body)
    pid = "ys-" + secrets.token_hex(4)
    now = time.time()
    with db.get_db() as conn:
        with db.transaction(conn):
            if body.sort_order is None:
                min_order = conn.execute("SELECT COALESCE(MIN(sort_order), 0) FROM products").fetchone()[0]
                sort_order = min_order - 10
            else:
                sort_order = body.sort_order
            conn.execute(
                "INSERT INTO products(id, sort_order, in_stock, data, created_at, updated_at, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?)",
                (pid, sort_order, int(body.in_stock), json.dumps(data, ensure_ascii=False), now, now, user["username"]),
            )
            db.audit(conn, user, "product_created", target=pid, details={"name": data["name"]["tm"]}, ip=client_ip(request))
            product = db.product_row_to_dict(_get_product(conn, pid))
    return {"product": product}


@admin_router.put("/products/{product_id}")
def update_product(product_id: str, body: ProductIn, request: Request, user: dict[str, Any] = Depends(current_user)) -> dict[str, Any]:
    data = _clean_product(body)
    with db.get_db() as conn:
        with db.transaction(conn):
            row = _get_product(conn, product_id)
            old = json.loads(row["data"])
            merged = {**old, **data}  # 'studio' gibi panelde olmayan alanlar korunur
            changed = sorted(k for k in data if old.get(k) != data[k])
            if row["in_stock"] != int(body.in_stock):
                changed.append("in_stock")
            sort_order = row["sort_order"] if body.sort_order is None else body.sort_order
            conn.execute(
                "UPDATE products SET data = ?, in_stock = ?, sort_order = ?, updated_at = ?, updated_by = ? WHERE id = ?",
                (json.dumps(merged, ensure_ascii=False), int(body.in_stock), sort_order, time.time(), user["username"], product_id),
            )
            db.audit(conn, user, "product_updated", target=product_id,
                     details={"name": merged["name"]["tm"], "changed": changed}, ip=client_ip(request))
            product = db.product_row_to_dict(_get_product(conn, product_id))
    return {"product": product}


class StockIn(BaseModel):
    in_stock: bool


@admin_router.patch("/products/{product_id}/stock")
def set_stock(product_id: str, body: StockIn, request: Request, user: dict[str, Any] = Depends(current_user)) -> dict[str, Any]:
    with db.get_db() as conn:
        with db.transaction(conn):
            row = _get_product(conn, product_id)
            conn.execute(
                "UPDATE products SET in_stock = ?, updated_at = ?, updated_by = ? WHERE id = ?",
                (int(body.in_stock), time.time(), user["username"], product_id),
            )
            name = json.loads(row["data"]).get("name", {}).get("tm", "")
            db.audit(conn, user, "stock_changed", target=product_id, details={"name": name, "in_stock": body.in_stock}, ip=client_ip(request))
            product = db.product_row_to_dict(_get_product(conn, product_id))
    return {"product": product}


@admin_router.delete("/products/{product_id}")
def delete_product(product_id: str, request: Request, user: dict[str, Any] = Depends(current_user)) -> dict[str, Any]:
    with db.get_db() as conn:
        with db.transaction(conn):
            row = _get_product(conn, product_id)
            conn.execute("DELETE FROM products WHERE id = ?", (product_id,))
            db.audit(conn, user, "product_deleted", target=product_id, details={"backup": json.loads(row["data"])}, ip=client_ip(request))
    return {"ok": True}


# ===========================================================================
# Dosya yükleme
# ===========================================================================

UPLOAD_KINDS: dict[str, dict[str, Any]] = {
    "image":  {"dir": "images", "max": config.MAX_IMAGE_BYTES, "director": False},
    "model":  {"dir": "models", "max": config.MAX_MODEL_BYTES, "director": False},
    "video":  {"dir": "videos", "max": config.MAX_VIDEO_BYTES, "director": True},
    "poster": {"dir": "images", "max": config.MAX_IMAGE_BYTES, "director": True},
}


def _detect_type(kind: str, head: bytes) -> str | None:
    if kind in ("image", "poster"):
        if head.startswith(b"\xff\xd8\xff"):
            return ".jpg"
        if head.startswith(b"\x89PNG\r\n\x1a\n"):
            return ".png"
        if head[:4] == b"RIFF" and head[8:12] == b"WEBP":
            return ".webp"
        return None
    if kind == "model":
        return ".glb" if head[:4] == b"glTF" else None
    if kind == "video":
        if head[4:8] == b"ftyp":
            return ".mp4"
        if head.startswith(b"\x1a\x45\xdf\xa3"):
            return ".webm"
        return None
    return None


@admin_router.post("/upload/{kind}")
async def upload(kind: str, request: Request, file: UploadFile = File(...), user: dict[str, Any] = Depends(current_user)) -> dict[str, Any]:
    spec = UPLOAD_KINDS.get(kind)
    if not spec:
        raise fail(404, "unknown_upload_kind")
    if spec["director"] and user["role"] != "director":
        raise fail(403, "director_only")

    head = await file.read(16)
    ext = _detect_type(kind, head)
    if not ext:
        raise fail(400, "invalid_file_type")

    target_dir = config.UPLOAD_DIR / spec["dir"]
    target_dir.mkdir(parents=True, exist_ok=True)
    name = f"{uuid.uuid4().hex}{ext}"
    target = target_dir / name
    size = len(head)
    try:
        with open(target, "wb") as out:
            out.write(head)
            while True:
                chunk = await file.read(1024 * 1024)
                if not chunk:
                    break
                size += len(chunk)
                if size > spec["max"]:
                    raise fail(413, "file_too_large", max_mb=spec["max"] // (1024 * 1024))
                out.write(chunk)
    except BaseException:
        target.unlink(missing_ok=True)
        raise
    finally:
        await file.close()

    url = f"/uploads/{spec['dir']}/{name}"
    with db.get_db() as conn:
        with db.transaction(conn):
            db.audit(conn, user, "file_uploaded", target=url,
                     details={"kind": kind, "bytes": size, "original": (file.filename or "")[:120]}, ip=client_ip(request))
    return {"url": url, "bytes": size}


# ===========================================================================
# Otomatik çeviri
# ===========================================================================


class TranslateIn(BaseModel):
    text: str = Field(max_length=4000)
    source: str = "tm"
    targets: list[str] = ["ru", "en"]
    kind: str = "text"


_translate_hits: dict[int, deque] = defaultdict(deque)


@admin_router.post("/translate")
def do_translate(body: TranslateIn, user: dict[str, Any] = Depends(current_user)) -> dict[str, Any]:
    now = time.time()
    hits = _translate_hits[user["id"]]
    while hits and now - hits[0] > 60:
        hits.popleft()
    if len(hits) >= 30:
        raise fail(429, "too_many_requests", retry_after=int(60 - (now - hits[0])) + 1)
    hits.append(now)
    try:
        result = translate.translate(body.text, body.source, body.targets, body.kind)
    except translate.TranslateError as exc:
        raise fail(503, str(exc))
    return {"translations": result}


# ===========================================================================
# Site ayarları (Müdür)
# ===========================================================================


class SettingsIn(BaseModel):
    phone: str = Field(max_length=40)
    whatsapp: str = Field(max_length=20)
    address: I18nText
    hours: I18nText
    instagram: str = Field(default="", max_length=200)
    hero_video: str = Field(max_length=300)
    hero_poster: str = Field(max_length=300)
    atelier_image: str = Field(default="assets/images/atelier-architecture.jpg", max_length=300)
    banner_badge: I18nText = I18nText()
    banner_title: I18nText = I18nText()
    banner_accent: I18nText = I18nText()
    banner_desc: I18nText = I18nText()


@admin_router.get("/settings")
def get_settings(user: dict[str, Any] = Depends(director_only)) -> dict[str, Any]:
    with db.get_db() as conn:
        data = db.get_settings(conn)
    return {"settings": {k: data.get(k) for k in PUBLIC_SETTING_KEYS}}


@admin_router.put("/settings")
def put_settings(body: SettingsIn, request: Request, user: dict[str, Any] = Depends(director_only)) -> dict[str, Any]:
    whatsapp = re.sub(r"\D", "", body.whatsapp)
    if not 8 <= len(whatsapp) <= 15:
        raise fail(400, "invalid_whatsapp")
    if not re.fullmatch(r"[+\d\s()\-]{6,40}", body.phone.strip()):
        raise fail(400, "invalid_phone")
    if not VIDEO_PATH_RE.match(body.hero_video):
        raise fail(400, "invalid_video")
    if not IMAGE_PATH_RE.match(body.hero_poster):
        raise fail(400, "invalid_image")
    if not IMAGE_PATH_RE.match(body.atelier_image):
        raise fail(400, "invalid_image")
    instagram = body.instagram.strip()
    if instagram and not re.fullmatch(r"https://(www\.)?instagram\.com/[\w.\-/]+", instagram):
        raise fail(400, "invalid_instagram")

    new_values = {
        "phone": body.phone.strip(),
        "whatsapp": whatsapp,
        "address": {k: v.strip()[:200] for k, v in body.address.model_dump().items()},
        "hours": {k: v.strip()[:120] for k, v in body.hours.model_dump().items()},
        "instagram": instagram,
        "hero_video": body.hero_video,
        "hero_poster": body.hero_poster,
        "atelier_image": body.atelier_image,
        "banner_badge": {k: v.strip()[:120] for k, v in body.banner_badge.model_dump().items()},
        "banner_title": {k: v.strip()[:160] for k, v in body.banner_title.model_dump().items()},
        "banner_accent": {k: v.strip()[:160] for k, v in body.banner_accent.model_dump().items()},
        "banner_desc": {k: v.strip()[:500] for k, v in body.banner_desc.model_dump().items()},
    }
    with db.get_db() as conn:
        with db.transaction(conn):
            old = db.get_settings(conn)
            changed = [k for k, v in new_values.items() if old.get(k) != v]
            for key, value in new_values.items():
                conn.execute(
                    "INSERT INTO settings(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                    (key, json.dumps(value, ensure_ascii=False)),
                )
            db.audit(conn, user, "settings_updated", details={"changed": changed}, ip=client_ip(request))
    return {"settings": new_values}


# ===========================================================================
# Admin yönetimi (Müdür)
# ===========================================================================


class NewUserIn(BaseModel):
    username: str = Field(max_length=32)
    display_name: str = Field(min_length=1, max_length=60)
    password: str = Field(max_length=256)


class UpdateUserIn(BaseModel):
    display_name: str | None = Field(default=None, min_length=1, max_length=60)
    password: str | None = Field(default=None, max_length=256)
    is_active: bool | None = None


@admin_router.get("/users")
def list_users(user: dict[str, Any] = Depends(director_only)) -> dict[str, Any]:
    now = time.time()
    with db.get_db() as conn:
        rows = conn.execute(
            "SELECT u.id, u.username, u.display_name, u.role, u.is_active, u.created_at, u.last_login_at,"
            " (SELECT COUNT(*) FROM sessions s WHERE s.user_id = u.id AND s.expires_at > ?) AS active_sessions"
            " FROM users u ORDER BY CASE u.role WHEN 'director' THEN 0 ELSE 1 END, u.created_at",
            (now,),
        ).fetchall()
    return {"users": [dict(r) for r in rows], "max_admins": config.MAX_ADMINS}


def _get_admin_target(conn: sqlite3.Connection, user_id: int) -> sqlite3.Row:
    row = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
    if not row:
        raise fail(404, "user_not_found")
    if row["role"] == "director":
        # Müdür hesabı web üzerinden değiştirilemez / silinemez
        raise fail(403, "director_protected")
    return row


@admin_router.post("/users")
def create_user(body: NewUserIn, request: Request, user: dict[str, Any] = Depends(director_only)) -> dict[str, Any]:
    username = body.username.strip()
    if not security.USERNAME_RE.match(username):
        raise fail(400, "invalid_username")
    problem = security.password_problem(body.password)
    if problem:
        raise fail(400, problem)
    with db.get_db() as conn:
        with db.transaction(conn):
            count = conn.execute("SELECT COUNT(*) FROM users WHERE role = 'admin'").fetchone()[0]
            if count >= config.MAX_ADMINS:
                raise fail(400, "admin_limit", max_admins=config.MAX_ADMINS)
            if conn.execute("SELECT 1 FROM users WHERE username = ?", (username,)).fetchone():
                raise fail(400, "username_taken")
            now = time.time()
            cur = conn.execute(
                "INSERT INTO users(username, display_name, role, password_hash, created_at, password_changed_at)"
                " VALUES (?, ?, 'admin', ?, ?, ?)",
                (username, body.display_name.strip(), security.hash_password(body.password), now, now),
            )
            db.audit(conn, user, "admin_created", target=username, ip=client_ip(request))
            new_id = cur.lastrowid
    return {"ok": True, "id": new_id}


@admin_router.patch("/users/{user_id}")
def update_user(user_id: int, body: UpdateUserIn, request: Request, user: dict[str, Any] = Depends(director_only)) -> dict[str, Any]:
    if body.password is not None:
        problem = security.password_problem(body.password)
        if problem:
            raise fail(400, problem)
    with db.get_db() as conn:
        with db.transaction(conn):
            row = _get_admin_target(conn, user_id)
            changed = []
            if body.display_name is not None:
                conn.execute("UPDATE users SET display_name = ? WHERE id = ?", (body.display_name.strip(), user_id))
                changed.append("display_name")
            if body.password is not None:
                conn.execute(
                    "UPDATE users SET password_hash = ?, password_changed_at = ? WHERE id = ?",
                    (security.hash_password(body.password), time.time(), user_id),
                )
                changed.append("password")
            if body.is_active is not None:
                conn.execute("UPDATE users SET is_active = ? WHERE id = ?", (int(body.is_active), user_id))
                changed.append("is_active")
            if "password" in changed or body.is_active is False:
                conn.execute("DELETE FROM sessions WHERE user_id = ?", (user_id,))
            db.audit(conn, user, "admin_updated", target=row["username"], details={"changed": changed}, ip=client_ip(request))
    return {"ok": True}


@admin_router.post("/users/{user_id}/logout")
def force_logout(user_id: int, request: Request, user: dict[str, Any] = Depends(director_only)) -> dict[str, Any]:
    with db.get_db() as conn:
        with db.transaction(conn):
            row = _get_admin_target(conn, user_id)
            conn.execute("DELETE FROM sessions WHERE user_id = ?", (user_id,))
            db.audit(conn, user, "admin_forced_logout", target=row["username"], ip=client_ip(request))
    return {"ok": True}


@admin_router.delete("/users/{user_id}")
def delete_user(user_id: int, request: Request, user: dict[str, Any] = Depends(director_only)) -> dict[str, Any]:
    with db.get_db() as conn:
        with db.transaction(conn):
            row = _get_admin_target(conn, user_id)
            conn.execute("DELETE FROM users WHERE id = ?", (user_id,))
            db.audit(conn, user, "admin_deleted", target=row["username"], ip=client_ip(request))
    return {"ok": True}


# ===========================================================================
# Güvenilir cihazlar (Müdür)
# ===========================================================================


@admin_router.get("/devices")
def list_devices(request: Request, user: dict[str, Any] = Depends(director_only)) -> dict[str, Any]:
    current = request.cookies.get(config.DEVICE_COOKIE)
    current_hash = security.token_hash(current) if current else None
    with db.get_db() as conn:
        rows = conn.execute(
            "SELECT id, label, created_at, last_used_at, ip, token_hash FROM trusted_devices WHERE user_id = ? ORDER BY last_used_at DESC",
            (user["id"],),
        ).fetchall()
    return {"devices": [
        {k: r[k] for k in ("id", "label", "created_at", "last_used_at", "ip")} | {"current": r["token_hash"] == current_hash}
        for r in rows
    ]}


@admin_router.post("/devices/trust-current")
def trust_current_device(request: Request, response: Response, user: dict[str, Any] = Depends(director_only)) -> dict[str, Any]:
    """Müdürün şu an kullandığı cihazı kalıcı güvenilir cihaz yapar ve oturumu 1 yıla uzatır."""
    ip, ua = client_ip(request), user_agent(request)
    existing_tok = request.cookies.get(config.DEVICE_COOKIE)
    now = time.time()
    with db.get_db() as conn:
        with db.transaction(conn):
            dev_id = security.find_trusted_device(conn, user["id"], existing_tok)
            if dev_id and existing_tok:
                conn.execute("UPDATE trusted_devices SET last_used_at = ?, ip = ? WHERE id = ?", (now, ip, dev_id))
                device_token = existing_tok
            else:
                device_token = security.new_token()
                conn.execute(
                    "INSERT INTO trusted_devices(user_id, token_hash, label, created_at, last_used_at, ip) VALUES (?, ?, ?, ?, ?, ?)",
                    (user["id"], security.token_hash(device_token), security.describe_user_agent(ua), now, now, ip),
                )
            conn.execute(
                "UPDATE sessions SET ttl_seconds = ?, expires_at = ?, persistent = 1 WHERE token_hash = ?",
                (config.SESSION_TRUSTED_SECONDS, now + config.SESSION_TRUSTED_SECONDS, user["session_hash"]),
            )
            db.audit(conn, user, "device_trusted", details={"device": security.describe_user_agent(ua)}, ip=ip)
    set_cookie(response, config.DEVICE_COOKIE, device_token, config.DEVICE_COOKIE_SECONDS)
    sess_tok = request.cookies.get(config.SESSION_COOKIE)
    if sess_tok:
        set_cookie(response, config.SESSION_COOKIE, sess_tok, config.SESSION_TRUSTED_SECONDS)
    return {"ok": True, "trusted_device": True}


@admin_router.delete("/devices/{device_id}")
def delete_device(device_id: int, request: Request, response: Response, user: dict[str, Any] = Depends(director_only)) -> dict[str, Any]:
    current = request.cookies.get(config.DEVICE_COOKIE)
    current_hash = security.token_hash(current) if current else None
    cleared_current = False
    with db.get_db() as conn:
        with db.transaction(conn):
            row = conn.execute(
                "SELECT id, token_hash FROM trusted_devices WHERE id = ? AND user_id = ?",
                (device_id, user["id"]),
            ).fetchone()
            if not row:
                raise fail(404, "device_not_found")
            cleared_current = row["token_hash"] == current_hash
            conn.execute("DELETE FROM trusted_devices WHERE id = ?", (device_id,))
            db.audit(conn, user, "device_removed", target=str(device_id), ip=client_ip(request))
    if cleared_current:
        response.delete_cookie(config.DEVICE_COOKIE, path="/")
    return {"ok": True, "cleared_current": cleared_current}


# ===========================================================================
# İşlem kaydı (Müdür)
# ===========================================================================


@admin_router.get("/audit")
def audit_log(limit: int = 50, before: int | None = None, user: dict[str, Any] = Depends(director_only)) -> dict[str, Any]:
    limit = max(1, min(limit, 200))
    with db.get_db() as conn:
        if before:
            rows = conn.execute("SELECT * FROM audit_log WHERE id < ? ORDER BY id DESC LIMIT ?", (before, limit)).fetchall()
        else:
            rows = conn.execute("SELECT * FROM audit_log ORDER BY id DESC LIMIT ?", (limit,)).fetchall()
    items = []
    for r in rows:
        item = dict(r)
        try:
            item["details"] = json.loads(item["details"]) if item["details"] else None
        except json.JSONDecodeError:
            pass
        if isinstance(item.get("details"), dict):
            item["details"].pop("backup", None)  # silinen ürün yedeği listede gösterilmez
        items.append(item)
    return {"items": items}
