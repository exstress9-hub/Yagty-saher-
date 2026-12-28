(function () {
  try {
    var q = '';
    try { q = (new URLSearchParams(window.location.search).get('theme') || '').toLowerCase(); } catch (e2) {}
    var saved = localStorage.getItem('yagty_saher_theme');
    var pick = (q === 'ivory' || q === 'emerald' || q === 'obsidian') ? q : saved;
    var theme = (pick === 'ivory' || pick === 'emerald' || pick === 'obsidian') ? pick : 'obsidian';
    document.documentElement.setAttribute('data-theme', theme);
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute('content', theme === 'ivory' ? '#f7f3ec' : (theme === 'emerald' ? '#0d241c' : '#0c0b0a'));
    }
  } catch (e) {}
})();
