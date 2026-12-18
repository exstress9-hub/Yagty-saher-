"""
Ýagty Şäher — Terminal Yönetim Aracı (manage.py)
------------------------------------------------
Müdür hesabı sadece sunucu terminalinden oluşturulur/sıfırlanır; web üzerinden
Müdür eklenemez veya silinemez.

Komutlar:
  python manage.py create-director        İlk Müdür hesabını oluştur (veya şifresini sıfırla)
  python manage.py reset-password <ad>    Herhangi bir kullanıcının şifresini sıfırla
  python manage.py unlock [kullanıcı]     Yanlış giriş kilidini kaldır
  python manage.py list-users             Müdür ve adminleri listele
  python manage.py status                 Veritabanı ve servis durumunu göster
  python manage.py test-mail              Doğrulama kodu e-postasına test mesajı gönder
  python manage.py seed                   Katalog boşsa varsayılan ürünleri aktar
"""

from __future__ import annotations

import argparse
import getpass
import sys
import time
from datetime import datetime

from backend import config, db, mailer, security, translate


def _read_secret(prompt: str) -> str:
    """Windows CMD/PowerShell'de her karakter için '*' gösterir; diğer sistemlerde getpass kullanır."""
    if sys.platform == "win32" and sys.stdin.isatty():
        import msvcrt

        print(prompt, end="", flush=True)
        chars: list[str] = []
        while True:
            ch = msvcrt.getwch()
            if ch in ("\r", "\n"):
                print()
                return "".join(chars)
            if ch == "\x03":  # Ctrl+C
                print()
                raise KeyboardInterrupt
            if ch == "\x08":  # Backspace
                if chars:
                    chars.pop()
                    print("\b \b", end="", flush=True)
                continue
            if ch in ("\x00", "\xe0"):  # ok / fonksiyon tuşu ikinci baytını atla
                msvcrt.getwch()
                continue
            chars.append(ch)
            print("*", end="", flush=True)
    return getpass.getpass(prompt)


def _ask_password() -> str:
    while True:
        pw1 = _read_secret("Şifre (en az 10 karakter, harf + rakam): ")
        problem = security.password_problem(pw1)
        if problem:
            msgs = {
                "password_too_short": "Şifre en az 10 karakter olmalı.",
                "password_too_long": "Şifre en fazla 128 karakter olabilir.",
                "password_needs_letter_and_digit": "Şifre en az 1 harf ve 1 rakam içermeli.",
            }
            print("  Hata:", msgs.get(problem, problem))
            continue
        pw2 = _read_secret("Şifre (tekrar): ")
        if pw1 != pw2:
            print("  Hata: Şifreler eşleşmiyor.")
            continue
        return pw1


