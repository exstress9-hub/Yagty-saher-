"""
Ýagty Şäher — Güvenlik yardımcıları (security.py)
- scrypt şifre hash'i (ek paket gerektirmez)
- Oturum / cihaz token'ları (veritabanında sadece SHA-256 hash'i saklanır)
- Yanlış deneme kilidi: 5 yanlış -> 5 dk, sonraki her 5 yanlış -> 15 dk
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import re
import secrets
import sqlite3
import time
from typing import Any

from . import config

# ---------------------------------------------------------------------------
# Şifreler
# ---------------------------------------------------------------------------
_SCRYPT_N, _SCRYPT_R, _SCRYPT_P = 2**14, 8, 1


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    digest = hashlib.scrypt(password.encode("utf-8"), salt=salt, n=_SCRYPT_N, r=_SCRYPT_R, p=_SCRYPT_P, dklen=32)
    return "scrypt${}${}${}${}${}".format(
        _SCRYPT_N, _SCRYPT_R, _SCRYPT_P,
        base64.b64encode(salt).decode(), base64.b64encode(digest).decode(),
    )


def verify_password(password: str, stored: str) -> bool:
    try:
        algo, n, r, p, salt_b64, hash_b64 = stored.split("$")
        if algo != "scrypt":
            return False
        digest = hashlib.scrypt(
            password.encode("utf-8"), salt=base64.b64decode(salt_b64),
            n=int(n), r=int(r), p=int(p), dklen=32,
        )
        return hmac.compare_digest(digest, base64.b64decode(hash_b64))
    except Exception:
        return False


# Zamanlama saldırılarına karşı: kullanıcı yoksa da aynı süre harcansın
_DUMMY_HASH = hash_password(secrets.token_hex(8))


def burn_password_time(password: str) -> None:
    verify_password(password, _DUMMY_HASH)


def password_problem(password: str) -> str | None:
    """Şifre kurallarını kontrol eder; sorun yoksa None döner."""
    if any(ord(ch) < 32 or ord(ch) == 127 for ch in password):
        return "password_invalid_chars"
    if password != password.strip():
        return "password_edge_spaces"
    if len(password) < 10 or len(re.sub(r"\s+", "", password)) < 6:
        return "password_too_short"
    if len(password) > 128:
        return "password_too_long"
    if not any(ch.isalpha() for ch in password) or not any(ch.isdigit() for ch in password):
        return "password_needs_letter_and_digit"
    return None


USERNAME_RE = re.compile(r"^[a-zA-Z0-9_.-]{3,32}$")

# ---------------------------------------------------------------------------
# Token'lar
# ---------------------------------------------------------------------------


def new_token() -> str:
    return secrets.token_urlsafe(32)


def token_hash(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def code_hash(challenge_id: str, code: str) -> str:
    return hmac.new(config.SECRET_KEY.encode(), f"{challenge_id}:{code}".encode(), hashlib.sha256).hexdigest()


def new_code() -> str:
    return f"{secrets.randbelow(1_000_000):06d}"


# ---------------------------------------------------------------------------
# Yanlış deneme kilidi
# ---------------------------------------------------------------------------


def lock_remaining(conn: sqlite3.Connection, keys: list[str]) -> int:
    """Anahtarlardan herhangi biri kilitliyse kalan saniyeyi döner (0 = serbest)."""
    now = time.time()
    remaining = 0
    for key in keys:
        row = conn.execute("SELECT locked_until FROM throttle WHERE key = ?", (key,)).fetchone()
        if row and row["locked_until"] > now:
            remaining = max(remaining, int(row["locked_until"] - now) + 1)
    return remaining


def register_failure(conn: sqlite3.Connection, keys: list[str]) -> int:
    """Yanlış denemeyi kaydeder. Kilit oluştuysa kilit süresini (sn) döner."""
    now = time.time()
    lock_for = 0
    for key in keys:
        row = conn.execute("SELECT * FROM throttle WHERE key = ?", (key,)).fetchone()
        fail_count, stage = 0, 0
        if row:
            fail_count, stage = row["fail_count"], row["stage"]
            if now - row["last_fail_at"] > config.LOCK_RESET_AFTER:
                fail_count, stage = 0, 0
        fail_count += 1
        locked_until = 0.0
        if fail_count >= config.FAILS_PER_STAGE:
            stage += 1
            seconds = config.LOCK_FIRST_SECONDS if stage == 1 else config.LOCK_LATER_SECONDS
            locked_until = now + seconds
            fail_count = 0
            lock_for = max(lock_for, seconds)
        conn.execute(
            "INSERT INTO throttle(key, fail_count, stage, locked_until, last_fail_at) VALUES (?, ?, ?, ?, ?)"
            " ON CONFLICT(key) DO UPDATE SET fail_count = excluded.fail_count, stage = excluded.stage,"
            " locked_until = CASE WHEN excluded.locked_until > 0 THEN excluded.locked_until ELSE throttle.locked_until END,"
            " last_fail_at = excluded.last_fail_at",
            (key, fail_count, stage, locked_until, now),
        )
    return lock_for


def attempts_left(conn: sqlite3.Connection, key: str) -> int:
    row = conn.execute("SELECT fail_count FROM throttle WHERE key = ?", (key,)).fetchone()
    used = row["fail_count"] if row else 0
    return max(0, config.FAILS_PER_STAGE - used)


def clear_failures(conn: sqlite3.Connection, keys: list[str]) -> None:
    for key in keys:
        conn.execute("DELETE FROM throttle WHERE key = ?", (key,))


def throttle_keys(username: str, ip: str) -> list[str]:
    return [f"user:{username.lower()}", f"ip:{ip}"]


# ---------------------------------------------------------------------------
# Oturumlar
# ---------------------------------------------------------------------------


def create_session(
    conn: sqlite3.Connection, user_id: int, ttl: int, persistent: bool, ip: str, user_agent: str
) -> str:
    token = new_token()
    now = time.time()
    conn.execute(
        "INSERT INTO sessions(token_hash, user_id, created_at, expires_at, last_seen_at, ttl_seconds, persistent, ip, user_agent)"
        " VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        (token_hash(token), user_id, now, now + ttl, now, ttl, 1 if persistent else 0, ip, user_agent[:300]),
    )
    return token


def load_session(
    conn: sqlite3.Connection, token: str | None, device_token: str | None = None
) -> dict[str, Any] | None:
    if not token or len(token) > 200:
        return None
    row = conn.execute(
        "SELECT s.token_hash, s.expires_at, s.last_seen_at, s.ttl_seconds, s.persistent,"
        " u.id, u.username, u.display_name, u.role, u.slot_number, u.is_active"
        " FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?",
        (token_hash(token),),
    ).fetchone()
    if not row:
        return None
    now = time.time()
    if row["expires_at"] < now or not row["is_active"]:
        conn.execute("DELETE FROM sessions WHERE token_hash = ?", (row["token_hash"],))
        return None

    # Kullanıcının bağlı cihazı varsa, istek mutlaka aynı cihaz çereziyle gelmelidir
    bound_dev = conn.execute(
        "SELECT id, token_hash, label FROM trusted_devices WHERE user_id = ?",
        (row["id"],),
    ).fetchone()
    if bound_dev:
        if not device_token or len(device_token) > 200 or not hmac.compare_digest(
            token_hash(device_token), bound_dev["token_hash"]
        ):
            return None

    # Canlı çevrimiçi durumu + kayan oturum süresi (20 sn'de bir güncellenir)
    if now - row["last_seen_at"] > 20:
        conn.execute(
            "UPDATE sessions SET last_seen_at = ?, expires_at = ? WHERE token_hash = ?",
            (now, now + row["ttl_seconds"], row["token_hash"]),
        )
        if bound_dev:
            conn.execute(
                "UPDATE trusted_devices SET last_used_at = ? WHERE id = ?",
                (now, bound_dev["id"]),
            )
    return {
        "id": row["id"],
        "username": row["username"],
        "display_name": row["display_name"],
        "role": row["role"],
        "slot_number": row["slot_number"],
        "device_label": bound_dev["label"] if bound_dev else None,
        "device_bound": bool(bound_dev),
        "session_hash": row["token_hash"],
        "session_ttl": row["ttl_seconds"],
        "session_persistent": bool(row["persistent"]),
    }


def get_user_bound_device(conn: sqlite3.Connection, user_id: int) -> sqlite3.Row | None:
    return conn.execute(
        "SELECT id, user_id, token_hash, label, created_at, last_used_at, ip"
        " FROM trusted_devices WHERE user_id = ?",
        (user_id,),
    ).fetchone()


def bind_user_device(conn: sqlite3.Connection, user_id: int, label: str, ip: str) -> str:
    """Kullanıcıya tek bir kalıcı cihaz bağlar (varsa eskisini değiştirir) ve ham token'ı döner."""
    device_token = new_token()
    now = time.time()
    conn.execute("DELETE FROM trusted_devices WHERE user_id = ?", (user_id,))
    conn.execute(
        "INSERT INTO trusted_devices(user_id, token_hash, label, created_at, last_used_at, ip)"
        " VALUES (?, ?, ?, ?, ?, ?)",
        (user_id, token_hash(device_token), label, now, now, ip),
    )
    return device_token


