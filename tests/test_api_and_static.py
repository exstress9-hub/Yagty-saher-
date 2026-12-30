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
            mock.patch.object(cfg, "BREVO_API_KEY", ""),
            mock.patch.object(cfg, "SMTP_USER", ""),
            mock.patch.object(cfg, "SMTP_PASS", ""),
            mock.patch("urllib.request.urlopen", side_effect=err),
        ):
            with self.assertRaises(mailer.MailError) as ctx:
                mailer.send_mail("owner@gmail.com", "Test", "Body")
            self.assertIn("403", str(ctx.exception))

    def test_auto_failover_from_resend_to_smtp_and_strips_app_password_spaces(self) -> None:
        import io
        import urllib.error
        from unittest import mock
        from backend import config as cfg, mailer

        err = urllib.error.HTTPError(
            "https://api.resend.com/emails",
            403,
            "Forbidden",
            {},
            io.BytesIO(b'{"message":"domain_not_verified"}'),
        )
        smtp_calls: list[tuple[str, str]] = []

        class _FakeSMTP:
            def __init__(self, host, port, context=None, timeout=None):
                self.host = host
                self.port = port

            def __enter__(self):
                return self

            def __exit__(self, *exc):
                return False

            def login(self, user, pw):
                smtp_calls.append((user, pw))

            def send_message(self, msg):
                smtp_calls.append(("sent", msg["To"]))

        with (
            mock.patch.object(cfg, "MAIL_PROVIDER", "auto"),
            mock.patch.object(cfg, "RESEND_API_KEY", "re_bad"),
            mock.patch.object(cfg, "BREVO_API_KEY", ""),
            mock.patch.object(cfg, "SMTP_HOST", "smtp.gmail.com"),
            mock.patch.object(cfg, "SMTP_PORT", 465),
            mock.patch.object(cfg, "SMTP_USER", "owner@gmail.com"),
            mock.patch.object(cfg, "SMTP_PASS", "abcd efgh ijkl mnop"),
            mock.patch("urllib.request.urlopen", side_effect=err),
            mock.patch("smtplib.SMTP_SSL", side_effect=_FakeSMTP),
        ):
            res = mailer.send_mail("owner@gmail.com", "Test", "Body")
            self.assertEqual(res["provider"], "smtp")
            self.assertIn(("owner@gmail.com", "abcdefghijklmnop"), smtp_calls)
            self.assertIn(("sent", "owner@gmail.com"), smtp_calls)

    def test_smtp_port_465_falls_back_to_587_starttls(self) -> None:
        from unittest import mock
        from backend import config as cfg, mailer

        used_ports: list[int] = []

        class _FakeStartTLS:
            def __init__(self, host, port, timeout=None):
                used_ports.append(port)

            def __enter__(self):
                return self

            def __exit__(self, *exc):
                return False

            def ehlo(self):
                pass

            def starttls(self, context=None):
                pass

            def login(self, user, pw):
                pass

            def send_message(self, msg):
                pass

        with (
            mock.patch.object(cfg, "MAIL_PROVIDER", "smtp"),
            mock.patch.object(cfg, "SMTP_HOST", "smtp.gmail.com"),
            mock.patch.object(cfg, "SMTP_PORT", 465),
            mock.patch.object(cfg, "SMTP_USER", "owner@gmail.com"),
            mock.patch.object(cfg, "SMTP_PASS", "abcd efgh ijkl mnop"),
            mock.patch("smtplib.SMTP_SSL", side_effect=OSError("port 465 blocked")),
            mock.patch("smtplib.SMTP", side_effect=_FakeStartTLS),
        ):
            res = mailer.send_mail("owner@gmail.com", "Test", "Body")
            self.assertEqual(res["provider"], "smtp")
            self.assertEqual(res["message_id"], "smtp:587")
            self.assertEqual(used_ports, [587])

    def test_admin_test_mail_endpoint_director_only(self) -> None:
        from unittest import mock
        from backend import api as api_mod, config as cfg, mailer

        fake_director = {"id": 1, "username": "director", "display_name": "Mudir", "role": "director", "slot_number": None}
        server.app.dependency_overrides[api_mod.director_only] = lambda: fake_director
        try:
            with (
                mock.patch.object(cfg, "ADMIN_CODE_EMAIL", "owner@gmail.com"),
                mock.patch.object(mailer, "send_mail", return_value={"provider": "resend", "message_id": "re_ok_1"}),
                TestClient(server.app) as client,
            ):
                r = client.post("/api/admin/test-mail", json={})
                self.assertEqual(r.status_code, 200, r.text)
                body = r.json()
                self.assertTrue(body["ok"])
                self.assertEqual(body["provider"], "resend")
                self.assertEqual(body["message_id"], "re_ok_1")
                self.assertIn("diagnostics", body)
        finally:
            server.app.dependency_overrides.pop(api_mod.director_only, None)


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


