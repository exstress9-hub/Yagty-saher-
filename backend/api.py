"""
Ýagty Şäher — API uçları (api.py)

Herkese açık:
  GET  /api/catalog            -> ürün listesi
  GET  /api/settings           -> telefon, adres, saatler, video

Admin (çerez oturumu + cihaz bağlama + X-YS-Request başlığı):
  POST /api/admin/login            -> kullanıcı adı + şifre (kilitli cihaz doğrudan girer; yeni admin cihazı onaya düşer)
  POST /api/admin/request-slot     -> yeni cihazın doğrudan boş bölmeye başvurusu
  POST /api/admin/request-status   -> canlı Müdür onayı kontrolü + otomatik oturum açma
  POST /api/admin/verify-request   -> 6 haneli Gmail koduyla cihaz başvurusu doğrulama
  POST /api/admin/resend-request   -> başvuru kodunu yeniden gönder
  POST /api/admin/cancel-request   -> bekleyen başvuruyu iptal et
  POST /api/admin/verify           -> Müdür ilk cihaz bağlama 6 haneli kodu
  POST /api/admin/resend           -> Müdür kodunu yeniden gönder
  POST /api/admin/logout
  GET  /api/admin/session
  POST /api/admin/password         -> kendi şifresini değiştir
  ...  /api/admin/products         -> ürün ekle / düzenle / stok / sil    (Admin + Müdür)
  POST /api/admin/upload/{kind}    -> image | model | video | poster       (Admin + Müdür)
  POST /api/admin/translate        -> TM -> RU/EN (Gemini)                 (Admin + Müdür)
  ...  /api/admin/settings         -> site bilgileri / banner / medya      (Admin + Müdür)
  ...  /api/admin/slots | requests | devices | audit                       (sadece Müdür)
"""

from __future__ import annotations

import ipaddress
import json
import logging
import re
import secrets
import sqlite3
import struct
import time
import uuid
from collections import defaultdict, deque
from pathlib import Path
from typing import Any, Iterable
from urllib.parse import urlparse

from fastapi import APIRouter, Depends, File, HTTPException, Request, Response, UploadFile
from pydantic import BaseModel, ConfigDict, Field

from . import config, db, mailer, security, translate

public_router = APIRouter(prefix="/api")
admin_router = APIRouter(prefix="/api/admin")
log = logging.getLogger("ys.api")


# ===========================================================================
# Yardımcılar
# ===========================================================================


def fail(status: int, error: str, **extra: Any) -> HTTPException:
    return HTTPException(status_code=status, detail={"error": error, **extra})


def client_ip(request: Request) -> str:
    return (request.client.host if request.client else "") or "unknown"


def user_agent(request: Request) -> str:
    return request.headers.get("user-agent", "")[:300]


_PRIVATE_LAN_NETWORKS = (
    ipaddress.ip_network("192.168.0.0/16"),
    ipaddress.ip_network("10.0.0.0/8"),
    ipaddress.ip_network("172.16.0.0/12"),
)


def _is_private_lan_ip(hostname: str) -> bool:
    try:
        ip = ipaddress.ip_address(hostname.strip("[]"))
    except ValueError:
        return False
    return any(ip in net for net in _PRIVATE_LAN_NETWORKS)


def _host_key(value: str, *, is_url: bool) -> tuple[str, int | None] | None:
    raw = (value or "").strip()
    if not raw or raw.lower() == "null":
        return None
    try:
        parsed = urlparse(raw if is_url else f"http://{raw}")
        if is_url and parsed.scheme not in ("http", "https"):
            return None
        hostname = (parsed.hostname or "").strip().lower()
        if not hostname:
            return None
        port = parsed.port
    except ValueError:
        return None
    # Standart web portlarını (80/443) ters vekil uyumu için normalize et; özel portları (ör. 8000) koru.
    norm_port = None if port in (None, 80, 443) else port
    return hostname, norm_port


def _is_same_host(source_url: str, request: Request) -> bool:
    src = _host_key(source_url, is_url=True)
    if not src:
        return False
    candidates: list[tuple[str, int | None]] = []
    header_names = ("host", "x-forwarded-host") if config._IS_CLOUD_HTTPS else ("host",)
    for hdr in header_names:
        val = request.headers.get(hdr, "")
        if val:
            first = val.split(",")[0].strip()
            key = _host_key(first, is_url=False)
            if key:
                candidates.append(key)
    if config.SITE_URL:
        site_key = _host_key(config.SITE_URL, is_url=True)
        if site_key:
            candidates.append(site_key)
    if not candidates:
        return False
    for req_key in candidates:
        if src == req_key:
            return True
        # Yerel ağ IP'lerinde (192.168.x.x, 10.x.x.x, 172.16-31.x.x) aynı host+port eşleşmesini açıkça doğrula
        if _is_private_lan_ip(src[0]) and src[0] == req_key[0] and src[1] == req_key[1]:
            return True
    return False


def check_csrf(request: Request) -> None:
    """Çerezle kimlik doğrulanan isteklerde başka sitelerden gelen sahte istekleri engeller.
    Aynı-host localhost, domain ve yerel LAN IP (192.168.x.x, 10.x.x.x, 172.16-31.x.x) isteklerine izin verir.
    """
    if request.method in ("GET", "HEAD", "OPTIONS"):
        return
    if request.headers.get(config.CSRF_HEADER) != "1":
        raise fail(403, "csrf")
    origin = request.headers.get("origin")
    if origin is not None:
        if not _is_same_host(origin, request):
            raise fail(403, "csrf")
        return
    referer = request.headers.get("referer")
    if referer:
        if not _is_same_host(referer, request):
            raise fail(403, "csrf")


def set_cookie(response: Response, name: str, value: str, max_age: int | None) -> None:
    response.set_cookie(
        name,
        value,
        max_age=max_age,
        httponly=True,
        secure=config.COOKIE_SECURE,
        samesite=config.COOKIE_SAMESITE,
        path="/",
    )


def clear_cookie(response: Response, name: str) -> None:
    response.delete_cookie(
        name,
        path="/",
        httponly=True,
        secure=config.COOKIE_SECURE,
        samesite=config.COOKIE_SAMESITE,
    )


def public_user(user: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": user["id"],
        "username": user["username"],
        "display_name": user["display_name"],
        "role": user["role"],
        "slot_number": user.get("slot_number"),
        "device_label": user.get("device_label"),
    }


def current_user(request: Request) -> dict[str, Any]:
    check_csrf(request)
    sess_tok = request.cookies.get(config.SESSION_COOKIE)
    dev_tok = request.cookies.get(config.DEVICE_COOKIE)
    with db.get_db() as conn:
        db.prune_expired_records(conn)
        user = security.load_session(conn, sess_tok, dev_tok)
        if not user and dev_tok:
            revoked = security.find_revoked_device(conn, dev_tok)
            if revoked == "fired":
                raise fail(401, "device_fired")
            owner = security.find_device_owner(conn, dev_tok)
            if owner and not owner["is_active"]:
                raise fail(401, "account_frozen")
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
    "phone", "whatsapp", "address", "showroom_unit", "hours",
    "instagram", "telegram", "imo", "email",
    "delivery_note", "payment_note",
    "hero_video", "hero_poster", "atelier_image",
    "banner_badge", "banner_title", "banner_accent", "banner_desc",
)


@public_router.get("/catalog")
def public_catalog(response: Response) -> dict[str, Any]:
    response.headers["Cache-Control"] = "no-store"
    with db.get_db() as conn:
        return {"products": db.list_products(conn), "server_time": time.time()}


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
    remember: bool = True
    trust_device: bool = True


class VerifyIn(BaseModel):
    challenge: str = Field(min_length=10, max_length=100)
    code: str = Field(min_length=6, max_length=6)


class ChallengeIn(BaseModel):
    challenge: str = Field(min_length=10, max_length=100)


_FORBIDDEN_DISPLAY_NAME_RE = re.compile(r"[<>{}`\x00-\x1f\x7f]")


def _clean_display_name(raw: str) -> str:
    cleaned = re.sub(r"\s+", " ", (raw or "").strip())
    if not cleaned:
        raise fail(400, "display_name_required")
    if len(cleaned) > 60 or _FORBIDDEN_DISPLAY_NAME_RE.search(cleaned):
        raise fail(400, "invalid_display_name")
    return cleaned


class RequestSlotIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    username: str = Field(min_length=3, max_length=32)
    display_name: str = Field(min_length=1, max_length=60)
    password: str = Field(min_length=1, max_length=256)


class RequestPollIn(BaseModel):
    request_id: str = Field(min_length=10, max_length=100)
    poll_token: str = Field(min_length=10, max_length=120)


class VerifyRequestIn(BaseModel):
    request_id: str = Field(min_length=10, max_length=100)
    poll_token: str = Field(min_length=10, max_length=120)
    code: str = Field(min_length=6, max_length=6)


def _locked(seconds: int) -> HTTPException:
    return fail(429, "locked", retry_after=seconds)


def _finish_bound_login(
    conn: sqlite3.Connection,
    response: Response,
    request: Request,
    user_row: sqlite3.Row,
    *,
    bind_new_device: bool,
    via: str,
    audit_action: str = "login",
) -> dict[str, Any]:
    """Bağlı Müdür veya Admin cihazı için kalıcı oturum ve cihaz çerezi oluşturur."""
    ip, ua = client_ip(request), user_agent(request)
    label = security.describe_user_agent(ua)
    ttl = config.SESSION_TRUSTED_SECONDS
    now = time.time()

    if bind_new_device:
        device_token = security.bind_user_device(conn, user_row["id"], label, ip)
    else:
        existing_tok = request.cookies.get(config.DEVICE_COOKIE)
        if existing_tok:
            device_token = existing_tok
            conn.execute(
                "UPDATE trusted_devices SET last_used_at = ?, ip = ?, label = ? WHERE user_id = ?",
                (now, ip, label, user_row["id"]),
            )
        else:
            device_token = security.bind_user_device(conn, user_row["id"], label, ip)

    token = security.create_session(conn, user_row["id"], ttl, True, ip, ua)
    conn.execute("UPDATE users SET last_login_at = ? WHERE id = ?", (now, user_row["id"]))
    set_cookie(response, config.SESSION_COOKIE, token, ttl)
    set_cookie(response, config.DEVICE_COOKIE, device_token, config.DEVICE_COOKIE_SECONDS)

    user = {
        "id": user_row["id"],
        "username": user_row["username"],
        "display_name": user_row["display_name"],
        "role": user_row["role"],
        "slot_number": user_row["slot_number"],
        "device_label": label,
    }
    details: dict[str, Any] = {"via": via, "device": label}
    if user["slot_number"] is not None:
        details["slot"] = user["slot_number"]
    db.audit(conn, user, audit_action, target=user["username"], details=details, ip=ip)
    return {"step": "done", "status": "done", "user": public_user(user)}


def _create_admin_device_request(
    conn: sqlite3.Connection,
    *,
    kind: str,
    username: str,
    display_name: str,
    ip: str,
    ua: str,
    user_id: int | None = None,
    target_slot: int | None = None,
    password_hash: str | None = None,
) -> tuple[str, str, str, str]:
    req_id = secrets.token_urlsafe(24)
    poll_token = security.new_token()
    code = security.new_code()
    label = security.describe_user_agent(ua)
    now = time.time()
    conn.execute(
        "INSERT INTO device_requests("
        " id, kind, status, user_id, target_slot, username, display_name, password_hash,"
        " code_hash, poll_token_hash, device_label, ip, user_agent, email_sent,"
        " attempts, send_count, last_sent_at, created_at, expires_at"
        ") VALUES (?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 1, ?, ?, ?)",
        (
            req_id, kind, user_id, target_slot, username, display_name, password_hash,
            security.code_hash(req_id, code), security.token_hash(poll_token),
            label, ip, ua, now, now, now + config.REQUEST_TTL_SECONDS,
        ),
    )
    return req_id, poll_token, code, label


