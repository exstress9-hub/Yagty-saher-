"""
Ýagty Şäher — E-posta gönderimi (mailer.py)
-------------------------------------------
Bulut platformları (ör. Render ücretsiz katman) giden SMTP portlarını (25/465/587)
engellediği için öncelik HTTPS (443) tabanlı API sağlayıcılarındadır:
  1) Resend HTTP API (RESEND_API_KEY)
  2) Brevo HTTP API  (BREVO_API_KEY)
  3) Klasik SMTP     (SMTP_USER + SMTP_PASS — yerel/VPS/ücretli bulut, 465/587 otomatik geçişli)

`MAIL_PROVIDER=auto` modunda bir sağlayıcı hata verirse yapılandırılmış diğer
sağlayıcılara otomatik geçiş (failover) yapar ve geçici ağ/5xx hatalarında yeniden dener.
"""

from __future__ import annotations

import html as html_lib
import json
import logging
import re
import smtplib
import ssl
import time
import urllib.error
import urllib.request
from email.message import EmailMessage
from typing import Any

from . import config

log = logging.getLogger("ys.mailer")

_RESEND_API_URL = "https://api.resend.com/emails"
_BREVO_API_URL = "https://api.brevo.com/v3/smtp/email"
_HTTP_USER_AGENT = "YagtySaher-Mailer/1.1"
_HTTP_TIMEOUT = 15
_HTTP_TRANSIENT_CODES = frozenset({408, 425, 500, 502, 503, 504})

_MAIL_STATE: dict[str, Any] = {
    "last_ok_at": None,
    "last_provider": "",
    "last_message_id": "",
    "last_error": "",
    "last_error_at": None,
}


class MailError(RuntimeError):
    pass


def _clean_env(value: str | None) -> str:
    raw = (value or "").strip()
    if len(raw) >= 2 and raw[0] == raw[-1] and raw[0] in "\"'":
        raw = raw[1:-1].strip()
    return raw


def configured_providers() -> list[str]:
    """Yapılandırılmış e-posta sağlayıcılarını öncelik sırasıyla döndürür."""
    forced = _clean_env(config.MAIL_PROVIDER or "auto").lower()
    has_resend = bool(_clean_env(config.RESEND_API_KEY))
    has_brevo = bool(_clean_env(config.BREVO_API_KEY))
    has_smtp = bool(_clean_env(config.SMTP_USER) and _clean_env(config.SMTP_PASS))

    if forced == "resend":
        return ["resend"] if has_resend else []
    if forced == "brevo":
        return ["brevo"] if has_brevo else []
    if forced == "smtp":
        return ["smtp"] if has_smtp else []

    providers: list[str] = []
    if has_resend:
        providers.append("resend")
    if has_brevo:
        providers.append("brevo")
    if has_smtp:
        providers.append("smtp")
    return providers


def active_provider() -> str:
    """Birincil etkin e-posta gönderim yöntemini döndürür: 'resend', 'brevo', 'smtp' veya 'none'."""
    providers = configured_providers()
    return providers[0] if providers else "none"


def is_configured() -> bool:
    return bool(configured_providers())


def get_mail_diagnostics() -> dict[str, Any]:
    """Admin paneli teşhis ekranı için gizli anahtar içermeyen e-posta durum özeti."""
    providers = configured_providers()
    recipient = _clean_env(config.ADMIN_CODE_EMAIL)
    return {
        "configured": bool(providers and recipient),
        "active_provider": providers[0] if providers else "none",
        "providers": providers,
        "recipient": mask_email(recipient) if recipient else "",
        "recipient_set": bool(recipient),
        "resend_from": _clean_env(config.RESEND_FROM) or "Yagty Saher <onboarding@resend.dev>",
        "last_ok_at": _MAIL_STATE["last_ok_at"],
        "last_provider": _MAIL_STATE["last_provider"],
        "last_message_id": _MAIL_STATE["last_message_id"],
        "last_error": _MAIL_STATE["last_error"],
        "last_error_at": _MAIL_STATE["last_error_at"],
    }


def _post_json(url: str, headers: dict[str, str], payload: dict) -> dict:
    data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    ctx = ssl.create_default_context()
    last_exc: Exception | None = None
    for attempt in range(2):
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
            last_exc = MailError(f"HTTP {exc.code}: {body or exc.reason}")
            if exc.code in _HTTP_TRANSIENT_CODES and attempt == 0:
                time.sleep(1.0)
                continue
            raise last_exc from exc
        except (urllib.error.URLError, TimeoutError, OSError) as exc:
            log.error("HTTP mail API bağlantı hatası (%s): %s", url, exc)
            last_exc = MailError(str(exc))
            if attempt == 0:
                time.sleep(1.0)
                continue
            raise last_exc from exc
    raise last_exc if isinstance(last_exc, MailError) else MailError("HTTP mail request failed")


def _send_via_resend(to: str, subject: str, text: str, html: str | None = None) -> str:
    api_key = _clean_env(config.RESEND_API_KEY)
    if not api_key:
        raise MailError("RESEND_API_KEY is not configured")
    sender = _clean_env(config.RESEND_FROM) or "Yagty Saher <onboarding@resend.dev>"
    if "@" not in sender:
        sender = "Yagty Saher <onboarding@resend.dev>"
    payload: dict[str, object] = {
        "from": sender,
        "to": [to],
        "subject": subject,
        "text": text,
    }
    if html:
        payload["html"] = html
    reply_to = _clean_env(config.ADMIN_CODE_EMAIL)
    if reply_to and "@" in reply_to:
        payload["reply_to"] = reply_to
    resp = _post_json(
        _RESEND_API_URL,
        {"Authorization": f"Bearer {api_key}"},
        payload,
    )
    return str(resp.get("id") or "")


