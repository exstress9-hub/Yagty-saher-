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
            REPO_ROOT / "manage.py",
            REPO_ROOT / "backend" / "api.py",
            REPO_ROOT / "backend" / "config.py",
            REPO_ROOT / "backend" / "db.py",
            REPO_ROOT / "backend" / "mailer.py",
            REPO_ROOT / "backend" / "security.py",
            REPO_ROOT / "backend" / "translate.py",
        ]
        for path in py_files:
            with self.subTest(file=str(path)):
                self.assertTrue(path.is_file(), f"Missing file: {path}")
                py_compile.compile(str(path), doraise=True)

    def test_js_files_syntax(self) -> None:
        js_files = [
            REPO_ROOT / "js" / "theme-init.js",
            REPO_ROOT / "js" / "atmosphere-and-faq.js",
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


class TestProductionReadinessSecurityAndSEO(unittest.TestCase):
    """Pre-launch security, SEO, compression, range-streaming, and auth/CSRF checks."""

    @classmethod
    def setUpClass(cls) -> None:
        cls._client_cm = TestClient(server.app)
        cls.client = cls._client_cm.__enter__()

    @classmethod
    def tearDownClass(cls) -> None:
        cls._client_cm.__exit__(None, None, None)

    def test_sensitive_files_not_exposed(self) -> None:
        secret_paths = [
            "/.env",
            "/.env.example",
            "/data/app.db",
            "/data/secret.key",
            "/server.py",
            "/manage.py",
            "/backend/config.py",
            "/backend/api.py",
            "/uploads/../data/secret.key",
            "/assets/../../.env",
        ]
        for path in secret_paths:
            with self.subTest(path=path):
                res = self.client.get(path)
                self.assertEqual(res.status_code, 404, f"{path} must return 404, got {res.status_code}")

    def test_seo_routes_and_absolute_og_urls(self) -> None:
        hdrs = {"host": "yagtysaher.tm", "x-forwarded-proto": "https"}

        home = self.client.get("/", headers=hdrs)
        self.assertEqual(home.status_code, 200)
        body = home.text
        self.assertIn('<link rel="canonical" href="https://yagtysaher.tm/" />', body)
        self.assertIn('<meta property="og:url" content="https://yagtysaher.tm/" />', body)
        self.assertIn('<meta property="og:image" content="https://yagtysaher.tm/assets/images/studio-avize1-dual.jpg" />', body)
        self.assertIn('<meta name="twitter:image" content="https://yagtysaher.tm/assets/images/studio-avize1-dual.jpg" />', body)

        # Structured data must parse as valid JSON with official Schema.org type
        ld_match = re.search(r'<script type="application/ld\+json">([\s\S]*?)</script>', body)
        self.assertIsNotNone(ld_match, "Missing JSON-LD structured data")
        ld = json.loads(ld_match.group(1))
        self.assertEqual(ld["@type"], "HomeGoodsStore")
        self.assertEqual(ld["url"], "https://yagtysaher.tm/")
        self.assertEqual(ld["image"], "https://yagtysaher.tm/assets/images/studio-avize1-dual.jpg")
        self.assertIn("geo", ld)

        # Security headers including CSP and HTTPS-only HSTS
        self.assertEqual(home.headers.get("x-content-type-options"), "nosniff")
        self.assertEqual(home.headers.get("x-frame-options"), "SAMEORIGIN")
        self.assertEqual(home.headers.get("referrer-policy"), "strict-origin-when-cross-origin")
        self.assertIn("camera=()", home.headers.get("permissions-policy", ""))
        csp = home.headers.get("content-security-policy", "")
        self.assertIn("default-src 'self'", csp)
        self.assertIn("script-src 'self' 'wasm-unsafe-eval'", csp)
        script_src_match = re.search(r"script-src\s+([^;]+)", csp)
        self.assertIsNotNone(script_src_match)
        self.assertNotIn("'unsafe-inline'", script_src_match.group(1))
        # index.html must contain zero executable inline <script> blocks (JSON-LD only)
        inline_exec_scripts = re.findall(r"<script(?![^>]*\bsrc=)(?![^>]*application/ld\+json)[^>]*>", body, re.I)
        self.assertEqual(inline_exec_scripts, [], f"Found inline executable scripts: {inline_exec_scripts}")
        self.assertIn("max-age=31536000", home.headers.get("strict-transport-security", ""))

        # Plain HTTP must NOT emit HSTS
        home_http = self.client.get("/", headers={"host": "127.0.0.1:8000"})
        self.assertNotIn("strict-transport-security", home_http.headers)

        # robots.txt, sitemap.xml, favicon.ico & HEAD support
        robots = self.client.get("/robots.txt", headers=hdrs)
        self.assertEqual(robots.status_code, 200)
        self.assertIn("Disallow: /api/", robots.text)
        self.assertIn("Sitemap: https://yagtysaher.tm/sitemap.xml", robots.text)
        self.assertEqual(self.client.head("/robots.txt", headers=hdrs).status_code, 200)

        sitemap = self.client.get("/sitemap.xml", headers=hdrs)
        self.assertEqual(sitemap.status_code, 200)
        self.assertIn("<loc>https://yagtysaher.tm/</loc>", sitemap.text)
        self.assertEqual(self.client.head("/sitemap.xml", headers=hdrs).status_code, 200)

        fav = self.client.get("/favicon.ico")
        self.assertEqual(fav.status_code, 200)
        self.assertIn("svg", fav.headers.get("content-type", ""))
        self.assertEqual(self.client.head("/favicon.ico").status_code, 200)

        # 404 page includes noindex
        not_found = self.client.get("/nonexistent-page-xyz", headers={"accept": "text/html"})
        self.assertEqual(not_found.status_code, 404)
        self.assertIn('name="robots" content="noindex"', not_found.text)

    def test_selective_gzip_and_video_range_streaming(self) -> None:
        # Compressible assets (HTML, CSS, JS, GLB, WASM, JSON) should be gzipped
        for path in (
            "/",
            "/css/style.css",
            "/js/main.js",
            "/js/vendor/DRACOLoader.js",
            "/js/vendor/draco/draco_decoder.wasm",
            "/OPTIMIZED/avize1.glb",
            "/api/catalog",
        ):
            with self.subTest(path=path):
                res = self.client.get(path, headers={"Accept-Encoding": "gzip"})
                self.assertEqual(res.status_code, 200)
                self.assertEqual(res.headers.get("content-encoding"), "gzip", f"Expected gzip on {path}")
                self.assertIn("accept-encoding", res.headers.get("vary", "").lower())
                if path.endswith(".wasm"):
                    self.assertIn("application/wasm", res.headers.get("content-type", ""))

        # Already-compressed media & 206 video Range requests must NOT be gzipped
        jpg = self.client.get("/assets/images/studio-avize1-dual.jpg", headers={"Accept-Encoding": "gzip"})
        self.assertEqual(jpg.status_code, 200)
        self.assertNotEqual(jpg.headers.get("content-encoding"), "gzip")

        mp4_range = self.client.get(
            "/assets/videos/showroom.mp4",
            headers={"Range": "bytes=0-1023", "Accept-Encoding": "gzip"},
        )
        self.assertEqual(mp4_range.status_code, 206)
        self.assertNotEqual(mp4_range.headers.get("content-encoding"), "gzip")
        self.assertEqual(len(mp4_range.content), 1024)

    def test_admin_auth_and_csrf_guards(self) -> None:
        # Unauthenticated admin reads must return 401
        for path in ("/api/admin/products", "/api/admin/settings", "/api/admin/slots", "/api/admin/audit"):
            with self.subTest(unauth=path):
                res = self.client.get(path)
                self.assertEqual(res.status_code, 401)

        # Missing CSRF header must return 403
        no_csrf = self.client.post("/api/admin/login", json={"username": "x", "password": "y"})
        self.assertEqual(no_csrf.status_code, 403)

        # Cross-origin POST must return 403 even with CSRF header
        cross_origin = self.client.post(
            "/api/admin/login",
            json={"username": "x", "password": "y"},
            headers={"X-YS-Request": "1", "Origin": "https://evil.example", "Host": "yagtysaher.tm"},
        )
        self.assertEqual(cross_origin.status_code, 403)

        # Mass-assignment ("role": "director") must be rejected with 422
        role_inject = self.client.post(
            "/api/admin/request-slot",
            json={"username": "testuser9", "display_name": "Test", "password": "Password1234", "role": "director"},
            headers={"X-YS-Request": "1"},
        )
        self.assertEqual(role_inject.status_code, 422)

        # HTML/XSS characters in display_name must be rejected with 400 invalid_display_name
        xss_name = self.client.post(
            "/api/admin/request-slot",
            json={"username": "testuser9", "display_name": "<script>alert(1)</script>", "password": "Password1234"},
            headers={"X-YS-Request": "1"},
        )
        self.assertEqual(xss_name.status_code, 400)
        self.assertEqual(xss_name.json().get("detail", {}).get("error"), "invalid_display_name")


class TestMailerProviders(unittest.TestCase):
    """Verify Resend/Brevo HTTPS API priority, headers, error wrapping, and fallback behavior."""

    def test_resend_priority_and_request_shape(self) -> None:
        from unittest import mock
        from backend import config as cfg, mailer

        captured: dict[str, object] = {}

        class _FakeResp:
            def __enter__(self):
                return self

            def __exit__(self, *exc):
                return False

            def read(self) -> bytes:
                return b'{"id":"email_123"}'

        def _fake_urlopen(req, context=None, timeout=None):
            captured["url"] = req.full_url
            captured["headers"] = {k.lower(): v for k, v in req.header_items()}
            captured["body"] = json.loads(req.data.decode("utf-8"))
            captured["timeout"] = timeout
            return _FakeResp()

        with (
            mock.patch.object(cfg, "MAIL_PROVIDER", "auto"),
            mock.patch.object(cfg, "RESEND_API_KEY", "re_test_key"),
            mock.patch.object(cfg, "RESEND_FROM", "Yagty Saher <onboarding@resend.dev>"),
            mock.patch.object(cfg, "BREVO_API_KEY", ""),
            mock.patch.object(cfg, "SMTP_USER", "user@gmail.com"),
            mock.patch.object(cfg, "SMTP_PASS", "app-pass"),
            mock.patch.object(cfg, "ADMIN_CODE_EMAIL", "owner@gmail.com"),
            mock.patch.object(cfg, "DEV_PRINT_CODES", False),
            mock.patch("urllib.request.urlopen", side_effect=_fake_urlopen),
        ):
            self.assertEqual(mailer.active_provider(), "resend")
            self.assertTrue(mailer.is_configured())
            mailer.send_login_code("123456", "Mudir", "director", "127.0.0.1", "Chrome", 10)

        self.assertEqual(captured["url"], "https://api.resend.com/emails")
        headers = captured["headers"]
        self.assertIsInstance(headers, dict)
        self.assertEqual(headers["authorization"], "Bearer re_test_key")
        self.assertEqual(headers["content-type"], "application/json")
        self.assertTrue(headers.get("user-agent", "").startswith("YagtySaher"))
        body = captured["body"]
        self.assertIsInstance(body, dict)
        self.assertEqual(body["to"], ["owner@gmail.com"])
        self.assertEqual(body["from"], "Yagty Saher <onboarding@resend.dev>")
        self.assertIn("123456", body["subject"])
        self.assertIn("123456", body["html"])

    def test_resend_http_error_raises_mail_error(self) -> None:
        import io
        import urllib.error
        from unittest import mock
        from backend import config as cfg, mailer

        err = urllib.error.HTTPError(
            "https://api.resend.com/emails",
            403,
            "Forbidden",
            {},
            io.BytesIO(b'{"message":"forbidden"}'),
        )
        with (
            mock.patch.object(cfg, "MAIL_PROVIDER", "auto"),
            mock.patch.object(cfg, "RESEND_API_KEY", "re_bad"),
            mock.patch.object(cfg, "RESEND_FROM", "Yagty Saher <onboarding@resend.dev>"),
            mock.patch("urllib.request.urlopen", side_effect=err),
        ):
            with self.assertRaises(mailer.MailError) as ctx:
                mailer.send_mail("owner@gmail.com", "Test", "Body")
            self.assertIn("403", str(ctx.exception))


class TestNewBadge24HourExpiry(unittest.TestCase):
    """Verify newly added products show the NEW badge and expire cleanly after 24 hours."""

    def test_product_row_to_dict_24h_boundary(self) -> None:
        from backend import db

        created = 1_700_000_000.0
        row = {
            "id": "ys-testnew",
            "sort_order": -10,
            "in_stock": 1,
            "data": json.dumps({"sku": "9999", "name": {"tm": "Test"}}),
            "created_at": created,
        }
        fresh = db.product_row_to_dict(row, now=created + 60)
        self.assertTrue(fresh["is_new"])
        self.assertEqual(fresh["created_at"], created)
        self.assertEqual(fresh["new_until"], created + 24 * 3600)

        just_before = db.product_row_to_dict(row, now=created + 24 * 3600 - 1)
        self.assertTrue(just_before["is_new"])

        at_expiry = db.product_row_to_dict(row, now=created + 24 * 3600)
        self.assertFalse(at_expiry["is_new"])

        after_expiry = db.product_row_to_dict(row, now=created + 24 * 3600 + 3600)
        self.assertFalse(after_expiry["is_new"])

    def test_public_catalog_includes_new_badge_fields_and_server_time(self) -> None:
        with TestClient(server.app) as client:
            res = client.get("/api/catalog")
            self.assertEqual(res.status_code, 200)
            payload = res.json()
            self.assertIn("server_time", payload)
            self.assertIsInstance(payload["server_time"], (int, float))
            products = payload["products"]
            self.assertGreaterEqual(len(products), 1)
            for p in products:
                self.assertIn("is_new", p)
                self.assertIn("new_until", p)
                self.assertIn("created_at", p)
                self.assertIsInstance(p["is_new"], bool)


if __name__ == "__main__":
    unittest.main(verbosity=2)