def _try_send_approval_mail(
    conn: sqlite3.Connection,
    req_id: str,
    code: str,
    display_name: str,
    username: str,
    kind: str,
    slot_number: int | None,
    ip: str,
    label: str,
) -> bool:
    try:
        mailer.send_device_approval_code(
            code, display_name, username, kind, slot_number, ip, label, config.REQUEST_TTL_SECONDS // 60
        )
        with db.transaction(conn):
            conn.execute("UPDATE device_requests SET email_sent = 1 WHERE id = ?", (req_id,))
        return True
    except mailer.MailError as exc:
        log.warning("Cihaz onay e-postası gönderilemedi (req=%s, user=%s): %s", req_id, username, exc)
        return False


def _load_device_request(conn: sqlite3.Connection, request_id: str, poll_token: str) -> sqlite3.Row:
    row = conn.execute("SELECT * FROM device_requests WHERE id = ?", (request_id,)).fetchone()
    if not row or not secrets.compare_digest(security.token_hash(poll_token), row["poll_token_hash"]):
        raise fail(400, "request_not_found")
    return row


def _finalize_device_request(
    conn: sqlite3.Connection,
    req: sqlite3.Row,
    request: Request,
    response: Response,
    *,
    via: str,
) -> tuple[dict[str, Any] | None, HTTPException | None]:
    """Onaylanan veya 6 haneli kodu doğrulanan cihaz başvurusunu atomik olarak bölmeye bağlar.
    Transaction dışına çıkıldığında commit edilsin diye (result, error) çifti döner.
    """
    ip = client_ip(request)
    existing_dev_owner = security.find_device_owner(conn, request.cookies.get(config.DEVICE_COOKIE))
    if req["kind"] == "bind_existing":
        user_row = conn.execute("SELECT * FROM users WHERE id = ?", (req["user_id"],)).fetchone()
        if not user_row or user_row["role"] != "admin":
            conn.execute("UPDATE device_requests SET status = 'expired' WHERE id = ?", (req["id"],))
            return None, fail(400, "request_expired")
        if existing_dev_owner and existing_dev_owner["id"] != user_row["id"]:
            conn.execute("UPDATE device_requests SET status = 'expired' WHERE id = ?", (req["id"],))
            return None, fail(403, "device_already_bound")
        if not user_row["is_active"]:
            return None, fail(403, "account_frozen")
        if security.get_user_bound_device(conn, user_row["id"]):
            conn.execute("UPDATE device_requests SET status = 'expired' WHERE id = ?", (req["id"],))
            return None, fail(409, "slot_device_locked")
        conn.execute(
            "UPDATE device_requests SET status = 'claimed', decided_at = COALESCE(decided_at, ?) WHERE id = ?",
            (time.time(), req["id"]),
        )
        security.clear_failures(conn, security.throttle_keys(user_row["username"], ip))
        return (
            _finish_bound_login(
                conn, response, request, user_row,
                bind_new_device=True, via=via, audit_action="admin_slot_bound",
            ),
            None,
        )

    # kind == 'new_device'
    if existing_dev_owner:
        conn.execute("UPDATE device_requests SET status = 'expired' WHERE id = ?", (req["id"],))
        return None, fail(403, "device_already_bound")
    free = db.free_slots(conn)
    if not free:
        conn.execute("UPDATE device_requests SET status = 'expired' WHERE id = ?", (req["id"],))
        return None, fail(400, "slots_full", max_admins=config.MAX_ADMINS)
    chosen_slot = req["target_slot"] if req["target_slot"] in free else free[0]
    if conn.execute("SELECT 1 FROM users WHERE username = ?", (req["username"],)).fetchone():
        conn.execute("UPDATE device_requests SET status = 'expired' WHERE id = ?", (req["id"],))
        return None, fail(400, "username_taken")
    now = time.time()
    cur = conn.execute(
        "INSERT INTO users(username, display_name, role, slot_number, password_hash, is_active, created_at, password_changed_at)"
        " VALUES (?, ?, 'admin', ?, ?, 1, ?, ?)",
        (req["username"], req["display_name"], chosen_slot, req["password_hash"], now, now),
    )
    user_row = conn.execute("SELECT * FROM users WHERE id = ?", (cur.lastrowid,)).fetchone()
    conn.execute(
        "UPDATE device_requests SET status = 'claimed', user_id = ?, target_slot = ?, decided_at = COALESCE(decided_at, ?) WHERE id = ?",
        (user_row["id"], chosen_slot, now, req["id"]),
    )
    security.clear_failures(conn, security.throttle_keys(user_row["username"], ip))
    security.clear_failures(conn, [f"req_ip:{ip}"])
    return (
        _finish_bound_login(
            conn, response, request, user_row,
            bind_new_device=True, via=via, audit_action="admin_slot_bound",
        ),
        None,
    )


@admin_router.post("/login")
def login(body: LoginIn, request: Request, response: Response) -> dict[str, Any]:
    check_csrf(request)
    ip, ua = client_ip(request), user_agent(request)
    username = body.username.strip()
    keys = security.throttle_keys(username, ip)
    dev_tok = request.cookies.get(config.DEVICE_COOKIE)

    with db.get_db() as conn:
        remaining = security.lock_remaining(conn, keys)
        if remaining:
            raise _locked(remaining)
        row = conn.execute("SELECT * FROM users WHERE username = ?", (username,)).fetchone()

    # CPU-yoğun scrypt doğrulamasını SQLite yazma kilidi (BEGIN IMMEDIATE) dışında çalıştır
    ok = security.verify_password(body.password, row["password_hash"]) if row else False
    if not row:
        security.burn_password_time(body.password)

    with db.get_db() as conn:
        if not ok:
            with db.transaction(conn):
                remaining = security.lock_remaining(conn, keys)
                if remaining:
                    raise _locked(remaining)
                lock_for = security.register_failure(conn, keys)
                db.audit(conn, None, "login_failed", target=username[:64], details={"step": "password"}, ip=ip)
                lock_error = _locked(lock_for) if lock_for else None
                left = min(security.attempts_left(conn, k) for k in keys)
            if lock_error:
                raise lock_error
            raise fail(401, "invalid_credentials", attempts_left=left)

        row = conn.execute("SELECT * FROM users WHERE id = ?", (row["id"],)).fetchone()
        if not row:
            raise fail(401, "invalid_credentials")
        remaining = security.lock_remaining(conn, keys)
        if remaining:
            raise _locked(remaining)

        if not row["is_active"]:
            with db.transaction(conn):
                db.audit(
                    conn,
                    {"id": row["id"], "username": row["username"], "role": row["role"]},
                    "login_blocked_frozen",
                    target=row["username"],
                    details={"slot": row["slot_number"], "device": security.describe_user_agent(ua)},
                    ip=ip,
                )
            raise fail(403, "account_frozen")

        # --- MÜDÜR GİRİŞİ (Sadece kilitli tek cihaz) ---
        if row["role"] == "director":
            blocked_err: HTTPException | None = None
            with db.transaction(conn):
                remaining = security.lock_remaining(conn, keys)
                if remaining:
                    raise _locked(remaining)
                bound = security.get_user_bound_device(conn, row["id"])
                if bound:
                    if dev_tok and len(dev_tok) <= 200 and secrets.compare_digest(
                        security.token_hash(dev_tok), bound["token_hash"]
                    ):
                        security.clear_failures(conn, keys)
                        return _finish_bound_login(
                            conn, response, request, row, bind_new_device=False, via="director_device"
                        )
                    db.audit(
                        conn, None, "director_login_blocked",
                        target=row["username"],
                        details={"device": security.describe_user_agent(ua)},
                        ip=ip,
                    )
                    lock_for = security.register_failure(conn, [f"ip:{ip}"])
                    blocked_err = _locked(lock_for) if lock_for else fail(403, "director_device_locked")
                else:
                    # İlk kez Müdür cihazı bağlanıyor (veya CLI reset-director-device sonrası)
                    challenge_id = secrets.token_urlsafe(24)
                    code = security.new_code()
                    now = time.time()
                    conn.execute(
                        "INSERT INTO login_challenges(id, user_id, code_hash, created_at, expires_at, last_sent_at, remember, trust_device, ip, user_agent)"
                        " VALUES (?, ?, ?, ?, ?, ?, 1, 1, ?, ?)",
                        (challenge_id, row["id"], security.code_hash(challenge_id, code), now, now + config.CODE_TTL_SECONDS,
                         now, ip, ua),
                    )
            if blocked_err:
                raise blocked_err

            try:
                mailer.send_login_code(
                    code, row["display_name"], row["role"], ip,
                    security.describe_user_agent(ua), config.CODE_TTL_SECONDS // 60,
                )
            except mailer.MailError as exc:
                log.error("Müdür giriş kodu e-postası gönderilemedi: %s", exc)
                with db.transaction(conn):
                    conn.execute("DELETE FROM login_challenges WHERE id = ?", (challenge_id,))
                raise fail(503, "mail_failed")

            return {
                "step": "code",
                "kind": "director_bind",
                "challenge": challenge_id,
                "expires_in": config.CODE_TTL_SECONDS,
                "resend_in": config.CODE_RESEND_COOLDOWN,
                "sent_to": mailer.mask_email(config.ADMIN_CODE_EMAIL),
            }

        # --- ADMİN GİRİŞİ (Her cihaz 1 bölme tutar) ---
        blocked_err = None
        with db.transaction(conn):
            remaining = security.lock_remaining(conn, keys)
            if remaining:
                raise _locked(remaining)
            bound = security.get_user_bound_device(conn, row["id"])
            if bound:
                if dev_tok and len(dev_tok) <= 200 and secrets.compare_digest(
                    security.token_hash(dev_tok), bound["token_hash"]
                ):
                    security.clear_failures(conn, keys)
                    return _finish_bound_login(
                        conn, response, request, row, bind_new_device=False, via="admin_device"
                    )
                db.audit(
                    conn, None, "admin_login_blocked",
                    target=row["username"],
                    details={"slot": row["slot_number"], "device": security.describe_user_agent(ua)},
                    ip=ip,
                )
                lock_for = security.register_failure(conn, [f"ip:{ip}"])
                blocked_err = _locked(lock_for) if lock_for else fail(403, "slot_device_locked")
            else:
                # Bu admin bölmesine henüz cihaz bağlanmamış -> İlk cihaz onayı (Müdür paneli + Gmail kodu)
                slot_num = row["slot_number"]
                if slot_num not in config.ADMIN_SLOTS:
                    slot_num = db.first_free_slot(conn)
                    if slot_num is None:
                        raise fail(400, "slots_full", max_admins=config.MAX_ADMINS)
                    conn.execute("UPDATE users SET slot_number = ? WHERE id = ?", (slot_num, row["id"]))

                # Aynı tarayıcı zaten başka aktif bir hesaba bağlıysa ikinci bölmeyi tutamaz
                existing_owner = security.find_device_owner(conn, dev_tok)
                if existing_owner and existing_owner["id"] != row["id"]:
                    raise fail(403, "device_already_bound")

                conn.execute(
                    "UPDATE device_requests SET status = 'expired' WHERE user_id = ? AND status = 'pending'",
                    (row["id"],),
                )
                req_id, poll_token, code, label = _create_admin_device_request(
                    conn,
                    kind="bind_existing",
                    username=row["username"],
                    display_name=row["display_name"],
                    ip=ip,
                    ua=ua,
                    user_id=row["id"],
                    target_slot=slot_num,
                )
                db.audit(
                    conn,
                    {"id": row["id"], "username": row["username"], "role": row["role"]},
                    "device_request_created",
                    target=row["username"],
                    details={"kind": "bind_existing", "slot": slot_num, "device": label},
                    ip=ip,
                )
        if blocked_err:
            raise blocked_err

        email_sent = _try_send_approval_mail(
            conn, req_id, code, row["display_name"], row["username"], "bind_existing", slot_num, ip, label
        )

    return {
        "step": "approval",
        "kind": "bind_existing",
        "request_id": req_id,
        "poll_token": poll_token,
        "target_slot": slot_num,
        "expires_in": config.REQUEST_TTL_SECONDS,
        "resend_in": config.CODE_RESEND_COOLDOWN,
        "email_sent": email_sent,
        "sent_to": mailer.mask_email(config.ADMIN_CODE_EMAIL) if (email_sent and config.ADMIN_CODE_EMAIL) else "",
    }


