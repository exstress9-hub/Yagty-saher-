/* ==========================================================================
   ÝAGTY ŞÄHER — Admin & Müdür Yönetim Paneli (js/admin-panel.js)
   - Ziyaretçilere tamamen görünmezdir; footer'daki gizli "Help" linkinden açılır
   - 1 Müdür (tam yetki + kalıcı güvenilir cihaz) + en fazla 3 Admin
   - Kullanıcı adı + şifre + 6 haneli e-posta kodu (2FA) + 5/15 dk kilit sayacı
   - Ürün CRUD, stok, fotoğraf/3D .glb yükleme, Gemini AI çeviri (TM -> RU/EN),
     site bilgileri/banner/video yönetimi, admin yönetimi ve işlem kaydı (TM/RU/EN)
   ========================================================================== */

(function () {
  'use strict';

  const I18N = {
    tm: {
      panelTitle: 'Dolandyryş Paneli',
      loginTitle: 'Dolandyryş Ulgamyna Giriş',
      codeTitle: 'Tassyklama Kody',
      approvalTitle: 'Müdür Tassyklamasy',
      roleDirector: 'Müdür',
      roleAdmin: 'Admin',
      slotLabel: 'Bölme',
      loginModeSignIn: 'Giriş',
      loginModeNewDevice: 'Täze enjam',
      username: 'Ulanyjy ady',
      password: 'Açar söz',
      remember7d: '7 gün ýatda sakla (saýlanmasa brauzer ýapylanda çykar)',
      trustDevice: 'Bu enjamy hemişelik Müdür enjamy et (indiki gezek kod soramaz)',
      loginPermanentHint: 'Berkidilen enjamlarda oturym hemişelikdir. Ilkinji gezek girýän täze admin enjamlary Müdür tassyklamasyna düşýär.',
      newDeviceIntro: 'Täze enjam hökmünde boş admin bölmesine arza ugradyň. Müdür tassyklandan soň bu enjam şol bölmä hemişelik berkidiler.',
      submitNewDeviceBtn: 'Müdür tassyklamasyna ugrat',
      loginBtn: 'Girmek',
      verifyBtn: 'Tassykla',
      resendBtn: 'Kody täzeden ugrat',
      backBtn: 'Yza',
      codeSentTo: '6 belgili kod şu salga ugradyldy:',
      approvalWaitingTitle: 'Müdür tassyklamasyna garaşylýar...',
      approvalWaitingDesc: 'Müdür öz panelinden «Tassykla» basan badyna bu ekran awtomatiki açylar.',
      approvalOrCode: 'Ýa-da e-poçtadaky 6 belgili kody giriziň',
      approvalEmailSentTo: '6 belgili kod hem ugradyldy:',
      approvalPanelOnlyNote: 'Müdür gönüden-göni panelden tassyklap biler.',
      approvalRejected: 'Giriş arzaňyz Müdür tarapyndan ret edildi.',
      approvalApprovedOk: 'Enjam tassyklandy we bölme berkidildi!',
      codePlaceholder: '000000',
      fileProtocolErr: 'Dolandyryş paneli diňe serwer üstünden işleýär (python server.py).',
      tabProducts: 'Önümler',
      tabSales: 'Aksiýa',
      tabSite: 'Saýt we Banner',
      tabSlots: 'Bölmeler (1+3)',
      tabAdmins: 'Adminler',
      tabAccount: 'Hasap',
      tabAudit: 'Hereket ýazgysy',
      telegram: 'Telegram salgysy (mys. https://t.me/... ýa-da @ady)',
      imo: 'IMO belgisi (hökmany däl)',
      email: 'E-poçta (hökmany däl)',
      showroomUnit: 'Dükan / Pawilýon belgisi («Aýdyň mekan» içinde)',
      deliveryNote: 'Eltip bermek we gurnama bellik',
      paymentNote: 'Töleg we şahsy sargyt bellik',
      weight: 'Agramy (mys. ~16 kg)',
      dropRange: 'Asgy beýikligi (mys. 75–135 sm)',
      galleryLabel: 'Goşmaça suratlar (otagdaky / gündizki)',
      addGalleryPhoto: '+ Goşmaça surat ýükle',
      ceilingType: 'Potolok gabat gelşi (TM / RU / EN)',
      controlLabel: 'Dolandyryş / Pult (TM / RU / EN)',
      warrantyLabel: 'Kepillik (TM / RU / EN)',
      addProduct: 'Täze önüm',
      panelBtn: 'Panel',
      signOut: 'Çykmak',
      close: 'Ýapmak',
      cancel: 'Goýbolsun',
      save: 'Ýatda sakla',
      saving: 'Ýatda saklanýar...',
      edit: 'Üýtget',
      del: 'Poz',
      searchPlaceholder: 'Ady ýa-da kod (SKU) boýunça gözle...',
      allCats: 'Ähli görnüşler',
      allStock: 'Ählisi',
      inStock: 'Stokda bar',
      outStock: 'Garaşylýar',
      noProducts: 'Önüm tapylmady.',
      catCrystal: 'Kristal Lýustra',
      catModern: 'Döwrebap LED',
      catDuplex: 'Dubleks / Belent',
      catSconce: 'Diwar üçin BRA çyralar',
      catSale: 'Aksiýa',
      onSale: 'Aksiýa (Arzanladyş)',
      saleTag: 'Aksiýa',
      oldPrice: 'Öňki bahasy (Aksiýa)',
      addSaleBtn: 'Aksiýa goş',
      saleCardAddBtn: '+ Aksiýa goş',
      saleModalTitle: 'Aksiýa goş (% saýla)',
      saleModalEditTitle: 'Aksiýa sazla (%)',
      salePctLabel: 'Arzanladyş göterimi (%)',
      saleBasePriceLabel: 'Adaty bahasy (Öňki)',
      saleNewPriceLabel: 'Aksiýa bahasy (Täze)',
      saleRoundLabel: 'Bahany tegelekle:',
      saleRoundExact: 'Takyk',
      salePreviewLabel: 'Steam görnüşli baha öňgörünişi',
      saleSavingsLabel: 'Müşderi tygşydy:',
      saleRemoveBtn: 'Aksiýany aýyr (Öňki bahany gaýtar)',
      saleRemoveShort: 'Aýyr',
      saleRemoveBulkBtn: 'Aksiýany aýyr',
      saleApplyBtn: 'Aksiýany tassykla',
      salePickHint: 'Aksiýa goşjak lýustralaryňyzy saýlaň we göterimini (%) belgiläň:',
      saleFilterNotSale: 'Aksiýada däller',
      saleFilterOnSale: 'Aksiýadakylar',
      saleSelectAll: 'Ählisini saýla',
      saleClearSel: 'Saýlawy arassala',
      saleSelectedWord: 'önüm saýlandy',
      saleNoActive: 'Häzirlikçe aksiýada önüm ýok. «+ Aksiýa goş» düwmesine basyp arzanladyş (%) goşuň.',
      saleClearAllBtn: 'Ähli aksiýalary aýyr',
      confirmClearAllSales: 'Ähli aksiýalary aýyryp, önümleriň öňki bahalaryny yzyna gaýtarmak isleýärsiňizmi?',
      saleAppliedOk: 'Aksiýa üstünlikli goşuldy!',
      saleRemovedOk: 'Aksiýa aýryldy we öňki baha gaýtaryldy.',
      saleBalancerTitle: 'Aksiýa % denkleme kontrolçysy',
      saleActiveSummary: 'işjeň aksiýa',
      saleMaxPctLabel: 'Iň uly:',
      editorAddTitle: 'Täze önüm goşmak',
      editorEditTitle: 'Önümi üýtgetmek',
      imageLabel: 'Önüm suraty *',
      uploadImage: 'Surat ýükle',
      modelLabel: '3D Model (.glb)',
      modelNone: '3D model ýok',
      modelBuilt1: 'Taýyn 3D #1 (Royal Kristal)',
      modelBuilt2: 'Taýyn 3D #2 (Aýna Ýelek)',
      modelBuilt4: 'Taýyn 3D #4 (Lotus Dubleks)',
      modelBuilt7: 'Taýyn 3D #7 (Grand Versailles)',
      modelBuilt8: 'Taýyn 3D #8 (Aura Halo Halka)',
      cat3d: '3D Modeller',
      uploadGlb: '.GLB ýükle',
      replaceGlb: '3D modeli çalyş (.GLB)',
      deleteGlb: '3D modeli poz',
      clearGlb: 'Aýyr',
      row3dReplace: '3D çalyş',
      row3dAdd: '+ 3D',
      row3dDelete: '3D poz',
      confirmDelete3d: 'Bu önümiň 3D modelini pozmak isleýärsiňizmi?',
      modelReplacedOk: '3D model üstünlikli täzelendi.',
      modelRemovedOk: '3D model üstünlikli pozuldy.',
      modelRestorePrev: 'Öňküsine gaýtar',
      sku: 'SKU / Kod',
      category: 'Kategoriýa *',
      price: 'Bahasy (mys. 16 800 TMT)',
      power: 'Kuwwat / LED',
      dimensions: 'Ölçegi (mys. Ø 80 × 75 sm)',
      area: 'Otag meýdany (mys. 30–45 m²)',
      featured: 'Saýlama (Featured)',
      containImg: 'Suraty kesmän görkez (contain)',
      aiTranslate: 'AI Terjime (TM → RU / EN)',
      aiTranslating: 'Terjime edilýär...',
      aiDisabledHint: 'Awtomat terjime üçin .env faýlynda GEMINI_API_KEY girizmeli.',
      nameTm: 'Ady (TM) *',
      nameRu: 'Ady (RU)',
      nameEn: 'Ady (EN)',
      matTm: 'Materialy (TM)',
      matRu: 'Materialy (RU)',
      matEn: 'Materialy (EN)',
      descTm: 'Düşündirişi (TM)',
      descRu: 'Düşündirişi (RU)',
      descEn: 'Düşündirişi (EN)',
      confirmDeleteTitle: 'Tassyklama',
      confirmDeleteProduct: 'Bu önümi hemişelik pozmak isleýärsiňizmi?',
      confirmDeleteAdmin: 'Bu admin hasabyny pozmak isleýärsiňizmi?',
      confirmFireSlot: 'Bu admini işden çykarmak isleýärsiňizmi? Oturymy we enjam baglanyşygy dessine ýapylar, bölme boşar. Goşan önümleri saklanar.',
      confirmFreezeSlot: 'Bu admini wagtlaýyn doňdurmak isleýärsiňizmi? Oturymy dessine ýapylar, ýöne bölme boşamaz.',
      confirmRejectRequest: 'Bu enjam arzasyny ret etmek isleýärsiňizmi?',
      confirmForceLogout: 'Bu adminiň ähli açyk oturymlaryny ýapmak isleýärsiňizmi?',
      confirmRemoveDevice: 'Bu enjamyň ynamyny aýyrmak isleýärsiňizmi?',
      siteContactTitle: 'Habarlaşmak we Salgy',
      phone: 'Telefon',
      whatsapp: 'WhatsApp belgisi (diňe sanlar, mys. 99363752949)',
      instagram: 'Instagram salgysy (hökmany däl)',
      address: 'Salgy',
      hours: 'Iş wagty',
      siteBannerTitle: 'Baş sahypa Banner ýazgylary (boş goýulsa öňküsi galar)',
      bannerBadge: 'Üstki bellik (Eyebrow)',
      bannerTitle: 'Baş sözbaşy (1-nji setir)',
      bannerAccent: 'Altyn sözbaşy (2-nji setir)',
      bannerDesc: 'Gysga düşündiriş',
      siteMediaTitle: 'Baş sahypa wideosy we salon suraty',
      heroVideo: 'Showroom wideosy (.mp4 / .webm)',
      uploadVideo: 'Wideo ýükle',
      heroPoster: 'Wideo öňsuraty (poster)',
      atelierImg: 'Salon suraty (Atelier)',
      resetDefault: 'Öňküsine gaýtar',
      directorCardTitle: 'Müdür Enjamy (Ýeke-täk ygtyýarly)',
      directorLockedBadge: 'Gulplanan Müdür enjamy',
      directorCliOnlyHint: 'Diňe bu enjam Müdür bolup biler. Başga enjam geçmek üçin serwer terminalynda: python manage.py reset-director-device',
      directorUnboundHint: 'Müdür enjamy heniz gulplanmady.',
      mailStatusLabel: 'E-poçta ulgamy',
      mailTestBtn: 'Test hat ugrat',
      mailTesting: 'Ugradylýar...',
      mailTestOk: 'Test haty üstünlikli ugradyldy! (Spam bukjasyny hem barlaň)',
      mailNotConfigured: 'E-poçta sazlanmady (RESEND_API_KEY / ADMIN_CODE_EMAIL)',
      adminSlotsTitle: '3 Admin Bölmesi (Her enjam 1 bölme tutýar)',
      slotEmpty: 'Boş',
      slotEmptyHint: 'Boş bölme — täze enjam arza ugradanda bu bölmä ýerleşip biler ýa-da şu ýerden admin goşup bilersiňiz.',
      slotAddBtn: '+ Bu bölmä admin goş',
      slotActive: 'Işjeň',
      slotFrozen: 'Doňduryldy',
      slotAwaitingDevice: 'Enjama garaşylýar',
      slotOnline: 'Onlaýn',
      slotOffline: 'Oflaýn',
      slotNoDevice: 'Enjam heniz birikdirilmedi',
      slotDeviceBound: 'Berkidilen enjam',
      freezeBtn: 'Doňdur',
      unfreezeBtn: 'Täzeden aç',
      fireBtn: 'Işden çykar',
      assignSlotTitle: 'Bölmä Admin goşmak',
      pendingTitle: 'Tassyklama garaşýan enjamlar',
      pendingNewDevice: 'Täze enjam arzasy',
      pendingBindExisting: 'Ilkinji enjam tassyklamasy',
      approveBtn: 'Tassykla',
      rejectBtn: 'Ret et',
      chooseSlotLabel: 'Bölme:',
      dockPendingBadge: 'tassyklama',
      pendingToast: 'Täze admin enjamy tassyklama garaşýar!',
      kickedFired: 'Işden çykaryldyňyz — giriş hukugyňyz Müdür tarapyndan hemişelik ýatyryldy.',
      kickedFrozen: 'Hasabyňyz Müdür tarapyndan wagtlaýyn doňduryldy.',
      adminsListTitle: 'Hasaplar',
      directorProtected: 'Terminaldan dolandyrylýar',
      active: 'Işjeň',
      inactive: 'Ýapyk',
      sessionsCount: 'oturym',
      lastLogin: 'Soňky giriş',
      lastSeen: 'Soňky işjeňlik',
      never: 'Entek girmedi',
      addAdminTitle: 'Täze Admin goşmak',
      displayName: 'Görünýän ady',
      newPassword: 'Açar söz (min 10 harp, harp + san)',
      createAdminBtn: 'Admin döret',
      limitReached: 'Maksimal admin sanyna ýetildi (3/3).',
      disableBtn: 'Doňdur',
      enableBtn: 'Aç',
      forceLogoutBtn: 'Oturymy ýap',
      resetPwBtn: 'Üýtget',
      editAdminTitle: 'Admini üýtgetmek',
      leaveEmptyPw: 'Täze açar söz (üýtgetmek islemeseňiz boş goýuň)',
      changePwTitle: 'Öz açar sözüňi üýtgetmek',
      currentPw: 'Häzirki açar söz',
      newPw: 'Täze açar söz',
      confirmPw: 'Täze açar söz (gaýtala)',
      changePwBtn: 'Açar sözi täzele',
      devicesTitle: 'Gulplanan Müdür Enjamy',
      mySlotTitle: 'Meniň Admin Bölmäm',
      thisDeviceTrusted: 'Bu enjam ýeke-täk gulplanan Müdür enjamy hökmünde berkidildi.',
      thisDeviceNotTrusted: 'Bu enjam heniz berkidilmedi. Berkitseňiz diňe bu enjam Müdür bolup galar.',
      trustNowBtn: 'Bu enjamy gulplanan Müdür enjamy et',
      thisDeviceTag: 'Şu enjam',
      noDevices: 'Berkidilen enjam ýok.',
      auditTitle: 'Soňky hereketler',
      loadMore: 'Has köp ýükle',
      noAudit: 'Ýazgy ýok.',
      savedOk: 'Üstünlikli ýatda saklandy.',
      firedOk: 'Admin işden çykaryldy we bölme boşadyldy.',
      frozenOk: 'Admin wagtlaýyn doňduryldy.',
      unfrozenOk: 'Admin hasaby täzeden açyldy.',
      approvedOk: 'Enjam tassyklandy!',
      rejectedOk: 'Arza ret edildi.',
      uploadedOk: 'Faýl ýüklendi.',
      translatedOk: 'RU we EN terjime taýýar.',
      pwChangedOk: 'Açar söz täzelendi.',
      signedOutOk: 'Ulgamdan çykdyňyz.',
      deviceTrustedOk: 'Bu enjam gulplanan Müdür enjamy edildi!',
      confirmDiscardChanges: 'Ýatda saklanmadyk üýtgeşmeler bar. Çyksaňyz ýazylan maglumatlar ýiter. Dowam etmelimi?',
      confirmDiscardBtn: 'Çyk (ýatda saklama)',
      confirmCancelApproval: 'Müdür tassyklamasyna garaşýan arzaňyzy ýatyryp çykmak isleýärsiňizmi?',
      uploading: 'Ýüklenýär...',
      uploadCancel: 'Ýatyrmak',
      browserDefault: 'Brauzer',
      maxMbPrefix: 'iň köp',
      roomsLabel: 'Gabat gelýän otaglar',
      roomLiving: 'Myhman otagy',
      roomDining: 'Nahar otagy',
      roomBedroom: 'Ýatylýan otag',
      roomDuplex: 'Dubleks / Basgançak',
      roomHallway: 'Girelge / Hol',
      extraSpecsTitle: 'Goşmaça tehniki maglumatlar (Potolok · Pult · Kepillik)',
      galleryMaxHint: 'iň köp 8 surat',
      auditFields: {
        sku: 'SKU', category: 'Kategoriýa', image: 'Surat', gallery: 'Galereýa',
        glbPath: '3D model', model3d: '3D model', price: 'Baha', old_price: 'Öňki baha',
        on_sale: 'Aksiýa', discount_percent: 'Arzanladyş %', power: 'Kuwwat',
        dimensions: 'Ölçeg', area: 'Meýdan', weight: 'Agram', drop_range: 'Asgy beýikligi',
        rooms: 'Otaglar', ceiling_type: 'Potolok', control: 'Dolandyryş', warranty: 'Kepillik',
        name: 'Ady', material: 'Material', desc: 'Düşündiriş', featured: 'Saýlama',
        contain: 'Surat görnüşi', in_stock: 'Stok', phone: 'Telefon', whatsapp: 'WhatsApp',
        instagram: 'Instagram', telegram: 'Telegram', imo: 'IMO', email: 'E-poçta',
        address: 'Salgy', showroom_unit: 'Pawilýon', hours: 'Iş wagty',
        delivery_note: 'Eltip bermek', payment_note: 'Töleg', hero_video: 'Wideo',
        hero_poster: 'Wideo öňsuraty', atelier_image: 'Salon suraty',
        banner_badge: 'Banner belligi', banner_title: 'Banner sözbaşy',
        banner_accent: 'Banner aksent', banner_desc: 'Banner düşündiriş',
        display_name: 'Görünýän at', password: 'Açar söz', is_active: 'Işjeňlik',
      },
      err: {
        invalid_credentials: 'Ulanyjy ady ýa-da açar söz nädogry.',
        invalid_code: 'Kod nädogry.',
        locked: 'Gaty köp ýalňyş synanyşyk! Garaşmaly wagt:',
        challenge_expired: 'Möhleti gutardy, täzeden synanyşyň.',
        request_not_found: 'Arza tapylmady ýa-da möhleti gutardy.',
        request_expired: 'Arzanyň möhleti gutardy.',
        request_rejected: 'Giriş arzaňyz Müdür tarapyndan ret edildi.',
        resend_wait: 'Täzeden ugratmak üçin garaşyň:',
        resend_limit: 'Kod ugratmak çägine ýetildi, täzeden başlaň.',
        mail_failed: 'E-poçta ugradylyp bilinmedi (RESEND_API_KEY / SMTP sazlamalaryny barlaň).',
        not_authenticated: 'Oturym ýapyldy, täzeden giriň.',
        director_only: 'Bu hereket diňe Müdür üçin.',
        director_device_locked: 'Müdür hasaby diňe gulplanan Müdür enjamyndan açylyp bilner!',
        director_device_cli_only: 'Müdür enjam gulpy diňe serwer terminalyndan (manage.py reset-director-device) aýrylyp bilner.',
        slot_device_locked: 'Bu admin bölmesi başga bir enjama berkidilen.',
        device_already_bound: 'Bu enjam eýýäm başga hasaba berkidilen. Bir enjam diňe bir bölmä baglanyp biler.',
        account_frozen: 'Hasabyňyz Müdür tarapyndan wagtlaýyn doňduryldy.',
        device_fired: 'Işden çykaryldyňyz — giriş hukugyňyz ýatyryldy.',
        slots_full: 'Ähli 3 admin bölmesi doly (3/3). Müdür bir bölmäni boşadýança täze enjam goşulyp bilinmez.',
        slot_occupied: 'Bu bölme eýýäm doly.',
        slot_empty: 'Bu bölme boş.',
        invalid_slot: 'Nädogry bölme belgisi.',
        display_name_required: 'Görünýän adyňyzy giriziň.',
        invalid_display_name: 'Görünýän atda < > { } ýaly rugsat berilmeýän belgiler bolmaly däl.',
        too_many_requests: 'Gaty köp isleg ugradyldy, biraz garaşyň.',
        password_too_short: 'Açar söz azyndan 10 belgili (boşluksyz 6+ belgi) bolmaly.',
        password_too_long: 'Açar söz gaty uzyn.',
        password_needs_letter_and_digit: 'Açar sözde azyndan 1 harp we 1 san bolmaly.',
        password_edge_spaces: 'Açar sözüň başynda ýa-da soňunda boşluk bolmaly däl.',
        password_invalid_chars: 'Açar sözde rugsat berilmeýän belgiler bar.',
        pw_mismatch: 'Açar sözler gabat gelmeýär.',
        wrong_current_password: 'Häzirki açar söz nädogry.',
        invalid_username: 'Ulanyjy ady 3-32 belgi (harp, san, . _ -) bolmaly.',
        username_taken: 'Bu ulanyjy ady eýýäm bar.',
        admin_limit: 'Admin sany doly (maksimal 3).',
        name_required: 'Önümiň adyny (TM) giriziň.',
        name_too_long: 'Önümiň ady iň köp 120 belgi bolup biler.',
        invalid_category: 'Nädogry kategoriýa saýlandy.',
        invalid_image: 'Dogry surat saýlaň ýa-da ýükläň.',
        invalid_model: 'Nädogry 3D model faýly ýa-da salgysy.',
        invalid_video: 'Nädogry wideo faýly (.mp4 ýa-da .webm bolmaly).',
        invalid_file_type: 'Bu faýl görnüşi goldanmaýar ýa-da faýl zeperlenen.',
        file_too_large: 'Faýl gaty uly.',
        unknown_upload_kind: 'Näbelli ýükleme görnüşi.',
        product_not_found: 'Önüm tapylmady (eýýäm pozulan bolmagy mümkin).',
        invalid_phone: 'Telefon belgisi nädogry.',
        invalid_whatsapp: 'WhatsApp belgisi diňe sanlardan ybarat bolmaly (8–15 san).',
        invalid_instagram: 'Instagram salgysy @ulanyjy ýa-da https://instagram.com/... görnüşinde bolmaly.',
        invalid_telegram: 'Telegram salgysy https://t.me/... ýa-da @ulanyjy görnüşinde bolmaly.',
        invalid_email: 'E-poçta salgysy nädogry.',
        translation_disabled: 'GEMINI_API_KEY girizilmedik.',
        translation_failed: 'Terjime şowsuz boldy.',
        invalid_translate_request: 'Terjime islegi nädogry.',
        invalid_discount_percent: 'Arzanladyş göterimi 1% – 95% aralygynda bolmaly.',
        no_products_selected: 'Azyndan 1 önüm saýlaň.',
        csrf: 'Howpsuzlyk barlagy geçmedi. Sahypany täzeläp gaýtadan synanyşyň.',
        conflict_modified: 'Bu maglumat başga bir enjamdan eýýäm üýtgedildi! Sanaw täzelendi, täzeden barlap ýatda saklaň.',
        timeout: 'Serwer jogap bermedi (wagt gutardy). Internetiňizi barlap gaýtadan synanyşyň.',
        offline: 'Internet baglanyşygy ýok. Baglanyşygy barlap gaýtadan synanyşyň.',
        upload_aborted: 'Ýükleme ýatyryldy.',
        gallery_limit: 'Galereýa iň köp 8 goşmaça surat goşup bolýar.',
        text_too_long: 'Girizilen tekst rugsat berlen çäkden uzyn.',
        validation_error: 'Käbir meýdanlar nädogry dolduryldy, barlap gaýtadan synanyşyň.',
        server_error: 'Serwerde garaşylmadyk näsazlyk ýüze çykdy.',
        network: 'Serwere baglanyp bolmady.',
      },
      attemptsLeft: 'Galan synanyşyk:',
      actions: {
        login: 'Ulgama girdi',
        login_failed: 'Şowsuz giriş synanyşygy',
        login_blocked_frozen: 'Doňdurylan hasap bilen giriş synanyşygy',
        director_login_blocked: 'Başga enjamdan Müdür girişi petiklendi',
        admin_login_blocked: 'Başga enjamdan admin bölmesine giriş petiklendi',
        logout: 'Ulgamdan çykdy',
        password_changed: 'Açar sözüni üýtgetdi',
        product_created: 'Önüm goşdy',
        product_updated: 'Önümi üýtgetdi',
        product_model3d_updated: '3D model goşdy',
        product_model3d_replaced: '3D modeli çalyşdy',
        product_model3d_removed: '3D modeli pozdy',
        mail_tested: 'E-poçta ulgamyny barlady',
        stock_changed: 'Stok ýagdaýyny üýtgetdi',
        sale_changed: 'Aksiýa ýagdaýyny üýtgetdi',
        sale_bulk_changed: 'Köpçülikleýin aksiýa täzeledi',
        product_deleted: 'Önümi pozdy',
        file_uploaded: 'Faýl ýükledi',
        settings_updated: 'Saýt sazlamalaryny üýtgetdi',
        admin_created: 'Bölmä täze admin goşdy',
        admin_updated: 'Admini üýtgetdi',
        admin_frozen: 'Admini wagtlaýyn doňdurdy',
        admin_unfrozen: 'Admini täzeden açdy',
        admin_fired: 'Admini işden çykardy (bölme boşadyldy)',
        admin_fired_cli: 'Admin işden çykaryldy (CLI)',
        admin_slot_bound: 'Admin enjamy bölmä berkidildi',
        admin_forced_logout: 'Admin oturymyny ýapdy',
        admin_deleted: 'Admini pozdy',
        device_request_created: 'Täze enjam tassyklama arzasy ugradyldy',
        device_request_approved: 'Müdür enjam arzasyny tassyklady',
        device_request_rejected: 'Müdür enjam arzasyny ret etdi',
        director_device_bound: 'Müdür enjamy gulplandy',
        director_device_reset_cli: 'Müdür enjam gulpy aýryldy (CLI)',
        device_trusted: 'Müdür enjamyny berkitdi',
        device_removed: 'Müdür enjamyny aýyrdy',
        director_created_cli: 'Müdür hasaby döredildi (CLI)',
        director_created_env: 'Müdür hasaby awtomatiki döredildi (ENV)',
        director_password_reset_cli: 'Müdür açar sözi täzelendi (CLI)',
        password_reset_cli: 'Açar söz täzelendi (CLI)',
      },
    },
    ru: {
      panelTitle: 'Панель управления',
      loginTitle: 'Вход в панель управления',
      codeTitle: 'Код подтверждения',
      approvalTitle: 'Одобрение Директора',
      roleDirector: 'Директор',
      roleAdmin: 'Админ',
      slotLabel: 'Слот',
      loginModeSignIn: 'Вход',
      loginModeNewDevice: 'Новое устройство',
      username: 'Логин',
      password: 'Пароль',
      remember7d: 'Запомнить на 7 дней (иначе выход при закрытии браузера)',
      trustDevice: 'Сделать это устройство постоянным устройством Директора (без кода в будущем)',
      loginPermanentHint: 'На привязанных устройствах сессия постоянная. Новые устройства админов отправляются на одобрение Директору.',
      newDeviceIntro: 'Отправьте заявку с этого устройства в свободный слот админа. После одобрения Директором устройство будет постоянно привязано к слоту.',
      submitNewDeviceBtn: 'Отправить на одобрение Директору',
      loginBtn: 'Войти',
      verifyBtn: 'Подтвердить',
      resendBtn: 'Отправить код снова',
      backBtn: 'Назад',
      codeSentTo: '6-значный код отправлен на:',
      approvalWaitingTitle: 'Ожидание одобрения Директора...',
      approvalWaitingDesc: 'Как только Директор нажмёт «Одобрить» в своей панели, вход выполнится автоматически.',
      approvalOrCode: 'Или введите 6-значный код из письма',
      approvalEmailSentTo: '6-значный код также отправлен на:',
      approvalPanelOnlyNote: 'Директор может одобрить заявку прямо в панели.',
      approvalRejected: 'Заявка отклонена Директором.',
      approvalApprovedOk: 'Устройство одобрено и привязано к слоту!',
      codePlaceholder: '000000',
      fileProtocolErr: 'Панель управления работает только через сервер (python server.py).',
      tabProducts: 'Товары',
      tabSales: 'Акции',
      tabSite: 'Сайт и Баннер',
      tabSlots: 'Слоты (1+3)',
      tabAdmins: 'Админы',
      tabAccount: 'Аккаунт',
      tabAudit: 'Журнал действий',
      telegram: 'Telegram (напр. https://t.me/... или @имя)',
      imo: 'Номер IMO (необязательно)',
      email: 'E-mail (необязательно)',
      showroomUnit: 'Павильон / номер магазина (в «Айдын мекан»)',
      deliveryNote: 'Текст о доставке и монтаже',
      paymentNote: 'Текст об оплате и спецзаказе',
      weight: 'Вес (напр. ~16 kg)',
      dropRange: 'Высота подвеса (напр. 75–135 sm)',
      galleryLabel: 'Доп. фото (в интерьере / днём)',
      addGalleryPhoto: '+ Добавить фото в галерею',
      ceilingType: 'Совместимость с потолками (TM / RU / EN)',
      controlLabel: 'Управление / пульт (TM / RU / EN)',
      warrantyLabel: 'Гарантия (TM / RU / EN)',
      addProduct: 'Новый товар',
      panelBtn: 'Панель',
      signOut: 'Выйти',
      close: 'Закрыть',
      cancel: 'Отмена',
      save: 'Сохранить',
      saving: 'Сохранение...',
      edit: 'Изменить',
      del: 'Удалить',
      searchPlaceholder: 'Поиск по названию или SKU...',
      allCats: 'Все категории',
      allStock: 'Все',
      inStock: 'В наличии',
      outStock: 'Под заказ',
      noProducts: 'Товары не найдены.',
      catCrystal: 'Хрустальная люстра',
      catModern: 'Современный LED',
      catDuplex: 'Дуплекс / Высокий',
      catSconce: 'Настенное бра',
      catSale: 'Акция',
      onSale: 'Акция (Скидка)',
      saleTag: 'Акция',
      oldPrice: 'Старая цена (Акция)',
      addSaleBtn: 'Добавить акцию',
      saleCardAddBtn: '+ В акцию',
      saleModalTitle: 'Добавить акцию (выбор %)',
      saleModalEditTitle: 'Настройка акции (%)',
      salePctLabel: 'Процент скидки (%)',
      saleBasePriceLabel: 'Обычная цена (Старая)',
      saleNewPriceLabel: 'Цена по акции (Новая)',
      saleRoundLabel: 'Округлять цену:',
      saleRoundExact: 'Точно',
      salePreviewLabel: 'Предпросмотр цены (стиль Steam)',
      saleSavingsLabel: 'Выгода клиента:',
      saleRemoveBtn: 'Убрать акцию (вернуть старую цену)',
      saleRemoveShort: 'Убрать',
      saleRemoveBulkBtn: 'Убрать из акции',
      saleApplyBtn: 'Применить акцию',
      salePickHint: 'Выберите люстры для акции и укажите процент скидки (%):',
      saleFilterNotSale: 'Без акции',
      saleFilterOnSale: 'В акции',
      saleSelectAll: 'Выбрать все',
      saleClearSel: 'Снять выбор',
      saleSelectedWord: 'товаров выбрано',
      saleNoActive: 'Сейчас нет акционных товаров. Нажмите «+ Добавить акцию», чтобы задать скидку (%).',
      saleClearAllBtn: 'Снять все акции',
      confirmClearAllSales: 'Снять все акции и вернуть прежние цены всем товарам?',
      saleAppliedOk: 'Акция успешно применена!',
      saleRemovedOk: 'Акция снята, прежняя цена восстановлена.',
      saleBalancerTitle: 'Балансировка цены и скидки (%)',
      saleActiveSummary: 'активных акций',
      saleMaxPctLabel: 'Макс.:',
      editorAddTitle: 'Добавить товар',
      editorEditTitle: 'Редактировать товар',
      imageLabel: 'Фотография товара *',
      uploadImage: 'Загрузить фото',
      modelLabel: '3D-модель (.glb)',
      modelNone: 'Без 3D-модели',
      modelBuilt1: 'Встроенная 3D #1 (Корона Роял)',
      modelBuilt2: 'Встроенная 3D #2 (Хрустальное Перо)',
      modelBuilt4: 'Встроенная 3D #4 (Лотос Дуплекс)',
      modelBuilt7: 'Встроенная 3D #7 (Гранд Версаль)',
      modelBuilt8: 'Встроенная 3D #8 (Кольцо Aura Halo)',
      cat3d: '3D Модели',
      uploadGlb: 'Загрузить .GLB',
      replaceGlb: 'Заменить 3D (.GLB)',
      deleteGlb: 'Удалить 3D-модель',
      clearGlb: 'Убрать',
      row3dReplace: 'Заменить 3D',
      row3dAdd: '+ 3D',
      row3dDelete: 'Удалить 3D',
      confirmDelete3d: 'Удалить 3D-модель этого товара?',
      modelReplacedOk: '3D-модель успешно обновлена.',
      modelRemovedOk: '3D-модель успешно удалена.',
      modelRestorePrev: 'Вернуть прежнюю',
      sku: 'Артикул (SKU)',
      category: 'Категория *',
      price: 'Цена (напр. 16 800 TMT)',
      power: 'Мощность / LED',
      dimensions: 'Размеры (напр. Ø 80 × 75 sm)',
      area: 'Площадь (напр. 30–45 m²)',
      featured: 'Избранный (Featured)',
      containImg: 'Показывать фото целиком (contain)',
      aiTranslate: 'AI Перевод (TM → RU / EN)',
      aiTranslating: 'Перевод...',
      aiDisabledHint: 'Для автоперевода укажите GEMINI_API_KEY в файле .env.',
      nameTm: 'Название (TM) *',
      nameRu: 'Название (RU)',
      nameEn: 'Название (EN)',
      matTm: 'Материал (TM)',
      matRu: 'Материал (RU)',
      matEn: 'Материал (EN)',
      descTm: 'Описание (TM)',
      descRu: 'Описание (RU)',
      descEn: 'Описание (EN)',
      confirmDeleteTitle: 'Подтверждение',
      confirmDeleteProduct: 'Удалить этот товар навсегда?',
      confirmDeleteAdmin: 'Удалить этого администратора?',
      confirmFireSlot: 'Уволить этого администратора? Сессия и привязка устройства будут немедленно удалены, слот освободится. Добавленные товары сохранятся.',
      confirmFreezeSlot: 'Временно заморозить этого администратора? Сессия завершится сразу, но слот останется за ним.',
      confirmRejectRequest: 'Отклонить заявку этого устройства?',
      confirmForceLogout: 'Завершить все активные сессии этого администратора?',
      confirmRemoveDevice: 'Удалить доверие к этому устройству?',
      siteContactTitle: 'Контакты и адрес',
      phone: 'Телефон',
      whatsapp: 'Номер WhatsApp (только цифры, напр. 99363752949)',
      instagram: 'Ссылка Instagram (необязательно)',
      address: 'Адрес',
      hours: 'Режим работы',
      siteBannerTitle: 'Тексты главного баннера (если пусто — используются стандартные)',
      bannerBadge: 'Надзаголовок (Eyebrow)',
      bannerTitle: 'Заголовок (1-я строка)',
      bannerAccent: 'Золотой акцент (2-я строка)',
      bannerDesc: 'Краткое описание',
      siteMediaTitle: 'Видео на главной и фото салона',
      heroVideo: 'Видео шоурума (.mp4 / .webm)',
      uploadVideo: 'Загрузить видео',
      heroPoster: 'Обложка видео (poster)',
      atelierImg: 'Фото салона (Atelier)',
      resetDefault: 'По умолчанию',
      directorCardTitle: 'Устройство Директора (Единственное)',
      directorLockedBadge: 'Закреплено за Директором',
      directorCliOnlyHint: 'Только это устройство может входить как Директор. Для смены устройства выполните на сервере: python manage.py reset-director-device',
      directorUnboundHint: 'Устройство Директора ещё не закреплено.',
      mailStatusLabel: 'Почта (2FA)',
      mailTestBtn: 'Тест почты',
      mailTesting: 'Отправка...',
      mailTestOk: 'Тестовое письмо отправлено! (Проверьте также папку Спам)',
      mailNotConfigured: 'Почта не настроена (RESEND_API_KEY / ADMIN_CODE_EMAIL)',
      adminSlotsTitle: '3 Слота Админов (Каждое устройство занимает 1 слот)',
      slotEmpty: 'Свободно',
      slotEmptyHint: 'Свободный слот — его займёт новое одобренное устройство, либо вы можете назначить админа прямо здесь.',
      slotAddBtn: '+ Добавить админа в слот',
      slotActive: 'Активен',
      slotFrozen: 'Заморожен',
      slotAwaitingDevice: 'Ожидает устройство',
      slotOnline: 'Онлайн',
      slotOffline: 'Офлайн',
      slotNoDevice: 'Устройство ещё не подключено',
      slotDeviceBound: 'Привязанное устройство',
      freezeBtn: 'Заморозить',
      unfreezeBtn: 'Разморозить',
      fireBtn: 'Уволить',
      assignSlotTitle: 'Добавить админа в слот',
      pendingTitle: 'Ожидают одобрения',
      pendingNewDevice: 'Заявка нового устройства',
      pendingBindExisting: 'Привязка первого устройства',
      approveBtn: 'Одобрить',
      rejectBtn: 'Отклонить',
      chooseSlotLabel: 'Слот:',
      dockPendingBadge: 'заявок',
      pendingToast: 'Новое устройство админа ожидает одобрения!',
      kickedFired: 'Вы уволены — доступ окончательно закрыт Директором.',
      kickedFrozen: 'Ваш аккаунт временно заморожен Директором.',
      adminsListTitle: 'Учётные записи',
      directorProtected: 'Управление через терминал',
      active: 'Активен',
      inactive: 'Отключён',
      sessionsCount: 'сессий',
      lastLogin: 'Последний вход',
      lastSeen: 'Последняя активность',
      never: 'Не входил',
      addAdminTitle: 'Добавить администратора',
      displayName: 'Отображаемое имя',
      newPassword: 'Пароль (мин. 10 симв., буква + цифра)',
      createAdminBtn: 'Создать админа',
      limitReached: 'Достигнут лимит администраторов (3/3).',
      disableBtn: 'Отключить',
      enableBtn: 'Включить',
      forceLogoutBtn: 'Сбросить сессии',
      resetPwBtn: 'Изменить',
      editAdminTitle: 'Редактировать админа',
      leaveEmptyPw: 'Новый пароль (оставьте пустым, если не меняете)',
      changePwTitle: 'Сменить свой пароль',
      currentPw: 'Текущий пароль',
      newPw: 'Новый пароль',
      confirmPw: 'Повторите новый пароль',
      changePwBtn: 'Обновить пароль',
      devicesTitle: 'Закреплённое устройство Директора',
      mySlotTitle: 'Мой слот администратора',
      thisDeviceTrusted: 'Это устройство закреплено как единственное устройство Директора.',
      thisDeviceNotTrusted: 'Это устройство ещё не закреплено. После привязки только оно сможет входить как Директор.',
      trustNowBtn: 'Закрепить это устройство за Директором',
      thisDeviceTag: 'Это устройство',
      noDevices: 'Нет закреплённого устройства.',
      auditTitle: 'Последние действия',
      loadMore: 'Загрузить ещё',
      noAudit: 'Записей нет.',
      savedOk: 'Сохранено.',
      firedOk: 'Админ уволен, слот освобождён.',
      frozenOk: 'Админ временно заморожен.',
      unfrozenOk: 'Доступ админа восстановлен.',
      approvedOk: 'Устройство одобрено!',
      rejectedOk: 'Заявка отклонена.',
      uploadedOk: 'Файл загружен.',
      translatedOk: 'Перевод RU и EN готов.',
      pwChangedOk: 'Пароль обновлён.',
      signedOutOk: 'Вы вышли из панели.',
      deviceTrustedOk: 'Устройство закреплено за Директором!',
      confirmDiscardChanges: 'Есть несохранённые изменения. Закрыть и потерять введённые данные?',
      confirmDiscardBtn: 'Закрыть без сохранения',
      confirmCancelApproval: 'Отменить заявку на одобрение Директором и выйти?',
      uploading: 'Загрузка...',
      uploadCancel: 'Отменить',
      browserDefault: 'Браузер',
      maxMbPrefix: 'макс.',
      roomsLabel: 'Подходящие комнаты',
      roomLiving: 'Гостиная',
      roomDining: 'Столовая',
      roomBedroom: 'Спальня',
      roomDuplex: 'Дуплекс / Лестница',
      roomHallway: 'Прихожая / Холл',
      extraSpecsTitle: 'Доп. характеристики (Потолок · Пульт · Гарантия)',
      galleryMaxHint: 'макс. 8 фото',
      auditFields: {
        sku: 'SKU', category: 'Категория', image: 'Фото', gallery: 'Галерея',
        glbPath: '3D-модель', model3d: '3D-модель', price: 'Цена', old_price: 'Старая цена',
        on_sale: 'Акция', discount_percent: 'Скидка %', power: 'Мощность',
        dimensions: 'Размеры', area: 'Площадь', weight: 'Вес', drop_range: 'Высота подвеса',
        rooms: 'Комнаты', ceiling_type: 'Потолок', control: 'Управление', warranty: 'Гарантия',
        name: 'Название', material: 'Материал', desc: 'Описание', featured: 'Избранный',
        contain: 'Отображение фото', in_stock: 'Наличие', phone: 'Телефон', whatsapp: 'WhatsApp',
        instagram: 'Instagram', telegram: 'Telegram', imo: 'IMO', email: 'E-mail',
        address: 'Адрес', showroom_unit: 'Павильон', hours: 'Режим работы',
        delivery_note: 'Доставка', payment_note: 'Оплата', hero_video: 'Видео',
        hero_poster: 'Обложка видео', atelier_image: 'Фото салона',
        banner_badge: 'Надзаголовок', banner_title: 'Заголовок',
        banner_accent: 'Акцент', banner_desc: 'Описание баннера',
        display_name: 'Имя', password: 'Пароль', is_active: 'Статус',
      },
      err: {
        invalid_credentials: 'Неверный логин или пароль.',
        invalid_code: 'Неверный код.',
        locked: 'Слишком много неверных попыток! Подождите:',
        challenge_expired: 'Срок действия истёк, попробуйте снова.',
        request_not_found: 'Заявка не найдена или истекла.',
        request_expired: 'Срок заявки истёк.',
        request_rejected: 'Заявка отклонена Директором.',
        resend_wait: 'Подождите перед повторной отправкой:',
        resend_limit: 'Превышен лимит отправки кода, начните заново.',
        mail_failed: 'Не удалось отправить письмо (проверьте RESEND_API_KEY / SMTP).',
        not_authenticated: 'Сессия завершена, войдите снова.',
        director_only: 'Доступно только Директору.',
        director_device_locked: 'Вход Директора разрешён только с закреплённого устройства!',
        director_device_cli_only: 'Сброс устройства Директора возможен только в терминале сервера (manage.py reset-director-device).',
        slot_device_locked: 'Этот слот уже привязан к другому устройству.',
        device_already_bound: 'Это устройство уже привязано к другому аккаунту. Одно устройство — один слот.',
        account_frozen: 'Ваш аккаунт временно заморожен Директором.',
        device_fired: 'Вы уволены — доступ закрыт.',
        slots_full: 'Все 3 слота админов заняты (3/3). Директор должен освободить слот.',
        slot_occupied: 'Этот слот уже занят.',
        slot_empty: 'Этот слот пуст.',
        invalid_slot: 'Некорректный номер слота.',
        display_name_required: 'Укажите отображаемое имя.',
        invalid_display_name: 'Отображаемое имя не должно содержать символы < > { }.',
        too_many_requests: 'Слишком много запросов, подождите немного.',
        password_too_short: 'Пароль должен быть не короче 10 символов (мин. 6 без пробелов).',
        password_too_long: 'Пароль слишком длинный.',
        password_needs_letter_and_digit: 'Пароль должен содержать хотя бы 1 букву и 1 цифру.',
        password_edge_spaces: 'Пароль не должен начинаться или заканчиваться пробелом.',
        password_invalid_chars: 'Пароль содержит недопустимые символы.',
        pw_mismatch: 'Пароли не совпадают.',
        wrong_current_password: 'Неверный текущий пароль.',
        invalid_username: 'Логин: 3–32 символа (буквы, цифры, . _ -).',
        username_taken: 'Такой логин уже занят.',
        admin_limit: 'Достигнут лимит админов (макс. 3).',
        name_required: 'Укажите название товара (TM).',
        name_too_long: 'Название товара — не более 120 символов.',
        invalid_category: 'Выбрана неверная категория.',
        invalid_image: 'Выберите или загрузите изображение.',
        invalid_model: 'Некорректный файл или путь 3D-модели.',
        invalid_video: 'Некорректное видео (.mp4 или .webm).',
        invalid_file_type: 'Неподдерживаемый или повреждённый файл.',
        file_too_large: 'Файл слишком большой.',
        unknown_upload_kind: 'Неизвестный тип загрузки.',
        product_not_found: 'Товар не найден (возможно, он уже удалён).',
        invalid_phone: 'Некорректный номер телефона.',
        invalid_whatsapp: 'WhatsApp должен содержать 8–15 цифр.',
        invalid_instagram: 'Укажите @имя или ссылку https://instagram.com/...',
        invalid_telegram: 'Ссылка Telegram должна начинаться с https://t.me/... или @имя.',
        invalid_email: 'Неверный адрес электронной почты.',
        translation_disabled: 'GEMINI_API_KEY не настроен.',
        translation_failed: 'Ошибка перевода.',
        invalid_translate_request: 'Некорректный запрос перевода.',
        invalid_discount_percent: 'Скидка должна быть от 1% до 95%.',
        no_products_selected: 'Выберите хотя бы 1 товар.',
        csrf: 'Ошибка проверки безопасности. Обновите страницу и повторите.',
        conflict_modified: 'Данные уже были изменены с другого устройства! Список обновлён — проверьте и сохраните снова.',
        timeout: 'Превышено время ожидания ответа сервера. Проверьте интернет.',
        offline: 'Нет подключения к интернету. Проверьте сеть и повторите.',
        upload_aborted: 'Загрузка отменена.',
        gallery_limit: 'В галерею можно добавить не более 8 доп. фото.',
        text_too_long: 'Введённый текст превышает допустимую длину.',
        validation_error: 'Проверьте корректность заполненных полей.',
        server_error: 'Внутренняя ошибка сервера.',
        network: 'Нет связи с сервером.',
      },
      attemptsLeft: 'Осталось попыток:',
      actions: {
        login: 'Вход в систему',
        login_failed: 'Неудачная попытка входа',
        login_blocked_frozen: 'Попытка входа в замороженный аккаунт',
        director_login_blocked: 'Заблокирован вход Директора с чужого устройства',
        admin_login_blocked: 'Заблокирован вход в слот с чужого устройства',
        logout: 'Выход из системы',
        password_changed: 'Смена пароля',
        product_created: 'Добавил товар',
        product_updated: 'Изменил товар',
        product_model3d_updated: 'Добавил 3D-модель',
        product_model3d_replaced: 'Заменил 3D-модель',
        product_model3d_removed: 'Удалил 3D-модель',
        mail_tested: 'Проверил отправку почты',
        stock_changed: 'Изменил наличие',
        sale_changed: 'Изменил статус акции',
        sale_bulk_changed: 'Массово обновил акции',
        product_deleted: 'Удалил товар',
        file_uploaded: 'Загрузил файл',
        settings_updated: 'Обновил настройки сайта',
        admin_created: 'Назначил админа в слот',
        admin_updated: 'Изменил админа',
        admin_frozen: 'Заморозил админа',
        admin_unfrozen: 'Разморозил админа',
        admin_fired: 'Уволил админа (слот освобождён)',
        admin_fired_cli: 'Уволил админа (CLI)',
        admin_slot_bound: 'Привязано устройство к слоту',
        admin_forced_logout: 'Завершил сессии админа',
        admin_deleted: 'Удалил админа',
        device_request_created: 'Подана заявка нового устройства',
        device_request_approved: 'Директор одобрил заявку устройства',
        device_request_rejected: 'Директор отклонил заявку устройства',
        director_device_bound: 'Устройство Директора закреплено',
        director_device_reset_cli: 'Сброс устройства Директора (CLI)',
        device_trusted: 'Закрепил устройство Директора',
        device_removed: 'Удалил устройство Директора',
        director_created_cli: 'Создан Директор (CLI)',
        director_created_env: 'Директор создан автоматически (ENV)',
        director_password_reset_cli: 'Сброс пароля Директора (CLI)',
        password_reset_cli: 'Сброс пароля (CLI)',
      },
    },
    en: {
      panelTitle: 'Admin Panel',
      loginTitle: 'Admin Sign In',
      codeTitle: 'Verification Code',
      approvalTitle: 'Director Approval',
      roleDirector: 'Director',
      roleAdmin: 'Admin',
      slotLabel: 'Slot',
      loginModeSignIn: 'Sign In',
      loginModeNewDevice: 'New Device',
      username: 'Username',
      password: 'Password',
      remember7d: 'Remember for 7 days (otherwise ends when browser closes)',
      trustDevice: 'Make this a permanent Director device (skip email code next time)',
      loginPermanentHint: 'Bound devices stay signed in permanently. First-time admin devices require Director approval.',
      newDeviceIntro: 'Apply from this device to claim an empty admin slot. Once approved by the Director, this device stays permanently bound to that slot.',
      submitNewDeviceBtn: 'Send for Director Approval',
      loginBtn: 'Sign In',
      verifyBtn: 'Verify',
      resendBtn: 'Resend code',
      backBtn: 'Back',
      codeSentTo: 'A 6-digit code was sent to:',
      approvalWaitingTitle: 'Waiting for Director approval...',
      approvalWaitingDesc: 'As soon as the Director clicks Approve in their panel, this screen will sign in automatically.',
      approvalOrCode: 'Or enter the 6-digit email code',
      approvalEmailSentTo: 'A 6-digit code was also sent to:',
      approvalPanelOnlyNote: 'The Director can approve directly from their panel.',
      approvalRejected: 'Your device request was rejected by the Director.',
      approvalApprovedOk: 'Device approved and bound to slot!',
      codePlaceholder: '000000',
      fileProtocolErr: 'Admin panel requires running the server (python server.py).',
      tabProducts: 'Products',
      tabSales: 'Sales',
      tabSite: 'Site & Banner',
      tabSlots: 'Slots (1+3)',
      tabAdmins: 'Admins',
      tabAccount: 'Account',
      tabAudit: 'Audit Log',
      telegram: 'Telegram URL or @username (optional)',
      imo: 'IMO phone/ID (optional)',
      email: 'Email (optional)',
      showroomUnit: 'Shop / Pavilion number inside «Aydyn Mekan»',
      deliveryNote: 'Delivery & Installation summary',
      paymentNote: 'Payment & Bespoke Order note',
      weight: 'Weight (e.g. ~16 kg)',
      dropRange: 'Drop Height Range (e.g. 75–135 sm)',
      galleryLabel: 'Extra Gallery Photos (installed / daylight)',
      addGalleryPhoto: '+ Upload Gallery Photo',
      ceilingType: 'Ceiling Compatibility (TM / RU / EN)',
      controlLabel: 'Control / Remote (TM / RU / EN)',
      warrantyLabel: 'Warranty (TM / RU / EN)',
      addProduct: 'New Product',
      panelBtn: 'Panel',
      signOut: 'Sign Out',
      close: 'Close',
      cancel: 'Cancel',
      save: 'Save',
      saving: 'Saving...',
      edit: 'Edit',
      del: 'Delete',
      searchPlaceholder: 'Search by name or SKU...',
      allCats: 'All categories',
      allStock: 'All',
      inStock: 'In Stock',
      outStock: 'Pre-order',
      noProducts: 'No products found.',
      catCrystal: 'Crystal Chandelier',
      catModern: 'Modern LED',
      catDuplex: 'Duplex / High',
      catSconce: 'Wall Sconce',
      catSale: 'Sale',
      onSale: 'On Sale (Promo)',
      saleTag: 'Sale',
      oldPrice: 'Old Price (Sale)',
      addSaleBtn: 'Add to Sale',
      saleCardAddBtn: '+ Add Sale',
      saleModalTitle: 'Add to Sale (Choose %)',
      saleModalEditTitle: 'Edit Sale Discount (%)',
      salePctLabel: 'Discount Percentage (%)',
      saleBasePriceLabel: 'Regular Price (Old)',
      saleNewPriceLabel: 'Sale Price (New)',
      saleRoundLabel: 'Round price:',
      saleRoundExact: 'Exact',
      salePreviewLabel: 'Steam-style Price Preview',
      saleSavingsLabel: 'Customer saves:',
      saleRemoveBtn: 'Remove Sale (Restore Old Price)',
      saleRemoveShort: 'Remove',
      saleRemoveBulkBtn: 'Remove Sale',
      saleApplyBtn: 'Apply Sale',
      salePickHint: 'Select chandeliers for promotion and set the discount percentage (%):',
      saleFilterNotSale: 'Not on sale',
      saleFilterOnSale: 'On sale',
      saleSelectAll: 'Select all',
      saleClearSel: 'Clear',
      saleSelectedWord: 'selected',
      saleNoActive: 'No items are currently on sale. Click "+ Add to Sale" to set a discount (%).',
      saleClearAllBtn: 'Remove All Sales',
      confirmClearAllSales: 'Remove all active sales and restore original prices?',
      saleAppliedOk: 'Sale applied successfully!',
      saleRemovedOk: 'Sale removed and original price restored.',
      saleBalancerTitle: 'Discount % Price Balancer',
      saleActiveSummary: 'active sales',
      saleMaxPctLabel: 'Up to:',
      editorAddTitle: 'Add Product',
      editorEditTitle: 'Edit Product',
      imageLabel: 'Product Photo *',
      uploadImage: 'Upload Photo',
      modelLabel: '3D Model (.glb)',
      modelNone: 'No 3D model',
      modelBuilt1: 'Built-in 3D #1 (Royal Crown)',
      modelBuilt2: 'Built-in 3D #2 (Feather Imperial)',
      modelBuilt4: 'Built-in 3D #4 (Duplex Lotus)',
      modelBuilt7: 'Built-in 3D #7 (Grand Versailles)',
      modelBuilt8: 'Built-in 3D #8 (Aura Halo Ring)',
      cat3d: '3D Models',
      uploadGlb: 'Upload .GLB',
      replaceGlb: 'Replace 3D (.GLB)',
      deleteGlb: 'Delete 3D Model',
      clearGlb: 'Remove',
      row3dReplace: 'Replace 3D',
      row3dAdd: '+ 3D',
      row3dDelete: 'Delete 3D',
      confirmDelete3d: 'Remove the 3D model from this product?',
      modelReplacedOk: '3D model updated successfully.',
      modelRemovedOk: '3D model removed successfully.',
      modelRestorePrev: 'Restore previous',
      sku: 'SKU',
      category: 'Category *',
      price: 'Price (e.g. 16 800 TMT)',
      power: 'Power / LED',
      dimensions: 'Dimensions (e.g. Ø 80 × 75 sm)',
      area: 'Room Area (e.g. 30–45 m²)',
      featured: 'Featured',
      containImg: 'Fit image without crop (contain)',
      aiTranslate: 'AI Translate (TM → RU / EN)',
      aiTranslating: 'Translating...',
      aiDisabledHint: 'Set GEMINI_API_KEY in .env to enable auto-translation.',
      nameTm: 'Name (TM) *',
      nameRu: 'Name (RU)',
      nameEn: 'Name (EN)',
      matTm: 'Material (TM)',
      matRu: 'Material (RU)',
      matEn: 'Material (EN)',
      descTm: 'Description (TM)',
      descRu: 'Description (RU)',
      descEn: 'Description (EN)',
      confirmDeleteTitle: 'Please Confirm',
      confirmDeleteProduct: 'Permanently delete this product?',
      confirmDeleteAdmin: 'Delete this admin account?',
      confirmFireSlot: 'Fire this admin? Their session and device link will be terminated immediately and the slot will become empty. Products they added will remain.',
      confirmFreezeSlot: 'Temporarily freeze this admin? Their session ends immediately, while keeping the slot reserved.',
      confirmRejectRequest: 'Reject this device request?',
      confirmForceLogout: 'End all active sessions for this admin?',
      confirmRemoveDevice: 'Remove trust from this device?',
      siteContactTitle: 'Contact & Address',
      phone: 'Phone',
      whatsapp: 'WhatsApp number (digits only, e.g. 99363752949)',
      instagram: 'Instagram URL (optional)',
      address: 'Address',
      hours: 'Working Hours',
      siteBannerTitle: 'Homepage Banner Texts (leave blank to use defaults)',
      bannerBadge: 'Eyebrow Badge',
      bannerTitle: 'Headline (Line 1)',
      bannerAccent: 'Gold Accent (Line 2)',
      bannerDesc: 'Short Description',
      siteMediaTitle: 'Homepage Video & Salon Photo',
      heroVideo: 'Showroom Video (.mp4 / .webm)',
      uploadVideo: 'Upload Video',
      heroPoster: 'Video Poster',
      atelierImg: 'Salon Photo (Atelier)',
      resetDefault: 'Reset Default',
      directorCardTitle: 'Director Device (Exclusive)',
      directorLockedBadge: 'Locked Director Device',
      directorCliOnlyHint: 'Only this device can access the Director account. To move to a new computer, run on server: python manage.py reset-director-device',
      directorUnboundHint: 'Director device is not locked yet.',
      mailStatusLabel: 'Email Delivery (2FA)',
      mailTestBtn: 'Send Test Email',
      mailTesting: 'Sending...',
      mailTestOk: 'Test email sent! (Also check your Spam folder)',
      mailNotConfigured: 'Email not configured (RESEND_API_KEY / ADMIN_CODE_EMAIL)',
      adminSlotsTitle: '3 Admin Slots (Each device holds 1 slot)',
      slotEmpty: 'Empty',
      slotEmptyHint: 'Empty slot — a new approved device can claim this slot, or you can pre-assign an admin here.',
      slotAddBtn: '+ Add Admin to Slot',
      slotActive: 'Active',
      slotFrozen: 'Frozen',
      slotAwaitingDevice: 'Awaiting Device',
      slotOnline: 'Online',
      slotOffline: 'Offline',
      slotNoDevice: 'No device linked yet',
      slotDeviceBound: 'Bound Device',
      freezeBtn: 'Freeze',
      unfreezeBtn: 'Unfreeze',
      fireBtn: 'Fire',
      assignSlotTitle: 'Add Admin to Slot',
      pendingTitle: 'Pending Device Approvals',
      pendingNewDevice: 'New Device Application',
      pendingBindExisting: 'First Device Confirmation',
      approveBtn: 'Approve',
      rejectBtn: 'Reject',
      chooseSlotLabel: 'Slot:',
      dockPendingBadge: 'pending',
      pendingToast: 'A new admin device is waiting for approval!',
      kickedFired: 'You have been fired — access was permanently revoked by the Director.',
      kickedFrozen: 'Your account has been temporarily frozen by the Director.',
      adminsListTitle: 'Accounts',
      directorProtected: 'Managed via CLI',
      active: 'Active',
      inactive: 'Disabled',
      sessionsCount: 'sessions',
      lastLogin: 'Last login',
      lastSeen: 'Last active',
      never: 'Never',
      addAdminTitle: 'Add Admin',
      displayName: 'Display Name',
      newPassword: 'Password (min 10 chars, letter + digit)',
      createAdminBtn: 'Create Admin',
      limitReached: 'Admin limit reached (3/3).',
      disableBtn: 'Disable',
      enableBtn: 'Enable',
      forceLogoutBtn: 'Kill Sessions',
      resetPwBtn: 'Edit',
      editAdminTitle: 'Edit Admin',
      leaveEmptyPw: 'New password (leave empty to keep current)',
      changePwTitle: 'Change Your Password',
      currentPw: 'Current Password',
      newPw: 'New Password',
      confirmPw: 'Confirm New Password',
      changePwBtn: 'Update Password',
      devicesTitle: 'Locked Director Device',
      mySlotTitle: 'My Admin Slot',
      thisDeviceTrusted: 'This browser is locked as the exclusive Director device.',
      thisDeviceNotTrusted: 'This device is not locked yet. Once locked, only this device can sign in as Director.',
      trustNowBtn: 'Lock this browser as Director device',
      thisDeviceTag: 'This device',
      noDevices: 'No locked device.',
      auditTitle: 'Recent Activity',
      loadMore: 'Load more',
      noAudit: 'No records yet.',
      savedOk: 'Saved successfully.',
      firedOk: 'Admin fired and slot freed.',
      frozenOk: 'Admin temporarily frozen.',
      unfrozenOk: 'Admin access restored.',
      approvedOk: 'Device approved!',
      rejectedOk: 'Request rejected.',
      uploadedOk: 'File uploaded.',
      translatedOk: 'RU & EN translations ready.',
      pwChangedOk: 'Password updated.',
      signedOutOk: 'Signed out.',
      deviceTrustedOk: 'This device is now the locked Director device!',
      confirmDiscardChanges: 'You have unsaved changes. Close and discard them?',
      confirmDiscardBtn: 'Discard & Close',
      confirmCancelApproval: 'Cancel the pending Director approval request and close?',
      uploading: 'Uploading...',
      uploadCancel: 'Cancel',
      browserDefault: 'Browser',
      maxMbPrefix: 'max',
      roomsLabel: 'Suitable Rooms',
      roomLiving: 'Living Room',
      roomDining: 'Dining Room',
      roomBedroom: 'Bedroom',
      roomDuplex: 'Duplex / Staircase',
      roomHallway: 'Hallway / Foyer',
      extraSpecsTitle: 'Extra Specs (Ceiling · Control · Warranty)',
      galleryMaxHint: 'max 8 photos',
      auditFields: {
        sku: 'SKU', category: 'Category', image: 'Photo', gallery: 'Gallery',
        glbPath: '3D Model', model3d: '3D Model', price: 'Price', old_price: 'Old Price',
        on_sale: 'Sale', discount_percent: 'Discount %', power: 'Power',
        dimensions: 'Dimensions', area: 'Room Area', weight: 'Weight', drop_range: 'Drop Range',
        rooms: 'Rooms', ceiling_type: 'Ceiling', control: 'Control', warranty: 'Warranty',
        name: 'Name', material: 'Material', desc: 'Description', featured: 'Featured',
        contain: 'Image Fit', in_stock: 'Stock', phone: 'Phone', whatsapp: 'WhatsApp',
        instagram: 'Instagram', telegram: 'Telegram', imo: 'IMO', email: 'Email',
        address: 'Address', showroom_unit: 'Pavilion', hours: 'Hours',
        delivery_note: 'Delivery', payment_note: 'Payment', hero_video: 'Video',
        hero_poster: 'Video Poster', atelier_image: 'Salon Photo',
        banner_badge: 'Banner Badge', banner_title: 'Banner Title',
        banner_accent: 'Banner Accent', banner_desc: 'Banner Description',
        display_name: 'Display Name', password: 'Password', is_active: 'Status',
      },
      err: {
        invalid_credentials: 'Invalid username or password.',
        invalid_code: 'Incorrect code.',
        locked: 'Too many failed attempts! Try again in:',
        challenge_expired: 'Code or request expired, please try again.',
        request_not_found: 'Request not found or expired.',
        request_expired: 'Request expired.',
        request_rejected: 'Your device request was rejected by the Director.',
        resend_wait: 'Please wait before resending:',
        resend_limit: 'Resend limit reached, please start over.',
        mail_failed: 'Could not send email (check RESEND_API_KEY / SMTP settings).',
        not_authenticated: 'Session ended, please sign in again.',
        director_only: 'Director access required.',
        director_device_locked: 'Director login is only allowed from the locked Director device!',
        director_device_cli_only: 'Director device lock can only be reset from server terminal (manage.py reset-director-device).',
        slot_device_locked: 'This admin slot is already locked to another device.',
        device_already_bound: 'This device is already bound to another account. One device per slot.',
        account_frozen: 'Your account is temporarily frozen by the Director.',
        device_fired: 'You have been fired — access revoked.',
        slots_full: 'All 3 admin slots are occupied (3/3). Director must free a slot first.',
        slot_occupied: 'This slot is already occupied.',
        slot_empty: 'This slot is empty.',
        invalid_slot: 'Invalid slot number.',
        display_name_required: 'Display name is required.',
        invalid_display_name: 'Display name must not contain < > { } characters.',
        too_many_requests: 'Too many requests, please wait.',
        password_too_short: 'Password must be at least 10 characters (min 6 non-space).',
        password_too_long: 'Password is too long.',
        password_needs_letter_and_digit: 'Password needs at least 1 letter and 1 digit.',
        password_edge_spaces: 'Password cannot start or end with spaces.',
        password_invalid_chars: 'Password contains invalid control characters.',
        pw_mismatch: 'Passwords do not match.',
        wrong_current_password: 'Current password is incorrect.',
        invalid_username: 'Username: 3–32 chars (letters, digits, . _ -).',
        username_taken: 'Username is already taken.',
        admin_limit: 'Maximum admins reached (3).',
        name_required: 'Product name (TM) is required.',
        name_too_long: 'Product name must be at most 120 characters.',
        invalid_category: 'Invalid category selected.',
        invalid_image: 'Please upload or select an image.',
        invalid_model: 'Invalid 3D model file or path.',
        invalid_video: 'Invalid video file (.mp4 or .webm required).',
        invalid_file_type: 'Unsupported or corrupted file format.',
        file_too_large: 'File is too large.',
        unknown_upload_kind: 'Unknown upload type.',
        product_not_found: 'Product not found (it may have been deleted).',
        invalid_phone: 'Invalid phone number.',
        invalid_whatsapp: 'WhatsApp must be 8–15 digits.',
        invalid_instagram: 'Instagram must be @username or https://instagram.com/...',
        invalid_telegram: 'Telegram must be https://t.me/... or @username.',
        invalid_email: 'Invalid email address.',
        translation_disabled: 'GEMINI_API_KEY is not configured.',
        translation_failed: 'Translation failed.',
        invalid_translate_request: 'Invalid translation request.',
        invalid_discount_percent: 'Discount must be between 1% and 95%.',
        no_products_selected: 'Select at least 1 product.',
        csrf: 'Security check failed. Refresh the page and try again.',
        conflict_modified: 'This record was already updated from another device! Refreshed — please review and save again.',
        timeout: 'Server timed out. Check your connection and try again.',
        offline: 'No internet connection. Check your network and try again.',
        upload_aborted: 'Upload cancelled.',
        gallery_limit: 'You can add up to 8 extra gallery photos.',
        text_too_long: 'Entered text exceeds the maximum allowed length.',
        validation_error: 'Some fields are invalid. Please check your input.',
        server_error: 'Unexpected server error occurred.',
        network: 'Could not connect to server.',
      },
      attemptsLeft: 'Attempts left:',
      actions: {
        login: 'Signed in',
        login_failed: 'Failed sign-in attempt',
        login_blocked_frozen: 'Blocked frozen account login',
        director_login_blocked: 'Blocked Director login from unrecognized device',
        admin_login_blocked: 'Blocked slot login from unrecognized device',
        logout: 'Signed out',
        password_changed: 'Changed password',
        product_created: 'Created product',
        product_updated: 'Updated product',
        product_model3d_updated: 'Added 3D model',
        product_model3d_replaced: 'Replaced 3D model',
        product_model3d_removed: 'Removed 3D model',
        mail_tested: 'Tested email delivery',
        stock_changed: 'Toggled stock',
        sale_changed: 'Toggled sale status',
        sale_bulk_changed: 'Updated bulk sale discounts',
        product_deleted: 'Deleted product',
        file_uploaded: 'Uploaded file',
        settings_updated: 'Updated site settings',
        admin_created: 'Assigned admin to slot',
        admin_updated: 'Updated admin',
        admin_frozen: 'Froze admin temporarily',
        admin_unfrozen: 'Unfroze admin',
        admin_fired: 'Fired admin (slot freed)',
        admin_fired_cli: 'Fired admin (CLI)',
        admin_slot_bound: 'Bound admin device to slot',
        admin_forced_logout: 'Ended admin sessions',
        admin_deleted: 'Deleted admin',
        device_request_created: 'Submitted new device request',
        device_request_approved: 'Director approved device request',
        device_request_rejected: 'Director rejected device request',
        director_device_bound: 'Locked Director device',
        director_device_reset_cli: 'Reset Director device lock (CLI)',
        device_trusted: 'Pinned Director device',
        device_removed: 'Removed Director device',
        director_created_cli: 'Director created (CLI)',
        director_created_env: 'Director auto-created (ENV)',
        director_password_reset_cli: 'Director password reset (CLI)',
        password_reset_cli: 'Password reset (CLI)',
      },
    },
  };

  const state = {
    lang: 'tm',
    user: null,
    trustedDevice: false,
    pendingRequestsCount: 0,
    features: { translate: false, max_admins: 3, admin_count: 0, limits: { image_mb: 8, model_mb: 50, video_mb: 150 } },
    activeTab: 'products',
    products: [],
    productFilter: { q: '', cat: 'all', stock: 'all' },
    settings: null,
    settingsVersion: null,
    slotsData: null,
    slotsSignature: '',
    pendingSlotChoices: {},
    users: [],
    devices: [],
    audit: [],
    auditHasMore: false,
    loginMode: 'signin', // 'signin' | 'new_device'
    loginStep: 'creds',  // 'creds' | 'code' | 'approval'
    challenge: null,
    pendingReq: null,    // { request_id, poll_token, kind, target_slot, email_sent, sent_to }
    sentTo: '',
    resendUntil: 0,
    lockUntil: 0,
    timerId: null,
    approvalPollId: null,
    livePollId: null,
    openModal: null, // 'login' | 'dashboard'
    editorProduct: null, // null = closed, {} = new, product = edit
    editorDirty: false,
    siteDirty: false,
    pendingEditorUploads: [],
    pendingSiteUploads: [],
    draftFields: {},
    saleModal: null, // null = closed, { mode, productId, selectedIds, percent, ... }
    assignSlotNumber: null,
    editSlotData: null,
    confirmData: null,
  };

  const inFlight = new Set();
  const activeUploads = new Set();

  async function runOnce(key, btn, fn) {
    if (inFlight.has(key)) return;
    inFlight.add(key);
    const wasDisabled = btn ? btn.disabled : false;
    if (btn) btn.disabled = true;
    try {
      return await fn();
    } finally {
      inFlight.delete(key);
      if (btn && btn.isConnected && !wasDisabled) btn.disabled = false;
    }
  }

  function abortActiveUploads() {
    Array.from(activeUploads).forEach((entry) => {
      try { entry.cancel(); } catch {}
    });
    activeUploads.clear();
  }

  function discardPendingUploads(urls) {
    const list = Array.from(new Set((urls || []).filter((u) => typeof u === 'string' && u.startsWith('/uploads/'))));
    if (!list.length || !state.user) return;
    api('/api/admin/uploads/discard', { method: 'POST', json: { urls: list } }).catch(() => {});
  }

  let rootEl = null;
  let dockEl = null;

  /* ========================================================================
     YARDIMCILAR
     ======================================================================== */
  function L() {
    return I18N[state.lang] || I18N.tm;
  }

  function esc(val) {
    return String(val == null ? '' : val)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function parsePriceNum(raw) {
    const digits = String(raw == null ? '' : raw).replace(/[^\d]/g, '');
    return digits ? parseInt(digits, 10) : 0;
  }

  function extractPriceSuffix(raw) {
    const m = String(raw || '').trim().match(/([A-Za-z$€₽£]+)\s*$/);
    return m ? m[1] : 'TMT';
  }

  function formatPriceVal(num, suffix) {
    const n = Math.max(0, Math.round(Number(num) || 0));
    const grouped = String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
    return `${grouped} ${suffix || 'TMT'}`.trim();
  }

  function computeDiscountedNum(baseNum, pct, roundStep) {
    const b = Math.max(0, Math.round(Number(baseNum) || 0));
    if (b <= 1) return b;
    const p = Math.max(1, Math.min(95, Math.round(Number(pct) || 1)));
    const raw = Math.round((b * (100 - p)) / 100);
    let res = raw;
    const step = Number(roundStep) || 0;
    if (step > 1) {
      const stepped = Math.round(raw / step) * step;
      if (stepped >= 1 && stepped < b) res = stepped;
    }
    return Math.max(1, Math.min(b - 1, res));
  }

  function getProductDiscountPct(p) {
    if (!p || !p.on_sale) return 0;
    const oldN = parsePriceNum(p.old_price);
    const curN = parsePriceNum(p.price);
    if (oldN > curN && curN > 0) {
      const pct = Math.round(((oldN - curN) / oldN) * 100);
      if (pct >= 1 && pct <= 95) return pct;
    }
    const stored = Math.round(Number(p.discount_percent) || 0);
    return stored >= 1 && stored <= 95 ? stored : 0;
  }

  function getAllKnownProducts() {
    if (Array.isArray(state.products) && state.products.length) return state.products;
    const app = getApp();
    if (app && typeof app.getProducts === 'function') return app.getProducts() || [];
    return [];
  }

  function getApp() {
    return window.YAGTY_APP || null;
  }

  function toast(msg, type) {
    const app = getApp();
    if (app && typeof app.showToast === 'function') {
      app.showToast(msg, type);
    }
  }

  function syncLangFromSite() {
    const app = getApp();
    let lang = (app && typeof app.getLang === 'function' && app.getLang()) || '';
    if (!lang) {
      try {
        lang = localStorage.getItem('yagty_saher_lang') || 'tm';
      } catch {
        lang = 'tm';
      }
    }
    state.lang = I18N[lang] ? lang : 'tm';
  }

  function switchSiteLang(lang) {
    if (!I18N[lang]) return;
    state.lang = lang;
    document.documentElement.lang = lang === 'tm' ? 'tk' : lang === 'ru' ? 'ru' : 'en';
    const app = getApp();
    if (app && typeof app.setLang === 'function') {
      app.setLang(lang, { persist: true });
      rerenderAll();
      return;
    }
    const siteBtn = document.querySelector(`.lang-btn[data-lang="${lang}"]`);
    if (siteBtn) {
      siteBtn.click();
      rerenderAll();
    } else {
      rerenderAll();
    }
  }

  function formatSeconds(sec) {
    sec = Math.max(0, Math.ceil(sec));
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return m > 0 ? `${m}:${String(s).padStart(2, '0')}` : `${s}s`;
  }

  function formatDate(ts) {
    if (!ts) return L().never;
    try {
      const d = new Date(ts * 1000);
      const pad = (n) => String(n).padStart(2, '0');
      return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
    } catch {
      return '';
    }
  }

  function errMsg(err) {
    const t = L();
    if (!err) return t.err.network;
    const code = err.error || err.code || '';
    let base = t.err[code] || err.message || t.err.network;
    if (code === 'locked' && err.retry_after) {
      base = `${base} ${formatSeconds(err.retry_after)}`;
    } else if (code === 'resend_wait' && err.retry_after) {
      base = `${base} ${formatSeconds(err.retry_after)}`;
    } else if ((code === 'invalid_credentials' || code === 'invalid_code') && typeof err.attempts_left === 'number') {
      base = `${base} (${t.attemptsLeft} ${err.attempts_left})`;
    } else if (code === 'file_too_large' && err.max_mb) {
      base = `${base} (${t.maxMbPrefix} ${err.max_mb} MB)`;
    } else if (code === 'text_too_long' && err.max) {
      base = `${base} (${t.maxMbPrefix} ${err.max})`;
    } else if (code === 'conflict_modified' && err.updated_by) {
      base = `${base} (@${err.updated_by})`;
    }
    return base;
  }

  function parseErrorPayload(data, status) {
    const detail = data && data.detail;
    if (Array.isArray(detail) && detail.length > 0) {
      const first = detail[0] || {};
      const errType = String(first.type || '');
      const loc = Array.isArray(first.loc) ? first.loc.map(String) : [];
      const field = loc[loc.length - 1] || '';
      const maxLim = first.ctx && (first.ctx.max_length || first.ctx.le);
      if (loc.includes('gallery') && errType.includes('too_long')) {
        return { error: 'gallery_limit', status };
      }
      if (errType.includes('string_too_long')) {
        return { error: 'text_too_long', field, max: maxLim, status };
      }
      if (errType.includes('string_too_short') && loc.includes('password')) {
        return { error: 'password_too_short', status };
      }
      return { error: 'validation_error', field, status };
    }
    if (detail && typeof detail === 'object') {
      return Object.assign({}, detail, { status });
    }
    if (typeof detail === 'string' && detail) {
      return { error: detail, status };
    }
    if (status >= 500) {
      return { error: 'server_error', status };
    }
    return { error: 'network', status };
  }

  async function api(path, opts) {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      throw { error: 'offline' };
    }
    const rawOpts = opts || {};
    const timeoutMs = rawOpts.timeoutMs || (path.includes('/translate') ? 45000 : 20000);
    const options = Object.assign({ method: 'GET', credentials: 'same-origin' }, rawOpts);
    delete options.timeoutMs;
    options.headers = Object.assign({}, options.headers || {});
    if (options.method !== 'GET' && options.method !== 'HEAD') {
      options.headers['X-YS-Request'] = '1';
    }
    if (options.json !== undefined) {
      options.headers['Content-Type'] = 'application/json';
      options.body = JSON.stringify(options.json);
      delete options.json;
    }
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    if (controller && !options.signal) {
      options.signal = controller.signal;
    }
    const timer = controller ? window.setTimeout(() => controller.abort(), timeoutMs) : null;
    let res;
    try {
      res = await fetch(path, options);
    } catch (fetchErr) {
      if (fetchErr && fetchErr.name === 'AbortError') {
        throw { error: 'timeout' };
      }
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        throw { error: 'offline' };
      }
      throw { error: 'network' };
    } finally {
      if (timer) clearTimeout(timer);
    }
    let data = null;
    try {
      data = await res.json();
    } catch {
      data = null;
    }
    if (!res.ok) {
      const payload = parseErrorPayload(data, res.status);
      const authFreePaths = [
        '/api/admin/login',
        '/api/admin/verify',
        '/api/admin/request-slot',
        '/api/admin/request-status',
        '/api/admin/verify-request',
        '/api/admin/resend-request',
        '/api/admin/cancel-request',
      ];
      if (res.status === 401 && !authFreePaths.includes(path)) {
        const reason = payload.error === 'device_fired' ? 'fired' : payload.error === 'account_frozen' ? 'frozen' : null;
        handleSessionLost(reason);
      }
      throw payload;
    }
    return data;
  }

  function uploadFile(kind, file, opts) {
    const cfg = opts || {};
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return Promise.reject({ error: 'offline' });
    }
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      const fd = new FormData();
      fd.append('file', file);
      const url = `/api/admin/upload/${encodeURIComponent(kind)}`;
      let settled = false;
      let stallTimer = null;
      const stallMs = cfg.stallMs || 30000;

      const finish = (isErr, val) => {
        if (settled) return;
        settled = true;
        if (stallTimer) clearTimeout(stallTimer);
        window.removeEventListener('offline', onOffline);
        activeUploads.delete(entry);
        if (isErr) reject(val);
        else resolve(val);
      };

      const resetStall = () => {
        if (stallTimer) clearTimeout(stallTimer);
        stallTimer = window.setTimeout(() => {
          try { xhr.abort(); } catch {}
          finish(true, { error: 'timeout' });
        }, stallMs);
      };

      const onOffline = () => {
        try { xhr.abort(); } catch {}
        finish(true, { error: 'offline' });
      };

      const cancel = () => {
        try { xhr.abort(); } catch {}
        finish(true, { error: 'upload_aborted' });
      };

      const entry = { xhr, cancel };
      activeUploads.add(entry);
      if (typeof cfg.onCancelReady === 'function') cfg.onCancelReady(cancel);

      window.addEventListener('offline', onOffline);
      xhr.open('POST', url, true);
      xhr.withCredentials = true;
      xhr.setRequestHeader('X-YS-Request', '1');

      xhr.upload.onprogress = (ev) => {
        resetStall();
        if (typeof cfg.onProgress === 'function' && ev.lengthComputable && ev.total > 0) {
          cfg.onProgress(Math.min(99, Math.round((ev.loaded / ev.total) * 100)));
        }
      };

      xhr.onload = () => {
        let data = null;
        try {
          data = JSON.parse(xhr.responseText || 'null');
        } catch {
          data = null;
        }
        if (xhr.status >= 200 && xhr.status < 300) {
          if (typeof cfg.onProgress === 'function') cfg.onProgress(100);
          finish(false, data);
        } else {
          const payload = parseErrorPayload(data, xhr.status);
          if (xhr.status === 401) {
            const reason = payload.error === 'device_fired' ? 'fired' : payload.error === 'account_frozen' ? 'frozen' : null;
            handleSessionLost(reason);
          }
          finish(true, payload);
        }
      };

      xhr.onerror = () => {
        finish(true, { error: (typeof navigator !== 'undefined' && navigator.onLine === false) ? 'offline' : 'network' });
      };
      xhr.onabort = () => {
        finish(true, { error: 'upload_aborted' });
      };

      resetStall();
      xhr.send(fd);
    });
  }

  /* ========================================================================
     OTURUM, CANLI SENKRONİZASYON VE DOCK YÖNETİMİ
     ======================================================================== */
  function isDirector() {
    return Boolean(state.user && state.user.role === 'director');
  }

  function applyBodyClasses() {
    document.body.classList.toggle('is-admin', Boolean(state.user));
    document.body.classList.toggle('is-director', isDirector());
    renderDock();
  }

  function stopLivePolling() {
    if (state.livePollId) {
      clearInterval(state.livePollId);
      state.livePollId = null;
    }
  }

  function stopApprovalPolling() {
    if (state.approvalPollId) {
      clearInterval(state.approvalPollId);
      state.approvalPollId = null;
    }
  }

  function cancelPendingRequest() {
    const req = state.pendingReq;
    stopApprovalPolling();
    state.pendingReq = null;
    if (req && req.request_id && req.poll_token) {
      api('/api/admin/cancel-request', {
        method: 'POST',
        json: { request_id: req.request_id, poll_token: req.poll_token },
      }).catch(() => {});
    }
  }

  function handleSessionLost(reason) {
    const wasLoggedIn = Boolean(state.user);
    stopLivePolling();
    abortActiveUploads();
    state.user = null;
    state.trustedDevice = false;
    state.pendingRequestsCount = 0;
    state.slotsData = null;
    state.slotsSignature = '';
    state.openModal = null;
    state.editorProduct = null;
    state.editorDirty = false;
    state.siteDirty = false;
    state.pendingEditorUploads = [];
    state.pendingSiteUploads = [];
    state.saleModal = null;
    state.assignSlotNumber = null;
    state.editSlotData = null;
    state.confirmData = null;
    applyBodyClasses();
    rerenderAll();
    if (wasLoggedIn || reason === 'fired' || reason === 'frozen') {
      if (reason === 'fired') toast(L().kickedFired, 'error');
      else if (reason === 'frozen') toast(L().kickedFrozen, 'error');
      else if (wasLoggedIn) toast(L().err.not_authenticated, 'error');
    }
  }

  async function pollLiveOnce() {
    if (!state.user || document.hidden) return;
    if (isDirector()) {
      try {
        const sum = await api('/api/admin/slots/summary');
        const nextCount = Number(sum?.pending_count || 0);
        const prevCount = state.pendingRequestsCount;
        state.pendingRequestsCount = nextCount;
        if (nextCount > prevCount) {
          toast(L().pendingToast, 'info');
        }
        renderDock();
        const activeEl = document.activeElement;
        const userInteractingInPanel = Boolean(
          rootEl &&
          activeEl &&
          rootEl.contains(activeEl) &&
          activeEl.matches('input, select, textarea')
        );
        if (
          state.openModal === 'dashboard' &&
          state.activeTab === 'slots' &&
          !state.assignSlotNumber &&
          !state.editSlotData &&
          !state.confirmData &&
          !userInteractingInPanel
        ) {
          const res = await api('/api/admin/slots');
          const sig = JSON.stringify(res);
          state.slotsData = res;
          state.pendingRequestsCount = (res.pending_requests || []).length;
          if (sig !== state.slotsSignature) {
            state.slotsSignature = sig;
            rerenderAll();
          }
        } else if (state.openModal === 'dashboard' && nextCount !== prevCount) {
          const pill = document.getElementById('ysAdmSlotsTabPill');
          if (pill) {
            pill.textContent = String(nextCount);
            pill.hidden = nextCount <= 0;
          }
        }
      } catch {
        // ignore transient poll errors
      }
    } else {
      // Admin cihazı: canlı çevrimiçi durumu bildirir ve Dondurma / İşten Çıkarma anında oturumu keser
      try {
        const data = await api('/api/admin/session');
        if (!data || !data.authenticated) {
          handleSessionLost(data?.reason || null);
        }
      } catch {
        // ignore transient network errors
      }
    }
  }

  function startLivePolling() {
    stopLivePolling();
    if (!state.user) return;
    const intervalMs = isDirector() ? 5000 : 8000;
    state.livePollId = window.setInterval(() => {
      if (!state.user) return stopLivePolling();
      pollLiveOnce();
    }, intervalMs);
  }

  async function checkSession() {
    if (window.location.protocol === 'file:') return;
    const wasLoggedIn = Boolean(state.user);
    try {
      const data = await api('/api/admin/session');
      if (data && data.authenticated && data.user) {
        state.user = data.user;
        state.trustedDevice = Boolean(data.trusted_device);
        state.pendingRequestsCount = Number(data.pending_requests_count || 0);
        state.features = data.features || state.features;
        startLivePolling();
      } else {
        stopLivePolling();
        state.user = null;
        state.trustedDevice = false;
        state.pendingRequestsCount = 0;
        if (wasLoggedIn || data?.reason === 'fired' || data?.reason === 'frozen') {
          if (data?.reason === 'fired') toast(L().kickedFired, 'error');
          else if (data?.reason === 'frozen') toast(L().kickedFrozen, 'error');
        }
      }
    } catch {
      stopLivePolling();
      state.user = null;
    }
    applyBodyClasses();
  }

  async function signOut() {
    stopLivePolling();
    abortActiveUploads();
    discardPendingUploads(state.pendingEditorUploads.concat(state.pendingSiteUploads));
    try {
      await api('/api/admin/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    state.user = null;
    state.trustedDevice = false;
    state.pendingRequestsCount = 0;
    state.slotsData = null;
    state.slotsSignature = '';
    state.openModal = null;
    state.editorProduct = null;
    state.editorDirty = false;
    state.siteDirty = false;
    state.pendingEditorUploads = [];
    state.pendingSiteUploads = [];
    state.saleModal = null;
    state.assignSlotNumber = null;
    state.editSlotData = null;
    state.confirmData = null;
    applyBodyClasses();
    rerenderAll();
    toast(L().signedOutOk, 'info');
  }

  function renderDock() {
    if (!dockEl) {
      dockEl = document.createElement('div');
      dockEl.id = 'ysAdminDock';
      dockEl.className = 'admin-dock admin-only';
      document.body.appendChild(dockEl);
    }
    if (!state.user) {
      dockEl.innerHTML = '';
      return;
    }
    const t = L();
    const dir = isDirector();
    const roleText = dir
      ? t.roleDirector
      : `${t.roleAdmin}${state.user.slot_number ? ` · ${t.slotLabel} #${state.user.slot_number}` : ''}`;
    const pendingHtml = dir && state.pendingRequestsCount > 0
      ? `<button type="button" class="admin-dock__alert" data-dock-slots>
          <span class="ys-adm-pulse-dot ys-adm-pulse-dot--warn" style="width:8px;height:8px" aria-hidden="true"></span>
          <span>${state.pendingRequestsCount} ${esc(t.dockPendingBadge)}</span>
        </button>`
      : '';
    dockEl.innerHTML = `
      <div class="admin-dock__status" title="${esc(state.user.username)}">
        <span class="admin-dock__pulse" aria-hidden="true"></span>
        <span class="admin-dock__identity">${esc(state.user.display_name)} · ${esc(roleText)}</span>
      </div>
      ${pendingHtml}
      <button type="button" class="admin-dock__panel" data-dock-panel>
        <span>${esc(t.panelBtn)}</span>
      </button>
      <button type="button" class="admin-dock__sale" data-dock-sale>
        <span>+ ${esc(t.addSaleBtn)}</span>
      </button>
      <button type="button" class="admin-dock__add" data-dock-add>
        <span>+ ${esc(t.addProduct)}</span>
      </button>
      <button type="button" class="admin-dock__signout" data-dock-logout title="${esc(t.signOut)}" aria-label="${esc(t.signOut)}">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>
      </button>
    `;
  }

  /* ========================================================================
     MODAL KÖKÜ VE ZAMANLAYICI
     ======================================================================== */
  function ensureRoot() {
    if (!rootEl) {
      rootEl = document.createElement('div');
      rootEl.id = 'ysAdminRoot';
      document.body.appendChild(rootEl);
    }
    return rootEl;
  }

  function startCountdownTick() {
    if (state.timerId) return;
    state.timerId = window.setInterval(() => {
      const now = Date.now();
      let active = false;
      const resendEl = document.getElementById('ysAdmResendBtn');
      if (resendEl && state.resendUntil > now) {
        active = true;
        const left = Math.ceil((state.resendUntil - now) / 1000);
        resendEl.disabled = true;
        resendEl.textContent = `${L().resendBtn} (${left}s)`;
      } else if (resendEl && state.resendUntil) {
        state.resendUntil = 0;
        resendEl.disabled = false;
        resendEl.textContent = L().resendBtn;
      }
      const lockEl = document.getElementById('ysAdmLockAlert');
      if (lockEl && state.lockUntil > now) {
        active = true;
        const left = Math.ceil((state.lockUntil - now) / 1000);
        lockEl.textContent = `${L().err.locked} ${formatSeconds(left)}`;
      } else if (lockEl && state.lockUntil) {
        state.lockUntil = 0;
        lockEl.hidden = true;
      }
      if (!active) {
        clearInterval(state.timerId);
        state.timerId = null;
      }
    }, 500);
  }

  function langSwitcherHtml() {
    return `<div class="ys-adm-lang-group" role="group" aria-label="Language">
      ${['tm', 'ru', 'en'].map((code) =>
        `<button type="button" class="ys-adm-lang-btn${state.lang === code ? ' is-active' : ''}" data-adm-lang="${code}">${code.toUpperCase()}</button>`
      ).join('')}
    </div>`;
  }

  function captureLiveFormState() {
    if (!rootEl) return;
    // Ürün editörü form alanlarını dil değişiminde kaybetmemek için state.editorProduct içine yansıt
    const prodForm = document.getElementById('ysAdmProdForm');
    if (prodForm && state.editorProduct) {
      const p = state.editorProduct;
      const val = (id) => {
        const el = document.getElementById(id);
        return el ? el.value : undefined;
      };
      const read3 = (pTm, pRu, pEn) => ({
        tm: val(pTm) ?? '',
        ru: val(pRu) ?? '',
        en: val(pEn) ?? '',
      });
      const model3dVal = val('ysEdModel3d') || '';
      const customGlb = val('ysEdGlbPath') || '';
      p.image = val('ysEdImg') ?? p.image;
      p.model3d = customGlb ? null : (model3dVal || null);
      p.glbPath = customGlb || (model3dVal ? `OPTIMIZED/avize${model3dVal}.glb` : null);
      p.category = val('ysEdCat') || p.category;
      p.sku = val('ysEdSku') ?? p.sku;
      p.price = val('ysEdPrice') ?? p.price;
      p.old_price = val('ysEdOldPrice') ?? p.old_price;
      p.power = val('ysEdPower') ?? p.power;
      p.dimensions = val('ysEdDim') ?? p.dimensions;
      p.area = val('ysEdArea') ?? p.area;
      p.weight = val('ysEdWeight') ?? p.weight;
      p.drop_range = val('ysEdDrop') ?? p.drop_range;
      p.in_stock = Boolean(document.getElementById('ysEdStock')?.checked);
      p.on_sale = Boolean(document.getElementById('ysEdOnSale')?.checked);
      p.featured = Boolean(document.getElementById('ysEdFeatured')?.checked);
      p.contain = Boolean(document.getElementById('ysEdContain')?.checked);
      p.discount_percent = parseInt(val('ysEdSalePctNum') || '0', 10) || 0;
      p.gallery = Array.from(document.querySelectorAll('#ysEdGalleryList [data-gal-url]'))
        .map((el) => el.getAttribute('data-gal-url'))
        .filter(Boolean);
      p.rooms = Array.from(document.querySelectorAll('[data-ed-room]:checked'))
        .map((el) => el.getAttribute('data-ed-room'))
        .filter(Boolean);
      p.name = read3('ysEdNameTm', 'ysEdNameRu', 'ysEdNameEn');
      p.material = read3('ysEdMatTm', 'ysEdMatRu', 'ysEdMatEn');
      p.desc = read3('ysEdDescTm', 'ysEdDescRu', 'ysEdDescEn');
      p.ceiling_type = read3('ysEdCeilTm', 'ysEdCeilRu', 'ysEdCeilEn');
      p.control = read3('ysEdCtrlTm', 'ysEdCtrlRu', 'ysEdCtrlEn');
      p.warranty = read3('ysEdWarrTm', 'ysEdWarrRu', 'ysEdWarrEn');
    }
    // Site ayarları form alanlarını dil değişiminde kaybetmemek için state.settings içine yansıt
    const siteForm = document.getElementById('ysAdmSiteForm');
    if (siteForm && state.settings) {
      const s = state.settings;
      const readI18n = (prefix) => ({
        tm: document.getElementById(`ysSet_${prefix}_tm`)?.value || '',
        ru: document.getElementById(`ysSet_${prefix}_ru`)?.value || '',
        en: document.getElementById(`ysSet_${prefix}_en`)?.value || '',
      });
      s.phone = document.getElementById('ysSetPhone')?.value ?? s.phone;
      s.whatsapp = document.getElementById('ysSetWa')?.value ?? s.whatsapp;
      s.instagram = document.getElementById('ysSetIg')?.value ?? s.instagram;
      s.telegram = document.getElementById('ysSetTg')?.value ?? s.telegram;
      s.imo = document.getElementById('ysSetImo')?.value ?? s.imo;
      s.email = document.getElementById('ysSetEmail')?.value ?? s.email;
      s.address = readI18n('address');
      s.showroom_unit = readI18n('showroom_unit');
      s.hours = readI18n('hours');
      s.delivery_note = readI18n('delivery_note');
      s.payment_note = readI18n('payment_note');
      s.banner_badge = readI18n('banner_badge');
      s.banner_title = readI18n('banner_title');
      s.banner_accent = readI18n('banner_accent');
      s.banner_desc = readI18n('banner_desc');
      s.hero_video = document.getElementById('ysSetVideo')?.value || s.hero_video;
      s.hero_poster = document.getElementById('ysSetPoster')?.value || s.hero_poster;
      s.atelier_image = document.getElementById('ysSetAtelier')?.value || s.atelier_image;
    }
    // Kısa formlardaki geçici alanları (dil değişimi sırasında) koru
    const draftIds = ['ysAdmUser', 'ysReqDisp', 'ysReqUser', 'ysAdmCode', 'ysSlotUDisp', 'ysSlotUName', 'ysEditUDisp'];
    const nextDraft = {};
    draftIds.forEach((id) => {
      const el = document.getElementById(id);
      if (el && el.value) nextDraft[id] = el.value;
    });
    state.draftFields = nextDraft;
  }

  function rerenderAll() {
    const prevScrolls = rootEl
      ? Array.from(rootEl.querySelectorAll('.ys-adm-body')).map((el) => el.scrollTop)
      : [];
    captureLiveFormState();
    renderDock();
    const root = ensureRoot();
    const parts = [];
    if (state.openModal === 'login') {
      parts.push(renderLoginModalHtml());
    } else if (state.openModal === 'dashboard' && state.user) {
      parts.push(renderDashboardHtml());
    }
    if (state.editorProduct && state.user) {
      parts.push(renderProductEditorHtml());
    }
    if (state.saleModal && state.user) {
      parts.push(renderSaleModalHtml());
    }
    if (state.assignSlotNumber && isDirector()) {
      parts.push(renderAssignSlotHtml());
    }
    if (state.editSlotData && isDirector()) {
      parts.push(renderEditAdminHtml());
    }
    if (state.confirmData) {
      parts.push(renderConfirmHtml());
    }
    root.innerHTML = parts.join('');
    // Korunan kısa form alanlarını ve kaydırma konumlarını geri yükle
    Object.keys(state.draftFields || {}).forEach((id) => {
      const el = document.getElementById(id);
      if (el && !el.value) el.value = state.draftFields[id];
    });
    if (prevScrolls.length) {
      const nextBodies = root.querySelectorAll('.ys-adm-body');
      nextBodies.forEach((el, idx) => {
        if (typeof prevScrolls[idx] === 'number' && prevScrolls[idx] > 0) {
          el.scrollTop = prevScrolls[idx];
        }
      });
    }
    const publicModalOpen = Boolean(
      (document.getElementById('productModal') && !document.getElementById('productModal').hidden) ||
      (document.getElementById('favoritesModal') && !document.getElementById('favoritesModal').hidden) ||
      (document.getElementById('policyModal') && !document.getElementById('policyModal').hidden) ||
      (document.getElementById('photoLightbox') && !document.getElementById('photoLightbox').hidden) ||
      document.getElementById('showroomStage')?.classList.contains('is-fullscreen')
    );
    document.body.classList.toggle('modal-open', parts.length > 0 || publicModalOpen);
    if (state.lockUntil > Date.now() || state.resendUntil > Date.now()) {
      startCountdownTick();
    }
  }

  /* ========================================================================
     1. GİRİŞ & YENİ CİHAZ BAŞVURU MODALI
     ======================================================================== */
  function openHelpEntry() {
    if (window.location.protocol === 'file:') {
      toast(L().fileProtocolErr, 'error');
      return;
    }
    if (state.user) {
      openDashboard(isDirector() && state.pendingRequestsCount > 0 ? 'slots' : 'products');
    } else {
      cancelPendingRequest();
      state.loginMode = 'signin';
      state.loginStep = 'creds';
      state.challenge = null;
      state.openModal = 'login';
      rerenderAll();
      window.setTimeout(() => {
        const el = document.getElementById('ysAdmUser');
        if (el) el.focus();
      }, 40);
    }
  }

  function renderLoginModalHtml() {
    const t = L();
    const isCode = state.loginStep === 'code';
    const isApproval = state.loginStep === 'approval';
    const isNewDevice = state.loginMode === 'new_device';
    const lockActive = state.lockUntil > Date.now();
    const lockText = lockActive ? `${t.err.locked} ${formatSeconds((state.lockUntil - Date.now()) / 1000)}` : '';
    const resendLeft = state.resendUntil > Date.now() ? Math.ceil((state.resendUntil - Date.now()) / 1000) : 0;
    const resendAttr = resendLeft > 0 ? ' disabled' : '';
    const resendLabel = resendLeft > 0 ? `${t.resendBtn} (${resendLeft}s)` : t.resendBtn;
    const title = isApproval ? t.approvalTitle : (isCode ? t.codeTitle : t.loginTitle);

    let bodyContent = '';
    if (isApproval && state.pendingReq) {
      const req = state.pendingReq;
      const slotHint = req.target_slot ? ` (${t.slotLabel} #${req.target_slot})` : '';
      bodyContent = `
        <div class="ys-adm-wait-box">
          <span class="ys-adm-pulse-dot" aria-hidden="true"></span>
          <div>
            <div class="ys-adm-wait-title">${esc(t.approvalWaitingTitle)}${esc(slotHint)}</div>
            <div class="ys-adm-wait-desc">${esc(t.approvalWaitingDesc)}</div>
          </div>
        </div>
        <div class="ys-adm-divider">${esc(t.approvalOrCode)}</div>
        <div class="ys-adm-alert" style="margin-bottom:0.8rem">
          ${req.email_sent && req.sent_to
            ? `${esc(t.approvalEmailSentTo)} <b>${esc(req.sent_to)}</b>`
            : esc(t.approvalPanelOnlyNote)}
        </div>
        <form id="ysAdmVerifyReqForm" autocomplete="off">
          <div class="ys-adm-field">
            <input class="ys-adm-input ys-adm-code-input" id="ysAdmCode" name="code" type="text" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="one-time-code" placeholder="${esc(t.codePlaceholder)}" required />
          </div>
          <button type="submit" class="ys-adm-btn ys-adm-btn--primary ys-adm-btn--full" id="ysAdmVerifySubmit">${esc(t.verifyBtn)}</button>
        </form>
        <div style="display:flex;gap:0.5rem;margin-top:0.75rem;justify-content:space-between">
          <button type="button" class="ys-adm-btn ys-adm-btn--sm" data-adm-back-login>${esc(t.backBtn)}</button>
          <button type="button" class="ys-adm-btn ys-adm-btn--sm" id="ysAdmResendBtn" data-adm-resend-req${resendAttr}>${esc(resendLabel)}</button>
        </div>`;
    } else if (isCode) {
      bodyContent = `
        <div class="ys-adm-alert">${esc(t.codeSentTo)} <b>${esc(state.sentTo)}</b></div>
        <form id="ysAdmVerifyForm" autocomplete="off">
          <div class="ys-adm-field">
            <input class="ys-adm-input ys-adm-code-input" id="ysAdmCode" name="code" type="text" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="one-time-code" placeholder="${esc(t.codePlaceholder)}" required />
          </div>
          <button type="submit" class="ys-adm-btn ys-adm-btn--primary ys-adm-btn--full" id="ysAdmVerifySubmit">${esc(t.verifyBtn)}</button>
        </form>
        <div style="display:flex;gap:0.5rem;margin-top:0.75rem;justify-content:space-between">
          <button type="button" class="ys-adm-btn ys-adm-btn--sm" data-adm-back-login>${esc(t.backBtn)}</button>
          <button type="button" class="ys-adm-btn ys-adm-btn--sm" id="ysAdmResendBtn" data-adm-resend${resendAttr}>${esc(resendLabel)}</button>
        </div>`;
    } else {
      bodyContent = `
        <div class="ys-adm-mode-tabs" role="tablist">
          <button type="button" class="ys-adm-mode-btn${!isNewDevice ? ' is-active' : ''}" data-adm-login-mode="signin">${esc(t.loginModeSignIn)}</button>
          <button type="button" class="ys-adm-mode-btn${isNewDevice ? ' is-active' : ''}" data-adm-login-mode="new_device">${esc(t.loginModeNewDevice)}</button>
        </div>
        ${!isNewDevice ? `
          <form id="ysAdmLoginForm" autocomplete="on">
            <div class="ys-adm-field">
              <label class="ys-adm-label" for="ysAdmUser">${esc(t.username)}</label>
              <input class="ys-adm-input" id="ysAdmUser" name="username" type="text" autocomplete="username" required maxlength="64" />
            </div>
            <div class="ys-adm-field">
              <label class="ys-adm-label" for="ysAdmPass">${esc(t.password)}</label>
              <input class="ys-adm-input" id="ysAdmPass" name="password" type="password" autocomplete="current-password" required maxlength="256" />
            </div>
            <p class="ys-adm-hint" style="margin-bottom:0.9rem">${esc(t.loginPermanentHint)}</p>
            <button type="submit" class="ys-adm-btn ys-adm-btn--primary ys-adm-btn--full" id="ysAdmLoginSubmit">${esc(t.loginBtn)}</button>
          </form>
        ` : `
          <p class="ys-adm-hint" style="margin:0 0 0.85rem">${esc(t.newDeviceIntro)}</p>
          <form id="ysAdmRequestSlotForm" autocomplete="off">
            <div class="ys-adm-field">
              <label class="ys-adm-label" for="ysReqDisp">${esc(t.displayName)}</label>
              <input class="ys-adm-input" id="ysReqDisp" required maxlength="60" placeholder="Aman" />
            </div>
            <div class="ys-adm-field">
              <label class="ys-adm-label" for="ysReqUser">${esc(t.username)}</label>
              <input class="ys-adm-input" id="ysReqUser" required pattern="[A-Za-z0-9_.-]{3,32}" maxlength="32" placeholder="aman" />
            </div>
            <div class="ys-adm-field">
              <label class="ys-adm-label" for="ysReqPass">${esc(t.newPassword)}</label>
              <input class="ys-adm-input" id="ysReqPass" type="password" required minlength="10" maxlength="128" autocomplete="new-password" />
            </div>
            <div class="ys-adm-field">
              <label class="ys-adm-label" for="ysReqPassRep">${esc(t.confirmPw)}</label>
              <input class="ys-adm-input" id="ysReqPassRep" type="password" required minlength="10" maxlength="128" autocomplete="new-password" />
            </div>
            <button type="submit" class="ys-adm-btn ys-adm-btn--primary ys-adm-btn--full" id="ysReqSubmit">${esc(t.submitNewDeviceBtn)}</button>
          </form>
        `}`;
    }

    return `
      <div class="ys-adm-backdrop" data-adm-close="login">
        <div class="ys-adm-modal ys-adm-modal--sm" role="dialog" aria-modal="true" aria-label="${esc(title)}">
          <div class="ys-adm-head">
            <div class="ys-adm-head__left">
              <h2 class="ys-adm-head__title">${esc(title)}</h2>
            </div>
            <div class="ys-adm-head__actions">
              ${langSwitcherHtml()}
              <button type="button" class="ys-adm-close" data-adm-close="login" aria-label="${esc(t.close)}">&times;</button>
            </div>
          </div>
          <div class="ys-adm-body">
            <div class="ys-adm-alert ys-adm-alert--error" id="ysAdmLockAlert"${lockActive ? '' : ' hidden'}>${esc(lockText)}</div>
            <div class="ys-adm-alert ys-adm-alert--error" id="ysAdmLoginErr" hidden></div>
            ${bodyContent}
          </div>
        </div>
      </div>`;
  }

  function showLoginError(msg) {
    const el = document.getElementById('ysAdmLoginErr');
    if (el) {
      el.textContent = msg;
      el.hidden = !msg;
    }
  }

  function startApprovalPolling() {
    stopApprovalPolling();
    if (!state.pendingReq) return;
    state.approvalPollId = window.setInterval(async () => {
      const req = state.pendingReq;
      if (!req || state.openModal !== 'login' || state.loginStep !== 'approval') {
        return stopApprovalPolling();
      }
      try {
        const res = await api('/api/admin/request-status', {
          method: 'POST',
          json: { request_id: req.request_id, poll_token: req.poll_token },
        });
        if (res.status === 'done') {
          stopApprovalPolling();
          state.pendingReq = null;
          state.loginStep = 'creds';
          state.openModal = null;
          await checkSession();
          toast(L().approvalApprovedOk, 'success');
          openDashboard('products');
        } else if (res.status === 'rejected') {
          stopApprovalPolling();
          state.pendingReq = null;
          state.loginStep = 'creds';
          rerenderAll();
          showLoginError(L().approvalRejected);
        } else if (res.status === 'expired') {
          stopApprovalPolling();
          state.pendingReq = null;
          state.loginStep = 'creds';
          rerenderAll();
          showLoginError(L().err.challenge_expired);
        }
      } catch (err) {
        if (err && (err.error === 'slots_full' || err.error === 'username_taken' || err.error === 'request_not_found' || err.error === 'account_frozen')) {
          stopApprovalPolling();
          state.pendingReq = null;
          state.loginStep = 'creds';
          rerenderAll();
          showLoginError(errMsg(err));
        }
      }
    }, 2500);
  }

  function enterApprovalWait(res) {
    state.loginStep = 'approval';
    state.pendingReq = {
      request_id: res.request_id,
      poll_token: res.poll_token,
      kind: res.kind,
      target_slot: res.target_slot || null,
      email_sent: Boolean(res.email_sent),
      sent_to: res.sent_to || '',
    };
    state.resendUntil = Date.now() + (res.resend_in || 60) * 1000;
    rerenderAll();
    startApprovalPolling();
  }

  async function submitLoginForm() {
    const btn = document.getElementById('ysAdmLoginSubmit');
    const username = (document.getElementById('ysAdmUser')?.value || '').trim();
    const password = document.getElementById('ysAdmPass')?.value || '';
    if (!username || !password) return;
    await runOnce('login', btn, async () => {
      showLoginError('');
      try {
        const res = await api('/api/admin/login', {
          method: 'POST',
          json: { username, password, remember: true, trust_device: true },
        });
        if (res.step === 'done') {
          await checkSession();
          state.openModal = null;
          openDashboard(isDirector() && state.pendingRequestsCount > 0 ? 'slots' : 'products');
          return;
        }
        if (res.step === 'approval') {
          enterApprovalWait(res);
          return;
        }
        if (res.step === 'code') {
          state.loginStep = 'code';
          state.challenge = res.challenge;
          state.sentTo = res.sent_to || '';
          state.resendUntil = Date.now() + (res.resend_in || 60) * 1000;
          rerenderAll();
          window.setTimeout(() => document.getElementById('ysAdmCode')?.focus(), 40);
        }
      } catch (err) {
        if (err && err.error === 'locked' && err.retry_after) {
          state.lockUntil = Date.now() + err.retry_after * 1000;
          const lockEl = document.getElementById('ysAdmLockAlert');
          if (lockEl) {
            lockEl.hidden = false;
            lockEl.textContent = errMsg(err);
          }
          startCountdownTick();
        } else {
          showLoginError(errMsg(err));
        }
      }
    });
  }

  async function submitRequestSlotForm() {
    const btn = document.getElementById('ysReqSubmit');
    const display_name = (document.getElementById('ysReqDisp')?.value || '').trim();
    const username = (document.getElementById('ysReqUser')?.value || '').trim();
    const password = document.getElementById('ysReqPass')?.value || '';
    const rep = document.getElementById('ysReqPassRep')?.value || '';
    showLoginError('');
    if (password !== rep) {
      showLoginError(L().err.pw_mismatch);
      return;
    }
    await runOnce('request-slot', btn, async () => {
      try {
        const res = await api('/api/admin/request-slot', {
          method: 'POST',
          json: { username, display_name, password },
        });
        if (res.step === 'approval') {
          enterApprovalWait(res);
        }
      } catch (err) {
        if (err && err.error === 'locked' && err.retry_after) {
          state.lockUntil = Date.now() + err.retry_after * 1000;
          const lockEl = document.getElementById('ysAdmLockAlert');
          if (lockEl) {
            lockEl.hidden = false;
            lockEl.textContent = errMsg(err);
          }
          startCountdownTick();
        } else {
          showLoginError(errMsg(err));
        }
      }
    });
  }

  async function submitVerifyRequestForm() {
    const btn = document.getElementById('ysAdmVerifySubmit');
    const code = (document.getElementById('ysAdmCode')?.value || '').replace(/\D/g, '').slice(0, 6);
    const req = state.pendingReq;
    if (code.length !== 6 || !req) return;
    await runOnce('verify-request', btn, async () => {
      showLoginError('');
      try {
        await api('/api/admin/verify-request', {
          method: 'POST',
          json: { request_id: req.request_id, poll_token: req.poll_token, code },
        });
        stopApprovalPolling();
        state.pendingReq = null;
        state.loginStep = 'creds';
        state.openModal = null;
        await checkSession();
        toast(L().approvalApprovedOk, 'success');
        openDashboard('products');
      } catch (err) {
        if (err && err.error === 'locked' && err.retry_after) {
          state.lockUntil = Date.now() + err.retry_after * 1000;
          const lockEl = document.getElementById('ysAdmLockAlert');
          if (lockEl) {
            lockEl.hidden = false;
            lockEl.textContent = errMsg(err);
          }
          startCountdownTick();
        } else {
          showLoginError(errMsg(err));
          if (err && (err.error === 'challenge_expired' || err.error === 'request_rejected' || err.error === 'slots_full')) {
            stopApprovalPolling();
            state.pendingReq = null;
            state.loginStep = 'creds';
            window.setTimeout(() => rerenderAll(), 1300);
          }
        }
      }
    });
  }

  async function resendRequestCode() {
    const req = state.pendingReq;
    if (!req) return;
    const btn = document.getElementById('ysAdmResendBtn');
    await runOnce('resend-request', btn, async () => {
      showLoginError('');
      try {
        const res = await api('/api/admin/resend-request', {
          method: 'POST',
          json: { request_id: req.request_id, poll_token: req.poll_token },
        });
        state.resendUntil = Date.now() + (res.resend_in || 60) * 1000;
        startCountdownTick();
      } catch (err) {
        showLoginError(errMsg(err));
      }
    });
  }

  async function submitVerifyForm() {
    const btn = document.getElementById('ysAdmVerifySubmit');
    const code = (document.getElementById('ysAdmCode')?.value || '').replace(/\D/g, '').slice(0, 6);
    if (code.length !== 6 || !state.challenge) return;
    await runOnce('verify', btn, async () => {
      showLoginError('');
      try {
        await api('/api/admin/verify', {
          method: 'POST',
          json: { challenge: state.challenge, code },
        });
        state.challenge = null;
        state.loginStep = 'creds';
        state.openModal = null;
        await checkSession();
        toast(L().deviceTrustedOk, 'success');
        openDashboard('slots');
      } catch (err) {
        if (err && err.error === 'locked' && err.retry_after) {
          state.lockUntil = Date.now() + err.retry_after * 1000;
          const lockEl = document.getElementById('ysAdmLockAlert');
          if (lockEl) {
            lockEl.hidden = false;
            lockEl.textContent = errMsg(err);
          }
          startCountdownTick();
        } else {
          showLoginError(errMsg(err));
          if (err && err.error === 'challenge_expired') {
            state.loginStep = 'creds';
            state.challenge = null;
            window.setTimeout(() => rerenderAll(), 1200);
          }
        }
      }
    });
  }

  async function resendCode() {
    if (!state.challenge) return;
    const btn = document.getElementById('ysAdmResendBtn');
    await runOnce('resend', btn, async () => {
      showLoginError('');
      try {
        const res = await api('/api/admin/resend', { method: 'POST', json: { challenge: state.challenge } });
        state.resendUntil = Date.now() + (res.resend_in || 60) * 1000;
        startCountdownTick();
      } catch (err) {
        showLoginError(errMsg(err));
      }
    });
  }

  /* ========================================================================
     2. ANA YÖNETİM PANELİ (DASHBOARD)
     ======================================================================== */
  async function openDashboard(tab) {
    if (!state.user) return openHelpEntry();
    const dir = isDirector();
    if (!dir && (tab === 'slots' || tab === 'admins' || tab === 'audit')) {
      tab = 'products';
    }
    if (tab === 'admins') tab = 'slots';
    const validTabs = ['products', 'sales', 'site', 'slots', 'account', 'audit'];
    if (tab && !validTabs.includes(tab)) tab = 'products';
    state.activeTab = tab || state.activeTab || 'products';
    state.openModal = 'dashboard';
    rerenderAll();
    await loadTabData(state.activeTab);
  }

  async function loadTabData(tab) {
    try {
      if (tab === 'products' || tab === 'sales') {
        const res = await api('/api/admin/products');
        state.products = res.products || [];
      } else if (tab === 'site') {
        const res = await api('/api/admin/settings');
        state.settings = res.settings || null;
        state.settingsVersion = res.version || '0';
        state.siteDirty = false;
        state.pendingSiteUploads = [];
      } else if (tab === 'slots' && isDirector()) {
        const res = await api('/api/admin/slots');
        state.slotsData = res;
        state.slotsSignature = JSON.stringify(res);
        state.pendingRequestsCount = (res.pending_requests || []).length;
        state.features.max_admins = res.max_admins || 3;
      } else if (tab === 'account' && isDirector()) {
        const res = await api('/api/admin/devices');
        state.devices = res.devices || [];
      } else if (tab === 'audit' && isDirector()) {
        const res = await api('/api/admin/audit?limit=50');
        state.audit = res.items || [];
        state.auditHasMore = state.audit.length >= 50;
      }
      if (state.openModal === 'dashboard') rerenderAll();
    } catch (err) {
      toast(errMsg(err), 'error');
    }
  }

  function renderDashboardHtml() {
    const t = L();
    const dir = isDirector();
    const saleCount = getAllKnownProducts().filter((p) => Boolean(p.on_sale)).length;
    const tabs = [
      { id: 'products', label: t.tabProducts },
      { id: 'sales', label: t.tabSales, badge: saleCount },
      { id: 'site', label: t.tabSite },
    ];
    if (dir) tabs.push({ id: 'slots', label: t.tabSlots, badge: state.pendingRequestsCount });
    tabs.push({ id: 'account', label: t.tabAccount });
    if (dir) tabs.push({ id: 'audit', label: t.tabAudit });

    let bodyHtml = '';
    if (state.activeTab === 'products') bodyHtml = renderProductsTab();
    else if (state.activeTab === 'sales') bodyHtml = renderSalesTab();
    else if (state.activeTab === 'site') bodyHtml = renderSiteTab();
    else if (state.activeTab === 'slots' && dir) bodyHtml = renderSlotsTab();
    else if (state.activeTab === 'account') bodyHtml = renderAccountTab();
    else if (state.activeTab === 'audit' && dir) bodyHtml = renderAuditTab();

    const userBadge = dir
      ? `${state.user.display_name} · ${t.roleDirector}`
      : `${state.user.display_name} · ${t.roleAdmin}${state.user.slot_number ? ` · ${t.slotLabel} #${state.user.slot_number}` : ''}`;

    return `
      <div class="ys-adm-backdrop" data-adm-close="dashboard">
        <div class="ys-adm-modal" role="dialog" aria-modal="true" aria-label="${esc(t.panelTitle)}">
          <div class="ys-adm-head">
            <div class="ys-adm-head__left">
              <h2 class="ys-adm-head__title">${esc(t.panelTitle)}</h2>
              <span class="ys-adm-badge${dir ? ' ys-adm-badge--director' : ''}">${esc(userBadge)}</span>
            </div>
            <div class="ys-adm-head__actions">
              ${langSwitcherHtml()}
              <button type="button" class="ys-adm-btn ys-adm-btn--sm" data-adm-logout>${esc(t.signOut)}</button>
              <button type="button" class="ys-adm-close" data-adm-close="dashboard" aria-label="${esc(t.close)}">&times;</button>
            </div>
          </div>
          <div class="ys-adm-tabs" role="tablist">
            ${tabs.map((tb) => {
              const pill = tb.id === 'slots'
                ? `<span class="ys-adm-tab__pill" id="ysAdmSlotsTabPill"${tb.badge > 0 ? '' : ' hidden'}>${tb.badge || 0}</span>`
                : tb.id === 'sales'
                  ? `<span class="ys-adm-tab__pill ys-adm-tab__pill--sale"${tb.badge > 0 ? '' : ' hidden'}>${tb.badge || 0}</span>`
                  : '';
              return `<button type="button" class="ys-adm-tab${state.activeTab === tb.id ? ' is-active' : ''}" data-adm-tab="${tb.id}" role="tab" aria-selected="${state.activeTab === tb.id}">${esc(tb.label)}${pill}</button>`;
            }).join('')}
          </div>
          <div class="ys-adm-body">${bodyHtml}</div>
        </div>
      </div>`;
  }

  /* --- Sekme 1: Ürünler -------------------------------------------------- */
  function catName(cat) {
    const t = L();
    return { crystal: t.catCrystal, modern: t.catModern, duplex: t.catDuplex, sconce: t.catSconce }[cat] || cat;
  }

  function renderProductsTab() {
    const t = L();
    const f = state.productFilter;
    const q = f.q.trim().toLowerCase();
    const list = state.products.filter((p) => {
      if (f.cat === 'sale' && !p.on_sale) return false;
      if (f.cat === 'has3d' && !(p.model3d || p.glbPath)) return false;
      if (f.cat !== 'all' && f.cat !== 'sale' && f.cat !== 'has3d' && p.category !== f.cat) return false;
      if (f.stock === 'in' && p.in_stock === false) return false;
      if (f.stock === 'out' && p.in_stock !== false) return false;
      if (q) {
        const hay = [p.sku, p.name?.tm, p.name?.ru, p.name?.en, p.price, p.old_price].join(' ').toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return `
      <div class="ys-adm-toolbar">
        <input type="search" class="ys-adm-input ys-adm-toolbar__search" id="ysAdmProdSearch" value="${esc(f.q)}" placeholder="${esc(t.searchPlaceholder)}" />
        <select class="ys-adm-select" style="width:auto" id="ysAdmProdCat">
          <option value="all"${f.cat === 'all' ? ' selected' : ''}>${esc(t.allCats)}</option>
          <option value="sale"${f.cat === 'sale' ? ' selected' : ''}>${esc(t.catSale)}</option>
          <option value="has3d"${f.cat === 'has3d' ? ' selected' : ''}>${esc(t.cat3d)}</option>
          <option value="crystal"${f.cat === 'crystal' ? ' selected' : ''}>${esc(t.catCrystal)}</option>
          <option value="modern"${f.cat === 'modern' ? ' selected' : ''}>${esc(t.catModern)}</option>
          <option value="duplex"${f.cat === 'duplex' ? ' selected' : ''}>${esc(t.catDuplex)}</option>
          <option value="sconce"${f.cat === 'sconce' ? ' selected' : ''}>${esc(t.catSconce)}</option>
        </select>
        <select class="ys-adm-select" style="width:auto" id="ysAdmProdStock">
          <option value="all"${f.stock === 'all' ? ' selected' : ''}>${esc(t.allStock)}</option>
          <option value="in"${f.stock === 'in' ? ' selected' : ''}>${esc(t.inStock)}</option>
          <option value="out"${f.stock === 'out' ? ' selected' : ''}>${esc(t.outStock)}</option>
        </select>
        <button type="button" class="ys-adm-btn ys-adm-btn--sale" data-adm-open-sale-picker>+ ${esc(t.addSaleBtn)}</button>
        <button type="button" class="ys-adm-btn ys-adm-btn--primary" data-adm-new-product>+ ${esc(t.addProduct)}</button>
      </div>
      ${list.length === 0 ? `<div class="ys-adm-empty">${esc(t.noProducts)}</div>` : `
        <div class="ys-adm-list">
          ${list.map((p) => {
            const title = (p.name && (p.name[state.lang] || p.name.tm)) || p.id;
            const inStock = p.in_stock !== false;
            const onSale = Boolean(p.on_sale);
            const pct = getProductDiscountPct(p);
            const has3d = Boolean(p.model3d || p.glbPath);
            return `
              <div class="ys-adm-row">
                <img class="ys-adm-row__thumb" src="${esc(p.image)}" alt="" loading="lazy" />
                <div class="ys-adm-row__info">
                  <div class="ys-adm-row__title">${esc(title)}</div>
                  <div class="ys-adm-row__meta">
                    ${p.sku ? `<span>${esc(p.sku)}</span>` : ''}
                    <span>${esc(catName(p.category))}</span>
                    ${onSale && p.old_price ? `<s style="opacity:.6">${esc(p.old_price)}</s>` : ''}
                    ${p.price ? `<b>${esc(p.price)}</b>` : ''}
                    ${onSale ? `<span class="ys-adm-badge ys-adm-badge--danger">${esc(t.saleTag)}${pct > 0 ? ` -${pct}%` : ''}</span>` : ''}
                    ${has3d ? `<span class="ys-adm-badge">3D</span>` : ''}
                  </div>
                </div>
                <div class="ys-adm-row__actions">
                  <label class="ys-adm-btn ys-adm-btn--sm ys-adm-btn--3d" title="${esc(has3d ? t.replaceGlb : t.uploadGlb)}">
                    ${esc(has3d ? t.row3dReplace : t.row3dAdd)}
                    <input type="file" accept=".glb" hidden data-adm-row-3d="${esc(p.id)}" />
                  </label>
                  ${has3d ? `<button type="button" class="ys-adm-btn ys-adm-btn--sm ys-adm-btn--danger" data-adm-del-3d="${esc(p.id)}" title="${esc(t.deleteGlb)}">${esc(t.row3dDelete)}</button>` : ''}
                  <button type="button" class="ys-adm-btn ys-adm-btn--sm ${onSale ? 'ys-adm-badge--danger' : 'ys-adm-btn--sale-soft'}" data-adm-open-sale="${esc(p.id)}">
                    ${onSale ? `${esc(t.saleTag)}${pct > 0 ? ` -${pct}%` : ' ✓'}` : esc(t.saleCardAddBtn)}
                  </button>
                  <button type="button" class="ys-adm-btn ys-adm-btn--sm ${inStock ? 'ys-adm-badge--ok' : 'ys-adm-badge--warn'}" data-adm-toggle-stock="${esc(p.id)}" data-val="${inStock ? '0' : '1'}">
                    ${esc(inStock ? t.inStock : t.outStock)}
                  </button>
                  <button type="button" class="ys-adm-btn ys-adm-btn--sm" data-adm-edit-product="${esc(p.id)}">${esc(t.edit)}</button>
                  <button type="button" class="ys-adm-btn ys-adm-btn--sm ys-adm-btn--danger" data-adm-del-product="${esc(p.id)}">${esc(t.del)}</button>
                </div>
              </div>`;
          }).join('')}
        </div>`}`;
  }

  /* --- Sekme 1B: Aksiýa Yönetimi ----------------------------------------- */
  function renderSalesTab() {
    const t = L();
    const all = getAllKnownProducts();
    const saleItems = all.filter((p) => Boolean(p.on_sale));
    const maxPct = saleItems.reduce((m, p) => Math.max(m, getProductDiscountPct(p)), 0);

    return `
      <div class="ys-adm-sale-banner">
        <div class="ys-adm-sale-banner__info">
          <strong>${saleItems.length} ${esc(t.saleActiveSummary)}</strong>
          ${maxPct > 0 ? `<span class="ys-adm-badge ys-adm-badge--danger">${esc(t.saleMaxPctLabel)} -${maxPct}%</span>` : ''}
        </div>
        <div class="ys-adm-sale-banner__actions">
          ${saleItems.length > 0 ? `<button type="button" class="ys-adm-btn ys-adm-btn--sm ys-adm-btn--danger" data-adm-clear-all-sales>${esc(t.saleClearAllBtn)}</button>` : ''}
          <button type="button" class="ys-adm-btn ys-adm-btn--sale" data-adm-open-sale-picker>+ ${esc(t.addSaleBtn)}</button>
        </div>
      </div>
      ${saleItems.length === 0 ? `<div class="ys-adm-empty">${esc(t.saleNoActive)}</div>` : `
        <div class="ys-adm-list">
          ${saleItems.map((p) => {
            const title = (p.name && (p.name[state.lang] || p.name.tm)) || p.id;
            const pct = getProductDiscountPct(p);
            const oldN = parsePriceNum(p.old_price);
            const curN = parsePriceNum(p.price);
            const saved = oldN > curN && curN > 0 ? oldN - curN : 0;
            return `
              <div class="ys-adm-row">
                <img class="ys-adm-row__thumb" src="${esc(p.image)}" alt="" loading="lazy" />
                <div class="ys-adm-row__info">
                  <div class="ys-adm-row__title">${esc(title)}</div>
                  <div class="ys-adm-row__meta">
                    ${pct > 0 ? `<span class="ys-adm-steam-pct">-${pct}%</span>` : ''}
                    ${p.old_price ? `<s style="opacity:.65">${esc(p.old_price)}</s>` : ''}
                    ${p.price ? `<b class="ys-adm-sale-price-txt">${esc(p.price)}</b>` : ''}
                    ${saved > 0 ? `<span class="ys-adm-badge ys-adm-badge--ok">-${esc(formatPriceVal(saved, extractPriceSuffix(p.price)))}</span>` : ''}
                  </div>
                </div>
                <div class="ys-adm-row__actions">
                  <button type="button" class="ys-adm-btn ys-adm-btn--sm ys-adm-btn--sale-soft" data-adm-open-sale="${esc(p.id)}">${esc(t.edit)} %</button>
                  <button type="button" class="ys-adm-btn ys-adm-btn--sm ys-adm-btn--danger" data-adm-remove-sale="${esc(p.id)}">${esc(t.saleRemoveShort)}</button>
                </div>
              </div>`;
          }).join('')}
        </div>`}`;
  }

  /* --- Sekme 2: Site & Banner (Müdür) ------------------------------------ */
  function renderSiteTab() {
    const t = L();
    const s = state.settings;
    if (!s) return `<div class="ys-adm-empty">...</div>`;
    const aiReady = Boolean(state.features.translate);
    const i18nGroup = (prefix, label, obj, multiline, maxLen) => `
      <div class="ys-adm-field">
        <div class="ys-adm-label">
          <span>${esc(label)}</span>
          <button type="button" class="ys-adm-btn ys-adm-btn--sm" data-adm-ai-group="${prefix}" ${aiReady ? '' : `disabled title="${esc(t.aiDisabledHint)}"`}>${esc(t.aiTranslate)}</button>
        </div>
        <div class="ys-adm-grid3">
          ${['tm', 'ru', 'en'].map((code) => {
            const val = (obj && obj[code]) || '';
            const id = `ysSet_${prefix}_${code}`;
            const lim = maxLen ? ` maxlength="${maxLen}"` : '';
            return multiline
              ? `<textarea class="ys-adm-textarea" id="${id}"${lim} placeholder="${code.toUpperCase()}">${esc(val)}</textarea>`
              : `<input class="ys-adm-input" id="${id}" type="text"${lim} value="${esc(val)}" placeholder="${code.toUpperCase()}" />`;
          }).join('')}
        </div>
      </div>`;

    return `
      <form id="ysAdmSiteForm">
        <div class="ys-adm-section">
          <div class="ys-adm-section__head"><h3 class="ys-adm-section__title">${esc(t.siteContactTitle)}</h3></div>
          <div class="ys-adm-grid3">
            <div class="ys-adm-field">
              <label class="ys-adm-label" for="ysSetPhone">${esc(t.phone)}</label>
              <input class="ys-adm-input" id="ysSetPhone" value="${esc(s.phone || '')}" maxlength="40" required />
            </div>
            <div class="ys-adm-field">
              <label class="ys-adm-label" for="ysSetWa">${esc(t.whatsapp)}</label>
              <input class="ys-adm-input" id="ysSetWa" value="${esc(s.whatsapp || '')}" maxlength="20" required />
            </div>
            <div class="ys-adm-field">
              <label class="ys-adm-label" for="ysSetIg">${esc(t.instagram)}</label>
              <input class="ys-adm-input" id="ysSetIg" type="text" value="${esc(s.instagram || '')}" maxlength="200" placeholder="@yagtysaher / https://instagram.com/..." />
            </div>
          </div>
          <div class="ys-adm-grid3">
            <div class="ys-adm-field">
              <label class="ys-adm-label" for="ysSetTg">${esc(t.telegram)}</label>
              <input class="ys-adm-input" id="ysSetTg" type="text" value="${esc(s.telegram || '')}" maxlength="200" placeholder="https://t.me/... / @yagtysaher" />
            </div>
            <div class="ys-adm-field">
              <label class="ys-adm-label" for="ysSetImo">${esc(t.imo)}</label>
              <input class="ys-adm-input" id="ysSetImo" type="text" value="${esc(s.imo || '')}" maxlength="120" placeholder="+993 63 75 29 49" />
            </div>
            <div class="ys-adm-field">
              <label class="ys-adm-label" for="ysSetEmail">${esc(t.email)}</label>
              <input class="ys-adm-input" id="ysSetEmail" type="email" value="${esc(s.email || '')}" maxlength="120" placeholder="info@yagtysaher.tm" />
            </div>
          </div>
          ${i18nGroup('address', t.address, s.address, false, 200)}
          ${i18nGroup('showroom_unit', t.showroomUnit, s.showroom_unit, false, 160)}
          ${i18nGroup('hours', t.hours, s.hours, false, 120)}
          ${i18nGroup('delivery_note', t.deliveryNote, s.delivery_note, true, 400)}
          ${i18nGroup('payment_note', t.paymentNote, s.payment_note, true, 400)}
        </div>

        <div class="ys-adm-section">
          <div class="ys-adm-section__head"><h3 class="ys-adm-section__title">${esc(t.siteBannerTitle)}</h3></div>
          ${i18nGroup('banner_badge', t.bannerBadge, s.banner_badge, false, 120)}
          ${i18nGroup('banner_title', t.bannerTitle, s.banner_title, false, 160)}
          ${i18nGroup('banner_accent', t.bannerAccent, s.banner_accent, false, 160)}
          ${i18nGroup('banner_desc', t.bannerDesc, s.banner_desc, true, 500)}
        </div>

        <div class="ys-adm-section">
          <div class="ys-adm-section__head"><h3 class="ys-adm-section__title">${esc(t.siteMediaTitle)}</h3></div>

          <div class="ys-adm-field">
            <label class="ys-adm-label">${esc(t.heroVideo)}</label>
            <div class="ys-adm-media-box">
              <video class="ys-adm-video-preview" id="ysSetVideoPrev" src="${esc(s.hero_video)}" muted playsinline controls></video>
              <div class="ys-adm-media-meta">
                <span class="ys-adm-path" id="ysSetVideoPath">${esc(s.hero_video)}</span>
                <input type="hidden" id="ysSetVideo" value="${esc(s.hero_video)}" />
                <div style="display:flex;gap:0.45rem;flex-wrap:wrap;align-items:center">
                  <label class="ys-adm-btn ys-adm-btn--sm">
                    ${esc(t.uploadVideo)} (${esc(t.maxMbPrefix)} ${state.features.limits.video_mb} MB)
                    <input type="file" accept="video/mp4,video/webm" hidden data-adm-upload-target="video" />
                  </label>
                  <button type="button" class="ys-adm-btn ys-adm-btn--sm" data-adm-reset-media="video">${esc(t.resetDefault)}</button>
                </div>
              </div>
            </div>
          </div>

          <div class="ys-adm-grid2">
            <div class="ys-adm-field">
              <label class="ys-adm-label">${esc(t.heroPoster)}</label>
              <div class="ys-adm-media-box">
                <img class="ys-adm-media-preview" id="ysSetPosterPrev" src="${esc(s.hero_poster)}" alt="" />
                <div class="ys-adm-media-meta">
                  <span class="ys-adm-path" id="ysSetPosterPath">${esc(s.hero_poster)}</span>
                  <input type="hidden" id="ysSetPoster" value="${esc(s.hero_poster)}" />
                  <div style="display:flex;gap:0.4rem;flex-wrap:wrap">
                    <label class="ys-adm-btn ys-adm-btn--sm">
                      ${esc(t.uploadImage)}
                      <input type="file" accept="image/jpeg,image/png,image/webp" hidden data-adm-upload-target="poster" />
                    </label>
                    <button type="button" class="ys-adm-btn ys-adm-btn--sm" data-adm-reset-media="poster">${esc(t.resetDefault)}</button>
                  </div>
                </div>
              </div>
            </div>

            <div class="ys-adm-field">
              <label class="ys-adm-label">${esc(t.atelierImg)}</label>
              <div class="ys-adm-media-box">
                <img class="ys-adm-media-preview" id="ysSetAtelierPrev" src="${esc(s.atelier_image || 'assets/images/atelier-architecture.jpg')}" alt="" />
                <div class="ys-adm-media-meta">
                  <span class="ys-adm-path" id="ysSetAtelierPath">${esc(s.atelier_image || 'assets/images/atelier-architecture.jpg')}</span>
                  <input type="hidden" id="ysSetAtelier" value="${esc(s.atelier_image || 'assets/images/atelier-architecture.jpg')}" />
                  <div style="display:flex;gap:0.4rem;flex-wrap:wrap">
                    <label class="ys-adm-btn ys-adm-btn--sm">
                      ${esc(t.uploadImage)}
                      <input type="file" accept="image/jpeg,image/png,image/webp" hidden data-adm-upload-target="atelier" />
                    </label>
                    <button type="button" class="ys-adm-btn ys-adm-btn--sm" data-adm-reset-media="atelier">${esc(t.resetDefault)}</button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div style="display:flex;justify-content:flex-end">
          <button type="submit" class="ys-adm-btn ys-adm-btn--primary" id="ysAdmSiteSaveBtn">${esc(t.save)}</button>
        </div>
      </form>`;
  }

  /* --- Sekme 3: 1 Kilitli Müdür Cihazı + 3 Admin Bölmesi (Müdür) --------- */
  function renderSlotsTab() {
    const t = L();
    const data = state.slotsData;
    if (!data) return `<div class="ys-adm-empty">...</div>`;
    const dir = data.director;
    const slots = data.slots || [];
    const pending = data.pending_requests || [];
    const freeSlots = slots.filter((s) => !s.occupied).map((s) => s.slot_number);
    const occupiedCount = slots.filter((s) => s.occupied).length;

    const pendingHtml = pending.length > 0 ? `
      <div class="ys-adm-section ys-adm-pending-section">
        <div class="ys-adm-section__head">
          <h3 class="ys-adm-section__title" style="display:flex;align-items:center;gap:0.5rem">
            <span class="ys-adm-pulse-dot ys-adm-pulse-dot--warn" style="width:9px;height:9px" aria-hidden="true"></span>
            <span>${esc(t.pendingTitle)} (${pending.length})</span>
          </h3>
        </div>
        <div class="ys-adm-list">
          ${pending.map((req) => {
            const isNew = req.kind === 'new_device';
            const savedChoice = state.pendingSlotChoices[req.id];
            const selectedSlot = (savedChoice && freeSlots.includes(savedChoice))
              ? savedChoice
              : (req.target_slot || freeSlots[0] || '');
            const slotPicker = isNew
              ? (freeSlots.length > 0
                ? `<label class="ys-adm-slot-picker-lbl">
                    <span>${esc(t.chooseSlotLabel)}</span>
                    <select class="ys-adm-select" style="width:auto;padding:0.32rem 0.55rem;font-size:0.78rem" data-adm-req-slot="${esc(req.id)}">
                      ${freeSlots.map((sn) => `<option value="${sn}"${Number(selectedSlot) === sn ? ' selected' : ''}>${esc(t.slotLabel)} #${sn}</option>`).join('')}
                    </select>
                  </label>`
                : `<span class="ys-adm-badge ys-adm-badge--danger">3/3</span>`)
              : `<span class="ys-adm-badge">${esc(t.slotLabel)} #${req.target_slot}</span>`;
            const canApprove = !isNew || freeSlots.length > 0;
            return `
              <div class="ys-adm-pending-row">
                <div class="ys-adm-row__info">
                  <div class="ys-adm-row__title">
                    ${esc(req.display_name)} <span class="ys-adm-slot-handle">@${esc(req.username)}</span>
                    <span class="ys-adm-badge ys-adm-badge--warn" style="margin-left:0.4rem">${esc(isNew ? t.pendingNewDevice : t.pendingBindExisting)}</span>
                  </div>
                  <div class="ys-adm-row__meta">
                    <span>${esc(req.device_label || t.browserDefault)}</span>
                    <span>IP: ${esc(req.ip || '-')}</span>
                    <span>${esc(formatDate(req.created_at))}</span>
                  </div>
                </div>
                <div class="ys-adm-pending-actions">
                  ${slotPicker}
                  <button type="button" class="ys-adm-btn ys-adm-btn--primary ys-adm-btn--sm" data-adm-approve-req="${esc(req.id)}" ${canApprove ? '' : 'disabled'}>${esc(t.approveBtn)}</button>
                  <button type="button" class="ys-adm-btn ys-adm-btn--danger ys-adm-btn--sm" data-adm-reject-req="${esc(req.id)}">${esc(t.rejectBtn)}</button>
                </div>
              </div>`;
          }).join('')}
        </div>
      </div>` : '';

    const dirDev = dir && dir.device;
    const directorHtml = dir ? `
      <div class="ys-adm-director-card">
        <div class="ys-adm-director-card__info">
          <div class="ys-adm-director-card__top">
            <span class="ys-adm-director-card__name">${esc(dir.display_name)}</span>
            <span class="ys-adm-slot-handle">@${esc(dir.username)}</span>
            <span class="ys-adm-badge ys-adm-badge--director">${esc(t.directorLockedBadge)}</span>
            <span class="ys-adm-badge ${dir.online ? 'ys-adm-badge--ok' : ''} ys-adm-online-pill">
              ${dir.online ? '<span class="ys-adm-pulse-dot ys-adm-pulse-dot--ok" style="width:7px;height:7px" aria-hidden="true"></span>' : ''}
              ${esc(dir.online ? t.slotOnline : t.slotOffline)}
            </span>
          </div>
          <div class="ys-adm-director-card__meta">
            <span><b>${esc(t.slotDeviceBound)}:</b> ${esc(dirDev ? dirDev.label : t.directorUnboundHint)}</span>
            ${dirDev ? `<span>IP: ${esc(dirDev.ip || '-')}</span>` : ''}
            <span>${esc(t.lastLogin)}: ${esc(formatDate(dir.last_login_at))}</span>
          </div>
          <p class="ys-adm-hint" style="margin-top:0.45rem">${esc(t.directorCliOnlyHint)}</p>
          ${(() => {
            const mail = (state.features && state.features.mail) || null;
            if (!mail) return '';
            const provList = Array.isArray(mail.providers) && mail.providers.length ? mail.providers.join(' → ').toUpperCase() : 'NONE';
            const statusText = mail.configured
              ? `${provList} → ${mail.recipient || ''}`
              : t.mailNotConfigured;
            return `
              <div style="display:flex;align-items:center;justify-content:space-between;gap:0.6rem;flex-wrap:wrap;margin-top:0.65rem;padding-top:0.65rem;border-top:1px solid rgba(217,190,137,.15)">
                <div style="font-size:0.78rem;color:#c9bfa9">
                  <b>${esc(t.mailStatusLabel)}:</b>
                  <span class="ys-adm-badge ${mail.configured ? 'ys-adm-badge--ok' : 'ys-adm-badge--danger'}" style="margin-left:0.35rem">${esc(statusText)}</span>
                  ${mail.last_error ? `<div style="color:#ff9e9e;margin-top:0.25rem;font-size:0.74rem">${esc(mail.last_error)}</div>` : ''}
                </div>
                <button type="button" class="ys-adm-btn ys-adm-btn--sm" data-adm-test-mail>${esc(t.mailTestBtn)}</button>
              </div>`;
          })()}
        </div>
      </div>` : '';

    const slotsHtml = slots.map((slot) => {
      if (!slot.occupied) {
        return `
          <div class="ys-adm-slot-card ys-adm-slot-card--empty">
            <div class="ys-adm-slot-card__head">
              <span class="ys-adm-slot-num">${esc(t.slotLabel)} #${slot.slot_number}</span>
              <span class="ys-adm-badge">${esc(t.slotEmpty)}</span>
            </div>
            <div class="ys-adm-slot-empty-body">
              <p style="margin:0">${esc(t.slotEmptyHint)}</p>
              <button type="button" class="ys-adm-btn ys-adm-btn--primary ys-adm-btn--sm" data-adm-assign-slot="${slot.slot_number}">${esc(t.slotAddBtn)}</button>
            </div>
          </div>`;
      }

      const u = slot.user;
      const dev = slot.device;
      const isFrozen = slot.status === 'frozen';
      const isAwaiting = slot.status === 'awaiting_device';
      let statusBadge = `<span class="ys-adm-badge ys-adm-badge--ok">${esc(t.slotActive)}</span>`;
      if (isFrozen) {
        statusBadge = `<span class="ys-adm-badge ys-adm-badge--warn">${esc(t.slotFrozen)}</span>`;
      } else if (isAwaiting) {
        statusBadge = `<span class="ys-adm-badge">${esc(t.slotAwaitingDevice)}</span>`;
      } else if (slot.online) {
        statusBadge = `<span class="ys-adm-badge ys-adm-badge--ok ys-adm-online-pill"><span class="ys-adm-pulse-dot ys-adm-pulse-dot--ok" style="width:7px;height:7px" aria-hidden="true"></span>${esc(t.slotOnline)}</span>`;
      }

      return `
        <div class="ys-adm-slot-card${isFrozen ? ' ys-adm-slot-card--frozen' : ''}">
          <div class="ys-adm-slot-card__head">
            <span class="ys-adm-slot-num">${esc(t.slotLabel)} #${slot.slot_number}</span>
            ${statusBadge}
          </div>
          <div class="ys-adm-slot-card__body">
            <div class="ys-adm-slot-user">
              ${esc(u.display_name)} <span class="ys-adm-slot-handle">@${esc(u.username)}</span>
            </div>
            <div class="ys-adm-slot-device">
              <div>${esc(dev ? dev.label : t.slotNoDevice)}</div>
              <div class="ys-adm-slot-device__sub">
                ${dev ? `IP: ${esc(dev.ip || '-')} · ` : ''}${esc(t.lastSeen)}: ${esc(formatDate(slot.last_seen_at || u.last_login_at))}
              </div>
            </div>
          </div>
          <div class="ys-adm-slot-actions">
            <div class="ys-adm-slot-actions__row">
              <button type="button" class="ys-adm-btn ys-adm-btn--sm" data-adm-freeze-slot="${slot.slot_number}" data-frozen="${isFrozen ? '0' : '1'}">${esc(isFrozen ? t.unfreezeBtn : t.freezeBtn)}</button>
              <button type="button" class="ys-adm-btn ys-adm-btn--sm" data-adm-edit-slot="${slot.slot_number}">${esc(t.edit)}</button>
            </div>
            <button type="button" class="ys-adm-btn ys-adm-btn--danger ys-adm-btn--sm ys-adm-btn--full" data-adm-fire-slot="${slot.slot_number}">${esc(t.fireBtn)}</button>
          </div>
        </div>`;
    }).join('');

    return `
      ${pendingHtml}
      ${directorHtml}
      <div class="ys-adm-section" style="margin-bottom:0">
        <div class="ys-adm-section__head">
          <h3 class="ys-adm-section__title">${esc(t.adminSlotsTitle)}</h3>
          <span class="ys-adm-badge">${occupiedCount}/${data.max_admins || 3} ${esc(t.roleAdmin)}</span>
        </div>
        <div class="ys-adm-slots-grid">${slotsHtml}</div>
      </div>`;
  }

  /* --- Sekme 4: Hesap ---------------------------------------------------- */
  function renderAccountTab() {
    const t = L();
    const dir = isDirector();
    return `
      ${dir ? `
        <div class="ys-adm-section">
          <div class="ys-adm-section__head"><h3 class="ys-adm-section__title">${esc(t.devicesTitle)}</h3></div>
          ${state.trustedDevice ? `
            <div class="ys-adm-alert ys-adm-alert--ok">${esc(t.thisDeviceTrusted)}</div>
          ` : `
            <div class="ys-adm-alert">
              <div style="margin-bottom:0.65rem">${esc(t.thisDeviceNotTrusted)}</div>
              <button type="button" class="ys-adm-btn ys-adm-btn--primary ys-adm-btn--sm" data-adm-trust-now>${esc(t.trustNowBtn)}</button>
            </div>
          `}
          ${state.devices.length === 0 ? `<div class="ys-adm-empty">${esc(t.noDevices)}</div>` : `
            <div class="ys-adm-list">
              ${state.devices.map((d) => `
                <div class="ys-adm-row">
                  <div class="ys-adm-row__info">
                    <div class="ys-adm-row__title">
                      ${esc(d.label || t.browserDefault)}
                      ${d.current ? `<span class="ys-adm-badge ys-adm-badge--ok" style="margin-left:0.4rem">${esc(t.thisDeviceTag)}</span>` : ''}
                    </div>
                    <div class="ys-adm-row__meta">
                      <span>IP: ${esc(d.ip || '-')}</span>
                      <span>${esc(t.lastLogin)}: ${esc(formatDate(d.last_used_at))}</span>
                    </div>
                  </div>
                  <div class="ys-adm-row__actions">
                    <span class="ys-adm-badge ys-adm-badge--director">${esc(t.directorProtected)}</span>
                  </div>
                </div>`).join('')}
            </div>
          `}
          <p class="ys-adm-hint" style="margin-top:0.65rem">${esc(t.directorCliOnlyHint)}</p>
        </div>
      ` : `
        <div class="ys-adm-section">
          <div class="ys-adm-section__head">
            <h3 class="ys-adm-section__title">${esc(t.mySlotTitle)}</h3>
            ${state.user.slot_number ? `<span class="ys-adm-badge ys-adm-badge--ok">${esc(t.slotLabel)} #${state.user.slot_number}</span>` : ''}
          </div>
          <div class="ys-adm-row">
            <div class="ys-adm-row__info">
              <div class="ys-adm-row__title">${esc(state.user.display_name)} <span class="ys-adm-slot-handle">@${esc(state.user.username)}</span></div>
              <div class="ys-adm-row__meta">
                <span>${esc(t.slotDeviceBound)}: <b>${esc(state.user.device_label || t.thisDeviceTag)}</b></span>
              </div>
            </div>
          </div>
        </div>
      `}

      <div class="ys-adm-section">
        <div class="ys-adm-section__head"><h3 class="ys-adm-section__title">${esc(t.changePwTitle)}</h3></div>
        <form id="ysAdmPwForm">
          <div class="ys-adm-grid3">
            <div class="ys-adm-field">
              <label class="ys-adm-label" for="ysPwCur">${esc(t.currentPw)}</label>
              <input class="ys-adm-input" id="ysPwCur" type="password" required autocomplete="current-password" />
            </div>
            <div class="ys-adm-field">
              <label class="ys-adm-label" for="ysPwNew">${esc(t.newPw)}</label>
              <input class="ys-adm-input" id="ysPwNew" type="password" required minlength="10" maxlength="128" autocomplete="new-password" />
            </div>
            <div class="ys-adm-field">
              <label class="ys-adm-label" for="ysPwRep">${esc(t.confirmPw)}</label>
              <input class="ys-adm-input" id="ysPwRep" type="password" required minlength="10" maxlength="128" autocomplete="new-password" />
            </div>
          </div>
          <button type="submit" class="ys-adm-btn ys-adm-btn--primary" id="ysPwSubmit">${esc(t.changePwBtn)}</button>
        </form>
      </div>`;
  }

  /* --- Sekme 5: İşlem Kaydı (Müdür) -------------------------------------- */
  function renderAuditTab() {
    const t = L();
    if (!state.audit.length) {
      return `<div class="ys-adm-empty">${esc(t.noAudit)}</div>`;
    }
    return `
      <div class="ys-adm-list">
        ${state.audit.map((item) => {
          const actLabel = (t.actions && t.actions[item.action]) || item.action;
          const who = item.username || '—';
          let sub = [];
          if (item.target) sub.push(item.target);
          if (item.details && typeof item.details === 'object') {
            if (item.details.slot) sub.push(`${t.slotLabel} #${item.details.slot}`);
            if (item.details.display_name) sub.push(item.details.display_name);
            if (item.details.name) sub.push(item.details.name);
            if (Array.isArray(item.details.changed) && item.details.changed.length) {
              const fmap = t.auditFields || {};
              sub.push(item.details.changed.map((k) => fmap[k] || k).join(', '));
            }
            if (typeof item.details.in_stock === 'boolean') {
              sub.push(item.details.in_stock ? t.inStock : t.outStock);
            }
            if (typeof item.details.on_sale === 'boolean') {
              const pctTxt = item.details.discount_percent ? ` -${item.details.discount_percent}%` : '';
              sub.push(item.details.on_sale ? `${t.saleTag}${pctTxt} ✓` : `${t.saleTag} ×`);
            }
            if (item.details.device) sub.push(item.details.device);
          }
          if (item.ip) sub.push(`IP: ${item.ip}`);
          return `
            <div class="ys-adm-audit-item">
              <span class="ys-adm-audit-ts">${esc(formatDate(item.ts))}</span>
              <span class="ys-adm-audit-who">${esc(who)}</span>
              <span class="ys-adm-audit-what">
                ${esc(actLabel)}
                ${sub.length ? `<span class="ys-adm-audit-sub">${esc(sub.join(' · '))}</span>` : ''}
              </span>
            </div>`;
        }).join('')}
      </div>
      ${state.auditHasMore ? `
        <div style="text-align:center;margin-top:1rem">
          <button type="button" class="ys-adm-btn ys-adm-btn--sm" data-adm-audit-more>${esc(t.loadMore)}</button>
        </div>` : ''}`;
  }

  /* ========================================================================
     3. ÜRÜN EDİTÖR MODALI
     ======================================================================== */
  function openProductEditor(product) {
    if (!state.user) return;
    state.editorDirty = false;
    state.pendingEditorUploads = [];
    if (product) {
      const clone = JSON.parse(JSON.stringify(product));
      clone.rooms = Array.isArray(clone.rooms) ? clone.rooms : [];
      clone.ceiling_type = clone.ceiling_type && typeof clone.ceiling_type === 'object' ? clone.ceiling_type : { tm: '', ru: '', en: '' };
      clone.control = clone.control && typeof clone.control === 'object' ? clone.control : { tm: '', ru: '', en: '' };
      clone.warranty = clone.warranty && typeof clone.warranty === 'object' ? clone.warranty : { tm: '', ru: '', en: '' };
      state.editorProduct = clone;
    } else {
      state.editorProduct = {
        id: null,
        sku: '',
        category: 'crystal',
        image: 'assets/images/studio-avize1-dual.jpg',
        gallery: [],
        glbPath: null,
        model3d: null,
        price: '',
        old_price: '',
        on_sale: false,
        power: '',
        dimensions: '',
        area: '',
        weight: '',
        drop_range: '',
        rooms: [],
        ceiling_type: { tm: '', ru: '', en: '' },
        control: { tm: '', ru: '', en: '' },
        warranty: { tm: '', ru: '', en: '' },
        name: { tm: '', ru: '', en: '' },
        material: { tm: '', ru: '', en: '' },
        desc: { tm: '', ru: '', en: '' },
        in_stock: true,
        featured: false,
        contain: false,
      };
    }
    rerenderAll();
  }

  function renderProductEditorHtml() {
    const t = L();
    const p = state.editorProduct;
    const isEdit = Boolean(p && p.id);
    const aiReady = Boolean(state.features.translate);
    const customGlb = p.glbPath && !/^OPTIMIZED\/avize(?:1|2|4|7|8)\.glb$/.test(p.glbPath) ? p.glbPath : '';
    const hasBuiltIn3d = Boolean(p.model3d && /^[12478]$/.test(String(p.model3d)));
    const hasAny3d = Boolean(customGlb || hasBuiltIn3d);
    const activeModelText = customGlb
      ? customGlb
      : hasBuiltIn3d
        ? (t[`modelBuilt${p.model3d}`] || `3D #${p.model3d}`)
        : t.modelNone;

    return `
      <div class="ys-adm-backdrop ys-adm-backdrop--top" data-adm-close="editor">
        <div class="ys-adm-modal ys-adm-modal--md" role="dialog" aria-modal="true" aria-label="${esc(isEdit ? t.editorEditTitle : t.editorAddTitle)}">
          <div class="ys-adm-head">
            <div class="ys-adm-head__left">
              <h2 class="ys-adm-head__title">${esc(isEdit ? t.editorEditTitle : t.editorAddTitle)}</h2>
            </div>
            <div class="ys-adm-head__actions">
              <button type="button" class="ys-adm-close" data-adm-close="editor" aria-label="${esc(t.close)}">&times;</button>
            </div>
          </div>
          <form id="ysAdmProdForm" style="display:flex;flex-direction:column;flex:1;min-height:0">
            <div class="ys-adm-body">
              <div class="ys-adm-grid2">
                <div class="ys-adm-field">
                  <label class="ys-adm-label">${esc(t.imageLabel)}</label>
                  <div class="ys-adm-media-box">
                    <img class="ys-adm-media-preview" id="ysEdImgPrev" src="${esc(p.image || '')}" alt="" />
                    <div class="ys-adm-media-meta">
                      <span class="ys-adm-path" id="ysEdImgPath">${esc(p.image || '')}</span>
                      <input type="hidden" id="ysEdImg" value="${esc(p.image || '')}" />
                      <label class="ys-adm-btn ys-adm-btn--sm">
                        ${esc(t.uploadImage)} (${esc(t.maxMbPrefix)} ${state.features.limits.image_mb} MB)
                        <input type="file" accept="image/jpeg,image/png,image/webp" hidden data-adm-upload-target="prod-image" />
                      </label>
                    </div>
                  </div>
                </div>

                <div class="ys-adm-field">
                  <label class="ys-adm-label" for="ysEdModel3d">${esc(t.modelLabel)}</label>
                  <div class="ys-adm-3d-box">
                    <select class="ys-adm-select" id="ysEdModel3d" style="margin-bottom:0.5rem">
                      <option value=""${!hasBuiltIn3d ? ' selected' : ''}>${esc(t.modelNone)}</option>
                      <option value="1"${p.model3d === '1' ? ' selected' : ''}>${esc(t.modelBuilt1)}</option>
                      <option value="2"${p.model3d === '2' ? ' selected' : ''}>${esc(t.modelBuilt2)}</option>
                      <option value="4"${p.model3d === '4' ? ' selected' : ''}>${esc(t.modelBuilt4)}</option>
                      <option value="7"${p.model3d === '7' ? ' selected' : ''}>${esc(t.modelBuilt7)}</option>
                      <option value="8"${p.model3d === '8' ? ' selected' : ''}>${esc(t.modelBuilt8)}</option>
                    </select>
                    <div style="display:flex;align-items:center;gap:0.45rem;flex-wrap:wrap">
                      <label class="ys-adm-btn ys-adm-btn--sm ys-adm-btn--3d" id="ysEdGlbUploadBtn">
                        <span id="ysEdGlbUploadText">${esc(hasAny3d ? t.replaceGlb : t.uploadGlb)} (${esc(t.maxMbPrefix)} ${state.features.limits.model_mb} MB)</span>
                        <input type="file" accept=".glb" hidden data-adm-upload-target="prod-model" />
                      </label>
                      <button type="button" class="ys-adm-btn ys-adm-btn--sm ys-adm-btn--danger" id="ysEdGlbClear" data-adm-clear-glb${hasAny3d ? '' : ' hidden'}>${esc(t.deleteGlb)}</button>
                      <button type="button" class="ys-adm-btn ys-adm-btn--sm" id="ysEdGlbRestore" data-adm-restore-glb hidden>${esc(t.modelRestorePrev)}</button>
                    </div>
                    <input type="hidden" id="ysEdGlbPath" value="${esc(customGlb)}" />
                    <input type="hidden" id="ysEdOrigModel3d" value="${esc(hasBuiltIn3d ? String(p.model3d) : '')}" />
                    <input type="hidden" id="ysEdOrigGlbPath" value="${esc(customGlb)}" />
                    <span class="ys-adm-path" id="ysEdGlbLabel" title="${esc(activeModelText)}">${esc(activeModelText)}</span>
                  </div>
                </div>
              </div>

              <div class="ys-adm-grid2">
                <div class="ys-adm-field">
                  <label class="ys-adm-label" for="ysEdCat">${esc(t.category)}</label>
                  <select class="ys-adm-select" id="ysEdCat">
                    <option value="crystal"${p.category === 'crystal' ? ' selected' : ''}>${esc(t.catCrystal)}</option>
                    <option value="modern"${p.category === 'modern' ? ' selected' : ''}>${esc(t.catModern)}</option>
                    <option value="duplex"${p.category === 'duplex' ? ' selected' : ''}>${esc(t.catDuplex)}</option>
                    <option value="sconce"${p.category === 'sconce' ? ' selected' : ''}>${esc(t.catSconce)}</option>
                  </select>
                </div>
                <div class="ys-adm-field">
                  <label class="ys-adm-label" for="ysEdSku">${esc(t.sku)}</label>
                  <input class="ys-adm-input" id="ysEdSku" value="${esc(p.sku || '')}" maxlength="40" placeholder="YS-KR-810" />
                </div>
              </div>

              <div class="ys-adm-grid2">
                <div class="ys-adm-field">
                  <label class="ys-adm-label" for="ysEdPrice">${esc(t.price)}</label>
                  <input class="ys-adm-input" id="ysEdPrice" value="${esc(p.price || '')}" maxlength="40" placeholder="16 800 TMT" />
                </div>
                <div class="ys-adm-field">
                  <label class="ys-adm-label" for="ysEdOldPrice">${esc(t.oldPrice)}</label>
                  <input class="ys-adm-input" id="ysEdOldPrice" value="${esc(p.old_price || '')}" maxlength="40" placeholder="19 500 TMT" />
                </div>
              </div>

              ${(() => {
                const initPct = getProductDiscountPct(p) || (p.on_sale ? 15 : 0);
                return `
                  <div class="ys-adm-ed-sale-box" id="ysEdSaleBalancer"${p.on_sale ? '' : ' hidden'}>
                    <div class="ys-adm-ed-sale-box__head">
                      <span class="ys-adm-ed-sale-box__title">${esc(t.saleBalancerTitle)}</span>
                      <div class="ys-adm-pct-input-wrap">
                        <span>-</span>
                        <input type="number" class="ys-adm-pct-num" id="ysEdSalePctNum" min="1" max="95" value="${initPct || 15}" />
                        <span>%</span>
                      </div>
                    </div>
                    <input type="range" class="ys-adm-steam-range" id="ysEdSalePctRange" min="1" max="95" step="1" value="${initPct || 15}" />
                    <div class="ys-adm-preset-row">
                      ${[10, 15, 20, 25, 30, 40, 50].map((val) =>
                        `<button type="button" class="ys-adm-preset-chip${initPct === val ? ' is-active' : ''}" data-ed-sale-preset="${val}">-${val}%</button>`
                      ).join('')}
                    </div>
                  </div>`;
              })()}

              <div class="ys-adm-grid3">
                <div class="ys-adm-field">
                  <label class="ys-adm-label" for="ysEdPower">${esc(t.power)}</label>
                  <input class="ys-adm-input" id="ysEdPower" value="${esc(p.power || '')}" maxlength="80" placeholder="110W · 3000K–6000K LED" />
                </div>
                <div class="ys-adm-field">
                  <label class="ys-adm-label" for="ysEdDim">${esc(t.dimensions)}</label>
                  <input class="ys-adm-input" id="ysEdDim" value="${esc(p.dimensions || '')}" maxlength="80" placeholder="Ø 80 × 75 sm" />
                </div>
                <div class="ys-adm-field">
                  <label class="ys-adm-label" for="ysEdArea">${esc(t.area)}</label>
                  <input class="ys-adm-input" id="ysEdArea" value="${esc(p.area || '')}" maxlength="40" placeholder="30–45 m²" />
                </div>
              </div>

              <div class="ys-adm-grid2">
                <div class="ys-adm-field">
                  <label class="ys-adm-label" for="ysEdWeight">${esc(t.weight)}</label>
                  <input class="ys-adm-input" id="ysEdWeight" value="${esc(p.weight || '')}" maxlength="40" placeholder="~16 kg" />
                </div>
                <div class="ys-adm-field">
                  <label class="ys-adm-label" for="ysEdDrop">${esc(t.dropRange)}</label>
                  <input class="ys-adm-input" id="ysEdDrop" value="${esc(p.drop_range || '')}" maxlength="80" placeholder="75–135 sm" />
                </div>
              </div>

              <div class="ys-adm-field">
                <label class="ys-adm-label">${esc(t.galleryLabel)} <span style="opacity:.7">(${esc(t.galleryMaxHint)})</span></label>
                <div id="ysEdGalleryList" style="display:flex;flex-wrap:wrap;gap:0.5rem;margin-bottom:0.45rem">
                  ${(Array.isArray(p.gallery) ? p.gallery : []).map((gurl, gi) => `
                    <div class="ys-adm-gal-item" data-gal-url="${esc(gurl)}" style="position:relative;width:62px;height:62px;border-radius:10px;overflow:hidden;border:1px solid rgba(217,190,137,.3)">
                      <img src="${esc(gurl)}" alt="" style="width:100%;height:100%;object-fit:cover" />
                      <button type="button" data-adm-remove-gal="${gi}" style="position:absolute;top:2px;right:2px;width:20px;height:20px;border-radius:50%;background:rgba(0,0,0,.78);color:#fff;font-size:12px;line-height:1">&times;</button>
                    </div>`).join('')}
                </div>
                <div style="display:flex;align-items:center;gap:0.5rem;flex-wrap:wrap">
                  <label class="ys-adm-btn ys-adm-btn--sm">
                    ${esc(t.addGalleryPhoto)}
                    <input type="file" accept="image/jpeg,image/png,image/webp" hidden data-adm-upload-target="prod-gallery" />
                  </label>
                </div>
              </div>

              <div class="ys-adm-field">
                <label class="ys-adm-label">${esc(t.roomsLabel)}</label>
                <div class="ys-adm-rooms-grid">
                  ${[
                    { k: 'living', lbl: t.roomLiving },
                    { k: 'dining', lbl: t.roomDining },
                    { k: 'bedroom', lbl: t.roomBedroom },
                    { k: 'duplex', lbl: t.roomDuplex },
                    { k: 'hallway', lbl: t.roomHallway },
                  ].map((rm) => {
                    const checked = Array.isArray(p.rooms) && p.rooms.includes(rm.k);
                    return `<label class="ys-adm-check" style="margin:0"><input type="checkbox" data-ed-room="${rm.k}"${checked ? ' checked' : ''} /><span>${esc(rm.lbl)}</span></label>`;
                  }).join('')}
                </div>
              </div>

              <div style="display:flex;flex-wrap:wrap;gap:1.1rem;margin:0.2rem 0 0.9rem">
                <label class="ys-adm-check" style="margin:0"><input type="checkbox" id="ysEdStock"${p.in_stock !== false ? ' checked' : ''} /><span>${esc(t.inStock)}</span></label>
                <label class="ys-adm-check" style="margin:0"><input type="checkbox" id="ysEdOnSale"${p.on_sale ? ' checked' : ''} /><span>${esc(t.onSale)}</span></label>
                <label class="ys-adm-check" style="margin:0"><input type="checkbox" id="ysEdFeatured"${p.featured ? ' checked' : ''} /><span>${esc(t.featured)}</span></label>
                <label class="ys-adm-check" style="margin:0"><input type="checkbox" id="ysEdContain"${p.contain ? ' checked' : ''} /><span>${esc(t.containImg)}</span></label>
              </div>

              <div class="ys-adm-section" style="margin-bottom:0">
                <div class="ys-adm-section__head">
                  <h3 class="ys-adm-section__title">TM / RU / EN</h3>
                  <button type="button" class="ys-adm-btn ys-adm-btn--sm" id="ysEdAiBtn" data-adm-ai-product ${aiReady ? '' : `disabled title="${esc(t.aiDisabledHint)}"`}>${esc(t.aiTranslate)}</button>
                </div>
                <div class="ys-adm-grid3">
                  <div class="ys-adm-field"><label class="ys-adm-label" for="ysEdNameTm">${esc(t.nameTm)}</label><input class="ys-adm-input" id="ysEdNameTm" value="${esc(p.name?.tm || '')}" required maxlength="120" /></div>
                  <div class="ys-adm-field"><label class="ys-adm-label" for="ysEdNameRu">${esc(t.nameRu)}</label><input class="ys-adm-input" id="ysEdNameRu" value="${esc(p.name?.ru || '')}" maxlength="120" /></div>
                  <div class="ys-adm-field"><label class="ys-adm-label" for="ysEdNameEn">${esc(t.nameEn)}</label><input class="ys-adm-input" id="ysEdNameEn" value="${esc(p.name?.en || '')}" maxlength="120" /></div>
                </div>
                <div class="ys-adm-grid3">
                  <div class="ys-adm-field"><label class="ys-adm-label" for="ysEdMatTm">${esc(t.matTm)}</label><input class="ys-adm-input" id="ysEdMatTm" value="${esc(p.material?.tm || '')}" maxlength="300" /></div>
                  <div class="ys-adm-field"><label class="ys-adm-label" for="ysEdMatRu">${esc(t.matRu)}</label><input class="ys-adm-input" id="ysEdMatRu" value="${esc(p.material?.ru || '')}" maxlength="300" /></div>
                  <div class="ys-adm-field"><label class="ys-adm-label" for="ysEdMatEn">${esc(t.matEn)}</label><input class="ys-adm-input" id="ysEdMatEn" value="${esc(p.material?.en || '')}" maxlength="300" /></div>
                </div>
                <div class="ys-adm-grid3">
                  <div class="ys-adm-field"><label class="ys-adm-label" for="ysEdDescTm">${esc(t.descTm)}</label><textarea class="ys-adm-textarea" id="ysEdDescTm" maxlength="2000">${esc(p.desc?.tm || '')}</textarea></div>
                  <div class="ys-adm-field"><label class="ys-adm-label" for="ysEdDescRu">${esc(t.descRu)}</label><textarea class="ys-adm-textarea" id="ysEdDescRu" maxlength="2000">${esc(p.desc?.ru || '')}</textarea></div>
                  <div class="ys-adm-field"><label class="ys-adm-label" for="ysEdDescEn">${esc(t.descEn)}</label><textarea class="ys-adm-textarea" id="ysEdDescEn" maxlength="2000">${esc(p.desc?.en || '')}</textarea></div>
                </div>

                <details class="ys-adm-extra-specs"${(p.ceiling_type?.tm || p.control?.tm || p.warranty?.tm) ? ' open' : ''}>
                  <summary class="ys-adm-extra-specs__summary">${esc(t.extraSpecsTitle)}</summary>
                  <div class="ys-adm-extra-specs__body">
                    <div class="ys-adm-field">
                      <label class="ys-adm-label">${esc(t.ceilingType)}</label>
                      <div class="ys-adm-grid3">
                        <input class="ys-adm-input" id="ysEdCeilTm" value="${esc(p.ceiling_type?.tm || '')}" maxlength="220" placeholder="TM" />
                        <input class="ys-adm-input" id="ysEdCeilRu" value="${esc(p.ceiling_type?.ru || '')}" maxlength="220" placeholder="RU" />
                        <input class="ys-adm-input" id="ysEdCeilEn" value="${esc(p.ceiling_type?.en || '')}" maxlength="220" placeholder="EN" />
                      </div>
                    </div>
                    <div class="ys-adm-field">
                      <label class="ys-adm-label">${esc(t.controlLabel)}</label>
                      <div class="ys-adm-grid3">
                        <input class="ys-adm-input" id="ysEdCtrlTm" value="${esc(p.control?.tm || '')}" maxlength="220" placeholder="TM" />
                        <input class="ys-adm-input" id="ysEdCtrlRu" value="${esc(p.control?.ru || '')}" maxlength="220" placeholder="RU" />
                        <input class="ys-adm-input" id="ysEdCtrlEn" value="${esc(p.control?.en || '')}" maxlength="220" placeholder="EN" />
                      </div>
                    </div>
                    <div class="ys-adm-field" style="margin-bottom:0">
                      <label class="ys-adm-label">${esc(t.warrantyLabel)}</label>
                      <div class="ys-adm-grid3">
                        <input class="ys-adm-input" id="ysEdWarrTm" value="${esc(p.warranty?.tm || '')}" maxlength="220" placeholder="TM" />
                        <input class="ys-adm-input" id="ysEdWarrRu" value="${esc(p.warranty?.ru || '')}" maxlength="220" placeholder="RU" />
                        <input class="ys-adm-input" id="ysEdWarrEn" value="${esc(p.warranty?.en || '')}" maxlength="220" placeholder="EN" />
                      </div>
                    </div>
                  </div>
                </details>
              </div>
            </div>
            <div class="ys-adm-foot">
              <button type="button" class="ys-adm-btn" data-adm-close="editor">${esc(t.cancel)}</button>
              <button type="submit" class="ys-adm-btn ys-adm-btn--primary" id="ysEdSaveBtn">${esc(t.save)}</button>
            </div>
          </form>
        </div>
      </div>`;
  }

  /* ========================================================================
     3B. AKSİÝA GOŞ & STEAM FIYAT DENKLEME MODALI
     ======================================================================== */
  async function openSaleModal(productId) {
    if (!state.user) return;
    let list = getAllKnownProducts();
    if (!list.length) {
      try {
        const res = await api('/api/admin/products');
        state.products = res.products || [];
        list = state.products;
      } catch (err) {
        toast(errMsg(err), 'error');
        return;
      }
    }

    if (productId) {
      const prod = list.find((p) => p.id === productId);
      if (!prod) return;
      const onSale = Boolean(prod.on_sale);
      const oldN = parsePriceNum(prod.old_price);
      const curN = parsePriceNum(prod.price);
      const baseNum = onSale && oldN > 0 ? oldN : curN;
      const suffix = extractPriceSuffix(prod.old_price || prod.price);
      const initPct = onSale ? (getProductDiscountPct(prod) || 15) : 15;
      const saleNum = onSale && oldN > curN && curN > 0
        ? curN
        : computeDiscountedNum(baseNum, initPct, 0);
      state.saleModal = {
        mode: 'single',
        productId: prod.id,
        selectedIds: [prod.id],
        search: '',
        catFilter: 'all',
        percent: initPct,
        roundStep: 0,
        basePriceNum: baseNum,
        salePriceNum: saleNum,
        suffix,
        saving: false,
      };
    } else {
      state.saleModal = {
        mode: 'picker',
        productId: null,
        selectedIds: [],
        search: '',
        catFilter: 'not_sale',
        percent: 20,
        roundStep: 0,
        basePriceNum: 0,
        salePriceNum: 0,
        suffix: 'TMT',
        saving: false,
      };
    }
    rerenderAll();
  }

  function getFilteredSalePickerProducts(m) {
    const all = getAllKnownProducts();
    const q = (m.search || '').trim().toLowerCase();
    return all.filter((p) => {
      if (m.catFilter === 'not_sale' && p.on_sale) return false;
      if (m.catFilter === 'on_sale' && !p.on_sale) return false;
      if (!['all', 'not_sale', 'on_sale'].includes(m.catFilter) && p.category !== m.catFilter) return false;
      if (q) {
        const hay = [p.sku, p.name?.tm, p.name?.ru, p.name?.en, p.price].join(' ').toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function renderSaleModalHtml() {
    const t = L();
    const m = state.saleModal;
    if (!m) return '';
    const all = getAllKnownProducts();
    const presets = [5, 10, 15, 20, 25, 30, 40, 50];
    const fillPct = Math.max(0, Math.min(100, ((m.percent - 1) / 94) * 100));

    if (m.mode === 'single') {
      const prod = all.find((p) => p.id === m.productId);
      if (!prod) return '';
      const title = (prod.name && (prod.name[state.lang] || prod.name.tm)) || prod.id;
      const isAlreadySale = Boolean(prod.on_sale);
      const savedAmt = Math.max(0, m.basePriceNum - m.salePriceNum);
      const actualPct = m.basePriceNum > m.salePriceNum && m.salePriceNum > 0
        ? Math.max(1, Math.min(95, Math.round(((m.basePriceNum - m.salePriceNum) / m.basePriceNum) * 100)))
        : m.percent;

      return `
        <div class="ys-adm-backdrop ys-adm-backdrop--top" data-adm-close="sale">
          <div class="ys-adm-modal ys-adm-modal--md" role="dialog" aria-modal="true" aria-label="${esc(isAlreadySale ? t.saleModalEditTitle : t.saleModalTitle)}">
            <div class="ys-adm-head">
              <div class="ys-adm-head__left">
                <h2 class="ys-adm-head__title">${esc(isAlreadySale ? t.saleModalEditTitle : t.saleModalTitle)}</h2>
              </div>
              <div class="ys-adm-head__actions">
                <button type="button" class="ys-adm-close" data-adm-close="sale" aria-label="${esc(t.close)}">&times;</button>
              </div>
            </div>
            <form id="ysAdmSaleForm" style="display:flex;flex-direction:column;flex:1;min-height:0">
              <div class="ys-adm-body">
                <div class="ys-adm-sale-prod-head">
                  <img class="ys-adm-row__thumb" src="${esc(prod.image)}" alt="" />
                  <div class="ys-adm-row__info">
                    <div class="ys-adm-row__title">${esc(title)}</div>
                    <div class="ys-adm-row__meta">
                      ${prod.sku ? `<span>${esc(prod.sku)}</span>` : ''}
                      <span>${esc(catName(prod.category))}</span>
                      ${isAlreadySale ? `<span class="ys-adm-badge ys-adm-badge--danger">${esc(t.saleTag)}</span>` : ''}
                    </div>
                  </div>
                </div>

                <!-- Steam-Style Discount % Controller -->
                <div class="ys-adm-steam-box">
                  <div class="ys-adm-steam-box__top">
                    <label class="ys-adm-label" style="margin:0" for="ysSalePctSlider">${esc(t.salePctLabel)}</label>
                    <div class="ys-adm-pct-input-wrap ys-adm-pct-input-wrap--lg">
                      <span>-</span>
                      <input type="number" class="ys-adm-pct-num" id="ysSalePctInput" min="1" max="95" value="${m.percent}" />
                      <span>%</span>
                    </div>
                  </div>
                  <div class="ys-adm-steam-track-wrap">
                    <div class="ys-adm-steam-track"></div>
                    <div class="ys-adm-steam-fill" id="ysSalePctFill" style="width:${fillPct}%"></div>
                    <input type="range" class="ys-adm-steam-range" id="ysSalePctSlider" min="1" max="95" step="1" value="${m.percent}" />
                  </div>
                  <div class="ys-adm-preset-row">
                    ${presets.map((val) =>
                      `<button type="button" class="ys-adm-preset-chip${m.percent === val ? ' is-active' : ''}" data-sale-preset="${val}">-${val}%</button>`
                    ).join('')}
                  </div>
                </div>

                <!-- 3-Way Synchronized Price Balancer -->
                <div class="ys-adm-grid2" style="margin-top:0.9rem">
                  <div class="ys-adm-field">
                    <label class="ys-adm-label" for="ysSaleBasePrice">${esc(t.saleBasePriceLabel)} (${esc(m.suffix)})</label>
                    <input type="number" class="ys-adm-input ys-adm-price-num" id="ysSaleBasePrice" min="0" step="50" value="${m.basePriceNum}" />
                  </div>
                  <div class="ys-adm-field">
                    <label class="ys-adm-label" for="ysSaleNewPrice">${esc(t.saleNewPriceLabel)} (${esc(m.suffix)})</label>
                    <input type="number" class="ys-adm-input ys-adm-price-num ys-adm-price-num--sale" id="ysSaleNewPrice" min="0" step="50" value="${m.salePriceNum}" />
                  </div>
                </div>

                <div class="ys-adm-round-row">
                  <span class="ys-adm-round-row__label">${esc(t.saleRoundLabel)}</span>
                  <div class="ys-adm-round-group">
                    ${[
                      { v: 0, lbl: t.saleRoundExact },
                      { v: 50, lbl: '50 TMT' },
                      { v: 100, lbl: '100 TMT' },
                    ].map((opt) =>
                      `<button type="button" class="ys-adm-preset-chip${m.roundStep === opt.v ? ' is-active' : ''}" data-sale-round="${opt.v}">${esc(opt.lbl)}</button>`
                    ).join('')}
                  </div>
                </div>

                <!-- Live Steam-Style Preview Card -->
                <div class="ys-adm-steam-preview">
                  <div class="ys-adm-steam-preview__label">${esc(t.salePreviewLabel)}</div>
                  <div class="ys-adm-steam-preview__body">
                    <div class="ys-adm-steam-tag">
                      <span class="ys-adm-steam-tag__pct" id="ysSalePreviewPct">-${actualPct}%</span>
                      <div class="ys-adm-steam-tag__prices">
                        <s id="ysSalePreviewOld">${esc(formatPriceVal(m.basePriceNum, m.suffix))}</s>
                        <strong id="ysSalePreviewNew">${esc(formatPriceVal(m.salePriceNum, m.suffix))}</strong>
                      </div>
                    </div>
                    <div class="ys-adm-steam-preview__save">
                      <span>${esc(t.saleSavingsLabel)}</span>
                      <strong id="ysSalePreviewSavings">${esc(formatPriceVal(savedAmt, m.suffix))}</strong>
                    </div>
                  </div>
                </div>
              </div>
              <div class="ys-adm-foot" style="justify-content:space-between;flex-wrap:wrap">
                <div>
                  ${isAlreadySale
                    ? `<button type="button" class="ys-adm-btn ys-adm-btn--danger" id="ysSaleRemoveBtn" data-sale-remove-single>${esc(t.saleRemoveBtn)}</button>`
                    : `<button type="button" class="ys-adm-btn" data-adm-close="sale">${esc(t.cancel)}</button>`}
                </div>
                <div style="display:flex;gap:0.55rem">
                  ${isAlreadySale ? `<button type="button" class="ys-adm-btn" data-adm-close="sale">${esc(t.cancel)}</button>` : ''}
                  <button type="submit" class="ys-adm-btn ys-adm-btn--sale" id="ysSaleSaveBtn" ${m.saving ? 'disabled' : ''}>
                    ${m.saving ? esc(t.saving) : `${esc(t.saleApplyBtn)} (-${actualPct}%)`}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>`;
    }

    // Picker / Bulk Campaign Mode ("+ Aksiýa goş")
    const filtered = getFilteredSalePickerProducts(m);
    const selectedSet = new Set(m.selectedIds || []);
    const selectedCount = selectedSet.size;
    const anySelectedOnSale = all.some((p) => selectedSet.has(p.id) && p.on_sale);

    return `
      <div class="ys-adm-backdrop ys-adm-backdrop--top" data-adm-close="sale">
        <div class="ys-adm-modal" role="dialog" aria-modal="true" aria-label="${esc(t.saleModalTitle)}">
          <div class="ys-adm-head">
            <div class="ys-adm-head__left">
              <h2 class="ys-adm-head__title">${esc(t.saleModalTitle)}</h2>
              <span class="ys-adm-badge ys-adm-badge--danger" id="ysSaleSelectedBadge">${selectedCount} ${esc(t.saleSelectedWord)}</span>
            </div>
            <div class="ys-adm-head__actions">
              <button type="button" class="ys-adm-close" data-adm-close="sale" aria-label="${esc(t.close)}">&times;</button>
            </div>
          </div>
          <form id="ysAdmSaleForm" style="display:flex;flex-direction:column;flex:1;min-height:0">
            <div class="ys-adm-body">
              <p class="ys-adm-pick-hint">${esc(t.salePickHint)}</p>

              <!-- Steam-Style Discount % Controller -->
              <div class="ys-adm-steam-box">
                <div class="ys-adm-steam-box__top">
                  <label class="ys-adm-label" style="margin:0" for="ysSalePctSlider">${esc(t.salePctLabel)}</label>
                  <div class="ys-adm-pct-input-wrap ys-adm-pct-input-wrap--lg">
                    <span>-</span>
                    <input type="number" class="ys-adm-pct-num" id="ysSalePctInput" min="1" max="95" value="${m.percent}" />
                    <span>%</span>
                  </div>
                </div>
                <div class="ys-adm-steam-track-wrap">
                  <div class="ys-adm-steam-track"></div>
                  <div class="ys-adm-steam-fill" id="ysSalePctFill" style="width:${fillPct}%"></div>
                  <input type="range" class="ys-adm-steam-range" id="ysSalePctSlider" min="1" max="95" step="1" value="${m.percent}" />
                </div>
                <div class="ys-adm-steam-box__bottom">
                  <div class="ys-adm-preset-row">
                    ${presets.map((val) =>
                      `<button type="button" class="ys-adm-preset-chip${m.percent === val ? ' is-active' : ''}" data-sale-preset="${val}">-${val}%</button>`
                    ).join('')}
                  </div>
                  <div class="ys-adm-round-group">
                    ${[
                      { v: 0, lbl: t.saleRoundExact },
                      { v: 50, lbl: '50 TMT' },
                      { v: 100, lbl: '100 TMT' },
                    ].map((opt) =>
                      `<button type="button" class="ys-adm-preset-chip${m.roundStep === opt.v ? ' is-active' : ''}" data-sale-round="${opt.v}">${esc(opt.lbl)}</button>`
                    ).join('')}
                  </div>
                </div>
              </div>

              <!-- Filter & Quick Category Selection -->
              <div class="ys-adm-sale-picker-bar">
                <input type="search" class="ys-adm-input" id="ysSaleSearch" value="${esc(m.search)}" placeholder="${esc(t.searchPlaceholder)}" />
                <div class="ys-adm-sale-picker-cats">
                  ${[
                    { id: 'not_sale', lbl: t.saleFilterNotSale },
                    { id: 'all', lbl: t.allCats },
                    { id: 'on_sale', lbl: t.saleFilterOnSale },
                    { id: 'crystal', lbl: t.catCrystal },
                    { id: 'modern', lbl: t.catModern },
                    { id: 'duplex', lbl: t.catDuplex },
                    { id: 'sconce', lbl: t.catSconce },
                  ].map((c) =>
                    `<button type="button" class="ys-adm-preset-chip${m.catFilter === c.id ? ' is-active' : ''}" data-sale-cat="${c.id}">${esc(c.lbl)}</button>`
                  ).join('')}
                </div>
                <div class="ys-adm-sale-picker-bulk">
                  <button type="button" class="ys-adm-btn ys-adm-btn--sm" data-sale-select-all>${esc(t.saleSelectAll)} (${filtered.length})</button>
                  <button type="button" class="ys-adm-btn ys-adm-btn--sm" data-sale-clear-sel>${esc(t.saleClearSel)}</button>
                </div>
              </div>

              <!-- Product Checklist with Live Discount Preview -->
              <div class="ys-adm-sale-picker-list">
                ${filtered.length === 0 ? `<div class="ys-adm-empty">${esc(t.noProducts)}</div>` : filtered.map((p) => {
                  const title = (p.name && (p.name[state.lang] || p.name.tm)) || p.id;
                  const checked = selectedSet.has(p.id);
                  const baseN = parsePriceNum(p.old_price) > 0 && p.on_sale ? parsePriceNum(p.old_price) : parsePriceNum(p.price);
                  const suf = extractPriceSuffix(p.old_price || p.price);
                  const newN = computeDiscountedNum(baseN, m.percent, m.roundStep);
                  const curPct = getProductDiscountPct(p);
                  return `
                    <label class="ys-adm-sale-pick-row${checked ? ' is-selected' : ''}" data-sale-row-id="${esc(p.id)}">
                      <input type="checkbox" class="ys-adm-sale-pick-chk" data-sale-pick-id="${esc(p.id)}"${checked ? ' checked' : ''} />
                      <img class="ys-adm-sale-pick-thumb" src="${esc(p.image)}" alt="" loading="lazy" />
                      <div class="ys-adm-sale-pick-info">
                        <div class="ys-adm-row__title">${esc(title)}</div>
                        <div class="ys-adm-row__meta">
                          ${p.sku ? `<span>${esc(p.sku)}</span>` : ''}
                          <span>${esc(catName(p.category))}</span>
                          ${p.on_sale ? `<span class="ys-adm-badge ys-adm-badge--danger">${esc(t.saleTag)}${curPct > 0 ? ` -${curPct}%` : ''}</span>` : ''}
                        </div>
                      </div>
                      <div class="ys-adm-sale-pick-preview" data-sale-preview-id="${esc(p.id)}" data-base-num="${baseN}" data-suffix="${esc(suf)}">
                        ${baseN > 1
                          ? `<span class="ys-adm-sale-pick-old">${esc(formatPriceVal(baseN, suf))}</span>
                             <span class="ys-adm-sale-pick-arrow">→</span>
                             <strong class="ys-adm-sale-pick-new">${esc(formatPriceVal(newN, suf))}</strong>`
                          : `<span>${esc(p.price || '—')}</span>`}
                      </div>
                    </label>`;
                }).join('')}
              </div>
            </div>
            <div class="ys-adm-foot" style="justify-content:space-between;flex-wrap:wrap">
              <div>
                ${anySelectedOnSale
                  ? `<button type="button" class="ys-adm-btn ys-adm-btn--danger" id="ysSaleRemoveBulkBtn" data-sale-remove-bulk>${esc(t.saleRemoveBulkBtn)} (${selectedCount})</button>`
                  : `<button type="button" class="ys-adm-btn" data-adm-close="sale">${esc(t.cancel)}</button>`}
              </div>
              <div style="display:flex;gap:0.55rem">
                ${anySelectedOnSale ? `<button type="button" class="ys-adm-btn" data-adm-close="sale">${esc(t.cancel)}</button>` : ''}
                <button type="submit" class="ys-adm-btn ys-adm-btn--sale" id="ysSaleSaveBtn" ${selectedCount === 0 || m.saving ? 'disabled' : ''}>
                  ${m.saving ? esc(t.saving) : `${esc(t.addSaleBtn)} (${selectedCount} · -${m.percent}%)`}
                </button>
              </div>
            </div>
          </form>
        </div>
      </div>`;
  }

  function syncSaleModalDom() {
    const m = state.saleModal;
    if (!m || !rootEl) return;
    const t = L();
    const fillPct = Math.max(0, Math.min(100, ((m.percent - 1) / 94) * 100));
    const fillEl = document.getElementById('ysSalePctFill');
    if (fillEl) fillEl.style.width = `${fillPct}%`;

    const sliderEl = document.getElementById('ysSalePctSlider');
    if (sliderEl && Number(sliderEl.value) !== m.percent) sliderEl.value = String(m.percent);
    const numEl = document.getElementById('ysSalePctInput');
    if (numEl && document.activeElement !== numEl) numEl.value = String(m.percent);

    rootEl.querySelectorAll('[data-sale-preset]').forEach((btn) => {
      btn.classList.toggle('is-active', Number(btn.getAttribute('data-sale-preset')) === m.percent);
    });
    rootEl.querySelectorAll('[data-sale-round]').forEach((btn) => {
      btn.classList.toggle('is-active', Number(btn.getAttribute('data-sale-round')) === m.roundStep);
    });

    if (m.mode === 'single') {
      const baseEl = document.getElementById('ysSaleBasePrice');
      const newEl = document.getElementById('ysSaleNewPrice');
      if (baseEl && document.activeElement !== baseEl) baseEl.value = String(m.basePriceNum);
      if (newEl && document.activeElement !== newEl) newEl.value = String(m.salePriceNum);

      const savedAmt = Math.max(0, m.basePriceNum - m.salePriceNum);
      const actualPct = m.basePriceNum > m.salePriceNum && m.salePriceNum > 0
        ? Math.max(1, Math.min(95, Math.round(((m.basePriceNum - m.salePriceNum) / m.basePriceNum) * 100)))
        : m.percent;
      const pPct = document.getElementById('ysSalePreviewPct');
      const pOld = document.getElementById('ysSalePreviewOld');
      const pNew = document.getElementById('ysSalePreviewNew');
      const pSav = document.getElementById('ysSalePreviewSavings');
      const saveBtn = document.getElementById('ysSaleSaveBtn');
      if (pPct) pPct.textContent = `-${actualPct}%`;
      if (pOld) pOld.textContent = formatPriceVal(m.basePriceNum, m.suffix);
      if (pNew) pNew.textContent = formatPriceVal(m.salePriceNum, m.suffix);
      if (pSav) pSav.textContent = formatPriceVal(savedAmt, m.suffix);
      if (saveBtn && !m.saving) saveBtn.textContent = `${t.saleApplyBtn} (-${actualPct}%)`;
    } else {
      rootEl.querySelectorAll('[data-sale-preview-id]').forEach((el) => {
        const baseN = Number(el.getAttribute('data-base-num')) || 0;
        const suf = el.getAttribute('data-suffix') || 'TMT';
        if (baseN > 1) {
          const newN = computeDiscountedNum(baseN, m.percent, m.roundStep);
          const newStrong = el.querySelector('.ys-adm-sale-pick-new');
          if (newStrong) newStrong.textContent = formatPriceVal(newN, suf);
        }
      });
      const selectedCount = (m.selectedIds || []).length;
      const badgeEl = document.getElementById('ysSaleSelectedBadge');
      if (badgeEl) badgeEl.textContent = `${selectedCount} ${t.saleSelectedWord}`;
      const saveBtn = document.getElementById('ysSaleSaveBtn');
      if (saveBtn && !m.saving) {
        saveBtn.disabled = selectedCount === 0;
        saveBtn.textContent = `${t.addSaleBtn} (${selectedCount} · -${m.percent}%)`;
      }
    }
  }

  function applyLocalProductsUpdate(updatedList) {
    const app = getApp();
    (updatedList || []).forEach((prod) => {
      const idx = state.products.findIndex((p) => p.id === prod.id);
      if (idx !== -1) state.products[idx] = prod;
      if (app && typeof app.upsertProduct === 'function') app.upsertProduct(prod);
    });
  }

  async function applySaleModalSubmit() {
    const m = state.saleModal;
    if (!m || m.saving) return;
    m.saving = true;
    const btn = document.getElementById('ysSaleSaveBtn');
    if (btn) {
      btn.disabled = true;
      btn.textContent = L().saving;
    }
    try {
      if (m.mode === 'single') {
        const payload = {
          on_sale: true,
          discount_percent: m.percent,
          round_step: m.roundStep,
        };
        if (m.basePriceNum > 0) payload.old_price = formatPriceVal(m.basePriceNum, m.suffix);
        if (m.salePriceNum > 0) payload.price = formatPriceVal(m.salePriceNum, m.suffix);
        const res = await api(`/api/admin/products/${encodeURIComponent(m.productId)}/sale`, {
          method: 'PATCH',
          json: payload,
        });
        if (res && res.product) applyLocalProductsUpdate([res.product]);
        state.saleModal = null;
        rerenderAll();
        toast(L().saleAppliedOk, 'success');
      } else {
        const ids = Array.from(new Set(m.selectedIds || []));
        if (!ids.length) {
          m.saving = false;
          toast(L().err.no_products_selected, 'error');
          syncSaleModalDom();
          return;
        }
        const res = await api('/api/admin/products/sale-bulk', {
          method: 'POST',
          json: {
            product_ids: ids,
            on_sale: true,
            discount_percent: m.percent,
            round_step: m.roundStep,
          },
        });
        if (res && Array.isArray(res.products)) applyLocalProductsUpdate(res.products);
        state.saleModal = null;
        rerenderAll();
        toast(L().saleAppliedOk, 'success');
      }
    } catch (err) {
      m.saving = false;
      toast(errMsg(err), 'error');
      rerenderAll();
    }
  }

  async function removeProductSale(productId) {
    await runOnce(`remove-sale:${productId}`, null, async () => {
      try {
        const res = await api(`/api/admin/products/${encodeURIComponent(productId)}/sale`, {
          method: 'PATCH',
          json: { on_sale: false, restore_price: true },
        });
        if (res && res.product) applyLocalProductsUpdate([res.product]);
        if (state.saleModal && state.saleModal.productId === productId) {
          state.saleModal = null;
        }
        rerenderAll();
        toast(L().saleRemovedOk, 'success');
      } catch (err) {
        toast(errMsg(err), 'error');
      }
    });
  }

  async function removeBulkSales(ids) {
    const clean = Array.from(new Set((ids || []).filter(Boolean)));
    if (!clean.length) return;
    await runOnce('remove-bulk-sales', null, async () => {
      try {
        const res = await api('/api/admin/products/sale-bulk', {
          method: 'POST',
          json: { product_ids: clean, on_sale: false, restore_price: true },
        });
        if (res && Array.isArray(res.products)) applyLocalProductsUpdate(res.products);
        state.saleModal = null;
        rerenderAll();
        toast(L().saleRemovedOk, 'success');
      } catch (err) {
        toast(errMsg(err), 'error');
      }
    });
  }

  function syncEditorSaleFromPercent(pct) {
    const cleanPct = Math.max(1, Math.min(95, Math.round(Number(pct) || 15)));
    const priceEl = document.getElementById('ysEdPrice');
    const oldEl = document.getElementById('ysEdOldPrice');
    const rangeEl = document.getElementById('ysEdSalePctRange');
    const numEl = document.getElementById('ysEdSalePctNum');
    if (rangeEl) rangeEl.value = String(cleanPct);
    if (numEl && document.activeElement !== numEl) numEl.value = String(cleanPct);
    if (rootEl) {
      rootEl.querySelectorAll('[data-ed-sale-preset]').forEach((b) => {
        b.classList.toggle('is-active', Number(b.getAttribute('data-ed-sale-preset')) === cleanPct);
      });
    }
    if (!priceEl || !oldEl) return;
    let baseNum = parsePriceNum(oldEl.value);
    const suffix = extractPriceSuffix(oldEl.value || priceEl.value);
    if (baseNum <= 0) {
      baseNum = parsePriceNum(priceEl.value);
      if (baseNum > 0) oldEl.value = formatPriceVal(baseNum, suffix);
    }
    if (baseNum > 1) {
      const newNum = computeDiscountedNum(baseNum, cleanPct, 0);
      priceEl.value = formatPriceVal(newNum, suffix);
    }
  }

  function syncEditorPercentFromPrices() {
    const priceEl = document.getElementById('ysEdPrice');
    const oldEl = document.getElementById('ysEdOldPrice');
    const rangeEl = document.getElementById('ysEdSalePctRange');
    const numEl = document.getElementById('ysEdSalePctNum');
    if (!priceEl || !oldEl) return;
    const oldN = parsePriceNum(oldEl.value);
    const curN = parsePriceNum(priceEl.value);
    if (oldN > curN && curN > 0) {
      const pct = Math.max(1, Math.min(95, Math.round(((oldN - curN) / oldN) * 100)));
      if (rangeEl) rangeEl.value = String(pct);
      if (numEl) numEl.value = String(pct);
      if (rootEl) {
        rootEl.querySelectorAll('[data-ed-sale-preset]').forEach((b) => {
          b.classList.toggle('is-active', Number(b.getAttribute('data-ed-sale-preset')) === pct);
        });
      }
    }
  }

  /* ========================================================================
     4. BÖLME ATAMA, ADMİN DÜZENLEME VE ONAY MODALLARI
     ======================================================================== */
  function renderAssignSlotHtml() {
    const t = L();
    const slotNum = state.assignSlotNumber;
    return `
      <div class="ys-adm-backdrop ys-adm-backdrop--top" data-adm-close="assignSlot">
        <div class="ys-adm-modal ys-adm-modal--sm" role="dialog" aria-modal="true">
          <div class="ys-adm-head">
            <h2 class="ys-adm-head__title">${esc(t.assignSlotTitle)} (${esc(t.slotLabel)} #${slotNum})</h2>
            <button type="button" class="ys-adm-close" data-adm-close="assignSlot">&times;</button>
          </div>
          <form id="ysAdmAssignSlotForm">
            <div class="ys-adm-body">
              <div class="ys-adm-field">
                <label class="ys-adm-label" for="ysSlotUDisp">${esc(t.displayName)}</label>
                <input class="ys-adm-input" id="ysSlotUDisp" required maxlength="60" placeholder="Aman" />
              </div>
              <div class="ys-adm-field">
                <label class="ys-adm-label" for="ysSlotUName">${esc(t.username)}</label>
                <input class="ys-adm-input" id="ysSlotUName" required pattern="[A-Za-z0-9_.-]{3,32}" maxlength="32" placeholder="admin${slotNum}" />
              </div>
              <div class="ys-adm-field">
                <label class="ys-adm-label" for="ysSlotUPw">${esc(t.newPassword)}</label>
                <input class="ys-adm-input" id="ysSlotUPw" type="password" required minlength="10" maxlength="128" autocomplete="new-password" />
              </div>
            </div>
            <div class="ys-adm-foot">
              <button type="button" class="ys-adm-btn" data-adm-close="assignSlot">${esc(t.cancel)}</button>
              <button type="submit" class="ys-adm-btn ys-adm-btn--primary">${esc(t.createAdminBtn)}</button>
            </div>
          </form>
        </div>
      </div>`;
  }

  function renderEditAdminHtml() {
    const t = L();
    const slot = state.editSlotData;
    const u = slot.user;
    return `
      <div class="ys-adm-backdrop ys-adm-backdrop--top" data-adm-close="editAdmin">
        <div class="ys-adm-modal ys-adm-modal--sm" role="dialog" aria-modal="true">
          <div class="ys-adm-head">
            <h2 class="ys-adm-head__title">${esc(t.editAdminTitle)} (${esc(t.slotLabel)} #${slot.slot_number} · @${esc(u.username)})</h2>
            <button type="button" class="ys-adm-close" data-adm-close="editAdmin">&times;</button>
          </div>
          <form id="ysAdmEditUserForm">
            <div class="ys-adm-body">
              <div class="ys-adm-field">
                <label class="ys-adm-label" for="ysEditUDisp">${esc(t.displayName)}</label>
                <input class="ys-adm-input" id="ysEditUDisp" value="${esc(u.display_name)}" required maxlength="60" />
              </div>
              <div class="ys-adm-field">
                <label class="ys-adm-label" for="ysEditUPw">${esc(t.leaveEmptyPw)}</label>
                <input class="ys-adm-input" id="ysEditUPw" type="password" minlength="10" maxlength="128" autocomplete="new-password" />
              </div>
            </div>
            <div class="ys-adm-foot">
              <button type="button" class="ys-adm-btn" data-adm-close="editAdmin">${esc(t.cancel)}</button>
              <button type="submit" class="ys-adm-btn ys-adm-btn--primary">${esc(t.save)}</button>
            </div>
          </form>
        </div>
      </div>`;
  }

  function renderConfirmHtml() {
    const t = L();
    const c = state.confirmData;
    return `
      <div class="ys-adm-backdrop ys-adm-backdrop--top" data-adm-close="confirm">
        <div class="ys-adm-modal ys-adm-modal--sm" role="dialog" aria-modal="true">
          <div class="ys-adm-head">
            <h2 class="ys-adm-head__title">${esc(t.confirmDeleteTitle)}</h2>
            <button type="button" class="ys-adm-close" data-adm-close="confirm">&times;</button>
          </div>
          <div class="ys-adm-body">
            <p class="ys-adm-confirm-msg">${esc(c.message)}</p>
          </div>
          <div class="ys-adm-foot">
            <button type="button" class="ys-adm-btn" data-adm-close="confirm">${esc(t.cancel)}</button>
            <button type="button" class="ys-adm-btn ys-adm-btn--danger" data-adm-confirm-ok>${esc(c.okLabel || t.del)}</button>
          </div>
        </div>
      </div>`;
  }

  function askConfirm(message, onConfirm, okLabel) {
    state.confirmData = { message, onConfirm, okLabel };
    rerenderAll();
  }

  /* ========================================================================
     İŞLEMLER (CRUD, YÜKLEME, ÇEVİRİ, AYARLAR)
     ======================================================================== */
  async function toggleProductStock(productId, nextVal) {
    await runOnce(`stock:${productId}`, null, async () => {
      try {
        const res = await api(`/api/admin/products/${encodeURIComponent(productId)}/stock`, {
          method: 'PATCH',
          json: { in_stock: Boolean(nextVal) },
        });
        if (res && res.product) {
          const idx = state.products.findIndex((p) => p.id === productId);
          if (idx !== -1) state.products[idx] = res.product;
          const app = getApp();
          if (app && typeof app.upsertProduct === 'function') app.upsertProduct(res.product);
          if (state.openModal === 'dashboard') rerenderAll();
          toast(L().savedOk, 'success');
        }
      } catch (err) {
        toast(errMsg(err), 'error');
      }
    });
  }

  async function toggleProductSale(productId, nextVal) {
    await runOnce(`sale-toggle:${productId}`, null, async () => {
      try {
        const res = await api(`/api/admin/products/${encodeURIComponent(productId)}/sale`, {
          method: 'PATCH',
          json: { on_sale: Boolean(nextVal) },
        });
        if (res && res.product) {
          const idx = state.products.findIndex((p) => p.id === productId);
          if (idx !== -1) state.products[idx] = res.product;
          const app = getApp();
          if (app && typeof app.upsertProduct === 'function') app.upsertProduct(res.product);
          if (state.openModal === 'dashboard') rerenderAll();
          toast(L().savedOk, 'success');
        }
      } catch (err) {
        toast(errMsg(err), 'error');
      }
    });
  }

  async function saveProductForm() {
    const btn = document.getElementById('ysEdSaveBtn');
    const p = state.editorProduct;
    if (!p) return;
    await runOnce('save-product', btn, async () => {
      const model3dVal = document.getElementById('ysEdModel3d')?.value || '';
      const customGlb = document.getElementById('ysEdGlbPath')?.value || '';
      const glbPath = customGlb || (model3dVal ? `OPTIMIZED/avize${model3dVal}.glb` : null);
      const readI18n3 = (tmId, ruId, enId, fallback) => {
        const fb = fallback && typeof fallback === 'object' ? fallback : { tm: '', ru: '', en: '' };
        const tmEl = document.getElementById(tmId);
        const ruEl = document.getElementById(ruId);
        const enEl = document.getElementById(enId);
        return {
          tm: tmEl ? tmEl.value : (fb.tm || ''),
          ru: ruEl ? ruEl.value : (fb.ru || ''),
          en: enEl ? enEl.value : (fb.en || ''),
        };
      };
      const roomsChecked = Array.from(document.querySelectorAll('[data-ed-room]:checked'))
        .map((el) => el.getAttribute('data-ed-room'))
        .filter(Boolean);
      const payload = {
        sku: document.getElementById('ysEdSku')?.value || '',
        category: document.getElementById('ysEdCat')?.value || 'crystal',
        image: document.getElementById('ysEdImg')?.value || '',
        model3d: customGlb ? null : (model3dVal || null),
        glbPath,
        price: document.getElementById('ysEdPrice')?.value || '',
        old_price: document.getElementById('ysEdOldPrice')?.value || '',
        on_sale: Boolean(document.getElementById('ysEdOnSale')?.checked),
        discount_percent: Boolean(document.getElementById('ysEdOnSale')?.checked)
          ? (parseInt(document.getElementById('ysEdSalePctNum')?.value || '0', 10) || 0)
          : 0,
        power: document.getElementById('ysEdPower')?.value || '',
        dimensions: document.getElementById('ysEdDim')?.value || '',
        area: document.getElementById('ysEdArea')?.value || '',
        weight: document.getElementById('ysEdWeight')?.value || '',
        drop_range: document.getElementById('ysEdDrop')?.value || '',
        gallery: Array.from(document.querySelectorAll('#ysEdGalleryList [data-gal-url]')).map((el) => el.getAttribute('data-gal-url')).filter(Boolean).slice(0, 8),
        rooms: roomsChecked,
        ceiling_type: readI18n3('ysEdCeilTm', 'ysEdCeilRu', 'ysEdCeilEn', p.ceiling_type),
        control: readI18n3('ysEdCtrlTm', 'ysEdCtrlRu', 'ysEdCtrlEn', p.control),
        warranty: readI18n3('ysEdWarrTm', 'ysEdWarrRu', 'ysEdWarrEn', p.warranty),
        in_stock: Boolean(document.getElementById('ysEdStock')?.checked),
        featured: Boolean(document.getElementById('ysEdFeatured')?.checked),
        contain: Boolean(document.getElementById('ysEdContain')?.checked),
        name: readI18n3('ysEdNameTm', 'ysEdNameRu', 'ysEdNameEn', p.name),
        material: readI18n3('ysEdMatTm', 'ysEdMatRu', 'ysEdMatEn', p.material),
        desc: readI18n3('ysEdDescTm', 'ysEdDescRu', 'ysEdDescEn', p.desc),
      };
      if (p.id && typeof p._updated_at === 'number') {
        payload.expected_updated_at = p._updated_at;
      }
      if (btn) btn.textContent = L().saving;
      try {
        const url = p.id ? `/api/admin/products/${encodeURIComponent(p.id)}` : '/api/admin/products';
        const method = p.id ? 'PUT' : 'POST';
        const res = await api(url, { method, json: payload });
        const saved = res.product;
        const usedUrls = new Set([saved.image, saved.glbPath].concat(saved.gallery || []).filter(Boolean));
        const unusedTemp = state.pendingEditorUploads.filter((u) => !usedUrls.has(u));
        if (unusedTemp.length) discardPendingUploads(unusedTemp);
        state.pendingEditorUploads = [];
        state.editorDirty = false;
        const app = getApp();
        if (app && typeof app.upsertProduct === 'function') app.upsertProduct(saved);
        const idx = state.products.findIndex((item) => item.id === saved.id);
        if (idx === -1) state.products.unshift(saved);
        else state.products[idx] = saved;
        state.editorProduct = null;
        rerenderAll();
        toast(L().savedOk, 'success');
      } catch (err) {
        toast(errMsg(err), 'error');
        if (err && err.error === 'conflict_modified') {
          api('/api/admin/products').then((fresh) => {
            if (fresh && Array.isArray(fresh.products)) {
              state.products = fresh.products;
              const match = fresh.products.find((item) => item.id === p.id);
              if (match && state.editorProduct && state.editorProduct.id === p.id) {
                state.editorProduct._updated_at = match._updated_at;
              }
            }
          }).catch(() => {});
        }
        if (btn && btn.isConnected) btn.textContent = L().save;
      }
    });
  }

  function syncEditor3dUi() {
    const t = L();
    const sel = document.getElementById('ysEdModel3d');
    const pathEl = document.getElementById('ysEdGlbPath');
    const labelEl = document.getElementById('ysEdGlbLabel');
    const clearBtn = document.getElementById('ysEdGlbClear');
    const uploadText = document.getElementById('ysEdGlbUploadText');
    const restoreBtn = document.getElementById('ysEdGlbRestore');
    const origModel = document.getElementById('ysEdOrigModel3d')?.value || '';
    const origGlb = document.getElementById('ysEdOrigGlbPath')?.value || '';
    const curModel = sel ? (sel.value || '') : '';
    const curGlb = pathEl ? (pathEl.value || '') : '';
    const hasAny = Boolean(curModel || curGlb);
    const activeText = curGlb
      ? curGlb
      : curModel
        ? (t[`modelBuilt${curModel}`] || `3D #${curModel}`)
        : t.modelNone;
    if (labelEl) {
      labelEl.textContent = activeText;
      labelEl.title = activeText;
    }
    if (clearBtn) clearBtn.hidden = !hasAny;
    if (uploadText) {
      const limitMb = (state.features.limits && state.features.limits.model_mb) || 50;
      uploadText.textContent = `${hasAny ? t.replaceGlb : t.uploadGlb} (${t.maxMbPrefix} ${limitMb} MB)`;
    }
    if (restoreBtn) {
      const hadOrig = Boolean(origModel || origGlb);
      const changedFromOrig = curModel !== origModel || curGlb !== origGlb;
      restoreBtn.hidden = !(hadOrig && changedFromOrig);
    }
  }

  function mountUploadProgress(anchorEl) {
    if (!anchorEl || !anchorEl.parentNode) {
      return { setPct() {}, setCancel() {}, remove() {} };
    }
    const t = L();
    const wrap = document.createElement('span');
    wrap.className = 'ys-adm-upload-prog';
    wrap.innerHTML = `<span class="ys-adm-upload-bar"><span class="ys-adm-upload-bar__fill"></span></span><span class="ys-adm-upload-pct">0%</span><button type="button" class="ys-adm-upload-cancel">${esc(t.uploadCancel)}</button>`;
    const fill = wrap.querySelector('.ys-adm-upload-bar__fill');
    const pctEl = wrap.querySelector('.ys-adm-upload-pct');
    const cancelBtn = wrap.querySelector('.ys-adm-upload-cancel');
    let cancelFn = null;
    cancelBtn.addEventListener('click', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      if (typeof cancelFn === 'function') cancelFn();
    });
    anchorEl.parentNode.insertBefore(wrap, anchorEl.nextSibling);
    return {
      setPct(pct) {
        const clean = Math.max(0, Math.min(100, Math.round(Number(pct) || 0)));
        if (fill) fill.style.width = `${clean}%`;
        if (pctEl) pctEl.textContent = `${clean}%`;
      },
      setCancel(fn) {
        cancelFn = fn;
      },
      remove() {
        if (wrap.isConnected) wrap.remove();
      },
    };
  }

  async function replaceProduct3dFromRow(input) {
    const productId = input.getAttribute('data-adm-row-3d');
    const file = input.files && input.files[0];
    input.value = '';
    if (!productId || !file) return;
    const limits = state.features.limits || { model_mb: 50 };
    const limitMb = limits.model_mb || 50;
    if (file.size > limitMb * 1024 * 1024) {
      toast(errMsg({ error: 'file_too_large', max_mb: limitMb }), 'error');
      return;
    }
    await runOnce(`row-3d:${productId}`, null, async () => {
      const labelEl = input.closest('label');
      if (labelEl) {
        labelEl.style.pointerEvents = 'none';
        labelEl.style.opacity = '0.6';
      }
      const prog = mountUploadProgress(labelEl);
      let uploadedUrl = null;
      try {
        const up = await uploadFile('model', file, {
          onProgress: (pct) => prog.setPct(pct),
          onCancelReady: (fn) => prog.setCancel(fn),
        });
        uploadedUrl = up.url;
        const res = await api(`/api/admin/products/${encodeURIComponent(productId)}/model3d`, {
          method: 'PATCH',
          json: { model3d: null, glbPath: up.url },
        });
        uploadedUrl = null;
        if (res && res.product) {
          applyLocalProductsUpdate([res.product]);
          rerenderAll();
          toast(L().modelReplacedOk, 'success');
        }
      } catch (err) {
        if (uploadedUrl) discardPendingUploads([uploadedUrl]);
        toast(errMsg(err), err && err.error === 'upload_aborted' ? 'info' : 'error');
      } finally {
        prog.remove();
        if (labelEl && labelEl.isConnected) {
          labelEl.style.pointerEvents = '';
          labelEl.style.opacity = '';
        }
      }
    });
  }

  async function deleteProduct3dConfirmed(productId) {
    await runOnce(`del-3d:${productId}`, null, async () => {
      try {
        const res = await api(`/api/admin/products/${encodeURIComponent(productId)}/model3d`, {
          method: 'PATCH',
          json: { model3d: null, glbPath: null },
        });
        if (res && res.product) {
          applyLocalProductsUpdate([res.product]);
          rerenderAll();
          toast(L().modelRemovedOk, 'success');
        }
      } catch (err) {
        toast(errMsg(err), 'error');
      }
    });
  }

  async function deleteProductConfirmed(productId) {
    await runOnce(`del-prod:${productId}`, null, async () => {
      try {
        await api(`/api/admin/products/${encodeURIComponent(productId)}`, { method: 'DELETE' });
        state.products = state.products.filter((p) => p.id !== productId);
        const app = getApp();
        if (app && typeof app.removeProduct === 'function') app.removeProduct(productId);
        rerenderAll();
        toast(L().savedOk, 'success');
      } catch (err) {
        toast(errMsg(err), 'error');
      }
    });
  }

  async function translateProductFields(btn) {
    await runOnce('ai-prod', btn, async () => {
      const fields = [
        { tm: 'ysEdNameTm', ru: 'ysEdNameRu', en: 'ysEdNameEn', kind: 'name' },
        { tm: 'ysEdMatTm', ru: 'ysEdMatRu', en: 'ysEdMatEn', kind: 'material' },
        { tm: 'ysEdDescTm', ru: 'ysEdDescRu', en: 'ysEdDescEn', kind: 'desc' },
        { tm: 'ysEdCeilTm', ru: 'ysEdCeilRu', en: 'ysEdCeilEn', kind: 'text' },
        { tm: 'ysEdCtrlTm', ru: 'ysEdCtrlRu', en: 'ysEdCtrlEn', kind: 'text' },
        { tm: 'ysEdWarrTm', ru: 'ysEdWarrRu', en: 'ysEdWarrEn', kind: 'text' },
      ];
      if (btn) btn.textContent = L().aiTranslating;
      try {
        await Promise.all(fields.map(async (f) => {
          const src = (document.getElementById(f.tm)?.value || '').trim();
          if (!src) return;
          const res = await api('/api/admin/translate', {
            method: 'POST',
            json: { text: src, source: 'tm', targets: ['ru', 'en'], kind: f.kind },
          });
          const tr = res.translations || {};
          const ruEl = document.getElementById(f.ru);
          const enEl = document.getElementById(f.en);
          if (ruEl && tr.ru) ruEl.value = tr.ru;
          if (enEl && tr.en) enEl.value = tr.en;
        }));
        state.editorDirty = true;
        toast(L().translatedOk, 'success');
      } catch (err) {
        toast(errMsg(err), 'error');
      } finally {
        if (btn && btn.isConnected) btn.textContent = L().aiTranslate;
      }
    });
  }

  async function translateSiteGroup(prefix, btn) {
    const src = (document.getElementById(`ysSet_${prefix}_tm`)?.value || '').trim();
    if (!src) return;
    await runOnce(`ai-site:${prefix}`, btn, async () => {
      if (btn) btn.textContent = L().aiTranslating;
      try {
        const res = await api('/api/admin/translate', {
          method: 'POST',
          json: { text: src, source: 'tm', targets: ['ru', 'en'], kind: 'text' },
        });
        const tr = res.translations || {};
        const ruEl = document.getElementById(`ysSet_${prefix}_ru`);
        const enEl = document.getElementById(`ysSet_${prefix}_en`);
        if (ruEl && tr.ru) ruEl.value = tr.ru;
        if (enEl && tr.en) enEl.value = tr.en;
        state.siteDirty = true;
        toast(L().translatedOk, 'success');
      } catch (err) {
        toast(errMsg(err), 'error');
      } finally {
        if (btn && btn.isConnected) btn.textContent = L().aiTranslate;
      }
    });
  }

  async function saveSiteForm() {
    const btn = document.getElementById('ysAdmSiteSaveBtn');
    await runOnce('save-site', btn, async () => {
      const readI18n = (prefix) => ({
        tm: document.getElementById(`ysSet_${prefix}_tm`)?.value || '',
        ru: document.getElementById(`ysSet_${prefix}_ru`)?.value || '',
        en: document.getElementById(`ysSet_${prefix}_en`)?.value || '',
      });
      const payload = {
        phone: document.getElementById('ysSetPhone')?.value || '',
        whatsapp: document.getElementById('ysSetWa')?.value || '',
        instagram: document.getElementById('ysSetIg')?.value || '',
        telegram: document.getElementById('ysSetTg')?.value || '',
        imo: document.getElementById('ysSetImo')?.value || '',
        email: document.getElementById('ysSetEmail')?.value || '',
        address: readI18n('address'),
        showroom_unit: readI18n('showroom_unit'),
        hours: readI18n('hours'),
        delivery_note: readI18n('delivery_note'),
        payment_note: readI18n('payment_note'),
        banner_badge: readI18n('banner_badge'),
        banner_title: readI18n('banner_title'),
        banner_accent: readI18n('banner_accent'),
        banner_desc: readI18n('banner_desc'),
        hero_video: document.getElementById('ysSetVideo')?.value || 'assets/videos/showroom.mp4',
        hero_poster: document.getElementById('ysSetPoster')?.value || 'assets/images/atelier-film-poster.jpg',
        atelier_image: document.getElementById('ysSetAtelier')?.value || 'assets/images/atelier-architecture.jpg',
      };
      if (state.settingsVersion !== null) {
        payload.expected_version = state.settingsVersion;
      }
      if (btn) btn.textContent = L().saving;
      try {
        const res = await api('/api/admin/settings', { method: 'PUT', json: payload });
        state.settings = res.settings;
        if (res.version) state.settingsVersion = res.version;
        const usedUrls = new Set([res.settings.hero_video, res.settings.hero_poster, res.settings.atelier_image].filter(Boolean));
        const unusedTemp = state.pendingSiteUploads.filter((u) => !usedUrls.has(u));
        if (unusedTemp.length) discardPendingUploads(unusedTemp);
        state.pendingSiteUploads = [];
        state.siteDirty = false;
        const app = getApp();
        if (app && typeof app.applySiteSettings === 'function') {
          app.applySiteSettings(res.settings);
        } else {
          window.dispatchEvent(new CustomEvent('yagty:settingschange', { detail: res.settings }));
        }
        toast(L().savedOk, 'success');
      } catch (err) {
        toast(errMsg(err), 'error');
        if (err && err.error === 'conflict_modified') {
          api('/api/admin/settings').then((fresh) => {
            if (fresh && fresh.settings) {
              state.settings = fresh.settings;
              state.settingsVersion = fresh.version || '0';
              state.siteDirty = false;
              rerenderAll();
            }
          }).catch(() => {});
        }
      } finally {
        if (btn && btn.isConnected) btn.textContent = L().save;
      }
    });
  }

  async function handleFileUpload(input) {
    const target = input.getAttribute('data-adm-upload-target');
    const file = input.files && input.files[0];
    input.value = '';
    if (!file || !target) return;
    if (target === 'prod-gallery') {
      const existingCount = document.querySelectorAll('#ysEdGalleryList [data-gal-url]').length;
      if (existingCount >= 8) {
        toast(L().err.gallery_limit, 'error');
        return;
      }
    }
    const kindMap = {
      'prod-image': 'image',
      'prod-gallery': 'image',
      'prod-model': 'model',
      video: 'video',
      poster: 'poster',
      atelier: 'poster',
    };
    const kind = kindMap[target];
    if (!kind) return;
    const limits = state.features.limits || { image_mb: 8, model_mb: 50, video_mb: 150 };
    const limitMb = kind === 'video' ? limits.video_mb : kind === 'model' ? limits.model_mb : limits.image_mb;
    if (limitMb && file.size > limitMb * 1024 * 1024) {
      toast(errMsg({ error: 'file_too_large', max_mb: limitMb }), 'error');
      return;
    }
    const labelEl = input.closest('label');
    if (labelEl) {
      labelEl.style.pointerEvents = 'none';
      labelEl.style.opacity = '0.6';
    }
    const prog = mountUploadProgress(labelEl);
    try {
      const res = await uploadFile(kind, file, {
        onProgress: (pct) => prog.setPct(pct),
        onCancelReady: (fn) => prog.setCancel(fn),
      });
      const url = res.url;
      if (target === 'prod-image' || target === 'prod-gallery' || target === 'prod-model') {
        state.pendingEditorUploads.push(url);
        state.editorDirty = true;
      } else {
        state.pendingSiteUploads.push(url);
        state.siteDirty = true;
      }
      if (target === 'prod-image') {
        const valEl = document.getElementById('ysEdImg');
        const pathEl = document.getElementById('ysEdImgPath');
        const prevEl = document.getElementById('ysEdImgPrev');
        if (valEl) valEl.value = url;
        if (pathEl) pathEl.textContent = url;
        if (prevEl) prevEl.src = url;
      } else if (target === 'prod-gallery') {
        const list = document.getElementById('ysEdGalleryList');
        if (list) {
          const idx = list.children.length;
          const item = document.createElement('div');
          item.className = 'ys-adm-gal-item';
          item.setAttribute('data-gal-url', url);
          item.style.cssText = 'position:relative;width:62px;height:62px;border-radius:10px;overflow:hidden;border:1px solid rgba(217,190,137,.3)';
          item.innerHTML = `<img src="${esc(url)}" alt="" style="width:100%;height:100%;object-fit:cover" /><button type="button" data-adm-remove-gal="${idx}" style="position:absolute;top:2px;right:2px;width:20px;height:20px;border-radius:50%;background:rgba(0,0,0,.78);color:#fff;font-size:12px;line-height:1">&times;</button>`;
          list.appendChild(item);
        }
      } else if (target === 'prod-model') {
        const pathValEl = document.getElementById('ysEdGlbPath');
        if (pathValEl) pathValEl.value = url;
        const sel = document.getElementById('ysEdModel3d');
        if (sel) sel.value = '';
        syncEditor3dUi();
      } else if (target === 'video') {
        const valEl = document.getElementById('ysSetVideo');
        const pathEl = document.getElementById('ysSetVideoPath');
        const prevEl = document.getElementById('ysSetVideoPrev');
        if (valEl) valEl.value = url;
        if (pathEl) pathEl.textContent = url;
        if (prevEl) prevEl.src = url;
      } else if (target === 'poster') {
        const valEl = document.getElementById('ysSetPoster');
        const pathEl = document.getElementById('ysSetPosterPath');
        const prevEl = document.getElementById('ysSetPosterPrev');
        if (valEl) valEl.value = url;
        if (pathEl) pathEl.textContent = url;
        if (prevEl) prevEl.src = url;
      } else if (target === 'atelier') {
        const valEl = document.getElementById('ysSetAtelier');
        const pathEl = document.getElementById('ysSetAtelierPath');
        const prevEl = document.getElementById('ysSetAtelierPrev');
        if (valEl) valEl.value = url;
        if (pathEl) pathEl.textContent = url;
        if (prevEl) prevEl.src = url;
      }
      toast(L().uploadedOk, 'success');
    } catch (err) {
      toast(errMsg(err), err && err.error === 'upload_aborted' ? 'info' : 'error');
    } finally {
      prog.remove();
      if (labelEl && labelEl.isConnected) {
        labelEl.style.pointerEvents = '';
        labelEl.style.opacity = '';
      }
    }
  }

  /* ========================================================================
     OLAY DİNLEYİCİLERİ
     ======================================================================== */
  function bindEvents() {
    // Footer gizli Help butonu
    document.addEventListener('click', (e) => {
      const helpBtn = e.target.closest('#adminHelpBtn');
      if (helpBtn) {
        e.preventDefault();
        openHelpEntry();
        return;
      }

      // Yüzen Admin Dock
      if (e.target.closest('[data-dock-slots]')) {
        openDashboard('slots');
        return;
      }
      if (e.target.closest('[data-dock-panel]')) {
        openDashboard('products');
        return;
      }
      if (e.target.closest('[data-dock-sale]')) {
        openSaleModal(null);
        return;
      }
      if (e.target.closest('[data-dock-add]')) {
        openProductEditor(null);
        return;
      }
      if (e.target.closest('[data-dock-logout]')) {
        signOut();
        return;
      }

      // Aksiýa bölümündeki "+ Aksiýa goş" butonu (Müdür / Admin)
      const openSaleMgr = e.target.closest('[data-open-sale-manager]');
      if (openSaleMgr && state.user) {
        e.preventDefault();
        e.stopPropagation();
        openSaleModal(null);
        return;
      }

      // Katalog kartları üzerindeki inline Admin butonları
      const cardStock = e.target.closest('[data-admin-toggle-stock]');
      if (cardStock && state.user) {
        e.stopPropagation();
        const pid = cardStock.getAttribute('data-admin-toggle-stock');
        const cur = cardStock.getAttribute('data-current-stock') === '1';
        toggleProductStock(pid, !cur);
        return;
      }
      const cardSale = e.target.closest('[data-admin-toggle-sale]');
      if (cardSale && state.user) {
        e.stopPropagation();
        const pid = cardSale.getAttribute('data-admin-toggle-sale');
        openSaleModal(pid);
        return;
      }
      const cardEdit = e.target.closest('[data-admin-edit]');
      if (cardEdit && state.user) {
        e.stopPropagation();
        const pid = cardEdit.getAttribute('data-admin-edit');
        const app = getApp();
        const found = (app && app.getProducts ? app.getProducts() : state.products).find((p) => p.id === pid);
        if (found) openProductEditor(found);
        return;
      }
      const cardDel = e.target.closest('[data-admin-delete]');
      if (cardDel && state.user) {
        e.stopPropagation();
        const pid = cardDel.getAttribute('data-admin-delete');
        askConfirm(L().confirmDeleteProduct, () => deleteProductConfirmed(pid));
        return;
      }

      // Admin root içi etkileşimler
      if (!rootEl || !rootEl.contains(e.target)) return;

      // Backdrop tıklama -> sadece backdrop'ın kendisiyse kapat
      if (e.target.classList.contains('ys-adm-backdrop')) {
        closeLayer(e.target.getAttribute('data-adm-close'), { fromBackdrop: true });
        return;
      }

      const closeBtn = e.target.closest('.ys-adm-close, [data-adm-close]:not(.ys-adm-backdrop)');
      if (closeBtn) {
        closeLayer(closeBtn.getAttribute('data-adm-close'), { fromBackdrop: false });
        return;
      }

      const langBtn = e.target.closest('[data-adm-lang]');
      if (langBtn) {
        switchSiteLang(langBtn.getAttribute('data-adm-lang'));
        return;
      }

      if (e.target.closest('[data-adm-logout]')) {
        signOut();
        return;
      }

      const loginModeBtn = e.target.closest('[data-adm-login-mode]');
      if (loginModeBtn) {
        const mode = loginModeBtn.getAttribute('data-adm-login-mode');
        if (mode === 'signin' || mode === 'new_device') {
          state.loginMode = mode;
          rerenderAll();
        }
        return;
      }

      if (e.target.closest('[data-adm-back-login]')) {
        cancelPendingRequest();
        state.loginStep = 'creds';
        state.challenge = null;
        rerenderAll();
        return;
      }

      if (e.target.closest('[data-adm-resend]')) {
        resendCode();
        return;
      }

      if (e.target.closest('[data-adm-resend-req]')) {
        resendRequestCode();
        return;
      }

      const tabBtn = e.target.closest('[data-adm-tab]');
      if (tabBtn) {
        const nextTab = tabBtn.getAttribute('data-adm-tab');
        if (state.activeTab === 'site' && nextTab !== 'site' && state.siteDirty) {
          askConfirm(L().confirmDiscardChanges, () => {
            abortActiveUploads();
            discardPendingUploads(state.pendingSiteUploads);
            state.pendingSiteUploads = [];
            state.siteDirty = false;
            openDashboard(nextTab);
          }, L().confirmDiscardBtn);
        } else {
          openDashboard(nextTab);
        }
        return;
      }

      if (e.target.closest('[data-adm-new-product]')) {
        openProductEditor(null);
        return;
      }

      const editProdBtn = e.target.closest('[data-adm-edit-product]');
      if (editProdBtn) {
        const pid = editProdBtn.getAttribute('data-adm-edit-product');
        const found = state.products.find((p) => p.id === pid);
        if (found) openProductEditor(found);
        return;
      }

      const del3dBtn = e.target.closest('[data-adm-del-3d]');
      if (del3dBtn) {
        const pid = del3dBtn.getAttribute('data-adm-del-3d');
        askConfirm(L().confirmDelete3d, () => deleteProduct3dConfirmed(pid), L().row3dDelete);
        return;
      }

      const delProdBtn = e.target.closest('[data-adm-del-product]');
      if (delProdBtn) {
        const pid = delProdBtn.getAttribute('data-adm-del-product');
        askConfirm(L().confirmDeleteProduct, () => deleteProductConfirmed(pid));
        return;
      }

      const stockBtn = e.target.closest('[data-adm-toggle-stock]');
      if (stockBtn) {
        toggleProductStock(stockBtn.getAttribute('data-adm-toggle-stock'), stockBtn.getAttribute('data-val') === '1');
        return;
      }

      const saleOpenPicker = e.target.closest('[data-adm-open-sale-picker]');
      if (saleOpenPicker) {
        openSaleModal(null);
        return;
      }

      const saleOpenSingle = e.target.closest('[data-adm-open-sale]');
      if (saleOpenSingle) {
        openSaleModal(saleOpenSingle.getAttribute('data-adm-open-sale'));
        return;
      }

      const saleRemoveRow = e.target.closest('[data-adm-remove-sale]');
      if (saleRemoveRow) {
        removeProductSale(saleRemoveRow.getAttribute('data-adm-remove-sale'));
        return;
      }

      if (e.target.closest('[data-adm-clear-all-sales]')) {
        const activeIds = getAllKnownProducts().filter((p) => Boolean(p.on_sale)).map((p) => p.id);
        if (activeIds.length) {
          askConfirm(L().confirmClearAllSales, () => removeBulkSales(activeIds), L().saleRemoveShort);
        }
        return;
      }

      const salePresetBtn = e.target.closest('[data-sale-preset]');
      if (salePresetBtn && state.saleModal) {
        const pct = Math.max(1, Math.min(95, Number(salePresetBtn.getAttribute('data-sale-preset')) || 15));
        state.saleModal.percent = pct;
        if (state.saleModal.mode === 'single') {
          state.saleModal.salePriceNum = computeDiscountedNum(state.saleModal.basePriceNum, pct, state.saleModal.roundStep);
        }
        syncSaleModalDom();
        return;
      }

      const saleRoundBtn = e.target.closest('[data-sale-round]');
      if (saleRoundBtn && state.saleModal) {
        state.saleModal.roundStep = Number(saleRoundBtn.getAttribute('data-sale-round')) || 0;
        if (state.saleModal.mode === 'single') {
          state.saleModal.salePriceNum = computeDiscountedNum(state.saleModal.basePriceNum, state.saleModal.percent, state.saleModal.roundStep);
        }
        syncSaleModalDom();
        return;
      }

      const saleCatBtn = e.target.closest('[data-sale-cat]');
      if (saleCatBtn && state.saleModal) {
        state.saleModal.catFilter = saleCatBtn.getAttribute('data-sale-cat') || 'all';
        rerenderAll();
        return;
      }

      if (e.target.closest('[data-sale-select-all]') && state.saleModal) {
        const visible = getFilteredSalePickerProducts(state.saleModal);
        const set = new Set(state.saleModal.selectedIds || []);
        visible.forEach((p) => set.add(p.id));
        state.saleModal.selectedIds = Array.from(set);
        rerenderAll();
        return;
      }

      if (e.target.closest('[data-sale-clear-sel]') && state.saleModal) {
        state.saleModal.selectedIds = [];
        rerenderAll();
        return;
      }

      if (e.target.closest('[data-sale-remove-single]') && state.saleModal && state.saleModal.productId) {
        removeProductSale(state.saleModal.productId);
        return;
      }

      if (e.target.closest('[data-sale-remove-bulk]') && state.saleModal) {
        removeBulkSales(state.saleModal.selectedIds);
        return;
      }

      const edSalePreset = e.target.closest('[data-ed-sale-preset]');
      if (edSalePreset) {
        syncEditorSaleFromPercent(Number(edSalePreset.getAttribute('data-ed-sale-preset')) || 15);
        return;
      }

      const saleBtn = e.target.closest('[data-adm-toggle-sale]');
      if (saleBtn) {
        openSaleModal(saleBtn.getAttribute('data-adm-toggle-sale'));
        return;
      }

      if (e.target.closest('[data-adm-clear-glb]')) {
        const pathEl = document.getElementById('ysEdGlbPath');
        const selEl = document.getElementById('ysEdModel3d');
        if (pathEl) pathEl.value = '';
        if (selEl) selEl.value = '';
        state.editorDirty = true;
        syncEditor3dUi();
        return;
      }

      if (e.target.closest('[data-adm-restore-glb]')) {
        const origModel = document.getElementById('ysEdOrigModel3d')?.value || '';
        const origGlb = document.getElementById('ysEdOrigGlbPath')?.value || '';
        const pathEl = document.getElementById('ysEdGlbPath');
        const selEl = document.getElementById('ysEdModel3d');
        if (pathEl) pathEl.value = origGlb;
        if (selEl) selEl.value = origGlb ? '' : origModel;
        state.editorDirty = true;
        syncEditor3dUi();
        return;
      }

      const remGalBtn = e.target.closest('[data-adm-remove-gal]');
      if (remGalBtn) {
        remGalBtn.closest('.ys-adm-gal-item')?.remove();
        state.editorDirty = true;
        return;
      }

      const aiProdBtn = e.target.closest('[data-adm-ai-product]');
      if (aiProdBtn) {
        translateProductFields(aiProdBtn);
        return;
      }

      const aiGroupBtn = e.target.closest('[data-adm-ai-group]');
      if (aiGroupBtn) {
        translateSiteGroup(aiGroupBtn.getAttribute('data-adm-ai-group'), aiGroupBtn);
        return;
      }

      const resetMediaBtn = e.target.closest('[data-adm-reset-media]');
      if (resetMediaBtn) {
        const which = resetMediaBtn.getAttribute('data-adm-reset-media');
        state.siteDirty = true;
        if (which === 'video') {
          const def = 'assets/videos/showroom.mp4';
          document.getElementById('ysSetVideo').value = def;
          document.getElementById('ysSetVideoPath').textContent = def;
          document.getElementById('ysSetVideoPrev').src = def;
        } else if (which === 'poster') {
          const def = 'assets/images/atelier-film-poster.jpg';
          document.getElementById('ysSetPoster').value = def;
          document.getElementById('ysSetPosterPath').textContent = def;
          document.getElementById('ysSetPosterPrev').src = def;
        } else if (which === 'atelier') {
          const def = 'assets/images/atelier-architecture.jpg';
          document.getElementById('ysSetAtelier').value = def;
          document.getElementById('ysSetAtelierPath').textContent = def;
          document.getElementById('ysSetAtelierPrev').src = def;
        }
        return;
      }

      const testMailBtn = e.target.closest('[data-adm-test-mail]');
      if (testMailBtn) {
        runOnce('test-mail', testMailBtn, async () => {
          const origTxt = testMailBtn.textContent;
          testMailBtn.textContent = L().mailTesting;
          try {
            const res = await api('/api/admin/test-mail', { method: 'POST', json: {} });
            if (res && res.diagnostics && state.features) state.features.mail = res.diagnostics;
            toast(`${L().mailTestOk} (${String(res.provider || '').toUpperCase()})`, 'success');
            rerenderAll();
          } catch (err) {
            if (err && err.diagnostics && state.features) state.features.mail = err.diagnostics;
            const detail = err && err.reason ? `${errMsg(err)}: ${err.reason}` : errMsg(err);
            toast(detail, 'error');
            rerenderAll();
          } finally {
            if (testMailBtn.isConnected) testMailBtn.textContent = origTxt;
          }
        });
        return;
      }

      // 3 Admin Bölmesi ve Bekleyen Cihaz Onayları (Müdür)
      const assignSlotBtn = e.target.closest('[data-adm-assign-slot]');
      if (assignSlotBtn) {
        state.assignSlotNumber = Number(assignSlotBtn.getAttribute('data-adm-assign-slot'));
        rerenderAll();
        window.setTimeout(() => document.getElementById('ysSlotUDisp')?.focus(), 40);
        return;
      }

      const freezeSlotBtn = e.target.closest('[data-adm-freeze-slot]');
      if (freezeSlotBtn) {
        const slotNum = Number(freezeSlotBtn.getAttribute('data-adm-freeze-slot'));
        const nextFrozen = freezeSlotBtn.getAttribute('data-frozen') === '1';
        const doFreeze = () => {
          runOnce(`freeze-slot:${slotNum}`, freezeSlotBtn, () =>
            api(`/api/admin/slots/${slotNum}/freeze`, { method: 'POST', json: { frozen: nextFrozen } })
              .then(() => {
                toast(nextFrozen ? L().frozenOk : L().unfrozenOk, 'success');
                return loadTabData('slots');
              })
              .catch((err) => toast(errMsg(err), 'error'))
          );
        };
        if (nextFrozen) {
          askConfirm(L().confirmFreezeSlot, doFreeze, L().freezeBtn);
        } else {
          doFreeze();
        }
        return;
      }

      const editSlotBtn = e.target.closest('[data-adm-edit-slot]');
      if (editSlotBtn) {
        const slotNum = Number(editSlotBtn.getAttribute('data-adm-edit-slot'));
        const found = (state.slotsData?.slots || []).find((s) => s.slot_number === slotNum && s.occupied);
        if (found) {
          state.editSlotData = found;
          rerenderAll();
        }
        return;
      }

      const fireSlotBtn = e.target.closest('[data-adm-fire-slot]');
      if (fireSlotBtn) {
        const slotNum = Number(fireSlotBtn.getAttribute('data-adm-fire-slot'));
        askConfirm(L().confirmFireSlot, () => {
          runOnce(`fire-slot:${slotNum}`, null, () =>
            api(`/api/admin/slots/${slotNum}/fire`, { method: 'POST' })
              .then(() => {
                toast(L().firedOk, 'success');
                return loadTabData('slots');
              })
              .catch((err) => toast(errMsg(err), 'error'))
          );
        }, L().fireBtn);
        return;
      }

      const approveReqBtn = e.target.closest('[data-adm-approve-req]');
      if (approveReqBtn) {
        const reqId = approveReqBtn.getAttribute('data-adm-approve-req');
        const selEl = rootEl.querySelector(`[data-adm-req-slot="${CSS.escape(reqId)}"]`);
        const slotNumber = selEl ? Number(selEl.value) : null;
        runOnce(`approve-req:${reqId}`, approveReqBtn, () =>
          api(`/api/admin/requests/${encodeURIComponent(reqId)}/approve`, {
            method: 'POST',
            json: slotNumber ? { slot_number: slotNumber } : {},
          })
            .then(() => {
              delete state.pendingSlotChoices[reqId];
              toast(L().approvedOk, 'success');
              return loadTabData('slots');
            })
            .catch((err) => toast(errMsg(err), 'error'))
        );
        return;
      }

      const rejectReqBtn = e.target.closest('[data-adm-reject-req]');
      if (rejectReqBtn) {
        const reqId = rejectReqBtn.getAttribute('data-adm-reject-req');
        askConfirm(L().confirmRejectRequest, () => {
          runOnce(`reject-req:${reqId}`, null, () =>
            api(`/api/admin/requests/${encodeURIComponent(reqId)}/reject`, { method: 'POST' })
              .then(() => {
                delete state.pendingSlotChoices[reqId];
                toast(L().rejectedOk, 'info');
                return loadTabData('slots');
              })
              .catch((err) => toast(errMsg(err), 'error'))
          );
        }, L().rejectBtn);
        return;
      }

      // Müdür cihaz kilitleme (ilk kurulumda gerekirse)
      const trustNowBtn = e.target.closest('[data-adm-trust-now]');
      if (trustNowBtn) {
        runOnce('trust-now', trustNowBtn, () =>
          api('/api/admin/devices/trust-current', { method: 'POST' })
            .then(() => {
              state.trustedDevice = true;
              toast(L().deviceTrustedOk, 'success');
              return loadTabData('account');
            })
            .catch((err) => toast(errMsg(err), 'error'))
        );
        return;
      }

      // İşlem kaydı daha fazla yükle
      const auditMoreBtn = e.target.closest('[data-adm-audit-more]');
      if (auditMoreBtn) {
        const last = state.audit[state.audit.length - 1];
        if (!last) return;
        runOnce('audit-more', auditMoreBtn, () =>
          api(`/api/admin/audit?limit=50&before=${last.id}`)
            .then((res) => {
              const more = res.items || [];
              state.audit = state.audit.concat(more);
              state.auditHasMore = more.length >= 50;
              rerenderAll();
            })
            .catch((err) => toast(errMsg(err), 'error'))
        );
        return;
      }

      // Onay modalı OK
      if (e.target.closest('[data-adm-confirm-ok]')) {
        const cb = state.confirmData && state.confirmData.onConfirm;
        state.confirmData = null;
        rerenderAll();
        if (typeof cb === 'function') cb();
      }
    });

    // Form gönderimleri
    document.addEventListener('submit', (e) => {
      if (!rootEl || !rootEl.contains(e.target)) return;
      const id = e.target.id;
      if (id === 'ysAdmLoginForm') {
        e.preventDefault();
        submitLoginForm();
      } else if (id === 'ysAdmRequestSlotForm') {
        e.preventDefault();
        submitRequestSlotForm();
      } else if (id === 'ysAdmVerifyReqForm') {
        e.preventDefault();
        submitVerifyRequestForm();
      } else if (id === 'ysAdmVerifyForm') {
        e.preventDefault();
        submitVerifyForm();
      } else if (id === 'ysAdmProdForm') {
        e.preventDefault();
        saveProductForm();
      } else if (id === 'ysAdmSaleForm') {
        e.preventDefault();
        applySaleModalSubmit();
      } else if (id === 'ysAdmSiteForm') {
        e.preventDefault();
        saveSiteForm();
      } else if (id === 'ysAdmAssignSlotForm' && state.assignSlotNumber) {
        e.preventDefault();
        const slotNum = state.assignSlotNumber;
        const username = document.getElementById('ysSlotUName')?.value.trim() || '';
        const display_name = document.getElementById('ysSlotUDisp')?.value.trim() || '';
        const password = document.getElementById('ysSlotUPw')?.value || '';
        const submitBtn = e.target.querySelector('button[type="submit"]');
        runOnce(`assign-slot:${slotNum}`, submitBtn, () =>
          api(`/api/admin/slots/${slotNum}/assign`, { method: 'POST', json: { username, display_name, password } })
            .then(() => {
              state.assignSlotNumber = null;
              toast(L().savedOk, 'success');
              return loadTabData('slots');
            })
            .catch((err) => toast(errMsg(err), 'error'))
        );
      } else if (id === 'ysAdmEditUserForm' && state.editSlotData) {
        e.preventDefault();
        const slotNum = state.editSlotData.slot_number;
        const display_name = document.getElementById('ysEditUDisp')?.value.trim() || '';
        const password = document.getElementById('ysEditUPw')?.value || '';
        const body = { display_name };
        if (password) body.password = password;
        const submitBtn = e.target.querySelector('button[type="submit"]');
        runOnce(`edit-slot:${slotNum}`, submitBtn, () =>
          api(`/api/admin/slots/${slotNum}`, { method: 'PATCH', json: body })
            .then(() => {
              state.editSlotData = null;
              toast(L().savedOk, 'success');
              return loadTabData('slots');
            })
            .catch((err) => toast(errMsg(err), 'error'))
        );
      } else if (id === 'ysAdmPwForm') {
        e.preventDefault();
        const cur = document.getElementById('ysPwCur')?.value || '';
        const nw = document.getElementById('ysPwNew')?.value || '';
        const rep = document.getElementById('ysPwRep')?.value || '';
        if (nw !== rep) {
          toast(L().err.pw_mismatch, 'error');
          return;
        }
        const submitBtn = document.getElementById('ysPwSubmit');
        runOnce('change-pw', submitBtn, () =>
          api('/api/admin/password', { method: 'POST', json: { current: cur, new: nw } })
            .then(() => {
              e.target.reset();
              toast(L().pwChangedOk, 'success');
            })
            .catch((err) => toast(errMsg(err), 'error'))
        );
      }
    });

    // Dosya seçimi & filtre değişiklikleri
    document.addEventListener('change', (e) => {
      if (!rootEl || !rootEl.contains(e.target)) return;
      if (e.target.closest('#ysAdmProdForm')) state.editorDirty = true;
      if (e.target.closest('#ysAdmSiteForm')) state.siteDirty = true;
      if (e.target.matches('[data-adm-upload-target]')) {
        handleFileUpload(e.target);
        return;
      }
      if (e.target.matches('[data-adm-row-3d]')) {
        replaceProduct3dFromRow(e.target);
        return;
      }
      if (e.target.matches('[data-adm-req-slot]')) {
        const reqId = e.target.getAttribute('data-adm-req-slot');
        state.pendingSlotChoices[reqId] = Number(e.target.value);
        return;
      }
      if (e.target.id === 'ysAdmProdCat') {
        state.productFilter.cat = e.target.value;
        rerenderAll();
      } else if (e.target.id === 'ysAdmProdStock') {
        state.productFilter.stock = e.target.value;
        rerenderAll();
      } else if (e.target.id === 'ysEdModel3d') {
        if (e.target.value) {
          const pathEl = document.getElementById('ysEdGlbPath');
          if (pathEl) pathEl.value = '';
        }
        syncEditor3dUi();
      } else if (e.target.id === 'ysEdOnSale') {
        const checked = Boolean(e.target.checked);
        const box = document.getElementById('ysEdSaleBalancer');
        if (box) box.hidden = !checked;
        const priceEl = document.getElementById('ysEdPrice');
        const oldEl = document.getElementById('ysEdOldPrice');
        if (checked) {
          const pctNum = parseInt(document.getElementById('ysEdSalePctNum')?.value || '15', 10) || 15;
          syncEditorSaleFromPercent(pctNum);
        } else if (priceEl && oldEl && parsePriceNum(oldEl.value) > 0) {
          priceEl.value = oldEl.value;
          oldEl.value = '';
        }
      } else if (e.target.matches('[data-sale-pick-id]') && state.saleModal) {
        const pid = e.target.getAttribute('data-sale-pick-id');
        const set = new Set(state.saleModal.selectedIds || []);
        if (e.target.checked) set.add(pid);
        else set.delete(pid);
        state.saleModal.selectedIds = Array.from(set);
        const row = e.target.closest('.ys-adm-sale-pick-row');
        if (row) row.classList.toggle('is-selected', e.target.checked);
        // Rerender only if bulk-remove button visibility needs to toggle
        const anyOnSale = getAllKnownProducts().some((p) => set.has(p.id) && p.on_sale);
        const hasRemoveBtn = Boolean(document.getElementById('ysSaleRemoveBulkBtn'));
        if (anyOnSale !== hasRemoveBtn) rerenderAll();
        else syncSaleModalDom();
      }
    });

    document.addEventListener('input', (e) => {
      if (!rootEl || !rootEl.contains(e.target)) return;
      if (e.target.closest('#ysAdmProdForm')) state.editorDirty = true;
      if (e.target.closest('#ysAdmSiteForm')) state.siteDirty = true;
      if (e.target.id === 'ysAdmProdSearch') {
        state.productFilter.q = e.target.value;
        const pos = e.target.selectionStart;
        rerenderAll();
        const next = document.getElementById('ysAdmProdSearch');
        if (next) {
          next.focus();
          try { next.setSelectionRange(pos, pos); } catch {}
        }
      } else if (e.target.id === 'ysSaleSearch' && state.saleModal) {
        state.saleModal.search = e.target.value;
        const pos = e.target.selectionStart;
        rerenderAll();
        const next = document.getElementById('ysSaleSearch');
        if (next) {
          next.focus();
          try { next.setSelectionRange(pos, pos); } catch {}
        }
      } else if ((e.target.id === 'ysSalePctSlider' || e.target.id === 'ysSalePctInput') && state.saleModal) {
        const raw = parseInt(e.target.value, 10);
        if (!Number.isFinite(raw)) return;
        const pct = Math.max(1, Math.min(95, raw));
        state.saleModal.percent = pct;
        if (state.saleModal.mode === 'single') {
          state.saleModal.salePriceNum = computeDiscountedNum(state.saleModal.basePriceNum, pct, state.saleModal.roundStep);
        }
        syncSaleModalDom();
      } else if (e.target.id === 'ysSaleBasePrice' && state.saleModal && state.saleModal.mode === 'single') {
        const base = Math.max(0, parseInt(e.target.value, 10) || 0);
        state.saleModal.basePriceNum = base;
        state.saleModal.salePriceNum = computeDiscountedNum(base, state.saleModal.percent, state.saleModal.roundStep);
        syncSaleModalDom();
      } else if (e.target.id === 'ysSaleNewPrice' && state.saleModal && state.saleModal.mode === 'single') {
        const cur = Math.max(0, parseInt(e.target.value, 10) || 0);
        state.saleModal.salePriceNum = cur;
        if (state.saleModal.basePriceNum > cur && cur > 0) {
          state.saleModal.percent = Math.max(1, Math.min(95, Math.round(((state.saleModal.basePriceNum - cur) / state.saleModal.basePriceNum) * 100)));
        }
        syncSaleModalDom();
      } else if (e.target.id === 'ysEdSalePctRange' || e.target.id === 'ysEdSalePctNum') {
        const raw = parseInt(e.target.value, 10);
        if (Number.isFinite(raw)) syncEditorSaleFromPercent(raw);
      } else if (e.target.id === 'ysEdPrice' || e.target.id === 'ysEdOldPrice') {
        if (document.getElementById('ysEdOnSale')?.checked) syncEditorPercentFromPrices();
      }
    });

    // Escape tuşu: en üstteki katmanı kapat
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      if (state.confirmData) closeLayer('confirm');
      else if (state.saleModal) closeLayer('sale');
      else if (state.assignSlotNumber) closeLayer('assignSlot');
      else if (state.editSlotData) closeLayer('editAdmin');
      else if (state.editorProduct) closeLayer('editor');
      else if (state.openModal) closeLayer(state.openModal);
    });

    // Site dil değişimi senkronizasyonu
    window.addEventListener('yagty:langchange', (e) => {
      const lang = e.detail && e.detail.lang;
      if (lang && I18N[lang] && state.lang !== lang) {
        state.lang = lang;
        rerenderAll();
      }
    });

    // Sekmeye geri dönünce anında canlı durum kontrolü
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && state.user) {
        pollLiveOnce();
      }
    });
  }

  function closeLayer(layer, opts) {
    const fromBackdrop = Boolean(opts && opts.fromBackdrop);
    if (layer === 'confirm') {
      state.confirmData = null;
    } else if (layer === 'sale') {
      state.saleModal = null;
    } else if (layer === 'assignSlot') {
      state.assignSlotNumber = null;
    } else if (layer === 'editAdmin') {
      state.editSlotData = null;
    } else if (layer === 'editor') {
      if (state.editorDirty) {
        askConfirm(L().confirmDiscardChanges, () => {
          abortActiveUploads();
          discardPendingUploads(state.pendingEditorUploads);
          state.pendingEditorUploads = [];
          state.editorDirty = false;
          state.editorProduct = null;
          rerenderAll();
        }, L().confirmDiscardBtn);
        return;
      }
      abortActiveUploads();
      discardPendingUploads(state.pendingEditorUploads);
      state.pendingEditorUploads = [];
      state.editorProduct = null;
    } else if (layer === 'login') {
      if (state.loginStep === 'approval' && state.pendingReq) {
        if (fromBackdrop) return;
        askConfirm(L().confirmCancelApproval, () => {
          cancelPendingRequest();
          state.loginStep = 'creds';
          state.challenge = null;
          state.openModal = null;
          rerenderAll();
        }, L().cancel);
        return;
      }
      cancelPendingRequest();
      state.loginStep = 'creds';
      state.challenge = null;
      state.openModal = null;
    } else if (layer === 'dashboard') {
      if (state.activeTab === 'site' && state.siteDirty) {
        askConfirm(L().confirmDiscardChanges, () => {
          abortActiveUploads();
          discardPendingUploads(state.pendingSiteUploads);
          state.pendingSiteUploads = [];
          state.siteDirty = false;
          state.openModal = null;
          rerenderAll();
        }, L().confirmDiscardBtn);
        return;
      }
      abortActiveUploads();
      discardPendingUploads(state.pendingSiteUploads);
      state.pendingSiteUploads = [];
      state.openModal = null;
    }
    rerenderAll();
  }

  document.addEventListener('DOMContentLoaded', () => {
    syncLangFromSite();
    bindEvents();
    checkSession().then(() => {
      if (window.location.hash === '#admin') {
        openHelpEntry();
      }
    });
  });
})();
