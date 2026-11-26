// Runs before the stylesheet paints, so the popup opens in the right theme
// rather than flashing light first. app.js keeps the stored choice current
// whenever the setting changes.
(function () {
  var choice = 'auto';
  try {
    choice = localStorage.getItem('theme') || 'auto';
  } catch (error) {
    /* storage unavailable: follow the system */
  }
  var dark = choice === 'dark' || (choice === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
})();
