#!/usr/bin/env node
/**
 * Stage-2 Headless Edge CDP Black-Box Acceptance Suite for Yagty Saher.
 *
 * Covers SPEC.md R1 (Performance & 3D), R2 (Screenshots 1-4 & Booking Removal),
 * R3 (Localization, Typography, Zero Overflow, No English ARIA Leaks), and
 * R4 (Automatic Browser-Language Detection & localStorage Persistence).
 *
 * Usage:
 *   node tests/e2e_cdp_verify.mjs [baseUrl]
 * Env:
 *   YS_BASE_URL   (default: http://127.0.0.1:8000)
 *   YS_EDGE_PATH  (default: C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe)
 */

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

const BASE_URL = (process.argv[2] || process.env.YS_BASE_URL || 'http://127.0.0.1:8000').replace(/\/+$/, '');
const EDGE_PATH =
  process.env.YS_EDGE_PATH ||
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';

function assert(cond, msg) {
  if (!cond) {
    throw new Error(`ASSERTION FAILED: ${msg}`);
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = addr && typeof addr === 'object' ? addr.port : 0;
      srv.close((err) => (err ? reject(err) : resolve(port)));
    });
  });
}

async function waitForHttpJson(url, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  let lastErr = null;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return await res.json();
      lastErr = new Error(`HTTP ${res.status}`);
    } catch (err) {
      lastErr = err;
    }
    await sleep(150);
  }
  throw new Error(`Timed out waiting for ${url}: ${lastErr ? lastErr.message : 'unknown'}`);
}

class CDPConnection {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.ws = null;
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();
  }

  async connect() {
    this.ws = new WebSocket(this.wsUrl);
    await new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true });
      this.ws.addEventListener('error', (ev) => reject(ev.error || new Error('WebSocket error')), {
        once: true,
      });
    });
    this.ws.addEventListener('message', (ev) => {
      let msg;
      try {
        msg = JSON.parse(String(ev.data));
      } catch {
        return;
      }
      if (msg.id) {
        const p = this.pending.get(msg.id);
        if (p) {
          this.pending.delete(msg.id);
          if (msg.error) {
            p.reject(new Error(`CDP ${p.method}: ${msg.error.message || JSON.stringify(msg.error)}`));
          } else {
            p.resolve(msg.result || {});
          }
        }
      } else if (msg.method) {
        const key = `${msg.sessionId || ''}:${msg.method}`;
        const set = this.listeners.get(key);
        if (set) {
          for (const fn of set) fn(msg.params || {});
        }
        const globalSet = this.listeners.get(`*:${msg.method}`);
        if (globalSet) {
          for (const fn of globalSet) fn(msg.params || {}, msg.sessionId);
        }
      }
    });
  }

  send(method, params = {}, sessionId = undefined) {
    const id = this.nextId++;
    const payload = { id, method, params };
    if (sessionId) payload.sessionId = sessionId;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject, method });
      this.ws.send(JSON.stringify(payload));
    });
  }

  on(method, fn, sessionId = '*') {
    const key = `${sessionId}:${method}`;
    if (!this.listeners.has(key)) this.listeners.set(key, new Set());
    this.listeners.get(key).add(fn);
    return () => this.listeners.get(key)?.delete(fn);
  }

  close() {
    for (const [, p] of this.pending) {
      p.reject(new Error('CDP connection closed'));
    }
    this.pending.clear();
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // ignore
      }
    }
  }
}

class PageSession {
  constructor(cdp, sessionId, targetId, browserContextId) {
    this.cdp = cdp;
    this.sessionId = sessionId;
    this.targetId = targetId;
    this.browserContextId = browserContextId;
    this.consoleErrors = [];
    this.pageErrors = [];
    this._unsubs = [];
  }

  send(method, params = {}) {
    return this.cdp.send(method, params, this.sessionId);
  }

  on(method, fn) {
    const unsub = this.cdp.on(method, fn, this.sessionId);
    this._unsubs.push(unsub);
    return unsub;
  }

  async init({ width = 1440, height = 900, dpr = 1, mobile = false, languages = null, locale = null, blockExternalFonts = false } = {}) {
    await this.send('Page.enable');
    await this.send('Runtime.enable');
    await this.send('DOM.enable');
    if (blockExternalFonts) {
      await this.send('Network.enable');
      await this.send('Network.setBlockedURLs', {
        urls: ['*://fonts.googleapis.com/*', '*://fonts.gstatic.com/*'],
      });
    }
    await this.send('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor: dpr,
      mobile,
    });
    if (locale) {
      try {
        await this.send('Emulation.setLocaleOverride', { locale });
      } catch {
        // Fallback handled via navigator.languages override below
      }
    }
    if (Array.isArray(languages)) {
      const serialized = JSON.stringify(languages);
      const primary = JSON.stringify(languages[0] || '');
      await this.send('Page.addScriptToEvaluateOnNewDocument', {
        source: `
          (() => {
            const langs = Object.freeze(${serialized});
            Object.defineProperty(Navigator.prototype, 'languages', {
              configurable: true,
              get: () => langs,
            });
            Object.defineProperty(Navigator.prototype, 'language', {
              configurable: true,
              get: () => ${primary},
            });
          })();
        `,
      });
    }