class TestSaleDiscountBalancer(unittest.TestCase):
    """Verify discount %, Steam price balancing, rounding, restore, and bulk sale endpoints."""

    def test_apply_sale_helper_single_change_and_restore(self) -> None:
        from backend import api as api_mod

        pdata = {"price": "19 400 TMT", "old_price": "", "on_sale": False}

        # Apply 20% with 100 TMT rounding: 19400 * 0.8 = 15520 -> 15 500 TMT
        api_mod._apply_sale_to_product_data(pdata, on_sale=True, discount_percent=20, round_step=100)
        self.assertTrue(pdata["on_sale"])
        self.assertEqual(pdata["old_price"], "19 400 TMT")
        self.assertEqual(pdata["price"], "15 500 TMT")
        self.assertEqual(pdata["discount_percent"], 20)

        # Change from 20% to 30% -> MUST calculate from old_price (19 400), NOT compound on 15 500!
        # 19400 * 0.7 = 13580 -> 13 600 TMT
        api_mod._apply_sale_to_product_data(pdata, on_sale=True, discount_percent=30, round_step=100)
        self.assertTrue(pdata["on_sale"])
        self.assertEqual(pdata["old_price"], "19 400 TMT")
        self.assertEqual(pdata["price"], "13 600 TMT")
        self.assertEqual(pdata["discount_percent"], 30)

        # Turn sale OFF -> restores original price cleanly
        api_mod._apply_sale_to_product_data(pdata, on_sale=False, restore_price=True)
        self.assertFalse(pdata["on_sale"])
        self.assertEqual(pdata["price"], "19 400 TMT")
        self.assertEqual(pdata["old_price"], "")
        self.assertEqual(pdata["discount_percent"], 0)

    def test_sale_and_bulk_sale_endpoints_with_isolated_db(self) -> None:
        import tempfile
        from unittest import mock
        from backend import api as api_mod, db

        fake_user = {"id": 1, "username": "director", "display_name": "Mudir", "role": "director", "slot_number": None}
        with tempfile.TemporaryDirectory() as tmpdir:
            tmp_db = Path(tmpdir) / "test_sale.db"
            with mock.patch.object(db, "DB_PATH", tmp_db):
                db.init_db()
                db.seed_products_if_empty()
                server.app.dependency_overrides[api_mod.current_user] = lambda: fake_user
                try:
                    with TestClient(server.app) as client:
                        prods = client.get("/api/admin/products").json()["products"]
                        self.assertGreaterEqual(len(prods), 2)
                        p1, p2 = prods[0], prods[1]
                        p1_orig = p1["price"]
                        p2_orig = p2["price"]

                        # Single product sale with explicit % and 50 TMT rounding
                        r1 = client.patch(
                            f"/api/admin/products/{p1['id']}/sale",
                            json={"on_sale": True, "discount_percent": 25, "round_step": 50},
                        )
                        self.assertEqual(r1.status_code, 200, r1.text)
                        u1 = r1.json()["product"]
                        self.assertTrue(u1["on_sale"])
                        self.assertEqual(u1["old_price"], p1_orig)
                        self.assertEqual(u1["discount_percent"], 25)
                        self.assertLess(api_mod._parse_price_amount(u1["price"]), api_mod._parse_price_amount(p1_orig))

                        # Bulk sale apply across 2 products
                        r_bulk = client.post(
                            "/api/admin/products/sale-bulk",
                            json={"product_ids": [p1["id"], p2["id"]], "on_sale": True, "discount_percent": 15, "round_step": 100},
                        )
                        self.assertEqual(r_bulk.status_code, 200, r_bulk.text)
                        bulk_payload = r_bulk.json()
                        self.assertEqual(bulk_payload["updated_count"], 2)
                        by_id = {x["id"]: x for x in bulk_payload["products"]}
                        self.assertEqual(by_id[p1["id"]]["old_price"], p1_orig)
                        self.assertEqual(by_id[p2["id"]]["old_price"], p2_orig)
                        self.assertTrue(by_id[p2["id"]]["on_sale"])

                        # Bulk sale remove restores both original prices
                        r_off = client.post(
                            "/api/admin/products/sale-bulk",
                            json={"product_ids": [p1["id"], p2["id"]], "on_sale": False, "restore_price": True},
                        )
                        self.assertEqual(r_off.status_code, 200, r_off.text)
                        by_id_off = {x["id"]: x for x in r_off.json()["products"]}
                        self.assertFalse(by_id_off[p1["id"]]["on_sale"])
                        self.assertEqual(by_id_off[p1["id"]]["price"], p1_orig)
                        self.assertEqual(by_id_off[p1["id"]]["old_price"], "")
                        self.assertEqual(by_id_off[p2["id"]]["price"], p2_orig)
                finally:
                    server.app.dependency_overrides.pop(api_mod.current_user, None)


