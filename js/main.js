/* ==========================================================================
   ÝAGTY ŞÄHER — Ana Uygulama Mantığı (OPTIMIZED GLB + Live Server + file://)
   - Three.js 3D Showroom (OrbitControls + GLTFLoader + YagtyPostFX AgX/Karis Bloom)
   - Optimize edilmiş Blender modelleri: OPTIMIZED/avize1..8.glb (.glb.js) & models_3d_new/*.glb
   - Lazy-init (IntersectionObserver + etkileşim anında başlatma) & idle prefetch
   - Gerçek Çift Kanallı LED Işık Kontrolü: Soğuk (6000K) / Sıcak (3000K) / Dual
   - Uyarlanabilir GPU Kalite Katmanı, Zero-GC döngü, tam GPU dispose()
   - Filtrelenebilir Katalog, Erişilebilir Modal (Focus Trap), Kompakt Video
   ========================================================================== */

(function () {
  'use strict';

  const DATA = window.YAGTY_DATA;
  if (!DATA || !DATA.TRANSLATIONS || !DATA.CATEGORY_LABELS || !DATA.PRODUCTS) {
    return;
  }
  const { TRANSLATIONS, CATEGORY_LABELS, PRODUCTS } = DATA;
  const STORAGE_LANG_KEY = 'yagty_saher_lang';
  const STORAGE_FAV_KEY = 'yagty_saher_favorites';
  const STORAGE_THEME_KEY = 'yagty_saher_theme';
  const VALID_THEMES = ['obsidian', 'ivory', 'emerald'];
  const THEME_META_COLORS = {
    obsidian: '#0c0b0a',
    ivory: '#f7f3ec',
    emerald: '#0d241c',
  };
  let themeSwitchTimer = null;
  let WHATSAPP_NUMBER = '99363752949';
  let siteSettings = null;
  const MAX_CUSTOM_GLB_BYTES = 50 * 1024 * 1024;

  const MODEL_SHORTCUT_PATHS = {
    '1': 'OPTIMIZED/avize1.glb',
    '2': 'OPTIMIZED/avize2.glb',
    '4': 'OPTIMIZED/avize4.glb',
    '7': 'OPTIMIZED/avize7.glb',
    '8': 'OPTIMIZED/avize8.glb',
  };

  const NEW_BADGE_TTL_SEC = 24 * 3600;
  let serverClockOffsetMs = 0;
  let newBadgeExpiryTimer = null;

  function getProductNewUntilSec(item) {
    if (!item) return 0;
    const explicit = Number(item.new_until);
    if (Number.isFinite(explicit) && explicit > 0) return explicit;
    const created = Number(item.created_at);
    if (Number.isFinite(created) && created > 0) return created + NEW_BADGE_TTL_SEC;
    return 0;
  }

  function isProductNew(item) {
    const untilSec = getProductNewUntilSec(item);
    if (untilSec > 0) {
      const nowSec = (Date.now() + serverClockOffsetMs) / 1000;
      return nowSec < untilSec;
    }
    return Boolean(item && item.is_new);
  }

  function scheduleNewBadgeExpiry() {
    if (newBadgeExpiryTimer) {
      window.clearTimeout(newBadgeExpiryTimer);
      newBadgeExpiryTimer = null;
    }
    const nowSec = (Date.now() + serverClockOffsetMs) / 1000;
    let earliestUntil = Infinity;
    for (let i = 0; i < catalogProducts.length; i += 1) {
      const untilSec = getProductNewUntilSec(catalogProducts[i]);
      if (untilSec > nowSec && untilSec < earliestUntil) {
        earliestUntil = untilSec;
      }
    }
    if (!Number.isFinite(earliestUntil)) return;
    const delayMs = Math.max(500, Math.ceil((earliestUntil - nowSec) * 1000) + 250);
    if (delayMs > 2147483647) return;
    newBadgeExpiryTimer = window.setTimeout(() => {
      newBadgeExpiryTimer = null;
      renderCatalog();
      if (state.activeProductId) {
        populateModal(state.activeProductId);
      }
    }, delayMs);
  }

  function normalizeProduct(p) {
    const normalizeI18n = (val) => {
      if (!val) return { tm: '', ru: '', en: '' };
      if (typeof val === 'string') return { tm: val, ru: val, en: val };
      return {
        tm: val.tm || '',
        ru: val.ru || val.tm || '',
        en: val.en || val.tm || '',
      };
    };
    const nameObj = normalizeI18n(p.name);
    const matObj = normalizeI18n(p.material);
    const descObj = normalizeI18n(p.desc);
    const createdAt = Number(p.created_at) || 0;
    const newUntil = Number(p.new_until) || (createdAt > 0 ? createdAt + NEW_BADGE_TTL_SEC : 0);
    return {
      ...p,
      in_stock: p.in_stock !== false,
      on_sale: Boolean(p.on_sale),
      old_price: String(p.old_price || '').trim(),
      discount_percent: Number.isFinite(Number(p.discount_percent)) ? Math.max(0, Math.min(95, Math.round(Number(p.discount_percent)))) : 0,
      created_at: createdAt,
      new_until: newUntil,
      is_new: Boolean(p.is_new),
      glbPath: p.glbPath || p.glb_path || (p.model3d && MODEL_SHORTCUT_PATHS[p.model3d]) || null,
      gallery: Array.isArray(p.gallery) ? p.gallery.filter((u) => typeof u === 'string' && u.trim()) : [],
      rooms: Array.isArray(p.rooms) ? p.rooms.filter((r) => typeof r === 'string') : [],
      weight: p.weight || '',
      drop_range: p.drop_range || '',
      ceiling_type: normalizeI18n(p.ceiling_type),
      control: normalizeI18n(p.control),
      warranty: normalizeI18n(p.warranty),
      name: nameObj,
      material: matObj,
      desc: descObj,
    };
  }

  let catalogProducts = PRODUCTS.map(normalizeProduct);
  const STORAGE_FAV_QTY_KEY = 'yagty_saher_fav_qty';

  function loadStoredFavQty() {
    try {
      const raw = safeGetStorage(STORAGE_FAV_QTY_KEY);
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }

  function saveStoredFavQty(map) {
    safeSetStorage(STORAGE_FAV_QTY_KEY, JSON.stringify(map));
  }

  function parsePriceNumber(priceStr) {
    if (!priceStr) return 0;
    const digits = String(priceStr).replace(/[^\d]/g, '');
    return digits ? parseInt(digits, 10) : 0;
  }

  function formatTmtPrice(amount) {
    const n = Math.max(0, Math.round(Number(amount) || 0));
    return `${String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} TMT`;
  }

  function loadStoredFavorites() {
    try {
      const raw = safeGetStorage(STORAGE_FAV_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.map(String) : [];
    } catch {
      return [];
    }
  }

  function saveStoredFavorites(ids) {
    safeSetStorage(STORAGE_FAV_KEY, JSON.stringify(ids));
  }

  function showToast(message, type) {
    const container = document.getElementById('toastContainer');
    if (!container || !message) return;
    const toast = document.createElement('div');
    toast.className = `toast${type ? ` toast--${type}` : ''}`;
    toast.setAttribute('role', 'status');
    toast.innerHTML = `<span class="toast__dot" aria-hidden="true"></span><span>${escapeHtml(message)}</span>`;
    container.appendChild(toast);
    window.setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transform = 'translateY(-6px)';
      toast.style.transition = 'opacity 0.25s ease, transform 0.25s ease';
      window.setTimeout(() => toast.remove(), 260);
    }, 3600);
  }

  function safeGetStorage(key) {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  }

  function safeSetStorage(key, value) {
    try {
      window.localStorage.setItem(key, value);
    } catch {
      // Ignore restricted storage environments
    }
  }

  const reducedMotionQuery =
    typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)')
      : null;

  function prefersReducedMotion() {
    return Boolean(reducedMotionQuery && reducedMotionQuery.matches);
  }

  function detectBrowserLanguage(langsOverride) {
    const rawList = Array.isArray(langsOverride) && langsOverride.length
      ? langsOverride
      : (Array.isArray(navigator.languages) && navigator.languages.length
          ? navigator.languages
          : [navigator.language || navigator.userLanguage || '']);

    for (let i = 0; i < rawList.length; i += 1) {
      const raw = rawList[i];
      if (!raw || typeof raw !== 'string') continue;
      const tag = raw.trim().toLowerCase().replace(/_/g, '-');
      if (!tag) continue;
      const parts = tag.split('-');
      const primary = parts[0];

      // Russian phones/browsers -> Russian
      if (primary === 'ru') return 'ru';

      // Turkmen, Turkish, Kazakh, Uzbek, and Afghan (Pashto / Dari / fa-AF) -> Turkmen
      if (
        primary === 'tk' ||
        primary === 'tm' ||
        primary === 'tr' ||
        primary === 'kk' ||
        primary === 'kz' ||
        primary === 'uz' ||
        primary === 'ps' ||
        primary === 'prs' ||
        (primary === 'fa' && parts.includes('af'))
      ) {
        return 'tm';
      }

      // All other locales (Iran fa-IR, Arabic ar*, English en*, etc.) -> English
      return 'en';
    }
    return 'en';
  }

  window.__YS_DETECT_BROWSER_LANG = detectBrowserLanguage;

  function hasOwnTranslation(lang) {
    return typeof lang === 'string' && Object.prototype.hasOwnProperty.call(TRANSLATIONS, lang);
  }

  function resolveInitialLanguage() {
    const stored = safeGetStorage(STORAGE_LANG_KEY);
    if (hasOwnTranslation(stored)) {
      return stored;
    }
    return detectBrowserLanguage();
  }

  function resolveInitialTheme() {
    try {
      const q = (new URLSearchParams(window.location.search).get('theme') || '').toLowerCase();
      if (VALID_THEMES.includes(q)) return q;
    } catch {}
    const attr = (document.documentElement.getAttribute('data-theme') || '').toLowerCase();
    if (VALID_THEMES.includes(attr)) return attr;
    const stored = (safeGetStorage(STORAGE_THEME_KEY) || '').toLowerCase();
    if (VALID_THEMES.includes(stored)) return stored;
    return 'obsidian';
  }

  const state = {
    lang: resolveInitialLanguage(),
    theme: resolveInitialTheme(),
    category: 'all',
    searchQuery: '',
    sortBy: 'featured',
    inStockOnly: false,
    salePriceMin: null,
    salePriceMax: null,
    saleMinDiscount: 0,
    saleBounds: { min: 0, max: 50000 },
    activeProductId: null,
    modalTemp: 'dual',
    activeModelId: '1',
    heroPiece: '1',
    heroTemp: 'dual',
    lightTemp: 'dual', // 'cool' | 'warm' | 'dual'
    autoRotate: !prefersReducedMotion(),
    viewerSourceMode: 'demo', // 'demo' | 'local' | 'custom'
    customFileName: '',
    customModelSpec: '',
    customModelIsCatalog: false,
    activeCustomGlbUrl: '',
    favorites: [],
    favoriteQty: {},
    calcFilterActive: false,
    calcInteracted: false,
    calc: {
      width: 5.0,
      length: 6.0,
      ceiling: 3.2,
      area: 30,
      idealDiam: 92,
      minDiam: 80,
      maxDiam: 104,
      minDrop: 70,
      maxDrop: 105,
      isDuplex: false,
    },
  };
  state.favorites = loadStoredFavorites();
  state.favoriteQty = loadStoredFavQty();

  if (!hasOwnTranslation(state.lang)) {
    state.lang = 'en';
  }
  window.__YS_INITIAL_LANG = state.lang;
  window.__YS_ACTIVE_LANG = state.lang;

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  const iconSvgCache = {};
  function getLucideIconHtml(pascalName, fallbackLabel) {
    if (iconSvgCache[pascalName]) return iconSvgCache[pascalName];
    if (window.lucide && window.lucide.createElement && window.lucide.icons && window.lucide.icons[pascalName]) {
      try {
        const el = window.lucide.createElement(window.lucide.icons[pascalName]);
        el.setAttribute('aria-hidden', 'true');
        iconSvgCache[pascalName] = el.outerHTML;
        return iconSvgCache[pascalName];
      } catch {
        // Fallback below
      }
    }
    return fallbackLabel ? `<span aria-hidden="true">${escapeHtml(fallbackLabel)}</span>` : '';
  }

  /* ========================================================================
     1. I18N (TM / RU / EN) SYSTEM
     ======================================================================== */
  function getNested(obj, path) {
    return path.split('.').reduce((acc, part) => (acc ? acc[part] : undefined), obj);
  }

  function t(key) {
    const pack = hasOwnTranslation(state.lang) ? TRANSLATIONS[state.lang] : TRANSLATIONS.en;
    return getNested(pack, key) ?? key;
  }

  function applyLanguage(lang, opts) {
    if (!hasOwnTranslation(lang)) return;
    state.lang = lang;
    window.__YS_ACTIVE_LANG = lang;
    if (opts && opts.persist) {
      safeSetStorage(STORAGE_LANG_KEY, lang);
    }
    const htmlLang = lang === 'tm' ? 'tk' : lang === 'ru' ? 'ru' : 'en';
    document.documentElement.lang = htmlLang;
    document.title = t('meta.title');

    document.querySelectorAll('[data-i18n]').forEach((el) => {
      const key = el.getAttribute('data-i18n');
      const translated = t(key);
      if (translated) {
        el.textContent = translated;
        if (el._ysScrubWords) el._ysScrubWords = null;
      }
    });

    document.querySelectorAll('[data-i18n-aria]').forEach((el) => {
      const key = el.getAttribute('data-i18n-aria');
      const translated = t(key);
      if (translated) {
        el.setAttribute('aria-label', translated);
      }
    });

    document.querySelectorAll('[data-i18n-title]').forEach((el) => {
      const key = el.getAttribute('data-i18n-title');
      const translated = t(key);
      if (translated) {
        el.setAttribute('title', translated);
      }
    });

    const menuToggleBtn = document.getElementById('menuToggle');
    if (menuToggleBtn && menuToggleBtn.getAttribute('aria-expanded') === 'true') {
      menuToggleBtn.setAttribute('aria-label', t('a11y.closeMenu'));
    }

    document.querySelectorAll('[data-i18n-placeholder]').forEach((el) => {
      const key = el.getAttribute('data-i18n-placeholder');
      const translated = t(key);
      if (translated) {
        el.setAttribute('placeholder', translated);
      }
    });

    document.querySelectorAll('[data-i18n-alt]').forEach((el) => {
      const key = el.getAttribute('data-i18n-alt');
      const translated = t(key);
      if (translated) {
        el.setAttribute('alt', translated);
      }
    });

    const heroImg = document.getElementById('heroSculptureImg');
    if (heroImg) {
      const piece = HERO_PIECE_MAP[state.heroPiece] || HERO_PIECE_MAP['1'];
      const prod = catalogProducts.find((p) => p.id === piece.productId) || PRODUCTS.find((p) => p.id === piece.productId);
      if (prod) heroImg.alt = `Ýagty Şäher — ${prod.name[state.lang] || prod.name.tm}`;
    }

    document.querySelectorAll('.lang-btn').forEach((btn) => {
      const isMatch = btn.dataset.lang === lang;
      btn.classList.toggle('is-active', isMatch);
      btn.setAttribute('aria-pressed', String(isMatch));
    });

    updateViewerMeta();
    syncHeroStageUI();
    updateFullscreenButtonLabel();
    updateCalculatorOutputs();
    syncCustomSortDropdownUI();
    renderCatalog();
    syncFavoritesUI();
    if (state.activeProductId) {
      populateModal(state.activeProductId);
    }
    if (siteSettings) {
      applySiteSettings(siteSettings);
    }
    window.dispatchEvent(new CustomEvent('yagty:langchange', { detail: { lang } }));
  }

  /* ========================================================================
     2. NAVIGATION & SCROLL REVEAL
     ======================================================================== */
  function initNavigation() {
    const navbar = document.getElementById('navbar');
    const menuToggle = document.getElementById('menuToggle');
    const mobileNav = document.getElementById('mobileNav');

    if (navbar) {
      window.addEventListener(
        'scroll',
        () => {
          navbar.classList.toggle('is-scrolled', window.scrollY > 24);
        },
        { passive: true }
      );
    }

    function closeMobileNav() {
      if (!mobileNav || !menuToggle) return;
      mobileNav.classList.remove('is-open');
      menuToggle.setAttribute('aria-expanded', 'false');
      menuToggle.setAttribute('aria-label', t('a11y.openMenu'));
    }

    if (menuToggle && mobileNav) {
      menuToggle.addEventListener('click', () => {
        const isOpen = mobileNav.classList.toggle('is-open');
        menuToggle.setAttribute('aria-expanded', String(isOpen));
        menuToggle.setAttribute('aria-label', t(isOpen ? 'a11y.closeMenu' : 'a11y.openMenu'));
      });

      mobileNav.querySelectorAll('a').forEach((link) => {
        link.addEventListener('click', closeMobileNav);
      });

      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && mobileNav.classList.contains('is-open')) {
          closeMobileNav();
          menuToggle.focus();
        }
      });
    }

    document.querySelectorAll('.lang-btn').forEach((btn) => {
      btn.addEventListener('click', () => applyLanguage(btn.dataset.lang, { persist: true }));
    });

    document.querySelectorAll('[data-theme-pick]').forEach((btn) => {
      btn.addEventListener('click', () => {
        applyTheme(btn.getAttribute('data-theme-pick'), { persist: true, animate: true });
      });
    });
  }

  function getViewportBgGlow(lightMode, themeName) {
    const preset = LIGHT_PRESETS[lightMode] || LIGHT_PRESETS.dual;
    if (themeName === 'emerald') {
      if (lightMode === 'cool') {
        return 'radial-gradient(circle at 50% 48%, rgba(120, 195, 225, 0.08) 0%, rgba(10, 30, 23, 0.98) 46%, #061510 100%)';
      }
      if (lightMode === 'warm') {
        return 'radial-gradient(circle at 50% 48%, rgba(235, 180, 72, 0.09) 0%, rgba(12, 32, 24, 0.98) 46%, #061510 100%)';
      }
      return 'radial-gradient(circle at 50% 48%, rgba(224, 194, 118, 0.08) 0%, rgba(11, 31, 24, 0.98) 46%, #061510 100%)';
    }
    return preset.bgGlow;
  }

  function applyTheme(theme, opts) {
    const normalized = typeof theme === 'string' ? theme.toLowerCase() : 'obsidian';
    const nextTheme = VALID_THEMES.includes(normalized) ? normalized : 'obsidian';
    const shouldAnimate = Boolean(opts && opts.animate) && !prefersReducedMotion();

    if (shouldAnimate) {
      document.documentElement.classList.add('is-theme-switching');
      if (themeSwitchTimer) window.clearTimeout(themeSwitchTimer);
      themeSwitchTimer = window.setTimeout(() => {
        document.documentElement.classList.remove('is-theme-switching');
        themeSwitchTimer = null;
      }, 360);
    }

    state.theme = nextTheme;
    document.documentElement.setAttribute('data-theme', nextTheme);

    if (opts && opts.persist) {
      safeSetStorage(STORAGE_THEME_KEY, nextTheme);
    }

    const themeMeta = document.querySelector('meta[name="theme-color"]');
    if (themeMeta && THEME_META_COLORS[nextTheme]) {
      themeMeta.setAttribute('content', THEME_META_COLORS[nextTheme]);
    }

    document.querySelectorAll('[data-theme-pick]').forEach((btn) => {
      const isMatch = btn.getAttribute('data-theme-pick') === nextTheme;
      btn.classList.toggle('is-active', isMatch);
      btn.setAttribute('aria-pressed', String(isMatch));
    });

    const viewport = document.getElementById('threeViewport');
    if (viewport) {
      viewport.style.background = getViewportBgGlow(state.lightTemp, nextTheme);
    }

    window.dispatchEvent(new CustomEvent('yagty:themechange', { detail: { theme: nextTheme } }));
  }

  function initScrollReveal() {
    const items = Array.from(document.querySelectorAll('.reveal'));
    if (prefersReducedMotion() || !('IntersectionObserver' in window)) {
      items.forEach((el) => el.classList.add('is-visible'));
      return;
    }

    document.documentElement.classList.add('js-reveal');
    const pending = new Set(items);

    function revealEl(el) {
      el.classList.add('is-visible');
      pending.delete(el);
    }

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            revealEl(entry.target);
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.01, rootMargin: '180px 0px 180px 0px' }
    );

    function checkVisibleNow() {
      const vh = window.innerHeight || 900;
      pending.forEach((el) => {
        const rect = el.getBoundingClientRect();
        if (rect.top < vh * 1.15 && rect.bottom > -120) {
          revealEl(el);
          observer.unobserve(el);
        }
      });
      if (pending.size === 0) {
        window.removeEventListener('scroll', checkVisibleNow);
        window.removeEventListener('hashchange', checkVisibleNow);
      }
    }

    items.forEach((el) => {
      const rect = el.getBoundingClientRect();
      if (rect.top < window.innerHeight * 1.15) {
        revealEl(el);
      } else {
        observer.observe(el);
      }
    });

    if (pending.size > 0) {
      window.addEventListener('scroll', checkVisibleNow, { passive: true });
      window.addEventListener('hashchange', checkVisibleNow);
    }
  }

  /* ========================================================================
     2B. KINETIC SCROLL TYPOGRAPHY ENGINE
         - Masked word-by-word curtain reveals (Luminaire Authentik style)
         - Scroll-scrubbed reading illumination for editorial descriptions
         - Scroll-reactive editorial typography ribbon (localized TM/RU/EN)
         - Automatic re-sync on language or live settings updates
     ======================================================================== */
  const KINETIC_BAND_ITEMS = {
    tm: [
      { text: 'K9 Optik Kristal', italic: false },
      { text: '360° Interaktiw 3D Sergi', italic: true },
      { text: 'Şampan Altyny Karkas', italic: false },
      { text: 'Aşgabat · Ýagty Şäher', italic: true },
      { text: 'Belent Dubleks Kaskadlar', italic: false },
      { text: 'Ýerinde Ölçeg & Gurnama', italic: true },
    ],
    ru: [
      { text: 'Оптический Хрусталь K9', italic: false },
      { text: 'Интерактивный 3D-Шоурум 360°', italic: true },
      { text: 'Каркасы Шампань-Золото', italic: false },
      { text: 'Ашхабад · Ýagty Şäher', italic: true },
      { text: 'Высокие Дуплекс-Каскады', italic: false },
      { text: 'Замер и Монтаж Мастером', italic: true },
    ],
    en: [
      { text: 'K9 Optical Crystal', italic: false },
      { text: '360° Interactive 3D Showroom', italic: true },
      { text: 'Champagne Gold Frames', italic: false },
      { text: 'Ashgabat · Ýagty Şäher', italic: true },
      { text: 'High-Ceiling Duplex Cascades', italic: false },
      { text: 'On-Site Measurement & Installation', italic: true },
    ],
  };

  function initKineticTypography() {
    const reduced = prefersReducedMotion();
    const targets = Array.from(document.querySelectorAll('[data-text-reveal]'));
    const bandEl = document.getElementById('ysKineticBand');
    const trackEl = document.getElementById('ysKineticTrack');

    let bandLoopWidth = 0;
    let bandOffset = 0;
    let bandVelocity = 0;
    let bandVisible = true;
    let bandRaf = null;
    let lastScrollY = window.scrollY || 0;

    function buildKineticBand(lang) {
      if (!trackEl) return;
      const items = KINETIC_BAND_ITEMS[lang] || KINETIC_BAND_ITEMS.tm;
      const makeChunk = () =>
        items
          .map(
            (item) =>
              `<span class="ys-kinetic-item${item.italic ? ' ys-kinetic-item--italic' : ''}">${escapeHtml(item.text)}</span><span class="ys-kinetic-sep" aria-hidden="true"></span>`
          )
          .join('');
      // Duplicate twice for seamless infinite loop
      trackEl.innerHTML = makeChunk() + makeChunk();
      requestAnimationFrame(() => {
        if (!trackEl) return;
        bandLoopWidth = trackEl.scrollWidth / 2;
        if (bandLoopWidth > 0) {
          bandOffset = ((bandOffset % bandLoopWidth) + bandLoopWidth) % bandLoopWidth;
        }
      });
    }

    buildKineticBand(state.lang);

    if (reduced) {
      targets.forEach((el) => el.classList.add('is-text-visible'));
      window.addEventListener('yagty:langchange', (e) => {
        buildKineticBand((e.detail && e.detail.lang) || state.lang);
      });
      return;
    }

    document.documentElement.classList.add('js-kinetic-text');

    function splitElement(el) {
      const mode = el.getAttribute('data-text-reveal');
      const delay = parseInt(el.getAttribute('data-text-delay') || '0', 10);
      if (delay > 0) {
        el.style.setProperty('--ys-delay', `${delay}ms`);
      }

      if (mode !== 'curtain' && mode !== 'scrub') {
        return;
      }

      // Extract raw clean text (ignore previously generated spans if any)
      const currentText = (el.textContent || '').replace(/\s+/g, ' ').trim();
      if (!currentText) return;
      if (el.dataset.kineticBuilt === currentText && el.querySelector('.ys-tword, .ys-scrub-word')) {
        if (
          mode === 'scrub' &&
          (!Array.isArray(el._ysScrubWords) || !el._ysScrubWords.length || !el._ysScrubWords[0].isConnected)
        ) {
          el._ysScrubWords = Array.from(el.querySelectorAll('.ys-scrub-word'));
        }
        return;
      }

      el.dataset.kineticBuilt = currentText;
      el.setAttribute('aria-label', currentText);

      const words = currentText.split(' ');
      if (mode === 'curtain') {
        el.innerHTML = words
          .map((word, idx) => {
            const wi = Math.min(idx, 10);
            return `<span class="ys-tmask" aria-hidden="true"><span class="ys-tword" style="--wi:${wi}">${escapeHtml(word)}</span></span>`;
          })
          .join(' ');
      } else if (mode === 'scrub') {
        el.innerHTML = words
          .map((word) => `<span class="ys-scrub-word" aria-hidden="true">${escapeHtml(word)}</span>`)
          .join(' ');
        el._ysScrubWords = Array.from(el.querySelectorAll('.ys-scrub-word'));
      }
    }

    const revealTargets = [];
    const scrubTargets = [];
    const immediateTargets = [];

    targets.forEach((el) => {
      splitElement(el);
      const mode = el.getAttribute('data-text-reveal');
      if (mode === 'scrub') {
        scrubTargets.push(el);
      } else if (el.getAttribute('data-text-immediate') === 'true') {
        immediateTargets.push(el);
      } else {
        revealTargets.push(el);
      }
    });

    // Smooth opening hero curtain reveal on initial load
    const triggerImmediate = () => {
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          immediateTargets.forEach((el) => el.classList.add('is-text-visible'));
        });
      });
    };
    if (document.fonts && document.fonts.ready) {
      Promise.race([
        document.fonts.ready,
        new Promise((resolve) => setTimeout(resolve, 260)),
      ]).then(triggerImmediate);
    } else {
      triggerImmediate();
    }

    // Below-the-fold scroll-triggered curtain & eyebrow reveals
    let revealObserver = null;
    if ('IntersectionObserver' in window) {
      revealObserver = new IntersectionObserver(
        (entries) => {
          const vh = window.innerHeight || 900;
          entries.forEach((entry) => {
            if (entry.isIntersecting) {
              entry.target.classList.add('is-text-visible');
            } else if (entry.boundingClientRect.top > vh + 50) {
              // Re-arm quietly when scrolled back above so next downward scroll replays smoothly
              entry.target.classList.remove('is-text-visible');
            }
          });
        },
        { threshold: 0.12, rootMargin: '0px 0px -7% 0px' }
      );
      revealTargets.forEach((el) => revealObserver.observe(el));
    } else {
      revealTargets.forEach((el) => el.classList.add('is-text-visible'));
    }

    // Scroll-scrubbed reading illumination for editorial descriptions
    function updateScrubTargets() {
      const vh = window.innerHeight || 900;
      const startY = vh * 0.92;
      const endY = vh * 0.46;
      const span = Math.max(120, startY - endY);

      scrubTargets.forEach((el) => {
        const rect = el.getBoundingClientRect();
        if (rect.top > vh + 120) return;

        const cached = el._ysScrubWords;
        const words =
          Array.isArray(cached) && cached.length > 0 && cached[0].isConnected
            ? cached
            : (el._ysScrubWords = Array.from(el.querySelectorAll('.ys-scrub-word')));
        if (!words.length) return;

        if (rect.bottom < 0) {
          for (let i = 0; i < words.length; i += 1) {
            words[i].classList.add('is-lit');
          }
          return;
        }

        const rawProgress = (startY - rect.top) / span;
        const progress = Math.max(0, Math.min(1, rawProgress));
        const litCount = Math.round(progress * words.length);

        for (let i = 0; i < words.length; i += 1) {
          words[i].classList.toggle('is-lit', i < litCount);
        }
      });
    }

    // Also keep fallback reveal sync on scroll for fast jumps / anchor links
    let scrollRaf = null;
    function onScrollFrame() {
      scrollRaf = null;
      const nowY = window.scrollY || 0;
      const delta = nowY - lastScrollY;
      lastScrollY = nowY;

      if (Math.abs(delta) > 0.2) {
        bandVelocity += Math.max(-24, Math.min(24, delta * 0.18));
      }

      const vh = window.innerHeight || 900;
      revealTargets.forEach((el) => {
        const rect = el.getBoundingClientRect();
        if (rect.top < vh * 0.93) {
          el.classList.add('is-text-visible');
        }
      });

      updateScrubTargets();
    }

    window.addEventListener(
      'scroll',
      () => {
        if (!scrollRaf) {
          scrollRaf = requestAnimationFrame(onScrollFrame);
        }
      },
      { passive: true }
    );

    window.addEventListener(
      'resize',
      () => {
        if (trackEl) {
          bandLoopWidth = trackEl.scrollWidth / 2;
        }
        updateScrubTargets();
      },
      { passive: true }
    );

    // Pause ribbon RAF when off-screen or tab hidden
    if (bandEl && 'IntersectionObserver' in window) {
      const bandObs = new IntersectionObserver(
        (entries) => {
          bandVisible = entries.some((e) => e.isIntersecting);
          if (bandVisible && !document.hidden && !bandRaf) {
            bandRaf = requestAnimationFrame(tickKineticBand);
          }
        },
        { rootMargin: '120px 0px 120px 0px' }
      );
      bandObs.observe(bandEl);
    }

    function tickKineticBand() {
      if (!trackEl || !bandVisible || document.hidden) {
        bandRaf = null;
        return;
      }
      if (bandLoopWidth > 0) {
        bandOffset += 0.34 + bandVelocity;
        bandVelocity *= 0.91;
        if (Math.abs(bandVelocity) < 0.01) bandVelocity = 0;
        bandOffset = ((bandOffset % bandLoopWidth) + bandLoopWidth) % bandLoopWidth;
        trackEl.style.transform = `translate3d(${-bandOffset.toFixed(2)}px, 0, 0)`;
      }
      bandRaf = requestAnimationFrame(tickKineticBand);
    }

    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && bandVisible && !bandRaf) {
        bandRaf = requestAnimationFrame(tickKineticBand);
      }
    });

    if (trackEl && !bandRaf) {
      bandRaf = requestAnimationFrame(tickKineticBand);
    }

    updateScrubTargets();

    // Re-split cleanly after any language or live-settings text replacement
    let resyncTimer = null;
    let pendingResyncLang = state.lang;
    function resyncAllKineticText(lang) {
      pendingResyncLang = lang || state.lang;
      if (resyncTimer) clearTimeout(resyncTimer);
      // Defer one macrotask and coalesce rapid langchange / customi18n / settingschange events
      resyncTimer = setTimeout(() => {
        resyncTimer = null;
        buildKineticBand(pendingResyncLang || state.lang);
        targets.forEach((el) => {
          const wasVisible = el.classList.contains('is-text-visible');
          el.dataset.kineticBuilt = '';
          splitElement(el);
          if (wasVisible || el.getAttribute('data-text-immediate') === 'true') {
            el.classList.add('is-text-visible');
          }
        });
        updateScrubTargets();
      }, 0);
    }

    window.addEventListener('yagty:langchange', (e) => {
      scrubTargets.forEach((el) => {
        if (el._ysScrubWords && (!el._ysScrubWords.length || !el._ysScrubWords[0].isConnected)) {
          el._ysScrubWords = null;
        }
      });
      resyncAllKineticText((e.detail && e.detail.lang) || state.lang);
    });

    window.addEventListener('yagty:customi18n', (e) => {
      scrubTargets.forEach((el) => {
        if (el._ysScrubWords && (!el._ysScrubWords.length || !el._ysScrubWords[0].isConnected)) {
          el._ysScrubWords = null;
        }
      });
      resyncAllKineticText((e.detail && e.detail.lang) || state.lang);
    });

    window.addEventListener('yagty:settingschange', () => {
      scrubTargets.forEach((el) => {
        if (el._ysScrubWords && (!el._ysScrubWords.length || !el._ysScrubWords[0].isConnected)) {
          el._ysScrubWords = null;
        }
      });
      resyncAllKineticText(state.lang);
    });
  }

  /* ========================================================================
     3. PRODUCT CATALOG, ROOM CALCULATOR, FAVORITES & MODAL
     ======================================================================== */
  function openModelInShowroom(modelOrPath, customLabel) {
    closeModal();
    const target = String(modelOrPath || '1');
    const isBuiltIn = /^[12478]$/.test(target);

    if (!showroomInitialized) {
      ensureShowroomInitialized(isBuiltIn ? target : null, { immediate: true });
    }

    if (isBuiltIn) {
      selectShowroomModel(target);
    } else {
      loadCustomGlbUrl(target, customLabel || target.split('/').pop());
    }

    const section = document.getElementById('showroom-3d');
    if (section) {
      section.scrollIntoView({
        behavior: prefersReducedMotion() ? 'auto' : 'smooth',
        block: 'start',
      });
    }
  }

  function localizePower(powerStr) {
    if (state.lang === 'ru') {
      return powerStr
        .replace('Ýyly Altyn LED', 'Тёплый Золотой LED')
        .replace('Ýyly LED', 'Тёплый LED')
        .replace('Tebigy LED', 'Нейтральный LED')
        .replace('Dimmer LED', 'Диммер LED')
        .replace('Dual LED', 'Двойной LED');
    }
    if (state.lang === 'en') {
      return powerStr
        .replace('Ýyly Altyn LED', 'Warm Gold LED')
        .replace('Ýyly LED', 'Warm LED')
        .replace('Tebigy LED', 'Neutral LED');
    }
    return powerStr;
  }

  function localizeDimension(dimStr) {
    if (state.lang === 'ru') return dimStr.replace(/\bsm\b/g, 'см');
    if (state.lang === 'en') return dimStr.replace(/\bsm\b/g, 'cm');
    return dimStr;
  }

  function localizeArea(areaStr) {
    if (state.lang === 'ru') return areaStr.replace(/m²/g, 'м²');
    return areaStr;
  }

  function getProductImageSize(item) {
    if (item.image && item.image.indexOf('studio-avize') !== -1) return { w: 1024, h: 1280 };
    if (item.contain) return { w: 720, h: 1280 };
    if (item.category === 'sconce') return { w: 864, h: 1152 };
    return { w: 768, h: 1024 };
  }

  function parseProductDiameter(dimStr) {
    if (!dimStr) return null;
    const diamMatch = dimStr.match(/Ø\s*(\d+(?:\.\d+)?)/i);
    if (diamMatch) return parseFloat(diamMatch[1]);
    const firstNum = dimStr.match(/(\d+(?:\.\d+)?)/);
    return firstNum ? parseFloat(firstNum[1]) : null;
  }

  function parseAreaRange(areaStr) {
    if (!areaStr) return null;
    const nums = areaStr.match(/\d+(?:\.\d+)?/g);
    if (!nums || !nums.length) return null;
    const min = parseFloat(nums[0]);
    const max = nums.length > 1 ? parseFloat(nums[1]) : min + 15;
    return { min, max };
  }

  function productMatchesCalculator(item) {
    const c = state.calc;
    if (c.isDuplex) {
      if (item.category === 'duplex') return true;
      const d = parseProductDiameter(item.dimensions);
      return Boolean(d && d >= c.minDiam - 10);
    }
    if (item.category === 'duplex' && c.ceiling < 3.6) return false;
    if (item.category === 'sconce') {
      return c.area <= 18;
    }

    const diam = parseProductDiameter(item.dimensions);
    const areaRange = parseAreaRange(item.area);
    const diamMatch = diam !== null && diam >= c.minDiam - 15 && diam <= c.maxDiam + 15;
    const areaMatch = areaRange !== null && c.area >= areaRange.min - 8 && c.area <= areaRange.max + 10;
    return diamMatch || areaMatch;
  }

  function computeRoomRecommendation() {
    const w = Math.min(15, Math.max(2, Number(state.calc.width) || 5.0));
    const l = Math.min(18, Math.max(2, Number(state.calc.length) || 6.0));
    const h = Math.min(7.0, Math.max(2.4, Number(state.calc.ceiling) || 3.2));

    const area = Math.round(w * l * 10) / 10;
    const rawIdeal = Math.round((w + l) * 8.33);
    const idealDiam = Math.min(145, Math.max(40, rawIdeal));
    const minDiam = Math.max(35, Math.round((idealDiam - 10) / 5) * 5);
    const maxDiam = Math.min(160, Math.round((idealDiam + 10) / 5) * 5);

    const headroomCm = 215;
    const availableDrop = Math.max(35, Math.round(h * 100 - headroomCm));
    const isDuplex = h >= 4.0;
    let minDrop;
    let maxDrop;
    if (isDuplex) {
      minDrop = Math.min(140, Math.max(110, availableDrop - 70));
      maxDrop = Math.min(280, Math.max(minDrop + 30, availableDrop));
    } else if (h >= 3.0) {
      minDrop = Math.min(65, Math.max(45, availableDrop - 30));
      maxDrop = Math.min(115, Math.max(minDrop + 15, availableDrop));
    } else {
      minDrop = 30;
      maxDrop = Math.min(70, Math.max(40, availableDrop));
    }

    state.calc = {
      width: w,
      length: l,
      ceiling: h,
      area,
      idealDiam,
      minDiam,
      maxDiam,
      minDrop: Math.round(minDrop / 5) * 5,
      maxDrop: Math.round(maxDrop / 5) * 5,
      isDuplex,
    };
  }

  function updateCalculatorOutputs() {
    computeRoomRecommendation();
    const c = state.calc;
    const cmUnit = t('calculator.unitCm');
    const m2Unit = t('calculator.unitM2');

    const diamEl = document.getElementById('calcDiameterOut');
    const dropEl = document.getElementById('calcDropOut');
    const areaEl = document.getElementById('calcAreaOut');
    const typeEl = document.getElementById('calcTypeOut');
    const countEl = document.getElementById('calcMatchCount');
    const resetBtn = document.getElementById('calcResetBtn');
    const banner = document.getElementById('calcActiveBanner');
    const summaryEl = document.getElementById('calcActiveSummary');

    if (diamEl) diamEl.textContent = `Ø ${c.minDiam} – ${c.maxDiam} ${cmUnit}`;
    if (dropEl) dropEl.textContent = `${c.minDrop} – ${c.maxDrop} ${cmUnit}`;
    if (areaEl) areaEl.textContent = `${c.area.toFixed(1)} ${m2Unit}`;

    if (typeEl) {
      if (c.isDuplex) {
        typeEl.textContent = t('calculator.styleDuplex');
      } else if (c.area >= 42) {
        typeEl.textContent = t('calculator.styleGrand');
      } else {
        typeEl.textContent = t('calculator.styleStandard');
      }
    }

    const matchingCount = catalogProducts.filter(productMatchesCalculator).length;
    if (countEl) countEl.textContent = String(matchingCount);
    if (resetBtn) {
      resetBtn.hidden = false;
      resetBtn.classList.toggle('is-filter-active', state.calcFilterActive);
    }

    if (banner && summaryEl) {
      banner.hidden = !state.calcFilterActive;
      if (state.calcFilterActive) {
        const mUnit = t('calculator.unitM');
        summaryEl.textContent = `${t('catalog.calcActiveFilter')}: ${c.width.toFixed(1)}×${c.length.toFixed(1)} ${mUnit} (${c.area.toFixed(1)} ${m2Unit}) · Ø ${c.minDiam}–${c.maxDiam} ${cmUnit}`;
      }
    }
    const filterBtn = document.getElementById('calcFilterBtn');
    if (filterBtn) {
      filterBtn.classList.toggle('is-filter-active', state.calcFilterActive);
      filterBtn.setAttribute('aria-pressed', String(state.calcFilterActive));
    }
  }

  function initCalculator() {
    const pairs = [
      { key: 'width', numId: 'calcWidth', rangeId: 'calcWidthRange' },
      { key: 'length', numId: 'calcLength', rangeId: 'calcLengthRange' },
      { key: 'ceiling', numId: 'calcCeiling', rangeId: 'calcCeilingRange' },
    ];

    pairs.forEach(({ key, numId, rangeId }) => {
      const numEl = document.getElementById(numId);
      const rangeEl = document.getElementById(rangeId);
      if (!numEl || !rangeEl) return;

      const onChange = (val) => {
        const parsed = parseFloat(val);
        if (Number.isNaN(parsed)) return;
        state.calc[key] = parsed;
        state.calcInteracted = true;
        numEl.value = parsed.toFixed(1);
        rangeEl.value = String(parsed);
        updateCalculatorOutputs();
        if (state.calcFilterActive) {
          renderCatalog();
        }
        syncFavoritesUI();
      };

      rangeEl.addEventListener('input', () => onChange(rangeEl.value));
      numEl.addEventListener('change', () => onChange(numEl.value));
      numEl.addEventListener('input', () => {
        const parsed = parseFloat(numEl.value);
        if (!Number.isNaN(parsed)) {
          state.calc[key] = parsed;
          state.calcInteracted = true;
          rangeEl.value = String(parsed);
          updateCalculatorOutputs();
          if (state.calcFilterActive) renderCatalog();
        }
      });
    });

    const filterBtn = document.getElementById('calcFilterBtn');
    const resetBtn = document.getElementById('calcResetBtn');
    const bannerResetBtn = document.getElementById('calcBannerResetBtn');

    if (filterBtn) {
      filterBtn.addEventListener('click', () => {
        state.calcFilterActive = true;
        state.calcInteracted = true;
        state.category = 'all';
        document.querySelectorAll('#catalogFilters .filter-pill').forEach((btn) => {
          const isAll = btn.dataset.category === 'all';
          btn.classList.toggle('is-active', isAll);
          btn.setAttribute('aria-selected', String(isAll));
        });
        updateCalculatorOutputs();
        renderCatalog();
        const grid = document.getElementById('catalogGrid');
        if (grid) {
          grid.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'nearest' });
        }
      });
    }

    const clearCalcFilter = () => {
      resetAllCatalogFilters();
    };

    if (resetBtn) resetBtn.addEventListener('click', clearCalcFilter);
    if (bannerResetBtn) bannerResetBtn.addEventListener('click', clearCalcFilter);

    updateCalculatorOutputs();
  }

  /* ---------- Favorites / Shortlist ("Halanlarym") ---------- */
  function isFavorite(productId) {
    return state.favorites.includes(String(productId));
  }

  function getFavQty(productId) {
    const q = Number(state.favoriteQty[String(productId)]);
    return Number.isFinite(q) && q >= 1 ? Math.min(99, Math.floor(q)) : 1;
  }

  function setFavQty(productId, qty) {
    const id = String(productId);
    const clamped = Math.max(1, Math.min(99, Math.floor(Number(qty) || 1)));
    state.favoriteQty[id] = clamped;
    saveStoredFavQty(state.favoriteQty);
    syncFavoritesUI();
  }

  function getFavoritesTotal() {
    return state.favorites.reduce((sum, id) => {
      const p = catalogProducts.find((item) => item.id === id);
      if (!p) return sum;
      return sum + parsePriceNumber(p.price) * getFavQty(id);
    }, 0);
  }

  function buildRoomInfoText() {
    const c = state.calc;
    const mUnit = t('favorites.whatsappMeterUnit');
    const cmUnit = t('calculator.unitCm');
    const ceilingLabel = t('favorites.whatsappCeilingLabel');
    return `${c.width.toFixed(1)}×${c.length.toFixed(1)} ${mUnit}, ${ceilingLabel} ${c.ceiling.toFixed(1)} ${mUnit} (Ø ${c.minDiam}–${c.maxDiam} ${cmUnit})`;
  }

  function buildFavoritesWhatsappUrl() {
    const selected = state.favorites
      .map((id) => catalogProducts.find((p) => p.id === id))
      .filter(Boolean);
    if (!selected.length) return `https://wa.me/${WHATSAPP_NUMBER}`;

    const lines = [t('favorites.whatsappIntro'), ''];
    const qtyLabel = t('favorites.qtyLabel');
    selected.forEach((p, idx) => {
      const title = p.name[state.lang] || p.name.tm;
      const qty = getFavQty(p.id);
      const qtyPart = qty > 1 ? ` × ${qty} ${qtyLabel}` : '';
      lines.push(`${idx + 1}. ${title} (${p.sku})${qtyPart} — ${localizeDimension(p.dimensions)} · ${p.price}`);
    });
    const total = getFavoritesTotal();
    if (total > 0) {
      lines.push('');
      lines.push(`${t('favorites.totalLine')} ${formatTmtPrice(total)}`);
    }
    if (state.calcInteracted) {
      lines.push(`${t('favorites.whatsappRoomNote')} ${buildRoomInfoText()}`);
    }
    return `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(lines.join('\n'))}`;
  }

  function syncFavoritesUI() {
    const validIds = new Set(catalogProducts.map((p) => p.id));
    const pruned = state.favorites.filter((id) => validIds.has(id));
    if (pruned.length !== state.favorites.length) {
      state.favorites = pruned;
      saveStoredFavorites(pruned);
    }

    const totalPieces = state.favorites.reduce((sum, id) => sum + getFavQty(id), 0);
    const navBtn = document.getElementById('favoritesToggleBtn');
    const navBadge = document.getElementById('favoritesBadge');
    const floatBar = document.getElementById('favoritesFloatingBar');
    const floatCount = document.getElementById('favoritesFloatingCount');
    const floatWa = document.getElementById('favoritesFloatingWa');

    if (navBtn) navBtn.classList.toggle('has-items', totalPieces > 0);
    if (navBadge) {
      navBadge.textContent = String(totalPieces);
      navBadge.hidden = totalPieces === 0;
    }
    if (floatBar) floatBar.hidden = totalPieces === 0;
    if (floatCount) floatCount.textContent = String(totalPieces);
    const waHref = buildFavoritesWhatsappUrl();
    if (floatWa) floatWa.href = waHref;

    document.querySelectorAll('[data-toggle-fav]').forEach((btn) => {
      const id = btn.getAttribute('data-toggle-fav');
      const fav = isFavorite(id);
      btn.classList.toggle('is-favorited', fav);
      btn.setAttribute('aria-pressed', String(fav));
    });

    if (state.activeProductId) {
      syncModalFavoriteBtn(state.activeProductId);
    }

    renderFavoritesModalList();
  }

  function syncModalFavoriteBtn(productId) {
    const btn = document.getElementById('modalFavBtn');
    const label = document.getElementById('modalFavBtnText');
    if (!btn || !label) return;
    const fav = isFavorite(productId);
    btn.classList.toggle('is-favorited', fav);
    btn.setAttribute('aria-pressed', String(fav));
    label.textContent = fav ? t('favorites.inFav') : t('favorites.addToFav');
  }

  function toggleFavorite(productId) {
    const id = String(productId);
    const idx = state.favorites.indexOf(id);
    if (idx === -1) {
      state.favorites.push(id);
      if (!state.favoriteQty[id]) state.favoriteQty[id] = 1;
    } else {
      state.favorites.splice(idx, 1);
      delete state.favoriteQty[id];
    }
    saveStoredFavorites(state.favorites);
    saveStoredFavQty(state.favoriteQty);
    syncFavoritesUI();
  }

  function renderFavoritesModalList() {
    const listEl = document.getElementById('favoritesList');
    const footerEl = document.getElementById('favoritesFooter');
    const totalRow = document.getElementById('favoritesTotalRow');
    const totalVal = document.getElementById('favoritesTotalVal');
    const waBtn = document.getElementById('favoritesWhatsappBtn');
    if (!listEl) return;

    const items = state.favorites
      .map((id) => catalogProducts.find((p) => p.id === id))
      .filter(Boolean);

    if (!items.length) {
      const heartIcon = getLucideIconHtml('Heart', '');
      listEl.innerHTML = `
        <div class="fav-empty">
          ${heartIcon}
          <strong>${escapeHtml(t('favorites.emptyTitle'))}</strong>
          <p>${escapeHtml(t('favorites.emptyDesc'))}</p>
        </div>
      `;
      if (footerEl) footerEl.hidden = true;
      if (totalRow) totalRow.hidden = true;
      return;
    }

    const xIcon = getLucideIconHtml('X', '×');
    listEl.innerHTML = items
      .map((item) => {
        const title = escapeHtml(item.name[state.lang] || item.name.tm);
        const qty = getFavQty(item.id);
        const unitNum = parsePriceNumber(item.price);
        const linePrice = unitNum > 0 && qty > 1 ? formatTmtPrice(unitNum * qty) : item.price;
        return `
          <div class="fav-item">
            <img src="${escapeHtml(item.image)}" alt="${title}" class="fav-item__img" loading="lazy" />
            <div class="fav-item__info">
              <div class="fav-item__name">${title}</div>
              <div class="fav-item__meta">${escapeHtml(item.sku)} · ${escapeHtml(localizeDimension(item.dimensions))}</div>
              <div class="fav-item__bottom">
                <div class="fav-item__price">${escapeHtml(linePrice)}</div>
                <div class="fav-qty" role="group" aria-label="${escapeHtml(t('a11y.qtyLabel'))}">
                  <button type="button" class="fav-qty__btn" data-fav-dec="${escapeHtml(item.id)}" aria-label="${escapeHtml(t('a11y.qtyDec'))}">−</button>
                  <span class="fav-qty__val">${qty}</span>
                  <button type="button" class="fav-qty__btn" data-fav-inc="${escapeHtml(item.id)}" aria-label="${escapeHtml(t('a11y.qtyInc'))}">+</button>
                </div>
              </div>
            </div>
            <button type="button" class="fav-item__remove" data-remove-fav="${escapeHtml(item.id)}" aria-label="${escapeHtml(t('a11y.removeItem'))}">
              ${xIcon}
            </button>
          </div>
        `;
      })
      .join('');

    const total = getFavoritesTotal();
    if (totalRow && totalVal) {
      totalRow.hidden = total <= 0;
      totalVal.textContent = formatTmtPrice(total);
    }
    if (footerEl) footerEl.hidden = false;
    if (waBtn) waBtn.href = buildFavoritesWhatsappUrl();
  }

  let lastFocusedBeforeFavModal = null;

  function syncBodyModalLock() {
    const productModal = document.getElementById('productModal');
    const photoLightbox = document.getElementById('photoLightbox');
    const favModal = document.getElementById('favoritesModal');
    const policyModal = document.getElementById('policyModal');
    const stage = document.getElementById('showroomStage');
    const adminBackdrop = document.querySelector('#ysAdminRoot .ys-adm-backdrop');
    const anyOpen = Boolean(
      (productModal && !productModal.hidden) ||
      (photoLightbox && !photoLightbox.hidden) ||
      (favModal && !favModal.hidden) ||
      (policyModal && !policyModal.hidden) ||
      (stage && stage.classList.contains('is-fullscreen')) ||
      adminBackdrop
    );
    document.body.classList.toggle('modal-open', anyOpen);
  }

  function trapFocusInModal(modal, e) {
    if (e.key !== 'Tab' || !modal || modal.hidden) return;
    const focusable = getModalFocusable(modal);
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  }

  function openFavoritesModal() {
    lastFocusedBeforeFavModal = document.activeElement;
    renderFavoritesModalList();
    const modal = document.getElementById('favoritesModal');
    if (!modal) return;
    modal.hidden = false;
    syncBodyModalLock();
    const closeBtn = modal.querySelector('.modal__close');
    if (closeBtn) requestAnimationFrame(() => closeBtn.focus());
  }

  function closeFavoritesModal() {
    const modal = document.getElementById('favoritesModal');
    if (!modal || modal.hidden) return;
    modal.hidden = true;
    syncBodyModalLock();
    if (lastFocusedBeforeFavModal && typeof lastFocusedBeforeFavModal.focus === 'function') {
      lastFocusedBeforeFavModal.focus();
      lastFocusedBeforeFavModal = null;
    }
  }

  function initFavorites() {
    const navBtn = document.getElementById('favoritesToggleBtn');
    const floatOpen = document.getElementById('favoritesFloatingOpen');
    const clearBtn = document.getElementById('favoritesClearBtn');
    const listEl = document.getElementById('favoritesList');
    const modalFavBtn = document.getElementById('modalFavBtn');

    if (navBtn) navBtn.addEventListener('click', openFavoritesModal);
    if (floatOpen) floatOpen.addEventListener('click', openFavoritesModal);

    if (clearBtn) {
      clearBtn.addEventListener('click', () => {
        state.favorites = [];
        state.favoriteQty = {};
        saveStoredFavorites([]);
        saveStoredFavQty({});
        syncFavoritesUI();
      });
    }

    if (listEl) {
      listEl.addEventListener('click', (e) => {
        const rm = e.target.closest('[data-remove-fav]');
        if (rm) {
          toggleFavorite(rm.getAttribute('data-remove-fav'));
          return;
        }
        const dec = e.target.closest('[data-fav-dec]');
        if (dec) {
          const id = dec.getAttribute('data-fav-dec');
          const cur = getFavQty(id);
          if (cur <= 1) toggleFavorite(id);
          else setFavQty(id, cur - 1);
          return;
        }
        const inc = e.target.closest('[data-fav-inc]');
        if (inc) {
          const id = inc.getAttribute('data-fav-inc');
          setFavQty(id, getFavQty(id) + 1);
        }
      });
    }

    if (modalFavBtn) {
      modalFavBtn.addEventListener('click', () => {
        if (state.activeProductId) {
          toggleFavorite(state.activeProductId);
        }
      });
    }

    document.querySelectorAll('[data-close-modal="favoritesModal"]').forEach((el) => {
      el.addEventListener('click', closeFavoritesModal);
    });

    document.addEventListener('keydown', (e) => {
      const favModal = document.getElementById('favoritesModal');
      if (!favModal || favModal.hidden) return;
      if (e.key === 'Escape') {
        closeFavoritesModal();
      } else if (e.key === 'Tab') {
        trapFocusInModal(favModal, e);
      }
    });

    // Lift floating bar cleanly when footer enters viewport so it never overlaps footer text
    const footerEl = document.getElementById('contact');
    const floatBar = document.getElementById('favoritesFloatingBar');
    if (footerEl && floatBar && 'IntersectionObserver' in window) {
      new IntersectionObserver(
        (entries) => {
          const visible = entries.some((entry) => entry.isIntersecting);
          floatBar.classList.toggle('is-near-footer', visible);
        },
        { threshold: 0.08 }
      ).observe(footerEl);
    }

    syncFavoritesUI();
  }

  function getBaseFilteredProducts() {
    let list = catalogProducts.slice();

    if (state.inStockOnly) {
      list = list.filter((p) => p.in_stock !== false);
    }

    if (state.calcFilterActive) {
      list = list.filter(productMatchesCalculator);
    }

    const q = state.searchQuery.trim().toLowerCase();
    if (q) {
      list = list.filter((p) => {
        const haystack = [
          p.sku,
          p.price,
          p.power,
          p.dimensions,
          p.name?.tm, p.name?.ru, p.name?.en,
          p.material?.tm, p.material?.ru, p.material?.en,
          p.desc?.tm, p.desc?.ru, p.desc?.en,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        return haystack.includes(q);
      });
    }

    return list;
  }

  function updateFilterCounts(baseList) {
    const pool = Array.isArray(baseList) ? baseList : catalogProducts;
    const all3dCount = catalogProducts.filter((p) => Boolean(p.model3d || p.glbPath)).length;
    const pill3d = document.getElementById('filterPill3d');
    if (pill3d) {
      const no3d = all3dCount === 0;
      pill3d.hidden = no3d;
      if (no3d && state.category === '3d') {
        state.category = 'all';
        const allBtn = document.querySelector('#catalogFilters .filter-pill[data-category="all"]');
        if (allBtn) {
          allBtn.classList.add('is-active');
          allBtn.setAttribute('aria-selected', 'true');
        }
      }
    }

    document.querySelectorAll('.filter-pill__count[data-count-for]').forEach((el) => {
      const cat = el.getAttribute('data-count-for');
      let count = 0;
      if (cat === 'all') {
        count = pool.length;
      } else if (cat === '3d') {
        count = pool.filter((p) => Boolean(p.model3d || p.glbPath)).length;
      } else if (cat === 'sale') {
        count = pool.filter((p) => Boolean(p.on_sale)).length;
      } else {
        count = pool.filter((p) => p.category === cat).length;
      }
      el.textContent = String(count);
    });
  }

  const cardLightState = {};

  function getProductDiscountPercent(item) {
    if (!item || !item.on_sale) return 0;
    const oldNum = parsePriceNumber(item.old_price);
    const curNum = parsePriceNumber(item.price);
    if (oldNum > curNum && curNum > 0) {
      const pct = Math.round(((oldNum - curNum) / oldNum) * 100);
      if (pct >= 1 && pct <= 95) return pct;
    }
    const stored = Math.round(Number(item.discount_percent) || 0);
    return stored >= 1 && stored <= 95 ? stored : 0;
  }

  function getProductSavingsAmount(item) {
    if (!item || !item.on_sale) return 0;
    const oldNum = parsePriceNumber(item.old_price);
    const curNum = parsePriceNumber(item.price);
    return oldNum > curNum && curNum > 0 ? oldNum - curNum : 0;
  }

  function formatSaleBadgeText(item) {
    const base = t('catalog.saleBadge');
    const pct = getProductDiscountPercent(item);
    return pct > 0 ? `${base} -${pct}%` : base;
  }

  function getSalePriceBounds(saleList) {
    const nums = (saleList || [])
      .map((p) => parsePriceNumber(p.price))
      .filter((n) => n > 0);
    if (!nums.length) {
      return { min: 0, max: 50000, step: 500, hasItems: false };
    }
    const rawMin = Math.min(...nums);
    const rawMax = Math.max(...nums);
    const step = rawMax <= 5000 ? 100 : rawMax <= 20000 ? 250 : 500;
    let min = Math.floor(rawMin / step) * step;
    let max = Math.ceil(rawMax / step) * step;
    if (max <= min) {
      min = Math.max(0, min - step);
      max = min + step * 2;
    }
    return { min, max, step, hasItems: true };
  }

  function buildSalePricePresets(bounds) {
    if (!bounds || !bounds.hasItems) return [];
    const span = bounds.max - bounds.min;
    const candidates = [3000, 5000, 10000, 15000, 25000, 35000].filter(
      (cap) => cap > bounds.min + Math.max(200, span * 0.12) && cap < bounds.max - Math.max(200, span * 0.08)
    );
    if (!candidates.length && span >= 1000) {
      const mid = Math.round((bounds.min + span * 0.5) / bounds.step) * bounds.step;
      if (mid > bounds.min && mid < bounds.max) candidates.push(mid);
    }
    return candidates.slice(0, 3);
  }

  function isSaleSubFilterActive() {
    const b = state.saleBounds || { min: 0, max: 50000 };
    const priceChanged =
      (state.salePriceMin !== null && state.salePriceMin > b.min) ||
      (state.salePriceMax !== null && state.salePriceMax < b.max);
    return Boolean(priceChanged || (state.saleMinDiscount || 0) > 0);
  }

  function resetSaleSubFilters(shouldRender) {
    state.salePriceMin = null;
    state.salePriceMax = null;
    state.saleMinDiscount = 0;
    if (shouldRender) renderCatalog();
  }

  function syncSaleControlBar(salePool) {
    const bar = document.getElementById('saleControlBar');
    if (!bar) return;
    const isSaleTab = state.category === 'sale';
    bar.hidden = !isSaleTab;
    if (!isSaleTab) return;

    const bounds = getSalePriceBounds(salePool);
    state.saleBounds = bounds;

    const controlsGrid = document.getElementById('saleSteamControlsGrid');
    const summaryEl = document.getElementById('saleBarSummary');
    const resetBtn = document.getElementById('saleFilterResetBtn');
    const minRange = document.getElementById('salePriceMinRange');
    const maxRange = document.getElementById('salePriceMaxRange');
    const priceFill = document.getElementById('salePriceTrackFill');
    const priceReadout = document.getElementById('salePriceRangeReadout');
    const pricePresetsEl = document.getElementById('salePricePresets');
    const discRange = document.getElementById('saleMinDiscountRange');
    const discFill = document.getElementById('saleDiscountTrackFill');
    const discReadout = document.getElementById('saleDiscountReadout');
    const discPresetsEl = document.getElementById('saleDiscountPresets');

    if (summaryEl) {
      if (!salePool.length) {
        summaryEl.textContent = t('catalog.saleSummaryEmpty');
      } else {
        const maxPct = salePool.reduce((m, p) => Math.max(m, getProductDiscountPercent(p)), 0);
        const maxSave = salePool.reduce((m, p) => Math.max(m, getProductSavingsAmount(p)), 0);
        const parts = [`${salePool.length} ${t('catalog.showingCount')}`];
        if (maxPct > 0) {
          parts.push(state.lang === 'tm' ? `-${maxPct}%${t('catalog.saleUpToPct')}` : `${t('catalog.saleUpToPct')} -${maxPct}%`);
        }
        if (maxSave > 0) {
          parts.push(`${t('catalog.saleMaxSavePrefix')} ${formatTmtPrice(maxSave)}`);
        }
        summaryEl.textContent = parts.join(' · ');
      }
    }

    if (controlsGrid) {
      controlsGrid.hidden = !salePool.length;
    }

    if (!salePool.length) {
      if (resetBtn) resetBtn.hidden = true;
      return;
    }

    let effMin = state.salePriceMin !== null ? Math.max(bounds.min, Math.min(bounds.max, state.salePriceMin)) : bounds.min;
    let effMax = state.salePriceMax !== null ? Math.max(bounds.min, Math.min(bounds.max, state.salePriceMax)) : bounds.max;
    if (effMin > effMax) effMin = effMax;

    if (minRange && maxRange) {
      minRange.min = String(bounds.min);
      minRange.max = String(bounds.max);
      minRange.step = String(bounds.step);
      minRange.value = String(effMin);

      maxRange.min = String(bounds.min);
      maxRange.max = String(bounds.max);
      maxRange.step = String(bounds.step);
      maxRange.value = String(effMax);

      // Keep lower thumb grabbable when both thumbs meet at the right edge
      minRange.style.zIndex = effMin >= bounds.max - bounds.step ? '5' : '3';
      maxRange.style.zIndex = '4';
    }

    const span = Math.max(1, bounds.max - bounds.min);
    const leftPct = ((effMin - bounds.min) / span) * 100;
    const rightPct = ((effMax - bounds.min) / span) * 100;
    if (priceFill) {
      priceFill.style.left = `${leftPct}%`;
      priceFill.style.width = `${Math.max(0, rightPct - leftPct)}%`;
    }

    if (priceReadout) {
      if (effMin <= bounds.min && effMax >= bounds.max) {
        priceReadout.textContent = t('catalog.saleAllPrices');
      } else if (effMin <= bounds.min) {
        priceReadout.textContent = `≤ ${formatTmtPrice(effMax)}`;
      } else if (effMax >= bounds.max) {
        priceReadout.textContent = `≥ ${formatTmtPrice(effMin)}`;
      } else {
        priceReadout.textContent = `${formatTmtPrice(effMin).replace(' TMT', '')} – ${formatTmtPrice(effMax)}`;
      }
    }

    if (pricePresetsEl) {
      const caps = buildSalePricePresets(bounds);
      const isAllPrice = effMin <= bounds.min && effMax >= bounds.max;
      const html = [
        `<button type="button" class="steam-chip${isAllPrice ? ' is-active' : ''}" data-sale-max-price="all">${escapeHtml(t('catalog.saleAllPrices'))}</button>`,
        ...caps.map((cap) => {
          const active = effMin <= bounds.min && Math.abs(effMax - cap) < bounds.step;
          return `<button type="button" class="steam-chip${active ? ' is-active' : ''}" data-sale-max-price="${cap}">≤ ${escapeHtml(formatTmtPrice(cap))}</button>`;
        }),
      ].join('');
      if (pricePresetsEl.dataset.renderedSig !== `${state.lang}|${bounds.min}|${bounds.max}|${effMin}|${effMax}`) {
        pricePresetsEl.innerHTML = html;
        pricePresetsEl.dataset.renderedSig = `${state.lang}|${bounds.min}|${bounds.max}|${effMin}|${effMax}`;
      }
    }

    const minPct = Math.max(0, Math.min(70, Math.round(Number(state.saleMinDiscount) || 0)));
    if (discRange) {
      discRange.value = String(minPct);
    }
    if (discFill) {
      discFill.style.left = '0%';
      discFill.style.width = `${(minPct / 70) * 100}%`;
    }
    if (discReadout) {
      discReadout.textContent = minPct > 0 ? `-${minPct}%+` : t('catalog.saleAllDiscounts');
    }
    if (discPresetsEl) {
      discPresetsEl.querySelectorAll('[data-sale-min-pct]').forEach((btn) => {
        const val = Number(btn.getAttribute('data-sale-min-pct')) || 0;
        btn.classList.toggle('is-active', val === minPct);
      });
    }

    if (resetBtn) {
      resetBtn.hidden = !isSaleSubFilterActive();
    }
  }

  function renderCatalog() {
    const grid = document.getElementById('catalogGrid');
    if (!grid) return;

    updateCalculatorOutputs();
    const baseFiltered = getBaseFilteredProducts();
    updateFilterCounts(baseFiltered);

    const salePool = baseFiltered.filter((p) => Boolean(p.on_sale));
    syncSaleControlBar(salePool);

    let filtered =
      state.category === 'all'
        ? baseFiltered.slice()
        : state.category === '3d'
          ? baseFiltered.filter((p) => Boolean(p.model3d || p.glbPath))
          : state.category === 'sale'
            ? salePool.filter((p) => {
                const b = state.saleBounds || { min: 0, max: 50000 };
                const priceNum = parsePriceNumber(p.price);
                if (state.salePriceMin !== null && state.salePriceMin > b.min && priceNum > 0 && priceNum < state.salePriceMin) {
                  return false;
                }
                if (state.salePriceMax !== null && state.salePriceMax < b.max && priceNum > state.salePriceMax) {
                  return false;
                }
                if ((state.saleMinDiscount || 0) > 0 && getProductDiscountPercent(p) < state.saleMinDiscount) {
                  return false;
                }
                return true;
              })
            : baseFiltered.filter((p) => p.category === state.category);

    if (state.sortBy === 'price-asc') {
      filtered.sort((a, b) => parsePriceNumber(a.price) - parsePriceNumber(b.price));
    } else if (state.sortBy === 'price-desc') {
      filtered.sort((a, b) => parsePriceNumber(b.price) - parsePriceNumber(a.price));
    } else if (state.sortBy === 'area-desc') {
      filtered.sort((a, b) => {
        const ra = parseAreaRange(a.area);
        const rb = parseAreaRange(b.area);
        return (rb ? rb.max : 0) - (ra ? ra.max : 0);
      });
    } else if (state.sortBy === 'discount-desc') {
      filtered.sort((a, b) => {
        const diff = getProductDiscountPercent(b) - getProductDiscountPercent(a);
        if (diff !== 0) return diff;
        return getProductSavingsAmount(b) - getProductSavingsAmount(a);
      });
    }

    const resultCountEl = document.getElementById('catalogResultCount');
    if (resultCountEl) {
      resultCountEl.textContent = `${filtered.length} / ${catalogProducts.length}`;
    }

    syncCatalogTrashButtonState();

    if (!filtered.length) {
      const isEmptySaleTab =
        state.category === 'sale' && !state.searchQuery.trim() && !state.inStockOnly && !state.calcFilterActive && !isSaleSubFilterActive();
      const emptyMsg = isEmptySaleTab ? t('catalog.noSaleMatches') : t('catalog.noMatches');
      const adminSaleEmptyBtn = state.category === 'sale'
        ? `<button type="button" class="btn btn--primary btn--sm admin-only" data-open-sale-manager="1">
             + ${escapeHtml(t('catalog.addSaleBtn'))}
           </button>`
        : '';
      grid.innerHTML = `
        <div class="catalog-empty">
          <p>${escapeHtml(emptyMsg)}</p>
          <div class="catalog-empty__actions">
            ${adminSaleEmptyBtn}
            <button type="button" class="btn btn--soft btn--sm" id="emptyResetFilterBtn">
              ${escapeHtml(t('catalog.calcClearFilter'))}
            </button>
          </div>
        </div>
      `;
      const emptyBtn = document.getElementById('emptyResetFilterBtn');
      if (emptyBtn) {
        emptyBtn.addEventListener('click', resetAllCatalogFilters);
      }
      return;
    }

    const boxIcon = getLucideIconHtml('Box', '');
    const sunIcon = getLucideIconHtml('Sun', '');
    const rulerIcon = getLucideIconHtml('Ruler', '');
    const arrowIcon = getLucideIconHtml('ArrowUpRight', '');
    const heartIcon = getLucideIconHtml('Heart', '');
    const pencilIcon = getLucideIconHtml('Pencil', '');
    const trashIcon = getLucideIconHtml('Trash2', '');

    const inStockLabel = escapeHtml(t('catalog.inStock'));
    const waitingLabel = escapeHtml(t('catalog.waiting'));
    const editLabel = escapeHtml(t('admin.editBtn'));
    const deleteLabel = escapeHtml(t('admin.deleteBtn'));

    grid.innerHTML = filtered
      .map((item) => {
        const catObj = CATEGORY_LABELS[item.category] || CATEGORY_LABELS.crystal;
        const catLabel = escapeHtml(catObj[state.lang] || catObj.tm);
        const title = escapeHtml((item.name && (item.name[state.lang] || item.name.tm)) || '');
        const detailsLabel = escapeHtml(t('catalog.detailsBtn'));
        const view3dShort = escapeHtml(t('catalog.view3dShort'));
        const cardClass = item.studio ? 'product-card' : 'product-card product-card--vignette';
        const imgClass = item.contain
          ? 'product-card__img product-card__img--contain'
          : 'product-card__img';
        const imgSize = getProductImageSize(item);
        const isBuiltin3d = /^[12478]$/.test(item.model3d || '');
        const usesStudioLight = isBuiltin3d && (!item.image || item.image.startsWith('assets/images/studio-avize'));
        const activeTemp = usesStudioLight ? (cardLightState[item.id] || 'dual') : '';
        const imgSrc = usesStudioLight
          ? `assets/images/studio-avize${item.model3d}-${activeTemp}.jpg`
          : item.image;
        const fav = isFavorite(item.id);
        const inStock = item.in_stock !== false;
        const onSale = Boolean(item.on_sale);
        const isNew = isProductNew(item);
        const modelTarget = isBuiltin3d ? item.model3d : (item.glbPath || item.model3d || '');

        const saleBadgeHtml = onSale
          ? `<span class="sale-badge product-card__sale-badge">${escapeHtml(formatSaleBadgeText(item))}</span>`
          : '';

        const newBadgeHtml = isNew
          ? '<span class="new-badge product-card__new-badge">NEW</span>'
          : '';

        const badge3dHtml = modelTarget
          ? `<button type="button" class="product-card__3d-badge" data-jump-3d="${escapeHtml(modelTarget)}" data-card-id="${escapeHtml(item.id)}" data-card-title="${title}">
               ${boxIcon}
               <span>${view3dShort}</span>
             </button>`
          : '';

        const topBadgesHtml = (saleBadgeHtml || newBadgeHtml || badge3dHtml)
          ? `<div class="product-card__top-badges">${saleBadgeHtml}${newBadgeHtml}${badge3dHtml}</div>`
          : '';

        const lightBarHtml = usesStudioLight
          ? `<div class="card-light-bar" role="group" aria-label="${escapeHtml(t('a11y.lightToneAria'))}">
               <button type="button" class="card-light-btn${activeTemp === 'warm' ? ' is-active' : ''}" data-card-light-btn="${escapeHtml(item.id)}" data-model-num="${escapeHtml(item.model3d)}" data-temp="warm" title="${escapeHtml(t('hero.lightWarmShort'))}" aria-pressed="${activeTemp === 'warm'}">
                 <span class="temp-dot temp-dot--warm"></span>
               </button>
               <button type="button" class="card-light-btn${activeTemp === 'dual' ? ' is-active' : ''}" data-card-light-btn="${escapeHtml(item.id)}" data-model-num="${escapeHtml(item.model3d)}" data-temp="dual" title="${escapeHtml(t('hero.lightDualShort'))}" aria-pressed="${activeTemp === 'dual'}">
                 <span class="temp-dot temp-dot--dual"></span>
               </button>
               <button type="button" class="card-light-btn${activeTemp === 'cool' ? ' is-active' : ''}" data-card-light-btn="${escapeHtml(item.id)}" data-model-num="${escapeHtml(item.model3d)}" data-temp="cool" title="${escapeHtml(t('hero.lightCoolShort'))}" aria-pressed="${activeTemp === 'cool'}">
                 <span class="temp-dot temp-dot--cool"></span>
               </button>
             </div>`
          : '';

        const favBtnHtml = `
          <button
            type="button"
            class="product-card__fav-btn${fav ? ' is-favorited' : ''}"
            data-toggle-fav="${escapeHtml(item.id)}"
            aria-label="${escapeHtml(t('favorites.addToFav'))}"
            aria-pressed="${fav}"
            title="${escapeHtml(t('favorites.navLabel'))}"
          >
            ${heartIcon}
          </button>
        `;

        const stockClass = inStock ? 'stock-pill stock-pill--in' : 'stock-pill stock-pill--out';
        const stockText = inStock ? inStockLabel : waitingLabel;
        const adminStockClass = inStock ? 'admin-chip-btn admin-chip-btn--stock-in' : 'admin-chip-btn admin-chip-btn--stock-out';
        const adminSaleClass = onSale ? 'admin-chip-btn admin-chip-btn--sale-on' : 'admin-chip-btn admin-chip-btn--sale-off';
        const salePct = getProductDiscountPercent(item);
        const saleChipLabel = onSale
          ? escapeHtml(salePct > 0 ? `${t('catalog.catSale')} -${salePct}%` : `${t('catalog.catSale')} ✓`)
          : escapeHtml(t('catalog.saleCardAdd'));
        const priceHtml = onSale && (salePct > 0 || item.old_price)
          ? `<div class="steam-price-tag">
               ${salePct > 0 ? `<span class="steam-price-tag__pct">-${salePct}%</span>` : ''}
               <div class="steam-price-tag__nums">
                 ${item.old_price ? `<span class="product-card__old-price">${escapeHtml(item.old_price)}</span>` : ''}
                 <span class="product-card__price product-card__price--sale">${escapeHtml(item.price)}</span>
               </div>
             </div>`
          : `<span class="product-card__price${onSale ? ' product-card__price--sale' : ''}">${escapeHtml(item.price)}</span>`;

        const powerText = localizePower(item.power).trim();
        const dimText = localizeDimension(item.dimensions).trim();
        const metaRowsHtml = [
          powerText ? `<div class="meta-row">${sunIcon}<span>${escapeHtml(powerText)}</span></div>` : '',
          dimText ? `<div class="meta-row">${rulerIcon}<span>${escapeHtml(dimText)}</span></div>` : '',
        ].filter(Boolean).join('');

        return `
          <article class="${cardClass}" data-id="${escapeHtml(item.id)}"${activeTemp ? ` data-card-light="${escapeHtml(activeTemp)}"` : ''}>
            <div class="product-card__media" data-open-modal="${escapeHtml(item.id)}">
              <div class="product-card__glow" aria-hidden="true"></div>
              <img
                src="${escapeHtml(imgSrc)}"
                alt="${title}"
                class="${imgClass}"
                width="${imgSize.w}"
                height="${imgSize.h}"
                loading="lazy"
                decoding="async"
              />
              ${favBtnHtml}
              ${topBadgesHtml}
              ${lightBarHtml}
            </div>
            <div class="product-card__body">
              <div class="product-card__toprow">
                <span class="product-card__cat-inline">${catLabel}</span>
              </div>
              <div class="product-card__stock-row">
                <span class="${stockClass}">${stockText}</span>
              </div>
              <h3 class="product-card__title">${title}</h3>
              ${metaRowsHtml ? `<div class="product-card__meta">${metaRowsHtml}</div>` : ''}
              <div class="product-card__footer">
                ${priceHtml}
                <button type="button" class="product-card__btn" data-open-modal="${escapeHtml(item.id)}">
                  <span>${detailsLabel}</span>
                  ${arrowIcon}
                </button>
              </div>
              <div class="product-card__admin-bar admin-only">
                <div class="admin-card-toggles">
                  <button type="button" class="${adminStockClass}" data-admin-toggle-stock="${escapeHtml(item.id)}" data-current-stock="${inStock ? '1' : '0'}">
                    <span>${stockText}</span>
                  </button>
                  <button type="button" class="${adminSaleClass}" data-admin-toggle-sale="${escapeHtml(item.id)}" data-current-sale="${onSale ? '1' : '0'}">
                    <span>${saleChipLabel}</span>
                  </button>
                </div>
                <div class="admin-card-actions">
                  <button type="button" class="admin-chip-btn admin-chip-btn--edit" data-admin-edit="${escapeHtml(item.id)}">
                    ${pencilIcon}
                    <span>${editLabel}</span>
                  </button>
                  <button type="button" class="admin-chip-btn admin-chip-btn--delete" data-admin-delete="${escapeHtml(item.id)}">
                    ${trashIcon}
                    <span>${deleteLabel}</span>
                  </button>
                </div>
              </div>
            </div>
          </article>
        `;
      })
      .join('');
    scheduleNewBadgeExpiry();
  }

  const SORT_LABEL_KEYS = {
    featured: 'catalog.sortFeatured',
    'price-asc': 'catalog.sortPriceAsc',
    'price-desc': 'catalog.sortPriceDesc',
    'area-desc': 'catalog.sortAreaDesc',
    'discount-desc': 'catalog.sortDiscountDesc',
  };

  function syncCustomSortDropdownUI() {
    const dropdown = document.getElementById('catalogSortDropdown');
    const labelEl = document.getElementById('catalogSortLabel');
    if (!dropdown) return;
    const current = SORT_LABEL_KEYS[state.sortBy] ? state.sortBy : 'featured';
    dropdown.dataset.value = current;
    if (labelEl) {
      labelEl.textContent = t(SORT_LABEL_KEYS[current]);
    }
    dropdown.querySelectorAll('.ys-select__option').forEach((opt) => {
      const isSel = opt.dataset.value === current;
      opt.classList.toggle('is-selected', isSel);
      opt.setAttribute('aria-selected', String(isSel));
    });
  }

  function syncCatalogTrashButtonState() {
    const trashBtn = document.getElementById('catalogClearAllBtn');
    if (!trashBtn) return;
    const hasFilters = Boolean(
      state.calcFilterActive ||
      state.category !== 'all' ||
      state.searchQuery.trim() !== '' ||
      state.sortBy !== 'featured' ||
      state.inStockOnly ||
      isSaleSubFilterActive()
    );
    trashBtn.classList.toggle('has-active-filters', hasFilters);
    const label = t('catalog.clearAllFilters');
    trashBtn.title = label;
    trashBtn.setAttribute('aria-label', label);
  }

  function resetAllCatalogFilters() {
    state.calcFilterActive = false;
    state.category = 'all';
    state.searchQuery = '';
    state.sortBy = 'featured';
    state.inStockOnly = false;
    state.salePriceMin = null;
    state.salePriceMax = null;
    state.saleMinDiscount = 0;

    const sInput = document.getElementById('catalogSearchInput');
    const sClear = document.getElementById('catalogSearchClear');
    const stChk = document.getElementById('catalogStockOnly');
    if (sInput) sInput.value = '';
    if (sClear) sClear.hidden = true;
    if (stChk) stChk.checked = false;

    document.querySelectorAll('#catalogFilters .filter-pill').forEach((btn) => {
      const isAll = btn.dataset.category === 'all';
      btn.classList.toggle('is-active', isAll);
      btn.setAttribute('aria-selected', String(isAll));
    });

    syncCustomSortDropdownUI();
    updateCalculatorOutputs();
    renderCatalog();
  }

  function initCustomSortDropdown() {
    const dropdown = document.getElementById('catalogSortDropdown');
    const trigger = document.getElementById('catalogSortTrigger');
    const menu = document.getElementById('catalogSortMenu');
    if (!dropdown || !trigger || !menu) return;

    const options = Array.from(menu.querySelectorAll('.ys-select__option'));

    function setOpen(open) {
      dropdown.classList.toggle('is-open', open);
      menu.hidden = !open;
      trigger.setAttribute('aria-expanded', String(open));
      if (open) {
        const selected = options.find((o) => o.dataset.value === state.sortBy) || options[0];
        if (selected) requestAnimationFrame(() => selected.focus());
      }
    }

    function chooseOption(opt) {
      if (!opt) return;
      state.sortBy = opt.dataset.value || 'featured';
      syncCustomSortDropdownUI();
      setOpen(false);
      trigger.focus();
      renderCatalog();
    }

    trigger.addEventListener('click', (e) => {
      e.stopPropagation();
      setOpen(menu.hidden);
    });

    trigger.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        setOpen(true);
      }
    });

    menu.addEventListener('click', (e) => {
      const opt = e.target.closest('.ys-select__option');
      if (opt) chooseOption(opt);
    });

    menu.addEventListener('keydown', (e) => {
      const idx = options.indexOf(document.activeElement);
      if (e.key === 'Escape') {
        e.preventDefault();
        setOpen(false);
        trigger.focus();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        const next = options[(idx + 1) % options.length];
        if (next) next.focus();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        const prev = options[(idx - 1 + options.length) % options.length];
        if (prev) prev.focus();
      } else if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        if (idx >= 0) chooseOption(options[idx]);
      } else if (e.key === 'Tab') {
        setOpen(false);
      }
    });

    document.addEventListener('click', (e) => {
      if (!menu.hidden && !dropdown.contains(e.target)) {
        setOpen(false);
      }
    });

    syncCustomSortDropdownUI();
  }

  function initCatalog() {
    const filterWrap = document.getElementById('catalogFilters');
    const grid = document.getElementById('catalogGrid');
    if (!filterWrap || !grid) return;

    filterWrap.addEventListener('click', (e) => {
      const pill = e.target.closest('.filter-pill');
      if (!pill) return;

      state.category = pill.dataset.category;
      filterWrap.querySelectorAll('.filter-pill').forEach((btn) => {
        const isMatch = btn === pill;
        btn.classList.toggle('is-active', isMatch);
        btn.setAttribute('aria-selected', String(isMatch));
      });
      renderCatalog();
    });

    const clearAllBtn = document.getElementById('catalogClearAllBtn');
    const searchInput = document.getElementById('catalogSearchInput');
    const searchClear = document.getElementById('catalogSearchClear');
    const stockCheck = document.getElementById('catalogStockOnly');

    if (clearAllBtn) {
      clearAllBtn.addEventListener('click', resetAllCatalogFilters);
    }

    initCustomSortDropdown();

    if (searchInput) {
      searchInput.addEventListener('input', () => {
        state.searchQuery = searchInput.value || '';
        if (searchClear) searchClear.hidden = !state.searchQuery;
        renderCatalog();
      });
    }
    if (searchClear && searchInput) {
      searchClear.addEventListener('click', () => {
        searchInput.value = '';
        state.searchQuery = '';
        searchClear.hidden = true;
        searchInput.focus();
        renderCatalog();
      });
    }
    if (stockCheck) {
      stockCheck.addEventListener('change', () => {
        state.inStockOnly = Boolean(stockCheck.checked);
        renderCatalog();
      });
    }

    // Steam-style Aksiýa price & discount controls
    const saleMinRange = document.getElementById('salePriceMinRange');
    const saleMaxRange = document.getElementById('salePriceMaxRange');
    const saleDiscRange = document.getElementById('saleMinDiscountRange');
    const salePricePresets = document.getElementById('salePricePresets');
    const saleDiscPresets = document.getElementById('saleDiscountPresets');
    const saleResetBtn = document.getElementById('saleFilterResetBtn');

    if (saleMinRange) {
      saleMinRange.addEventListener('input', () => {
        const b = state.saleBounds || { min: 0, max: 50000 };
        const val = Number(saleMinRange.value) || b.min;
        const curMax = state.salePriceMax !== null ? state.salePriceMax : b.max;
        const clamped = Math.min(val, curMax);
        state.salePriceMin = clamped <= b.min ? null : clamped;
        renderCatalog();
      });
    }

    if (saleMaxRange) {
      saleMaxRange.addEventListener('input', () => {
        const b = state.saleBounds || { min: 0, max: 50000 };
        const val = Number(saleMaxRange.value) || b.max;
        const curMin = state.salePriceMin !== null ? state.salePriceMin : b.min;
        const clamped = Math.max(val, curMin);
        state.salePriceMax = clamped >= b.max ? null : clamped;
        renderCatalog();
      });
    }

    if (salePricePresets) {
      salePricePresets.addEventListener('click', (e) => {
        const chip = e.target.closest('[data-sale-max-price]');
        if (!chip) return;
        const raw = chip.getAttribute('data-sale-max-price');
        state.salePriceMin = null;
        state.salePriceMax = raw === 'all' ? null : (Number(raw) || null);
        renderCatalog();
      });
    }

    if (saleDiscRange) {
      saleDiscRange.addEventListener('input', () => {
        state.saleMinDiscount = Math.max(0, Math.min(70, Number(saleDiscRange.value) || 0));
        renderCatalog();
      });
    }

    if (saleDiscPresets) {
      saleDiscPresets.addEventListener('click', (e) => {
        const chip = e.target.closest('[data-sale-min-pct]');
        if (!chip) return;
        state.saleMinDiscount = Math.max(0, Math.min(70, Number(chip.getAttribute('data-sale-min-pct')) || 0));
        renderCatalog();
      });
    }

    if (saleResetBtn) {
      saleResetBtn.addEventListener('click', () => resetSaleSubFilters(true));
    }

    grid.addEventListener('click', (e) => {
      if (e.target.closest('.product-card__admin-bar')) {
        return;
      }

      const favBtn = e.target.closest('[data-toggle-fav]');
      if (favBtn) {
        e.stopPropagation();
        toggleFavorite(favBtn.getAttribute('data-toggle-fav'));
        return;
      }

      const lightBtn = e.target.closest('[data-card-light-btn]');
      if (lightBtn) {
        e.stopPropagation();
        const cardId = lightBtn.getAttribute('data-card-light-btn');
        const modelNum = lightBtn.getAttribute('data-model-num');
        const temp = lightBtn.getAttribute('data-temp');
        if (!cardId || !modelNum || !temp) return;
        cardLightState[cardId] = temp;
        const cardEl = lightBtn.closest('.product-card');
        if (cardEl) {
          cardEl.setAttribute('data-card-light', temp);
          const img = cardEl.querySelector('.product-card__img');
          if (img) {
            img.src = `assets/images/studio-avize${modelNum}-${temp}.jpg`;
          }
          cardEl.querySelectorAll('[data-card-light-btn]').forEach((b) => {
            const match = b === lightBtn;
            b.classList.toggle('is-active', match);
            b.setAttribute('aria-pressed', String(match));
          });
        }
        return;
      }

      const btn3d = e.target.closest('[data-jump-3d]');
      if (btn3d) {
        e.stopPropagation();
        const cardId = btn3d.getAttribute('data-card-id');
        if (cardId && cardLightState[cardId]) {
          state.lightTemp = cardLightState[cardId];
        }
        openModelInShowroom(
          btn3d.getAttribute('data-jump-3d'),
          btn3d.getAttribute('data-card-title') || ''
        );
        if (showroomInitialized && cardId && cardLightState[cardId]) {
          applyLightTemperature(cardLightState[cardId]);
        }
        return;
      }

      const btn = e.target.closest('[data-open-modal]');
      if (btn) {
        openModal(btn.getAttribute('data-open-modal'));
      }
    });
  }

  let lastFocusedBeforeModal = null;

  const BULB_SOCKET_RE = /(?:\b(?:E14|E27|E12|E40|G9|G4|GU10|GU5\.3|MR16|B22|R7S)\b|patron|duy|ampul|lampaly|под\s*ламп|bulb)/i;
  const BUILTIN_LED_POWER_RE = /(?:\bLED\b|\b(?:3000|4000|5700|6000)\s*K\b|\b(?:tricolor|3\s*color)\b|\b\d+\s*W\b)/i;
  const LED_WARRANTY_COPY_RE = /(?:\bLED\b|kepillik|kepilligi|garanti|гарант|warrant|1\s*(?:ýyl|yıl|год|yr|year))/i;

  function isBuiltInLedProduct(product) {
    if (!product || typeof product !== 'object') return false;
    const power = String(product.power || '').trim();
    const nameJoined = [
      product.name && product.name.tm,
      product.name && product.name.ru,
      product.name && product.name.en,
    ].filter(Boolean).join(' ');
    const descJoined = [
      product.desc && product.desc.tm,
      product.desc && product.desc.ru,
      product.desc && product.desc.en,
    ].filter(Boolean).join(' ');

    // Replaceable-bulb fixtures (E14, E27, G9, G4, GU10, etc.) NEVER qualify for built-in LED warranty
    if (BULB_SOCKET_RE.test(power) || BULB_SOCKET_RE.test(nameJoined) || BULB_SOCKET_RE.test(descJoined)) {
      return false;
    }
    if (BUILTIN_LED_POWER_RE.test(power)) return true;
    if (/\bLED\b/i.test(nameJoined)) return true;
    return false;
  }

  function resolveProductWarrantyText(product) {
    const isLed = isBuiltInLedProduct(product);
    const raw = product && product.warranty
      ? String(product.warranty[state.lang] || product.warranty.tm || '').trim()
      : '';
    if (!isLed) {
      if (!raw || LED_WARRANTY_COPY_RE.test(raw)) return '';
      return raw;
    }
    return raw || t('modal.ledWarrantySpec');
  }

  function setOptionalSpec(wrapId, valId, textVal) {
    const wrap = document.getElementById(wrapId);
    const val = document.getElementById(valId);
    if (!wrap || !val) return;
    const clean = String(textVal || '').trim();
    wrap.hidden = !clean;
    val.textContent = clean;
  }

  function localizeDropRange(str) {
    if (!str) return '';
    let out = localizeDimension(str);
    if (state.lang === 'ru') {
      out = out
        .replace('Diwar gurnama ·', 'Настенный монтаж · выступ')
        .replace('çykýan', '')
        .replace('(sazlanýan tros)', '(регулируемый трос)')
        .replace('(sazlanýan)', '(регулируемая)');
    } else if (state.lang === 'en') {
      out = out
        .replace('Diwar gurnama ·', 'Wall mount · projection')
        .replace('çykýan', '')
        .replace('(sazlanýan tros)', '(adjustable cable)')
        .replace('(sazlanýan)', '(adjustable)');
    }
    return out.trim();
  }

  function localizeWeight(str) {
    if (!str) return '';
    if (state.lang === 'ru') return String(str).replace(/\bkg\b/gi, 'кг');
    return String(str);
  }

  function populateModal(productId) {
    const product = catalogProducts.find((p) => p.id === productId);
    if (!product) return;

    const imgEl = document.getElementById('modalImage');
    const imgSize = getProductImageSize(product);
    const isBuiltin3d = /^[12478]$/.test(product.model3d || '');
    const usesStudioLight = isBuiltin3d && (!product.image || product.image.startsWith('assets/images/studio-avize'));
    const activeTemp = usesStudioLight ? (cardLightState[product.id] || state.modalTemp || 'dual') : 'dual';
    state.modalTemp = activeTemp;
    const primarySrc = usesStudioLight
      ? `assets/images/studio-avize${product.model3d}-${activeTemp}.jpg`
      : product.image;

    imgEl.src = primarySrc;
    imgEl.alt = product.name[state.lang] || product.name.tm;
    imgEl.width = imgSize.w;
    imgEl.height = imgSize.h;
    imgEl.className = product.contain ? 'modal__img modal__img--contain' : 'modal__img';

    const lightBar = document.getElementById('modalLightBar');
    if (lightBar) {
      lightBar.hidden = !usesStudioLight;
      if (usesStudioLight) {
        lightBar.querySelectorAll('[data-modal-temp]').forEach((b) => {
          const match = b.getAttribute('data-modal-temp') === activeTemp;
          b.classList.toggle('is-active', match);
          b.setAttribute('aria-pressed', String(match));
        });
      }
    }

    const thumbsEl = document.getElementById('modalGalleryThumbs');
    if (thumbsEl) {
      const extraGallery = Array.isArray(product.gallery) ? product.gallery.filter(Boolean) : [];
      if (extraGallery.length > 0) {
        const allPhotos = [primarySrc, ...extraGallery.filter((u) => u !== primarySrc)];
        thumbsEl.hidden = false;
        thumbsEl.innerHTML = allPhotos
          .map(
            (url, idx) =>
              `<button type="button" class="modal-thumb${idx === 0 ? ' is-active' : ''}" data-modal-photo="${escapeHtml(url)}" aria-label="${escapeHtml(t('modal.galleryLabel'))} ${idx + 1}">` +
              `<img src="${escapeHtml(url)}" alt="" loading="lazy" /></button>`
          )
          .join('');
      } else {
        thumbsEl.hidden = true;
        thumbsEl.innerHTML = '';
      }
    }

    document.getElementById('modalSku').textContent = product.sku;
    const catObj = CATEGORY_LABELS[product.category] || CATEGORY_LABELS.crystal;
    document.getElementById('modalCategory').textContent = catObj[state.lang] || catObj.tm;
    const modalSaleBadge = document.getElementById('modalSaleBadge');
    if (modalSaleBadge) {
      const onSale = Boolean(product.on_sale);
      modalSaleBadge.hidden = !onSale;
      if (onSale) modalSaleBadge.textContent = formatSaleBadgeText(product);
    }
    const modalNewBadge = document.getElementById('modalNewBadge');
    if (modalNewBadge) {
      modalNewBadge.hidden = !isProductNew(product);
    }
    document.getElementById('modalTitle').textContent = product.name[state.lang] || product.name.tm;
    const modalPriceEl = document.getElementById('modalPrice');
    if (modalPriceEl) {
      modalPriceEl.textContent = product.price;
      modalPriceEl.classList.toggle('modal__price--sale', Boolean(product.on_sale));
    }
    const modalPct = getProductDiscountPercent(product);
    const modalDiscountPill = document.getElementById('modalDiscountPill');
    if (modalDiscountPill) {
      modalDiscountPill.hidden = !(product.on_sale && modalPct > 0);
      if (modalPct > 0) modalDiscountPill.textContent = `-${modalPct}%`;
    }
    const modalOldPriceEl = document.getElementById('modalOldPrice');
    if (modalOldPriceEl) {
      const showOld = Boolean(product.on_sale && product.old_price);
      modalOldPriceEl.hidden = !showOld;
      modalOldPriceEl.textContent = showOld ? product.old_price : '';
    }
    const modalSavingsEl = document.getElementById('modalSavingsBadge');
    if (modalSavingsEl) {
      const savedAmt = getProductSavingsAmount(product);
      const showSave = Boolean(product.on_sale && savedAmt > 0);
      modalSavingsEl.hidden = !showSave;
      if (showSave) {
        modalSavingsEl.textContent = state.lang === 'ru'
          ? `${t('catalog.saleSaveWord')}: ${formatTmtPrice(savedAmt)}`
          : `${formatTmtPrice(savedAmt)} ${t('catalog.saleSaveWord')}`;
      }
    }
    const descText = String((product.desc && (product.desc[state.lang] || product.desc.tm)) || '').trim();
    const modalDescEl = document.getElementById('modalDesc');
    if (modalDescEl) {
      modalDescEl.textContent = descText;
      modalDescEl.hidden = !descText;
    }
    const setPrimarySpec = (valId, rawVal) => {
      const el = document.getElementById(valId);
      if (!el) return;
      const text = String(rawVal || '').trim();
      el.textContent = text;
      const wrap = el.closest('.spec-item');
      if (wrap) wrap.hidden = !text;
    };
    setPrimarySpec('modalPower', localizePower(product.power));
    setPrimarySpec('modalDimensions', localizeDimension(product.dimensions));
    setPrimarySpec('modalMaterial', product.material && (product.material[state.lang] || product.material.tm));
    setPrimarySpec('modalArea', localizeArea(product.area));

    setOptionalSpec('modalWeightWrap', 'modalWeight', localizeWeight(product.weight));
    setOptionalSpec('modalDropWrap', 'modalDropRange', localizeDropRange(product.drop_range));
    setOptionalSpec('modalCeilingWrap', 'modalCeilingType', product.ceiling_type && (product.ceiling_type[state.lang] || product.ceiling_type.tm));
    setOptionalSpec('modalControlWrap', 'modalControl', product.control && (product.control[state.lang] || product.control.tm));
    const isLedModel = isBuiltInLedProduct(product);
    setOptionalSpec('modalWarrantyWrap', 'modalWarranty', resolveProductWarrantyText(product));
    const trustWarrantyEl = document.getElementById('modalTrustWarranty');
    if (trustWarrantyEl) {
      trustWarrantyEl.hidden = !isLedModel;
    }

    const stockBadge = document.getElementById('modalStockBadge');
    if (stockBadge) {
      const inStock = product.in_stock !== false;
      stockBadge.className = `stock-pill modal__stock ${inStock ? 'stock-pill--in' : 'stock-pill--out'}`;
      stockBadge.textContent = inStock ? t('catalog.inStock') : t('catalog.waiting');
    }

    syncModalFavoriteBtn(productId);

    const btn3d = document.getElementById('modalView3DBtn');
    const modelTarget = product.model3d || product.glbPath;
    if (btn3d) {
      if (modelTarget) {
        btn3d.hidden = false;
        btn3d.dataset.model3d = modelTarget;
        btn3d.dataset.modelLabel = product.name[state.lang] || product.name.tm;
      } else {
        btn3d.hidden = true;
      }
    }

    const waText = encodeURIComponent(
      `${t('modal.whatsappTemplate')} ${product.name[state.lang] || product.name.tm} (${product.sku} · ${product.price})`
    );
    document.getElementById('modalWhatsappBtn').href =
      `https://wa.me/${WHATSAPP_NUMBER}?text=${waText}`;
  }

  function getModalFocusable(modal) {
    return Array.from(
      modal.querySelectorAll('a[href], button:not([disabled]):not([hidden]), [tabindex]:not([tabindex="-1"])')
    ).filter((el) => !el.hidden && el.offsetParent !== null);
  }

  function openModal(productId) {
    lastFocusedBeforeModal = document.activeElement;
    state.activeProductId = productId;
    populateModal(productId);
    const modal = document.getElementById('productModal');
    if (!modal) return;
    modal.hidden = false;
    syncBodyModalLock();
    const closeBtn = document.getElementById('modalClose');
    if (closeBtn) {
      requestAnimationFrame(() => closeBtn.focus());
    }
  }

  function openPhotoLightbox(src, caption) {
    const lb = document.getElementById('photoLightbox');
    const lbImg = document.getElementById('photoLightboxImg');
    const lbCap = document.getElementById('photoLightboxCaption');
    if (!lb || !lbImg || !src) return;
    lbImg.src = src;
    lbImg.alt = caption || '';
    if (lbCap) lbCap.textContent = caption || '';
    lb.hidden = false;
    syncBodyModalLock();
    const closeBtn = document.getElementById('photoLightboxClose');
    if (closeBtn) closeBtn.focus();
  }

  function closePhotoLightbox() {
    const lb = document.getElementById('photoLightbox');
    if (!lb || lb.hidden) return;
    lb.hidden = true;
    const lbImg = document.getElementById('photoLightboxImg');
    if (lbImg) lbImg.removeAttribute('src');
    syncBodyModalLock();
  }

  function closeModal() {
    closePhotoLightbox();
    if (!state.activeProductId) return;
    state.activeProductId = null;
    const modal = document.getElementById('productModal');
    if (modal) modal.hidden = true;
    const imgEl = document.getElementById('modalImage');
    if (imgEl) imgEl.removeAttribute('src');
    syncBodyModalLock();
    if (lastFocusedBeforeModal && typeof lastFocusedBeforeModal.focus === 'function') {
      lastFocusedBeforeModal.focus();
      lastFocusedBeforeModal = null;
    }
  }

  function initModal() {
    const modal = document.getElementById('productModal');
    const closeBtn = document.getElementById('modalClose');
    const backdrop = document.getElementById('modalBackdrop');
    if (closeBtn) closeBtn.addEventListener('click', closeModal);
    if (backdrop) backdrop.addEventListener('click', closeModal);

    const modalView3DBtn = document.getElementById('modalView3DBtn');
    const openCurrentModalPhotoFullscreen = () => {
      const imgEl = document.getElementById('modalImage');
      if (!imgEl || !imgEl.getAttribute('src')) return;
      const product = state.activeProductId
        ? catalogProducts.find((p) => p.id === state.activeProductId)
        : null;
      const capParts = [];
      if (product) {
        if (product.sku) capParts.push(product.sku);
        const title = (product.name && (product.name[state.lang] || product.name.tm)) || '';
        if (title) capParts.push(title);
        if (product.dimensions) capParts.push(localizeDimension(product.dimensions));
        if (product.price) capParts.push(product.price);
      }
      openPhotoLightbox(imgEl.getAttribute('src'), capParts.join(' · '));
    };

    const modalImgEl = document.getElementById('modalImage');
    const modalZoomBtn = document.getElementById('modalZoomBtn');
    if (modalImgEl) {
      modalImgEl.addEventListener('click', openCurrentModalPhotoFullscreen);
    }
    if (modalZoomBtn) {
      modalZoomBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        openCurrentModalPhotoFullscreen();
      });
    }

    const lbClose = document.getElementById('photoLightboxClose');
    const lbBackdrop = document.getElementById('photoLightboxBackdrop');
    const lbImgEl = document.getElementById('photoLightboxImg');
    if (lbClose) lbClose.addEventListener('click', closePhotoLightbox);
    if (lbBackdrop) lbBackdrop.addEventListener('click', closePhotoLightbox);
    if (lbImgEl) lbImgEl.addEventListener('click', closePhotoLightbox);
    if (modalView3DBtn) {
      modalView3DBtn.addEventListener('click', () => {
        if (modalView3DBtn.dataset.model3d) {
          openModelInShowroom(
            modalView3DBtn.dataset.model3d,
            modalView3DBtn.dataset.modelLabel || ''
          );
        }
      });
    }

    const modalLightBar = document.getElementById('modalLightBar');
    if (modalLightBar) {
      modalLightBar.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-modal-temp]');
        if (!btn || !state.activeProductId) return;
        const product = catalogProducts.find((p) => p.id === state.activeProductId);
        const isBuiltin3d = Boolean(product && /^[12478]$/.test(product.model3d || ''));
        if (!product || !isBuiltin3d) return;
        const temp = btn.getAttribute('data-modal-temp');
        state.modalTemp = temp;
        cardLightState[product.id] = temp;
        const imgEl = document.getElementById('modalImage');
        const nextSrc = `assets/images/studio-avize${product.model3d}-${temp}.jpg`;
        if (imgEl) imgEl.src = nextSrc;
        modalLightBar.querySelectorAll('[data-modal-temp]').forEach((b) => {
          const match = b === btn;
          b.classList.toggle('is-active', match);
          b.setAttribute('aria-pressed', String(match));
        });
        const cardEl = document.querySelector(`#catalogGrid .product-card[data-id="${CSS.escape(product.id)}"]`);
        if (cardEl) {
          cardEl.setAttribute('data-card-light', temp);
          const cardImg = cardEl.querySelector('.product-card__img');
          if (cardImg) cardImg.src = nextSrc;
          cardEl.querySelectorAll('[data-card-light-btn]').forEach((b) => {
            const match = b.getAttribute('data-temp') === temp;
            b.classList.toggle('is-active', match);
            b.setAttribute('aria-pressed', String(match));
          });
        }
        const firstThumb = document.querySelector('#modalGalleryThumbs .modal-thumb');
        if (firstThumb) {
          firstThumb.setAttribute('data-modal-photo', nextSrc);
          const thumbImg = firstThumb.querySelector('img');
          if (thumbImg) thumbImg.src = nextSrc;
          document.querySelectorAll('#modalGalleryThumbs .modal-thumb').forEach((tb) => {
            tb.classList.toggle('is-active', tb === firstThumb);
          });
        }
      });
    }

    const thumbsEl = document.getElementById('modalGalleryThumbs');
    if (thumbsEl) {
      thumbsEl.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-modal-photo]');
        if (!btn) return;
        const url = btn.getAttribute('data-modal-photo');
        const imgEl = document.getElementById('modalImage');
        if (imgEl && url) imgEl.src = url;
        thumbsEl.querySelectorAll('.modal-thumb').forEach((tb) => {
          tb.classList.toggle('is-active', tb === btn);
        });
      });
    }

    document.addEventListener('keydown', (e) => {
      const lb = document.getElementById('photoLightbox');
      if (lb && !lb.hidden) {
        if (e.key === 'Escape') {
          e.preventDefault();
          closePhotoLightbox();
        }
        return;
      }
      if (!state.activeProductId || !modal || modal.hidden) return;
      if (e.key === 'Escape') {
        closeModal();
        return;
      }
      if (e.key === 'Tab') {
        const focusable = getModalFocusable(modal);
        if (!focusable.length) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    });
  }

  /* ========================================================================
     4. VIDEO SHOWCASE CONTROLS (RELIABLE PLAYBACK + VIEWPORT AUTO-PLAY)
     ======================================================================== */
  function initVideoShowcase() {
    const video = document.getElementById('showroomVideo');
    const frame = document.getElementById('videoFrame');
    const errorBox = document.getElementById('videoError');
    const retryBtn = document.getElementById('videoRetryBtn');
    const centerPlayBtn = document.getElementById('videoCenterPlay');
    const playToggleBtn = document.getElementById('videoPlayToggle');
    const muteToggleBtn = document.getElementById('videoMuteToggle');
    const fullscreenBtn = document.getElementById('videoFullscreenToggle');
    const progressBar = document.getElementById('videoProgress');
    const progressFill = document.getElementById('videoProgressFill');

    if (!video || !frame) return;

    let userPaused = false;

    function hideError() {
      if (errorBox) errorBox.hidden = true;
    }

    function showError() {
      if (errorBox) errorBox.hidden = false;
      syncPlayIcons();
    }

    function syncPlayIcons() {
      const playing = !video.paused && !video.ended;
      frame.classList.toggle('is-playing', playing);
      if (playToggleBtn) playToggleBtn.setAttribute('aria-pressed', String(playing));
      if (centerPlayBtn) centerPlayBtn.setAttribute('aria-pressed', String(playing));
    }

    function syncMuteIcon() {
      if (muteToggleBtn) {
        muteToggleBtn.classList.toggle('is-muted', video.muted);
        muteToggleBtn.setAttribute('aria-pressed', String(!video.muted));
      }
    }

    function playVideo() {
      hideError();
      if (video.error || video.readyState === 0) {
        video.load();
      }
      const promise = video.play();
      if (promise && typeof promise.catch === 'function') {
        promise.catch(() => {
          syncPlayIcons();
        });
      }
    }

    function togglePlay() {
      if (video.paused || video.ended) {
        userPaused = false;
        playVideo();
      } else {
        userPaused = true;
        video.pause();
      }
    }

    function toggleFullscreen() {
      if (document.fullscreenElement === frame) {
        document.exitFullscreen().catch(() => {});
      } else if (frame.requestFullscreen) {
        frame.requestFullscreen().catch(() => {});
      }
    }

    video.addEventListener('error', () => {
      if (video.error) {
        showError();
      }
    });
    video.addEventListener('loadeddata', hideError);
    video.addEventListener('canplay', hideError);
    video.addEventListener('playing', () => {
      hideError();
      syncPlayIcons();
    });
    video.addEventListener('play', syncPlayIcons);
    video.addEventListener('pause', syncPlayIcons);
    video.addEventListener('timeupdate', () => {
      if (!video.duration) return;
      const pct = Math.min(100, Math.max(0, (video.currentTime / video.duration) * 100));
      if (progressFill) progressFill.style.width = `${pct}%`;
      if (progressBar) progressBar.setAttribute('aria-valuenow', String(Math.round(pct)));
    });

    if (retryBtn) {
      retryBtn.addEventListener('click', () => {
        userPaused = false;
        playVideo();
      });
    }

    if (centerPlayBtn) centerPlayBtn.addEventListener('click', togglePlay);
    if (playToggleBtn) playToggleBtn.addEventListener('click', togglePlay);
    video.addEventListener('click', togglePlay);

    if (fullscreenBtn) {
      fullscreenBtn.addEventListener('click', toggleFullscreen);
    }

    frame.addEventListener('dblclick', (e) => {
      if (e.target.closest('button') || e.target.closest('#videoProgress')) return;
      toggleFullscreen();
    });

    if (muteToggleBtn) {
      muteToggleBtn.addEventListener('click', () => {
        video.muted = !video.muted;
        syncMuteIcon();
      });
    }

    if (progressBar) {
      progressBar.addEventListener('click', (e) => {
        if (!video.duration) return;
        const rect = progressBar.getBoundingClientRect();
        const ratio = Math.min(Math.max((e.clientX - rect.left) / rect.width, 0), 1);
        video.currentTime = ratio * video.duration;
      });

      progressBar.addEventListener('keydown', (e) => {
        if (!video.duration) return;
        const step = Math.max(2, video.duration * 0.05);
        if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
          e.preventDefault();
          video.currentTime = Math.min(video.duration, video.currentTime + step);
        } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
          e.preventDefault();
          video.currentTime = Math.max(0, video.currentTime - step);
        } else if (e.key === 'Home') {
          e.preventDefault();
          video.currentTime = 0;
        } else if (e.key === 'End') {
          e.preventDefault();
          video.currentTime = video.duration;
        }
      });
    }

    if ('IntersectionObserver' in window) {
      new IntersectionObserver(
        (entries) => {
          const entry = entries[0];
          if (!entry) return;
          if (entry.isIntersecting && entry.intersectionRatio >= 0.35) {
            if (!userPaused && !prefersReducedMotion() && video.paused) {
              playVideo();
            }
          } else if (!entry.isIntersecting && !video.paused) {
            video.pause();
          }
        },
        { threshold: [0.05, 0.35] }
      ).observe(frame);
    }

    syncPlayIcons();
    syncMuteIcon();
  }

  /* ========================================================================
     5. INTERACTIVE 3D SHOWROOM — OPTIMIZED GLB + BLENDER CYCLES LOOK
     - Gerçek Blender modelleri: OPTIMIZED/avize1..8.glb (.glb.js) & models_3d_new/*.glb
       · Live Server / http  -> OPTIMIZED/avizeN.glb doğrudan yüklenir
       · file:/// (çift tık) -> OPTIMIZED/avizeN.glb.js kullanılır
     - Tam Optik Kalite:
       · GPU 512×256 HDR stüdyo yansıma kubbesi + PMREM (Model 1 sonrası cool/warm ön-ısıtma)
       · K9 kristal shader (3-tap RGB dispersiyon + TIR + transmission + coreLights)
       · Satine tüy shader (Avize 2: yarı saydam cam + _tmp_feather_normal + subsurface)
       · AgX Medium High Contrast + Karis ortalamalı Bloom (YagtyPostFX)
     ======================================================================== */
  const MODEL_PATHS = {
    1: 'OPTIMIZED/avize1.glb',
    2: 'OPTIMIZED/avize2.glb',
    4: 'OPTIMIZED/avize4.glb',
    7: 'OPTIMIZED/avize7.glb',
    8: 'OPTIMIZED/avize8.glb',
  };

  const MODEL_EMBED_PATHS = {
    1: 'OPTIMIZED/avize1.glb.js',
    2: 'OPTIMIZED/avize2.glb.js',
    4: 'OPTIMIZED/avize4.glb.js',
    7: 'OPTIMIZED/avize7.glb.js',
    8: 'OPTIMIZED/avize8.glb.js',
  };

  const EMISSION_SCALE = 0.14;
  const MAX_CORE_LIGHTS = 4;

  const LIGHT_COLOR_KEYS = [
    'key', 'rim', 'top', 'core', 'crystalCore', 'featherCore', 'sparkle', 'halo',
  ];
  const LIGHT_SCALAR_KEYS = [
    'keyInt', 'rimInt', 'topInt', 'coreInt', 'crystalPower',
    'featherPower', 'coolEmission', 'warmEmission', 'haloInt',
  ];

  const LIGHT_PRESETS = {
    cool: {
      key: [0.86, 0.94, 1.0], keyInt: 1.55,
      rim: [0.78, 0.90, 1.0], rimInt: 1.45,
      top: [0.92, 0.97, 1.0], topInt: 0.72,
      core: [0.76, 0.91, 1.0], coreInt: 1.65,
      crystalCore: [0.78, 0.92, 1.0], crystalPower: 1.28,
      featherCore: [0.88, 0.95, 1.0], featherPower: 0.40,
      coolEmission: 58, warmEmission: 0,
      sparkle: [0.88, 0.96, 1.0],
      halo: [0.45, 0.70, 1.0], haloInt: 0.007,
      bgGlow:
        'radial-gradient(circle at 50% 48%, rgba(120, 185, 255, 0.05) 0%, rgba(2, 3, 5, 0.98) 44%, #000001 100%)',
    },
    warm: {
      key: [1.0, 0.78, 0.40], keyInt: 1.70,
      rim: [1.0, 0.72, 0.34], rimInt: 1.35,
      top: [1.0, 0.82, 0.46], topInt: 0.78,
      core: [1.0, 0.68, 0.22], coreInt: 1.80,
      crystalCore: [1.0, 0.78, 0.38], crystalPower: 1.38,
      featherCore: [1.0, 0.86, 0.60], featherPower: 0.42,
      coolEmission: 0, warmEmission: 60,
      sparkle: [1.0, 0.86, 0.54],
      halo: [1.0, 0.64, 0.22], haloInt: 0.008,
      bgGlow:
        'radial-gradient(circle at 50% 48%, rgba(235, 168, 52, 0.06) 0%, rgba(4, 3, 2, 0.98) 44%, #000001 100%)',
    },
    dual: {
      key: [1.0, 0.91, 0.72], keyInt: 1.62,
      rim: [0.84, 0.93, 1.0], rimInt: 1.45,
      top: [1.0, 0.94, 0.84], topInt: 0.75,
      core: [1.0, 0.91, 0.70], coreInt: 1.85,
      crystalCore: [1.0, 0.94, 0.80], crystalPower: 1.38,
      featherCore: [1.0, 0.97, 0.92], featherPower: 0.42,
      coolEmission: 38, warmEmission: 42,
      sparkle: [1.0, 0.96, 0.88],
      halo: [1.0, 0.85, 0.58], haloInt: 0.007,
      bgGlow:
        'radial-gradient(circle at 50% 48%, rgba(230, 198, 124, 0.05) 0%, rgba(3, 3, 4, 0.98) 44%, #000001 100%)',
    },
  };

  const MATERIAL_TUNING = {
    Mat_RoyalBrassGold22K: { metalness: 1.0, roughness: 0.11, env: 1.35, clearcoat: 0.35, clearcoatRoughness: 0.05 },
    Mat_CrownDarkBrass: { metalness: 0.98, roughness: 0.14, env: 1.25, clearcoat: 0.55, clearcoatRoughness: 0.04 },
    Mat_ChampagneBrass: { metalness: 1.0, roughness: 0.14, env: 1.32, clearcoat: 0.30, clearcoatRoughness: 0.06 },
    Mat_BrushedChampagneAlloy: { metalness: 1.0, roughness: 0.12, env: 1.36, clearcoat: 0.35, clearcoatRoughness: 0.04 },
    Mat_SatinBrushedGold: { metalness: 0.96, roughness: 0.26, env: 1.18, clearcoat: 0.08, clearcoatRoughness: 0.22 },
    Mat_DarkBronzePlate: { metalness: 0.35, roughness: 0.68, env: 0.55 },
    Mat_AntiqueGoldStars: { metalness: 1.0, roughness: 0.14, env: 1.55, clearcoat: 0.42, clearcoatRoughness: 0.06 },
    Mat_PolishedChromeCanopy: { metalness: 1.0, roughness: 0.032, env: 1.12 },
    Mat_ChampagneMirrorCanopy: { metalness: 1.0, roughness: 0.042, env: 1.12 },
    Mat_E14BrassSocket: { metalness: 0.98, roughness: 0.22, env: 1.0 },
    Mat_GoldenSilkSleeve: { roughness: 0.52, env: 0.65 },
    Mat_ObsidianBlackMetal: { metalness: 0.90, roughness: 0.16, env: 1.18, clearcoat: 0.45, clearcoatRoughness: 0.08 },
    Mat_DarkMirrorChrome: { metalness: 1.0, roughness: 0.045, env: 1.45, clearcoat: 0.55, clearcoatRoughness: 0.03 },
    Mat_MatteBlackFrame: { metalness: 0.20, roughness: 0.56, env: 0.42 },
    Mat_SatinSilverFrame: { metalness: 0.94, roughness: 0.16, env: 1.15, clearcoat: 0.25, clearcoatRoughness: 0.08 },
  };

  const TEXTURE_PROPS = [
    'map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap',
    'aoMap', 'alphaMap', 'bumpMap', 'specularMap', 'envMap',
    'transmissionMap', 'thicknessMap', 'clearcoatMap', 'clearcoatNormalMap',
    'clearcoatRoughnessMap', 'specularIntensityMap', 'specularColorMap',
  ];

  const isMobileDevice =
    /Mobi|Android|iPhone|iPad|iPod/i.test(navigator.userAgent || '') || window.innerWidth <= 768;
  const deviceMemGb = Number(navigator.deviceMemory || 8);
  const cpuCores = Number(navigator.hardwareConcurrency || 8);
  const saveDataPref = Boolean(navigator.connection && navigator.connection.saveData);
  const isLowMemDevice = deviceMemGb <= 4;
  const isLowEndDevice = isLowMemDevice || saveDataPref || (isMobileDevice && cpuCores <= 6);
  const isBudgetGpu = isMobileDevice || isLowMemDevice || saveDataPref;

  let showroomInitialized = false;
  let webglFailed = false;
  let contextLost = false;
  let hasCompiledInitial = false;
  let idlePrefetchScheduled = false;

  let scene, camera, renderer, controls, gltfLoader, dracoLoader, postFx;
  let swayPivot, modelHolder;
  let activeModelGroup = null;
  let activeModelInfo = null;
  let keyLight, rimLight, topLight, ambientLight;
  let staticLightDirs = null;
  const coreLights = [];
  let matGroups = { ledCool: [], ledWarm: [], crystal: [], feather: [] };
  let sparkleMaterial = null;
  let defaultCameraPos = null;
  let defaultTarget = null;
  let loadRequestToken = 0;
  let cameraTween = null;
  let viewerVisible = true;
  let isPageScrolling = false;
  let pageScrollResumeTimer = null;
  let lastGlobalScrollTime = 0;
  let pendingShowroomBootTimer = null;
  let pendingShowroomModelId = null;

  window.addEventListener(
    'scroll',
    () => {
      lastGlobalScrollTime = performance.now();
    },
    { passive: true }
  );

  function runWhenScrollIdle(fn, minIdleMs) {
    const threshold = minIdleMs || 120;
    const elapsed = performance.now() - lastGlobalScrollTime;
    if (elapsed >= threshold) {
      fn();
      return;
    }
    const waitMs = Math.max(20, threshold - elapsed + 10);
    setTimeout(() => runWhenScrollIdle(fn, threshold), waitMs);
  }
  let rafId = null;
  let clock = null;
  let qualityTier = 0;
  let fpsAccumTime = 0;
  let fpsAccumFrames = 0;
  let sparkleIntensityScale = 1.0;

  const cachedModels = {};
  const prefetchPromises = {};
  const envCache = {};
  const embeddedStore = {};
  const embeddedWaiters = {};
  const embeddedScriptRequested = {};

  let opticalUniforms = null;

  const lightNow = {
    key: [0, 0, 0], rim: [0, 0, 0], top: [0, 0, 0], core: [0, 0, 0],
    crystalCore: [0, 0, 0], featherCore: [0, 0, 0], sparkle: [1, 1, 1], halo: [0, 0, 0],
    keyInt: 0, rimInt: 0, topInt: 0, coreInt: 0,
    crystalPower: 0, featherPower: 0,
    coolEmission: 0, warmEmission: 0, haloInt: 0,
  };
  let lightTarget = LIGHT_PRESETS.dual;
  let lightsConverged = false;

  function ensureOpticalUniforms() {
    if (opticalUniforms) return opticalUniforms;
    const THREE = window.THREE;
    opticalUniforms = {
      uCorePos: {
        value: [
          new THREE.Vector3(),
          new THREE.Vector3(),
          new THREE.Vector3(),
          new THREE.Vector3(),
        ],
      },
      uCoreCount: { value: 2 },
      uCoreColor: { value: new THREE.Color(1, 0.95, 0.82) },
      uCorePower: { value: 1.7 },
      uFeatherColor: { value: new THREE.Color(1, 0.97, 0.92) },
      uFeatherPower: { value: 0.66 },
      uDispersion: { value: 0.52 },
    };
    return opticalUniforms;
  }

  function updateViewerMeta() {
    const badge = document.getElementById('viewerSourceBadge');
    const specEl = document.getElementById('viewerModelSpec');

    if (badge) {
      if (state.viewerSourceMode === 'custom') {
        badge.textContent = state.customModelIsCatalog
          ? state.customFileName
          : `${t('showroom.badgeCustom')}: ${state.customFileName}`;
      } else if (state.viewerSourceMode === 'procedural') {
        badge.textContent = t('showroom.model' + state.activeModelId);
      } else if (state.viewerSourceMode === 'local') {
        const prod = catalogProducts.find((p) => String(p.model3d) === String(state.activeModelId));
        badge.textContent = prod ? (prod.name[state.lang] || prod.name.tm || '') : t(`showroom.model${state.activeModelId}`);
      } else {
        badge.textContent = t('showroom.badgeDemo');
      }
    }

    if (specEl) {
      specEl.textContent =
        state.viewerSourceMode === 'custom'
          ? (state.customModelSpec || state.customFileName)
          : t(`showroom.spec${state.activeModelId}`);
    }
  }

  function setViewerNotice(message, showRetry) {
    const notice = document.getElementById('viewerNotice');
    const textEl = document.getElementById('viewerNoticeText');
    const retryBtn = document.getElementById('viewerNoticeRetryBtn');
    if (!notice || !textEl) return;
    if (!message) {
      notice.hidden = true;
      return;
    }
    textEl.textContent = message;
    if (retryBtn) retryBtn.hidden = !showRetry;
    notice.hidden = false;
  }

  function setLoaderVisible(visible, progressPct) {
    const loader = document.getElementById('viewerLoader');
    const textEl = document.getElementById('viewerLoaderText');
    const progressFill = document.getElementById('viewerProgressFill');

    if (loader) {
      loader.classList.toggle('is-visible', visible);
      loader.setAttribute('aria-hidden', String(!visible));
    }
    if (textEl) {
      const base = t('showroom.loading');
      textEl.textContent =
        typeof progressPct === 'number' && progressPct > 0 && progressPct < 100
          ? `${base} (${progressPct}%)`
          : base;
    }
    if (progressFill) {
      const pct = typeof progressPct === 'number' ? Math.max(0, Math.min(100, progressPct)) : 0;
      progressFill.style.width = `${pct}%`;
    }
  }

  function showWebglFallback() {
    webglFailed = true;
    setLoaderVisible(false);
    setViewerNotice(null);
    const fb = document.getElementById('viewerFallback');
    if (fb) fb.hidden = false;
    const canvas = document.getElementById('chandelierCanvas');
    if (canvas) canvas.style.display = 'none';
  }

  /* ---------- Embedded (file:///) GLB loading: <script> + gzip + base64 ---------- */
  function resolveEmbeddedWaiters(id) {
    const list = embeddedWaiters[id] || [];
    embeddedWaiters[id] = [];
    list.forEach((w) => w.resolve(embeddedStore[id]));
  }

  window.YAGTY_GLB_REGISTER = function (id, enc, data) {
    embeddedStore[String(id)] = { enc, data };
    resolveEmbeddedWaiters(String(id));
  };

  if (window.YAGTY_GLB_PENDING) {
    Object.keys(window.YAGTY_GLB_PENDING).forEach((id) => {
      embeddedStore[id] = window.YAGTY_GLB_PENDING[id];
    });
    window.YAGTY_GLB_PENDING = null;
  }

  function base64ToBytes(b64) {
    const bin = window.atob(b64);
    const len = bin.length;
    const out = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
      out[i] = bin.charCodeAt(i);
    }
    return out;
  }

  async function decodeEmbeddedEntry(entry) {
    const bytes = base64ToBytes(entry.data);
    if (entry.enc === 'gzip-base64') {
      if (!('DecompressionStream' in window)) {
        throw new Error('DecompressionStream not supported in this browser');
      }
      const stream = new Blob([bytes]).stream().pipeThrough(new window.DecompressionStream('gzip'));
      return new Response(stream).arrayBuffer();
    }
    return bytes.buffer;
  }

  function requestEmbeddedGlb(id) {
    if (embeddedStore[id]) return Promise.resolve(embeddedStore[id]);
    return new Promise((resolve, reject) => {
      (embeddedWaiters[id] = embeddedWaiters[id] || []).push({ resolve, reject });
      if (embeddedScriptRequested[id]) return;
      embeddedScriptRequested[id] = true;
      const script = document.createElement('script');
      script.src = MODEL_EMBED_PATHS[id];
      script.async = true;
      script.onload = () => {
        if (script.parentNode) script.parentNode.removeChild(script);
      };
      script.onerror = () => {
        if (script.parentNode) script.parentNode.removeChild(script);
        embeddedScriptRequested[id] = false;
        const list = embeddedWaiters[id] || [];
        embeddedWaiters[id] = [];
        list.forEach((w) => w.reject(new Error(`Embedded model ${id} could not be loaded`)));
      };
      document.head.appendChild(script);
    });
  }

  async function loadEmbeddedGltf(id) {
    const entry = await requestEmbeddedGlb(id);
    const buffer = await decodeEmbeddedEntry(entry);
    delete embeddedStore[id];
    embeddedScriptRequested[id] = false;
    return parseGltfBuffer(buffer);
  }

  function parseGltfBuffer(buffer) {
    return new Promise((resolve, reject) => {
      gltfLoader.parse(buffer, '', resolve, reject);
    });
  }

  async function loadGltfUrl(url, onProgress, timeoutMs = 25000) {
    if (typeof window.fetch !== 'function' || window.location.protocol === 'file:') {
      return new Promise((resolve, reject) => {
        gltfLoader.load(url, resolve, onProgress, reject);
      });
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      throw new Error('offline');
    }
    const controller = new AbortController();
    let stallTimer = null;
    const armTimer = () => {
      if (stallTimer) clearTimeout(stallTimer);
      stallTimer = setTimeout(() => controller.abort(), timeoutMs);
    };
    const onOffline = () => controller.abort();
    window.addEventListener('offline', onOffline);
    armTimer();
    try {
      const res = await fetch(url, { signal: controller.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const contentLen = parseInt(res.headers.get('content-length') || '0', 10) || 0;
      let buffer;
      if (res.body && typeof res.body.getReader === 'function') {
        const reader = res.body.getReader();
        const chunks = [];
        let loaded = 0;
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          armTimer();
          chunks.push(value);
          loaded += value.byteLength;
          if (typeof onProgress === 'function') {
            onProgress({ loaded, total: contentLen, lengthComputable: contentLen > 0 });
          }
        }
        const merged = new Uint8Array(loaded);
        let offset = 0;
        for (let i = 0; i < chunks.length; i++) {
          merged.set(chunks[i], offset);
          offset += chunks[i].byteLength;
        }
        buffer = merged.buffer;
      } else {
        buffer = await res.arrayBuffer();
        if (typeof onProgress === 'function') {
          onProgress({ loaded: buffer.byteLength, total: buffer.byteLength, lengthComputable: true });
        }
      }
      return await parseGltfBuffer(buffer);
    } finally {
      if (stallTimer) clearTimeout(stallTimer);
      window.removeEventListener('offline', onOffline);
    }
  }

  /* ---------- Fast Optical K9 Crystal & Frosted Satin Feather Shaders (Zero Double-Pass Transmission Overhead) ---------- */
  function patchCrystalMaterial(mat, variant) {
    const THREE = window.THREE;
    const opt = ensureOpticalUniforms();
    // variant: 'clear' | 'smoked' | 'smokedBronze' | 'champagne' | 'ice'
    const vKey = variant === true ? 'smoked' : (variant || 'clear');
    const isSmoked = vKey === 'smoked' || vKey === 'smokedBronze';
    const isIce = vKey === 'ice';
    const tintMap = {
      clear: new THREE.Color(0.98, 0.99, 1.0),
      smoked: new THREE.Color(0.28, 0.31, 0.36),
      smokedBronze: new THREE.Color(0.36, 0.18, 0.06),
      champagne: new THREE.Color(1.0, 0.84, 0.58),
      ice: new THREE.Color(0.92, 0.96, 1.0),
    };
    const tintCol = tintMap[vKey] || tintMap.clear;
    const smokedVal = isSmoked ? 1.0 : 0.0;
    const iceVal = isIce ? 1.0 : 0.0;

    mat.customProgramCacheKey = () => `yagty_k9_glass_v6_${vKey}`;
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uCorePos = opt.uCorePos;
      shader.uniforms.uCoreCount = opt.uCoreCount;
      shader.uniforms.uCoreColor = opt.uCoreColor;
      shader.uniforms.uCorePower = opt.uCorePower;
      shader.uniforms.uDispersion = opt.uDispersion;
      shader.uniforms.uSmoked = { value: smokedVal };
      shader.uniforms.uIce = { value: iceVal };
      shader.uniforms.uCrystalTint = { value: tintCol };

      shader.vertexShader = shader.vertexShader.replace(
        '#include <common>',
        `#include <common>
        varying vec3 vYagtyWorldPos;`
      );
      shader.vertexShader = shader.vertexShader.replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
        vYagtyWorldPos = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;`
      );

      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <common>',
        `#include <common>
        varying vec3 vYagtyWorldPos;
        uniform vec3 uCorePos[4];
        uniform int uCoreCount;
        uniform vec3 uCoreColor;
        uniform float uCorePower;
        uniform float uDispersion;
        uniform float uSmoked;
        uniform float uIce;
        uniform vec3 uCrystalTint;`
      );

      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        float yagtyFres = 0.0;
        {
          // Real cut optical crystal has almost zero chalky Lambertian diffuse;
          // its look comes from crisp facet specular, internal TIR refraction, dispersion & see-through depth.
          float diffKeep = mix( 0.05, 0.14, uIce );
          reflectedLight.directDiffuse *= diffKeep;
          reflectedLight.indirectDiffuse *= diffKeep;

          vec3 vDir = normalize( cameraPosition - vYagtyWorldPos );
          vec3 nDir = normalize( inverseTransformDirection( geometry.normal, viewMatrix ) );
          float ndv = saturate( abs( dot( nDir, vDir ) ) );
          float fres = pow( 1.0 - ndv, 2.25 );
          yagtyFres = fres;

          // Refracted internal bounce (3-tap chromatic RGB dispersion for genuine K9 prism fire!)
          vec3 refrR = refract( -vDir, nDir, 1.0 / 1.69 );
          vec3 refrG = refract( -vDir, nDir, 1.0 / 1.72 );
          vec3 refrB = refract( -vDir, nDir, 1.0 / 1.76 );
          vec3 backR = normalize( reflect( refrR, -nDir ) );
          vec3 backG = normalize( reflect( refrG, -nDir ) );
          vec3 backB = normalize( reflect( refrB, -nDir ) );
          vec3 extRefl = reflect( -vDir, nDir );

          #if defined( USE_ENVMAP ) && defined( ENVMAP_TYPE_CUBE_UV )
            float tirRough = mix( 0.012, 0.14, uIce );
            float extRough = mix( 0.006, 0.06, uIce );
            vec3 tirSample = vec3(
              textureCubeUV( envMap, backR, tirRough ).r,
              textureCubeUV( envMap, backG, tirRough ).g,
              textureCubeUV( envMap, backB, tirRough ).b
            ) * envMapIntensity;
            vec3 reflSample = textureCubeUV( envMap, extRefl, extRough ).rgb * envMapIntensity;

            // High-contrast S-curve so dark studio zones stay rich & transparent while light ribs blaze like diamond facets!
            vec3 tirCrisp = pow( max( tirSample, vec3( 0.0 ) ), vec3( 1.42 ) ) * uCrystalTint;
            vec3 reflCrisp = pow( max( reflSample, vec3( 0.0 ) ), vec3( 1.30 ) ) * mix( vec3( 1.0 ), uCrystalTint, 0.35 );

            float smokeScale = mix( 1.0, 0.62, uSmoked );
            reflectedLight.indirectSpecular *= mix( 0.55, 0.72, uIce );
            reflectedLight.indirectSpecular += tirCrisp * ( 0.34 + 0.62 * fres ) * smokeScale
                                             + reflCrisp * ( 0.14 + 0.54 * fres );
          #endif

          // Focused internal core-light refraction & crisp bevel rim catch
          vec3 internalGlow = vec3( 0.0 );
          float normCores = 1.0 / max( float( uCoreCount ) * 0.65, 1.0 );
          for ( int i = 0; i < 4; i++ ) {
            if ( i >= uCoreCount ) break;
            vec3 toCore = uCorePos[ i ] - vYagtyWorldPos;
            float dist = length( toCore );
            vec3 lDir = toCore / max( dist, 0.001 );
            float backlit = pow( max( dot( vDir, -lDir ), 0.0 ), mix( 5.5, 2.6, uIce ) );
            float refrCatch = pow( max( dot( normalize( refrG ), lDir ), 0.0 ), mix( 6.5, 3.0, uIce ) );
            float bevelCatch = ( 0.10 + 0.90 * fres ) * pow( max( dot( nDir, lDir ) * 0.5 + 0.5, 0.0 ), 2.2 ) * 0.48;
            float atten = 1.0 / ( 0.36 + dist * dist * 4.5 );
            internalGlow += uCoreColor * uCorePower * normCores
              * ( backlit * 0.95 + refrCatch * 0.85 + bevelCatch ) * atten;
          }
          totalEmissiveRadiance += internalGlow * uCrystalTint * mix( 0.82, 0.38, uSmoked );
        }`
      );

      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <output_fragment>',
        `{
          float lumSpark = max( outgoingLight.r, max( outgoingLight.g, outgoingLight.b ) );
          float baseA = diffuseColor.a;
          float dynA = clamp( baseA + yagtyFres * 0.54 + smoothstep( 0.32, 1.65, lumSpark ) * 0.58, baseA, 0.98 );
          gl_FragColor = vec4( outgoingLight, dynA );
        }`
      );
    };
  }

  function patchFeatherMaterial(mat) {
    const opt = ensureOpticalUniforms();
    mat.customProgramCacheKey = () => 'yagty_etched_feather_v4_fast';
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uCorePos = opt.uCorePos;
      shader.uniforms.uCoreCount = opt.uCoreCount;
      shader.uniforms.uFeatherColor = opt.uFeatherColor;
      shader.uniforms.uFeatherPower = opt.uFeatherPower;

      shader.vertexShader = shader.vertexShader.replace(
        '#include <common>',
        `#include <common>
        varying vec3 vYagtyWorldPos;`
      );
      shader.vertexShader = shader.vertexShader.replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
        vYagtyWorldPos = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;`
      );

      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <common>',
        `#include <common>
        varying vec3 vYagtyWorldPos;
        uniform vec3 uCorePos[4];
        uniform int uCoreCount;
        uniform vec3 uFeatherColor;
        uniform float uFeatherPower;`
      );

      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        {
          vec3 vDir = normalize( cameraPosition - vYagtyWorldPos );
          vec3 nDir = inverseTransformDirection( geometry.normal, viewMatrix );
          float ndv = saturate( abs( dot( nDir, vDir ) ) );
          float edgeRelief = 0.45 + 0.55 * ndv;
          vec3 sss = vec3( 0.0 );
          float normF = 1.0 / max( float( uCoreCount ) * 0.6, 1.0 );
          for ( int i = 0; i < 4; i++ ) {
            if ( i >= uCoreCount ) break;
            vec3 toCore = uCorePos[ i ] - vYagtyWorldPos;
            float dist = length( toCore );
            vec3 lDir = toCore / max( dist, 0.001 );
            float back = 0.25 + 0.75 * pow( max( dot( vDir, -lDir ), 0.0 ), 1.8 );
            float atten = 1.0 / ( 0.45 + dist * dist * 1.9 );
            sss += uFeatherColor * uFeatherPower * normF * back * edgeRelief * atten;
          }
          totalEmissiveRadiance += sss;
        }`
      );
    };
  }

  /* ---------- GPU Resource Disposal ---------- */
  function disposeMaterialAndTextures(mat, disposedTextures) {
    if (!mat || mat === sparkleMaterial) return;
    TEXTURE_PROPS.forEach((prop) => {
      const tex = mat[prop];
      if (tex && typeof tex.dispose === 'function' && !disposedTextures.has(tex)) {
        disposedTextures.add(tex);
        tex.dispose();
      }
    });
    if (typeof mat.dispose === 'function') {
      mat.dispose();
    }
  }

  function disposeObject3D(root) {
    if (!root) return;
    const disposedGeometries = new Set();
    const disposedMaterials = new Set();
    const disposedTextures = new Set();
    root.traverse((child) => {
      if (child.geometry && !disposedGeometries.has(child.geometry)) {
        disposedGeometries.add(child.geometry);
        child.geometry.dispose();
      }
      if (child.material) {
        const mats = Array.isArray(child.material) ? child.material : [child.material];
        mats.forEach((m) => {
          if (m && !disposedMaterials.has(m)) {
            disposedMaterials.add(m);
            disposeMaterialAndTextures(m, disposedTextures);
          }
        });
      }
    });
  }

  function detachCurrentModel(dispose) {
    if (!activeModelGroup || !modelHolder) return;
    modelHolder.remove(activeModelGroup);
    if (dispose) {
      disposeObject3D(activeModelGroup);
    }
    activeModelGroup = null;
    activeModelInfo = null;
    matGroups = { ledCool: [], ledWarm: [], crystal: [], feather: [] };
  }

  function disposeEnvCache() {
    Object.keys(envCache).forEach((k) => {
      const entry = envCache[k];
      if (entry && entry.rt && typeof entry.rt.dispose === 'function') {
        entry.rt.dispose();
      }
      delete envCache[k];
    });
    if (window.YagtyDisposeEnvironmentResources) {
      window.YagtyDisposeEnvironmentResources();
    }
  }

  function disposeAllResources() {
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    detachCurrentModel(true);
    Object.keys(cachedModels).forEach((id) => {
      const info = cachedModels[id];
      if (info && info.root) {
        disposeObject3D(info.root);
      }
      delete cachedModels[id];
    });
    disposeEnvCache();
    if (sparkleMaterial) {
      sparkleMaterial.dispose();
      sparkleMaterial = null;
    }
    if (postFx) {
      postFx.dispose();
      postFx = null;
    }
    if (controls && typeof controls.dispose === 'function') {
      controls.dispose();
      controls = null;
    }
    if (dracoLoader && typeof dracoLoader.dispose === 'function') {
      dracoLoader.dispose();
      dracoLoader = null;
    }
    if (renderer) {
      renderer.dispose();
    }
  }

  function normalizeModel(root, targetSize) {
    const THREE = window.THREE;
    root.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(root);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);

    const maxDim = Math.max(size.y, Math.max(size.x, size.z) * 0.95) || 1;
    const scale = (targetSize || 3.35) / maxDim;
    root.scale.multiplyScalar(scale);
    root.position.sub(center.multiplyScalar(scale));
    root.updateMatrixWorld(true);
    return new THREE.Box3().setFromObject(root);
  }

  function materialRole(name) {
    if (name.includes('LED_Soguk') || name.includes('Soguk_Beyaz')) return 'ledCool';
    if (name.includes('LED_Sicak') || name.includes('Sicak_Sari')) return 'ledWarm';
    if (name.includes('AmberMuranoBead')) return 'amberBead';
    if (name.includes('AmberMuranoLotus')) return 'amberGlass';
    if (name.includes('FrostedLotus') || name.includes('Feather')) return 'feather';
    if (name.includes('CrackedIce')) return 'crackedIce';
    if (name.includes('IceBlockCrystal')) return 'iceBlock';
    if (name.includes('ObsidianBlackGlass')) return 'obsidianGlass';
    if (name.includes('WhiteOpalGlass')) return 'opalGlass';
    if (name.includes('BulbClearGlass')) return 'bulbGlass';
    if (name.includes('SmokedBronzeCrystal')) return 'smokedBronzeCrystal';
    if (name.includes('ChampagneK9')) return 'champagneCrystal';
    if (name.includes('SmokedK9')) return 'smokedCrystal';
    if (name.includes('Crystal')) return 'crystal';
    return 'other';
  }

  function enhanceGlbMaterials(root) {
    const THREE = window.THREE;
    const groups = { ledCool: [], ledWarm: [], crystal: [], feather: [] };
    const seen = new Set();

    root.traverse((child) => {
      if (!child.isMesh || !child.material) return;
      const mats = Array.isArray(child.material) ? child.material : [child.material];

      mats.forEach((mat) => {
        if (!mat || seen.has(mat)) return;
        seen.add(mat);
        const name = mat.name || '';
        const role = materialRole(name);
        const tuned = mat.userData.yagtyTuned === true;

        if (role === 'ledCool' || role === 'ledWarm') {
          if (!tuned) {
            mat.emissive = new THREE.Color().setRGB(
              role === 'ledCool' ? 0.78 : 1.0,
              role === 'ledCool' ? 0.91 : 0.66,
              role === 'ledCool' ? 1.0 : 0.18
            );
            mat.emissiveIntensity = 0;
            mat.roughness = 0.1;
          }
          groups[role].push(mat);
        } else if (
          role === 'crystal' ||
          role === 'smokedCrystal' ||
          role === 'smokedBronzeCrystal' ||
          role === 'champagneCrystal' ||
          role === 'iceBlock'
        ) {
          if (!tuned) {
            const variant =
              role === 'smokedBronzeCrystal'
                ? 'smokedBronze'
                : role === 'smokedCrystal'
                  ? 'smoked'
                  : role === 'champagneCrystal'
                    ? 'champagne'
                    : role === 'iceBlock'
                      ? 'ice'
                      : 'clear';
            // Disable Three.js r147 full-scene transmissionRenderTarget double pass for smooth 60fps;
            // crisp refractive crystal glass look is driven by fast single-pass optical TIR + Fresnel shader
            if ('transmission' in mat) mat.transmission = 0;
            mat.transparent = true;
            if (variant === 'clear') {
              mat.opacity = 0.28;
              mat.color = new THREE.Color(0x18202c);
              mat.roughness = 0.015;
              mat.metalness = 0.04;
              mat.envMapIntensity = 1.95;
            } else if (variant === 'champagne') {
              mat.opacity = 0.34;
              mat.color = new THREE.Color(0x3a2a1a);
              mat.roughness = 0.016;
              mat.metalness = 0.05;
              mat.envMapIntensity = 1.95;
            } else if (variant === 'smokedBronze') {
              mat.opacity = 0.44;
              mat.color = new THREE.Color(0x180a02);
              mat.roughness = 0.018;
              mat.metalness = 0.06;
              mat.envMapIntensity = 1.65;
            } else if (variant === 'smoked') {
              mat.opacity = 0.46;
              mat.color = new THREE.Color(0x101318);
              mat.roughness = 0.018;
              mat.metalness = 0.06;
              mat.envMapIntensity = 1.65;
            } else {
              // iceBlock: sculpted sparkling translucent glacier crystal slabs
              mat.opacity = 0.38;
              mat.color = new THREE.Color(0x6e7e90);
              mat.roughness = 0.11;
              mat.metalness = 0.04;
              mat.envMapIntensity = 1.85;
            }
            if ('ior' in mat) mat.ior = variant === 'ice' ? 1.64 : 1.74;
            if ('specularIntensity' in mat) mat.specularIntensity = 1.45;
            if ('clearcoat' in mat) {
              mat.clearcoat = 1.0;
              mat.clearcoatRoughness = variant === 'ice' ? 0.05 : 0.012;
            }
            mat.emissive = new THREE.Color(0x000000);
            mat.emissiveIntensity = 0;
            patchCrystalMaterial(mat, variant);
          }
          groups.crystal.push(mat);
        } else if (role === 'crackedIce') {
          if (!tuned) {
            if ('transmission' in mat) mat.transmission = 0;
            mat.transparent = true;
            mat.opacity = 0.62;
            mat.color = new THREE.Color(0xd2dce8);
            mat.roughness = 0.18;
            mat.metalness = 0.05;
            if ('clearcoat' in mat) {
              mat.clearcoat = 0.90;
              mat.clearcoatRoughness = 0.04;
            }
            mat.envMapIntensity = 1.55;
            mat.emissive = new THREE.Color(0x000000);
            mat.emissiveIntensity = 0;
            patchFeatherMaterial(mat);
          }
          groups.feather.push(mat);
        } else if (role === 'feather') {
          if (!tuned) {
            if ('transmission' in mat) mat.transmission = 0;
            mat.transparent = true;
            mat.opacity = 0.84;
            mat.color = new THREE.Color(0xdce1e8);
            mat.roughness = 0.32;
            mat.metalness = 0.02;
            if ('clearcoat' in mat) {
              mat.clearcoat = 0.24;
              mat.clearcoatRoughness = 0.20;
            }
            mat.envMapIntensity = 0.92;
            mat.emissive = new THREE.Color(0x000000);
            mat.emissiveIntensity = 0;
            patchFeatherMaterial(mat);
          }
          groups.feather.push(mat);
        } else if (role === 'amberGlass') {
          if (!tuned) {
            if ('transmission' in mat) mat.transmission = 0;
            mat.transparent = true;
            mat.opacity = 0.88;
            mat.roughness = 0.18;
            mat.metalness = 0.06;
            if ('clearcoat' in mat) {
              mat.clearcoat = 0.80;
              mat.clearcoatRoughness = 0.06;
            }
            mat.envMapIntensity = 1.25;
            mat.emissive = new THREE.Color(0x000000);
            mat.emissiveIntensity = 0;
            patchFeatherMaterial(mat);
          }
          groups.feather.push(mat);
        } else if (role === 'amberBead') {
          if (!tuned) {
            if ('transmission' in mat) mat.transmission = 0;
            mat.transparent = true;
            mat.opacity = 0.90;
            mat.roughness = 0.14;
            mat.metalness = 0.08;
            if ('clearcoat' in mat) {
              mat.clearcoat = 0.82;
              mat.clearcoatRoughness = 0.05;
            }
            mat.envMapIntensity = 1.25;
          }
        } else if (role === 'obsidianGlass') {
          if (!tuned) {
            if ('transmission' in mat) mat.transmission = 0;
            mat.transparent = false;
            mat.opacity = 1.0;
            mat.color = new THREE.Color(0x050507);
            mat.roughness = 0.06;
            mat.metalness = 0.08;
            if ('clearcoat' in mat) {
              mat.clearcoat = 0.72;
              mat.clearcoatRoughness = 0.05;
            }
            mat.envMapIntensity = 0.52;
            mat.emissive = new THREE.Color(0x000000);
            mat.emissiveIntensity = 0;
          }
        } else if (role === 'opalGlass') {
          if (!tuned) {
            if ('transmission' in mat) mat.transmission = 0;
            mat.transparent = true;
            mat.opacity = 0.90;
            mat.roughness = 0.20;
            mat.metalness = 0.02;
            if ('clearcoat' in mat) {
              mat.clearcoat = 0.55;
              mat.clearcoatRoughness = 0.08;
            }
            mat.envMapIntensity = 1.15;
            mat.emissive = new THREE.Color(0x000000);
            mat.emissiveIntensity = 0;
            patchFeatherMaterial(mat);
          }
          groups.feather.push(mat);
        } else if (role === 'bulbGlass') {
          if (!tuned) {
            // Physical clear bulb glass without triggering extra scene-wide transmission pass
            if ('transmission' in mat) mat.transmission = 0;
            mat.transparent = true;
            mat.opacity = 0.28;
            mat.depthWrite = false;
            mat.roughness = 0.06;
            mat.metalness = 0.1;
            if ('clearcoat' in mat) {
              mat.clearcoat = 1.0;
              mat.clearcoatRoughness = 0.04;
            }
            mat.envMapIntensity = 1.15;
          }
        } else if (!tuned) {
          const key = Object.keys(MATERIAL_TUNING).find((k) => name.indexOf(k) === 0);
          if (key) {
            const cfg = MATERIAL_TUNING[key];
            if (typeof cfg.metalness === 'number') mat.metalness = cfg.metalness;
            if (typeof cfg.roughness === 'number') mat.roughness = cfg.roughness;
            if (typeof cfg.env === 'number') mat.envMapIntensity = cfg.env;
            if (typeof cfg.clearcoat === 'number' && 'clearcoat' in mat) mat.clearcoat = cfg.clearcoat;
            if (typeof cfg.clearcoatRoughness === 'number' && 'clearcoatRoughness' in mat) {
              mat.clearcoatRoughness = cfg.clearcoatRoughness;
            }
          } else if ('transmission' in mat && mat.transmission > 0.05) {
            mat.transmission = 0;
            mat.transparent = true;
            mat.opacity = 0.80;
            if ('clearcoat' in mat) {
              mat.clearcoat = 1.0;
              mat.clearcoatRoughness = 0.03;
            }
            mat.envMapIntensity = 1.45;
          } else if (mat.metalness > 0.5) {
            mat.roughness = Math.min(mat.roughness, 0.18);
            mat.envMapIntensity = 1.5;
          }
        }
        if (!tuned) {
          mat.userData.yagtyTuned = true;
          mat.needsUpdate = true;
        }
      });
    });

    return groups;
  }

  function computeCoreLightPositions(root, modelBox) {
    const THREE = window.THREE;
    const ledBox = new THREE.Box3();
    let hasLed = false;
    root.traverse((child) => {
      if (!child.isMesh || !child.material) return;
      const mats = Array.isArray(child.material) ? child.material : [child.material];
      if (mats.some((m) => m && /LED_|Soguk_Beyaz|Sicak_Sari/.test(m.name || ''))) {
        ledBox.expandByObject(child);
        hasLed = true;
      }
    });

    const mSize = new THREE.Vector3();
    const mCenter = new THREE.Vector3();
    modelBox.getSize(mSize);
    modelBox.getCenter(mCenter);

    const box = hasLed ? ledBox : modelBox;
    const c = new THREE.Vector3();
    const s = new THREE.Vector3();
    box.getCenter(c);
    box.getSize(s);

    const positions = [];
    const tall = mSize.y > Math.max(mSize.x, mSize.z) * 1.6;
    const isHorizontalHalo = hasLed && s.x > mSize.x * 0.55 && s.z > mSize.z * 0.55 && s.y < Math.max(s.x, s.z) * 0.35;
    const isVerticalHalo = hasLed && s.x > mSize.x * 0.5 && s.y > mSize.y * 0.5 && mSize.z < mSize.x * 0.45;
    if (isHorizontalHalo) {
      const rx = s.x * 0.42;
      const rz = s.z * 0.42;
      for (let i = 0; i < MAX_CORE_LIGHTS; i++) {
        const a = (i / MAX_CORE_LIGHTS) * Math.PI * 2;
        positions.push(new THREE.Vector3(c.x + Math.cos(a) * rx, c.y, c.z + Math.sin(a) * rz));
      }
    } else if (isVerticalHalo) {
      const rx = s.x * 0.42;
      const ry = s.y * 0.42;
      for (let i = 0; i < MAX_CORE_LIGHTS; i++) {
        const a = (i / MAX_CORE_LIGHTS) * Math.PI * 2;
        positions.push(new THREE.Vector3(c.x + Math.cos(a) * rx, c.y + Math.sin(a) * ry, c.z));
      }
    } else if (tall) {
      const yTop = Math.min(box.max.y, modelBox.max.y - mSize.y * 0.20);
      const yBot = modelBox.min.y + mSize.y * 0.12;
      const n = MAX_CORE_LIGHTS;
      for (let i = 0; i < n; i++) {
        const y = yTop + ((yBot - yTop) * i) / (n - 1);
        positions.push(new THREE.Vector3(mCenter.x, y, mCenter.z));
      }
    } else {
      positions.push(new THREE.Vector3(mCenter.x, c.y + s.y * 0.08, mCenter.z));
      positions.push(new THREE.Vector3(mCenter.x, c.y - mSize.y * 0.16, mCenter.z));
      positions.push(new THREE.Vector3(mCenter.x, c.y - mSize.y * 0.34, mCenter.z));
    }
    return { positions, tall, size: mSize };
  }

  function createSparkleMaterial() {
    const THREE = window.THREE;
    const d0 = staticLightDirs ? staticLightDirs[0] : new THREE.Vector3(0.6, 0.4, 0.6).normalize();
    const d1 = staticLightDirs ? staticLightDirs[1] : new THREE.Vector3(-0.7, 0.35, -0.5).normalize();
    const d2 = staticLightDirs ? staticLightDirs[2] : new THREE.Vector3(0.05, 0.93, 0.36).normalize();

    return new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uBufferH: { value: 660 },
        uIntensity: { value: 1 },
        uColor: { value: new THREE.Color(1, 0.96, 0.88) },
        uLightDir0: { value: d0.clone() },
        uLightDir1: { value: d1.clone() },
        uLightDir2: { value: d2.clone() },
      },
      vertexShader: /* glsl */ `
        attribute float aPhase;
        attribute float aSpeed;
        attribute float aSize;
        uniform float uTime;
        uniform float uBufferH;
        uniform float uIntensity;
        uniform vec3 uLightDir0;
        uniform vec3 uLightDir1;
        uniform vec3 uLightDir2;
        varying float vIntensity;
        varying float vRot;
        varying float vHue;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vec3 N = normalize(mat3(modelMatrix) * normal);
          vec3 V = normalize(cameraPosition - wp.xyz);
          vec3 R = reflect(-V, N);
          float spec = pow(max(dot(R, uLightDir0), 0.0), 42.0)
                     + pow(max(dot(R, uLightDir1), 0.0), 42.0) * 0.85
                     + pow(max(dot(R, uLightDir2), 0.0), 38.0) * 0.75;
          float tw = pow(0.5 + 0.5 * sin(uTime * aSpeed + aPhase), 36.0);
          float facing = smoothstep(-0.08, 0.30, dot(N, V));
          float I = (spec * 1.45 + tw * 0.80) * facing * uIntensity;
          vIntensity = I;
          vRot = aPhase;
          vHue = fract(aPhase * 1.37);
          vec4 mv = viewMatrix * wp;
          mv.xyz += normalize(-mv.xyz) * 0.028;
          gl_Position = projectionMatrix * mv;
          float px = aSize * uBufferH * 0.032 / max(-mv.z, 0.1) * (0.40 + 0.65 * min(I, 1.5));
          gl_PointSize = I > 0.05 ? clamp(px, 2.0, 34.0) : 0.0;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        varying float vIntensity;
        varying float vRot;
        varying float vHue;
        void main() {
          vec2 p = gl_PointCoord - 0.5;
          float a = vRot * 0.18;
          float c = cos(a), s = sin(a);
          p = mat2(c, -s, s, c) * p;
          float core = exp(-dot(p, p) * 180.0);
          float rays = exp(-abs(p.y) * 95.0) * smoothstep(0.5, 0.0, abs(p.x))
                     + exp(-abs(p.x) * 95.0) * smoothstep(0.5, 0.0, abs(p.y));
          vec2 q = mat2(0.7071, -0.7071, 0.7071, 0.7071) * p;
          float diag = (exp(-abs(q.y) * 125.0) * smoothstep(0.32, 0.0, abs(q.x))
                      + exp(-abs(q.x) * 125.0) * smoothstep(0.32, 0.0, abs(q.y))) * 0.35;
          float v = core * 1.55 + rays * 0.72 + diag;
          if (v < 0.005) discard;
          vec3 prism = mix(vec3(0.86, 0.95, 1.0), vec3(1.0, 0.91, 0.74), vHue);
          vec3 col = mix(uColor, prism, 0.32) * v * vIntensity * 3.8;
          gl_FragColor = vec4(col, 1.0);
        }
      `,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
      blendSrcAlpha: THREE.ZeroFactor,
      blendDstAlpha: THREE.OneFactor,
      toneMapped: false,
    });
  }

  // Single merged THREE.Points draw call per model (A2-PERF-14)
  function addCrystalSparkles(root, totalCount) {
    const THREE = window.THREE;
    if (!sparkleMaterial) sparkleMaterial = createSparkleMaterial();

    root.updateMatrixWorld(true);
    const rootInv = new THREE.Matrix4().copy(root.matrixWorld).invert();
    const meshToRoot = new THREE.Matrix4();
    const normalMat = new THREE.Matrix3();
    const tmpPos = new THREE.Vector3();
    const tmpNor = new THREE.Vector3();

    const targets = [];
    let totalVerts = 0;
    root.traverse((child) => {
      if (!child.isMesh || !child.geometry || !child.material) return;
      const mats = Array.isArray(child.material) ? child.material : [child.material];
      if (!mats.some((m) => m && /Crystal|CrackedIce|IceBlock/.test(m.name || ''))) return;
      const pos = child.geometry.getAttribute('position');
      if (!pos || pos.count === 0) return;
      if (!child.geometry.getAttribute('normal')) child.geometry.computeVertexNormals();
      targets.push(child);
      totalVerts += pos.count;
    });
    if (!targets.length || !totalVerts) return;

    const counts = targets.map((mesh) =>
      Math.max(10, Math.round((mesh.geometry.getAttribute('position').count / totalVerts) * totalCount))
    );
    const grandTotal = counts.reduce((sum, n) => sum + n, 0);

    const positions = new Float32Array(grandTotal * 3);
    const normals = new Float32Array(grandTotal * 3);
    const phases = new Float32Array(grandTotal);
    const speeds = new Float32Array(grandTotal);
    const sizes = new Float32Array(grandTotal);

    let offset = 0;
    targets.forEach((mesh, idx) => {
      const pos = mesh.geometry.getAttribute('position');
      const nor = mesh.geometry.getAttribute('normal');
      const count = counts[idx];

      meshToRoot.multiplyMatrices(rootInv, mesh.matrixWorld);
      normalMat.getNormalMatrix(meshToRoot);

      for (let i = 0; i < count; i++) {
        const vi = Math.floor(Math.random() * pos.count);
        tmpPos.set(pos.getX(vi), pos.getY(vi), pos.getZ(vi)).applyMatrix4(meshToRoot);
        tmpNor.set(nor.getX(vi), nor.getY(vi), nor.getZ(vi)).applyMatrix3(normalMat).normalize();

        const k = offset + i;
        positions[k * 3] = tmpPos.x;
        positions[k * 3 + 1] = tmpPos.y;
        positions[k * 3 + 2] = tmpPos.z;
        normals[k * 3] = tmpNor.x;
        normals[k * 3 + 1] = tmpNor.y;
        normals[k * 3 + 2] = tmpNor.z;
        phases[k] = Math.random() * Math.PI * 2;
        speeds[k] = 0.75 + Math.random() * 2.1;
        sizes[k] = 0.55 + Math.pow(Math.random(), 2.0) * 1.35;
      }
      offset += count;
    });

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
    geo.setAttribute('aSpeed', new THREE.BufferAttribute(speeds, 1));
    geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));

    const points = new THREE.Points(geo, sparkleMaterial);
    points.name = 'YagtyCrystalSparkles';
    points.frustumCulled = false;
    points.renderOrder = 10;
    root.add(points);
  }

  function prepareModel(root, opts) {
    const THREE = window.THREE;
    const options = opts || {};
    const box = normalizeModel(root, options.targetSize || 3.35);
    const center = box.getCenter(new THREE.Vector3());
    const groups = enhanceGlbMaterials(root);
    const core = computeCoreLightPositions(root, box);
    if (options.sparkles !== false) {
      const mobileScale = isBudgetGpu;
      const sparkleCount = mobileScale ? (core.tall ? 140 : 90) : (core.tall ? 520 : 320);
      addCrystalSparkles(root, sparkleCount);
    }
    return { root, box, center, core, matGroups: groups };
  }

  /* ---------- Blender-Matched Heroic Framing & Camera Intro ---------- */
  function computeFraming(info) {
    const THREE = window.THREE;
    const size = info.core.size;
    const vFov = THREE.MathUtils.degToRad(camera.fov);
    const tanHalf = Math.tan(vFov / 2);
    const width = Math.max(size.x, size.z);
    const halfDepth = Math.max(size.x, size.z) * 0.45;
    const isWide = !info.core.tall && width > size.y * 1.15;
    // Account for front-edge 3D perspective depth so wide ring/wheel/linear chandeliers never clip!
    const distV = (size.y * 0.52) / tanHalf + halfDepth * 0.60;
    const distH = (width * 0.52) / (tanHalf * camera.aspect) + halfDepth * 0.35;
    const pad = info.core.tall ? 1.07 : (isWide ? 1.14 : 1.10);
    const dist = Math.max(distV, distH) * pad;
    const camY = info.core.tall ? 0.0 : (isWide ? -size.y * 0.24 : -size.y * 0.12);
    const targetY = info.core.tall ? 0.0 : (isWide ? -size.y * 0.02 : size.y * 0.01);
    return {
      position: new THREE.Vector3(0, camY, dist),
      target: new THREE.Vector3(0, targetY, 0),
      dist,
    };
  }

  function applyFraming(info, withIntro) {
    const THREE = window.THREE;
    const frame = computeFraming(info);
    defaultCameraPos = frame.position.clone();
    defaultTarget = frame.target.clone();

    if (controls) {
      controls.minDistance = frame.dist * 0.32;
      controls.maxDistance = frame.dist * 1.95;
      controls.target.copy(defaultTarget);
    }

    if (withIntro && !prefersReducedMotion()) {
      const from = frame.position.clone().multiplyScalar(1.24);
      from.applyAxisAngle(new THREE.Vector3(0, 1, 0), -0.45);
      from.y -= frame.dist * 0.06;
      camera.position.copy(from);
      cameraTween = { from, to: frame.position.clone(), start: performance.now(), dur: 1900 };
    } else {
      camera.position.copy(frame.position);
      cameraTween = null;
    }
    camera.lookAt(defaultTarget);
    if (controls) controls.update();
  }

  function placeCoreLights(info) {
    const positions = info.core.positions;
    const opt = ensureOpticalUniforms();
    opt.uCoreCount.value = Math.min(positions.length, MAX_CORE_LIGHTS);

    coreLights.forEach((light, i) => {
      const p = positions[i];
      if (p) {
        light.position.copy(p);
        light.userData.weight = 1 / Math.sqrt(positions.length / 2);
        light.distance = Math.max(info.core.size.x, info.core.size.y) * 1.35;
      } else {
        light.userData.weight = 0;
      }
    });
  }

  function scheduleIdleWork(fn, fallbackMs) {
    if (typeof window.requestIdleCallback === 'function') {
      window.requestIdleCallback(fn, { timeout: fallbackMs || 1800 });
    } else {
      window.setTimeout(fn, fallbackMs || 900);
    }
  }

  function prefetchModel(modelId) {
    const id = String(modelId);
    if (!MODEL_PATHS[id] || cachedModels[id] || prefetchPromises[id] || !gltfLoader) return;
    const isFileProtocol = window.location.protocol === 'file:';

    const task = (async () => {
      let gltf = null;
      if (!isFileProtocol) {
        try {
          gltf = await loadGltfUrl(MODEL_PATHS[id]);
        } catch {
          gltf = null;
        }
      }
      if (!gltf && MODEL_EMBED_PATHS[id]) {
        try {
          gltf = await loadEmbeddedGltf(id);
        } catch {
          gltf = null;
        }
      }
      if (gltf && !cachedModels[id]) {
        cachedModels[id] = prepareModel(gltf.scene);
      }
    })();

    prefetchPromises[id] = task.finally(() => {
      delete prefetchPromises[id];
    });
  }

  function schedulePostMountWarmup() {
    // Environments & extra GLB models now load strictly on user hover/click to avoid scroll stalls
    idlePrefetchScheduled = true;
  }

  function mountModel(info, sourceMode, customName, opts) {
    const shouldDisposePrev = state.viewerSourceMode === 'custom' || state.viewerSourceMode === 'demo';
    detachCurrentModel(shouldDisposePrev);

    activeModelGroup = info.root;
    activeModelInfo = info;
    matGroups = info.matGroups || { ledCool: [], ledWarm: [], crystal: [], feather: [] };
    modelHolder.add(info.root);

    const top = info.box.max.y;
    swayPivot.position.set(0, top, 0);
    modelHolder.position.set(0, -top, 0);
    swayPivot.updateMatrix();
    swayPivot.updateMatrixWorld(true);

    placeCoreLights(info);
    applyFraming(info, true);

    lightNow.coolEmission = 0;
    lightNow.warmEmission = 0;
    lightNow.coreInt = 0;
    lightNow.crystalPower = 0;
    lightNow.featherPower = 0;
    lightsConverged = false;

    state.viewerSourceMode = sourceMode;
    if (customName) state.customFileName = customName;
    updateViewerMeta();
    applyLightTemperature(state.lightTemp);
    setPosterVisible(false);
    setLoaderVisible(false);

    if (sourceMode === 'local') {
      if (!opts || !opts.preserveNotice) {
        setViewerNotice(null);
      }
    } else if (sourceMode === 'demo') {
      setViewerNotice(t('showroom.demoNotice'), true);
    }

    if (!hasCompiledInitial && renderer && scene && camera) {
      hasCompiledInitial = true;
      const runCompile = () => {
        if (!renderer || !scene || !camera || contextLost) return;
        try {
          renderer.compile(scene, camera);
        } catch {
          // Ignore compile errors on exotic drivers
        }
        schedulePostMountWarmup();
      };
      if (performance.now() - lastGlobalScrollTime < 120) {
        runWhenScrollIdle(runCompile, 120);
      } else {
        runCompile();
      }
    }
  }

  /* ---------- Smart Procedural Fallback (only if GLB cannot be loaded at all) ---------- */
  function buildProceduralFallback(modelId) {
    const THREE = window.THREE;
    const group = new THREE.Group();

    const goldMat = new THREE.MeshStandardMaterial({
      name: 'Mat_RoyalBrassGold22K',
      color: new THREE.Color().setRGB(0.94, 0.73, 0.28),
      metalness: 1.0,
      roughness: 0.11,
    });
    const crystalMat = new THREE.MeshPhysicalMaterial({
      name: 'Mat_OpticalK9Crystal',
      color: 0xffffff,
      roughness: 0.01,
      transmission: 0.985,
      ior: 1.72,
      clearcoat: 1.0,
    });
    const coolBulbMat = new THREE.MeshStandardMaterial({ name: 'Mat_LED_Soguk_Beyaz', color: 0xf4faff });
    const warmBulbMat = new THREE.MeshStandardMaterial({ name: 'Mat_LED_Sicak_Sari', color: 0xfff5e0 });
    const featherMat = new THREE.MeshPhysicalMaterial({
      name: 'Mat_EtchedSatinFeatherGlass',
      color: 0xf7f8fc,
      roughness: 0.3,
      transmission: 0.45,
    });

    const canopy = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.28, 0.14, 32), goldMat);
    canopy.position.y = 1.55;
    group.add(canopy);

    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.036, 1.5, 20), goldMat);
    stem.position.y = 0.78;
    group.add(stem);

    const tiers = [
      { y: 0.46, r: 1.04, count: 34, h: 0.34 },
      { y: 0.08, r: 0.82, count: 28, h: 0.32 },
      { y: -0.28, r: 0.58, count: 20, h: 0.3 },
      { y: -0.6, r: 0.34, count: 12, h: 0.26 },
    ];
    const prismGeo = new THREE.BoxGeometry(0.085, 1, 0.032);
    const topGeo =
      modelId === '2' ? new THREE.SphereGeometry(0.11, 14, 14) : new THREE.OctahedronGeometry(0.11, 0);

    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      const crown = new THREE.Mesh(topGeo, modelId === '2' ? featherMat : crystalMat);
      crown.scale.set(0.95, modelId === '2' ? 2.4 : 1.25, 0.32);
      crown.position.set(Math.cos(a) * 1.08, 0.68, Math.sin(a) * 1.08);
      crown.lookAt(0, 0.68, 0);
      group.add(crown);
    }

    tiers.forEach((tier) => {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(tier.r, 0.022, 14, 60), goldMat);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = tier.y;
      group.add(ring);
      for (let i = 0; i < tier.count; i++) {
        const a = (i / tier.count) * Math.PI * 2;
        const p = new THREE.Mesh(prismGeo, crystalMat);
        p.scale.y = tier.h;
        p.position.set(Math.cos(a) * tier.r, tier.y - tier.h * 0.5, Math.sin(a) * tier.r);
        p.lookAt(0, tier.y - tier.h * 0.5, 0);
        group.add(p);
      }
    });

    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const bulb = new THREE.Mesh(
        new THREE.SphereGeometry(0.075, 14, 14),
        i % 2 === 0 ? coolBulbMat : warmBulbMat
      );
      bulb.position.set(Math.cos(a) * 0.44, 0.22, Math.sin(a) * 0.44);
      group.add(bulb);
    }

    return group;
  }

  function setActiveProceduralModel(modelId) {
    const info = prepareModel(buildProceduralFallback(modelId), { targetSize: 3.35, sparkles: true });
    mountModel(info, 'demo');
  }

  /* ---------- Loading flow (Real 4K Blender GLB + .glb.js offline fallback) ---------- */
  async function loadChandelierModel(modelId, opts) {
    if (webglFailed) return;
    const id = String(modelId);
    state.activeModelId = id;
    const token = ++loadRequestToken;

    if (!gltfLoader || !MODEL_PATHS[id]) {
      setActiveProceduralModel(id);
      return;
    }

    if (cachedModels[id]) {
      mountModel(cachedModels[id], 'local', null, opts);
      return;
    }

    setLoaderVisible(true, 0);

    let gltf = null;
    const isFileProtocol = window.location.protocol === 'file:';

    if (!isFileProtocol) {
      try {
        gltf = await loadGltfUrl(MODEL_PATHS[id], (xhr) => {
          if (token !== loadRequestToken || !xhr || !xhr.total) return;
          setLoaderVisible(true, Math.min(99, Math.round((xhr.loaded / xhr.total) * 100)));
        });
      } catch {
        gltf = null;
      }
    }

    if (token !== loadRequestToken) {
      if (gltf) disposeObject3D(gltf.scene);
      return;
    }

    if (!gltf && MODEL_EMBED_PATHS[id]) {
      try {
        gltf = await loadEmbeddedGltf(id);
      } catch (err) {
        console.warn('[3D Showroom] Blender GLB yüklenemedi, demo modele geçiliyor:', err);
        gltf = null;
      }
    }

    if (token !== loadRequestToken) {
      if (gltf) disposeObject3D(gltf.scene);
      return;
    }

    if (!gltf) {
      setActiveProceduralModel(id);
      return;
    }

    const finalizeMount = () => {
      if (token !== loadRequestToken) {
        disposeObject3D(gltf.scene);
        return;
      }
      const info = prepareModel(gltf.scene);
      cachedModels[id] = info;
      mountModel(info, 'local', null, opts);
    };

    if (performance.now() - lastGlobalScrollTime < 120) {
      runWhenScrollIdle(finalizeMount, 120);
    } else {
      finalizeMount();
    }
  }

  let syncShowroomTabArrowsFn = null;

  function syncShowroomModelTabs() {
    const modelTabsEl = document.getElementById('modelTabsList');
    if (!modelTabsEl) return;
    modelTabsEl.querySelectorAll('.model-tab[data-glb-tab="1"]').forEach((el) => el.remove());

    catalogProducts.forEach((p) => {
      if (p.model3d || !p.glbPath) return;
      const btn = document.createElement('button');
      btn.type = 'button';
      const isActive = state.viewerSourceMode === 'custom' && state.activeCustomGlbUrl === p.glbPath;
      btn.className = isActive ? 'model-tab is-active' : 'model-tab';
      btn.setAttribute('data-glb-tab', '1');
      btn.setAttribute('data-glb-path', p.glbPath);
      btn.setAttribute('data-product-id', p.id || '');
      btn.setAttribute('role', 'tab');
      btn.setAttribute('aria-selected', String(isActive));
      const span = document.createElement('span');
      const baseName = (p.name && (p.name[state.lang] || p.name.tm)) || p.sku || p.id || '';
      span.textContent = p.sku ? `${baseName} #${p.sku}` : baseName;
      btn.appendChild(span);
      modelTabsEl.appendChild(btn);
    });

    if (syncShowroomTabArrowsFn) {
      requestAnimationFrame(syncShowroomTabArrowsFn);
    }
  }

  function selectShowroomModel(modelId) {
    const id = String(modelId);
    state.activeCustomGlbUrl = '';
    document.querySelectorAll('.model-tab').forEach((tab) => {
      const isMatch = tab.dataset.model === id;
      tab.classList.toggle('is-active', isMatch);
      tab.setAttribute('aria-selected', String(isMatch));
      if (isMatch && typeof tab.scrollIntoView === 'function') {
        tab.scrollIntoView({ behavior: 'smooth', inline: 'nearest', block: 'nearest' });
      }
    });
    loadChandelierModel(id);
  }

  async function loadCustomGlbUrl(url, label) {
    if (webglFailed || !gltfLoader || !url) return;
    const token = ++loadRequestToken;
    state.activeCustomGlbUrl = url;
    setViewerNotice(null);
    setLoaderVisible(true, 0);
    document.querySelectorAll('.model-tab').forEach((tab) => {
      const isMatch = Boolean(tab.dataset.glbPath && tab.dataset.glbPath === url);
      tab.classList.toggle('is-active', isMatch);
      tab.setAttribute('aria-selected', String(isMatch));
      if (isMatch && typeof tab.scrollIntoView === 'function') {
        tab.scrollIntoView({ behavior: 'smooth', inline: 'nearest', block: 'nearest' });
      }
    });
    try {
      const gltf = await loadGltfUrl(url, (xhr) => {
        if (token !== loadRequestToken || !xhr || !xhr.total) return;
        setLoaderVisible(true, Math.min(99, Math.round((xhr.loaded / xhr.total) * 100)));
      });
      if (token !== loadRequestToken) {
        if (gltf) disposeObject3D(gltf.scene);
        return;
      }
      const prod = catalogProducts.find((p) => p.glbPath === url);
      if (prod) {
        const parts = [];
        if (prod.sku) parts.push(`#${prod.sku}`);
        if (prod.dimensions) parts.push(localizeDimension(prod.dimensions));
        if (prod.power) parts.push(localizePower(prod.power));
        state.customModelIsCatalog = true;
        state.customModelSpec = parts.join(' · ');
        const prodTitle = (prod.name && (prod.name[state.lang] || prod.name.tm)) || label || url.split('/').pop();
        mountModel(prepareModel(gltf.scene), 'custom', prodTitle);
      } else {
        state.customModelIsCatalog = false;
        state.customModelSpec = '';
        mountModel(prepareModel(gltf.scene), 'custom', label || url.split('/').pop());
      }
    } catch (err) {
      console.warn('[3D Showroom] Custom GLB URL error:', err);
      if (token !== loadRequestToken) return;
      setLoaderVisible(false);
      setViewerNotice(t('showroom.glbError'), false);
      await loadChandelierModel(state.activeModelId, { preserveNotice: true });
    }
  }

  async function loadCustomGlbFile(file) {
    if (!file) return;
    if (!/\.(glb|gltf)$/i.test(file.name)) {
      setViewerNotice(t('showroom.glbInvalidExt'), false);
      return;
    }
    if (file.size > MAX_CUSTOM_GLB_BYTES) {
      setViewerNotice(t('showroom.glbTooLarge'), false);
      return;
    }
    if (!gltfLoader) return;

    const token = ++loadRequestToken;
    setViewerNotice(null);
    setLoaderVisible(true, 0);
    try {
      const buffer = await file.arrayBuffer();
      if (token !== loadRequestToken) return;
      const gltf = await parseGltfBuffer(buffer);
      if (token !== loadRequestToken) {
        if (gltf) disposeObject3D(gltf.scene);
        return;
      }
      state.activeCustomGlbUrl = '';
      state.customModelIsCatalog = false;
      state.customModelSpec = '';
      mountModel(prepareModel(gltf.scene), 'custom', file.name);
    } catch (err) {
      console.warn('[3D Showroom] Custom GLB error:', err);
      if (token !== loadRequestToken) return;
      setLoaderVisible(false);
      setViewerNotice(t('showroom.glbError'), false);
      await loadChandelierModel(state.activeModelId, { preserveNotice: true });
    }
  }

  /* ---------- Lighting modes (Blender frames 1 / 2 / 3) ---------- */
  function getStudioEnvironment(mode) {
    if (envCache[mode]) return envCache[mode].texture;
    if (!window.YagtyCreateStudioEnvironment || !renderer) return null;
    const p = LIGHT_PRESETS[mode];
    const result = window.YagtyCreateStudioEnvironment(renderer, {
      key: p.key,
      rim: p.rim,
      top: p.top,
    });
    if (result && result.texture) {
      envCache[mode] = result;
      return result.texture;
    }
    return null;
  }

  function applyLightTemperature(mode) {
    const normalized = mode === 'neutral' ? 'dual' : mode;
    state.lightTemp = LIGHT_PRESETS[normalized] ? normalized : 'dual';
    lightTarget = LIGHT_PRESETS[state.lightTemp];
    lightsConverged = false;

    if (scene) {
      const env = getStudioEnvironment(state.lightTemp);
      if (env) scene.environment = env;
    }

    const viewport = document.getElementById('threeViewport');
    if (viewport) {
      viewport.style.background = getViewportBgGlow(state.lightTemp, state.theme);
    }

    document.querySelectorAll('.seg-btn[data-light]').forEach((btn) => {
      const isMatch = btn.dataset.light === state.lightTemp;
      btn.classList.toggle('is-active', isMatch);
      btn.setAttribute('aria-pressed', String(isMatch));
    });
  }

  function tickLights(dt, elapsed) {
    const T = lightTarget;
    let maxDelta = 0;

    if (!lightsConverged) {
      const k = 1 - Math.exp(-dt * 3.6);
      for (let i = 0; i < LIGHT_COLOR_KEYS.length; i++) {
        const key = LIGHT_COLOR_KEYS[i];
        const a = lightNow[key];
        const b = T[key];
        for (let c = 0; c < 3; c++) {
          const diff = b[c] - a[c];
          if (Math.abs(diff) > maxDelta) maxDelta = Math.abs(diff);
          a[c] += diff * k;
        }
      }
      for (let i = 0; i < LIGHT_SCALAR_KEYS.length; i++) {
        const key = LIGHT_SCALAR_KEYS[i];
        const diff = T[key] - lightNow[key];
        if (Math.abs(diff) > maxDelta) maxDelta = Math.abs(diff);
        lightNow[key] += diff * k;
      }

      if (maxDelta < 1e-4) {
        for (let i = 0; i < LIGHT_COLOR_KEYS.length; i++) {
          const key = LIGHT_COLOR_KEYS[i];
          lightNow[key][0] = T[key][0];
          lightNow[key][1] = T[key][1];
          lightNow[key][2] = T[key][2];
        }
        for (let i = 0; i < LIGHT_SCALAR_KEYS.length; i++) {
          const key = LIGHT_SCALAR_KEYS[i];
          lightNow[key] = T[key];
        }
        lightsConverged = true;
      }

      keyLight.color.setRGB(lightNow.key[0], lightNow.key[1], lightNow.key[2]);
      keyLight.intensity = lightNow.keyInt;
      rimLight.color.setRGB(lightNow.rim[0], lightNow.rim[1], lightNow.rim[2]);
      rimLight.intensity = lightNow.rimInt;
      topLight.color.setRGB(lightNow.top[0], lightNow.top[1], lightNow.top[2]);
      topLight.intensity = lightNow.topInt;

      if (opticalUniforms) {
        opticalUniforms.uCoreColor.value.setRGB(
          lightNow.crystalCore[0],
          lightNow.crystalCore[1],
          lightNow.crystalCore[2]
        );
        opticalUniforms.uFeatherColor.value.setRGB(
          lightNow.featherCore[0],
          lightNow.featherCore[1],
          lightNow.featherCore[2]
        );
      }

      if (sparkleMaterial) {
        sparkleMaterial.uniforms.uColor.value.setRGB(
          lightNow.sparkle[0],
          lightNow.sparkle[1],
          lightNow.sparkle[2]
        );
        const lit = Math.min(1, (lightNow.coolEmission + lightNow.warmEmission) / 70);
        sparkleMaterial.uniforms.uIntensity.value = (0.35 + 0.65 * lit) * sparkleIntensityScale;
      }
    }

    const breathe = prefersReducedMotion()
      ? 1.0
      : 1 + Math.sin(elapsed * 1.45) * 0.024 + Math.sin(elapsed * 3.9 + 1.1) * 0.010;

    for (let i = 0; i < coreLights.length; i++) {
      const light = coreLights[i];
      if (!lightsConverged) {
        light.color.setRGB(lightNow.core[0], lightNow.core[1], lightNow.core[2]);
      }
      light.intensity = lightNow.coreInt * (light.userData.weight || 0) * breathe;
    }

    const coolVal = lightNow.coolEmission * EMISSION_SCALE * breathe;
    for (let i = 0; i < matGroups.ledCool.length; i++) {
      matGroups.ledCool[i].emissiveIntensity = coolVal;
    }

    const warmVal = lightNow.warmEmission * EMISSION_SCALE * breathe;
    for (let i = 0; i < matGroups.ledWarm.length; i++) {
      matGroups.ledWarm[i].emissiveIntensity = warmVal;
    }

    if (opticalUniforms) {
      opticalUniforms.uCorePower.value = lightNow.crystalPower * breathe;
      opticalUniforms.uFeatherPower.value = lightNow.featherPower * breathe;
    }
  }

  function easeOutCubic(x) {
    return 1 - Math.pow(1 - x, 3);
  }

  function stepDownQualityIfNeeded(dt) {
    if (!renderer || qualityTier >= 2 || cameraTween || !hasCompiledInitial) return;
    fpsAccumTime += dt;
    fpsAccumFrames += 1;
    if (fpsAccumFrames < 24) return;

    const avgFps = fpsAccumFrames / Math.max(fpsAccumTime, 0.001);
    fpsAccumTime = 0;
    fpsAccumFrames = 0;

    if (avgFps >= 40) return;

    const viewport = document.getElementById('threeViewport');
    if (qualityTier === 0) {
      qualityTier = 1;
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.0));
      if (postFx) {
        postFx.setQuality({ samples: 0, levels: 3 });
        if (viewport && viewport.clientWidth && viewport.clientHeight) {
          renderer.setSize(viewport.clientWidth, viewport.clientHeight);
          postFx.setSize(viewport.clientWidth, viewport.clientHeight);
        }
      }
      sparkleIntensityScale = 0.85;
      lightsConverged = false;
    } else if (qualityTier === 1 && avgFps < 28) {
      qualityTier = 2;
      if (postFx) {
        postFx.dispose();
        postFx = null;
      }
      if (window.THREE) {
        renderer.toneMapping = window.THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 1.18;
      }
      sparkleIntensityScale = 0.72;
      lightsConverged = false;
    }
  }

  function shouldRenderLoopRun() {
    return (
      showroomInitialized &&
      !webglFailed &&
      !contextLost &&
      viewerVisible &&
      !isPageScrolling &&
      !document.hidden
    );
  }

  let animateFnRef = null;
  function syncRenderLoop() {
    if (shouldRenderLoopRun()) {
      if (rafId === null && animateFnRef) {
        if (clock) clock.getDelta();
        fpsAccumTime = 0;
        fpsAccumFrames = 0;
        rafId = requestAnimationFrame(animateFnRef);
      }
    } else if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
  }

  function setPosterVisible(visible) {
    const poster = document.getElementById('viewerPoster');
    if (poster) {
      poster.hidden = !visible;
    }
  }

  function initThreeShowroom(initialModelId) {
    if (showroomInitialized) return;
    showroomInitialized = true;
    setLoaderVisible(true, 0);
    setPosterVisible(false);

    const THREE = window.THREE;
    const viewport = document.getElementById('threeViewport');
    const canvas = document.getElementById('chandelierCanvas');
    if (!viewport || !canvas || !THREE) {
      showWebglFallback();
      return;
    }

    scene = new THREE.Scene();

    const width = viewport.clientWidth || 800;
    const height = viewport.clientHeight || 520;

    camera = new THREE.PerspectiveCamera(36, width / height, 0.05, 100);
    defaultCameraPos = new THREE.Vector3(0, -0.3, 5.4);
    defaultTarget = new THREE.Vector3(0, 0, 0);
    camera.position.copy(defaultCameraPos);

    // Disable heavy multi-pass PostFX on mobile & budget GPUs; keep crisp single-pass PBR + ACES
    const willUsePostFx = Boolean(window.YagtyPostFX && window.WebGL2RenderingContext && !isBudgetGpu);
    try {
      renderer = new THREE.WebGLRenderer({
        canvas,
        antialias: !willUsePostFx && !isLowEndDevice,
        alpha: true,
        powerPreference: isBudgetGpu ? 'default' : 'high-performance',
      });
    } catch (err) {
      console.warn('[3D Showroom] WebGLRenderer failed:', err);
      showWebglFallback();
      return;
    }

    if (!renderer || !renderer.getContext()) {
      showWebglFallback();
      return;
    }

    // Explicitly disable real-time shadow map passes for low-end mobile performance
    if (renderer.shadowMap) {
      renderer.shadowMap.enabled = false;
    }

    // Cap DPR to <= 1.5 on mobile (1.0 on low-RAM / Save-Data devices)
    const maxDpr = isLowEndDevice ? 1.0 : (isMobileDevice ? 1.5 : 1.25);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));
    renderer.setSize(width, height);
    renderer.setClearColor(0x000000, 0);
    if ('outputEncoding' in renderer && THREE.sRGBEncoding) {
      renderer.outputEncoding = THREE.sRGBEncoding;
    }

    if (willUsePostFx && renderer.capabilities.isWebGL2) {
      try {
        const initSamples = 2;
        const initLevels = 4;
        postFx = new window.YagtyPostFX(renderer, { levels: initLevels, samples: initSamples });
        postFx.setSize(width, height);
        postFx.params.bloomStrength = 0.072;
        postFx.params.bloomThreshold = 2.2;
        postFx.params.bloomKnee = 0.5;
        postFx.params.bloomRadius = 0.86;
        postFx.params.exposure = 1.04;
        renderer.toneMapping = THREE.NoToneMapping;
      } catch (err) {
        console.warn('[3D Showroom] PostFX disabled:', err);
        postFx = null;
      }
    }
    if (!postFx) {
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.16;
    }

    const env = getStudioEnvironment(state.lightTemp);
    if (env) {
      scene.environment = env;
    } else if (THREE.PMREMGenerator && THREE.RoomEnvironment) {
      const pmremGenerator = new THREE.PMREMGenerator(renderer);
      const room = new THREE.RoomEnvironment();
      const rt = pmremGenerator.fromScene(room, 0.04);
      envCache[state.lightTemp] = { rt, texture: rt.texture };
      scene.environment = rt.texture;
      room.dispose();
      pmremGenerator.dispose();
    }

    ambientLight = new THREE.AmbientLight(0xffffff, 0.03);
    scene.add(ambientLight);

    keyLight = new THREE.DirectionalLight(0xffffff, 0);
    keyLight.position.set(2.4, 1.5, 2.5);
    scene.add(keyLight);

    rimLight = new THREE.DirectionalLight(0xffffff, 0);
    rimLight.position.set(-2.5, 1.3, -1.8);
    scene.add(rimLight);

    topLight = new THREE.DirectionalLight(0xffffff, 0);
    topLight.position.set(0.2, 2.8, 1.1);
    scene.add(topLight);

    staticLightDirs = [
      keyLight.position.clone().normalize(),
      rimLight.position.clone().normalize(),
      topLight.position.clone().normalize(),
    ];

    swayPivot = new THREE.Group();
    modelHolder = new THREE.Group();
    swayPivot.add(modelHolder);
    scene.add(swayPivot);

    for (let i = 0; i < MAX_CORE_LIGHTS; i++) {
      const pl = new THREE.PointLight(0xffffff, 0, 5, 2);
      pl.userData.weight = 0;
      coreLights.push(pl);
      modelHolder.add(pl);
    }

    if (THREE.OrbitControls) {
      controls = new THREE.OrbitControls(camera, renderer.domElement);
      controls.enableDamping = true;
      controls.dampingFactor = 0.06;
      controls.enablePan = false;
      controls.minDistance = 1.8;
      controls.maxDistance = 10;
      controls.maxPolarAngle = Math.PI * 0.82;
      controls.minPolarAngle = Math.PI * 0.16;
      controls.autoRotate = state.autoRotate;
      controls.autoRotateSpeed = 0.78;
      controls.addEventListener('start', () => {
        cameraTween = null;
      });
    }

    if (THREE.GLTFLoader) {
      gltfLoader = new THREE.GLTFLoader();
      if (THREE.DRACOLoader) {
        dracoLoader = new THREE.DRACOLoader();
        dracoLoader.setDecoderPath('js/vendor/draco/');
        if (window.location.protocol === 'file:') {
          dracoLoader.setDecoderConfig({ type: 'js' });
        }
        gltfLoader.setDRACOLoader(dracoLoader);
      }
    }

    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      contextLost = true;
      syncRenderLoop();
      setLoaderVisible(false);
    });

    canvas.addEventListener('webglcontextrestored', () => {
      contextLost = false;
      disposeEnvCache();
      if (window.YagtyDisposeEnvironmentResources) {
        window.YagtyDisposeEnvironmentResources();
      }
      const restoredEnv = getStudioEnvironment(state.lightTemp);
      if (restoredEnv && scene) scene.environment = restoredEnv;
      if (renderer) {
        const maxDpr = (isLowEndDevice || qualityTier >= 1) ? 1.0 : (isMobileDevice ? 1.5 : 1.25);
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));
        if (renderer.shadowMap) renderer.shadowMap.enabled = false;
      }
      if (postFx) {
        postFx.dispose();
        postFx = null;
      }
      if (window.YagtyPostFX && renderer && renderer.capabilities.isWebGL2 && !isBudgetGpu && qualityTier < 2) {
        try {
          const w = viewport.clientWidth || 800;
          const h = viewport.clientHeight || 520;
          const restoreSamples = qualityTier >= 1 ? 0 : 2;
          const restoreLevels = qualityTier >= 1 ? 3 : 4;
          postFx = new window.YagtyPostFX(renderer, { levels: restoreLevels, samples: restoreSamples });
          postFx.setSize(w, h);
          postFx.params.bloomStrength = qualityTier >= 1 ? 0.068 : 0.072;
          postFx.params.bloomThreshold = 2.2;
          postFx.params.bloomKnee = 0.5;
          postFx.params.bloomRadius = 0.86;
          postFx.params.exposure = 1.04;
          renderer.toneMapping = THREE.NoToneMapping;
        } catch (err) {
          console.warn('[3D Showroom] PostFX restore failed:', err);
          postFx = null;
        }
      }
      syncRenderLoop();
    });

    function zoomBy(factor) {
      if (!controls) return;
      cameraTween = null;
      const dir = camera.position.clone().sub(controls.target);
      const nextDist = Math.min(controls.maxDistance, Math.max(controls.minDistance, dir.length() * factor));
      dir.setLength(nextDist);
      camera.position.copy(controls.target).add(dir);
      controls.update();
    }

    function resetCameraView() {
      if (activeModelInfo) {
        applyFraming(activeModelInfo, true);
      } else if (defaultCameraPos) {
        camera.position.copy(defaultCameraPos);
        if (controls) {
          controls.target.copy(defaultTarget);
          controls.update();
        }
      }
    }

    function orbitByAngle(dAzimuth, dPolar) {
      if (!controls) return;
      cameraTween = null;
      const offset = camera.position.clone().sub(controls.target);
      const spherical = new THREE.Spherical().setFromVector3(offset);
      spherical.theta += dAzimuth;
      spherical.phi = Math.max(controls.minPolarAngle, Math.min(controls.maxPolarAngle, spherical.phi + dPolar));
      offset.setFromSpherical(spherical);
      camera.position.copy(controls.target).add(offset);
      controls.update();
    }

    canvas.addEventListener('keydown', (e) => {
      switch (e.key) {
        case 'ArrowLeft':
          e.preventDefault();
          orbitByAngle(0.14, 0);
          break;
        case 'ArrowRight':
          e.preventDefault();
          orbitByAngle(-0.14, 0);
          break;
        case 'ArrowUp':
          e.preventDefault();
          orbitByAngle(0, -0.1);
          break;
        case 'ArrowDown':
          e.preventDefault();
          orbitByAngle(0, 0.1);
          break;
        case '+':
        case '=':
          e.preventDefault();
          zoomBy(0.86);
          break;
        case '-':
        case '_':
          e.preventDefault();
          zoomBy(1.16);
          break;
        case 'r':
        case 'R':
          e.preventDefault();
          resetCameraView();
          break;
        default:
          break;
      }
    });

    document.getElementById('btnZoomIn').addEventListener('click', () => zoomBy(0.84));
    document.getElementById('btnZoomOut').addEventListener('click', () => zoomBy(1.18));
    document.getElementById('btnResetCamera').addEventListener('click', resetCameraView);

    const btnAutoRotate = document.getElementById('btnAutoRotate');
    if (btnAutoRotate) {
      btnAutoRotate.classList.toggle('is-active', state.autoRotate);
      btnAutoRotate.setAttribute('aria-pressed', String(state.autoRotate));
      btnAutoRotate.addEventListener('click', () => {
        state.autoRotate = !state.autoRotate;
        if (controls) controls.autoRotate = state.autoRotate;
        btnAutoRotate.classList.toggle('is-active', state.autoRotate);
        btnAutoRotate.setAttribute('aria-pressed', String(state.autoRotate));
      });
    }

    let resizeTimer = null;
    let lastViewportAspect = (viewport.clientWidth || 800) / Math.max(viewport.clientHeight || 520, 1);
    function handleResize() {
      const w = viewport.clientWidth;
      const h = viewport.clientHeight;
      if (!w || !h || contextLost) return;
      const nextAspect = w / h;
      const aspectFlipped = (lastViewportAspect < 1) !== (nextAspect < 1);
      const aspectShifted = Math.abs(nextAspect - lastViewportAspect) / Math.max(lastViewportAspect, 0.1) > 0.18;
      lastViewportAspect = nextAspect;
      camera.aspect = nextAspect;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      if (postFx) postFx.setSize(w, h);
      if (activeModelInfo) {
        const frame = computeFraming(activeModelInfo);
        defaultCameraPos = frame.position.clone();
        defaultTarget = frame.target.clone();
        if (controls) {
          controls.minDistance = frame.dist * 0.32;
          controls.maxDistance = frame.dist * 1.95;
        }
        if ((aspectFlipped || aspectShifted) && !cameraTween) {
          camera.position.copy(frame.position);
          if (controls) {
            controls.target.copy(frame.target);
            controls.update();
          }
        }
      }
    }

    function scheduleResize() {
      if (resizeTimer) clearTimeout(resizeTimer);
      resizeTimer = setTimeout(handleResize, 100);
    }

    if ('ResizeObserver' in window) {
      new ResizeObserver(scheduleResize).observe(viewport);
    } else {
      window.addEventListener('resize', scheduleResize);
    }
    window.addEventListener('orientationchange', scheduleResize);

    if ('IntersectionObserver' in window) {
      new IntersectionObserver(
        (entries) => {
          viewerVisible = entries.some((e) => e.isIntersecting);
          syncRenderLoop();
        },
        { threshold: 0.01 }
      ).observe(viewport);
    }

    document.addEventListener('visibilitychange', syncRenderLoop);
    window.addEventListener(
      'scroll',
      () => {
        if (!viewerVisible) return;
        isPageScrolling = true;
        syncRenderLoop();
        if (pageScrollResumeTimer) clearTimeout(pageScrollResumeTimer);
        pageScrollResumeTimer = setTimeout(() => {
          isPageScrolling = false;
          syncRenderLoop();
        }, 140);
      },
      { passive: true }
    );
    window.addEventListener('pagehide', (e) => {
      if (e && e.persisted) {
        if (rafId !== null) {
          cancelAnimationFrame(rafId);
          rafId = null;
        }
        return;
      }
      disposeAllResources();
    });
    window.addEventListener('pageshow', (e) => {
      if (e && e.persisted && showroomInitialized) {
        handleResize();
        syncRenderLoop();
      }
    });

    clock = new THREE.Clock();
    const glowCenter = new THREE.Vector2(0.5, 0.5);
    const tmpV = new THREE.Vector3();
    const look = { glowColor: { r: 1, g: 0.86, b: 0.6 }, glowStrength: 0.014, glowCenter, time: 0 };

    animateFnRef = function animate() {
      if (!shouldRenderLoopRun()) {
        rafId = null;
        return;
      }
      rafId = requestAnimationFrame(animateFnRef);

      const rawDt = clock.getDelta();
      const dt = Math.min(rawDt, 0.1);
      const elapsed = clock.elapsedTime;

      tickLights(dt, elapsed);

      const motionReduced = prefersReducedMotion();
      if (swayPivot) {
        if (!motionReduced) {
          swayPivot.rotation.z = Math.sin(elapsed * 0.52) * 0.007 + Math.sin(elapsed * 1.31) * 0.0018;
          swayPivot.rotation.x = Math.sin(elapsed * 0.41 + 1.2) * 0.005;
          swayPivot.updateMatrix();
          swayPivot.updateMatrixWorld(true);
        }
      }

      if (opticalUniforms && activeModelInfo) {
        const positions = activeModelInfo.core.positions;
        for (let i = 0; i < MAX_CORE_LIGHTS; i++) {
          if (positions[i]) {
            opticalUniforms.uCorePos.value[i].copy(positions[i]).applyMatrix4(modelHolder.matrixWorld);
          }
        }
      }

      if (cameraTween) {
        const k = Math.min(1, (performance.now() - cameraTween.start) / cameraTween.dur);
        camera.position.lerpVectors(cameraTween.from, cameraTween.to, easeOutCubic(k));
        if (k >= 1) cameraTween = null;
      }

      if (controls) controls.update();

      if (sparkleMaterial) {
        const u = sparkleMaterial.uniforms;
        u.uTime.value = elapsed;
        u.uBufferH.value = renderer.domElement.height;
      }

      if (postFx) {
        if (activeModelInfo) {
          tmpV.copy(activeModelInfo.center);
          modelHolder.localToWorld(tmpV);
          tmpV.project(camera);
          glowCenter.set(tmpV.x * 0.5 + 0.5, tmpV.y * 0.5 + 0.5);
        }
        look.glowColor.r = lightNow.halo[0];
        look.glowColor.g = lightNow.halo[1];
        look.glowColor.b = lightNow.halo[2];
        look.glowStrength = lightNow.haloInt * Math.min(1, (lightNow.coolEmission + lightNow.warmEmission) / 60 + 0.25);
        look.time = elapsed;
        postFx.render(scene, camera, look);
      } else {
        renderer.render(scene, camera);
      }

      stepDownQualityIfNeeded(dt);
    };

    applyLightTemperature(state.lightTemp);
    if (initialModelId !== null) {
      selectShowroomModel(initialModelId !== undefined ? initialModelId : (state.activeModelId || '1'));
    }
    syncRenderLoop();
  }

  function ensureShowroomInitialized(initialModelId, opts) {
    if (showroomInitialized) return;
    if (opts && opts.immediate) {
      if (pendingShowroomBootTimer) {
        clearTimeout(pendingShowroomBootTimer);
        pendingShowroomBootTimer = null;
      }
      initThreeShowroom(initialModelId);
      return;
    }
    pendingShowroomModelId = initialModelId !== undefined ? initialModelId : state.activeModelId;
    if (performance.now() - lastGlobalScrollTime < 120) {
      if (pendingShowroomBootTimer) clearTimeout(pendingShowroomBootTimer);
      pendingShowroomBootTimer = setTimeout(() => {
        pendingShowroomBootTimer = null;
        runWhenScrollIdle(() => {
          if (!showroomInitialized) {
            initThreeShowroom(pendingShowroomModelId);
          }
        }, 120);
      }, 120);
      return;
    }
    initThreeShowroom(pendingShowroomModelId);
  }

  function initShowroomTriggers() {
    const showroomSection = document.getElementById('showroom-3d');
    if (!showroomSection) return;

    // Horizontal wheel scrolling + prev/next navigation arrows for 3D model tabs
    const modelTabsEl = showroomSection.querySelector('.showroom-topbar .model-tabs');
    const prevTabBtn = document.getElementById('modelTabsPrev');
    const nextTabBtn = document.getElementById('modelTabsNext');

    function syncTabArrows() {
      if (!modelTabsEl) return;
      const canScroll = modelTabsEl.scrollWidth - modelTabsEl.clientWidth > 6;
      if (prevTabBtn) prevTabBtn.hidden = !canScroll || modelTabsEl.scrollLeft <= 4;
      if (nextTabBtn) nextTabBtn.hidden = !canScroll || modelTabsEl.scrollLeft + modelTabsEl.clientWidth >= modelTabsEl.scrollWidth - 4;
    }
    syncShowroomTabArrowsFn = syncTabArrows;

    if (modelTabsEl) {
      modelTabsEl.addEventListener(
        'wheel',
        (e) => {
          if (modelTabsEl.scrollWidth <= modelTabsEl.clientWidth) return;
          if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
            e.preventDefault();
            modelTabsEl.scrollLeft += e.deltaY;
          }
        },
        { passive: false }
      );
      modelTabsEl.addEventListener('scroll', syncTabArrows, { passive: true });
      window.addEventListener('resize', syncTabArrows, { passive: true });
      window.addEventListener('yagty:langchange', () => {
        syncShowroomModelTabs();
        requestAnimationFrame(syncTabArrows);
      });
      if (prevTabBtn) {
        prevTabBtn.addEventListener('click', () => {
          modelTabsEl.scrollBy({ left: -220, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
        });
      }
      if (nextTabBtn) {
        nextTabBtn.addEventListener('click', () => {
          modelTabsEl.scrollBy({ left: 220, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
        });
      }

      // Event delegation so both built-in and dynamically synced catalog GLB tabs work
      modelTabsEl.addEventListener('click', (e) => {
        const tab = e.target.closest('.model-tab');
        if (!tab) return;
        const id = tab.dataset.model;
        if (id) {
          if (!showroomInitialized) {
            ensureShowroomInitialized(id, { immediate: true });
          } else {
            selectShowroomModel(id);
          }
        } else if (tab.dataset.glbPath) {
          if (!showroomInitialized) {
            ensureShowroomInitialized(null, { immediate: true });
          }
          loadCustomGlbUrl(tab.dataset.glbPath, tab.textContent.trim());
        }
      });
      modelTabsEl.addEventListener('pointerover', (e) => {
        const tab = e.target.closest('.model-tab');
        if (tab && tab.dataset.model && showroomInitialized) {
          prefetchModel(tab.dataset.model);
        }
      });
      modelTabsEl.addEventListener('focusin', (e) => {
        const tab = e.target.closest('.model-tab');
        if (tab && tab.dataset.model && showroomInitialized) {
          prefetchModel(tab.dataset.model);
        }
      });

      syncShowroomModelTabs();
      requestAnimationFrame(syncTabArrows);
    }

    document.querySelectorAll('.seg-btn[data-light]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.lightTemp = btn.dataset.light;
        if (!showroomInitialized) {
          ensureShowroomInitialized(state.activeModelId, { immediate: true });
        } else {
          applyLightTemperature(btn.dataset.light);
        }
      });
    });

    const glbInput = document.getElementById('glbFileInput');
    if (glbInput) {
      glbInput.addEventListener('change', (e) => {
        const file = e.target.files && e.target.files[0];
        if (!file) return;
        ensureShowroomInitialized(state.activeModelId, { immediate: true });
        loadCustomGlbFile(file);
        glbInput.value = '';
      });
    }

    const noticeRetryBtn = document.getElementById('viewerNoticeRetryBtn');
    if (noticeRetryBtn) {
      noticeRetryBtn.addEventListener('click', () => {
        setViewerNotice(null);
        ensureShowroomInitialized(state.activeModelId, { immediate: true });
        loadChandelierModel(state.activeModelId);
      });
    }

    const start3DBtn = document.getElementById('btnStart3DViewer');
    if (start3DBtn) {
      start3DBtn.addEventListener('click', () => {
        ensureShowroomInitialized(state.activeModelId, { immediate: true });
      });
    }

    document.querySelectorAll('a[href="#showroom-3d"]').forEach((link) => {
      link.addEventListener('click', () => {
        ensureShowroomInitialized(state.activeModelId, { immediate: true });
      });
    });

    if (window.location.hash === '#showroom-3d') {
      ensureShowroomInitialized(state.activeModelId, { immediate: true });
      return;
    }

    // On mobile & Save-Data devices, keep lightweight 2D poster until user explicitly taps "View in 3D"
    if (isMobileDevice || saveDataPref) {
      setPosterVisible(true);
      return;
    }

    // Desktop: lazy boot when #showroom-3d enters viewport and scrolling settles (zero scroll hitch)
    if ('IntersectionObserver' in window) {
      let bootDelayTimer = null;
      let showroomIntersecting = false;
      const scheduleBootWhenIdle = () => {
        if (bootDelayTimer) clearTimeout(bootDelayTimer);
        bootDelayTimer = setTimeout(() => {
          bootDelayTimer = null;
          if (!showroomIntersecting || showroomInitialized) return;
          if (performance.now() - lastGlobalScrollTime < 120) {
            scheduleBootWhenIdle();
            return;
          }
          bootObserver.disconnect();
          ensureShowroomInitialized(state.activeModelId);
        }, 120);
      };
      const bootObserver = new IntersectionObserver(
        (entries) => {
          showroomIntersecting = entries.some((entry) => entry.isIntersecting);
          if (showroomIntersecting) {
            scheduleBootWhenIdle();
          } else if (bootDelayTimer) {
            clearTimeout(bootDelayTimer);
            bootDelayTimer = null;
          }
        },
        { rootMargin: '40px 0px', threshold: 0.01 }
      );
      bootObserver.observe(showroomSection);
    } else {
      ensureShowroomInitialized(state.activeModelId);
    }
  }

  /* ========================================================================
     5B. HERO STAGE & FULLSCREEN 3D
     ======================================================================== */
  const HERO_PIECE_MAP = {
    '1': { productId: 'ys-01', index: '01 / 03', specKey: 'showroom.spec1', w: 1024, h: 1280 },
    '2': { productId: 'ys-02', index: '02 / 03', specKey: 'showroom.spec2', w: 1024, h: 1280 },
    '4': { productId: 'ys-07', index: '03 / 03', specKey: 'showroom.spec4', w: 1024, h: 1280 },
  };

  function syncHeroStageUI() {
    const piece = HERO_PIECE_MAP[state.heroPiece] || HERO_PIECE_MAP['1'];
    const prod = catalogProducts.find((p) => p.id === piece.productId) || PRODUCTS.find((p) => p.id === piece.productId);
    const numEl = document.getElementById('heroPieceNumber');
    const nameEl = document.getElementById('heroPieceName');
    const specEl = document.getElementById('heroPieceSpec');
    const heroEl = document.getElementById('hero');

    if (numEl) numEl.textContent = piece.index;
    if (nameEl && prod) nameEl.textContent = (prod.name && (prod.name[state.lang] || prod.name.tm)) || '';
    if (specEl) specEl.textContent = t(piece.specKey);
    if (heroEl) heroEl.setAttribute('data-hero-light', state.heroTemp);

    document.querySelectorAll('.hero-piece-btn[data-hero-piece]').forEach((btn) => {
      const match = btn.dataset.heroPiece === state.heroPiece;
      btn.classList.toggle('is-active', match);
      btn.setAttribute('aria-selected', String(match));
    });

    document.querySelectorAll('.hero-light-btn[data-hero-temp]').forEach((btn) => {
      const match = btn.dataset.heroTemp === state.heroTemp;
      btn.classList.toggle('is-active', match);
      btn.setAttribute('aria-pressed', String(match));
    });
  }

  let heroImgReqId = 0;

  function updateHeroSculptureImage() {
    const imgEl = document.getElementById('heroSculptureImg');
    if (!imgEl) return;
    const piece = HERO_PIECE_MAP[state.heroPiece] || HERO_PIECE_MAP['1'];
    const nextSrc = `assets/images/studio-avize${state.heroPiece}-${state.heroTemp}.jpg`;
    const reqId = ++heroImgReqId;

    if (imgEl.getAttribute('src') === nextSrc) {
      imgEl.classList.remove('is-switching');
      return;
    }

    const prod = catalogProducts.find((p) => p.id === piece.productId) || PRODUCTS.find((p) => p.id === piece.productId);
    const altText = prod ? `Ýagty Şäher — ${prod.name[state.lang] || prod.name.tm}` : imgEl.alt;

    if (prefersReducedMotion()) {
      imgEl.src = nextSrc;
      imgEl.alt = altText;
      imgEl.width = piece.w;
      imgEl.height = piece.h;
      return;
    }

    imgEl.classList.add('is-switching');
    const preload = new Image();
    preload.onload = () => {
      if (reqId !== heroImgReqId) return;
      imgEl.src = nextSrc;
      imgEl.alt = altText;
      imgEl.width = piece.w;
      imgEl.height = piece.h;
      requestAnimationFrame(() => {
        if (reqId === heroImgReqId) imgEl.classList.remove('is-switching');
      });
    };
    preload.onerror = () => {
      if (reqId === heroImgReqId) imgEl.classList.remove('is-switching');
    };
    preload.src = nextSrc;
  }

  function initHeroStage() {
    document.querySelectorAll('.hero-piece-btn[data-hero-piece]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.heroPiece = btn.dataset.heroPiece;
        syncHeroStageUI();
        updateHeroSculptureImage();
      });
    });

    document.querySelectorAll('.hero-light-btn[data-hero-temp]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.heroTemp = btn.dataset.heroTemp;
        syncHeroStageUI();
        updateHeroSculptureImage();
      });
    });

    function jumpFromHeroTo3D() {
      state.lightTemp = state.heroTemp;
      openModelInShowroom(state.heroPiece);
      if (showroomInitialized) {
        applyLightTemperature(state.heroTemp);
      }
    }

    const inspectBtn = document.getElementById('heroInspect3D');
    if (inspectBtn) {
      inspectBtn.addEventListener('click', jumpFromHeroTo3D);
    }

    const enterBtn = document.getElementById('heroEnter3D');
    if (enterBtn) {
      enterBtn.addEventListener('click', (e) => {
        e.preventDefault();
        jumpFromHeroTo3D();
      });
    }

    syncHeroStageUI();
  }

  function updateFullscreenButtonLabel() {
    const btn = document.getElementById('btnFullscreen3D');
    const stage = document.getElementById('showroomStage');
    if (!btn || !stage) return;
    const isFs = document.fullscreenElement === stage || stage.classList.contains('is-fullscreen');
    btn.setAttribute('aria-pressed', String(isFs));
    const labelSpan = btn.querySelector('span');
    if (labelSpan) {
      labelSpan.textContent = isFs ? t('showroom.exitFullscreen') : t('showroom.fullscreen');
    }
  }

  function initFullscreen3D() {
    const btn = document.getElementById('btnFullscreen3D');
    const stage = document.getElementById('showroomStage');
    if (!btn || !stage) return;

    function toggleFullscreen() {
      ensureShowroomInitialized(state.activeModelId, { immediate: true });
      const isNativeFs = document.fullscreenElement === stage;
      const isCssFs = stage.classList.contains('is-fullscreen');

      if (isNativeFs) {
        document.exitFullscreen().catch(() => {});
        return;
      }
      if (isCssFs) {
        stage.classList.remove('is-fullscreen');
        syncBodyModalLock();
        updateFullscreenButtonLabel();
        window.dispatchEvent(new Event('resize'));
        return;
      }

      if (stage.requestFullscreen) {
        stage.requestFullscreen().catch(() => {
          stage.classList.add('is-fullscreen');
          syncBodyModalLock();
          updateFullscreenButtonLabel();
          window.dispatchEvent(new Event('resize'));
        });
      } else {
        stage.classList.add('is-fullscreen');
        syncBodyModalLock();
        updateFullscreenButtonLabel();
        window.dispatchEvent(new Event('resize'));
      }
    }

    btn.addEventListener('click', toggleFullscreen);
    document.addEventListener('fullscreenchange', () => {
      updateFullscreenButtonLabel();
      window.dispatchEvent(new Event('resize'));
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && stage.classList.contains('is-fullscreen')) {
        stage.classList.remove('is-fullscreen');
        syncBodyModalLock();
        updateFullscreenButtonLabel();
        window.dispatchEvent(new Event('resize'));
      }
    });
    updateFullscreenButtonLabel();
  }

  /* ========================================================================
     6. LIVE CATALOG HYDRATION & PUBLIC APP BRIDGE (window.YAGTY_APP)
     ======================================================================== */
  function getCatalogSignature(list) {
    if (!Array.isArray(list)) return '';
    return list
      .map((p, idx) => {
        const name = p.name || {};
        const mat = p.material || {};
        const desc = p.desc || {};
        const ceil = p.ceiling_type || {};
        const ctrl = p.control || {};
        const warr = p.warranty || {};
        const gal = Array.isArray(p.gallery) ? p.gallery.join(',') : '';
        const rooms = Array.isArray(p.rooms) ? p.rooms.join(',') : '';
        return [
          p.id || '',
          p.sku || '',
          p.category || '',
          p.in_stock !== false ? '1' : '0',
          p.on_sale ? '1' : '0',
          p.old_price || '',
          String(p.discount_percent || 0),
          isProductNew(p) ? '1' : '0',
          String(getProductNewUntilSec(p)),
          p.contain ? '1' : '0',
          p.featured ? '1' : '0',
          p.studio ? '1' : '0',
          p.sort_order != null ? String(p.sort_order) : String(idx * 10),
          p.price || '',
          p.model3d || '',
          p.glbPath || '',
          p.image || '',
          gal,
          rooms,
          p.power || '',
          p.dimensions || '',
          p.area || '',
          p.weight || '',
          p.drop_range || '',
          name.tm || '', name.ru || '', name.en || '',
          mat.tm || '', mat.ru || '', mat.en || '',
          desc.tm || '', desc.ru || '', desc.en || '',
          ceil.tm || '', ceil.ru || '', ceil.en || '',
          ctrl.tm || '', ctrl.ru || '', ctrl.en || '',
          warr.tm || '', warr.ru || '', warr.en || '',
        ].join('\x1f');
      })
      .join('\x1e');
  }

  let catalogLoadedFromServer = false;
  let settingsLoadedFromServer = false;
  let catalogRetryTimer = null;
  let settingsRetryTimer = null;

  async function fetchJsonWithTimeout(url, timeoutMs = 12000) {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      throw new Error('offline');
    }
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
    try {
      const res = await fetch(url, {
        cache: 'no-store',
        signal: controller ? controller.signal : undefined,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  async function refreshCatalogFromServer(attempt = 0) {
    if (window.location.protocol === 'file:') return;
    if (catalogRetryTimer) {
      clearTimeout(catalogRetryTimer);
      catalogRetryTimer = null;
    }
    try {
      const payload = await fetchJsonWithTimeout('/api/catalog', 12000);
      catalogLoadedFromServer = true;
      if (payload && typeof payload.server_time === 'number' && Number.isFinite(payload.server_time)) {
        serverClockOffsetMs = payload.server_time * 1000 - Date.now();
      }
      if (payload && Array.isArray(payload.products)) {
        const nextProducts = payload.products.map(normalizeProduct);
        if (getCatalogSignature(nextProducts) === getCatalogSignature(catalogProducts)) {
          return;
        }
        catalogProducts = nextProducts;
        renderCatalog();
        syncShowroomModelTabs();
        syncFavoritesUI();
        syncHeroStageUI();
        if (state.activeProductId) {
          const stillExists = catalogProducts.some((p) => p.id === state.activeProductId);
          if (stillExists) {
            populateModal(state.activeProductId);
          } else {
            closeModal();
          }
        }
      }
    } catch {
      if (attempt < 1 && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
        catalogRetryTimer = setTimeout(() => refreshCatalogFromServer(attempt + 1), 2500);
      }
    }
  }

  function applySiteSettings(settings) {
    if (!settings || typeof settings !== 'object') return;
    siteSettings = settings;
    window.__YS_SITE_SETTINGS = settings;
    const lang = state.lang;

    if (settings.whatsapp) {
      const cleanWa = String(settings.whatsapp).replace(/\D/g, '');
      if (cleanWa) {
        WHATSAPP_NUMBER = cleanWa;
        document.querySelectorAll('a[href^="https://wa.me/"]').forEach((a) => {
          if (a.id === 'modalWhatsappBtn' || a.id === 'favoritesFloatingWa' || a.id === 'favoritesWhatsappBtn') return;
          a.href = `https://wa.me/${WHATSAPP_NUMBER}`;
        });
      }
    }

    if (settings.phone) {
      const telClean = String(settings.phone).replace(/[^\d+]/g, '');
      document.querySelectorAll('a[href^="tel:"]').forEach((a) => {
        if (telClean) a.href = `tel:${telClean}`;
        if (!a.querySelector('[data-i18n]')) {
          a.textContent = settings.phone;
        }
      });
    }

    const igBtn = document.getElementById('footerInstagramBtn');
    const tgBtn = document.getElementById('footerTelegramBtn');
    const imoBtn = document.getElementById('footerImoBtn');
    const imoLabel = document.getElementById('footerImoLabel');
    const socialRow = document.getElementById('footerSocialRow');
    let anySocial = false;
    if (igBtn) {
      if (settings.instagram) {
        igBtn.href = settings.instagram;
        igBtn.hidden = false;
        anySocial = true;
      } else {
        igBtn.hidden = true;
      }
    }
    if (tgBtn) {
      if (settings.telegram) {
        tgBtn.href = settings.telegram;
        tgBtn.hidden = false;
        anySocial = true;
      } else {
        tgBtn.hidden = true;
      }
    }
    if (imoBtn) {
      if (settings.imo) {
        imoBtn.dataset.imoVal = settings.imo;
        if (imoLabel) imoLabel.textContent = `IMO: ${settings.imo}`;
        imoBtn.hidden = false;
        anySocial = true;
      } else {
        imoBtn.hidden = true;
      }
    }
    if (socialRow) {
      socialRow.hidden = !anySocial;
    }

    const emailRow = document.getElementById('footerEmailRow');
    const emailLink = document.getElementById('footerEmailLink');
    if (emailRow && emailLink) {
      if (settings.email) {
        emailLink.href = `mailto:${settings.email}`;
        emailLink.textContent = settings.email;
        emailRow.hidden = false;
      } else {
        emailRow.hidden = true;
      }
    }

    const unitVal = settings.showroom_unit && (settings.showroom_unit[lang] || settings.showroom_unit.tm);
    const footerUnitRow = document.getElementById('footerUnitRow');
    const footerUnitText = document.getElementById('footerUnitText');
    const atelierUnit = document.getElementById('atelierShowroomUnit');
    if (footerUnitRow && footerUnitText) {
      footerUnitText.textContent = unitVal || '';
      footerUnitRow.hidden = !unitVal;
    }
    if (atelierUnit) {
      atelierUnit.textContent = unitVal ? ` · ${unitVal}` : '';
      atelierUnit.hidden = !unitVal;
    }

    const deliveryVal = settings.delivery_note && (settings.delivery_note[lang] || settings.delivery_note.tm);
    const deliveryEl = document.getElementById('atelierDeliveryNote');
    if (deliveryEl && deliveryVal) deliveryEl.textContent = deliveryVal;

    const paymentVal = settings.payment_note && (settings.payment_note[lang] || settings.payment_note.tm);
    const paymentEl = document.getElementById('atelierPaymentNote');
    if (paymentEl && paymentVal) paymentEl.textContent = paymentVal;

    const addrVal = settings.address && (settings.address[lang] || settings.address.tm);
    if (addrVal) {
      document.querySelectorAll('[data-ys-i18n="address"]').forEach((el) => {
        el.textContent = addrVal;
        if (el._ysScrubWords) el._ysScrubWords = null;
      });
    }
    const hoursVal = settings.hours && (settings.hours[lang] || settings.hours.tm);
    if (hoursVal) {
      document.querySelectorAll('[data-ys-i18n="hours"]').forEach((el) => {
        el.textContent = hoursVal;
        if (el._ysScrubWords) el._ysScrubWords = null;
      });
    }

    // Baş sahypa Banner ýazgylary (diňe doldurylan bolsa çalşyrar)
    const bannerMap = [
      ['banner_badge', '[data-i18n="hero.edition"]'],
      ['banner_title', '[data-i18n="hero.titleLine1"]'],
      ['banner_accent', '[data-i18n="hero.titleItalic"]'],
      ['banner_desc', '[data-i18n="hero.desc"]'],
    ];
    bannerMap.forEach(([key, sel]) => {
      const el = document.querySelector(sel);
      if (!el) return;
      const custom = settings[key] && (settings[key][lang] || settings[key].tm);
      if (custom) {
        el.textContent = custom;
        if (el._ysScrubWords) el._ysScrubWords = null;
      } else {
        const i18nKey = el.getAttribute('data-i18n');
        if (i18nKey) {
          el.textContent = t(i18nKey);
          if (el._ysScrubWords) el._ysScrubWords = null;
        }
      }
    });

    const videoEl = document.getElementById('showroomVideo');
    if (videoEl) {
      if (settings.hero_poster && videoEl.getAttribute('poster') !== settings.hero_poster) {
        videoEl.setAttribute('poster', settings.hero_poster);
      }
      if (settings.hero_video && videoEl.getAttribute('src') !== settings.hero_video) {
        videoEl.setAttribute('src', settings.hero_video);
        videoEl.load();
      }
    }

    const atelierImg = document.querySelector('.maison-plate__img');
    if (atelierImg && settings.atelier_image && atelierImg.getAttribute('src') !== settings.atelier_image) {
      atelierImg.setAttribute('src', settings.atelier_image);
    }

    syncFavoritesUI();
    if (state.activeProductId) {
      populateModal(state.activeProductId);
    }
    window.dispatchEvent(new CustomEvent('yagty:settingschange', { detail: settings }));
  }

  async function refreshSettingsFromServer(attempt = 0) {
    if (window.location.protocol === 'file:') return;
    if (settingsRetryTimer) {
      clearTimeout(settingsRetryTimer);
      settingsRetryTimer = null;
    }
    try {
      const payload = await fetchJsonWithTimeout('/api/settings', 12000);
      settingsLoadedFromServer = true;
      if (payload && payload.settings) {
        applySiteSettings(payload.settings);
      }
    } catch {
      if (attempt < 1 && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
        settingsRetryTimer = setTimeout(() => refreshSettingsFromServer(attempt + 1), 2500);
      }
    }
  }

  window.addEventListener('online', () => {
    if (!catalogLoadedFromServer) refreshCatalogFromServer(0);
    if (!settingsLoadedFromServer) refreshSettingsFromServer(0);
  });

  window.YAGTY_APP = {
    getProducts: () => catalogProducts,
    setProducts: (list) => {
      if (!Array.isArray(list)) return;
      catalogProducts = list.map(normalizeProduct);
      renderCatalog();
      syncShowroomModelTabs();
      syncFavoritesUI();
      syncHeroStageUI();
    },
    upsertProduct: (product) => {
      const normalized = normalizeProduct(product);
      const idx = catalogProducts.findIndex((p) => p.id === normalized.id);
      const prevGlb = idx !== -1 ? (catalogProducts[idx].glbPath || '') : '';
      if (idx === -1) {
        catalogProducts.unshift(normalized);
      } else {
        catalogProducts[idx] = normalized;
      }
      renderCatalog();
      syncShowroomModelTabs();
      syncFavoritesUI();
      if (state.activeProductId === normalized.id) {
        populateModal(normalized.id);
      }
      if (showroomInitialized && state.viewerSourceMode === 'custom' && prevGlb && state.activeCustomGlbUrl === prevGlb) {
        if (normalized.glbPath && normalized.glbPath !== prevGlb) {
          const nextTitle = (normalized.name && (normalized.name[state.lang] || normalized.name.tm)) || normalized.id;
          loadCustomGlbUrl(normalized.glbPath, nextTitle);
        } else if (!normalized.glbPath && normalized.model3d && /^[12478]$/.test(normalized.model3d)) {
          selectShowroomModel(normalized.model3d);
        } else if (!normalized.glbPath) {
          selectShowroomModel('1');
        }
      }
    },
    removeProduct: (productId) => {
      const removed = catalogProducts.find((p) => p.id === productId);
      const removedGlb = removed ? (removed.glbPath || '') : '';
      catalogProducts = catalogProducts.filter((p) => p.id !== productId);
      if (state.activeProductId === productId) closeModal();
      renderCatalog();
      syncShowroomModelTabs();
      syncFavoritesUI();
      if (showroomInitialized && state.viewerSourceMode === 'custom' && removedGlb && state.activeCustomGlbUrl === removedGlb) {
        selectShowroomModel('1');
      }
    },
    refreshCatalogFromServer,
    refreshSettingsFromServer,
    applySiteSettings,
    renderCatalog,
    setCategory: (cat) => {
      const filterWrap = document.getElementById('catalogFilters');
      const pill = filterWrap && filterWrap.querySelector(`.filter-pill[data-category="${cat}"]`);
      if (pill) pill.click();
    },
    getLang: () => state.lang,
    setLang: (lang, opts) => applyLanguage(lang, opts || { persist: true }),
    getTheme: () => state.theme,
    setTheme: (theme, opts) => applyTheme(theme, opts || { persist: true, animate: true }),
    t,
    showToast,
  };

  /* ========================================================================
     6B. POLICY MODAL & CONTACT HANDLERS
     ======================================================================== */
  let lastFocusedBeforePolicyModal = null;

  function openPolicyModal(section) {
    lastFocusedBeforePolicyModal = document.activeElement;
    const modal = document.getElementById('policyModal');
    if (!modal) return;
    modal.hidden = false;
    syncBodyModalLock();
    const closeBtn = modal.querySelector('.modal__close');
    if (closeBtn) requestAnimationFrame(() => closeBtn.focus());
    const targetId = section === 'privacy' ? 'policySectionPrivacy' : 'policySectionWarranty';
    const target = document.getElementById(targetId);
    if (target) {
      requestAnimationFrame(() => target.scrollIntoView({ behavior: 'smooth', block: 'nearest' }));
    }
  }

  function closePolicyModal() {
    const modal = document.getElementById('policyModal');
    if (!modal || modal.hidden) return;
    modal.hidden = true;
    syncBodyModalLock();
    if (lastFocusedBeforePolicyModal && typeof lastFocusedBeforePolicyModal.focus === 'function') {
      lastFocusedBeforePolicyModal.focus();
      lastFocusedBeforePolicyModal = null;
    }
  }

  function initPolicyAndContactHandlers() {
    const bottomContactBtn = document.getElementById('catalogBottomContactBtn');
    if (bottomContactBtn) {
      bottomContactBtn.addEventListener('click', (e) => {
        const contactEl = document.getElementById('contact');
        if (contactEl) {
          e.preventDefault();
          const behavior = prefersReducedMotion() ? 'auto' : 'smooth';
          contactEl.scrollIntoView({ behavior, block: 'start' });
          // Re-align once if content-visibility:auto catalog cards expand layout height mid-scroll
          let settled = false;
          const realign = () => {
            if (settled) return;
            settled = true;
            const rect = contactEl.getBoundingClientRect();
            if (rect.top > window.innerHeight * 0.5 || rect.bottom < 0) {
              contactEl.scrollIntoView({ behavior: 'auto', block: 'start' });
            }
          };
          window.addEventListener('scrollend', realign, { once: true });
          window.setTimeout(realign, 1200);
        }
      });
    }

    document.addEventListener('click', (e) => {
      const policyTrigger = e.target.closest('[data-open-policy]');
      if (policyTrigger) {
        e.preventDefault();
        openPolicyModal(policyTrigger.getAttribute('data-open-policy') || 'warranty');
        return;
      }

      const imoBtn = e.target.closest('#footerImoBtn');
      if (imoBtn && imoBtn.dataset.imoVal) {
        const val = imoBtn.dataset.imoVal;
        (async () => {
          let copied = false;
          if (navigator.clipboard && navigator.clipboard.writeText && window.isSecureContext) {
            try {
              await navigator.clipboard.writeText(val);
              copied = true;
            } catch {
              copied = false;
            }
          }
          if (!copied) {
            try {
              const ta = document.createElement('textarea');
              ta.value = val;
              ta.setAttribute('readonly', '');
              ta.style.position = 'fixed';
              ta.style.left = '-9999px';
              document.body.appendChild(ta);
              ta.select();
              copied = document.execCommand('copy');
              ta.remove();
            } catch {
              copied = false;
            }
          }
          if (copied) {
            showToast(`${t('footer.imoCopyToast')} ${val}`, 'success');
          } else {
            showToast(`IMO: ${val}`, 'info');
          }
        })();
      }
    });

    document.querySelectorAll('[data-close-modal="policyModal"]').forEach((el) => {
      el.addEventListener('click', closePolicyModal);
    });

    document.addEventListener('keydown', (e) => {
      const policyModal = document.getElementById('policyModal');
      if (!policyModal || policyModal.hidden) return;
      if (e.key === 'Escape') {
        closePolicyModal();
      } else if (e.key === 'Tab') {
        trapFocusInModal(policyModal, e);
      }
    });
  }

  function initMapCard() {
    // Map card uses crisp built-in architectural SVG art with direct Google Maps link
  }

  /* ========================================================================
     7. BOOTSTRAP APPLICATION
     ======================================================================== */
  document.addEventListener('DOMContentLoaded', () => {
    initNavigation();
    initHeroStage();
    initCalculator();
    initCatalog();
    initFavorites();
    initModal();
    initPolicyAndContactHandlers();
    initMapCard();
    initVideoShowcase();
    initFullscreen3D();
    applyTheme(state.theme, { persist: false, animate: false });
    applyLanguage(state.lang, { persist: false });
    initScrollReveal();
    initKineticTypography();

    // Render static HTML icons once (catalog uses cached SVG strings)
    if (window.lucide) {
      window.lucide.createIcons();
    }

    initShowroomTriggers();
    refreshCatalogFromServer();
    refreshSettingsFromServer();
  });
})();

/* =========================================
   Luxury Smooth Cursor (#luxCursor)
   ========================================= */
(() => {
  if (window.__luxCursorInitialized) return;
  window.__luxCursorInitialized = true;

  function initLuxCursor() {
    // 1) CSS
    const oldStyle = document.getElementById("luxCursorStyle");
    if (oldStyle) oldStyle.remove();

    const style = document.createElement("style");
    style.id = "luxCursorStyle";
    style.textContent = `
      body.has-lux-cursor,
      body.has-lux-cursor a,
      body.has-lux-cursor button,
      body.has-lux-cursor [role="button"],
      body.has-lux-cursor [role="tab"],
      body.has-lux-cursor canvas,
      body.has-lux-cursor img {
        cursor: none !important;
      }

      body.has-lux-cursor input[type="text"],
      body.has-lux-cursor input[type="search"],
      body.has-lux-cursor input[type="password"],
      body.has-lux-cursor input[type="email"],
      body.has-lux-cursor input[type="tel"],
      body.has-lux-cursor input[type="url"],
      body.has-lux-cursor input[type="number"],
      body.has-lux-cursor textarea,
      body.has-lux-cursor select {
        cursor: text !important;
      }

      body.has-lux-cursor input[type="range"],
      body.has-lux-cursor input[type="file"],
      body.has-lux-cursor input[type="checkbox"],
      body.has-lux-cursor input[type="radio"] {
        cursor: pointer !important;
      }

      .lux-cursor {
        position: fixed;
        inset: 0;
        pointer-events: none;
        z-index: 2147483647;
        opacity: 0;
        transition: opacity 0.22s ease;
      }

      .lux-cursor.is-visible { opacity: 1; }
      .lux-cursor.is-hidden { opacity: 0 !important; }

      .lux-cursor__ring,
      .lux-cursor__dot {
        position: fixed;
        top: 0;
        left: 0;
        will-change: transform;
        pointer-events: none;
      }

      .lux-cursor__dot {
        width: 6px;
        height: 6px;
        margin: -3px 0 0 -3px;
        border-radius: 50%;
        background: #EFE0C2;
        box-shadow: 0 0 9px rgba(239, 224, 194, 0.88), 0 0 18px rgba(217, 190, 137, 0.5);
        transition: opacity 0.2s ease;
      }

      .lux-cursor__circle {
        width: 25px;
        height: 25px;
        border-radius: 50%;
        border: 1px solid rgba(217, 190, 137, 0.65);
        background: rgba(217, 190, 137, 0.06);
        transform: translate(-50%, -50%) scale(1);
        display: flex;
        align-items: center;
        justify-content: center;
        transition:
          width 0.32s cubic-bezier(0.22, 1, 0.36, 1),
          height 0.32s cubic-bezier(0.22, 1, 0.36, 1),
          background-color 0.28s ease,
          border-color 0.28s ease,
          box-shadow 0.28s ease,
          transform 0.18s cubic-bezier(0.22, 1, 0.36, 1);
      }

      .lux-cursor__label {
        font-family: var(--font-sans);
        font-size: 9px;
        font-weight: 600;
        letter-spacing: 0.16em;
        text-transform: uppercase;
        color: #EFE0C2;
        opacity: 0;
        transform: scale(0.75);
        transition: opacity 0.2s ease, transform 0.24s cubic-bezier(0.22, 1, 0.36, 1);
        user-select: none;
        white-space: nowrap;
      }

      .lux-cursor.is-hover .lux-cursor__circle {
        width: 36px;
        height: 36px;
        border-color: rgba(239, 224, 194, 0.92);
        background: rgba(217, 190, 137, 0.14);
        box-shadow: 0 0 18px rgba(217, 190, 137, 0.22);
      }

      .lux-cursor.is-label .lux-cursor__circle {
        width: 60px;
        height: 60px;
        border-color: rgba(217, 190, 137, 0.88);
        background: rgba(12, 11, 10, 0.86);
        box-shadow:
          0 8px 24px rgba(0, 0, 0, 0.47),
          inset 0 0 12px rgba(217, 190, 137, 0.18);
      }

      .lux-cursor.is-label .lux-cursor__label {
        opacity: 1;
        transform: scale(1);
      }

      .lux-cursor.is-label .lux-cursor__dot {
        opacity: 0;
      }

      .lux-cursor.is-pressed .lux-cursor__circle {
        transform: translate(-50%, -50%) scale(0.84);
      }
    `;
    document.head.appendChild(style);

    // 2) Eski imleç DOM'unu yenile
    const oldCursor = document.getElementById("luxCursor");
    if (oldCursor) oldCursor.remove();

    // 3) Mevcut imleç DOM'u
    const root = document.createElement("div");
    root.className = "lux-cursor";
    root.id = "luxCursor";
    root.setAttribute("aria-hidden", "true");
    root.innerHTML = `
      <div class="lux-cursor__ring" id="luxCursorRing">
        <div class="lux-cursor__circle">
          <span class="lux-cursor__label" id="luxCursorLabel">VIEW</span>
        </div>
      </div>
      <div class="lux-cursor__dot" id="luxCursorDot"></div>
    `;
    document.body.appendChild(root);

    const ring = root.querySelector("#luxCursorRing");
    const dot = root.querySelector("#luxCursorDot");
    const label = root.querySelector("#luxCursorLabel");

    let mouseX = window.innerWidth / 2;
    let mouseY = window.innerHeight / 2;
    let ringX = mouseX;
    let ringY = mouseY;
    let dotX = mouseX;
    let dotY = mouseY;
    let initialized = false;
    let active = false;
    let isHidden = false;
    let activeRangeDrag = false;
    let rafId = null;

    const RING_EASE = 0.14;
    const DOT_EASE = 0.5;

    const INPUT_SELECTOR =
      'input:not([type="checkbox"]):not([type="radio"]), textarea, select';

    const PHOTO_SELECTOR = [
      ".sculpture-stage__visual",
      ".maison-plate__frame",
      ".modal__media",
      "#catalogGrid img",
      '#catalogGrid [class*="media"]',
      '#catalogGrid [class*="image"]',
      '#catalogGrid [class*="thumb"]',
      "#catalogGrid figure",
      "#catalogGrid picture"
    ].join(",");

    const INTERACTIVE_SELECTOR = [
      "a",
      "button",
      '[role="button"]',
      '[role="tab"]',
      ".stock-switch-field",
      "label.btn-stage-tool",
      "label.upload-trigger"
    ].join(",");

    function stopCursorLoop() {
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
    }

    function startCursorLoop() {
      if (rafId === null && active && !document.hidden) {
        rafId = requestAnimationFrame(animate);
      }
    }

    function setState(mode, text = "") {
      isHidden = mode === "hidden";
      root.classList.toggle("is-hidden", isHidden);
      root.classList.toggle("is-hover", mode === "hover");
      root.classList.toggle("is-label", mode === "label");
      if (mode === "label" && text && label.textContent !== text) {
        label.textContent = text;
      }
    }

    function cursorWord(kind) {
      const lang = ((window.YAGTY_APP && window.YAGTY_APP.getLang && window.YAGTY_APP.getLang()) || 'tm').toLowerCase();
      const dict = {
        tm: { view: 'GÖR', play: 'AÇ' },
        ru: { view: 'СМОТР.', play: 'ВИДЕО' },
        en: { view: 'VIEW', play: 'PLAY' },
      };
      return (dict[lang] || dict.tm)[kind] || 'VIEW';
    }

    function updateTargetState(target) {
      if (activeRangeDrag) return setState("hidden");
      if (!target || !(target instanceof Element)) return setState("idle");
      if (target.closest(INPUT_SELECTOR)) return setState("hidden");

      const customEl = target.closest("[data-cursor]");
      if (customEl) {
        const customText = customEl.getAttribute("data-cursor").trim();
        if (customText === "hide") return setState("hidden");
        if (customText === "hover") return setState("hover");
        return setState("label", customText || cursorWord("view"));
      }

      const interactiveEl = target.closest(INTERACTIVE_SELECTOR);
      const photoEl = target.closest(PHOTO_SELECTOR);

      if (photoEl && (!interactiveEl || !photoEl.contains(interactiveEl))) {
        return setState("label", cursorWord("view"));
      }
      if (interactiveEl) return setState("hover");
      if (target.closest("#chandelierCanvas")) return setState("label", "360°");
      if (target.closest(".video-frame")) return setState("label", cursorWord("play"));

      setState("idle");
    }

    window.addEventListener(
      "pointermove",
      (e) => {
        if (e.pointerType === "touch") {
          active = false;
          document.body.classList.remove("has-lux-cursor");
          root.classList.remove("is-visible", "is-pressed");
          stopCursorLoop();
          return;
        }

        mouseX = e.clientX;
        mouseY = e.clientY;

        if (!initialized) {
          ringX = dotX = mouseX;
          ringY = dotY = mouseY;
          initialized = true;
        }

        if (!active) {
          active = true;
          document.body.classList.add("has-lux-cursor");
        }

        root.classList.add("is-visible");
        updateTargetState(e.target);
        startCursorLoop();
      },
      { passive: true }
    );

    window.addEventListener("pointerdown", (e) => {
      if (e.pointerType === "touch") return;
      const targetEl = e.target instanceof Element ? e.target : null;
      if (targetEl && targetEl.closest('input[type="range"]')) {
        activeRangeDrag = true;
        setState("hidden");
        root.classList.remove("is-pressed");
        return;
      }
      root.classList.add("is-pressed");
    });
    window.addEventListener("pointerup", () => {
      activeRangeDrag = false;
      root.classList.remove("is-pressed");
    });
    window.addEventListener("pointercancel", () => {
      activeRangeDrag = false;
      root.classList.remove("is-pressed");
    });
    document.addEventListener("mouseleave", () => {
      active = false;
      root.classList.remove("is-visible", "is-pressed");
      stopCursorLoop();
    });
    window.addEventListener("blur", () => {
      active = false;
      activeRangeDrag = false;
      root.classList.remove("is-visible", "is-pressed");
      stopCursorLoop();
    });
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) {
        stopCursorLoop();
      } else {
        startCursorLoop();
      }
    });

    function animate() {
      if (!active || document.hidden) {
        rafId = null;
        return;
      }

      ringX += (mouseX - ringX) * RING_EASE;
      ringY += (mouseY - ringY) * RING_EASE;
      dotX += (mouseX - dotX) * DOT_EASE;
      dotY += (mouseY - dotY) * DOT_EASE;

      ring.style.transform = `translate3d(${ringX.toFixed(2)}px, ${ringY.toFixed(2)}px, 0)`;
      dot.style.transform = `translate3d(${dotX.toFixed(2)}px, ${dotY.toFixed(2)}px, 0)`;

      // Stop RAF loop completely once settled to keep idle CPU/GPU at 0%
      if (
        Math.abs(mouseX - ringX) < 0.18 &&
        Math.abs(mouseY - ringY) < 0.18 &&
        Math.abs(mouseX - dotX) < 0.18 &&
        Math.abs(mouseY - dotY) < 0.18
      ) {
        ring.style.transform = `translate3d(${mouseX}px, ${mouseY}px, 0)`;
        dot.style.transform = `translate3d(${mouseX}px, ${mouseY}px, 0)`;
        rafId = null;
        return;
      }

      rafId = requestAnimationFrame(animate);
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initLuxCursor);
  } else {
    initLuxCursor();
  }
})();
