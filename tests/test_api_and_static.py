"""
Stage-2 Black-Box Static, Translation Parity, and Backend API Acceptance Tests
for Yagty Saher (c:\\Users\\User\\Desktop\\Anti_Lyustra).

Runs cleanly with either `python -m pytest tests/` or
`python -m unittest discover -s tests -v`.
"""

from __future__ import annotations

import json
import py_compile
import re
import subprocess
import sys
import unittest
from pathlib import Path

from fastapi.testclient import TestClient

REPO_ROOT = Path(__file__).resolve().parent.parent
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

import server  # noqa: E402


def _load_translations_via_node() -> dict:
    """Evaluate js/translations.js in an isolated Node vm context and return YAGTY_DATA."""
    script = r"""
const fs = require('fs');
const vm = require('vm');
const code = fs.readFileSync(process.argv[1], 'utf8');
const sandbox = { window: {} };
vm.runInNewContext(code, sandbox, { filename: 'translations.js' });
process.stdout.write(JSON.stringify(sandbox.window.YAGTY_DATA));
"""
    proc = subprocess.run(
        ["node", "-e", script, str(REPO_ROOT / "js" / "translations.js")],
        capture_output=True,
        text=True,
        encoding="utf-8",
        check=True,
    )
    return json.loads(proc.stdout)


def _flatten_keys(obj: dict, prefix: str = "") -> dict[str, object]:
    out: dict[str, object] = {}
    for k, v in obj.items():
        path = f"{prefix}.{k}" if prefix else str(k)
        if isinstance(v, dict):
            out.update(_flatten_keys(v, path))
        else:
            out[path] = v
    return out


class TestSyntaxAndCompilation(unittest.TestCase):
    """Python compile checks and Node JS syntax checks."""

    def test_python_files_compile(self) -> None:
        py_files = [
            REPO_ROOT / "server.py",
            REPO_ROOT / "backend" / "api.py",
            REPO_ROOT / "backend" / "mailer.py",
            REPO_ROOT / "backend" / "db.py",
        ]
        for path in py_files:
            with self.subTest(file=str(path)):
                self.assertTrue(path.is_file(), f"Missing file: {path}")
                py_compile.compile(str(path), doraise=True)

    def test_js_files_syntax(self) -> None:
        js_files = [
            REPO_ROOT / "js" / "translations.js",
            REPO_ROOT / "js" / "showroom-postfx.js",
            REPO_ROOT / "js" / "main.js",
            REPO_ROOT / "js" / "admin-panel.js",
        ]
        for path in js_files:
            with self.subTest(file=str(path)):
                self.assertTrue(path.is_file(), f"Missing file: {path}")
                proc = subprocess.run(
                    ["node", "--check", str(path)],
                    capture_output=True,
                    text=True,
                    encoding="utf-8",
                )
                self.assertEqual(
                    proc.returncode,
                    0,
                    f"node --check failed for {path.name}:\n{proc.stderr}",
                )