class TestLedOnlyWarrantyPolicy(unittest.TestCase):
    """Verify 1-year LED warranty appears ONLY on built-in LED chandeliers, never on bulb/socket models."""

    def test_builtin_led_classification_and_sanitization(self) -> None:
        from backend import db

        led_product = {
            "sku": "1234",
            "power": "336W LED",
            "name": {"tm": "Red Cube LED Lyustra", "ru": "Red Cube LED Lyustra", "en": "Red Cube LED Lyustra"},
            "warranty": {"tm": "", "ru": "", "en": ""},
        }
        bulb_e14 = {
            "sku": "748",
            "power": "23×E14",
            "name": {"tm": "Red Cube Crystal Lyustra", "ru": "Red Cube Crystal Lyustra", "en": "Red Cube Crystal Lyustra"},
            "warranty": dict(db.DEFAULT_LED_WARRANTY),
        }
        bulb_g4_with_watt = {
            "sku": "1644",
            "power": "60W · 12×G4",
            "name": {"tm": "Red Cube Lyustra", "ru": "Red Cube Lyustra", "en": "Red Cube Lyustra"},
            "warranty": dict(db.DEFAULT_LED_WARRANTY),
        }
        bulb_e27_mislabeled = {
            "sku": "1229",
            "power": "8×E27",
            "name": {"tm": "Red Cube LED Lyustra", "ru": "Red Cube LED Lyustra", "en": "Red Cube LED Lyustra"},
            "warranty": dict(db.DEFAULT_LED_WARRANTY),
        }
        bulb_gu10 = {
            "sku": "9001",
            "power": "6×GU10",
            "name": {"tm": "Spot Lyustra", "ru": "Spot Lyustra", "en": "Spot Lyustra"},
            "warranty": dict(db.DEFAULT_LED_WARRANTY),
        }

        self.assertTrue(db.is_builtin_led_product(led_product))
        self.assertFalse(db.is_builtin_led_product(bulb_e14))
        self.assertFalse(db.is_builtin_led_product(bulb_g4_with_watt))
        self.assertFalse(db.is_builtin_led_product(bulb_e27_mislabeled))
        self.assertFalse(db.is_builtin_led_product(bulb_gu10))

        self.assertTrue(db.sanitize_product_warranty(led_product))
        self.assertEqual(led_product["warranty"], db.DEFAULT_LED_WARRANTY)

        for bp in (bulb_e14, bulb_g4_with_watt, bulb_e27_mislabeled, bulb_gu10):
            self.assertTrue(db.sanitize_product_warranty(bp))
            self.assertEqual(bp["warranty"], {"tm": "", "ru": "", "en": ""})

    def test_modal_trust_warranty_hidden_by_default_and_live_catalog_clean(self) -> None:
        from backend import db

        html = (REPO_ROOT / "index.html").read_text(encoding="utf-8")
        self.assertIn('id="modalTrustWarranty" hidden', html)

        with TestClient(server.app) as client:
            res = client.get("/api/catalog")
            self.assertEqual(res.status_code, 200)
            products = res.json()["products"]
            self.assertGreaterEqual(len(products), 1)
            led_count = 0
            bulb_count = 0
            for p in products:
                w = p.get("warranty") or {}
                joined = " ".join(str(w.get(k) or "").strip() for k in ("tm", "ru", "en")).strip()
                if db.is_builtin_led_product(p):
                    led_count += 1
                    self.assertTrue(joined, f"Built-in LED product {p.get('sku')} missing LED warranty")
                else:
                    bulb_count += 1
                    self.assertEqual(
                        joined,
                        "",
                        f"Bulb product {p.get('sku')} ({p.get('power')}) must NOT have LED warranty: {w}",
                    )
            self.assertGreater(led_count, 0)
            self.assertGreater(bulb_count, 0)

    def test_all_product_names_are_digit_free(self) -> None:
        with TestClient(server.app) as client:
            res = client.get("/api/catalog")
            self.assertEqual(res.status_code, 200)
            products = res.json()["products"]
            self.assertGreaterEqual(len(products), 1)
            for p in products:
                name_obj = p.get("name") or {}
                for lang in ("tm", "ru", "en"):
                    val = str(name_obj.get(lang) or "").strip()
                    self.assertTrue(val, f"Empty {lang} name for SKU {p.get('sku')}")
                    self.assertIsNone(
                        re.search(r"\d", val),
                        f"Digit found in {lang} name for SKU {p.get('sku')}: {val!r}",
                    )


