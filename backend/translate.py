"""
Ýagty Şäher — Otomatik çeviri (translate.py)
Türkmence metni Gemini API ile Rusça ve İngilizceye çevirir.
GEMINI_API_KEY .env içinde tanımlı değilse çeviri kapalıdır.
"""

from __future__ import annotations

import json
import logging
import re

from . import config

log = logging.getLogger("ys.translate")

_client = None


class TranslateError(RuntimeError):
    pass


def is_enabled() -> bool:
    return bool(config.GEMINI_API_KEY)


def _get_client():
    global _client
    if _client is None:
        try:
            from google import genai  # type: ignore
        except ImportError as exc:
            raise TranslateError("google-genai package is not installed") from exc
        _client = genai.Client(api_key=config.GEMINI_API_KEY)
    return _client


LANG_NAMES = {"tm": "Turkmen", "ru": "Russian", "en": "English"}


def translate(text: str, source: str, targets: list[str], kind: str = "text") -> dict[str, str]:
    if not is_enabled():
        raise TranslateError("translation_disabled")
    text = (text or "").strip()
    if not text:
        return {t: "" for t in targets}
    targets = [t for t in targets if t in LANG_NAMES and t != source]
    if not targets:
        return {}

    kind_hint = {
        "name": "a short luxury chandelier product name (keep brand-like words, do not add quotes)",
        "material": "a short materials list for a chandelier (keep the '·' separators)",
        "desc": "a marketing description of a chandelier for a luxury lighting showroom",
    }.get(kind, "a short text for a luxury lighting showroom website")

    keys = ", ".join(f'"{t}"' for t in targets)
    prompt = (
        f"Translate the following {LANG_NAMES.get(source, source)} text, which is {kind_hint}, "
        f"into: {', '.join(LANG_NAMES[t] for t in targets)}.\n"
        "Keep numbers, units (W, K, sm, m²), model codes and the '·' symbol unchanged. "
        "Use natural, elegant wording. "
        f"Reply ONLY with a JSON object with keys {keys} and string values, no markdown.\n\n"
        f"TEXT:\n{text}"
    )
    try:
        client = _get_client()
        interaction = client.interactions.create(
            model=config.GEMINI_MODEL,
            input=prompt,
            store=False,
            timeout=30.0,
        )
        raw = (interaction.output_text or "").strip()
    except TranslateError:
        raise
    except Exception as exc:  # ağ / kota / anahtar hataları
        log.error("Gemini çeviri hatası: %s", exc)
        raise TranslateError("translation_failed") from exc

    match = re.search(r"\{.*\}", raw, re.S)
    if not match:
        raise TranslateError("translation_failed")
    try:
        data = json.loads(match.group(0))
    except json.JSONDecodeError as exc:
        raise TranslateError("translation_failed") from exc
    return {t: str(data.get(t, "")).strip()[:4000] for t in targets}
