"""
Ýagty Şäher — E-posta gönderimi (mailer.py)
Gmail için: SMTP_USER = gmail adresi, SMTP_PASS = Google "Uygulama şifresi" (16 karakter).
"""

from __future__ import annotations

import html as html_lib
import logging
import smtplib
import ssl
from email.message import EmailMessage

from . import config

log = logging.getLogger("ys.mailer")


class MailError(RuntimeError):
    pass


def send_mail(to: str, subject: str, text: str, html: str | None = None) -> None:
    if not (config.SMTP_USER and config.SMTP_PASS):
        raise MailError("SMTP is not configured")
    msg = EmailMessage()
    msg["Subject"] = subject
    msg["From"] = config.SMTP_FROM or config.SMTP_USER
    msg["To"] = to
    msg.set_content(text)
    if html:
        msg.add_alternative(html, subtype="html")
    ctx = ssl.create_default_context()
    try:
        if config.SMTP_PORT == 465:
            with smtplib.SMTP_SSL(config.SMTP_HOST, config.SMTP_PORT, context=ctx, timeout=20) as s:
                s.login(config.SMTP_USER, config.SMTP_PASS)
                s.send_message(msg)
        else:
            with smtplib.SMTP(config.SMTP_HOST, config.SMTP_PORT, timeout=20) as s:
                s.starttls(context=ctx)
                s.login(config.SMTP_USER, config.SMTP_PASS)
                s.send_message(msg)
    except (smtplib.SMTPException, OSError) as exc:
        log.error("E-posta gönderilemedi: %s", exc)
        raise MailError(str(exc)) from exc


def send_login_code(code: str, who: str, role: str, ip: str, device: str, minutes: int) -> None:
    """Giriş kodunu ADMIN_CODE_EMAIL adresine gönderir. SMTP yoksa (geliştirme) konsola yazar."""
    role_label = "Müdür" if role == "director" else "Admin"
    subject = f"Ýagty Şäher giriş kodu: {code}"
    text = (
        f"Dolandyryş paneline giriş synanyşygy / Попытка входа / Login attempt\n\n"
        f"Ulanyjy: {who} ({role_label})\n"
        f"IP: {ip}\nEnjam: {device}\n\n"
        f"Kod: {code}\n"
        f"Kod {minutes} minut güýjündedir.\n\n"
        f"Eger bu siz däl bolsaňyz ýa-da rugsat bermeýän bolsaňyz, kody hiç kime bermäň."
    )
    safe_who = html_lib.escape(str(who))
    safe_role = html_lib.escape(str(role_label))
    safe_ip = html_lib.escape(str(ip))
    safe_device = html_lib.escape(str(device))
    safe_code = html_lib.escape(str(code))
    html = f"""
    <div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;padding:24px;background:#14120f;color:#f4eee4;border-radius:14px">
      <h2 style="color:#d9be89;margin:0 0 12px">Ýagty Şäher</h2>
      <p style="margin:0 0 6px">Ulanyjy: <b>{safe_who}</b> ({safe_role})</p>
      <p style="margin:0 0 6px;color:#a89f90">IP: {safe_ip} · {safe_device}</p>
      <div style="font-size:34px;letter-spacing:10px;font-weight:bold;color:#efe0c2;background:#0c0b0a;
                  padding:16px;text-align:center;border-radius:10px;margin:18px 0">{safe_code}</div>
      <p style="color:#a89f90;font-size:13px">Kod {minutes} minut güýjündedir. Eger bu synanyşyga rugsat
      bermeýän bolsaňyz, kody hiç kime bermäň.</p>
    </div>"""
    if config.DEV_PRINT_CODES and not (config.SMTP_USER and config.SMTP_PASS):
        print(f"\n[DEV] SMTP ayarlı değil — giriş kodu ({who}): {code}\n", flush=True)
        return
    if not config.ADMIN_CODE_EMAIL:
        raise MailError("ADMIN_CODE_EMAIL is not configured")
    send_mail(config.ADMIN_CODE_EMAIL, subject, text, html)


