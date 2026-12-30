(function () {
  /* ========================================================================
     1. ZARİF MEVSİMSEL ATMOSFER EFEKTİ (Kış: Seyrek Kristal Kar / Yaz: Sakin Altın Parıltı)
     ======================================================================== */
  var seasonCanvas = document.getElementById('seasonalAtmosphereCanvas');
  var seasonParticles = [];
  var seasonRaf = null;
  var prefersReduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function resolveSeason() {
    var m = new Date().getMonth();
    return (m === 11 || m === 0 || m === 1) ? 'winter' : 'summer';
  }

  function initSeasonalParticles() {
    seasonParticles = [];
    var active = resolveSeason();
    if (prefersReduced || !seasonCanvas) return;

    var isMobile = window.innerWidth < 768;
    var count = active === 'winter' ? (isMobile ? 12 : 24) : (isMobile ? 10 : 18);

    for (var i = 0; i < count; i++) {
      var isTiny = Math.random() < 0.45;
      var sides = 5 + Math.floor(Math.random() * 2);
      var radii = [];
      for (var s = 0; s < sides; s++) {
        radii.push(0.76 + Math.random() * 0.34);
      }
      seasonParticles.push({
        x: Math.random() * window.innerWidth,
        y: Math.random() * window.innerHeight,
        r: isTiny ? (0.9 + Math.random() * 0.9) : (1.7 + Math.random() * 2.1),
        vy: active === 'winter'
          ? (isTiny ? 0.16 + Math.random() * 0.22 : 0.28 + Math.random() * 0.36)
          : -(0.12 + Math.random() * 0.24),
        vx: (Math.random() - 0.5) * 0.22,
        phase: Math.random() * Math.PI * 2,
        sway: 0.15 + Math.random() * 0.35,
        rot: Math.random() * Math.PI * 2,
        rotSpeed: (Math.random() - 0.5) * 0.008,
        alpha: isTiny ? (0.16 + Math.random() * 0.18) : (0.28 + Math.random() * 0.28),
        sides: sides,
        radii: radii,
        isTiny: isTiny,
      });
    }
  }

  function startSeasonalLoop() {
    if (!seasonCanvas || prefersReduced) return;
    var ctx = seasonCanvas.getContext('2d');
    if (!ctx) return;

    var lastWidth = window.innerWidth;
    var lastFrameTime = 0;
    var isScrollPaused = false;
    var scrollResumeTimer = null;
    var frameInterval = window.innerWidth < 768 ? 60 : 42; // ~16-24fps calm drift (75%+ less GPU fill)

    function resize() {
      // DPR=1 cuts pixel fill by 4x on retina displays for soft ambient particles
      seasonCanvas.width = Math.max(1, Math.floor(window.innerWidth));
      seasonCanvas.height = Math.max(1, Math.floor(window.innerHeight));
      ctx.setTransform(1, 0, 0, 1, 0, 0);
    }

    function stopLoop() {
      if (seasonRaf !== null) {
        cancelAnimationFrame(seasonRaf);
        seasonRaf = null;
      }
    }

    function resumeLoop() {
      if (seasonRaf === null && !document.hidden && !isScrollPaused) {
        seasonRaf = requestAnimationFrame(draw);
      }
    }

    resize();
    window.addEventListener('resize', function () {
      resize();
      if (window.innerWidth !== lastWidth) {
        lastWidth = window.innerWidth;
        initSeasonalParticles();
      }
    }, { passive: true });

    window.addEventListener('scroll', function () {
      isScrollPaused = true;
      stopLoop();
      if (scrollResumeTimer) clearTimeout(scrollResumeTimer);
      scrollResumeTimer = setTimeout(function () {
        isScrollPaused = false;
        resumeLoop();
      }, 160);
    }, { passive: true });

    document.addEventListener('visibilitychange', function () {
      if (document.hidden) {
        stopLoop();
      } else {
        resumeLoop();
      }
    });

    initSeasonalParticles();

    function draw(time) {
      if (document.hidden || isScrollPaused) {
        seasonRaf = null;
        return;
      }
      if (time - lastFrameTime < frameInterval) {
        seasonRaf = requestAnimationFrame(draw);
        return;
      }
      var stepScale = lastFrameTime ? Math.min(2.5, (time - lastFrameTime) / 16.67) : 1;
      lastFrameTime = time;

      var active = resolveSeason();
      ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);

      var t = time * 0.001;
      for (var i = 0; i < seasonParticles.length; i++) {
        var p = seasonParticles[i];
        p.y += p.vy * stepScale;
        p.x += (p.vx + Math.sin(t * 0.65 + p.phase) * p.sway * 0.32) * stepScale;
        p.rot += p.rotSpeed * stepScale;

        if (active === 'winter') {
          if (p.y > window.innerHeight + 12) {
            p.y = -10;
            p.x = Math.random() * window.innerWidth;
          }
        } else {
          if (p.y < -12) {
            p.y = window.innerHeight + 10;
            p.x = Math.random() * window.innerWidth;
          }
        }
        if (p.x < -12) p.x = window.innerWidth + 10;
        if (p.x > window.innerWidth + 12) p.x = -10;

        var activeTheme = document.documentElement.getAttribute('data-theme') || 'obsidian';
        if (active === 'winter') {
          if (activeTheme === 'ivory') {
            ctx.fillStyle = 'rgba(168, 130, 72, ' + (p.alpha * 0.62).toFixed(3) + ')';
          } else if (activeTheme === 'emerald') {
            ctx.fillStyle = 'rgba(245, 236, 210, ' + (p.alpha * 0.88).toFixed(3) + ')';
          } else {
            ctx.fillStyle = 'rgba(244, 246, 252, ' + p.alpha.toFixed(3) + ')';
          }
          if (p.isTiny) {
            ctx.beginPath();
            ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
            ctx.fill();
          } else {
            ctx.beginPath();
            for (var k = 0; k < p.sides; k++) {
              var ang = p.rot + (k / p.sides) * Math.PI * 2;
              var rad = p.r * p.radii[k];
              var px = p.x + Math.cos(ang) * rad;
              var py = p.y + Math.sin(ang) * rad;
              if (k === 0) ctx.moveTo(px, py);
              else ctx.lineTo(px, py);
            }
            ctx.closePath();
            ctx.fill();
          }
        } else {
          var pulse = 0.65 + 0.35 * Math.sin(t * 1.4 + p.phase);
          var a = p.alpha * 0.75 * pulse;
          if (activeTheme === 'ivory') {
            ctx.fillStyle = 'rgba(174, 134, 68, ' + (a * 0.85).toFixed(3) + ')';
          } else if (activeTheme === 'emerald') {
            ctx.fillStyle = 'rgba(237, 213, 149, ' + a.toFixed(3) + ')';
          } else {
            ctx.fillStyle = 'rgba(235, 212, 165, ' + a.toFixed(3) + ')';
          }
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.r * 0.9, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      seasonRaf = requestAnimationFrame(draw);
    }

    stopLoop();
    resumeLoop();
  }

  /* ========================================================================
     2. ÇOK DİLLİ SABİT ETİKETLER VE SSS MADDELERİ (TM / RU / EN)
     ======================================================================== */
  var YS_DICT = {
    tm: {
      navFaq: 'Sorag-Jogap',
      address: 'Aşgabat ş., Halkalaýyn köçesi, «Aýdyň mekan» bazary',
      hours: 'Her gün: 09:00 – 19:00',
      mapShort: 'Halkalaýyn köçesi · «Aýdyň mekan» bazary',
      mapCta: 'Google Maps-da aç',
      mapStreetLabel: 'HALKALAÝYN KÖÇESI',
      mapMallLabel: 'AÝDYŇ MEKAN BAZARY',
      deliveryNote: 'Aşgabat boýunça ýerinde ölçeg, howpsuz eltip bermek we ussa gurnama; welaýatlara goragly ibermek şertleri habarlaşylanda ylalaşylýar.',
      paymentNote: 'Töleg görnüşleri we şahsy ölçeg boýunça sargyt şertleri salonda ýa-da maslahat wagtynda takyklanylýar.',
      faqKicker: 'Saýlaw Gollanmasy',
      faqTitle: 'LED ýa-da Lampaly Lýustra?',
      faqDesc: 'Lýustra saýlanyňyzda iň köp soralýan soraglara gysga we anyk jogaplar.',
      faqChipBulbs: 'E14 / E27 Patron',
      faqChipCrystal: 'K9 Kristal',
      faq1q: 'LED lýustra ýa-da lampaly (E14/E27) lýustra — haýsysy gowy we näme üçin?',
      faq1a: 'LED lýustralar energiýany 70–80% tygşytlaýar we pult arkaly 3000K / 4000K / 6000K reňk sazlanýar. Lampaly (patronly) lýustralarda bolsa lampa ýansa özüňiz aňsat çalşyp bilýärsiňiz we klassyky K9 kristallarda tebigy şöhle oýny döredýär.',
      faq2q: 'LED lýustranyň çyrasy ýa-da blogy bozulsa näme etmeli?',
      faq2a: '1 ýyllyk resmi LED kepilligi diňe dahili LED ulgamly lýustralar üçin geçerlidir (lampa/patronly E14, E27, G9, G4, GU10 modellere degişli däldir). Ätiýaçlyk LED zolaklary we draýwer bloklary elmydama bar — ussamyz gysga wagtda täzeläp berýär.',
      faq3q: 'Haýsy otag üçin 3000K ýyly, haýsy otag üçin 6000K sowuk yşyk amatly?',
      faq3a: 'Myhman otagy we ýatylýan otag üçin 3000K ýyly ýa-da 3 reňkli (Dual) yşyk rahat atmosferany döredýär. Aşhana we iş otaglarynda bolsa 4000K–6000K arassa ak yşyk has amatlydyr.',
      faq4q: 'K9 optik kristal adaty aýnadan näme bilen tapawutlanýar?',
      faq4a: 'K9 optik kristal has dury gurluşly we takyk ýonulan bolýar; ýagtylygy has güýçli şöhlelendirýär, wagtyň geçmegi bilen bulanmaýar we ýalpyldysyny ýitirmeýär.',
      faq5q: 'Aşgabat boýunça eltip bermek we ussa gurnama hyzmaty barmy?',
      faq5a: 'Hawa. Aşgabat şäheri we töweregi boýunça ýerinde ölçeg, howpsuz eltip bermek we belent dubleks potoloklar üçin tejribeli ussa gurnama hyzmatymyz bar.',
      faq6q: 'Natýažnoý ýa-da gipsokarton potologa agyr kristal lýustra asyp bolýarmy?',
      faq6a: 'Hawa. Her modeliň agramy we potolok talaby önüm maglumatynda görkezilendir. Natýažnoý we gipsokarton potoloklarda esasy beton üste berkidilen platforma (zakladnaýa) arkaly ussamyz howpsuz gurnama edýär.',
      faq7q: 'Welaýatlara ibermek we şahsy ölçeg boýunça sargyt mümkinmi?',
      faq7a: 'Hawa. Arkadag we beýleki welaýatlara goragly gaplama bilen ibermek, şeýle-de otagyňyzyň ölçegine görä ýörite sargyt etmek mümkin. Bahasy, möhleti we töleg şertleri habarlaşylanda takyklanylýar.',
      faq8q: 'Eltilende kristal bölegi döwülse ýa-da model gabat gelmese näme bolýar?',
      faq8a: 'Eltip bermek wagtynda ähli kristal bölekleri siziň gatnaşmagyňyzda barlanýar we zeper ýeten bölek dessine täzelenýär. Şeýle-de ätiýaç K9 kristal şaýlary salonmyzda elmydama bar.'
    },
    ru: {
      navFaq: 'Вопросы',
      address: 'г. Ашхабад, ул. Халкалайын, ТЦ «Айдын мекан»',
      hours: 'Ежедневно: 09:00 – 19:00',
      mapShort: 'ул. Халкалайын · ТЦ «Айдын мекан»',
      mapCta: 'Открыть в Google Maps',
      mapStreetLabel: 'УЛ. ХАЛКАЛАЙЫН',
      mapMallLabel: 'ТЦ «АЙДЫН МЕКАН»',
      deliveryNote: 'Замер на объекте, бережная доставка и профессиональный монтаж по Ашхабаду; отправка в велаяты согласуется индивидуально.',
      paymentNote: 'Способы оплаты и условия индивидуального заказа уточняются в салоне или при консультации.',
      faqKicker: 'Гид по выбору',
      faqTitle: 'LED или ламповая люстра?',
      faqDesc: 'Краткие и точные ответы на самые частые вопросы при выборе люстры.',
      faqChipBulbs: 'Патрон E14 / E27',
      faqChipCrystal: 'Хрусталь K9',
      faq1q: 'LED-люстра или люстра под лампы (E14/E27) — что лучше и почему?',
      faq1a: 'LED-люстры экономят 70–80% энергии и позволяют менять свет (3000K / 4000K / 6000K) с пульта. В люстрах под лампы перегоревшую лампу легко заменить самостоятельно, а в классическом хрустале K9 они дают живую игру бликов.',
      faq2q: 'Что делать, если в LED-люстре перегорит лента или блок питания?',
      faq2a: 'Официальная гарантия 1 год действует только на люстры со встроенной LED-системой (на ламповые модели с патронами E14, E27, G9, G4, GU10 гарантия на LED не распространяется). Запасные LED-ленты и драйверы всегда в наличии — мастер быстро выполнит замену.',
      faq3q: 'Для каких комнат подходит тёплый 3000K, а для каких холодный 6000K?',
      faq3a: 'Для гостиной и спальни лучше всего подходит тёплый 3000K или комбинированный режим (Dual). Для кухни и рабочей зоны удобнее нейтральный или белый свет 4000K–6000K.',
      faq4q: 'Чем оптический хрусталь K9 отличается от обычного стекла?',
      faq4a: 'Хрусталь K9 обладает высокой прозрачностью и точной огранкой: он ярко преломляет свет, не мутнеет со временем и сохраняет кристальный блеск.',
      faq5q: 'Есть ли доставка и установка мастером по Ашхабаду?',
      faq5a: 'Да. Мы выполняем замер на месте, бережную доставку и профессиональный монтаж по Ашхабаду, включая высокие и дуплекс-потолки.',
      faq6q: 'Можно ли установить тяжёлую хрустальную люстру на натяжной или гипсокартонный потолок?',
      faq6a: 'Да. Вес и требования к потолку указаны в карточке каждой модели. На натяжных и гипсокартонных потолках мастер монтирует усиленную закладную к основному бетонному перекрытию.',
      faq7q: 'Возможна ли доставка в велаяты и изготовление под индивидуальный размер?',
      faq7a: 'Да. Мы организуем защитную упаковку для отправки в Аркадаг и велаяты, а также принимаем заказы по индивидуальным размерам комнаты. Сроки, стоимость и способы оплаты уточняются при консультации.',
      faq8q: 'Что если при доставке повредится кристалл или модель не подойдёт?',
      faq8a: 'При получении упаковка и хрустальные элементы проверяются вместе с вами — любая повреждённая деталь заменяется сразу. Запасные элементы K9 всегда есть в нашем салоне.'
    },
    en: {
      navFaq: 'FAQ',
      address: 'Ashgabat, Halkalayyn Street, «Aydyn Mekan» Mall',
      hours: 'Daily: 09:00 – 19:00',
      mapShort: 'Halkalayyn St. · «Aydyn Mekan» Mall',
      mapCta: 'Open in Google Maps',
      mapStreetLabel: 'HALKALAYYN STREET',
      mapMallLabel: '«AYDYN MEKAN» MALL',
      deliveryNote: 'On-site measurement, safe delivery & technician installation across Ashgabat; regional delivery arranged on request.',
      paymentNote: 'Payment methods and bespoke-order terms are confirmed at the showroom or during consultation.',
      faqKicker: 'Buying Guide',
      faqTitle: 'LED or Bulb Chandelier?',
      faqDesc: 'Quick, practical answers to the most common lighting questions before you choose.',
      faqChipBulbs: 'E14 / E27 Bulbs',
      faqChipCrystal: 'K9 Crystal',
      faq1q: 'LED chandelier vs. bulb (E14/E27) chandelier — which is better and why?',
      faq1a: 'LED chandeliers save 70–80% energy and let you switch 3000K / 4000K / 6000K tones by remote. Bulb chandeliers let you replace any bulb in seconds and produce rich classic sparkle through K9 crystal.',
      faq2q: 'What if an LED strip or driver needs replacement later?',
      faq2a: 'The 1-year official warranty applies only to chandeliers with built-in LED systems (replaceable-bulb models such as E14, E27, G9, G4, or GU10 are not covered by the LED warranty). We keep spare LED strips and drivers in stock for fast service.',
      faq3q: 'Where should I use 3000K warm light vs. 6000K cool light?',
      faq3a: '3000K warm or Dual mode creates an inviting glow for living rooms and bedrooms, while 4000K–6000K crisp white suits kitchens and workspaces.',
      faq4q: 'How is K9 optical crystal different from regular glass?',
      faq4a: 'K9 optical crystal is precision-cut with superior clarity, refracting light cleanly without clouding or losing brilliance over time.',
      faq5q: 'Do you offer delivery and professional installation in Ashgabat?',
      faq5a: 'Yes. We provide on-site measurement, safe delivery, and expert installation across Ashgabat, including tall duplex ceilings.',
      faq6q: 'Can heavy crystal chandeliers be mounted on stretch or gypsum ceilings?',
      faq6a: 'Yes. Each product lists its weight and ceiling guidance. For stretch and gypsum ceilings, our technicians install a reinforced mount anchored directly into the concrete slab above.',
      faq7q: 'Do you deliver outside Ashgabat or take custom-size orders?',
      faq7a: 'Yes. Protective packaging for delivery to Arkadag and other velayats as well as bespoke sizing are available on request. Lead times and payment details are confirmed during consultation.',
      faq8q: 'What happens if a crystal piece is damaged in transit?',
      faq8a: 'All crystal pieces are inspected with you upon delivery and any damaged piece is replaced immediately. Spare K9 crystals are kept in stock at our Ashgabat showroom.'
    }
  };

  function resolveHtmlLang(lang) {
    if (lang === 'ru') return 'ru';
    if (lang === 'en') return 'en';
    return 'tk';
  }

  function applyCustomTranslations(lang) {
    var pack = YS_DICT[lang] || YS_DICT.tm;
    var live = window.__YS_SITE_SETTINGS || null;
    var liveMap = { deliveryNote: 'delivery_note', paymentNote: 'payment_note' };
    document.documentElement.lang = resolveHtmlLang(lang);
    document.querySelectorAll('[data-ys-i18n]').forEach(function (el) {
      var key = el.getAttribute('data-ys-i18n');
      var liveKey = liveMap[key] || key;
      var override = live && live[liveKey] && (live[liveKey][lang] || live[liveKey].tm);
      if (override) {
        el.textContent = override;
      } else if (pack[key]) {
        el.textContent = pack[key];
      }
    });
    window.dispatchEvent(new CustomEvent('yagty:customi18n', { detail: { lang: lang } }));
  }

  /* ========================================================================
     3. SADE İMLEÇ KUYRUĞU (#luxSmoothTrailCanvas — Orijinal #luxCursor ile birlikte)
     ======================================================================== */
  function safeReadLangStorage() {
    try {
      return localStorage.getItem('yagty_saher_lang');
    } catch (e) {
      return null;
    }
  }

  document.addEventListener('DOMContentLoaded', function () {
    var initialLang = ((window.YAGTY_APP && window.YAGTY_APP.getLang && window.YAGTY_APP.getLang()) || safeReadLangStorage() || 'tm').toLowerCase();
    applyCustomTranslations(initialLang);

    window.addEventListener('yagty:langchange', function (e) {
      var nextLang = (e.detail && e.detail.lang) || 'tm';
      applyCustomTranslations(nextLang);
    });

    window.addEventListener('yagty:settingschange', function () {
      var cur = ((window.YAGTY_APP && window.YAGTY_APP.getLang && window.YAGTY_APP.getLang()) || safeReadLangStorage() || 'tm').toLowerCase();
      applyCustomTranslations(cur);
    });

    startSeasonalLoop();

    try {
      var isFinePointer = window.matchMedia && window.matchMedia('(hover: hover) and (pointer: fine)').matches;
      if (isFinePointer && !prefersReduced) {
        var canvas = document.createElement('canvas');
        canvas.id = 'luxSmoothTrailCanvas';
        canvas.setAttribute('aria-hidden', 'true');
        document.body.appendChild(canvas);

        var ctx = canvas.getContext('2d');
        var points = [];
        var maxLifeMs = 150;
        var rafId = null;

        function resizeTrailCanvas() {
          canvas.width = Math.max(1, Math.floor(window.innerWidth));
          canvas.height = Math.max(1, Math.floor(window.innerHeight));
          ctx.setTransform(1, 0, 0, 1, 0, 0);
        }

        resizeTrailCanvas();
        window.addEventListener('resize', resizeTrailCanvas, { passive: true });

        function renderTrail() {
          if (document.hidden) {
            points.length = 0;
            ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
            rafId = null;
            return;
          }
          var now = performance.now();
          ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
          while (points.length > 0 && now - points[0].t > maxLifeMs) points.shift();

          if (points.length > 1) {
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';
            ctx.shadowBlur = 0;
            var trailTheme = document.documentElement.getAttribute('data-theme') || 'obsidian';
            var trailRgb = trailTheme === 'ivory'
              ? '164, 124, 62'
              : (trailTheme === 'emerald' ? '232, 200, 118' : '217, 190, 137');
            for (var i = 1; i < points.length; i++) {
              var p0 = points[i - 1];
              var p1 = points[i];
              var life = Math.max(0, 1 - (now - p1.t) / maxLifeMs);
              var progress = i / points.length;
              ctx.beginPath();
              ctx.moveTo(p0.x, p0.y);
              ctx.lineTo(p1.x, p1.y);
              ctx.strokeStyle = 'rgba(' + trailRgb + ', ' + (life * progress * 0.38).toFixed(3) + ')';
              ctx.lineWidth = Math.max(0.4, progress * life * 1.6);
              ctx.stroke();
            }
          }

          rafId = points.length > 0 ? requestAnimationFrame(renderTrail) : null;
        }

        document.addEventListener('mousemove', function (e) {
          var now = performance.now();
          var last = points[points.length - 1];
          if (!last || Math.hypot(e.clientX - last.x, e.clientY - last.y) > 2.5) {
            points.push({ x: e.clientX, y: e.clientY, t: now });
            if (points.length > 22) points.shift();
          }
          if (!rafId) rafId = requestAnimationFrame(renderTrail);
        }, { passive: true });

        document.addEventListener('mouseleave', function () {
          points.length = 0;
          ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
        });

        document.addEventListener('visibilitychange', function () {
          if (document.hidden && rafId) {
            cancelAnimationFrame(rafId);
            rafId = null;
            points.length = 0;
            ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
          }
        });
      }
    } catch (err) {}
  });
})();