def cmd_create_director(_args: argparse.Namespace) -> int:
    db.init_db()
    with db.get_db() as conn:
        existing = conn.execute("SELECT * FROM users WHERE role = 'director'").fetchone()
        if existing:
            print(f"Mevcut Müdür hesabı bulundu: {existing['username']} ({existing['display_name']})")
            ans = input("Şifresini sıfırlamak ister misiniz? [e/H]: ").strip().lower()
            if ans not in ("e", "evet", "y", "yes"):
                print("İptal edildi.")
                return 0
            pw = _ask_password()
            with db.transaction(conn):
                conn.execute(
                    "UPDATE users SET password_hash = ?, is_active = 1, password_changed_at = ? WHERE id = ?",
                    (security.hash_password(pw), time.time(), existing["id"]),
                )
                conn.execute("DELETE FROM sessions WHERE user_id = ?", (existing["id"],))
                conn.execute("DELETE FROM throttle WHERE key = ?", (f"user:{existing['username'].lower()}",))
                db.audit(conn, {"id": existing["id"], "username": existing["username"], "role": "director"},
                         "director_password_reset_cli")
            print("Müdür şifresi güncellendi. Eski oturumlar kapatıldı.")
            return 0

        print("=== Yeni Müdür Hesabı Oluştur ===")
        while True:
            username = input("Kullanıcı adı (3-32 karakter, harf/rakam/._-): ").strip()
            if not security.USERNAME_RE.match(username):
                print("  Hata: Geçersiz kullanıcı adı.")
                continue
            if conn.execute("SELECT 1 FROM users WHERE username = ?", (username,)).fetchone():
                print("  Hata: Bu kullanıcı adı zaten alınmış.")
                continue
            break

        display_name = input("Görünecek ad (ör. Müdür / adınız): ").strip() or username
        pw = _ask_password()
        now = time.time()
        with db.transaction(conn):
            cur = conn.execute(
                "INSERT INTO users(username, display_name, role, password_hash, created_at, password_changed_at)"
                " VALUES (?, ?, 'director', ?, ?, ?)",
                (username, display_name, security.hash_password(pw), now, now),
            )
            db.audit(conn, {"id": cur.lastrowid, "username": username, "role": "director"}, "director_created_cli")
        print(f"\nMüdür hesabı oluşturuldu: {username} ({display_name})")
        print("Siteyi açıp en alttaki 'Help' bağlantısından giriş yapın ve")
        print("'Bu cihazı kalıcı Müdür cihazı yap' seçeneğini işaretleyin.")
    return 0


def cmd_reset_password(args: argparse.Namespace) -> int:
    db.init_db()
    with db.get_db() as conn:
        row = conn.execute("SELECT * FROM users WHERE username = ?", (args.username.strip(),)).fetchone()
        if not row:
            print(f"Kullanıcı bulunamadı: {args.username}")
            return 1
        print(f"Kullanıcı: {row['username']} ({row['display_name']}, {row['role']})")
        pw = _ask_password()
        with db.transaction(conn):
            conn.execute(
                "UPDATE users SET password_hash = ?, is_active = 1, password_changed_at = ? WHERE id = ?",
                (security.hash_password(pw), time.time(), row["id"]),
            )
            conn.execute("DELETE FROM sessions WHERE user_id = ?", (row["id"],))
            conn.execute("DELETE FROM throttle WHERE key = ?", (f"user:{row['username'].lower()}",))
            db.audit(conn, {"id": row["id"], "username": row["username"], "role": row["role"]}, "password_reset_cli")
        print("Şifre sıfırlandı, oturumlar ve kilit temizlendi.")
    return 0


def cmd_unlock(args: argparse.Namespace) -> int:
    db.init_db()
    with db.get_db() as conn:
        with db.transaction(conn):
            if args.username:
                cur = conn.execute("DELETE FROM throttle WHERE key = ?", (f"user:{args.username.strip().lower()}",))
                print(f"{cur.rowcount} kilit kaydı temizlendi.")
            else:
                cur = conn.execute("DELETE FROM throttle")
                print(f"Tüm kilit kayıtları temizlendi ({cur.rowcount}).")
    return 0


def cmd_list_users(_args: argparse.Namespace) -> int:
    db.init_db()
    now = time.time()
    with db.get_db() as conn:
        rows = conn.execute(
            "SELECT u.*, (SELECT COUNT(*) FROM sessions s WHERE s.user_id = u.id AND s.expires_at > ?) AS sess"
            " FROM users u ORDER BY CASE u.role WHEN 'director' THEN 0 ELSE 1 END, u.created_at",
            (now,),
        ).fetchall()
    if not rows:
        print("Henüz hiç kullanıcı yok. Önce: python manage.py create-director")
        return 0
    print(f"{'ID':<4} {'Rol':<10} {'Kullanıcı':<18} {'Ad':<20} {'Durum':<8} {'Oturum':<7} {'Son Giriş'}")
    print("-" * 86)
    for r in rows:
        last = datetime.fromtimestamp(r["last_login_at"]).strftime("%Y-%m-%d %H:%M") if r["last_login_at"] else "-"
        status = "aktif" if r["is_active"] else "pasif"
        print(f"{r['id']:<4} {r['role']:<10} {r['username']:<18} {r['display_name']:<20} {status:<8} {r['sess']:<7} {last}")
    return 0