@admin_router.post("/request-slot")
def request_slot(body: RequestSlotIn, request: Request) -> dict[str, Any]:
    """Yeni bir cihazın boş bir Admin bölmesine doğrudan başvurması."""
    check_csrf(request)
    ip, ua = client_ip(request), user_agent(request)
    username = body.username.strip()
    display_name = _clean_display_name(body.display_name)
    dev_tok = request.cookies.get(config.DEVICE_COOKIE)

    if not security.USERNAME_RE.match(username):
        raise fail(400, "invalid_username")
    problem = security.password_problem(body.password)
    if problem:
        raise fail(400, problem)

    keys = [f"req_ip:{ip}", f"user:{username.lower()}"]
    with db.get_db() as conn:
        remaining = security.lock_remaining(conn, keys)
        if remaining:
            raise _locked(remaining)
        if security.find_device_owner(conn, dev_tok):
            raise fail(403, "device_already_bound")
        if not db.free_slots(conn):
            raise fail(400, "slots_full", max_admins=config.MAX_ADMINS)
        if conn.execute("SELECT 1 FROM users WHERE username = ?", (username,)).fetchone():
            raise fail(400, "username_taken")
        now_check = time.time()
        recent_ip_reqs = conn.execute(
            "SELECT COUNT(*) FROM device_requests WHERE ip = ? AND created_at > ?",
            (ip, now_check - 600),
        ).fetchone()[0]
        if recent_ip_reqs >= 5:
            raise fail(429, "too_many_requests", retry_after=120)
        global_pending = conn.execute(
            "SELECT COUNT(*) FROM device_requests WHERE status = 'pending' AND expires_at > ?",
            (now_check,),
        ).fetchone()[0]
        if global_pending >= 10:
            raise fail(429, "too_many_requests", retry_after=120)

    # scrypt özetini yazma kilidi açmadan önce hesapla
    pw_hash = security.hash_password(body.password)

    with db.get_db() as conn:
        with db.transaction(conn):
            remaining = security.lock_remaining(conn, keys)
            if remaining:
                raise _locked(remaining)

            # Aynı cihaz zaten bağlıysa ikinci bir bölmeye başvuramaz
            existing_owner = security.find_device_owner(conn, dev_tok)
            if existing_owner:
                raise fail(403, "device_already_bound")

            if not db.free_slots(conn):
                raise fail(400, "slots_full", max_admins=config.MAX_ADMINS)
            if conn.execute("SELECT 1 FROM users WHERE username = ?", (username,)).fetchone():
                raise fail(400, "username_taken")

            now = time.time()
            recent_ip_reqs = conn.execute(
                "SELECT COUNT(*) FROM device_requests WHERE ip = ? AND created_at > ?",
                (ip, now - 600),
            ).fetchone()[0]
            if recent_ip_reqs >= 5:
                raise fail(429, "too_many_requests", retry_after=120)
            global_pending = conn.execute(
                "SELECT COUNT(*) FROM device_requests WHERE status = 'pending' AND expires_at > ?",
                (now,),
            ).fetchone()[0]
            if global_pending >= 10:
                raise fail(429, "too_many_requests", retry_after=120)

            # Aynı cihazın veya kullanıcı adının eski bekleyen başvurularını temizle
            conn.execute(
                "UPDATE device_requests SET status = 'expired'"
                " WHERE status = 'pending' AND (LOWER(username) = LOWER(?) OR (ip = ? AND user_agent = ?))",
                (username, ip, ua),
            )

            req_id, poll_token, code, label = _create_admin_device_request(
                conn,
                kind="new_device",
                username=username,
                display_name=display_name,
                ip=ip,
                ua=ua,
                password_hash=pw_hash,
            )
            db.audit(
                conn, None, "device_request_created",
                target=username,
                details={"kind": "new_device", "display_name": display_name, "device": label},
                ip=ip,
            )

        email_sent = _try_send_approval_mail(
            conn, req_id, code, display_name, username, "new_device", None, ip, label
        )

    return {
        "step": "approval",
        "kind": "new_device",
        "request_id": req_id,
        "poll_token": poll_token,
        "target_slot": None,
        "expires_in": config.REQUEST_TTL_SECONDS,
        "resend_in": config.CODE_RESEND_COOLDOWN,
        "email_sent": email_sent,
        "sent_to": mailer.mask_email(config.ADMIN_CODE_EMAIL) if (email_sent and config.ADMIN_CODE_EMAIL) else "",
    }


@admin_router.post("/request-status")
def request_status(body: RequestPollIn, request: Request, response: Response) -> dict[str, Any]:
    """Bekleyen cihaz başvurusunun durumunu kontrol eder; Müdür onayladıysa oturumu hemen açar."""
    check_csrf(request)
    response.headers["Cache-Control"] = "no-store"
    now = time.time()
    result: dict[str, Any] | None = None
    error: HTTPException | None = None
    with db.get_db() as conn:
        with db.transaction(conn):
            req = _load_device_request(conn, body.request_id, body.poll_token)
            if req["status"] == "rejected":
                result = {"status": "rejected"}
            elif req["status"] in ("claimed", "expired") or req["expires_at"] < now:
                if req["status"] in ("pending", "approved"):
                    conn.execute("UPDATE device_requests SET status = 'expired' WHERE id = ?", (req["id"],))
                result = {"status": "expired"}
            elif req["status"] == "pending":
                result = {"status": "pending", "expires_in": max(0, int(req["expires_at"] - now))}
            elif req["status"] == "approved":
                result, error = _finalize_device_request(conn, req, request, response, via="panel_approval")
    if error:
        raise error
    return result or {"status": "expired"}


@admin_router.post("/verify-request")
def verify_request(body: VerifyRequestIn, request: Request, response: Response) -> dict[str, Any]:
    """Bekleyen cihaz başvurusunu Müdür e-postasındaki 6 haneli kodla doğrular."""
    check_csrf(request)
    ip = client_ip(request)
    result: dict[str, Any] | None = None
    error: HTTPException | None = None
    now = time.time()
    with db.get_db() as conn:
        with db.transaction(conn):
            req = _load_device_request(conn, body.request_id, body.poll_token)
            if req["status"] == "rejected":
                error = fail(403, "request_rejected")
            elif req["status"] == "approved" and req["expires_at"] >= now:
                result, error = _finalize_device_request(conn, req, request, response, via="panel_approval")
            elif req["status"] != "pending" or req["expires_at"] < now:
                if req["status"] == "pending":
                    conn.execute("UPDATE device_requests SET status = 'expired' WHERE id = ?", (req["id"],))
                error = fail(400, "challenge_expired")
            else:
                keys = security.throttle_keys(req["username"], ip)
                remaining = security.lock_remaining(conn, keys)
                if remaining:
                    error = _locked(remaining)
                else:
                    code = body.code.strip()
                    if code.isdigit() and secrets.compare_digest(security.code_hash(req["id"], code), req["code_hash"]):
                        result, error = _finalize_device_request(conn, req, request, response, via="email_code")
                    else:
                        attempts = req["attempts"] + 1
                        conn.execute(
                            "UPDATE device_requests SET attempts = ?, status = CASE WHEN ? >= ? THEN 'expired' ELSE status END WHERE id = ?",
                            (attempts, attempts, config.FAILS_PER_STAGE, req["id"]),
                        )
                        lock_for = security.register_failure(conn, keys)
                        db.audit(conn, None, "login_failed", target=req["username"], details={"step": "device_code"}, ip=ip)
                        if lock_for:
                            error = _locked(lock_for)
                        elif attempts >= config.FAILS_PER_STAGE:
                            error = fail(400, "challenge_expired")
                        else:
                            error = fail(401, "invalid_code", attempts_left=min(security.attempts_left(conn, k) for k in keys))
    if error:
        raise error
    return result or {"step": "done"}


@admin_router.post("/resend-request")
def resend_request(body: RequestPollIn, request: Request) -> dict[str, Any]:
    check_csrf(request)
    ip = client_ip(request)
    now = time.time()
    with db.get_db() as conn:
        with db.transaction(conn):
            req = _load_device_request(conn, body.request_id, body.poll_token)
            if req["status"] != "pending" or req["expires_at"] < now:
                raise fail(400, "challenge_expired")
            wait = int(req["last_sent_at"] + config.CODE_RESEND_COOLDOWN - now)
            if wait > 0:
                raise fail(429, "resend_wait", retry_after=wait)
            if req["send_count"] >= config.CODE_MAX_SENDS:
                raise fail(429, "resend_limit")
            code = security.new_code()
            conn.execute(
                "UPDATE device_requests SET code_hash = ?, last_sent_at = ?, send_count = send_count + 1,"
                " expires_at = ? WHERE id = ?",
                (security.code_hash(req["id"], code), now, now + config.REQUEST_TTL_SECONDS, req["id"]),
            )
        try:
            mailer.send_device_approval_code(
                code, req["display_name"], req["username"], req["kind"], req["target_slot"],
                ip, req["device_label"], config.REQUEST_TTL_SECONDS // 60,
            )
            with db.transaction(conn):
                conn.execute("UPDATE device_requests SET email_sent = 1 WHERE id = ?", (req["id"],))
        except mailer.MailError as exc:
            log.error("Cihaz onay kodu tekrar gönderilemedi (req=%s): %s", req["id"], exc)
            with db.transaction(conn):
                conn.execute(
                    "UPDATE device_requests SET code_hash = ?, last_sent_at = ?, send_count = ?, expires_at = ? WHERE id = ?",
                    (req["code_hash"], req["last_sent_at"], req["send_count"], req["expires_at"], req["id"]),
                )
            raise fail(503, "mail_failed")
    return {"ok": True, "expires_in": config.REQUEST_TTL_SECONDS, "resend_in": config.CODE_RESEND_COOLDOWN}


@admin_router.post("/cancel-request")
def cancel_request(body: RequestPollIn, request: Request) -> dict[str, Any]:
    check_csrf(request)
    with db.get_db() as conn:
        with db.transaction(conn):
            req = conn.execute("SELECT id, status, poll_token_hash FROM device_requests WHERE id = ?", (body.request_id,)).fetchone()
            if req and req["status"] == "pending" and secrets.compare_digest(
                security.token_hash(body.poll_token), req["poll_token_hash"]
            ):
                conn.execute("UPDATE device_requests SET status = 'expired' WHERE id = ?", (req["id"],))
    return {"ok": True}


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
    """Müdürün ilk cihaz bağlama doğrulaması — doğrulandığında bu cihaz tek kilitli Müdür cihazı olur."""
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
                user_row = conn.execute("SELECT * FROM users WHERE id = ?", (ch["user_id"],)).fetchone()
                # Yarış durumuna karşı: başka bir cihaz arada Müdür cihazını bağladıysa reddet
                if user_row["role"] == "director" and security.get_user_bound_device(conn, user_row["id"]):
                    conn.execute("UPDATE login_challenges SET used = 1 WHERE id = ?", (ch["id"],))
                    error = fail(403, "director_device_locked")
                else:
                    conn.execute("UPDATE login_challenges SET used = 1 WHERE id = ?", (ch["id"],))
                    security.clear_failures(conn, keys)
                    return _finish_bound_login(
                        conn, response, request, user_row,
                        bind_new_device=True, via="director_first_bind", audit_action="director_device_bound",
                    )
            if error is None:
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
        except mailer.MailError as exc:
            log.error("Giriş kodu tekrar gönderilemedi (challenge=%s): %s", ch["id"], exc)
            with db.transaction(conn):
                conn.execute(
                    "UPDATE login_challenges SET code_hash = ?, last_sent_at = ?, send_count = ?,"
                    " expires_at = ? WHERE id = ?",
                    (ch["code_hash"], ch["last_sent_at"], ch["send_count"], ch["expires_at"], ch["id"]),
                )
            raise fail(503, "mail_failed")
    return {"ok": True, "expires_in": config.CODE_TTL_SECONDS, "resend_in": config.CODE_RESEND_COOLDOWN}