    this.on('Runtime.consoleAPICalled', (ev) => {
      if (ev.type === 'error') {
        const text = (ev.args || [])
          .map((a) => a.value ?? a.description ?? a.type)
          .join(' ');
        // Ignore missing optional favicon or user-cancelled media notices if unrelated
        this.consoleErrors.push(text);
      }
    });
    this.on('Runtime.exceptionThrown', (ev) => {
      const d = ev.exceptionDetails || {};
      const msg = d.exception?.description || d.text || 'Unhandled exception';
      this.pageErrors.push(msg);
    });
  }

  async goto(url, waitReady = true) {
    const loadPromise = new Promise((resolve) => {
      const off = this.on('Page.loadEventFired', () => {
        off();
        resolve();
      });
      setTimeout(resolve, 15000);
    });
    await this.send('Page.navigate', { url });
    await loadPromise;
    if (waitReady) {
      await this.eval(`
        (async () => {
          if (document.readyState !== 'complete') {
            await new Promise((r) => window.addEventListener('load', r, { once: true }));
          }
          if (document.fonts && document.fonts.ready) {
            await document.fonts.ready;
          }
          await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        })()
      `);
      await sleep(250);
    }
  }

  async reload() {
    const loadPromise = new Promise((resolve) => {
      const off = this.on('Page.loadEventFired', () => {
        off();
        resolve();
      });
      setTimeout(resolve, 15000);
    });
    await this.send('Page.reload', { ignoreCache: false });
    await loadPromise;
    await this.eval(`
      (async () => {
        if (document.fonts && document.fonts.ready) await document.fonts.ready;
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      })()
    `);
    await sleep(250);
  }

  async eval(expression) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res.exceptionDetails) {
      const errText =
        res.exceptionDetails.exception?.description ||
        res.exceptionDetails.text ||
        'Eval exception';
      throw new Error(errText);
    }
    return res.result ? res.result.value : undefined;
  }

  async setViewport(width, height, mobile = false, dpr = 1) {
    await this.send('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor: dpr,
      mobile,
    });
    await sleep(160);
  }

  async moveMouse(x, y) {
    await this.send('Input.dispatchMouseEvent', {
      type: 'mouseMoved',
      x: Math.round(x),
      y: Math.round(y),
      button: 'none',
    });
  }

  async clickAt(x, y) {
    const rx = Math.round(x);
    const ry = Math.round(y);
    await this.moveMouse(rx, ry);
    await this.send('Input.dispatchMouseEvent', {
      type: 'mousePressed',
      x: rx,
      y: ry,
      button: 'left',
      clickCount: 1,
    });
    await this.send('Input.dispatchMouseEvent', {
      type: 'mouseReleased',
      x: rx,
      y: ry,
      button: 'left',
      clickCount: 1,
    });
  }

  async drag(x1, y1, x2, y2, steps = 8) {
    await this.moveMouse(x1, y1);
    await this.send('Input.dispatchMouseEvent', {
      type: 'mousePressed',
      x: Math.round(x1),
      y: Math.round(y1),
      button: 'left',
      clickCount: 1,
    });
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      await this.moveMouse(x1 + (x2 - x1) * t, y1 + (y2 - y1) * t);
      await sleep(25);
    }
    await this.send('Input.dispatchMouseEvent', {
      type: 'mouseReleased',
      x: Math.round(x2),
      y: Math.round(y2),
      button: 'left',
      clickCount: 1,
    });
  }

  async captureClip(clip) {
    const res = await this.send('Page.captureScreenshot', {
      format: 'png',
      clip: {
        x: Math.max(0, clip.x),
        y: Math.max(0, clip.y),
        width: Math.max(1, clip.width),
        height: Math.max(1, clip.height),
        scale: 1,
      },
    });
    return res.data || '';
  }

  async dispose() {
    for (const u of this._unsubs) u();
    this._unsubs = [];
    try {
      await this.cdp.send('Target.closeTarget', { targetId: this.targetId });
    } catch {
      // ignore
    }
    if (this.browserContextId) {
      try {
        await this.cdp.send('Target.disposeBrowserContext', {
          browserContextId: this.browserContextId,
        });
      } catch {
        // ignore
      }
    }
  }
}

async function openIsolatedPage(cdp, opts = {}) {
  const { browserContextId } = await cdp.send('Target.createBrowserContext');
  const { targetId } = await cdp.send('Target.createTarget', {
    url: 'about:blank',
    browserContextId,
  });
  const { sessionId } = await cdp.send('Target.attachToTarget', {
    targetId,
    flatten: true,
  });
  const page = new PageSession(cdp, sessionId, targetId, browserContextId);
  await page.init(opts);
  return page;
}