def cmd_status(_args: argparse.Namespace) -> int:
    db.init_db()
    with db.get_db() as conn:
        directors = conn.execute("SELECT COUNT(*) FROM users WHERE role = 'director'").fetchone()[0]
        admins = conn.execute("SELECT COUNT(*) FROM users WHERE role = 'admin'").fetchone()[0]
        products = conn.execute("SELECT COUNT(*) FROM products").fetchone()[0]
        devices = conn.execute("SELECT COUNT(*) FROM trusted_devices").fetchone()[0]
        audits = conn.execute("SELECT COUNT(*) FROM audit_log").fetchone()[0]
    print(f"Veritabanı       : {db.DB_PATH}")
    print(f"Müdür / Admin    : {directors}/1 Müdür, {admins}/{config.MAX_ADMINS} Admin")
    print(f"Güvenilir cihaz  : {devices}")
    print(f"Ürün sayısı      : {products}")
    print(f"İşlem kaydı      : {audits}")
    print(f"Kod e-postası    : {config.ADMIN_CODE_EMAIL}")
    print(f"SMTP yapılandırma: {'Hazır (' + config.SMTP_USER + ')' if (config.SMTP_USER and config.SMTP_PASS) else 'Ayarlı değil (DEV_PRINT_CODES=' + str(config.DEV_PRINT_CODES) + ')'}")
    print(f"Gemini çeviri    : {'Hazır (' + config.GEMINI_MODEL + ')' if translate.is_enabled() else 'Kapalı (GEMINI_API_KEY yok)'}")
    print(f"COOKIE_SECURE    : {config.COOKIE_SECURE}")
    return 0


def cmd_test_mail(_args: argparse.Namespace) -> int:
    print(f"Test e-postası gönderiliyor -> {config.ADMIN_CODE_EMAIL} ...")
    try:
        mailer.send_mail(
            config.ADMIN_CODE_EMAIL,
            "Ýagty Şäher — SMTP Test",
            "Bu test e-postasıdır. Gmail SMTP bağlantısı sorunsuz çalışıyor.",
        )
    except mailer.MailError as exc:
        print(f"HATA: {exc}")
        return 1
    print("Başarılı! Gelen kutunuzu kontrol edin.")
    return 0


def cmd_seed(_args: argparse.Namespace) -> int:
    db.init_db()
    added = db.seed_products_if_empty()
    print(f"{added} ürün eklendi." if added else "Katalog zaten dolu (değişiklik yapılmadı).")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="Ýagty Şäher yönetim aracı")
    sub = parser.add_subparsers(dest="cmd", required=True)

    sub.add_parser("create-director", help="Müdür hesabını oluştur veya şifresini sıfırla").set_defaults(func=cmd_create_director)

    p_reset = sub.add_parser("reset-password", help="Kullanıcı şifresini sıfırla")
    p_reset.add_argument("username", help="Kullanıcı adı")
    p_reset.set_defaults(func=cmd_reset_password)

    p_unlock = sub.add_parser("unlock", help="Yanlış giriş kilidini kaldır")
    p_unlock.add_argument("username", nargs="?", help="Boş bırakılırsa tüm kilitler kalkar")
    p_unlock.set_defaults(func=cmd_unlock)

    sub.add_parser("list-users", help="Kullanıcıları listele").set_defaults(func=cmd_list_users)
    sub.add_parser("status", help="Sistem durumunu göster").set_defaults(func=cmd_status)
    sub.add_parser("test-mail", help="SMTP e-posta testini çalıştır").set_defaults(func=cmd_test_mail)
    sub.add_parser("seed", help="Varsayılan ürünleri aktar").set_defaults(func=cmd_seed)

    args = parser.parse_args()
    return args.func(args)


if __name__ == "__main__":
    sys.exit(main())
