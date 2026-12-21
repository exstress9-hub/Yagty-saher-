"""
Ýagty Şäher — SQLite veritabanı (db.py)
"""

from __future__ import annotations

import json
import logging
import sqlite3
import time
from contextlib import contextmanager
from typing import Any, Iterator

from . import config

log = logging.getLogger("ys.db")

DB_PATH = config.DATA_DIR / "app.db"

SCHEMA = """
CREATE TABLE IF NOT EXISTS users (
    id                  INTEGER PRIMARY KEY AUTOINCREMENT,
    username            TEXT NOT NULL UNIQUE COLLATE NOCASE,
    display_name        TEXT NOT NULL,
    role                TEXT NOT NULL CHECK (role IN ('director', 'admin')),
    slot_number         INTEGER,
    password_hash       TEXT NOT NULL,
    is_active           INTEGER NOT NULL DEFAULT 1,
    created_at          REAL NOT NULL,
    last_login_at       REAL,
    password_changed_at REAL
);
-- Sistemde en fazla 1 Müdür olabilir
CREATE UNIQUE INDEX IF NOT EXISTS one_director ON users(role) WHERE role = 'director';

CREATE TABLE IF NOT EXISTS sessions (
    token_hash   TEXT PRIMARY KEY,
    user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at   REAL NOT NULL,
    expires_at   REAL NOT NULL,
    last_seen_at REAL NOT NULL,
    ttl_seconds  INTEGER NOT NULL,
    persistent   INTEGER NOT NULL DEFAULT 0,
    ip           TEXT,
    user_agent   TEXT
);
CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);

CREATE TABLE IF NOT EXISTS login_challenges (
    id           TEXT PRIMARY KEY,
    user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    code_hash    TEXT NOT NULL,
    created_at   REAL NOT NULL,
    expires_at   REAL NOT NULL,
    last_sent_at REAL NOT NULL,
    send_count   INTEGER NOT NULL DEFAULT 1,
    attempts     INTEGER NOT NULL DEFAULT 0,
    remember     INTEGER NOT NULL DEFAULT 0,
    trust_device INTEGER NOT NULL DEFAULT 0,
    ip           TEXT,
    user_agent   TEXT,
    used         INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS throttle (
    key          TEXT PRIMARY KEY,
    fail_count   INTEGER NOT NULL DEFAULT 0,
    stage        INTEGER NOT NULL DEFAULT 0,
    locked_until REAL NOT NULL DEFAULT 0,
    last_fail_at REAL NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS trusted_devices (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash   TEXT NOT NULL UNIQUE,
    label        TEXT,
    created_at   REAL NOT NULL,
    last_used_at REAL NOT NULL,
    ip           TEXT
);

CREATE TABLE IF NOT EXISTS device_requests (
    id               TEXT PRIMARY KEY,
    kind             TEXT NOT NULL CHECK (kind IN ('bind_existing', 'new_device')),
    status           TEXT NOT NULL DEFAULT 'pending'
                         CHECK (status IN ('pending', 'approved', 'rejected', 'claimed', 'expired')),
    user_id          INTEGER REFERENCES users(id) ON DELETE CASCADE,
    target_slot      INTEGER,
    username         TEXT NOT NULL,
    display_name     TEXT NOT NULL,
    password_hash    TEXT,
    code_hash        TEXT NOT NULL,
    poll_token_hash  TEXT NOT NULL,
    device_label     TEXT NOT NULL,
    ip               TEXT,
    user_agent       TEXT,
    email_sent       INTEGER NOT NULL DEFAULT 0,
    attempts         INTEGER NOT NULL DEFAULT 0,
    send_count       INTEGER NOT NULL DEFAULT 1,
    last_sent_at     REAL NOT NULL,
    created_at       REAL NOT NULL,
    expires_at       REAL NOT NULL,
    decided_at       REAL,
    decided_by       TEXT
);
CREATE INDEX IF NOT EXISTS device_requests_status ON device_requests(status, expires_at);

CREATE TABLE IF NOT EXISTS revoked_devices (
    token_hash TEXT PRIMARY KEY,
    reason     TEXT NOT NULL,
    revoked_at REAL NOT NULL
);

CREATE TABLE IF NOT EXISTS products (
    id          TEXT PRIMARY KEY,
    sort_order  INTEGER NOT NULL DEFAULT 0,
    in_stock    INTEGER NOT NULL DEFAULT 1,
    data        TEXT NOT NULL,
    created_at  REAL NOT NULL,
    updated_at  REAL NOT NULL,
    updated_by  TEXT
);

CREATE TABLE IF NOT EXISTS settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_log (
    id       INTEGER PRIMARY KEY AUTOINCREMENT,
    ts       REAL NOT NULL,
    user_id  INTEGER,
    username TEXT,
    role     TEXT,
    action   TEXT NOT NULL,
    target   TEXT,
    details  TEXT,
    ip       TEXT
);
CREATE INDEX IF NOT EXISTS audit_ts ON audit_log(ts DESC);
"""

