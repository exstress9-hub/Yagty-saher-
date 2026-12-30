"""
Ýagty Şäher — Terminal Yönetim Aracı (manage.py)
------------------------------------------------
Müdür hesabı sadece sunucu terminalinden oluşturulur/sıfırlanır; web üzerinden
Müdür eklenemez veya silinemez.

Komutlar:
  python manage.py create-director        İlk Müdür hesabını oluştur (veya şifresini sıfırla)
  python manage.py reset-director-device  Kilitli Müdür cihazını sıfırla (yeni bilgisayar/tarayıcı için)
  python manage.py list-slots             1 Müdür + 3 Admin Bölmesini ve bağlı cihazları göster
  python manage.py fire-slot <1|2|3>      Belirtilen Admin bölmesini terminalden işten çıkar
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
                "password_too_short": "Şifre en az 10 karakter (en az 6 boşluksuz karakter) olmalı.",
                "password_too_long": "Şifre en fazla 128 karakter olabilir.",
                "password_needs_letter_and_digit": "Şifre en az 1 harf ve 1 rakam içermeli.",
                "password_edge_spaces": "Şifrenin başında veya sonunda boşluk olamaz.",
                "password_invalid_chars": "Şifre geçersiz kontrol karakteri içeremez.",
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
            pw_hash = security.hash_password(pw)
            with db.transaction(conn):
                conn.execute(
                    "UPDATE users SET password_hash = ?, is_active = 1, password_changed_at = ? WHERE id = ?",
                    (pw_hash, time.time(), existing["id"]),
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
        pw_hash = security.hash_password(pw)
        now = time.time()
        with db.transaction(conn):
            cur = conn.execute(
                "INSERT INTO users(username, display_name, role, password_hash, created_at, password_changed_at)"
                " VALUES (?, ?, 'director', ?, ?, ?)",
                (username, display_name, pw_hash, now, now),
            )
            db.audit(conn, {"id": cur.lastrowid, "username": username, "role": "director"}, "director_created_cli")
        print(f"\nMüdür hesabı oluşturuldu: {username} ({display_name})")
        print("Siteyi açıp en alttaki 'Help' bağlantısından 6 haneli kodla giriş yapın.")
        print("Doğrulama tamamlandığında bu tarayıcı/cihaz TEK kilitli Müdür cihazı olur.")
    return 0


def cmd_reset_director_device(_args: argparse.Namespace) -> int:
    db.init_db()
    with db.get_db() as conn:
        director = conn.execute("SELECT * FROM users WHERE role = 'director'").fetchone()
        if not director:
            print("Henüz Müdür hesabı yok. Önce: python manage.py create-director")
            return 1
        bound = security.get_user_bound_device(conn, director["id"])
        if bound:
            print(f"Mevcut kilitli Müdür cihazı: {bound['label']} (IP: {bound['ip'] or '-'})")
        else:
            print("Zaten kilitli Müdür cihazı yok.")
        ans = input("Müdür cihaz kilidini sıfırlamak istiyor musunuz? [e/H]: ").strip().lower()
        if ans not in ("e", "evet", "y", "yes"):
            print("İptal edildi.")
            return 0
        with db.transaction(conn):
            conn.execute("DELETE FROM trusted_devices WHERE user_id = ?", (director["id"],))
            conn.execute("DELETE FROM sessions WHERE user_id = ?", (director["id"],))
            db.audit(
                conn,
                {"id": director["id"], "username": director["username"], "role": "director"},
                "director_device_reset_cli",
            )
    print("Müdür cihaz kilidi sıfırlandı ve eski Müdür oturumları kapatıldı.")
    print("Yeni Müdür cihazınızdan 'Help' -> kullanıcı adı + şifre + 6 haneli Gmail kodu ile giriş yapın.")
    return 0


def cmd_list_slots(_args: argparse.Namespace) -> int:
    db.init_db()
    now = time.time()
    with db.get_db() as conn:
        director = conn.execute("SELECT * FROM users WHERE role = 'director'").fetchone()
        print("=== MÜDÜR CİHAZI (TEK YETKİLİ) ===")
        if not director:
            print("  [!] Müdür hesabı yok (python manage.py create-director)")
        else:
            dev = security.get_user_bound_device(conn, director["id"])
            dev_str = f"{dev['label']} · IP: {dev['ip'] or '-'}" if dev else "Henüz kilitlenmedi (ilk girişte kilitlenir)"
            print(f"  {director['display_name']} (@{director['username']}) — {dev_str}")

        print("\n=== 3 ADMİN BÖLMESİ ===")
        rows = conn.execute(
            "SELECT u.*, td.label AS dev_label, td.ip AS dev_ip"
            " FROM users u LEFT JOIN trusted_devices td ON td.user_id = u.id"
            " WHERE u.role = 'admin'"
        ).fetchall()
        by_slot = {r["slot_number"]: r for r in rows}
        for s in config.ADMIN_SLOTS:
            r = by_slot.get(s)
            if not r:
                print(f"  Bölme {s}: [BOŞ]")
            else:
                st = "DONDURULDU" if not r["is_active"] else ("AKTİF" if r["dev_label"] else "CİHAZ BEKLENİYOR")
                dev_str = f"{r['dev_label']} · IP: {r['dev_ip'] or '-'}" if r["dev_label"] else "Henüz cihaz bağlanmadı"
                print(f"  Bölme {s}: [{st}] {r['display_name']} (@{r['username']}) — {dev_str}")

        pending = conn.execute(
            "SELECT username, display_name, kind, device_label, ip FROM device_requests"
            " WHERE status = 'pending' AND expires_at > ? ORDER BY created_at DESC",
            (now,),
        ).fetchall()
        if pending:
            print(f"\n=== BEKLEYEN CİHAZ ONAYLARI ({len(pending)}) ===")
            for p in pending:
                print(f"  - {p['display_name']} (@{p['username']}) · {p['device_label']} · IP: {p['ip'] or '-'} [{p['kind']}]")
    return 0


def cmd_fire_slot(args: argparse.Namespace) -> int:
    slot_num = args.slot
    if slot_num not in config.ADMIN_SLOTS:
        print("Hata: Bölme numarası 1, 2 veya 3 olmalıdır.")
        return 1
    db.init_db()
    with db.get_db() as conn:
        row = conn.execute("SELECT * FROM users WHERE role = 'admin' AND slot_number = ?", (slot_num,)).fetchone()
        if not row:
            print(f"Bölme {slot_num} zaten boş.")
            return 0
        print(f"Bölme {slot_num}: {row['display_name']} (@{row['username']})")
        ans = input("Bu admini kalıcı olarak işten çıkarıp bölmeyi boşaltmak istiyor musunuz? [e/H]: ").strip().lower()
        if ans not in ("e", "evet", "y", "yes"):
            print("İptal edildi.")
            return 0
        now = time.time()
        with db.transaction(conn):
            bound = security.get_user_bound_device(conn, row["id"])
            if bound:
                conn.execute(
                    "INSERT OR REPLACE INTO revoked_devices(token_hash, reason, revoked_at) VALUES (?, 'fired', ?)",
                    (bound["token_hash"], now),
                )
            conn.execute("DELETE FROM sessions WHERE user_id = ?", (row["id"],))
            conn.execute("DELETE FROM trusted_devices WHERE user_id = ?", (row["id"],))
            conn.execute("DELETE FROM device_requests WHERE user_id = ?", (row["id"],))
            conn.execute("DELETE FROM throttle WHERE key = ?", (f"user:{row['username'].lower()}",))
            conn.execute("DELETE FROM users WHERE id = ?", (row["id"],))
            db.audit(conn, None, "admin_fired_cli", target=row["username"], details={"slot": slot_num})
    print(f"Bölme {slot_num} boşaltıldı. Admin oturumu ve cihazı iptal edildi; ürünler korundu.")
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
        pw_hash = security.hash_password(pw)
        with db.transaction(conn):
            conn.execute(
                "UPDATE users SET password_hash = ?, is_active = 1, password_changed_at = ? WHERE id = ?",
                (pw_hash, time.time(), row["id"]),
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
    print(f"{'ID':<4} {'Rol':<10} {'Bölme':<7} {'Kullanıcı':<18} {'Ad':<20} {'Durum':<8} {'Oturum':<7} {'Son Giriş'}")
    print("-" * 94)
    for r in rows:
        last = datetime.fromtimestamp(r["last_login_at"]).strftime("%Y-%m-%d %H:%M") if r["last_login_at"] else "-"
        status = "aktif" if r["is_active"] else "donuk"
        slot = f"#{r['slot_number']}" if r["slot_number"] else ("MÜDÜR" if r["role"] == "director" else "-")
        print(f"{r['id']:<4} {r['role']:<10} {slot:<7} {r['username']:<18} {r['display_name']:<20} {status:<8} {r['sess']:<7} {last}")
    return 0


def cmd_status(_args: argparse.Namespace) -> int:
    db.init_db()
    now = time.time()
    with db.get_db() as conn:
        directors = conn.execute("SELECT COUNT(*) FROM users WHERE role = 'director'").fetchone()[0]
        admins = conn.execute("SELECT COUNT(*) FROM users WHERE role = 'admin'").fetchone()[0]
        products = conn.execute("SELECT COUNT(*) FROM products").fetchone()[0]
        dir_row = conn.execute("SELECT id FROM users WHERE role = 'director' LIMIT 1").fetchone()
        dir_dev = security.get_user_bound_device(conn, dir_row["id"]) if dir_row else None
        admin_devs = conn.execute(
            "SELECT COUNT(*) FROM trusted_devices td JOIN users u ON u.id = td.user_id WHERE u.role = 'admin'"
        ).fetchone()[0]
        pending_reqs = conn.execute(
            "SELECT COUNT(*) FROM device_requests WHERE status = 'pending' AND expires_at > ?",
            (now,),
        ).fetchone()[0]
        audits = conn.execute("SELECT COUNT(*) FROM audit_log").fetchone()[0]
    print(f"Veritabanı       : {db.DB_PATH}")
    print(f"Müdür / Bölmeler : {directors}/1 Müdür, {admins}/{config.MAX_ADMINS} Admin Bölmesi dolu")
    print(f"Müdür cihazı     : {'KİLİTLİ (' + (dir_dev['label'] or '?') + ' · ' + (dir_dev['ip'] or '-') + ')' if dir_dev else 'Henüz kilitlenmedi'}")
    print(f"Bağlı admin cihaz: {admin_devs}/{config.MAX_ADMINS} (bekleyen başvuru: {pending_reqs})")
    print(f"Ürün sayısı      : {products}")
    print(f"İşlem kaydı      : {audits}")
    provider = mailer.active_provider()
    if provider == "resend":
        mail_status = f"Hazır (Resend HTTPS API · {config.RESEND_FROM})"
    elif provider == "brevo":
        mail_status = f"Hazır (Brevo HTTPS API · {config.BREVO_FROM_EMAIL or config.ADMIN_CODE_EMAIL})"
    elif provider == "smtp":
        mail_status = f"Hazır (SMTP · {config.SMTP_USER})"
    else:
        mail_status = f"Ayarlı değil (DEV_PRINT_CODES={config.DEV_PRINT_CODES})"
    print(f"Kod e-postası    : {config.ADMIN_CODE_EMAIL}")
    print(f"E-posta sağlayıcı: {mail_status}")
    print(f"Gemini çeviri    : {'Hazır (' + config.GEMINI_MODEL + ')' if translate.is_enabled() else 'Kapalı (GEMINI_API_KEY yok)'}")
    print(f"COOKIE_SECURE    : {config.COOKIE_SECURE}")
    return 0


def cmd_test_mail(_args: argparse.Namespace) -> int:
    provider = mailer.active_provider()
    print(f"Test e-postası gönderiliyor [{provider.upper()}] -> {config.ADMIN_CODE_EMAIL} ...")
    try:
        mailer.send_mail(
            config.ADMIN_CODE_EMAIL,
            "Ýagty Şäher — E-posta Test",
            f"Bu test e-postasıdır. E-posta bağlantısı ({provider.upper()}) sorunsuz çalışıyor.",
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
    sub.add_parser("reset-director-device", help="Kilitli Müdür cihazını sıfırla").set_defaults(func=cmd_reset_director_device)
    sub.add_parser("list-slots", help="Müdür cihazı ve 3 Admin bölmesini listele").set_defaults(func=cmd_list_slots)

    p_fire = sub.add_parser("fire-slot", help="Belirtilen Admin bölmesini işten çıkar")
    p_fire.add_argument("slot", type=int, choices=[1, 2, 3], help="Bölme numarası (1, 2 veya 3)")
    p_fire.set_defaults(func=cmd_fire_slot)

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
