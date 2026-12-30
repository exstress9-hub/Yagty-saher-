"""
Ýagty Şäher — SQLite veritabanı (db.py)
"""

from __future__ import annotations

import json
import logging
import re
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

CREATE TABLE IF NOT EXISTS inquiries (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    ref_code        TEXT NOT NULL,
    kind            TEXT NOT NULL DEFAULT 'callback',
    customer_name   TEXT NOT NULL,
    phone           TEXT NOT NULL,
    contact_channel TEXT NOT NULL DEFAULT 'phone',
    preferred_time  TEXT NOT NULL DEFAULT '',
    product_sku     TEXT NOT NULL DEFAULT '',
    product_name    TEXT NOT NULL DEFAULT '',
    room_info       TEXT NOT NULL DEFAULT '',
    items_json      TEXT NOT NULL DEFAULT '[]',
    message         TEXT NOT NULL DEFAULT '',
    lang            TEXT NOT NULL DEFAULT 'tm',
    status          TEXT NOT NULL DEFAULT 'new'
                        CHECK (status IN ('new', 'contacted', 'done')),
    ip              TEXT,
    created_at      REAL NOT NULL,
    updated_at      REAL,
    updated_by      TEXT
);
CREATE INDEX IF NOT EXISTS inquiries_created ON inquiries(created_at DESC);
CREATE INDEX IF NOT EXISTS inquiries_status ON inquiries(status, created_at DESC);
"""

DEFAULT_LED_WARRANTY: dict[str, str] = {
    "tm": "1 ýyl resmi LED kepilligi · ätiýaç şaýlary elmydama bar",
    "ru": "Официальная гарантия 1 год на LED · запчасти в наличии",
    "en": "1-year official LED warranty · spare drivers in stock",
}

_BULB_SOCKET_RE = re.compile(
    r"(?:\b(?:E14|E27|E12|E40|G9|G4|GU10|GU5\.3|MR16|B22|R7S)\b|patron|duy|ampul|lampaly|под\s*ламп|bulb)",
    re.IGNORECASE,
)
_BUILTIN_LED_POWER_RE = re.compile(
    r"(?:\bLED\b|\b(?:3000|4000|5700|6000)\s*K\b|\b(?:tricolor|3\s*color)\b|\b\d+\s*W\b)",
    re.IGNORECASE,
)
_LED_WARRANTY_COPY_RE = re.compile(
    r"(?:\bLED\b|kepillik|kepilligi|garanti|гарант|warrant|1\s*(?:ýyl|yıl|год|yr|year))",
    re.IGNORECASE,
)


def is_builtin_led_product(pdata: dict[str, Any]) -> bool:
    """Yalnızca dahili LED sistemli ürünleri True döndürür; E14/E27/G9/G4/GU10 duylu ürünler her zaman False."""
    if not isinstance(pdata, dict):
        return False
    power = str(pdata.get("power") or "").strip()
    name_obj = pdata.get("name") if isinstance(pdata.get("name"), dict) else {}
    desc_obj = pdata.get("desc") if isinstance(pdata.get("desc"), dict) else {}
    name_joined = " ".join(str(name_obj.get(k) or "") for k in ("tm", "ru", "en"))
    desc_joined = " ".join(str(desc_obj.get(k) or "") for k in ("tm", "ru", "en"))
    if (
        _BULB_SOCKET_RE.search(power)
        or _BULB_SOCKET_RE.search(name_joined)
        or _BULB_SOCKET_RE.search(desc_joined)
    ):
        return False
    if _BUILTIN_LED_POWER_RE.search(power):
        return True
    if re.search(r"\bLED\b", name_joined, re.IGNORECASE):
        return True
    return False


def sanitize_product_warranty(pdata: dict[str, Any]) -> bool:
    """LED garanti bilgisini yalnızca dahili LED ürünlerde tutar; ampullü ürünlerden kesin olarak temizler."""
    if not isinstance(pdata, dict):
        return False
    warr = pdata.get("warranty")
    cur = (
        {k: str(warr.get(k) or "").strip() for k in ("tm", "ru", "en")}
        if isinstance(warr, dict)
        else {"tm": "", "ru": "", "en": ""}
    )
    if is_builtin_led_product(pdata):
        if not any(cur.values()):
            pdata["warranty"] = dict(DEFAULT_LED_WARRANTY)
            return True
        return False
    # Ampullü ürün: LED/1 yıl garanti içeren her metni temizle
    new_warr = {
        k: ("" if (v and _LED_WARRANTY_COPY_RE.search(v)) else v)
        for k, v in cur.items()
    }
    if new_warr != cur or not isinstance(warr, dict):
        pdata["warranty"] = new_warr
        return True
    return False


DEFAULT_SETTINGS: dict[str, Any] = {
    "phone": "+993 63 75 29 49",
    "whatsapp": "99363752949",
    "address": {
        "tm": "Aşgabat ş., Halkalaýyn köçesi, «Aýdyň mekan» bazary",
        "ru": "г. Ашхабад, ул. Халкалайын, ТЦ «Айдын мекан»",
        "en": "Ashgabat, Halkalayyn Street, «Aydyn Mekan» Mall",
    },
    "showroom_unit": {
        "tm": "",
        "ru": "",
        "en": "",
    },
    "hours": {
        "tm": "Her gün: 09:00 – 19:00",
        "ru": "Ежедневно: 09:00 – 19:00",
        "en": "Daily: 09:00 – 19:00",
    },
    "instagram": "",
    "telegram": "",
    "imo": "",
    "email": "",
    "delivery_note": {
        "tm": "Aşgabat boýunça ýerinde ölçeg, howpsuz eltip bermek we ussa gurnama; welaýatlara goragly ibermek şertleri habarlaşylanda ylalaşylýar.",
        "ru": "Замер на объекте, бережная доставка и профессиональный монтаж по Ашхабаду; отправка в велаяты согласуется индивидуально.",
        "en": "On-site measurement, safe delivery & technician installation across Ashgabat; regional delivery arranged on request.",
    },
    "payment_note": {
        "tm": "Töleg görnüşleri we şahsy ölçeg boýunça sargyt şertleri salonda ýa-da maslahat wagtynda takyklanylýar.",
        "ru": "Способы оплаты и условия индивидуального заказа уточняются в салоне или при консультации.",
        "en": "Payment methods and bespoke-order terms are confirmed at the showroom or during consultation.",
    },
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


_last_prune_ts: float = 0.0
_PRUNE_INTERVAL_SECONDS = 1800


def prune_expired_records(conn: sqlite3.Connection, *, force: bool = False) -> bool:
    """Süresi dolmuş oturum, kod, cihaz başvurusu, iptal ve eski kilit kayıtlarını temizler."""
    global _last_prune_ts
    now = time.time()
    if not force and (now - _last_prune_ts) < _PRUNE_INTERVAL_SECONDS:
        return False
    _last_prune_ts = now
    conn.execute("DELETE FROM sessions WHERE expires_at < ?", (now,))
    conn.execute("DELETE FROM login_challenges WHERE expires_at < ?", (now - 3600,))
    conn.execute("DELETE FROM device_requests WHERE expires_at < ?", (now - 86400,))
    conn.execute("DELETE FROM revoked_devices WHERE revoked_at < ?", (now - 7 * 86400,))
    conn.execute(
        "DELETE FROM throttle WHERE locked_until < ? AND last_fail_at < ?",
        (now, now - config.LOCK_RESET_AFTER),
    )
    return True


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
            # Eski «Ak Tam» varsayılan adresini yeni Halkalaýyn / «Aýdyň mekan» adresine taşı
            addr_row = conn.execute("SELECT value FROM settings WHERE key = 'address'").fetchone()
            if addr_row:
                try:
                    cur_addr = json.loads(addr_row["value"])
                except json.JSONDecodeError:
                    cur_addr = None
                if isinstance(cur_addr, dict) and any(
                    isinstance(v, str) and "ak tam" in v.lower() for v in cur_addr.values()
                ):
                    conn.execute(
                        "UPDATE settings SET value = ? WHERE key = 'address'",
                        (json.dumps(DEFAULT_SETTINGS["address"], ensure_ascii=False),),
                    )
            # Temizlik: süresi dolmuş oturum, kod, eski cihaz ve kilit kayıtları
            prune_expired_records(conn, force=True)
            # Büyük/küçük harf tutarlılığı: eski 'optimized/' yollarını kanonik 'OPTIMIZED/' yap
            # ve mevcut ürünlere eksik olan teknik detay alanlarını seed_products.json'dan güvenle tamamla
            seed_by_id: dict[str, dict[str, Any]] = {}
            seed_file = config.BASE_DIR / "backend" / "seed_products.json"
            if seed_file.is_file():
                try:
                    for sitem in json.loads(seed_file.read_text(encoding="utf-8")):
                        if isinstance(sitem, dict) and sitem.get("id"):
                            seed_by_id[str(sitem["id"])] = sitem
                except (OSError, json.JSONDecodeError):
                    seed_by_id = {}
            _BACKFILL_KEYS = ("weight", "drop_range", "rooms", "ceiling_type", "control", "warranty", "gallery")
            # models_3d_new/ klasöründeki optimize GLB dosyalarını SKU son ekine göre indeksle
            models_new_by_sku: dict[str, str] = {}
            models_new_dir = config.BASE_DIR / "models_3d_new"
            if models_new_dir.is_dir():
                for glb_file in models_new_dir.glob("*.glb"):
                    m_sku = re.search(r"_(\d+)\.glb$", glb_file.name, re.IGNORECASE)
                    if m_sku:
                        models_new_by_sku[m_sku.group(1)] = f"models_3d_new/{glb_file.name}"

            for row in conn.execute("SELECT id, data FROM products"):
                try:
                    pdata = json.loads(row["data"])
                except json.JSONDecodeError:
                    continue
                # Kaldırılan 3D modelleri (avize3/ys-08, avize9/ys-10 Solis Halo, avize10/ys-09 Royal Kristal, avize11/ys-11 Kristal Damjalar) üretim DB'sinden temizle
                glb_lower = pdata.get("glbPath").lower() if isinstance(pdata.get("glbPath"), str) else ""
                if (
                    str(row["id"]) in ("ys-08", "ys-09", "ys-10", "ys-11")
                    or str(pdata.get("model3d") or "") in ("3", "9", "10", "11")
                    or any(tok in glb_lower for tok in ("avize3.glb", "avize9.glb", "avize10.glb", "avize11.glb"))
                ):
                    conn.execute("DELETE FROM products WHERE id = ?", (row["id"],))
                    continue
                dirty = False
                glb = pdata.get("glbPath")
                if isinstance(glb, str) and glb.lstrip("/").lower().startswith("optimized/"):
                    normalized = "OPTIMIZED/" + glb.lstrip("/")[len("optimized/"):]
                    if normalized != glb:
                        pdata["glbPath"] = normalized
                        dirty = True
                # Üretim DB'sinde (ör. Render) henüz glbPath atanmamış stok ürünlerini models_3d_new/*.glb ile eşleştir
                # (Admin tarafından bilinçli olarak silinen 3D modeller yeniden bağlanmaz)
                if not pdata.get("model3d") and not pdata.get("glbPath") and not pdata.get("model3d_removed"):
                    sku_digits = re.sub(r"\D+", "", str(pdata.get("sku") or ""))
                    if sku_digits and sku_digits in models_new_by_sku:
                        pdata["glbPath"] = models_new_by_sku[sku_digits]
                        dirty = True
                seed_match = seed_by_id.get(str(row["id"]))
                if seed_match:
                    for key in _BACKFILL_KEYS:
                        if key not in pdata and key in seed_match:
                            pdata[key] = seed_match[key]
                            dirty = True
                if sanitize_product_warranty(pdata):
                    dirty = True
                if dirty:
                    conn.execute(
                        "UPDATE products SET data = ? WHERE id = ?",
                        (json.dumps(pdata, ensure_ascii=False), row["id"]),
                    )
    seed_products_if_empty()
    sync_stock_models_once()
    sync_catalog_139_and_studio_once()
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


def sync_stock_models_once() -> int:
    """Bulut dağıtımlarında (Render) 53 yeni stok ürününü ve 3D GLB bağlantılarını tek seferlik güvenle ekler."""
    stock_file = config.BASE_DIR / "backend" / "seed_stock_models.json"
    if not stock_file.is_file():
        return 0
    flag_key = "migration_stock_53_v1"
    with get_db() as conn:
        if conn.execute("SELECT 1 FROM settings WHERE key = ?", (flag_key,)).fetchone():
            return 0
        try:
            items = json.loads(stock_file.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            return 0
        if not isinstance(items, list):
            return 0

        existing_ids: set[str] = set()
        existing_skus: set[str] = set()
        for row in conn.execute("SELECT id, data FROM products"):
            existing_ids.add(str(row["id"]))
            try:
                pdata = json.loads(row["data"])
                sku = str(pdata.get("sku") or "").strip().lower()
                if sku:
                    existing_skus.add(sku)
            except json.JSONDecodeError:
                continue

        now = time.time()
        inserted = 0
        with transaction(conn):
            for idx, raw_item in enumerate(items):
                if not isinstance(raw_item, dict) or not raw_item.get("id"):
                    continue
                item = dict(raw_item)
                pid = str(item.pop("id"))
                sort_order = int(item.pop("sort_order", -1000 + idx * 10))
                in_stock = 1 if item.pop("in_stock", True) is not False else 0
                sku_key = str(item.get("sku") or "").strip().lower()
                if pid in existing_ids or (sku_key and sku_key in existing_skus):
                    continue
                conn.execute(
                    "INSERT OR IGNORE INTO products(id, sort_order, in_stock, data, created_at, updated_at, updated_by)"
                    " VALUES (?, ?, ?, ?, ?, ?, 'stock_seed')",
                    (pid, sort_order, in_stock, json.dumps(item, ensure_ascii=False), now, now),
                )
                existing_ids.add(pid)
                if sku_key:
                    existing_skus.add(sku_key)
                inserted += 1
            conn.execute(
                "INSERT OR REPLACE INTO settings(key, value) VALUES (?, ?)",
                (flag_key, json.dumps(True)),
            )
        if inserted:
            log.info("53 stok 3D modeli tek seferlik senkronize edildi (%d yeni ürün).", inserted)
        return inserted


_STUDIO_13_SKUS = frozenset({
    "2821", "2820", "3462", "1177", "3039", "3086", "3036",
    "1178", "1233", "1164", "3089", "3035", "783",
})


def sync_catalog_139_and_studio_once() -> int:
    """Bulut dağıtımlarında (Render) tam 139 stok ürününü, rakamsız Excel adlarını ve 13 yeni stüdyo fotoğrafını tek seferlik güvenle senkronize eder."""
    stock_file = config.BASE_DIR / "backend" / "seed_stock_models.json"
    if not stock_file.is_file():
        return 0
    flag_key = "migration_catalog_139_studio13_v1"
    with get_db() as conn:
        if conn.execute("SELECT 1 FROM settings WHERE key = ?", (flag_key,)).fetchone():
            return 0
        try:
            items = json.loads(stock_file.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            return 0
        if not isinstance(items, list):
            return 0

        existing_by_id: dict[str, sqlite3.Row] = {}
        existing_by_sku: dict[str, sqlite3.Row] = {}
        for row in conn.execute("SELECT id, sort_order, in_stock, data FROM products"):
            existing_by_id[str(row["id"])] = row
            try:
                pdata = json.loads(row["data"])
                sku_k = str(pdata.get("sku") or "").strip().lower()
                if sku_k:
                    existing_by_sku[sku_k] = row
            except json.JSONDecodeError:
                continue

        now = time.time()
        changed = 0
        with transaction(conn):
            for idx, raw_item in enumerate(items):
                if not isinstance(raw_item, dict) or not raw_item.get("id"):
                    continue
                item = dict(raw_item)
                pid = str(item.pop("id"))
                sort_order = int(item.pop("sort_order", -2000 + idx * 10))
                in_stock = 1 if item.pop("in_stock", True) is not False else 0
                sku = str(item.get("sku") or "").strip()
                sku_key = sku.lower()
                sanitize_product_warranty(item)

                match_row = existing_by_id.get(pid) or (existing_by_sku.get(sku_key) if sku_key else None)
                if match_row is None:
                    conn.execute(
                        "INSERT OR IGNORE INTO products(id, sort_order, in_stock, data, created_at, updated_at, updated_by)"
                        " VALUES (?, ?, ?, ?, ?, ?, 'catalog_sync')",
                        (pid, sort_order, in_stock, json.dumps(item, ensure_ascii=False), now, now),
                    )
                    changed += 1
                else:
                    try:
                        cur_data = json.loads(match_row["data"])
                    except json.JSONDecodeError:
                        continue
                    dirty = False
                    # Rakamsız Excel adını senkronize et
                    if item.get("name") and cur_data.get("name") != item["name"]:
                        cur_data["name"] = item["name"]
                        dirty = True
                    # 13 yeni stüdyo görselini veya diskte eksik olan /uploads/ görselini assets/images/stock/ yoluna geçir
                    seed_img = str(item.get("image") or "")
                    cur_img = str(cur_data.get("image") or "")
                    missing_upload = cur_img.startswith("/uploads/") and not (config.UPLOAD_DIR / cur_img[len("/uploads/"):]).is_file()
                    if seed_img and (sku in _STUDIO_13_SKUS or missing_upload) and cur_img != seed_img:
                        cur_data["image"] = seed_img
                        dirty = True
                    if sanitize_product_warranty(cur_data):
                        dirty = True
                    if dirty:
                        conn.execute(
                            "UPDATE products SET data = ?, updated_at = ? WHERE id = ?",
                            (json.dumps(cur_data, ensure_ascii=False), now, match_row["id"]),
                        )
                        changed += 1

            conn.execute(
                "INSERT OR REPLACE INTO settings(key, value) VALUES (?, ?)",
                (flag_key, json.dumps(True)),
            )
        if changed:
            log.info("139 stok ürünü ve 13 stüdyo görseli senkronize edildi (%d kayıt).", changed)
        return changed


def get_settings(conn: sqlite3.Connection) -> dict[str, Any]:
    out = dict(DEFAULT_SETTINGS)
    for row in conn.execute("SELECT key, value FROM settings"):
        try:
            out[row["key"]] = json.loads(row["value"])
        except json.JSONDecodeError:
            continue
    return out


NEW_BADGE_TTL_SECONDS = 24 * 3600


def product_row_to_dict(row: sqlite3.Row, *, now: float | None = None) -> dict[str, Any]:
    data = json.loads(row["data"])
    data["id"] = row["id"]
    data["in_stock"] = bool(row["in_stock"])
    data["sort_order"] = row["sort_order"]
    created_at = float(row["created_at"] or 0.0)
    now_ts = time.time() if now is None else float(now)
    new_until = created_at + NEW_BADGE_TTL_SECONDS if created_at > 0 else 0.0
    data["created_at"] = created_at
    data["new_until"] = new_until
    data["is_new"] = bool(created_at > 0 and now_ts < new_until)
    return data


def list_products(conn: sqlite3.Connection) -> list[dict[str, Any]]:
    now_ts = time.time()
    rows = conn.execute("SELECT * FROM products ORDER BY sort_order ASC, created_at ASC").fetchall()
    return [product_row_to_dict(r, now=now_ts) for r in rows]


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