DEFAULT_SETTINGS: dict[str, Any] = {
    "phone": "+993 63 75 29 49",
    "whatsapp": "99363752949",
    "address": {
        "tm": "Aşgabat ş., Aýlanyşyk ýoly, «Ak Tam» bazary",
        "ru": "г. Ашхабад, Объездная дорога, рынок «Ak Tam»",
        "en": "Ashgabat, Ring Road, «Ak Tam» Market",
    },
    "hours": {
        "tm": "Her gün: 09:00 – 19:00",
        "ru": "Ежедневно: 09:00 – 19:00",
        "en": "Daily: 09:00 – 19:00",
    },
    "instagram": "",
    "hero_video": "assets/videos/showroom.mp4",
    "hero_poster": "assets/images/atelier-film-poster.jpg",
    "atelier_image": "assets/images/atelier-architecture.jpg",
    "banner_badge": {"tm": "", "ru": "", "en": ""},
    "banner_title": {"tm": "", "ru": "", "en": ""},
    "banner_accent": {"tm": "", "ru": "", "en": ""},
    "banner_desc": {"tm": "", "ru": "", "en": ""},
}


def _connect() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH, timeout=15, isolation_level=None)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    conn.execute("PRAGMA busy_timeout = 15000")
    return conn


@contextmanager
def get_db() -> Iterator[sqlite3.Connection]:
    """Her istek için kısa ömürlü bağlantı. `with conn:` blokları işlem (transaction) açar."""
    conn = _connect()
    try:
        yield conn
    finally:
        conn.close()


@contextmanager
def transaction(conn: sqlite3.Connection) -> Iterator[sqlite3.Connection]:
    conn.execute("BEGIN IMMEDIATE")
    try:
        yield conn
    except BaseException:
        conn.execute("ROLLBACK")
        raise
    else:
        conn.execute("COMMIT")


