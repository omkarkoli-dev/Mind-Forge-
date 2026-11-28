/* MindForge boot: runs before the page renders.
   1) Apply the saved theme/font immediately so there is no flash of the wrong colours.
   2) Configure Mermaid for flowcharts (strict security level, Lexend font). */
(function () {
  try {
    var raw = window.localStorage.getItem('mindforge_brain_profile');
    if (raw) {
      var p = JSON.parse(raw);
      var root = document.documentElement;
      if (p && p.theme) root.setAttribute('data-theme', p.theme);
      root.setAttribute('data-font', p && String(p.font || '').toLowerCase() === 'opendyslexic' ? 'opendyslexic' : 'lexend');
    }
  } catch (e) { /* private mode or bad JSON: fall back to defaults */ }

  window.addEventListener('DOMContentLoaded', function () {
    if (typeof window.mermaid !== 'undefined') {
      window.mermaid.initialize({
        startOnLoad: false,
        theme: 'neutral',
        securityLevel: 'strict',
        fontFamily: 'Lexend, sans-serif'
      });
    }
  });
})();
