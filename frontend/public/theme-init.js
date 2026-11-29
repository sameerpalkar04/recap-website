// Applies the saved theme before first paint so the page never flashes the wrong one.
// Loaded as a same-origin file (not inline) so it passes the site's Content-Security-Policy.
(function () {
  var pref = null;
  try { pref = localStorage.getItem('afterword:theme'); } catch (e) { /* storage unavailable */ }
  var theme = pref === 'light' || pref === 'dark'
    ? pref
    : (window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark');
  document.documentElement.dataset.theme = theme;
  var meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', theme === 'light' ? '#f6f7f9' : '#09090b');
})();