def _migrate_slots_and_devices(conn: sqlite3.Connection) -> None:
    """Mevcut veritabanını 1 Kilitli Müdür Cihazı + 3 Admin Bölmesi şemasına güvenle taşır."""
    cols = {r["name"] for r in conn.execute("PRAGMA table_info(users)").fetchall()}
    if "slot_number" not in cols:
        conn.execute("ALTER TABLE users ADD COLUMN slot_number INTEGER")

    # Müdürün slot_number değeri her zaman NULL olmalı
    conn.execute("UPDATE users SET slot_number = NULL WHERE role = 'director' AND slot_number IS NOT NULL")

    # Mevcut slot'suz adminleri sırayla 1, 2, 3 bölmelerine yerleştir
    used = {
        r["slot_number"]
        for r in conn.execute("SELECT slot_number FROM users WHERE role = 'admin' AND slot_number IS NOT NULL")
        if r["slot_number"] in config.ADMIN_SLOTS
    }
    unassigned = conn.execute(
        "SELECT id FROM users WHERE role = 'admin' AND (slot_number IS NULL OR slot_number NOT IN (1, 2, 3)) ORDER BY created_at ASC, id ASC"
    ).fetchall()
    for row in unassigned:
        free = next((s for s in config.ADMIN_SLOTS if s not in used), None)
        if free is not None:
            conn.execute("UPDATE users SET slot_number = ? WHERE id = ?", (free, row["id"]))
            used.add(free)

    conn.execute(
        "CREATE UNIQUE INDEX IF NOT EXISTS one_admin_per_slot"
        " ON users(slot_number) WHERE role = 'admin' AND slot_number IS NOT NULL"
    )

    # Her kullanıcı için en fazla 1 bağlı cihaz (en son kullanılan korunur)
    dup_users = conn.execute(
        "SELECT user_id FROM trusted_devices GROUP BY user_id HAVING COUNT(*) > 1"
    ).fetchall()
    for row in dup_users:
        keep = conn.execute(
            "SELECT id FROM trusted_devices WHERE user_id = ? ORDER BY last_used_at DESC, id DESC LIMIT 1",
            (row["user_id"],),
        ).fetchone()
        if keep:
            conn.execute(
                "DELETE FROM trusted_devices WHERE user_id = ? AND id != ?",
                (row["user_id"], keep["id"]),
            )
    conn.execute(
        "CREATE UNIQUE INDEX IF NOT EXISTS one_device_per_user ON trusted_devices(user_id)"
    )


def used_slots(conn: sqlite3.Connection) -> set[int]:
    rows = conn.execute(
        "SELECT slot_number FROM users WHERE role = 'admin' AND slot_number IS NOT NULL"
    ).fetchall()
    return {int(r["slot_number"]) for r in rows if r["slot_number"] in config.ADMIN_SLOTS}


def free_slots(conn: sqlite3.Connection) -> list[int]:
    used = used_slots(conn)
    return [s for s in config.ADMIN_SLOTS if s not in used]


def first_free_slot(conn: sqlite3.Connection) -> int | None:
    slots = free_slots(conn)
    return slots[0] if slots else None


def init_db() -> None:
    config.DATA_DIR.mkdir(parents=True, exist_ok=True)
    with get_db() as conn:
        conn.execute("PRAGMA journal_mode = WAL")
        conn.executescript(SCHEMA)
        with transaction(conn):
            _migrate_slots_and_devices(conn)
            for key, value in DEFAULT_SETTINGS.items():
                conn.execute(
                    "INSERT OR IGNORE INTO settings(key, value) VALUES (?, ?)",
                    (key, json.dumps(value, ensure_ascii=False)),
                )
            # Temizlik: süresi dolmuş oturum, kod ve eski cihaz kayıtları
            now = time.time()
            conn.execute("DELETE FROM sessions WHERE expires_at < ?", (now,))
            conn.execute("DELETE FROM login_challenges WHERE expires_at < ?", (now - 3600,))
            conn.execute("DELETE FROM device_requests WHERE expires_at < ?", (now - 86400,))
            conn.execute("DELETE FROM revoked_devices WHERE revoked_at < ?", (now - 7 * 86400,))
            # Büyük/küçük harf tutarlılığı: eski 'optimized/' yollarını kanonik 'OPTIMIZED/' yap
            for row in conn.execute("SELECT id, data FROM products"):
                try:
                    pdata = json.loads(row["data"])
                except json.JSONDecodeError:
                    continue
                glb = pdata.get("glbPath")
                if isinstance(glb, str) and glb.lstrip("/").lower().startswith("optimized/"):
                    normalized = "OPTIMIZED/" + glb.lstrip("/")[len("optimized/"):]
                    if normalized != glb:
                        pdata["glbPath"] = normalized
                        conn.execute(
                            "UPDATE products SET data = ? WHERE id = ?",
                            (json.dumps(pdata, ensure_ascii=False), row["id"]),
                        )
    seed_products_if_empty()
    bootstrap_director_from_env()