def find_trusted_device(conn: sqlite3.Connection, user_id: int, device_token: str | None) -> int | None:
    if not device_token or len(device_token) > 200:
        return None
    row = conn.execute(
        "SELECT id FROM trusted_devices WHERE token_hash = ? AND user_id = ?",
        (token_hash(device_token), user_id),
    ).fetchone()
    return row["id"] if row else None


def find_device_owner(conn: sqlite3.Connection, device_token: str | None) -> sqlite3.Row | None:
    if not device_token or len(device_token) > 200:
        return None
    return conn.execute(
        "SELECT u.id, u.username, u.display_name, u.role, u.slot_number, u.is_active, td.id AS device_id, td.label"
        " FROM trusted_devices td JOIN users u ON u.id = td.user_id WHERE td.token_hash = ?",
        (token_hash(device_token),),
    ).fetchone()


def find_revoked_device(conn: sqlite3.Connection, device_token: str | None) -> str | None:
    if not device_token or len(device_token) > 200:
        return None
    row = conn.execute(
        "SELECT reason FROM revoked_devices WHERE token_hash = ?",
        (token_hash(device_token),),
    ).fetchone()
    return row["reason"] if row else None


def describe_user_agent(ua: str) -> str:
    ua = ua or ""
    os_name = "Windows" if "Windows" in ua else "Android" if "Android" in ua else "iPhone" if "iPhone" in ua \
        else "iPad" if "iPad" in ua else "Mac" if "Mac OS" in ua else "Linux" if "Linux" in ua else "?"
    browser = "Edge" if "Edg/" in ua else "Opera" if "OPR/" in ua else "Chrome" if "Chrome/" in ua \
        else "Firefox" if "Firefox/" in ua else "Safari" if "Safari/" in ua else "?"
    return f"{os_name} · {browser}"