def _send_via_brevo(to: str, subject: str, text: str, html: str | None = None) -> str:
    api_key = _clean_env(config.BREVO_API_KEY)
    if not api_key:
        raise MailError("BREVO_API_KEY is not configured")
    sender_email = _clean_env(config.BREVO_FROM_EMAIL) or _clean_env(config.SMTP_FROM) or _clean_env(config.ADMIN_CODE_EMAIL)
    if not sender_email:
        raise MailError("BREVO_FROM_EMAIL is not configured")
    payload: dict[str, object] = {
        "sender": {"name": _clean_env(config.BREVO_FROM_NAME) or "Yagty Saher", "email": sender_email},
        "to": [{"email": to}],
        "subject": subject,
        "textContent": text,
    }
    if html:
        payload["htmlContent"] = html
    resp = _post_json(
        _BREVO_API_URL,
        {"api-key": api_key},
        payload,
    )
    return str(resp.get("messageId") or "")


def _send_via_smtp(to: str, subject: str, text: str, html: str | None = None) -> str:
    smtp_user = _clean_env(config.SMTP_USER)
    smtp_pass = re.sub(r"\s+", "", _clean_env(config.SMTP_PASS))
    smtp_host = _clean_env(config.SMTP_HOST) or "smtp.gmail.com"
    if not (smtp_user and smtp_pass):
        raise MailError("SMTP is not configured")
    msg = EmailMessage()
    msg["Subject"] = subject
    msg["From"] = _clean_env(config.SMTP_FROM) or smtp_user
    msg["To"] = to
    msg.set_content(text)
    if html:
        msg.add_alternative(html, subtype="html")
    ctx = ssl.create_default_context()

    primary_port = int(config.SMTP_PORT or 465)
    ports = [primary_port]
    if primary_port == 465:
        ports.append(587)
    elif primary_port == 587:
        ports.append(465)

    last_err: Exception | None = None
    for port in ports:
        try:
            if port == 465:
                with smtplib.SMTP_SSL(smtp_host, port, context=ctx, timeout=15) as s:
                    s.login(smtp_user, smtp_pass)
                    s.send_message(msg)
            else:
                with smtplib.SMTP(smtp_host, port, timeout=15) as s:
                    s.ehlo()
                    s.starttls(context=ctx)
                    s.ehlo()
                    s.login(smtp_user, smtp_pass)
                    s.send_message(msg)
            return f"smtp:{port}"
        except smtplib.SMTPAuthenticationError as exc:
            log.error("SMTP kimlik doğrulama hatası (%s:%s): %s", smtp_host, port, exc)
            raise MailError(f"SMTP auth failed: {exc}") from exc
        except (smtplib.SMTPException, OSError) as exc:
            log.warning("SMTP gönderim denemesi başarısız (%s:%s): %s", smtp_host, port, exc)
            last_err = exc
    log.error("SMTP e-posta gönderilemedi: %s", last_err)
    raise MailError(str(last_err)) from last_err


def send_mail(to: str, subject: str, text: str, html: str | None = None) -> dict[str, str]:
    clean_to = _clean_env(to)
    if not clean_to or "@" not in clean_to:
        err_msg = "Recipient email address is missing or invalid"
        _MAIL_STATE["last_error"] = err_msg
        _MAIL_STATE["last_error_at"] = time.time()
        raise MailError(err_msg)

    providers = configured_providers()
    if not providers:
        err_msg = "Mail provider is not configured (set RESEND_API_KEY, BREVO_API_KEY, or SMTP_USER/SMTP_PASS)"
        _MAIL_STATE["last_error"] = err_msg
        _MAIL_STATE["last_error_at"] = time.time()
        raise MailError(err_msg)

    errors: list[str] = []
    for idx, provider in enumerate(providers):
        try:
            if provider == "resend":
                msg_id = _send_via_resend(clean_to, subject, text, html)
            elif provider == "brevo":
                msg_id = _send_via_brevo(clean_to, subject, text, html)
            elif provider == "smtp":
                msg_id = _send_via_smtp(clean_to, subject, text, html)
            else:
                continue
            _MAIL_STATE["last_ok_at"] = time.time()
            _MAIL_STATE["last_provider"] = provider
            _MAIL_STATE["last_message_id"] = msg_id
            _MAIL_STATE["last_error"] = ""
            log.info("E-posta gönderildi (%s -> %s, id=%s)", provider, mask_email(clean_to), msg_id or "-")
            return {"provider": provider, "message_id": msg_id}
        except MailError as exc:
            errors.append(f"{provider}: {exc}")
            if idx + 1 < len(providers):
                log.warning(
                    "E-posta sağlayıcısı başarısız (%s -> %s), yedek sağlayıcı (%s) deneniyor...",
                    provider,
                    exc,
                    providers[idx + 1],
                )

    combined = " | ".join(errors)
    _MAIL_STATE["last_error"] = combined[:400]
    _MAIL_STATE["last_error_at"] = time.time()
    raise MailError(combined)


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
    if not _clean_env(config.ADMIN_CODE_EMAIL):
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
    if not _clean_env(config.ADMIN_CODE_EMAIL):
        raise MailError("ADMIN_CODE_EMAIL is not configured")
    send_mail(config.ADMIN_CODE_EMAIL, subject, text, html)


def mask_email(email: str) -> str:
    try:
        name, domain = email.split("@", 1)
    except ValueError:
        return "***"
    visible = name[:2] if len(name) > 3 else name[:1]
    return f"{visible}{'*' * max(3, len(name) - len(visible))}@{domain}"