class TestTranslationsParityAndCopy(unittest.TestCase):
    """R2/R3: 100% key parity across tm/ru/en, dead-key removal, and clean policy copy."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.data = _load_translations_via_node()
        cls.translations = cls.data["TRANSLATIONS"]
        cls.category_labels = cls.data["CATEGORY_LABELS"]
        cls.products = cls.data["PRODUCTS"]

    def test_langs_exist_and_have_exact_key_parity(self) -> None:
        self.assertEqual(set(self.translations.keys()), {"tm", "ru", "en"})
        flat = {lang: _flatten_keys(self.translations[lang]) for lang in ("tm", "ru", "en")}
        tm_keys = set(flat["tm"].keys())
        ru_keys = set(flat["ru"].keys())
        en_keys = set(flat["en"].keys())

        self.assertEqual(tm_keys - ru_keys, set(), f"Missing in ru: {sorted(tm_keys - ru_keys)}")
        self.assertEqual(ru_keys - tm_keys, set(), f"Extra in ru: {sorted(ru_keys - tm_keys)}")
        self.assertEqual(tm_keys - en_keys, set(), f"Missing in en: {sorted(tm_keys - en_keys)}")
        self.assertEqual(en_keys - tm_keys, set(), f"Extra in en: {sorted(en_keys - tm_keys)}")

        for lang, entries in flat.items():
            for key, val in entries.items():
                self.assertIsInstance(val, str, f"{lang}.{key} is not a string")
                self.assertTrue(val.strip(), f"{lang}.{key} is empty")

    def test_removed_booking_and_dead_keys_absent(self) -> None:
        forbidden_exact = [
            "nav.concierge",
            "catalog.customOrderCta",
            "video.visitCta",
            "maison.bookVisitBtn",
            "footer.callbackBtn",
            "favorites.callbackBundle",
            "modal.requestCallback",
            "hero.ctaCallback",
        ]
        for lang in ("tm", "ru", "en"):
            flat = _flatten_keys(self.translations[lang])
            self.assertNotIn("inquiry", self.translations[lang], f"{lang}.inquiry must be removed")
            for key in forbidden_exact:
                self.assertNotIn(key, flat, f"{lang}.{key} must be removed")
            room_keys = [k for k in flat if k.startswith("catalog.room")]
            self.assertEqual(room_keys, [], f"{lang} still has catalog.room* keys: {room_keys}")

    def test_required_r2_copy_values(self) -> None:
        self.assertEqual(
            self.translations["tm"]["calculator"]["title"],
            "Otag Ölçegi & Lýustra Hasaplaýjy",
        )
        self.assertEqual(self.translations["tm"]["calculator"]["resetBtn"], "Filteri aýyr")
        self.assertEqual(self.translations["ru"]["calculator"]["resetBtn"], "Сбросить фильтр")
        self.assertEqual(self.translations["en"]["calculator"]["resetBtn"], "Clear Filter")

        self.assertEqual(self.translations["tm"]["footer"]["contactBtn"], "Habarlaşmak")
        self.assertEqual(self.translations["ru"]["footer"]["contactBtn"], "Связаться с нами")
        self.assertEqual(self.translations["en"]["footer"]["contactBtn"], "Contact Us")

    def test_privacy_policy_has_no_booking_or_sizing_form_copy(self) -> None:
        forbidden_patterns = [
            r"arzasynda",
            r"ölçeg arza",
            r"форме заявки",
            r"обратного звонка",
            r"callback or sizing",
            r"sizing form",
            r"booking form",
        ]
        for lang in ("tm", "ru", "en"):
            body = self.translations[lang]["policy"]["privacyBody"]
            for pat in forbidden_patterns:
                self.assertIsNone(
                    re.search(pat, body, re.IGNORECASE),
                    f"{lang}.policy.privacyBody still mentions deleted form/booking ({pat}): {body}",
                )

    def test_category_labels_and_products_localized(self) -> None:
        for cat_key, labels in self.category_labels.items():
            for lang in ("tm", "ru", "en"):
                self.assertTrue(labels.get(lang), f"CATEGORY_LABELS[{cat_key}].{lang} missing")
        self.assertGreaterEqual(len(self.products), 1)
        for prod in self.products:
            for field in ("name", "material", "desc"):
                for lang in ("tm", "ru", "en"):
                    self.assertTrue(
                        prod.get(field, {}).get(lang),
                        f"Product {prod.get('id')} missing {field}.{lang}",
                    )


class TestBackendAPIAndInquiryRetirement(unittest.TestCase):
    """Verify public/admin API health, retired inquiry routes, and admin panel cleanup."""

    @classmethod
    def setUpClass(cls) -> None:
        cls._client_cm = TestClient(server.app)
        cls.client = cls._client_cm.__enter__()

    @classmethod
    def tearDownClass(cls) -> None:
        cls._client_cm.__exit__(None, None, None)

    def test_core_public_endpoints_succeed(self) -> None:
        health = self.client.get("/api/health")
        self.assertEqual(health.status_code, 200)
        self.assertEqual(health.json(), {"ok": True})

        catalog = self.client.get("/api/catalog")
        self.assertEqual(catalog.status_code, 200)
        cat_data = catalog.json()
        self.assertIn("products", cat_data)
        self.assertIsInstance(cat_data["products"], list)
        self.assertGreaterEqual(len(cat_data["products"]), 1)

        settings = self.client.get("/api/settings")
        self.assertEqual(settings.status_code, 200)
        set_data = settings.json()
        self.assertIn("settings", set_data)
        self.assertIsInstance(set_data["settings"], dict)

    def test_inquiry_endpoints_retired(self) -> None:
        route_paths = {getattr(r, "path", "") for r in server.app.routes}
        inquiry_paths = [p for p in route_paths if "inquir" in p.lower()]
        self.assertEqual(inquiry_paths, [], f"Inquiry routes still registered: {inquiry_paths}")

        post_pub = self.client.post(
            "/api/inquiries",
            json={"name": "Test", "phone": "+99363000000", "kind": "callback"},
        )
        self.assertIn(post_pub.status_code, (404, 405))

        get_admin = self.client.get("/api/admin/inquiries")
        self.assertIn(get_admin.status_code, (404, 405))

        patch_admin = self.client.patch("/api/admin/inquiries/1", json={"status": "done"})
        self.assertIn(patch_admin.status_code, (404, 405))

        del_admin = self.client.delete("/api/admin/inquiries/1")
        self.assertIn(del_admin.status_code, (404, 405))

    def test_session_payload_and_admin_panel_have_no_inquiry_references(self) -> None:
        sess = self.client.get("/api/admin/session")
        self.assertEqual(sess.status_code, 200)
        self.assertNotIn("new_inquiries_count", sess.json())

        api_src = (REPO_ROOT / "backend" / "api.py").read_text(encoding="utf-8")
        self.assertNotIn("new_inquiries_count", api_src)
        self.assertNotIn("_INQUIRY_", api_src)

        mailer_src = (REPO_ROOT / "backend" / "mailer.py").read_text(encoding="utf-8")
        self.assertNotIn("send_inquiry_notification", mailer_src)

        admin_js = (REPO_ROOT / "js" / "admin-panel.js").read_text(encoding="utf-8")
        self.assertNotIn("tabInquiries", admin_js)
        self.assertNotIn("new_inquiries_count", admin_js)


if __name__ == "__main__":
    unittest.main(verbosity=2)
