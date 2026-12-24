"""
Stage-2 Headless Edge CDP Browser Acceptance Test Runner.

Starts an isolated uvicorn server for the current workspace code (unless
YS_BASE_URL is explicitly provided) and executes tests/e2e_cdp_verify.mjs.

Runs cleanly with either `python -m pytest tests/` or
`python -m unittest discover -s tests -v`.
"""

from __future__ import annotations

import os
import socket
import subprocess
import sys
import time
import unittest
import urllib.error
import urllib.request
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
E2E_SCRIPT = Path(__file__).resolve().parent / "e2e_cdp_verify.mjs"


def _free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


def _wait_for_health(base_url: str, timeout_s: float = 20.0) -> None:
    deadline = time.monotonic() + timeout_s
    last_err: Exception | None = None
    url = f"{base_url.rstrip('/')}/api/health"
    while time.monotonic() < deadline:
        try:
            with urllib.request.urlopen(url, timeout=2.0) as resp:
                if resp.status == 200:
                    return
        except (urllib.error.URLError, OSError) as err:
            last_err = err
        time.sleep(0.2)
    raise RuntimeError(f"Server did not become healthy at {url}: {last_err}")


class TestBrowserE2EAcceptance(unittest.TestCase):
    """Runs the headless Edge CDP suite covering R1, R2, R3, and R4."""

    _proc: subprocess.Popen[str] | None = None
    base_url: str = ""

    @classmethod
    def setUpClass(cls) -> None:
        explicit_url = os.environ.get("YS_BASE_URL", "").strip()
        if explicit_url:
            cls.base_url = explicit_url.rstrip("/")
            _wait_for_health(cls.base_url)
            return

        port = _free_port()
        cls.base_url = f"http://127.0.0.1:{port}"
        env = os.environ.copy()
        env.setdefault("PYTHONUNBUFFERED", "1")
        cls._proc = subprocess.Popen(
            [
                sys.executable,
                "-m",
                "uvicorn",
                "server:app",
                "--host",
                "127.0.0.1",
                "--port",
                str(port),
                "--log-level",
                "warning",
            ],
            cwd=str(REPO_ROOT),
            env=env,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
        )
        try:
            _wait_for_health(cls.base_url, timeout_s=20.0)
        except Exception:
            cls.tearDownClass()
            raise

    @classmethod
    def tearDownClass(cls) -> None:
        if cls._proc is not None:
            cls._proc.terminate()
            try:
                cls._proc.wait(timeout=5)
            except subprocess.TimeoutExpired:
                cls._proc.kill()
                cls._proc.wait(timeout=5)
            for stream in (cls._proc.stdout, cls._proc.stderr):
                if stream is not None:
                    try:
                        stream.close()
                    except OSError:
                        pass
            cls._proc = None

    def test_headless_edge_cdp_acceptance_suite(self) -> None:
        self.assertTrue(E2E_SCRIPT.is_file(), f"Missing {E2E_SCRIPT}")
        proc = subprocess.run(
            ["node", str(E2E_SCRIPT), self.base_url],
            cwd=str(REPO_ROOT),
            capture_output=True,
            text=True,
            encoding="utf-8",
            timeout=300,
        )
        output = f"--- STDOUT ---\n{proc.stdout}\n--- STDERR ---\n{proc.stderr}"
        self.assertEqual(proc.returncode, 0, f"Edge CDP E2E suite failed:\n{output}")


if __name__ == "__main__":
    unittest.main(verbosity=2)