@admin_router.post("/logout")
def logout(request: Request, response: Response) -> dict[str, Any]:
    check_csrf(request)
    token = request.cookies.get(config.SESSION_COOKIE)
    dev_tok = request.cookies.get(config.DEVICE_COOKIE)
    if token:
        with db.get_db() as conn:
            with db.transaction(conn):
                user = security.load_session(conn, token, dev_tok)
                conn.execute("DELETE FROM sessions WHERE token_hash = ?", (security.token_hash(token),))
                if user:
                    db.audit(conn, user, "logout", details={"slot": user.get("slot_number")}, ip=client_ip(request))
    # Oturum kapanır, ancak cihaz çerezi (ys_device) korunur — aynı cihaz tekrar şifreyle kodsuz girebilir
    clear_cookie(response, config.SESSION_COOKIE)
    return {"ok": True}


def _session_payload(request: Request, response: Response, user: dict[str, Any]) -> dict[str, Any]:
    if user["session_persistent"]:
        tok = request.cookies.get(config.SESSION_COOKIE)
        if tok:
            set_cookie(response, config.SESSION_COOKIE, tok, user["session_ttl"])
    dev_tok = request.cookies.get(config.DEVICE_COOKIE)
    trusted = bool(user.get("device_bound"))
    if trusted and dev_tok:
        set_cookie(response, config.DEVICE_COOKIE, dev_tok, config.DEVICE_COOKIE_SECONDS)
    now = time.time()
    pending_count = 0
    with db.get_db() as conn:
        admin_count = conn.execute("SELECT COUNT(*) FROM users WHERE role = 'admin'").fetchone()[0]
        if user["role"] == "director":
            pending_count = conn.execute(
                "SELECT COUNT(*) FROM device_requests WHERE status = 'pending' AND expires_at > ?",
                (now,),
            ).fetchone()[0]
    return {
        "authenticated": True,
        "user": public_user(user),
        "trusted_device": trusted,
        "pending_requests_count": pending_count,
        "features": {
            "translate": translate.is_enabled(),
            "max_admins": config.MAX_ADMINS,
            "admin_count": admin_count,
            "mail": mailer.get_mail_diagnostics(),
            "limits": {
                "image_mb": config.MAX_IMAGE_BYTES // (1024 * 1024),
                "model_mb": config.MAX_MODEL_BYTES // (1024 * 1024),
                "video_mb": config.MAX_VIDEO_BYTES // (1024 * 1024),
            },
        },
    }


@admin_router.post("/test-mail")
def send_test_mail_endpoint(
    request: Request,
    user: dict[str, Any] = Depends(director_only),
) -> dict[str, Any]:
    """Müdür panelinden tek tıkla canlı sunucu (Render/yerel) e-posta gönderimini test eder."""
    if not config.ADMIN_CODE_EMAIL:
        raise fail(503, "mail_failed", reason="ADMIN_CODE_EMAIL is not configured", diagnostics=mailer.get_mail_diagnostics())
    try:
        info = mailer.send_mail(
            config.ADMIN_CODE_EMAIL,
            "Ýagty Şäher — E-posta Testi",
            "Bu test e-postası Ýagty Şäher yönetim panelinden gönderildi. E-posta sistemi sorunsuz çalışıyor.",
        )
    except mailer.MailError as exc:
        log.error("Admin test e-postası başarısız: %s", exc)
        raise fail(503, "mail_failed", reason=str(exc)[:300], diagnostics=mailer.get_mail_diagnostics())
    with db.get_db() as conn:
        with db.transaction(conn):
            db.audit(
                conn,
                user,
                "mail_tested",
                target=mailer.mask_email(config.ADMIN_CODE_EMAIL),
                details={"provider": info.get("provider"), "message_id": info.get("message_id")},
                ip=client_ip(request),
            )
    return {
        "ok": True,
        "provider": info.get("provider", ""),
        "message_id": info.get("message_id", ""),
        "sent_to": mailer.mask_email(config.ADMIN_CODE_EMAIL),
        "diagnostics": mailer.get_mail_diagnostics(),
    }


@admin_router.get("/session")
def session_status(request: Request, response: Response) -> dict[str, Any]:
    """Ziyaretçiler için 401 üretmeden oturum durumunu ve olası dondurma/işten çıkarma nedenini kontrol eder."""
    response.headers["Cache-Control"] = "no-store"
    sess_tok = request.cookies.get(config.SESSION_COOKIE)
    dev_tok = request.cookies.get(config.DEVICE_COOKIE)
    with db.get_db() as conn:
        db.prune_expired_records(conn)
        user = security.load_session(conn, sess_tok, dev_tok)
        if not user:
            if dev_tok:
                revoked = security.find_revoked_device(conn, dev_tok)
                if revoked == "fired":
                    clear_cookie(response, config.SESSION_COOKIE)
                    clear_cookie(response, config.DEVICE_COOKIE)
                    return {"authenticated": False, "reason": "fired"}
                owner = security.find_device_owner(conn, dev_tok)
                if owner and not owner["is_active"]:
                    clear_cookie(response, config.SESSION_COOKIE)
                    return {"authenticated": False, "reason": "frozen"}
            return {"authenticated": False}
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
    lock_for = 0
    with db.get_db() as conn:
        remaining = security.lock_remaining(conn, keys)
        if remaining:
            raise _locked(remaining)
        row = conn.execute("SELECT password_hash FROM users WHERE id = ?", (user["id"],)).fetchone()
        if not row:
            raise fail(401, "not_authenticated")

    old_hash = row["password_hash"]
    ok = security.verify_password(body.current, old_hash)
    new_hash = security.hash_password(body.new) if ok else None

    with db.get_db() as conn:
        with db.transaction(conn):
            remaining = security.lock_remaining(conn, keys)
            if remaining:
                raise _locked(remaining)
            cur_row = conn.execute("SELECT password_hash FROM users WHERE id = ?", (user["id"],)).fetchone()
            if not cur_row:
                raise fail(401, "not_authenticated")
            if ok and cur_row["password_hash"] != old_hash:
                ok = False
            if ok and new_hash is not None:
                conn.execute(
                    "UPDATE users SET password_hash = ?, password_changed_at = ? WHERE id = ?",
                    (new_hash, time.time(), user["id"]),
                )
                # Diğer tüm oturumları kapat (bu oturum açık kalır)
                conn.execute("DELETE FROM sessions WHERE user_id = ? AND token_hash != ?", (user["id"], user["session_hash"]))
                security.clear_failures(conn, keys)
                db.audit(conn, user, "password_changed", ip=ip)
            else:
                lock_for = security.register_failure(conn, keys)
    if not ok:
        if lock_for:
            raise _locked(lock_for)
        raise fail(400, "wrong_current_password")
    return {"ok": True}


# ===========================================================================
# Ürünler
# ===========================================================================

VALID_BUILTIN_MODELS = ("1", "2", "4", "7", "8")
_SAFE_SEGMENT_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]*$")
IMAGE_PATH_RE = re.compile(r"^(?:assets/images(?:/stock)?|/uploads/images)/([A-Za-z0-9][A-Za-z0-9._-]*\.(?:jpg|jpeg|png|webp))$")
GLB_PATH_RE = re.compile(
    r"^(?:OPTIMIZED/(avize(?:1|2|4|7|8)\.glb)|models_3d_new/([A-Za-z0-9][A-Za-z0-9._-]*\.glb)|/uploads/models/([A-Za-z0-9][A-Za-z0-9._-]*\.glb))$"
)
VIDEO_PATH_RE = re.compile(r"^(?:assets/videos|/uploads/videos)/([A-Za-z0-9][A-Za-z0-9._-]*\.(?:mp4|webm))$")


def _validate_media_path(value: str, pattern: re.Pattern[str]) -> bool:
    """Medya yollarını uzantı, karakter seti ve path traversal'a karşı doğrular."""
    if not value or "\\" in value or ".." in value or "\x00" in value:
        return False
    m = pattern.fullmatch(value)
    if not m:
        return False
    filename = next((g for g in m.groups() if g), "")
    if not filename or not _SAFE_SEGMENT_RE.fullmatch(filename):
        return False
    if value.startswith("/uploads/"):
        root = config.UPLOAD_DIR.resolve()
        resolved = (root / value[len("/uploads/"):]).resolve()
    else:
        root = config.BASE_DIR.resolve()
        resolved = (root / value.lstrip("/")).resolve()
    try:
        resolved.relative_to(root)
    except ValueError:
        return False
    return True


def _resolve_upload_file(url: str | None) -> Path | None:
    """/uploads/<kind>/<file> yolunu güvenli biçimde UPLOAD_DIR altındaki gerçek dosyaya çözer."""
    if not url or not isinstance(url, str) or not url.startswith("/uploads/"):
        return None
    if "\\" in url or ".." in url or "\x00" in url:
        return None
    rel = url[len("/uploads/"):]
    parts = rel.split("/")
    if len(parts) != 2 or parts[0] not in ("images", "models", "videos"):
        return None
    if not _SAFE_SEGMENT_RE.fullmatch(parts[1]):
        return None
    root = config.UPLOAD_DIR.resolve()
    candidate = (root / parts[0] / parts[1]).resolve()
    try:
        candidate.relative_to(root)
    except ValueError:
        return None
    return candidate


def _cleanup_unused_upload_paths(conn: sqlite3.Connection, candidate_urls: Iterable[str | None]) -> None:
    """Artık hiçbir ürün veya site ayarında kullanılmayan /uploads/ dosyalarını diskten temizler."""
    unique_urls = {u for u in candidate_urls if isinstance(u, str) and u.startswith("/uploads/")}
    if not unique_urls:
        return
    referenced: set[str] = set()
    for row in conn.execute("SELECT data FROM products"):
        try:
            pdata = json.loads(row["data"])
        except json.JSONDecodeError:
            continue
        for field in ("image", "glbPath"):
            val = pdata.get(field)
            if isinstance(val, str) and val.startswith("/uploads/"):
                referenced.add(val)
        gallery = pdata.get("gallery")
        if isinstance(gallery, list):
            for gurl in gallery:
                if isinstance(gurl, str) and gurl.startswith("/uploads/"):
                    referenced.add(gurl)
    settings_data = db.get_settings(conn)
    for field in ("hero_video", "hero_poster", "atelier_image"):
        val = settings_data.get(field)
        if isinstance(val, str) and val.startswith("/uploads/"):
            referenced.add(val)
    for url in unique_urls - referenced:
        target = _resolve_upload_file(url)
        if target is not None and target.is_file():
            try:
                target.unlink(missing_ok=True)
            except OSError:
                pass


class I18nText(BaseModel):
    tm: str = Field(default="", max_length=4000)
    ru: str = Field(default="", max_length=4000)
    en: str = Field(default="", max_length=4000)


class ProductIn(BaseModel):
    sku: str = Field(default="", max_length=40)
    category: str
    image: str = Field(max_length=300)
    gallery: list[str] = Field(default_factory=list, max_length=8)
    glbPath: str | None = Field(default=None, max_length=300)
    model3d: str | None = None
    price: str = Field(default="", max_length=40)
    old_price: str = Field(default="", max_length=40)
    on_sale: bool = False
    discount_percent: int | None = Field(default=None, ge=0, le=95)
    power: str = Field(default="", max_length=80)
    dimensions: str = Field(default="", max_length=80)
    area: str = Field(default="", max_length=40)
    weight: str = Field(default="", max_length=40)
    drop_range: str = Field(default="", max_length=80)
    rooms: list[str] = Field(default_factory=list, max_length=8)
    ceiling_type: I18nText = I18nText()
    control: I18nText = I18nText()
    warranty: I18nText = I18nText()
    name: I18nText
    material: I18nText = I18nText()
    desc: I18nText = I18nText()
    in_stock: bool = True
    featured: bool = False
    contain: bool = False
    sort_order: int | None = None
    expected_updated_at: float | None = None


