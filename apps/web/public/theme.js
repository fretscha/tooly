// Applies the stored theme before first paint. A plain blocking file (no bundling) so the policy needs no
// inline script; it must not contain the base path. Keep in sync with src/lib/theme.ts.
(function () {
  try {
    var stored = JSON.parse(window.localStorage.getItem('tooly:theme') || 'null');
    if (stored === 'light' || stored === 'dark') document.documentElement.setAttribute('data-theme', stored);
  } catch {
    // Blocked storage or a corrupted value: keep following the system preference.
  }
})();