class TestModel3dRemovalAndAdminControls(unittest.TestCase):
    """Verify models 9/10/11 are completely removed and Admin 3D replace/delete controls work cleanly."""

    def test_removed_models_9_10_11_absent_from_static_seeds_assets_and_api(self) -> None:
        from backend import api as api_mod

        self.assertEqual(api_mod.VALID_BUILTIN_MODELS, ("1", "2", "4", "7", "8"))

        html = (REPO_ROOT / "index.html").read_text(encoding="utf-8")
        for mid in ("9", "10", "11"):
            self.assertNotIn(f'data-model="{mid}"', html)
            self.assertFalse((REPO_ROOT / "OPTIMIZED" / f"avize{mid}.glb").exists())
            self.assertFalse((REPO_ROOT / "OPTIMIZED" / f"avize{mid}.glb.js").exists())
            for tone in ("cool", "dual", "warm"):
                self.assertFalse((REPO_ROOT / "assets" / "images" / f"studio-avize{mid}-{tone}.jpg").exists())

        seed_prods = json.loads((REPO_ROOT / "backend" / "seed_products.json").read_text(encoding="utf-8"))
        seed_ids = {p["id"] for p in seed_prods}
        for removed_id in ("ys-09", "ys-10", "ys-11"):
            self.assertNotIn(removed_id, seed_ids)

        tr_data = _load_translations_via_node()
        tr_ids = {p["id"] for p in tr_data["PRODUCTS"]}
        for removed_id in ("ys-09", "ys-10", "ys-11"):
            self.assertNotIn(removed_id, tr_ids)
        for lang in ("tm", "ru", "en"):
            sr = tr_data["TRANSLATIONS"][lang]["showroom"]
            for k in ("model9", "model10", "model11", "spec9", "spec10", "spec11"):
                self.assertNotIn(k, sr)

        admin_js = (REPO_ROOT / "js" / "admin-panel.js").read_text(encoding="utf-8")
        for k in ("modelBuilt9", "modelBuilt10", "modelBuilt11"):
            self.assertNotIn(k, admin_js)
        for marker in ("data-adm-row-3d", "data-adm-del-3d", "data-adm-clear-glb", "data-adm-restore-glb"):
            self.assertIn(marker, admin_js)

        with TestClient(server.app) as client:
            res = client.get("/api/catalog")
            self.assertEqual(res.status_code, 200)
            for p in res.json()["products"]:
                self.assertNotIn(p.get("id"), ("ys-08", "ys-09", "ys-10", "ys-11"))
                self.assertNotIn(str(p.get("model3d") or ""), ("3", "9", "10", "11"))

    def test_admin_model3d_replace_and_delete_endpoint_with_isolated_db(self) -> None:
        import struct
        import tempfile
        from unittest import mock
        from backend import api as api_mod, config, db

        fake_user = {"id": 1, "username": "director", "display_name": "Mudir", "role": "director", "slot_number": None}
        # Minimal valid 20-byte GLB header (magic "glTF", version 2, length 20)
        dummy_glb_a = b"glTF" + struct.pack("<II", 2, 20) + b"\x00" * 8
        dummy_glb_b = b"glTF" + struct.pack("<II", 2, 24) + b"\x00" * 12

        with tempfile.TemporaryDirectory() as tmpdir:
            tmp_root = Path(tmpdir)
            tmp_db = tmp_root / "test_model3d.db"
            tmp_uploads = tmp_root / "uploads"
            with mock.patch.object(db, "DB_PATH", tmp_db), mock.patch.object(config, "UPLOAD_DIR", tmp_uploads):
                db.init_db()
                db.seed_products_if_empty()
                server.app.dependency_overrides[api_mod.current_user] = lambda: fake_user
                try:
                    with TestClient(server.app) as client:
                        prods = client.get("/api/admin/products").json()["products"]
                        target = next((p for p in prods if p.get("glbPath") or p.get("model3d")), prods[0])
                        pid = target["id"]

                        # Reject removed built-in models 9, 10, 11
                        for bad in ("9", "10", "11"):
                            r_bad = client.patch(f"/api/admin/products/{pid}/model3d", json={"model3d": bad})
                            self.assertEqual(r_bad.status_code, 400)

                        # Upload GLB #1 and attach to product
                        up1 = client.post(
                            "/api/admin/upload/model",
                            files={"file": ("first.glb", dummy_glb_a, "model/gltf-binary")},
                        )
                        self.assertEqual(up1.status_code, 200, up1.text)
                        glb1_url = up1.json()["url"]
                        glb1_file = tmp_uploads / "models" / Path(glb1_url).name
                        self.assertTrue(glb1_file.is_file())

                        r_set1 = client.patch(
                            f"/api/admin/products/{pid}/model3d",
                            json={"model3d": None, "glbPath": glb1_url},
                        )
                        self.assertEqual(r_set1.status_code, 200, r_set1.text)
                        self.assertEqual(r_set1.json()["product"]["glbPath"], glb1_url)
                        self.assertIsNone(r_set1.json()["product"]["model3d"])

                        # Upload GLB #2 and replace GLB #1 -> GLB #1 file must be cleaned up!
                        up2 = client.post(
                            "/api/admin/upload/model",
                            files={"file": ("second.glb", dummy_glb_b, "model/gltf-binary")},
                        )
                        self.assertEqual(up2.status_code, 200, up2.text)
                        glb2_url = up2.json()["url"]
                        glb2_file = tmp_uploads / "models" / Path(glb2_url).name
                        self.assertTrue(glb2_file.is_file())

                        r_rep = client.patch(
                            f"/api/admin/products/{pid}/model3d",
                            json={"model3d": None, "glbPath": glb2_url},
                        )
                        self.assertEqual(r_rep.status_code, 200, r_rep.text)
                        self.assertEqual(r_rep.json()["product"]["glbPath"], glb2_url)
                        self.assertFalse(glb1_file.exists(), "Replaced old GLB upload was not cleaned up")
                        self.assertTrue(glb2_file.is_file())

                        # Delete 3D model -> GLB #2 cleaned up & stays deleted even after db.init_db()
                        r_del = client.patch(
                            f"/api/admin/products/{pid}/model3d",
                            json={"model3d": None, "glbPath": None},
                        )
                        self.assertEqual(r_del.status_code, 200, r_del.text)
                        self.assertIsNone(r_del.json()["product"]["model3d"])
                        self.assertIsNone(r_del.json()["product"]["glbPath"])
                        self.assertFalse(glb2_file.exists(), "Deleted GLB upload was not cleaned up")

                        # Re-running init_db() must NOT resurrect deleted 3D model
                        db.init_db()
                        after_restart = next(
                            p for p in client.get("/api/admin/products").json()["products"] if p["id"] == pid
                        )
                        self.assertIsNone(after_restart.get("model3d"))
                        self.assertIsNone(after_restart.get("glbPath"))

                        # Switch to valid built-in model #2
                        r_bi = client.patch(f"/api/admin/products/{pid}/model3d", json={"model3d": "2"})
                        self.assertEqual(r_bi.status_code, 200, r_bi.text)
                        self.assertEqual(r_bi.json()["product"]["model3d"], "2")
                        self.assertEqual(r_bi.json()["product"]["glbPath"], "OPTIMIZED/avize2.glb")
                finally:
                    server.app.dependency_overrides.pop(api_mod.current_user, None)

    def test_fresh_render_deploy_has_all_139_stock_assets_valid_and_zero_404s(self) -> None:
        import tempfile
        from unittest import mock
        from backend import api as api_mod, config, db

        with tempfile.TemporaryDirectory() as tmpdir:
            tmp_root = Path(tmpdir)
            tmp_db = tmp_root / "render_fresh.db"
            tmp_uploads = tmp_root / "uploads"
            with mock.patch.object(db, "DB_PATH", tmp_db), mock.patch.object(config, "UPLOAD_DIR", tmp_uploads):
                db.init_db()
                with TestClient(server.app) as client:
                    res = client.get("/api/catalog")
                    self.assertEqual(res.status_code, 200)
                    prods = res.json()["products"]
                    # 5 studio + 139 stock = 144 products on fresh Render deploy
                    self.assertEqual(len(prods), 144)
                    for p in prods:
                        img = str(p.get("image") or "")
                        self.assertTrue(
                            api_mod._validate_media_path(img, api_mod.IMAGE_PATH_RE),
                            f"Image path rejected by IMAGE_PATH_RE: {img!r} (SKU {p.get('sku')})",
                        )
                        self.assertTrue(
                            (REPO_ROOT / img.lstrip("/")).is_file(),
                            f"Missing repo image for Render (would 404): {img!r}",
                        )
                        glb = p.get("glbPath")
                        if glb:
                            self.assertTrue(
                                api_mod._validate_media_path(str(glb), api_mod.GLB_PATH_RE),
                                f"GLB path rejected by GLB_PATH_RE: {glb!r}",
                            )
                            self.assertTrue(
                                (REPO_ROOT / str(glb).lstrip("/")).is_file(),
                                f"Missing repo GLB for Render (would 404): {glb!r}",
                            )
                        for lang in ("tm", "ru", "en"):
                            nm = str((p.get("name") or {}).get(lang) or "").strip()
                            self.assertTrue(nm)
                            self.assertIsNone(re.search(r"\d", nm), f"Digit in Render name: {nm!r}")