def send_device_approval_code(
    code: str,
    display_name: str,
    username: str,
    kind: str,
    slot_number: int | None,
    ip: str,
    device: str,
    minutes: int,
) -> None:
    """Admin cihaz başvurusu veya ilk cihaz bağlantısı kodunu Müdür e-postasına gönderir."""
    is_new = kind == "new_device"
    title = "Täze Admin Enjamy Arzasy / Заявка нового устройства / New Admin Device" if is_new else (
        f"Bölme #{slot_number} Enjam Tassyklama / Подтверждение устройства (Слот #{slot_number})"
        if slot_number else "Admin Enjam Tassyklama"
    )
    slot_line = f"Bölme #{slot_number}" if slot_number else "Boş bölme (1–3)"
    subject = f"Ýagty Şäher — {'Täze Admin enjamy' if is_new else 'Enjam tassyklama'}: {code}"
    text = (
        f"{title}\n\n"
        f"Ulanyjy: {display_name} (@{username})\n"
        f"Bölme: {slot_line}\n"
        f"Enjam: {device}\n"
        f"IP: {ip}\n\n"
        f"Kod: {code}\n"
        f"Kod {minutes} minut güýjündedir.\n\n"
        f"Müdür panelinden göni «Tassykla» basyp ýa-da şu 6 belgili kody berip rugsat berip bilersiňiz.\n"
        f"Eger bu enjama rugsat bermeýän bolsaňyz, panelden ret ediň we kody hiç kime bermäň."
    )
    safe_title = html_lib.escape(title)
    safe_who = html_lib.escape(f"{display_name} (@{username})")
    safe_slot = html_lib.escape(slot_line)
    safe_ip = html_lib.escape(str(ip))
    safe_device = html_lib.escape(str(device))
    safe_code = html_lib.escape(str(code))
    html = f"""
    <div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;padding:24px;background:#14120f;color:#f4eee4;border-radius:14px">
      <h2 style="color:#d9be89;margin:0 0 8px">Ýagty Şäher</h2>
      <p style="margin:0 0 12px;color:#efe0c2;font-weight:bold">{safe_title}</p>
      <p style="margin:0 0 6px">Ulanyjy: <b>{safe_who}</b></p>
      <p style="margin:0 0 6px;color:#d9be89">Bölme: <b>{safe_slot}</b></p>
      <p style="margin:0 0 6px;color:#a89f90">Enjam: {safe_device} · IP: {safe_ip}</p>
      <div style="font-size:34px;letter-spacing:10px;font-weight:bold;color:#efe0c2;background:#0c0b0a;
                  padding:16px;text-align:center;border-radius:10px;margin:18px 0">{safe_code}</div>
      <p style="color:#a89f90;font-size:13px;margin:0">Müdür panelinden göni <b>Tassykla</b> düwmesine basyp ýa-da şu kody paýlaşyp bilersiňiz ({minutes} min). Rugsat bermeýän bolsaňyz panelden ret ediň.</p>
    </div>"""
    if config.DEV_PRINT_CODES and not (config.SMTP_USER and config.SMTP_PASS):
        print(f"\n[DEV] Admin enjam kody ({display_name} @{username} · {device}): {code}\n", flush=True)
        return
    if not config.ADMIN_CODE_EMAIL:
        raise MailError("ADMIN_CODE_EMAIL is not configured")
    send_mail(config.ADMIN_CODE_EMAIL, subject, text, html)


def mask_email(email: str) -> str:
    try:
        name, domain = email.split("@", 1)
    except ValueError:
        return "***"
    visible = name[:2] if len(name) > 3 else name[:1]
    return f"{visible}{'*' * max(3, len(name) - len(visible))}@{domain}"


def send_inquiry_notification(inquiry: dict[str, object]) -> bool:
    """Yeni müşteri arama / ölçüm / özel sipariş talebini (SMTP varsa) yöneticiye e-posta ile bildirir."""
    if not (config.SMTP_USER and config.SMTP_PASS and config.ADMIN_CODE_EMAIL):
        return False
    ref_code = str(inquiry.get("ref_code") or "")
    kind = str(inquiry.get("kind") or "callback")
    name = str(inquiry.get("customer_name") or "")
    phone = str(inquiry.get("phone") or "")
    channel = str(inquiry.get("contact_channel") or "phone")
    pref_time = str(inquiry.get("preferred_time") or "")
    product = str(inquiry.get("product_name") or "")
    sku = str(inquiry.get("product_sku") or "")
    room = str(inquiry.get("room_info") or "")
    message = str(inquiry.get("message") or "")

    subject = f"Ýagty Şäher — Täze Müşderi Arzasy ({ref_code})"
    lines = [
        f"Arza belgisi: {ref_code}",
        f"Görnüşi: {kind}",
        f"Müşderi: {name}",
        f"Telefon: {phone} ({channel})",
    ]
    if pref_time:
        lines.append(f"Amatly wagt: {pref_time}")
    if product or sku:
        lines.append(f"Model: {product} {f'({sku})' if sku else ''}".strip())
    if room:
        lines.append(f"Otag ölçegi: {room}")
    if message:
        lines.append(f"\nBellik:\n{message}")
    text = "\n".join(lines)

    safe_rows = "".join(
        f"<p style='margin:0 0 6px'><b>{html_lib.escape(label)}:</b> {html_lib.escape(val)}</p>"
        for label, val in (
            ("Arza", ref_code),
            ("Görnüşi", kind),
            ("Müşderi", name),
            ("Telefon", f"{phone} ({channel})"),
            ("Amatly wagt", pref_time),
            ("Model", f"{product} ({sku})".strip() if (product or sku) else ""),
            ("Otag ölçegi", room),
            ("Bellik", message),
        )
        if val
    )
    html = f"""
    <div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;padding:24px;background:#14120f;color:#f4eee4;border-radius:14px">
      <h2 style="color:#d9be89;margin:0 0 14px">Ýagty Şäher — Täze Müşderi Arzasy</h2>
      {safe_rows}
    </div>"""
    try:
        send_mail(config.ADMIN_CODE_EMAIL, subject, text, html)
        return True
    except MailError:
        return False