_VALID_ROOMS = ("living", "dining", "bedroom", "duplex", "hallway")


def _parse_price_amount(raw: str | None) -> int:
    digits = re.sub(r"[^\d]", "", str(raw or ""))
    return int(digits) if digits else 0


def _extract_price_suffix(raw: str | None) -> str:
    text = str(raw or "").strip()
    m = re.search(r"([A-Za-z$€₽£]+)\s*$", text)
    if m:
        return m.group(1)
    return "TMT"


def _format_price_amount(amount: int, suffix: str = "TMT") -> str:
    n = max(0, int(round(amount)))
    grouped = f"{n:,}".replace(",", " ")
    return f"{grouped} {suffix}".strip()


def _infer_discount_percent(old_price: str | None, price: str | None) -> int:
    old_n = _parse_price_amount(old_price)
    cur_n = _parse_price_amount(price)
    if old_n > cur_n > 0:
        pct = int(round(((old_n - cur_n) / old_n) * 100))
        return max(1, min(95, pct))
    return 0


def _compute_discounted_amount(base_amount: int, pct: int, round_step: int = 0) -> int:
    if base_amount <= 1:
        return max(0, base_amount)
    clamped_pct = max(1, min(95, int(pct)))
    raw = int(round(base_amount * (100 - clamped_pct) / 100.0))
    result = raw
    if round_step and round_step > 1:
        stepped = int(round(raw / round_step) * round_step)
        if 1 <= stepped < base_amount:
            result = stepped
    return max(1, min(base_amount - 1, result))


def _apply_sale_to_product_data(
    pdata: dict[str, Any],
    *,
    on_sale: bool,
    discount_percent: int | None = None,
    price: str | None = None,
    old_price: str | None = None,
    round_step: int = 0,
    restore_price: bool = True,
) -> dict[str, Any]:
    if not on_sale:
        pdata["on_sale"] = False
        if restore_price:
            prev_old = str(pdata.get("old_price") or "").strip()
            if _parse_price_amount(prev_old) > 0:
                pdata["price"] = prev_old
            pdata["old_price"] = ""
        elif price is not None and price.strip():
            pdata["price"] = price.strip()
        pdata["discount_percent"] = 0
        return pdata

    pdata["on_sale"] = True
    suffix = _extract_price_suffix(old_price or price or pdata.get("old_price") or pdata.get("price"))
    explicit_price = (price or "").strip() if price is not None else ""
    explicit_old = (old_price or "").strip() if old_price is not None else ""

    if explicit_price or explicit_old:
        if explicit_old:
            pdata["old_price"] = explicit_old
        elif not str(pdata.get("old_price") or "").strip() and str(pdata.get("price") or "").strip():
            pdata["old_price"] = str(pdata["price"]).strip()
        if explicit_price:
            pdata["price"] = explicit_price
        inferred = _infer_discount_percent(pdata.get("old_price"), pdata.get("price"))
        if inferred > 0:
            pdata["discount_percent"] = inferred
        elif discount_percent is not None and 1 <= discount_percent <= 95:
            pdata["discount_percent"] = int(discount_percent)
        else:
            pdata["discount_percent"] = 0
        return pdata

    if discount_percent is not None and 1 <= discount_percent <= 95:
        existing_old = str(pdata.get("old_price") or "").strip()
        existing_cur = str(pdata.get("price") or "").strip()
        # Use old_price as the true base if already on sale so changing % never compounds discounts.
        base_str = existing_old if _parse_price_amount(existing_old) > 0 else existing_cur
        base_num = _parse_price_amount(base_str)
        if base_num > 1:
            new_num = _compute_discounted_amount(base_num, discount_percent, round_step=round_step)
            pdata["old_price"] = _format_price_amount(base_num, suffix)
            pdata["price"] = _format_price_amount(new_num, suffix)
            pdata["discount_percent"] = _infer_discount_percent(pdata["old_price"], pdata["price"]) or int(discount_percent)
        else:
            pdata["discount_percent"] = int(discount_percent)
        return pdata

    inferred = _infer_discount_percent(pdata.get("old_price"), pdata.get("price"))
    pdata["discount_percent"] = inferred
    return pdata


def _clean_product(body: ProductIn) -> dict[str, Any]:
    if body.category not in config.CATEGORIES:
        raise fail(400, "invalid_category")
    if not _validate_media_path(body.image, IMAGE_PATH_RE):
        raise fail(400, "invalid_image")
    clean_gallery: list[str] = []
    for gurl in body.gallery[:8]:
        gurl_s = (gurl or "").strip()
        if not gurl_s:
            continue
        if not _validate_media_path(gurl_s, IMAGE_PATH_RE):
            raise fail(400, "invalid_image")
        if gurl_s not in clean_gallery:
            clean_gallery.append(gurl_s)
    if body.glbPath and not _validate_media_path(body.glbPath, GLB_PATH_RE):
        raise fail(400, "invalid_model")
    if body.model3d not in (None, "", *VALID_BUILTIN_MODELS):
        raise fail(400, "invalid_model")
    if not body.name.tm.strip():
        raise fail(400, "name_required")
    for field in ("name",):
        for lang in ("tm", "ru", "en"):
            if len(getattr(getattr(body, field), lang)) > 120:
                raise fail(400, "name_too_long")
    clean_rooms = [r for r in body.rooms if r in _VALID_ROOMS]
    clean_price = body.price.strip()
    clean_old_price = body.old_price.strip()
    on_sale = bool(body.on_sale)
    if on_sale:
        inferred_pct = _infer_discount_percent(clean_old_price, clean_price)
        if inferred_pct > 0:
            clean_pct = inferred_pct
        elif body.discount_percent is not None and 1 <= body.discount_percent <= 95:
            clean_pct = int(body.discount_percent)
        else:
            clean_pct = 0
    else:
        clean_pct = 0
    data = {
        "sku": body.sku.strip(),
        "category": body.category,
        "image": body.image,
        "gallery": clean_gallery,
        "glbPath": body.glbPath or None,
        "model3d": body.model3d or None,
        "price": clean_price,
        "old_price": clean_old_price,
        "on_sale": on_sale,
        "discount_percent": clean_pct,
        "power": body.power.strip(),
        "dimensions": body.dimensions.strip(),
        "area": body.area.strip(),
        "weight": body.weight.strip()[:40],
        "drop_range": body.drop_range.strip()[:80],
        "rooms": clean_rooms,
        "ceiling_type": {k: v.strip()[:220] for k, v in body.ceiling_type.model_dump().items()},
        "control": {k: v.strip()[:220] for k, v in body.control.model_dump().items()},
        "warranty": {k: v.strip()[:220] for k, v in body.warranty.model_dump().items()},
        "name": {k: v.strip() for k, v in body.name.model_dump().items()},
        "material": {k: v.strip()[:300] for k, v in body.material.model_dump().items()},
        "desc": {k: v.strip()[:2000] for k, v in body.desc.model_dump().items()},
        "featured": body.featured,
        "contain": body.contain,
    }
    db.sanitize_product_warranty(data)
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
            saved_row = _get_product(conn, pid)
            product = db.product_row_to_dict(saved_row)
            product["_updated_at"] = saved_row["updated_at"]
            product["_updated_by"] = saved_row["updated_by"]
    return {"product": product}


@admin_router.put("/products/{product_id}")
def update_product(product_id: str, body: ProductIn, request: Request, user: dict[str, Any] = Depends(current_user)) -> dict[str, Any]:
    data = _clean_product(body)
    old_uploads: list[str | None] = []
    with db.get_db() as conn:
        with db.transaction(conn):
            row = _get_product(conn, product_id)
            if body.expected_updated_at is not None:
                cur_ts = float(row["updated_at"] or 0.0)
                if abs(cur_ts - float(body.expected_updated_at)) > 0.01:
                    raise fail(409, "conflict_modified", updated_by=row["updated_by"] or "", updated_at=cur_ts)
            old = json.loads(row["data"])
            old_uploads = [old.get("image"), old.get("glbPath")]
            if isinstance(old.get("gallery"), list):
                old_uploads.extend(old["gallery"])
            merged = {**old, **data}  # 'studio' gibi panelde olmayan alanlar korunur
            if merged.get("model3d") or merged.get("glbPath"):
                merged.pop("model3d_removed", None)
            elif old.get("model3d") or old.get("glbPath"):
                merged["model3d_removed"] = True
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
            saved_row = _get_product(conn, product_id)
            product = db.product_row_to_dict(saved_row)
            product["_updated_at"] = saved_row["updated_at"]
            product["_updated_by"] = saved_row["updated_by"]
        _cleanup_unused_upload_paths(conn, old_uploads)
    return {"product": product}


class StockIn(BaseModel):
    in_stock: bool


class Model3dPatchIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    model3d: str | None = Field(default=None, max_length=12)
    glbPath: str | None = Field(default=None, max_length=240)


@admin_router.patch("/products/{product_id}/model3d")
def set_product_model3d(
    product_id: str,
    body: Model3dPatchIn,
    request: Request,
    user: dict[str, Any] = Depends(current_user),
) -> dict[str, Any]:
    clean_model3d = (body.model3d or "").strip() or None
    clean_glb = (body.glbPath or "").strip() or None
    if clean_model3d is not None and clean_model3d not in VALID_BUILTIN_MODELS:
        raise fail(400, "invalid_model")
    if clean_glb is not None and not _validate_media_path(clean_glb, GLB_PATH_RE):
        raise fail(400, "invalid_model")
    if clean_glb is not None:
        m_builtin = re.fullmatch(r"OPTIMIZED/avize(1|2|4|7|8)\.glb", clean_glb)
        if m_builtin:
            clean_model3d = m_builtin.group(1)
        else:
            clean_model3d = None
    elif clean_model3d is not None:
        clean_glb = f"OPTIMIZED/avize{clean_model3d}.glb"

    old_uploads: list[str | None] = []
    with db.get_db() as conn:
        with db.transaction(conn):
            row = _get_product(conn, product_id)
            pdata = json.loads(row["data"])
            old_glb = pdata.get("glbPath")
            old_model3d = pdata.get("model3d")
            had_3d = bool(old_model3d or old_glb)
            old_uploads = [old_glb]
            pdata["model3d"] = clean_model3d
            pdata["glbPath"] = clean_glb
            if clean_model3d or clean_glb:
                pdata.pop("model3d_removed", None)
                action = "product_model3d_replaced" if had_3d else "product_model3d_updated"
            else:
                pdata["model3d_removed"] = True
                action = "product_model3d_removed"
            conn.execute(
                "UPDATE products SET data = ?, updated_at = ?, updated_by = ? WHERE id = ?",
                (json.dumps(pdata, ensure_ascii=False), time.time(), user["username"], product_id),
            )
            name = pdata.get("name", {}).get("tm", "")
            db.audit(
                conn,
                user,
                action,
                target=product_id,
                details={
                    "name": name,
                    "old_model3d": old_model3d,
                    "old_glb": old_glb,
                    "model3d": clean_model3d,
                    "glbPath": clean_glb,
                },
                ip=client_ip(request),
            )
            product = db.product_row_to_dict(_get_product(conn, product_id))
        _cleanup_unused_upload_paths(conn, old_uploads)
    return {"ok": True, "product": product}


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


class SaleIn(BaseModel):
    on_sale: bool
    discount_percent: int | None = Field(default=None, ge=0, le=95)
    price: str | None = Field(default=None, max_length=40)
    old_price: str | None = Field(default=None, max_length=40)
    round_step: int = Field(default=0, ge=0, le=500)
    restore_price: bool = True


class BulkSaleIn(BaseModel):
    product_ids: list[str] = Field(min_length=1, max_length=500)
    on_sale: bool
    discount_percent: int | None = Field(default=None, ge=0, le=95)
    round_step: int = Field(default=0, ge=0, le=500)
    restore_price: bool = True


