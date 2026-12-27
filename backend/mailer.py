"""
Ýagty Şäher — E-posta gönderimi (mailer.py)
-------------------------------------------
Bulut platformları (ör. Render ücretsiz katman) giden SMTP portlarını (25/465/587)
engellediği için öncelik HTTPS (443) tabanlı API sağlayıcılarındadır:
  1) Resend HTTP API (RESEND_API_KEY)
  2) Brevo HTTP API  (BREVO_API_KEY)
  3) Klasik SMTP     (SMTP_USER + SMTP_PASS — yerel/VPS/ücretli bulut)
"""

from __future__ import annotations

import html as html_lib
import json
import logging
import smtplib
import ssl
import urllib.error
import urllib.request
from email.message import EmailMessage

from . import config

log = logging.getLogger("ys.mailer")

_RESEND_API_URL = "https://api.resend.com/emails"
_BREVO_API_URL = "https://api.brevo.com/v3/smtp/email"
_HTTP_USER_AGENT = "YagtySaher-Mailer/1.0"
_HTTP_TIMEOUT = 15


class MailError(RuntimeError):
    pass


def active_provider() -> str:
    """Etkin e-posta gönderim yöntemini döndürür: 'resend', 'brevo', 'smtp' veya 'none'."""
    forced = (config.MAIL_PROVIDER or "auto").strip().lower()
    if forced == "resend":
        return "resend" if config.RESEND_API_KEY else "none"
    if forced == "brevo":
        return "brevo" if config.BREVO_API_KEY else "none"
    if forced == "smtp":
        return "smtp" if (config.SMTP_USER and config.SMTP_PASS) else "none"
    if config.RESEND_API_KEY:
        return "resend"
    if config.BREVO_API_KEY:
        return "brevo"
    if config.SMTP_USER and config.SMTP_PASS:
        return "smtp"
    return "none"


def is_configured() -> bool:
    return active_provider() != "none"


def _post_json(url: str, headers: dict[str, str], payload: dict) -> dict:
    data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    req = urllib.request.Request(
        url,
        data=data,
        headers={
            "Content-Type": "application/json",
            "Accept": "application/json",
            "User-Agent": _HTTP_USER_AGENT,
            **headers,
        },
        method="POST",
    )
    ctx = ssl.create_default_context()
    try:
        with urllib.request.urlopen(req, context=ctx, timeout=_HTTP_TIMEOUT) as resp:
            raw = resp.read().decode("utf-8", errors="replace")
            if raw:
                try:
                    return json.loads(raw)
                except ValueError:
                    return {"raw": raw}
            return {}
    except urllib.error.HTTPError as exc:
        body = ""
        try:
            body = exc.read().decode("utf-8", errors="replace")[:400]
        except OSError:
            pass
        log.error("HTTP mail API hatası (%s %s): %s", exc.code, url, body)
        raise MailError(f"HTTP {exc.code}: {body or exc.reason}") from exc
    except (urllib.error.URLError, TimeoutError, OSError) as exc:
        log.error("HTTP mail API bağlantı hatası (%s): %s", url, exc)
        raise MailError(str(exc)) from exc


def _send_via_resend(to: str, subject: str, text: str, html: str | None = None) -> None:
    if not config.RESEND_API_KEY:
        raise MailError("RESEND_API_KEY is not configured")
    payload: dict[str, object] = {
        "from": config.RESEND_FROM or "Yagty Saher <onboarding@resend.dev>",
        "to": [to],
        "subject": subject,
        "text": text,
    }
    if html:
        payload["html"] = html
    _post_json(
        _RESEND_API_URL,
        {"Authorization": f"Bearer {config.RESEND_API_KEY}"},
        payload,
    )


def _send_via_brevo(to: str, subject: str, text: str, html: str | None = None) -> None:
    if not config.BREVO_API_KEY:
        raise MailError("BREVO_API_KEY is not configured")
    sender_email = config.BREVO_FROM_EMAIL or config.SMTP_FROM or config.ADMIN_CODE_EMAIL
    if not sender_email:
        raise MailError("BREVO_FROM_EMAIL is not configured")
    payload: dict[str, object] = {
        "sender": {"name": config.BREVO_FROM_NAME, "email": sender_email},
        "to": [{"email": to}],
        "subject": subject,
        "textContent": text,
    }
    if html:
        payload["htmlContent"] = html
    _post_json(
        _BREVO_API_URL,
        {"api-key": config.BREVO_API_KEY},
        payload,
    )


def _send_via_smtp(to: str, subject: str, text: str, html: str | None = None) -> None:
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
        log.error("SMTP e-posta gönderilemedi: %s", exc)
        raise MailError(str(exc)) from exc


def send_mail(to: str, subject: str, text: str, html: str | None = None) -> None:
    provider = active_provider()
    if provider == "resend":
        _send_via_resend(to, subject, text, html)
    elif provider == "brevo":
        _send_via_brevo(to, subject, text, html)
    elif provider == "smtp":
        _send_via_smtp(to, subject, text, html)
    else:
        raise MailError("Mail provider is not configured (set RESEND_API_KEY, BREVO_API_KEY, or SMTP_USER/SMTP_PASS)")
    log.info("E-posta gönderildi (%s -> %s)", provider, mask_email(to))


def send_login_code(code: str, who: str, role: str, ip: str, device: str, minutes: int) -> None:
    """Giriş kodunu ADMIN_CODE_EMAIL adresine gönderir. Sağlayıcı yoksa (geliştirme) konsola yazar."""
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
    if config.DEV_PRINT_CODES and not is_configured():
        print(f"\n[DEV] E-posta sağlayıcısı ayarlı değil — giriş kodu ({who}): {code}\n", flush=True)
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
    if config.DEV_PRINT_CODES and not is_configured():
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