def bootstrap_director_from_env() -> bool:
    """Bulut ortamlarında (ör. Render) terminal olmadan ilk Müdür hesabını oluşturur."""
    username = config.DIRECTOR_USERNAME
    password = config.DIRECTOR_PASSWORD
    if not username or not password:
        return False
    from . import security

    if not security.USERNAME_RE.match(username):
        log.warning("DIRECTOR_USERNAME geçersiz (3-32 karakter, harf/rakam/._- olmalı); otomatik Müdür oluşturulmadı.")
        return False
    pw_problem = security.password_problem(password)
    if pw_problem:
        log.warning("DIRECTOR_PASSWORD geçersiz (%s — en az 10 karakter, harf + rakam olmalı); otomatik Müdür oluşturulmadı.", pw_problem)
        return False
    with get_db() as conn:
        if conn.execute("SELECT 1 FROM users WHERE role = 'director'").fetchone():
            return False
        if conn.execute("SELECT 1 FROM users WHERE username = ?", (username,)).fetchone():
            log.warning("DIRECTOR_USERNAME (%s) zaten kullanılıyor; otomatik Müdür oluşturulmadı.", username)
            return False
        display_name = config.DIRECTOR_DISPLAY_NAME or username
        pw_hash = security.hash_password(password)
        now = time.time()
        with transaction(conn):
            if conn.execute("SELECT 1 FROM users WHERE role = 'director'").fetchone():
                return False
            cur = conn.execute(
                "INSERT INTO users(username, display_name, role, password_hash, created_at, password_changed_at)"
                " VALUES (?, ?, 'director', ?, ?, ?)",
                (username, display_name, pw_hash, now, now),
            )
            audit(conn, {"id": cur.lastrowid, "username": username, "role": "director"}, "director_created_env")
        log.info("İlk Müdür hesabı ortam değişkenlerinden oluşturuldu: %s", username)
        return True


def seed_products_if_empty() -> int:
    """İlk çalıştırmada translations.js'deki ürünleri veritabanına aktarır."""
    seed_file = config.BASE_DIR / "backend" / "seed_products.json"
    if not seed_file.is_file():
        return 0
    with get_db() as conn:
        count = conn.execute("SELECT COUNT(*) FROM products").fetchone()[0]
        if count:
            return 0
        items = json.loads(seed_file.read_text(encoding="utf-8"))
        now = time.time()
        with transaction(conn):
            for idx, item in enumerate(items):
                pid = item.pop("id")
                in_stock = 1 if item.pop("in_stock", True) is not False else 0
                conn.execute(
                    "INSERT INTO products(id, sort_order, in_stock, data, created_at, updated_at, updated_by)"
                    " VALUES (?, ?, ?, ?, ?, ?, 'seed')",
                    (pid, idx * 10, in_stock, json.dumps(item, ensure_ascii=False), now, now),
                )
        return len(items)


def get_settings(conn: sqlite3.Connection) -> dict[str, Any]:
    out = dict(DEFAULT_SETTINGS)
    for row in conn.execute("SELECT key, value FROM settings"):
        try:
            out[row["key"]] = json.loads(row["value"])
        except json.JSONDecodeError:
            continue
    return out


def product_row_to_dict(row: sqlite3.Row) -> dict[str, Any]:
    data = json.loads(row["data"])
    data["id"] = row["id"]
    data["in_stock"] = bool(row["in_stock"])
    data["sort_order"] = row["sort_order"]
    return data


def list_products(conn: sqlite3.Connection) -> list[dict[str, Any]]:
    rows = conn.execute("SELECT * FROM products ORDER BY sort_order ASC, created_at ASC").fetchall()
    return [product_row_to_dict(r) for r in rows]


def audit(
    conn: sqlite3.Connection,
    user: dict[str, Any] | None,
    action: str,
    target: str | None = None,
    details: Any = None,
    ip: str | None = None,
) -> None:
    conn.execute(
        "INSERT INTO audit_log(ts, user_id, username, role, action, target, details, ip)"
        " VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        (
            time.time(),
            user.get("id") if user else None,
            user.get("username") if user else None,
            user.get("role") if user else None,
            action,
            target,
            json.dumps(details, ensure_ascii=False) if details is not None else None,
            ip,
        ),
    )