@admin_router.patch("/products/{product_id}/sale")
def set_sale(product_id: str, body: SaleIn, request: Request, user: dict[str, Any] = Depends(current_user)) -> dict[str, Any]:
    with db.get_db() as conn:
        with db.transaction(conn):
            row = _get_product(conn, product_id)
            pdata = json.loads(row["data"])
            _apply_sale_to_product_data(
                pdata,
                on_sale=bool(body.on_sale),
                discount_percent=body.discount_percent,
                price=body.price,
                old_price=body.old_price,
                round_step=body.round_step,
                restore_price=body.restore_price,
            )
            conn.execute(
                "UPDATE products SET data = ?, updated_at = ?, updated_by = ? WHERE id = ?",
                (json.dumps(pdata, ensure_ascii=False), time.time(), user["username"], product_id),
            )
            name = pdata.get("name", {}).get("tm", "")
            db.audit(
                conn,
                user,
                "sale_changed",
                target=product_id,
                details={
                    "name": name,
                    "on_sale": bool(pdata.get("on_sale")),
                    "discount_percent": int(pdata.get("discount_percent") or 0),
                    "price": pdata.get("price", ""),
                    "old_price": pdata.get("old_price", ""),
                },
                ip=client_ip(request),
            )
            product = db.product_row_to_dict(_get_product(conn, product_id))
    return {"product": product}


@admin_router.post("/products/sale-bulk")
def set_sale_bulk(body: BulkSaleIn, request: Request, user: dict[str, Any] = Depends(current_user)) -> dict[str, Any]:
    if body.on_sale and (body.discount_percent is None or body.discount_percent < 1 or body.discount_percent > 95):
        raise fail(400, "invalid_discount_percent")
    unique_ids = list(dict.fromkeys(str(pid).strip() for pid in body.product_ids if str(pid).strip()))
    if not unique_ids:
        raise fail(400, "no_products_selected")
    updated: list[dict[str, Any]] = []
    now = time.time()
    with db.get_db() as conn:
        with db.transaction(conn):
            for pid in unique_ids:
                row = conn.execute("SELECT * FROM products WHERE id = ?", (pid,)).fetchone()
                if not row:
                    continue
                pdata = json.loads(row["data"])
                _apply_sale_to_product_data(
                    pdata,
                    on_sale=bool(body.on_sale),
                    discount_percent=body.discount_percent,
                    round_step=body.round_step,
                    restore_price=body.restore_price,
                )
                conn.execute(
                    "UPDATE products SET data = ?, updated_at = ?, updated_by = ? WHERE id = ?",
                    (json.dumps(pdata, ensure_ascii=False), now, user["username"], pid),
                )
                updated.append(db.product_row_to_dict(_get_product(conn, pid)))
            if not updated:
                raise fail(404, "product_not_found")
            db.audit(
                conn,
                user,
                "sale_bulk_changed",
                target=f"{len(updated)} products",
                details={
                    "count": len(updated),
                    "on_sale": bool(body.on_sale),
                    "discount_percent": int(body.discount_percent or 0) if body.on_sale else 0,
                },
                ip=client_ip(request),
            )
    return {"products": updated, "updated_count": len(updated)}


@admin_router.delete("/products/{product_id}")
def delete_product(product_id: str, request: Request, user: dict[str, Any] = Depends(current_user)) -> dict[str, Any]:
    old_uploads: list[str | None] = []
    with db.get_db() as conn:
        with db.transaction(conn):
            row = _get_product(conn, product_id)
            old_data = json.loads(row["data"])
            old_uploads = [old_data.get("image"), old_data.get("glbPath")]
            if isinstance(old_data.get("gallery"), list):
                old_uploads.extend(old_data["gallery"])
            conn.execute("DELETE FROM products WHERE id = ?", (product_id,))
            db.audit(conn, user, "product_deleted", target=product_id, details={"backup": old_data}, ip=client_ip(request))
        _cleanup_unused_upload_paths(conn, old_uploads)
    return {"ok": True}


# ===========================================================================
# Dosya yükleme
# ===========================================================================

UPLOAD_KINDS: dict[str, dict[str, Any]] = {
    "image":  {"dir": "images", "max": config.MAX_IMAGE_BYTES, "director": False},
    "model":  {"dir": "models", "max": config.MAX_MODEL_BYTES, "director": False},
    "video":  {"dir": "videos", "max": config.MAX_VIDEO_BYTES, "director": False},
    "poster": {"dir": "images", "max": config.MAX_IMAGE_BYTES, "director": False},
}

_MP4_BRANDS = {
    b"isom", b"iso2", b"iso3", b"iso4", b"iso5", b"iso6",
    b"avc1", b"hvc1", b"hev1", b"mp41", b"mp42", b"mp71", b"M4V ", b"qt  ", b"MSNV", b"dash",
}

_ALLOWED_UPLOAD_EXTS: dict[str, set[str]] = {
    ".jpg":  {".jpg", ".jpeg", ".jfif"},
    ".png":  {".png"},
    ".webp": {".webp"},
    ".glb":  {".glb"},
    ".mp4":  {".mp4"},
    ".webm": {".webm"},
}

_ALLOWED_UPLOAD_MIMES: dict[str, set[str]] = {
    ".jpg":  {"image/jpeg", "image/jpg"},
    ".png":  {"image/png"},
    ".webp": {"image/webp"},
    ".glb":  {"model/gltf-binary", "application/octet-stream"},
    ".mp4":  {"video/mp4", "application/octet-stream"},
    ".webm": {"video/webm", "application/octet-stream"},
}


def _detect_type(kind: str, head: bytes, max_bytes: int) -> str | None:
    if len(head) < 12:
        return None
    if kind in ("image", "poster"):
        if head.startswith(b"\xff\xd8\xff"):
            return ".jpg"
        if head.startswith(b"\x89PNG\r\n\x1a\n"):
            return ".png"
        if head[:4] == b"RIFF" and head[8:12] == b"WEBP":
            return ".webp"
        return None
    if kind == "model":
        if head[:4] != b"glTF":
            return None
        version, declared_len = struct.unpack("<II", head[4:12])
        if version != 2 or declared_len < 20 or declared_len > max_bytes:
            return None
        return ".glb"
    if kind == "video":
        if head[4:8] == b"ftyp" and head[8:12] in _MP4_BRANDS:
            return ".mp4"
        if head.startswith(b"\x1a\x45\xdf\xa3"):
            return ".webm"
        return None
    return None


def _validate_upload_metadata(ext: str, filename: str | None, content_type: str | None) -> bool:
    """Dosya uzantısı ve istemci MIME türünün tespit edilen dosya biçimiyle tutarlılığını doğrular."""
    raw_name = (filename or "").strip()
    if raw_name:
        if "\x00" in raw_name:
            return False
        suffix = Path(raw_name.replace("\\", "/")).suffix.lower()
        if suffix and suffix not in _ALLOWED_UPLOAD_EXTS.get(ext, set()):
            return False
    mime = (content_type or "").split(";", 1)[0].strip().lower()
    if mime and mime != "application/octet-stream":
        if mime not in _ALLOWED_UPLOAD_MIMES.get(ext, set()):
            return False
    return True


def _sanitize_audit_filename(filename: str | None) -> str:
    base = Path((filename or "").replace("\\", "/")).name
    return re.sub(r"[\x00-\x1f\x7f]", "", base)[:120]


@admin_router.post("/upload/{kind}")
async def upload(kind: str, request: Request, file: UploadFile = File(...), user: dict[str, Any] = Depends(current_user)) -> dict[str, Any]:
    spec = UPLOAD_KINDS.get(kind)
    if not spec:
        raise fail(404, "unknown_upload_kind")
    if spec["director"] and user["role"] != "director":
        raise fail(403, "director_only")

    head_buf = bytearray()
    while len(head_buf) < 16:
        part = await file.read(16 - len(head_buf))
        if not part:
            break
        head_buf.extend(part)
    head = bytes(head_buf)

    ext = _detect_type(kind, head, spec["max"])
    if not ext or not _validate_upload_metadata(ext, file.filename, file.content_type):
        await file.close()
        raise fail(400, "invalid_file_type")

    target_dir = (config.UPLOAD_DIR / spec["dir"]).resolve()
    target_dir.mkdir(parents=True, exist_ok=True)
    name = f"{uuid.uuid4().hex}{ext}"
    target = (target_dir / name).resolve()
    if not target.is_relative_to(target_dir):
        await file.close()
        raise fail(400, "invalid_file_type")

    glb_declared_len = 0
    if ext == ".glb":
        _, glb_declared_len = struct.unpack("<II", head[4:12])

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
        if ext == ".glb" and (size < 20 or size < glb_declared_len):
            raise fail(400, "invalid_file_type")
    except BaseException:
        target.unlink(missing_ok=True)
        raise
    finally:
        await file.close()

    url = f"/uploads/{spec['dir']}/{name}"
    with db.get_db() as conn:
        with db.transaction(conn):
            db.audit(conn, user, "file_uploaded", target=url,
                     details={"kind": kind, "bytes": size, "original": _sanitize_audit_filename(file.filename)}, ip=client_ip(request))
    return {"url": url, "bytes": size}


class DiscardUploadsIn(BaseModel):
    urls: list[str] = Field(default_factory=list, max_length=24)


@admin_router.post("/uploads/discard")
def discard_uploads(body: DiscardUploadsIn, user: dict[str, Any] = Depends(current_user)) -> dict[str, Any]:
    """Kaydedilmeden iptal edilen geçici /uploads/ dosyalarını diskten temizler."""
    with db.get_db() as conn:
        _cleanup_unused_upload_paths(conn, body.urls)
    return {"ok": True}


# ===========================================================================
# Otomatik çeviri
# ===========================================================================


class TranslateIn(BaseModel):
    text: str = Field(max_length=4000)
    source: str = "tm"
    targets: list[str] = Field(default_factory=lambda: ["ru", "en"])
    kind: str = "text"


_translate_hits: dict[int, deque] = defaultdict(deque)


@admin_router.post("/translate")
def do_translate(body: TranslateIn, user: dict[str, Any] = Depends(current_user)) -> dict[str, Any]:
    if body.source not in translate.LANG_NAMES or body.kind not in ("text", "name", "material", "desc"):
        raise fail(400, "invalid_translate_request")
    targets = [t for t in body.targets[:3] if t in translate.LANG_NAMES and t != body.source]
    now = time.time()
    hits = _translate_hits[user["id"]]
    while hits and now - hits[0] > 60:
        hits.popleft()
    if len(hits) >= 30:
        raise fail(429, "too_many_requests", retry_after=int(60 - (now - hits[0])) + 1)
    hits.append(now)
    try:
        result = translate.translate(body.text, body.source, targets, body.kind)
    except translate.TranslateError as exc:
        raise fail(503, str(exc))
    return {"translations": result}


# ===========================================================================
# Site ayarları (Admin + Müdür — web sitesi içindeki tüm içerikler)
# ===========================================================================


class SettingsIn(BaseModel):
    phone: str = Field(max_length=40)
    whatsapp: str = Field(max_length=20)
    address: I18nText
    showroom_unit: I18nText = I18nText()
    hours: I18nText
    instagram: str = Field(default="", max_length=200)
    telegram: str = Field(default="", max_length=200)
    imo: str = Field(default="", max_length=120)
    email: str = Field(default="", max_length=120)
    delivery_note: I18nText = I18nText()
    payment_note: I18nText = I18nText()
    hero_video: str = Field(max_length=300)
    hero_poster: str = Field(max_length=300)
    atelier_image: str = Field(default="assets/images/atelier-architecture.jpg", max_length=300)
    banner_badge: I18nText = I18nText()
    banner_title: I18nText = I18nText()
    banner_accent: I18nText = I18nText()
    banner_desc: I18nText = I18nText()
    expected_version: str | None = None