class TestHardeningAndEdgeCases(unittest.TestCase):
    """Verify full hardening: password policy, host spoofing, self-hosted fonts, i18n parity, optimistic locking, discard & pruning."""

    def test_password_policy_rejects_spaces_and_control_chars(self) -> None:
        from backend import security

        self.assertEqual(security.password_problem("a1        "), "password_edge_spaces")
        self.assertEqual(security.password_problem("  Pass12345"), "password_edge_spaces")
        self.assertEqual(security.password_problem("          "), "password_edge_spaces")
        self.assertEqual(security.password_problem("a        1"), "password_too_short")
        self.assertEqual(security.password_problem("Pass12345\n6"), "password_invalid_chars")
        self.assertEqual(security.password_problem("Pass12345\x006"), "password_invalid_chars")
        self.assertIsNone(security.password_problem("my secret 42"))
        self.assertIsNone(security.password_problem("StrongPass99"))

    def test_x_forwarded_host_spoofing_ignored_on_non_cloud_vps(self) -> None:
        from unittest import mock
        from backend import config

        with mock.patch.object(config, "SITE_URL", ""), mock.patch.object(config, "_IS_CLOUD_HTTPS", False):
            with TestClient(server.app) as client:
                hdrs = {
                    "host": "yagtysaher.tm",
                    "x-forwarded-host": "evil.attacker.example",
                    "x-forwarded-proto": "https",
                }
                home = client.get("/", headers=hdrs)
                self.assertEqual(home.status_code, 200)
                self.assertIn('href="https://yagtysaher.tm/"', home.text)
                self.assertNotIn("evil.attacker.example", home.text)

                robots = client.get("/robots.txt", headers=hdrs)
                self.assertIn("Sitemap: https://yagtysaher.tm/sitemap.xml", robots.text)
                self.assertNotIn("evil.attacker.example", robots.text)

    def test_self_hosted_fonts_and_zero_external_google_fonts(self) -> None:
        html = (REPO_ROOT / "index.html").read_text(encoding="utf-8")
        self.assertNotIn("fonts.googleapis.com", html)
        self.assertNotIn("fonts.gstatic.com", html)
        self.assertIn("css/fonts.css", html)

        fonts_css = (REPO_ROOT / "css" / "fonts.css").read_text(encoding="utf-8")
        refs = sorted(set(re.findall(r"url\(['\"]?\.\./(assets/fonts/[^'\")]+\.woff2)['\"]?\)", fonts_css)))
        self.assertGreaterEqual(len(refs), 10, "Expected self-hosted woff2 font files in css/fonts.css")
        for rel in refs:
            self.assertTrue((REPO_ROOT / rel).is_file(), f"Missing self-hosted font: {rel}")

        with TestClient(server.app) as client:
            home = client.get("/")
            csp = home.headers.get("content-security-policy", "")
            self.assertNotIn("fonts.googleapis.com", csp)
            self.assertNotIn("fonts.gstatic.com", csp)
            sample_font = client.get(f"/{refs[0]}")
            self.assertEqual(sample_font.status_code, 200)
            self.assertIn("immutable", sample_font.headers.get("cache-control", ""))

    def test_admin_i18n_complete_error_and_audit_coverage(self) -> None:
        extract_script = r"""
const fs = require('fs');
const vm = require('vm');
const src = fs.readFileSync(process.argv[1], 'utf8');
const m = src.match(/const I18N = (\{[\s\S]*?\n  \});/);
if (!m) throw new Error('I18N block not found');
const obj = vm.runInNewContext('(' + m[1] + ')');
process.stdout.write(JSON.stringify(obj));
"""
        proc = subprocess.run(
            ["node", "-e", extract_script, str(REPO_ROOT / "js" / "admin-panel.js")],
            capture_output=True,
            text=True,
            encoding="utf-8",
            check=True,
        )
        admin_i18n = json.loads(proc.stdout)
        self.assertEqual(set(admin_i18n.keys()), {"tm", "ru", "en"})

        # Exact key parity across tm / ru / en
        for sub in (None, "err", "actions", "auditFields"):
            tm_k = set((admin_i18n["tm"] if sub is None else admin_i18n["tm"][sub]).keys())
            for lang in ("ru", "en"):
                cur_k = set((admin_i18n[lang] if sub is None else admin_i18n[lang][sub]).keys())
                self.assertEqual(tm_k - cur_k, set(), f"Missing {sub or 'root'} keys in {lang}: {sorted(tm_k - cur_k)}")
                self.assertEqual(cur_k - tm_k, set(), f"Extra {sub or 'root'} keys in {lang}: {sorted(cur_k - tm_k)}")

        # Every backend fail(...) error code and audit(...) action must exist in all 3 languages (AST-verified)
        import ast

        def _string_literals(node: ast.AST) -> set[str]:
            if isinstance(node, ast.Constant) and isinstance(node.value, str):
                return {node.value}
            if isinstance(node, ast.IfExp):
                return _string_literals(node.body) | _string_literals(node.orelse)
            return set()

        err_codes: set[str] = {"server_error"}
        audit_actions: set[str] = {"product_model3d_updated", "product_model3d_replaced", "product_model3d_removed"}

        for py_path in (
            REPO_ROOT / "backend" / "api.py",
            REPO_ROOT / "backend" / "security.py",
            REPO_ROOT / "backend" / "translate.py",
            REPO_ROOT / "backend" / "db.py",
            REPO_ROOT / "manage.py",
        ):
            tree = ast.parse(py_path.read_text(encoding="utf-8"), filename=str(py_path))
            for node in ast.walk(tree):
                if isinstance(node, ast.Call):
                    fn = node.func
                    fname = fn.id if isinstance(fn, ast.Name) else (fn.attr if isinstance(fn, ast.Attribute) else "")
                    if fname == "fail" and len(node.args) >= 2:
                        err_codes |= _string_literals(node.args[1])
                    elif fname == "TranslateError" and node.args:
                        err_codes |= _string_literals(node.args[0])
                    elif fname == "audit" and len(node.args) >= 3:
                        audit_actions |= _string_literals(node.args[2])
                elif isinstance(node, ast.Return) and py_path.name == "security.py" and node.value is not None:
                    for val in _string_literals(node.value):
                        if val.startswith("password_"):
                            err_codes.add(val)

        for lang in ("tm", "ru", "en"):
            missing_err = sorted(err_codes - set(admin_i18n[lang]["err"].keys()))
            missing_act = sorted(audit_actions - set(admin_i18n[lang]["actions"].keys()))
            self.assertEqual(missing_err, [], f"Missing err keys in {lang}: {missing_err}")
            self.assertEqual(missing_act, [], f"Missing audit action keys in {lang}: {missing_act}")

    def test_optimistic_locking_discard_social_norm_glb_truncation_and_pruning(self) -> None:
        import struct
        import tempfile
        import time
        from unittest import mock
        from backend import api as api_mod, config, db, security

        fake_user = {"id": 1, "username": "director", "display_name": "Mudir", "role": "director", "slot_number": None}
        # Minimal valid JPEG magic bytes (> 12 bytes)
        tiny_jpg = b"\xff\xd8\xff\xe0\x00\x10JFIF\x00\x01\x01\x00\x00\x01\x00\x01\x00\x00\xff\xd9"
        # Truncated GLB: header claims 200 bytes, actual size is 24 bytes
        truncated_glb = b"glTF" + struct.pack("<II", 2, 200) + b"\x00" * 12

        with tempfile.TemporaryDirectory() as tmpdir:
            tmp_root = Path(tmpdir)
            tmp_db = tmp_root / "hardening.db"
            tmp_uploads = tmp_root / "uploads"
            with mock.patch.object(db, "DB_PATH", tmp_db), mock.patch.object(config, "UPLOAD_DIR", tmp_uploads):
                db.init_db()
                server.app.dependency_overrides[api_mod.current_user] = lambda: fake_user
                try:
                    with TestClient(server.app) as client:
                        # 1) Truncated GLB must be rejected and leave 0 files on disk
                        r_trunc = client.post(
                            "/api/admin/upload/model",
                            files={"file": ("broken.glb", truncated_glb, "model/gltf-binary")},
                        )
                        self.assertEqual(r_trunc.status_code, 400)
                        self.assertEqual(list((tmp_uploads / "models").glob("*")), [])

                        # 2) Upload discard deletes unused upload, preserves referenced upload
                        up_unused = client.post(
                            "/api/admin/upload/image",
                            files={"file": ("unused.jpg", tiny_jpg, "image/jpeg")},
                        )
                        self.assertEqual(up_unused.status_code, 200)
                        unused_url = up_unused.json()["url"]
                        unused_path = tmp_uploads / "images" / Path(unused_url).name
                        self.assertTrue(unused_path.is_file())

                        r_disc = client.post("/api/admin/uploads/discard", json={"urls": [unused_url]})
                        self.assertEqual(r_disc.status_code, 200)
                        self.assertFalse(unused_path.exists())

                        # 3) Product optimistic locking (409 conflict_modified on stale expected_updated_at)
                        prods = client.get("/api/admin/products").json()["products"]
                        p0 = prods[0]
                        put_body = {
                            "sku": p0.get("sku") or "",
                            "category": p0["category"],
                            "image": p0["image"],
                            "name": p0["name"],
                            "material": p0.get("material") or {"tm": "", "ru": "", "en": ""},
                            "desc": p0.get("desc") or {"tm": "", "ru": "", "en": ""},
                            "in_stock": bool(p0.get("in_stock", True)),
                            "expected_updated_at": float(p0["_updated_at"]) - 120.0,
                        }
                        r_conflict = client.put(f"/api/admin/products/{p0['id']}", json=put_body)
                        self.assertEqual(r_conflict.status_code, 409)
                        self.assertEqual(r_conflict.json()["detail"]["error"], "conflict_modified")

                        put_body["expected_updated_at"] = float(p0["_updated_at"])
                        r_ok = client.put(f"/api/admin/products/{p0['id']}", json=put_body)
                        self.assertEqual(r_ok.status_code, 200)
                        self.assertIn("_updated_at", r_ok.json()["product"])

                        # 4) Settings normalization (Instagram ?igsh= / @handle, Telegram t.me) + optimistic locking
                        s_get = client.get("/api/admin/settings").json()
                        s_cur = dict(s_get["settings"])
                        s_cur["instagram"] = "instagram.com/yagty_saher/?igsh=abc123=="
                        s_cur["telegram"] = "t.me/yagty_saher?start=1"
                        s_cur["expected_version"] = "wrong-stale-version"
                        r_s_conflict = client.put("/api/admin/settings", json=s_cur)
                        self.assertEqual(r_s_conflict.status_code, 409)
                        self.assertEqual(r_s_conflict.json()["detail"]["error"], "conflict_modified")

                        s_cur["expected_version"] = s_get["version"]
                        r_s_ok = client.put("/api/admin/settings", json=s_cur)
                        self.assertEqual(r_s_ok.status_code, 200, r_s_ok.text)
                        self.assertEqual(r_s_ok.json()["settings"]["instagram"], "https://instagram.com/yagty_saher/")
                        self.assertEqual(r_s_ok.json()["settings"]["telegram"], "https://t.me/yagty_saher")
                        self.assertNotEqual(r_s_ok.json()["version"], s_get["version"])

                        # 5) Periodic DB pruning clears expired rows + firing clears throttle
                        with db.get_db() as conn:
                            now = time.time()
                            pw_h = security.hash_password("TempPass12345")
                            cur = conn.execute(
                                "INSERT INTO users(username, display_name, role, slot_number, password_hash, is_active, created_at)"
                                " VALUES ('fireduser', 'Fired', 'admin', 1, ?, 1, ?)",
                                (pw_h, now),
                            )
                            uid = cur.lastrowid
                            conn.execute(
                                "INSERT INTO sessions(token_hash, user_id, created_at, expires_at, last_seen_at, ttl_seconds, persistent)"
                                " VALUES ('exp_sess', ?, ?, ?, ?, 60, 0)",
                                (uid, now - 7200, now - 3600, now - 3600),
                            )
                            conn.execute(
                                "INSERT INTO throttle(key, fail_count, stage, locked_until, last_fail_at)"
                                " VALUES ('ip:1.2.3.4', 2, 0, 0, ?), ('user:fireduser', 5, 1, ?, ?)",
                                (now - 100000, now + 900, now),
                            )
                            db.prune_expired_records(conn, force=True)
                            self.assertIsNone(conn.execute("SELECT 1 FROM sessions WHERE token_hash = 'exp_sess'").fetchone())
                            self.assertIsNone(conn.execute("SELECT 1 FROM throttle WHERE key = 'ip:1.2.3.4'").fetchone())

                            target_row = conn.execute("SELECT * FROM users WHERE id = ?", (uid,)).fetchone()
                            api_mod._fire_admin_user(conn, fake_user, target_row, "127.0.0.1")
                            self.assertIsNone(conn.execute("SELECT 1 FROM throttle WHERE key = 'user:fireduser'").fetchone())
                finally:
                    server.app.dependency_overrides.pop(api_mod.current_user, None)


if __name__ == "__main__":
    unittest.main(verbosity=2)