async function launchEdge() {
  assert(fs.existsSync(EDGE_PATH), `Edge executable not found at ${EDGE_PATH}`);
  const port = await getFreePort();
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ys-edge-cdp-'));
  const args = [
    '--headless=new',
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${userDataDir}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-networking',
    '--disable-renderer-backgrounding',
    '--enable-webgl',
    '--ignore-gpu-blocklist',
    '--window-size=1440,900',
    'about:blank',
  ];
  const proc = spawn(EDGE_PATH, args, {
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  let stderrBuf = '';
  proc.stderr.on('data', (d) => {
    stderrBuf += d.toString();
  });

  try {
    const ver = await waitForHttpJson(`http://127.0.0.1:${port}/json/version`, 15000);
    const wsUrl = ver.webSocketDebuggerUrl;
    assert(wsUrl, `Missing webSocketDebuggerUrl in Edge /json/version`);
    const cdp = new CDPConnection(wsUrl);
    await cdp.connect();
    return { proc, cdp, userDataDir };
  } catch (err) {
    try {
      proc.kill();
    } catch {
      // ignore
    }
    fs.rmSync(userDataDir, { recursive: true, force: true });
    throw new Error(`Failed to start Edge CDP: ${err.message}\n${stderrBuf}`);
  }
}

/* ==========================================================================
   ACCEPTANCE TEST SUITES
   ========================================================================== */

async function runR1PerformanceAnd3D(cdp) {
  console.log('Running R1: Performance & 3D Interaction...');
  const page = await openIsolatedPage(cdp, {
    width: 1440,
    height: 900,
    languages: ['tk'],
  });
  try {
    await page.goto(BASE_URL);

    // Scroll to #showroom-3d so IntersectionObserver + 120ms idle mounts the 3D showroom
    await page.eval(`
      (() => {
        const sr = document.getElementById('showroom-3d');
        if (sr) window.scrollTo({ top: sr.getBoundingClientRect().top + window.scrollY - 120, behavior: 'instant' });
      })()
    `);

    // Wait for #chandelierCanvas to finish initializing (resized > 300x150 & loader hidden)
    const showroomReady = await page.eval(`
      (async () => {
        const deadline = Date.now() + 12000;
        while (Date.now() < deadline) {
          const canvas = document.getElementById('chandelierCanvas');
          const fallback = document.getElementById('viewerFallback');
          const loader = document.getElementById('viewerLoader');
          const loaderHidden = !loader || loader.getAttribute('aria-hidden') === 'true' || getComputedStyle(loader).opacity === '0';
          if (canvas && canvas.width > 300 && canvas.height > 150 && fallback && fallback.hidden && loaderHidden) {
            await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
            const rect = canvas.getBoundingClientRect();
            return {
              ok: true,
              width: canvas.width,
              height: canvas.height,
              viewportRect: { x: rect.left, y: rect.top, w: rect.width, h: rect.height },
              docRect: { x: rect.left, y: rect.top + window.scrollY, w: rect.width, h: rect.height },
            };
          }
          await new Promise((r) => setTimeout(r, 150));
        }
        const fb = document.getElementById('viewerFallback');
        const c = document.getElementById('chandelierCanvas');
        return { ok: false, w: c ? c.width : 0, h: c ? c.height : 0, fallbackHidden: fb ? fb.hidden : null };
      })()
    `);
    assert(showroomReady.ok, `3D showroom did not become ready: ${JSON.stringify(showroomReady)}`);

    // Capture visual frame centered on the rendered 3D chandelier (CDP clip uses document coordinates)
    const clipW = Math.min(460, showroomReady.docRect.w - 40);
    const clipH = Math.min(360, showroomReady.docRect.h - 40);
    const clipBox = {
      x: showroomReady.docRect.x + Math.max(20, (showroomReady.docRect.w - clipW) / 2),
      y: showroomReady.docRect.y + Math.max(20, (showroomReady.docRect.h - clipH) / 2),
      width: clipW,
      height: clipH,
    };
    const clipBefore = await page.captureClip(clipBox);
    assert(clipBefore.length > 4000, `3D canvas clip looks blank (png base64 len=${clipBefore.length})`);

    // Drag across canvas (Input.dispatchMouseEvent uses viewport coordinates)
    const cx = showroomReady.viewportRect.x + showroomReady.viewportRect.w / 2;
    const cy = showroomReady.viewportRect.y + showroomReady.viewportRect.h / 2;
    await page.drag(cx - 80, cy, cx + 110, cy - 30, 8);
    await sleep(150);

    // Switch model tab to #2
    await page.eval(`document.querySelector('.model-tab[data-model="2"]')?.click()`);
    await sleep(600);
    const activeModel = await page.eval(`
      document.querySelector('.model-tab.is-active')?.getAttribute('data-model')
    `);
    assert(activeModel === '2', `Expected model tab 2 active, got ${activeModel}`);

    // Test 3000K / 6000K / Dual light controls
    for (const mode of ['warm', 'cool', 'dual']) {
      await page.eval(`document.querySelector('.seg-btn[data-light="${mode}"]')?.click()`);
      await sleep(180);
      const pressed = await page.eval(`
        document.querySelector('.seg-btn[data-light="${mode}"]')?.getAttribute('aria-pressed')
      `);
      assert(pressed === 'true', `Light mode ${mode} did not activate`);
    }

    const clipAfter = await page.captureClip(clipBox);
    assert(clipAfter !== clipBefore, '3D viewport visual did not update after drag + model switch');

    // Measure scroll frame deltas across the full page (after 3D already mounted)
    const scrollStats = await page.eval(`
      (async () => {
        const deltas = [];
        let last = performance.now();
        let running = true;
        function tick(now) {
          deltas.push(now - last);
          last = now;
          if (running) requestAnimationFrame(tick);
        }
        requestAnimationFrame(tick);
        const maxY = Math.max(800, document.documentElement.scrollHeight - window.innerHeight);
        for (let i = 1; i <= 12; i++) {
          window.scrollTo(0, Math.round((maxY * i) / 12));
          await new Promise((r) => setTimeout(r, 45));
        }
        for (let i = 11; i >= 0; i--) {
          window.scrollTo(0, Math.round((maxY * i) / 12));
          await new Promise((r) => setTimeout(r, 45));
        }
        running = false;
        await new Promise((r) => requestAnimationFrame(r));
        const valid = deltas.slice(1);
        const maxDelta = Math.max(...valid);
        const avgDelta = valid.reduce((a, b) => a + b, 0) / Math.max(1, valid.length);
        return { count: valid.length, maxDelta, avgDelta };
      })()
    `);
    assert(
      scrollStats.maxDelta < 350,
      `Excessive scroll frame stall detected: maxDelta=${scrollStats.maxDelta.toFixed(1)}ms`,
    );

    // Regression: R1 kinetic scrub invalidation on synchronous scroll right after setLang('ru')
    await page.eval(`window.YAGTY_APP.setLang('tm', { persist: false })`);
    await sleep(120);
    const scrubResult = await page.eval(`
      (async () => {
        window.YAGTY_APP.setLang('ru', { persist: false });
        window.dispatchEvent(new Event('scroll'));
        await new Promise((r) => setTimeout(r, 150));
        const nodes = Array.from(document.querySelectorAll('[data-text-reveal="scrub"]'));
        const detached = [];
        const mismatched = [];
        const ruDict = window.YAGTY_DATA?.TRANSLATIONS?.ru || {};
        const lookup = (path) => path.split('.').reduce((acc, k) => (acc ? acc[k] : undefined), ruDict);
        for (const el of nodes) {
          if (Array.isArray(el._ysScrubWords)) {
            const bad = el._ysScrubWords.filter((w) => !w.isConnected).length;
            if (bad > 0) detached.push({ id: el.id || el.className, detachedCount: bad });
          }
          const key = el.getAttribute('data-i18n');
          if (key) {
            const expected = String(lookup(key) || '').replace(/\\s+/g, ' ').trim();
            const actual = (el.textContent || '').replace(/\\s+/g, ' ').trim();
            if (expected && actual !== expected) {
              mismatched.push({ key, expected: expected.slice(0, 40), actual: actual.slice(0, 40) });
            }
          }
        }
        return { count: nodes.length, detached, mismatched };
      })()
    `);
    assert(scrubResult.count > 0, 'Expected [data-text-reveal="scrub"] elements to exist');
    assert(
      scrubResult.detached.length === 0,
      `R1 kinetic scrub left detached cached _ysScrubWords spans: ${JSON.stringify(scrubResult.detached)}`,
    );
    assert(
      scrubResult.mismatched.length === 0,
      `R1 kinetic scrub left stale text after setLang('ru') + sync scroll: ${JSON.stringify(scrubResult.mismatched)}`,
    );

    // Regression: R1 catalog signature completeness (warranty + featured changes without updated_at change)
    const sigCheck = await page.eval(`
      (async () => {
        const res = await fetch('/api/catalog', { cache: 'no-store' });
        const basePayload = await res.json();
        const cloned = JSON.parse(JSON.stringify(basePayload));
        if (!Array.isArray(cloned.products) || !cloned.products.length) return { skipped: true };
        const p0 = cloned.products[0];
        const targetId = p0.id;
        p0.featured = !p0.featured;
        p0.warranty = {
          tm: 'TEST-WARRANTY-TM',
          ru: 'TEST-WARRANTY-RU',
          en: 'TEST-WARRANTY-EN',
        };
        const origFetch = window.fetch.bind(window);
        window.fetch = async (url, opts) => {
          if (typeof url === 'string' && url.includes('/api/catalog')) {
            return new Response(JSON.stringify(cloned), {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            });
          }
          return origFetch(url, opts);
        };
        try {
          await window.YAGTY_APP.refreshCatalogFromServer();
        } finally {
          window.fetch = origFetch;
        }
        const openEl = document.querySelector('#catalogGrid [data-open-modal="' + CSS.escape(targetId) + '"]');
        if (!openEl) return { ok: false, reason: 'openEl missing for ' + targetId };
        openEl.click();
        await new Promise((r) => setTimeout(r, 60));
        const modalWarranty = document.getElementById('modalWarranty')?.textContent?.trim() || '';
        document.getElementById('modalClose')?.click();
        await window.YAGTY_APP.refreshCatalogFromServer();
        return { ok: modalWarranty === 'TEST-WARRANTY-RU', modalWarranty };
      })()
    `);
    assert(!sigCheck.skipped, 'Expected non-empty /api/catalog for signature test');
    assert(
      sigCheck.ok,
      `R1 getCatalogSignature missed warranty/featured mutation on refreshCatalogFromServer: ${JSON.stringify(sigCheck)}`,
    );

    assert(page.pageErrors.length === 0, `Page errors during R1: ${page.pageErrors.join(' | ')}`);
    assert(page.consoleErrors.length === 0, `Console errors during R1: ${page.consoleErrors.join(' | ')}`);
    console.log(
      `  PASS R1 (canvas=${showroomReady.width}x${showroomReady.height}, avgFrame=${scrollStats.avgDelta.toFixed(1)}ms, maxFrame=${scrollStats.maxDelta.toFixed(1)}ms)`,
    );
  } finally {
    await page.dispose();
  }
}

async function runR2ScreenshotsAndBookingRemoval(cdp) {
  console.log('Running R2: Screenshots 1-4 & Booking Removal...');
  const page = await openIsolatedPage(cdp, {
    width: 1440,
    height: 900,
    languages: ['tk'],
  });
  try {
    await page.goto(BASE_URL);

    // Screenshot 1: Room calculator head alignment on desktop (>= 960px) & #luxCursor over range slider
    const s1 = await page.eval(`
      (() => {
        const calc = document.getElementById('roomCalculator');
        calc.scrollIntoView({ behavior: 'instant', block: 'center' });
        const titleWrap = calc.querySelector('.room-calc__title-wrap');
        const actions = calc.querySelector('.room-calc__head-actions');
        const heading = document.getElementById('calcHeading');
        const range = document.getElementById('calcWidthRange');
        const tw = titleWrap.getBoundingClientRect();
        const ac = actions.getBoundingClientRect();
        const hd = heading.getBoundingClientRect();
        const rg = range.getBoundingClientRect();
        return {
          titleRight: tw.right,
          titleBottom: tw.bottom,
          actionsLeft: ac.left,
          actionsTop: ac.top,
          actionsRight: ac.right,
          calcRight: calc.getBoundingClientRect().right,
          headingLines: hd.height / parseFloat(getComputedStyle(heading).lineHeight || '32'),
          rangeCenter: { x: rg.left + rg.width / 2, y: rg.top + rg.height / 2 },
          headingCenter: { x: hd.left + 20, y: hd.top + hd.height / 2 },
        };
      })()
    `);
    assert(
      s1.actionsLeft >= s1.titleRight - 8 && s1.actionsTop < s1.titleBottom,
      `Screenshot 1: .room-calc__head-actions not aligned on same desktop row as title: ${JSON.stringify(s1)}`,
    );
    assert(
      s1.actionsRight <= s1.calcRight + 1,
      `Screenshot 1: .room-calc__head-actions overflows container: ${JSON.stringify(s1)}`,
    );

    // Move mouse first to heading (cursor active), then onto input[type="range"] (cursor must hide)
    await page.moveMouse(s1.headingCenter.x, s1.headingCenter.y);
    await sleep(80);
    await page.moveMouse(s1.rangeCenter.x, s1.rangeCenter.y);
    await sleep(120);
    const cursorOverRange = await page.eval(`
      (() => {
        const cur = document.getElementById('luxCursor');
        return {
          exists: Boolean(cur),
          hiddenClass: cur ? cur.classList.contains('is-hidden') : null,
          opacity: cur ? getComputedStyle(cur).opacity : null,
        };
      })()
    `);
    assert(
      cursorOverRange.exists && (cursorOverRange.hiddenClass || cursorOverRange.opacity === '0'),
      `Screenshot 1: #luxCursor did not hide over range slider: ${JSON.stringify(cursorOverRange)}`,
    );

    // Screenshot 2: #calcConsultBtn absent; #calcResetBtn present with localized text and resets filters
    for (const [lang, expectedReset] of [
      ['tm', 'Filteri aýyr'],
      ['ru', 'Сбросить фильтр'],
      ['en', 'Clear Filter'],
    ]) {
      await page.eval(`window.YAGTY_APP.setLang(${JSON.stringify(lang)}, { persist: false })`);
      await sleep(80);
      const resetState = await page.eval(`
        (() => {
          const consult = document.getElementById('calcConsultBtn');
          const resetBtn = document.getElementById('calcResetBtn');
          return {
            consultExists: Boolean(consult),
            resetVisible: Boolean(resetBtn && resetBtn.offsetParent !== null && !resetBtn.hidden),
            resetText: resetBtn ? resetBtn.textContent.trim() : '',
          };
        })()
      `);
      assert(!resetState.consultExists, 'Screenshot 2: #calcConsultBtn must be removed');
      assert(resetState.resetVisible, `Screenshot 2 (${lang}): #calcResetBtn must be visible`);
      assert(
        resetState.resetText === expectedReset,
        `Screenshot 2 (${lang}): expected #calcResetBtn text "${expectedReset}", got "${resetState.resetText}"`,
      );
    }
    await page.eval(`window.YAGTY_APP.setLang('tm', { persist: false })`);

    // Activate calculator filter, then click #calcResetBtn -> verify cleared
    await page.eval(`document.getElementById('calcFilterBtn').click()`);
    await sleep(100);
    const bannerVisibleAfterFilter = await page.eval(`!document.getElementById('calcActiveBanner').hidden`);
    assert(bannerVisibleAfterFilter, 'Expected #calcActiveBanner visible after clicking #calcFilterBtn');
    await page.eval(`document.getElementById('calcResetBtn').click()`);
    await sleep(100);
    const bannerHiddenAfterReset = await page.eval(`document.getElementById('calcActiveBanner').hidden`);
    assert(bannerHiddenAfterReset, 'Expected #calcActiveBanner hidden after clicking #calcResetBtn');

    // Screenshot 3: Zero native <select> in #catalog, custom #catalogSortDropdown works, #catalogClearAllBtn works
    const s3Init = await page.eval(`
      (() => {
        const dd = document.getElementById('catalogSortDropdown');
        dd.scrollIntoView({ behavior: 'instant', block: 'center' });
        const nativeSelects = document.querySelectorAll('#catalog select').length;
        const clearBtn = document.getElementById('catalogClearAllBtn');
        const searchWrap = document.querySelector('#catalog .catalog-search');
        return {
          nativeSelects,
          hasCustomDropdown: Boolean(dd && dd.classList.contains('ys-select')),
          menuInitiallyHidden: document.getElementById('catalogSortMenu').hidden,
          clearLeft: clearBtn ? clearBtn.getBoundingClientRect().left : -1,
          searchLeft: searchWrap ? searchWrap.getBoundingClientRect().left : -1,
        };
      })()
    `);
    assert(s3Init.nativeSelects === 0, `Screenshot 3: found ${s3Init.nativeSelects} native <select> inside #catalog`);
    assert(s3Init.hasCustomDropdown, 'Screenshot 3: missing #catalogSortDropdown.ys-select');
    assert(s3Init.menuInitiallyHidden, 'Screenshot 3: #catalogSortMenu should be initially hidden');
    assert(
      s3Init.clearLeft >= 0 && s3Init.clearLeft < s3Init.searchLeft,
      `Screenshot 3: #catalogClearAllBtn must sit far-left before .catalog-search: ${JSON.stringify(s3Init)}`,
    );

    // Open custom dropdown and select price-asc
    await page.eval(`document.getElementById('catalogSortTrigger').click()`);
    await sleep(80);
    const menuOpenState = await page.eval(`
      (() => {
        const menu = document.getElementById('catalogSortMenu');
        const rect = menu.getBoundingClientRect();
        const cs = getComputedStyle(menu);
        return {
          hidden: menu.hidden,
          bg: cs.backgroundColor,
          left: rect.left,
          right: rect.right,
          winW: window.innerWidth,
        };
      })()
    `);
    assert(!menuOpenState.hidden, 'Screenshot 3: #catalogSortMenu did not open on click');
    assert(
      menuOpenState.left >= 0 && menuOpenState.right <= menuOpenState.winW + 1,
      `Screenshot 3: #catalogSortMenu overflows viewport: ${JSON.stringify(menuOpenState)}`,
    );
    await page.eval(`document.querySelector('#catalogSortMenu [data-value="price-asc"]').click()`);
    await sleep(100);
    const sortChanged = await page.eval(`
      (() => {
        const menu = document.getElementById('catalogSortMenu');
        const selected = document.querySelector('#catalogSortMenu .ys-select__option.is-selected')?.getAttribute('data-value');
        return { menuClosed: menu.hidden, selected };
      })()
    `);
    assert(sortChanged.menuClosed && sortChanged.selected === 'price-asc', 'Screenshot 3: sort option click did not update state');

    // Set a search query + category pill + filter, then click far-left #catalogClearAllBtn
    await page.eval(`
      (() => {
        const input = document.getElementById('catalogSearchInput');
        input.value = 'Kristal';
        input.dispatchEvent(new Event('input', { bubbles: true }));
        document.querySelector('#catalogFilters .filter-pill[data-category="duplex"]')?.click();
      })()
    `);
    await sleep(100);
    await page.eval(`document.getElementById('catalogClearAllBtn').click()`);
    await sleep(120);
    const afterTrashReset = await page.eval(`
      (() => ({
        searchVal: document.getElementById('catalogSearchInput').value,
        activeCat: document.querySelector('#catalogFilters .filter-pill.is-active')?.getAttribute('data-category'),
        selectedSort: document.querySelector('#catalogSortMenu .ys-select__option.is-selected')?.getAttribute('data-value'),
      }))()
    `);
    assert(
      afterTrashReset.searchVal === '' &&
        afterTrashReset.activeCat === 'all' &&
        afterTrashReset.selectedSort === 'featured',
      `Screenshot 3: #catalogClearAllBtn did not clear all filters: ${JSON.stringify(afterTrashReset)}`,
    );

    // Screenshot 4: Booking/room-select removal & bottom #catalogBottomContactBtn placement + scroll to #contact
    const s4 = await page.eval(`
      (() => {
        const bodyText = document.body.innerText || '';
        const btn = document.getElementById('catalogBottomContactBtn');
        const faq = document.getElementById('faq');
        const contact = document.getElementById('contact');
        const main = document.querySelector('main');
        return {
          roomSelectExists: Boolean(document.getElementById('catalogRoomSelect')),
          openInquiryCount: document.querySelectorAll('[data-open-inquiry]').length,
          inquiryModalExists: Boolean(document.getElementById('inquiryModal')),
          modalCallbackExists: Boolean(document.getElementById('modalCallbackBtn')),
          favCallbackExists: Boolean(document.getElementById('favoritesCallbackBtn')),
          hasOtagSayla: bodyText.includes('Otag saýla'),
          hasSalonaYazylmak: bodyText.includes('Salona ýazylmak'),
          btnExists: Boolean(btn),
          btnInMain: Boolean(btn && main && main.contains(btn)),
          btnInCatalog: Boolean(btn && btn.closest('#catalog')),
          btnAfterFaq: Boolean(btn && faq && (faq.compareDocumentPosition(btn) & Node.DOCUMENT_POSITION_FOLLOWING)),
          contactAfterBtn: Boolean(btn && contact && (btn.compareDocumentPosition(contact) & Node.DOCUMENT_POSITION_FOLLOWING)),
          btnHref: btn ? btn.getAttribute('href') : null,
        };
      })()
    `);
    assert(!s4.roomSelectExists, 'Screenshot 4: #catalogRoomSelect must be absent');
    assert(s4.openInquiryCount === 0, 'Screenshot 4: [data-open-inquiry] must be absent');
    assert(!s4.inquiryModalExists, 'Screenshot 4: #inquiryModal must be absent');
    assert(!s4.modalCallbackExists, 'Screenshot 4: #modalCallbackBtn must be absent');
    assert(!s4.favCallbackExists, 'Screenshot 4: #favoritesCallbackBtn must be absent');
    assert(!s4.hasOtagSayla, 'Screenshot 4: "Otag saýla" text must be absent');
    assert(!s4.hasSalonaYazylmak, 'Screenshot 4: "Salona ýazylmak" text must be absent');
    assert(s4.btnExists, 'Screenshot 4: #catalogBottomContactBtn missing');
    assert(s4.btnInMain && !s4.btnInCatalog, `Screenshot 4: #catalogBottomContactBtn must be in <main> outside #catalog: ${JSON.stringify(s4)}`);
    assert(s4.btnAfterFaq && s4.contactAfterBtn, `Screenshot 4: #catalogBottomContactBtn must be after #faq and before #contact: ${JSON.stringify(s4)}`);
    assert(s4.btnHref === '#contact', `Screenshot 4: #catalogBottomContactBtn href must be #contact, got ${s4.btnHref}`);

    for (const [lang, expectedText] of [
      ['tm', 'Habarlaşmak'],
      ['ru', 'Связаться с нами'],
      ['en', 'Contact Us'],
    ]) {
      await page.eval(`window.YAGTY_APP.setLang(${JSON.stringify(lang)}, { persist: false })`);
      await sleep(60);
      const text = await page.eval(`document.getElementById('catalogBottomContactBtn').textContent.trim()`);
      assert(text === expectedText, `Screenshot 4 (${lang}): expected "${expectedText}", got "${text}"`);
    }

    // Click #catalogBottomContactBtn from top of page -> wait for smooth scroll to #contact to settle
    await page.eval(`window.scrollTo(0, 0)`);
    await sleep(100);
    await page.eval(`document.getElementById('catalogBottomContactBtn').click()`);
    const contactVisible = await page.eval(`
      (async () => {
        const deadline = Date.now() + 3500;
        let prevY = -1;
        while (Date.now() < deadline) {
          await new Promise((r) => setTimeout(r, 150));
          const r = document.getElementById('contact').getBoundingClientRect();
          const curY = window.scrollY;
          if (curY > 500 && r.top < window.innerHeight && Math.abs(curY - prevY) < 2) {
            return { scrollY: curY, top: r.top, winH: window.innerHeight };
          }
          prevY = curY;
        }
        const r = document.getElementById('contact').getBoundingClientRect();
        return { scrollY: window.scrollY, top: r.top, winH: window.innerHeight };
      })()
    `);
    assert(
      contactVisible.scrollY > 500 && contactVisible.top < contactVisible.winH,
      `Screenshot 4: clicking #catalogBottomContactBtn did not scroll to #contact: ${JSON.stringify(contactVisible)}`,
    );

    assert(page.pageErrors.length === 0, `Page errors during R2: ${page.pageErrors.join(' | ')}`);
    assert(page.consoleErrors.length === 0, `Console errors during R2: ${page.consoleErrors.join(' | ')}`);
    console.log('  PASS R2 (Screenshots 1-4 & Booking Removal)');
  } finally {
    await page.dispose();
  }
}

async function runR3LocalizationAndResponsive(cdp) {
  console.log('Running R3: Localization, Typography & Zero Overflow across 4 viewports x 3 languages...');
  const viewports = [
    { width: 360, height: 800, mobile: true },
    { width: 390, height: 844, mobile: true },
    { width: 768, height: 1024, mobile: true },
    { width: 1440, height: 900, mobile: false },
  ];
  const expectedHtmlLang = { tm: 'tk', ru: 'ru', en: 'en' };
  const page = await openIsolatedPage(cdp, {
    width: 1440,
    height: 900,
    languages: ['tk'],
  });

  try {
    await page.goto(BASE_URL);

    // Check document.fonts loaded cleanly with zero failed font faces
    const fontReport = await page.eval(`
      (async () => {
        await document.fonts.ready;
        const faces = Array.from(document.fonts);
        const errors = faces.filter((f) => f.status === 'error').map((f) => f.family + ':' + f.weight);
        const loadedFamilies = Array.from(new Set(faces.filter((f) => f.status === 'loaded').map((f) => f.family.replace(/['"]/g, ''))));
        return { total: faces.length, errors, loadedFamilies };
      })()
    `);
    assert(fontReport.errors.length === 0, `Failed font loads: ${fontReport.errors.join(', ')}`);

    for (const vp of viewports) {
      await page.setViewport(vp.width, vp.height, vp.mobile);
      for (const lang of ['tm', 'ru', 'en']) {
        await page.eval(`window.YAGTY_APP.setLang(${JSON.stringify(lang)}, { persist: false })`);
        await sleep(120);

        // On desktop, also open Favorites modal with 1 item so dynamic qty/remove ARIA attributes are audited
        if (vp.width === 1440 && lang !== 'en') {
          const favCheck = await page.eval(`
            (async () => {
              const firstFav = document.querySelector('#catalogGrid .product-card__fav-btn');
              if (firstFav && !firstFav.classList.contains('is-favorited')) firstFav.click();
              document.getElementById('favoritesToggleBtn')?.click();
              await new Promise((r) => setTimeout(r, 80));
              const modal = document.getElementById('favoritesModal');
              const items = document.querySelectorAll('#favoritesList .fav-item');
              const qtyGroup = document.querySelector('#favoritesList .fav-qty');
              const decBtn = document.querySelector('#favoritesList [data-fav-dec]');
              const incBtn = document.querySelector('#favoritesList [data-fav-inc]');
              const remBtn = document.querySelector('#favoritesList [data-remove-fav]');
              const a11y = window.YAGTY_DATA?.TRANSLATIONS?.[${JSON.stringify(lang)}]?.a11y || {};
              return {
                modalOpen: Boolean(modal && !modal.hidden),
                itemCount: items.length,
                qtyAria: qtyGroup?.getAttribute('aria-label') || '',
                decAria: decBtn?.getAttribute('aria-label') || '',
                incAria: incBtn?.getAttribute('aria-label') || '',
                remAria: remBtn?.getAttribute('aria-label') || '',
                expected: {
                  qtyAria: a11y.qtyLabel || '',
                  decAria: a11y.qtyDec || '',
                  incAria: a11y.qtyInc || '',
                  remAria: a11y.removeItem || '',
                },
              };
            })()
          `);
          assert(
            favCheck.modalOpen && favCheck.itemCount >= 1,
            `R3 (${lang}): #favoritesModal did not open with .fav-item rows: ${JSON.stringify(favCheck)}`,
          );
          assert(
            favCheck.qtyAria === favCheck.expected.qtyAria &&
              favCheck.decAria === favCheck.expected.decAria &&
              favCheck.incAria === favCheck.expected.incAria &&
              favCheck.remAria === favCheck.expected.remAria,
            `R3 (${lang}): #favoritesList dynamic ARIA mismatch: ${JSON.stringify(favCheck)}`,
          );
        }

        const audit = await page.eval(`
          (() => {
            const lang = ${JSON.stringify(lang)};
            const htmlLang = document.documentElement.getAttribute('lang');
            const docOverflow = document.documentElement.scrollWidth > window.innerWidth;
            const docScrollW = document.documentElement.scrollWidth;
            const winW = window.innerWidth;

            const selectors = [
              'button',
              'a.btn',
              '.filter-pill',
              '.model-tab',
              '.seg-btn',
              '.nav__link',
              '.dock-btn',
              '.ys-select__trigger',
              '#catalogBottomContactBtn',
              '#calcFilterBtn',
              '#calcResetBtn',
            ].join(',');

            const overflows = [];
            for (const el of document.querySelectorAll(selectors)) {
              if (!el.offsetParent && getComputedStyle(el).position !== 'fixed') continue;
              const r = el.getBoundingClientRect();
              if (r.width === 0 || r.height === 0) continue;
              // Skip horizontally scrollable containers' offscreen tabs unless the tab itself clips text
              const inScrollableTabs = Boolean(el.closest('#modelTabsList'));
              if (el.scrollWidth > el.clientWidth + 1) {
                overflows.push({
                  id: el.id || el.className,
                  text: (el.textContent || '').trim().slice(0, 40),
                  scrollW: el.scrollWidth,
                  clientW: el.clientWidth,
                });
              }
              if (!inScrollableTabs && r.right > window.innerWidth + 1) {
                overflows.push({
                  id: el.id || el.className,
                  text: (el.textContent || '').trim().slice(0, 40),
                  right: Math.round(r.right),
                  winW: window.innerWidth,
                });
              }
            }

            // Check for hardcoded English aria-label / title leaks on localized controls when lang !== 'en'
            const englishLeaks = [];
            if (lang !== 'en') {
              const forbiddenEnglish = new Set([
                'zoom in',
                'zoom out',
                'reset view',
                'fullscreen',
                'close',
                'previous models',
                'next models',
                'light tone',
                'light temperature',
                '3d chandelier models',
                'staff portal',
                'quantity',
                'decrease',
                'increase',
                'remove',
                'play',
                'mute',
                'open navigation',
                'close navigation',
              ]);
              for (const el of document.querySelectorAll('[aria-label], [title]')) {
                for (const attr of ['aria-label', 'title']) {
                  const val = (el.getAttribute(attr) || '').trim().toLowerCase();
                  if (val && forbiddenEnglish.has(val)) {
                    englishLeaks.push({ tag: el.tagName, id: el.id, attr, val });
                  }
                }
              }
            }

            return { htmlLang, docOverflow, docScrollW, winW, overflows, englishLeaks };
          })()
        `);

        assert(
          audit.htmlLang === expectedHtmlLang[lang],
          `R3 (${lang} @ ${vp.width}x${vp.height}): expected html[lang="${expectedHtmlLang[lang]}"], got "${audit.htmlLang}"`,
        );
        assert(
          !audit.docOverflow,
          `R3 (${lang} @ ${vp.width}x${vp.height}): horizontal page overflow scrollWidth=${audit.docScrollW} > innerWidth=${audit.winW}`,
        );
        assert(
          audit.overflows.length === 0,
          `R3 (${lang} @ ${vp.width}x${vp.height}): button/control overflows: ${JSON.stringify(audit.overflows.slice(0, 5))}`,
        );
        assert(
          audit.englishLeaks.length === 0,
          `R3 (${lang} @ ${vp.width}x${vp.height}): hardcoded English aria-label/title leaks: ${JSON.stringify(audit.englishLeaks)}`,
        );

        if (vp.width === 1440 && lang !== 'en') {
          await page.eval(`
            (() => {
              document.querySelector('[data-close-modal="favoritesModal"]')?.click();
              const activeFav = document.querySelector('#catalogGrid .product-card__fav-btn.is-favorited');
              if (activeFav) activeFav.click();
            })()
          `);
          await sleep(60);
        }
      }
    }

    assert(page.pageErrors.length === 0, `Page errors during R3: ${page.pageErrors.join(' | ')}`);
    assert(page.consoleErrors.length === 0, `Console errors during R3: ${page.consoleErrors.join(' | ')}`);
    console.log(
      `  PASS R3 (12 viewport/lang checks, loaded fonts: ${fontReport.loadedFamilies.join(', ') || 'system'})`,
    );
  } finally {
    await page.dispose();
  }
}

async function runR4LanguageAutoDetection(cdp) {
  console.log('Running R4: Automatic Browser-Language Detection & Persistence...');
  const cases = [
    { langs: ['ru-RU'], expectedApp: 'ru', expectedHtml: 'ru' },
    { langs: ['tk'], expectedApp: 'tm', expectedHtml: 'tk' },
    { langs: ['tr-TR'], expectedApp: 'tm', expectedHtml: 'tk' },
    { langs: ['kk-KZ'], expectedApp: 'tm', expectedHtml: 'tk' },
    { langs: ['uz-UZ'], expectedApp: 'tm', expectedHtml: 'tk' },
    { langs: ['ps-AF'], expectedApp: 'tm', expectedHtml: 'tk' },
    { langs: ['prs'], expectedApp: 'tm', expectedHtml: 'tk' },
    { langs: ['fa-AF'], expectedApp: 'tm', expectedHtml: 'tk' },
    { langs: ['fa-Arab-AF'], expectedApp: 'tm', expectedHtml: 'tk' },
    { langs: ['fa-IR'], expectedApp: 'en', expectedHtml: 'en' },
    { langs: ['ar-SA'], expectedApp: 'en', expectedHtml: 'en' },
    { langs: ['en-US'], expectedApp: 'en', expectedHtml: 'en' },
    { langs: ['de-DE'], expectedApp: 'en', expectedHtml: 'en' },
  ];

  for (const tc of cases) {
    const page = await openIsolatedPage(cdp, {
      width: 1280,
      height: 800,
      languages: tc.langs,
      locale: tc.langs[0],
      blockExternalFonts: true,
    });
    try {
      await page.goto(BASE_URL);
      const res = await page.eval(`
        (() => ({
          appLang: window.YAGTY_APP.getLang(),
          htmlLang: document.documentElement.getAttribute('lang'),
          stored: window.localStorage.getItem('yagty_saher_lang'),
        }))()
      `);
      assert(
        res.appLang === tc.expectedApp && res.htmlLang === tc.expectedHtml,
        `R4 ${JSON.stringify(tc.langs)}: expected (${tc.expectedApp}, ${tc.expectedHtml}), got ${JSON.stringify(res)}`,
      );
      assert(
        res.stored === null,
        `R4 ${JSON.stringify(tc.langs)}: auto-detection must NOT write localStorage on first visit, got ${res.stored}`,
      );
    } finally {
      await page.dispose();
    }
  }

  // Regression: R4 prototype-pollution guard ('toString' in localStorage must NOT bypass TRANSLATIONS check)
  const protoPage = await openIsolatedPage(cdp, {
    width: 1280,
    height: 800,
    languages: ['ru-RU'],
    locale: 'ru-RU',
    blockExternalFonts: true,
  });
  try {
    await protoPage.send('Page.addScriptToEvaluateOnNewDocument', {
      source: `try { localStorage.setItem('yagty_saher_lang', 'toString'); } catch {}`,
    });
    await protoPage.goto(BASE_URL);
    const protoRes = await protoPage.eval(`
      ({ appLang: window.YAGTY_APP.getLang(), htmlLang: document.documentElement.getAttribute('lang') })
    `);
    assert(
      protoRes.appLang === 'ru' && protoRes.htmlLang === 'ru',
      `R4 prototype-pollution guard failed for stored='toString': ${JSON.stringify(protoRes)}`,
    );
  } finally {
    await protoPage.dispose();
  }

  // Verify manual click on .lang-btn persists to localStorage and survives reload under different browser locale
  const persistPage = await openIsolatedPage(cdp, {
    width: 1280,
    height: 800,
    languages: ['en-US'],
    locale: 'en-US',
    blockExternalFonts: true,
  });
  try {
    await persistPage.goto(BASE_URL);
    const initial = await persistPage.eval(`
      ({ lang: window.YAGTY_APP.getLang(), stored: localStorage.getItem('yagty_saher_lang') })
    `);
    assert(initial.lang === 'en' && initial.stored === null, `Expected initial en / null, got ${JSON.stringify(initial)}`);

    await persistPage.eval(`document.querySelector('.lang-btn[data-lang="ru"]').click()`);
    await sleep(100);
    const afterClick = await persistPage.eval(`
      ({ lang: window.YAGTY_APP.getLang(), htmlLang: document.documentElement.getAttribute('lang'), stored: localStorage.getItem('yagty_saher_lang') })
    `);
    assert(
      afterClick.lang === 'ru' && afterClick.htmlLang === 'ru' && afterClick.stored === 'ru',
      `Manual click did not persist ru: ${JSON.stringify(afterClick)}`,
    );

    await persistPage.reload();
    const afterReload = await persistPage.eval(`
      ({ lang: window.YAGTY_APP.getLang(), htmlLang: document.documentElement.getAttribute('lang'), stored: localStorage.getItem('yagty_saher_lang') })
    `);
    assert(
      afterReload.lang === 'ru' && afterReload.htmlLang === 'ru' && afterReload.stored === 'ru',
      `Persisted language did not survive reload under en-US locale: ${JSON.stringify(afterReload)}`,
    );
    console.log(`  PASS R4 (${cases.length} locale mappings + localStorage persistence across reload)`);
  } finally {
    await persistPage.dispose();
  }
}

async function main() {
  const health = await waitForHttpJson(`${BASE_URL}/api/health`, 10000);
  assert(health && health.ok === true, `Server /api/health failed at ${BASE_URL}`);

  const { proc, cdp, userDataDir } = await launchEdge();
  try {
    await runR1PerformanceAnd3D(cdp);
    await runR2ScreenshotsAndBookingRemoval(cdp);
    await runR3LocalizationAndResponsive(cdp);
    await runR4LanguageAutoDetection(cdp);
    console.log('ALL EDGE CDP ACCEPTANCE CHECKS PASSED');
  } finally {
    cdp.close();
    try {
      proc.kill();
    } catch {
      // ignore
    }
    await sleep(250);
    try {
      fs.rmSync(userDataDir, { recursive: true, force: true });
    } catch {
      // ignore cleanup lock on Windows
    }
  }
}

main().catch((err) => {
  console.error(err && err.stack ? err.stack : String(err));
  process.exit(1);
});