def _normalize_instagram(raw: str) -> str:
    val = (raw or "").strip()
    if not val:
        return ""
    if val.startswith("@"):
        val = "https://instagram.com/" + val[1:].strip()
    elif re.match(r"^(?:www\.)?instagram\.com/", val, re.IGNORECASE):
        val = "https://" + val
    elif val.lower().startswith("http://"):
        val = "https://" + val[7:]
    parsed = urlparse(val)
    host = (parsed.netloc or "").lower()
    path = (parsed.path or "").strip()
    if parsed.scheme != "https" or host not in ("instagram.com", "www.instagram.com"):
        raise fail(400, "invalid_instagram")
    cleaned = f"https://{host}{path}"
    if not re.fullmatch(r"https://(www\.)?instagram\.com/[\w.\-/]+", cleaned):
        raise fail(400, "invalid_instagram")
    return cleaned


def _normalize_telegram(raw: str) -> str:
    val = (raw or "").strip()
    if not val:
        return ""
    if val.startswith("@"):
        val = "https://t.me/" + val[1:].strip()
    elif re.match(r"^(?:www\.)?(?:t\.me|telegram\.me)/", val, re.IGNORECASE):
        val = "https://" + val
    elif val.lower().startswith("http://"):
        val = "https://" + val[7:]
    parsed = urlparse(val)
    host = (parsed.netloc or "").lower()
    if host in ("www.t.me", "www.telegram.me"):
        host = host[4:]
    path = (parsed.path or "").strip()
    if parsed.scheme != "https" or host not in ("t.me", "telegram.me"):
        raise fail(400, "invalid_telegram")
    cleaned = f"https://{host}{path}"
    if not re.fullmatch(r"https://(t\.me|telegram\.me)/[+\w.\-/]+", cleaned):
        raise fail(400, "invalid_telegram")
    return cleaned


@admin_router.get("/settings")
def get_settings(user: dict[str, Any] = Depends(current_user)) -> dict[str, Any]:
    with db.get_db() as conn:
        data = db.get_settings(conn)
    return {
        "settings": {k: data.get(k) for k in PUBLIC_SETTING_KEYS},
        "version": str(data.get("_settings_version") or "0"),
    }


@admin_router.put("/settings")
def put_settings(body: SettingsIn, request: Request, user: dict[str, Any] = Depends(current_user)) -> dict[str, Any]:
    whatsapp = re.sub(r"\D", "", body.whatsapp)
    if not 8 <= len(whatsapp) <= 15:
        raise fail(400, "invalid_whatsapp")
    if not re.fullmatch(r"[+\d\s()\-]{6,40}", body.phone.strip()):
        raise fail(400, "invalid_phone")
    if not _validate_media_path(body.hero_video, VIDEO_PATH_RE):
        raise fail(400, "invalid_video")
    if not _validate_media_path(body.hero_poster, IMAGE_PATH_RE):
        raise fail(400, "invalid_image")
    if not _validate_media_path(body.atelier_image, IMAGE_PATH_RE):
        raise fail(400, "invalid_image")
    instagram = _normalize_instagram(body.instagram)
    telegram = _normalize_telegram(body.telegram)
    imo = body.imo.strip()[:120]
    email = body.email.strip()
    if email and not re.fullmatch(r"[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}", email):
        raise fail(400, "invalid_email")

    new_values = {
        "phone": body.phone.strip(),
        "whatsapp": whatsapp,
        "address": {k: v.strip()[:200] for k, v in body.address.model_dump().items()},
        "showroom_unit": {k: v.strip()[:160] for k, v in body.showroom_unit.model_dump().items()},
        "hours": {k: v.strip()[:120] for k, v in body.hours.model_dump().items()},
        "instagram": instagram,
        "telegram": telegram,
        "imo": imo,
        "email": email,
        "delivery_note": {k: v.strip()[:400] for k, v in body.delivery_note.model_dump().items()},
        "payment_note": {k: v.strip()[:400] for k, v in body.payment_note.model_dump().items()},
        "hero_video": body.hero_video,
        "hero_poster": body.hero_poster,
        "atelier_image": body.atelier_image,
        "banner_badge": {k: v.strip()[:120] for k, v in body.banner_badge.model_dump().items()},
        "banner_title": {k: v.strip()[:160] for k, v in body.banner_title.model_dump().items()},
        "banner_accent": {k: v.strip()[:160] for k, v in body.banner_accent.model_dump().items()},
        "banner_desc": {k: v.strip()[:500] for k, v in body.banner_desc.model_dump().items()},
    }
    old_uploads: list[str | None] = []
    new_version = secrets.token_hex(8)
    with db.get_db() as conn:
        with db.transaction(conn):
            old = db.get_settings(conn)
            cur_version = str(old.get("_settings_version") or "0")
            if body.expected_version is not None and body.expected_version != cur_version:
                raise fail(409, "conflict_modified", version=cur_version)
            old_uploads = [old.get("hero_video"), old.get("hero_poster"), old.get("atelier_image")]
            changed = [k for k, v in new_values.items() if old.get(k) != v]
            for key, value in new_values.items():
                conn.execute(
                    "INSERT INTO settings(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                    (key, json.dumps(value, ensure_ascii=False)),
                )
            conn.execute(
                "INSERT INTO settings(key, value) VALUES ('_settings_version', ?)"
                " ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                (json.dumps(new_version),),
            )
            db.audit(conn, user, "settings_updated", details={"changed": changed}, ip=client_ip(request))
        _cleanup_unused_upload_paths(conn, old_uploads)
    return {"settings": new_values, "version": new_version}


# ===========================================================================
# 1 Kilitli Müdür Cihazı + 3 Admin Bölmesi & Cihaz Onay Yönetimi (Müdür)
# ===========================================================================


class NewUserIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    username: str = Field(max_length=32)
    display_name: str = Field(min_length=1, max_length=60)
    password: str = Field(max_length=256)
    slot_number: int | None = None


class UpdateUserIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    display_name: str | None = Field(default=None, min_length=1, max_length=60)
    password: str | None = Field(default=None, max_length=256)
    is_active: bool | None = None


class FreezeSlotIn(BaseModel):
    frozen: bool


class ApproveRequestIn(BaseModel):
    slot_number: int | None = None


def _validate_slot_number(slot_number: int) -> int:
    if slot_number not in config.ADMIN_SLOTS:
        raise fail(400, "invalid_slot")
    return slot_number


def _fire_admin_user(conn: sqlite3.Connection, director: dict[str, Any], target_row: sqlite3.Row, ip: str) -> None:
    """Admini anında işten çıkarır: oturum ve cihazı iptal eder, bölmeyi boşaltır, ürünleri korur."""
    now = time.time()
    bound = security.get_user_bound_device(conn, target_row["id"])
    device_label = bound["label"] if bound else None
    if bound:
        conn.execute(
            "INSERT OR REPLACE INTO revoked_devices(token_hash, reason, revoked_at) VALUES (?, 'fired', ?)",
            (bound["token_hash"], now),
        )
    conn.execute("DELETE FROM sessions WHERE user_id = ?", (target_row["id"],))
    conn.execute("DELETE FROM trusted_devices WHERE user_id = ?", (target_row["id"],))
    conn.execute("DELETE FROM device_requests WHERE user_id = ?", (target_row["id"],))
    conn.execute("DELETE FROM throttle WHERE key = ?", (f"user:{target_row['username'].lower()}",))
    conn.execute("DELETE FROM users WHERE id = ?", (target_row["id"],))
    db.audit(
        conn, director, "admin_fired",
        target=target_row["username"],
        details={
            "display_name": target_row["display_name"],
            "slot": target_row["slot_number"],
            "device": device_label,
        },
        ip=ip,
    )


@admin_router.get("/slots")
def get_slots(request: Request, response: Response, user: dict[str, Any] = Depends(director_only)) -> dict[str, Any]:
    """1 Kilitli Müdür Cihazı + 3 Admin Bölmesi + Bekleyen Cihaz Başvurularını döner."""
    response.headers["Cache-Control"] = "no-store"
    now = time.time()
    online_cutoff = now - config.ONLINE_THRESHOLD_SECONDS
    current_dev = request.cookies.get(config.DEVICE_COOKIE)
    current_dev_hash = security.token_hash(current_dev) if current_dev else None

    with db.get_db() as conn:
        dir_row = conn.execute("SELECT * FROM users WHERE role = 'director' LIMIT 1").fetchone()
        dir_dev = security.get_user_bound_device(conn, dir_row["id"]) if dir_row else None
        dir_last_seen = conn.execute(
            "SELECT MAX(last_seen_at) FROM sessions WHERE user_id = ? AND expires_at > ?",
            (dir_row["id"], now),
        ).fetchone()[0] if dir_row else None

        director_info = {
            "id": dir_row["id"],
            "username": dir_row["username"],
            "display_name": dir_row["display_name"],
            "last_login_at": dir_row["last_login_at"],
            "online": bool(dir_last_seen and dir_last_seen >= online_cutoff),
            "last_seen_at": dir_last_seen,
            "device": {
                "id": dir_dev["id"],
                "label": dir_dev["label"],
                "ip": dir_dev["ip"],
                "created_at": dir_dev["created_at"],
                "last_used_at": dir_dev["last_used_at"],
                "current": bool(current_dev_hash and dir_dev["token_hash"] == current_dev_hash),
            } if dir_dev else None,
        } if dir_row else None

        admins = conn.execute(
            "SELECT u.*, td.id AS dev_id, td.label AS dev_label, td.ip AS dev_ip,"
            " td.created_at AS dev_created_at, td.last_used_at AS dev_last_used_at,"
            " (SELECT COUNT(*) FROM sessions s WHERE s.user_id = u.id AND s.expires_at > ?) AS active_sessions,"
            " (SELECT MAX(s.last_seen_at) FROM sessions s WHERE s.user_id = u.id AND s.expires_at > ?) AS last_seen_at"
            " FROM users u LEFT JOIN trusted_devices td ON td.user_id = u.id"
            " WHERE u.role = 'admin'",
            (now, now),
        ).fetchall()
        by_slot = {int(r["slot_number"]): r for r in admins if r["slot_number"] in config.ADMIN_SLOTS}

        slots = []
        for slot_num in config.ADMIN_SLOTS:
            r = by_slot.get(slot_num)
            if not r:
                slots.append({
                    "slot_number": slot_num,
                    "occupied": False,
                    "status": "empty",
                    "online": False,
                    "last_seen_at": None,
                    "user": None,
                    "device": None,
                })
            else:
                has_device = r["dev_id"] is not None
                is_active = bool(r["is_active"])
                online = bool(is_active and r["last_seen_at"] and r["last_seen_at"] >= online_cutoff)
                status = "frozen" if not is_active else ("active" if has_device else "awaiting_device")
                slots.append({
                    "slot_number": slot_num,
                    "occupied": True,
                    "status": status,
                    "online": online,
                    "last_seen_at": r["last_seen_at"],
                    "user": {
                        "id": r["id"],
                        "username": r["username"],
                        "display_name": r["display_name"],
                        "is_active": is_active,
                        "created_at": r["created_at"],
                        "last_login_at": r["last_login_at"],
                        "active_sessions": r["active_sessions"] or 0,
                    },
                    "device": {
                        "id": r["dev_id"],
                        "label": r["dev_label"],
                        "ip": r["dev_ip"],
                        "created_at": r["dev_created_at"],
                        "last_used_at": r["dev_last_used_at"],
                    } if has_device else None,
                })

        pending_rows = conn.execute(
            "SELECT id, kind, target_slot, username, display_name, device_label, ip, email_sent, created_at, expires_at"
            " FROM device_requests WHERE status = 'pending' AND expires_at > ? ORDER BY created_at DESC",
            (now,),
        ).fetchall()
        pending_requests = [dict(r) for r in pending_rows]

    return {
        "director": director_info,
        "slots": slots,
        "pending_requests": pending_requests,
        "max_admins": config.MAX_ADMINS,
    }


@admin_router.get("/slots/summary")
def slots_summary(response: Response, user: dict[str, Any] = Depends(director_only)) -> dict[str, Any]:
    """Müdür için hafif canlı bildirim sayacı (dock ve Bölmeler sekmesi)."""
    response.headers["Cache-Control"] = "no-store"
    now = time.time()
    online_cutoff = now - config.ONLINE_THRESHOLD_SECONDS
    with db.get_db() as conn:
        pending_count = conn.execute(
            "SELECT COUNT(*) FROM device_requests WHERE status = 'pending' AND expires_at > ?",
            (now,),
        ).fetchone()[0]
        occupied_slots = conn.execute("SELECT COUNT(*) FROM users WHERE role = 'admin'").fetchone()[0]
        online_admins = conn.execute(
            "SELECT COUNT(DISTINCT s.user_id) FROM sessions s JOIN users u ON u.id = s.user_id"
            " WHERE u.role = 'admin' AND u.is_active = 1 AND s.expires_at > ? AND s.last_seen_at >= ?",
            (now, online_cutoff),
        ).fetchone()[0]
    return {
        "pending_count": pending_count,
        "occupied_slots": occupied_slots,
        "online_admins": online_admins,
    }


@admin_router.post("/slots/{slot_number}/assign")
def assign_slot(slot_number: int, body: NewUserIn, request: Request, user: dict[str, Any] = Depends(director_only)) -> dict[str, Any]:
    _validate_slot_number(slot_number)
    username = body.username.strip()
    display_name = _clean_display_name(body.display_name)
    if not security.USERNAME_RE.match(username):
        raise fail(400, "invalid_username")
    problem = security.password_problem(body.password)
    if problem:
        raise fail(400, problem)
    with db.get_db() as conn:
        if conn.execute(
            "SELECT 1 FROM users WHERE role = 'admin' AND slot_number = ?", (slot_number,)
        ).fetchone():
            raise fail(400, "slot_occupied")
        if conn.execute("SELECT 1 FROM users WHERE username = ?", (username,)).fetchone():
            raise fail(400, "username_taken")
    pw_hash = security.hash_password(body.password)
    with db.get_db() as conn:
        with db.transaction(conn):
            if conn.execute(
                "SELECT 1 FROM users WHERE role = 'admin' AND slot_number = ?", (slot_number,)
            ).fetchone():
                raise fail(400, "slot_occupied")
            if conn.execute("SELECT 1 FROM users WHERE username = ?", (username,)).fetchone():
                raise fail(400, "username_taken")
            now = time.time()
            cur = conn.execute(
                "INSERT INTO users(username, display_name, role, slot_number, password_hash, is_active, created_at, password_changed_at)"
                " VALUES (?, ?, 'admin', ?, ?, 1, ?, ?)",
                (username, display_name, slot_number, pw_hash, now, now),
            )
            db.audit(
                conn, user, "admin_created",
                target=username,
                details={"slot": slot_number, "display_name": display_name},
                ip=client_ip(request),
            )
            new_id = cur.lastrowid
    return {"ok": True, "id": new_id, "slot_number": slot_number}


@admin_router.patch("/slots/{slot_number}")
def update_slot_admin(slot_number: int, body: UpdateUserIn, request: Request, user: dict[str, Any] = Depends(director_only)) -> dict[str, Any]:
    _validate_slot_number(slot_number)
    pw_hash: str | None = None
    if body.password is not None:
        problem = security.password_problem(body.password)
        if problem:
            raise fail(400, problem)
        with db.get_db() as conn:
            if not conn.execute(
                "SELECT 1 FROM users WHERE role = 'admin' AND slot_number = ?", (slot_number,)
            ).fetchone():
                raise fail(404, "slot_empty")
        pw_hash = security.hash_password(body.password)
    with db.get_db() as conn:
        with db.transaction(conn):
            row = conn.execute(
                "SELECT * FROM users WHERE role = 'admin' AND slot_number = ?", (slot_number,)
            ).fetchone()
            if not row:
                raise fail(404, "slot_empty")
            changed = []
            if body.display_name is not None:
                clean_disp = _clean_display_name(body.display_name)
                conn.execute("UPDATE users SET display_name = ? WHERE id = ?", (clean_disp, row["id"]))
                changed.append("display_name")
            if pw_hash is not None:
                conn.execute(
                    "UPDATE users SET password_hash = ?, password_changed_at = ? WHERE id = ?",
                    (pw_hash, time.time(), row["id"]),
                )
                changed.append("password")
            if body.is_active is not None:
                conn.execute("UPDATE users SET is_active = ? WHERE id = ?", (int(body.is_active), row["id"]))
                changed.append("is_active")
            if "password" in changed or body.is_active is False:
                conn.execute("DELETE FROM sessions WHERE user_id = ?", (row["id"],))
            db.audit(
                conn, user, "admin_updated",
                target=row["username"],
                details={"slot": slot_number, "changed": changed},
                ip=client_ip(request),
            )
    return {"ok": True}


@admin_router.post("/slots/{slot_number}/freeze")
def freeze_slot(slot_number: int, body: FreezeSlotIn, request: Request, user: dict[str, Any] = Depends(director_only)) -> dict[str, Any]:
    _validate_slot_number(slot_number)
    with db.get_db() as conn:
        with db.transaction(conn):
            row = conn.execute(
                "SELECT * FROM users WHERE role = 'admin' AND slot_number = ?", (slot_number,)
            ).fetchone()
            if not row:
                raise fail(404, "slot_empty")
            next_active = 0 if body.frozen else 1
            conn.execute("UPDATE users SET is_active = ? WHERE id = ?", (next_active, row["id"]))
            if body.frozen:
                conn.execute("DELETE FROM sessions WHERE user_id = ?", (row["id"],))
                conn.execute(
                    "UPDATE device_requests SET status = 'rejected' WHERE user_id = ? AND status = 'pending'",
                    (row["id"],),
                )
            db.audit(
                conn, user, "admin_frozen" if body.frozen else "admin_unfrozen",
                target=row["username"],
                details={"slot": slot_number, "display_name": row["display_name"]},
                ip=client_ip(request),
            )
    return {"ok": True, "frozen": body.frozen}


@admin_router.post("/slots/{slot_number}/fire")
def fire_slot(slot_number: int, request: Request, user: dict[str, Any] = Depends(director_only)) -> dict[str, Any]:
    _validate_slot_number(slot_number)
    with db.get_db() as conn:
        with db.transaction(conn):
            row = conn.execute(
                "SELECT * FROM users WHERE role = 'admin' AND slot_number = ?", (slot_number,)
            ).fetchone()
            if not row:
                raise fail(404, "slot_empty")
            _fire_admin_user(conn, user, row, client_ip(request))
    return {"ok": True, "slot_number": slot_number}


@admin_router.post("/requests/{request_id}/approve")
def approve_request(
    request_id: str,
    body: ApproveRequestIn,
    request: Request,
    user: dict[str, Any] = Depends(director_only),
) -> dict[str, Any]:
    now = time.time()
    error: HTTPException | None = None
    chosen_slot: int | None = None
    with db.get_db() as conn:
        with db.transaction(conn):
            req = conn.execute("SELECT * FROM device_requests WHERE id = ?", (request_id,)).fetchone()
            if not req or req["status"] != "pending" or req["expires_at"] < now:
                if req and req["status"] == "pending":
                    conn.execute("UPDATE device_requests SET status = 'expired' WHERE id = ?", (request_id,))
                error = fail(404, "request_expired")
            elif req["kind"] == "bind_existing":
                target_user = conn.execute("SELECT * FROM users WHERE id = ?", (req["user_id"],)).fetchone()
                if not target_user or not target_user["is_active"]:
                    conn.execute("UPDATE device_requests SET status = 'expired' WHERE id = ?", (request_id,))
                    error = fail(400, "request_expired")
                elif security.get_user_bound_device(conn, target_user["id"]):
                    conn.execute("UPDATE device_requests SET status = 'expired' WHERE id = ?", (request_id,))
                    error = fail(409, "slot_device_locked")
                else:
                    chosen_slot = target_user["slot_number"]
            else:
                free = db.free_slots(conn)
                if not free:
                    error = fail(400, "slots_full", max_admins=config.MAX_ADMINS)
                elif body.slot_number is not None and body.slot_number not in config.ADMIN_SLOTS:
                    error = fail(400, "invalid_slot")
                elif body.slot_number is not None and body.slot_number not in free:
                    error = fail(400, "slot_occupied")
                elif conn.execute("SELECT 1 FROM users WHERE username = ?", (req["username"],)).fetchone():
                    conn.execute("UPDATE device_requests SET status = 'expired' WHERE id = ?", (request_id,))
                    error = fail(400, "username_taken")
                else:
                    chosen_slot = body.slot_number if body.slot_number is not None else free[0]

            if error is None:
                new_exp = max(req["expires_at"], now + config.APPROVED_CLAIM_GRACE_SECONDS)
                conn.execute(
                    "UPDATE device_requests SET status = 'approved', target_slot = ?, decided_at = ?, decided_by = ?, expires_at = ?"
                    " WHERE id = ?",
                    (chosen_slot, now, user["username"], new_exp, request_id),
                )
                db.audit(
                    conn, user, "device_request_approved",
                    target=req["username"],
                    details={"kind": req["kind"], "slot": chosen_slot, "device": req["device_label"]},
                    ip=client_ip(request),
                )
    if error:
        raise error
    return {"ok": True, "slot_number": chosen_slot}


@admin_router.post("/requests/{request_id}/reject")
def reject_request(request_id: str, request: Request, user: dict[str, Any] = Depends(director_only)) -> dict[str, Any]:
    now = time.time()
    with db.get_db() as conn:
        with db.transaction(conn):
            req = conn.execute("SELECT * FROM device_requests WHERE id = ?", (request_id,)).fetchone()
            if not req or req["status"] != "pending":
                raise fail(404, "request_expired")
            conn.execute(
                "UPDATE device_requests SET status = 'rejected', decided_at = ?, decided_by = ? WHERE id = ?",
                (now, user["username"], request_id),
            )
            db.audit(
                conn, user, "device_request_rejected",
                target=req["username"],
                details={"kind": req["kind"], "device": req["device_label"]},
                ip=client_ip(request),
            )
    return {"ok": True}


# ===========================================================================
# Kilitli Müdür Cihazı (Müdür — sadece okunur; sıfırlama yalnız CLI'dan)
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
    """Müdür cihazı henüz kilitlenmediyse şu anki cihazı tek Müdür cihazı olarak kilitler."""
    ip, ua = client_ip(request), user_agent(request)
    existing_tok = request.cookies.get(config.DEVICE_COOKIE)
    now = time.time()
    with db.get_db() as conn:
        with db.transaction(conn):
            bound = security.get_user_bound_device(conn, user["id"])
            if bound:
                if existing_tok and len(existing_tok) <= 200 and secrets.compare_digest(
                    security.token_hash(existing_tok), bound["token_hash"]
                ):
                    conn.execute("UPDATE trusted_devices SET last_used_at = ?, ip = ? WHERE id = ?", (now, ip, bound["id"]))
                    device_token = existing_tok
                else:
                    raise fail(403, "director_device_locked")
            else:
                device_token = security.bind_user_device(conn, user["id"], security.describe_user_agent(ua), ip)
                db.audit(conn, user, "director_device_bound", details={"device": security.describe_user_agent(ua)}, ip=ip)
            conn.execute(
                "UPDATE sessions SET ttl_seconds = ?, expires_at = ?, persistent = 1 WHERE token_hash = ?",
                (config.SESSION_TRUSTED_SECONDS, now + config.SESSION_TRUSTED_SECONDS, user["session_hash"]),
            )
    set_cookie(response, config.DEVICE_COOKIE, device_token, config.DEVICE_COOKIE_SECONDS)
    sess_tok = request.cookies.get(config.SESSION_COOKIE)
    if sess_tok:
        set_cookie(response, config.SESSION_COOKIE, sess_tok, config.SESSION_TRUSTED_SECONDS)
    return {"ok": True, "trusted_device": True}


@admin_router.delete("/devices/{device_id}")
def delete_device(device_id: int, request: Request, response: Response, user: dict[str, Any] = Depends(director_only)) -> dict[str, Any]:
    # Güvenlik: Kilitli Müdür cihazı web arayüzünden kaldırılamaz; sadece sunucu terminalinden sıfırlanabilir.
    raise fail(403, "director_device_cli_only")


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
