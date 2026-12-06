// Classic (non-module) script, loaded in <head> so the right colours apply before
// the first paint (no white flash in dark mode).
// Choice: "auto" (follow the device), "light" or "dark", remembered in this browser.
// The resolved theme goes on <html data-theme="light|dark">; css/style.css does the rest.
(function () {
  var KEY = 'mog_theme';
  var CHOICES = ['auto', 'light', 'dark'];
  var LABEL = { auto: 'Auto', light: 'Light', dark: 'Dark' };
  var ICON = { auto: '◐', light: '☀', dark: '☾' };
  var media = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;

  function choice() {
    var c = null;
    try { c = localStorage.getItem(KEY); } catch (e) { /* storage blocked */ }
    return CHOICES.indexOf(c) >= 0 ? c : 'auto';
  }
  function resolved(c) {
    if (c === 'auto') return media && media.matches ? 'dark' : 'light';
    return c;
  }
  function apply() {
    var c = choice();
    var t = resolved(c);
    document.documentElement.setAttribute('data-theme', t);
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', t === 'dark' ? '#222b5c' : '#344a9a');
    var btn = document.getElementById('theme-btn');
    if (btn) {
      btn.innerHTML = '<span aria-hidden="true">' + ICON[c] + '</span><span class="lbl">' + LABEL[c] + '</span>';
      var text = 'Colour theme: ' + LABEL[c] + (c === 'auto' ? ' (now ' + t + ', follows your device)' : '') + '. Click to change.';
      btn.setAttribute('aria-label', text);
      btn.title = text;
    }
  }

  apply();
  if (media) {
    if (media.addEventListener) media.addEventListener('change', apply);
    else if (media.addListener) media.addListener(apply);
  }
  window.addEventListener('storage', function (e) { if (e.key === KEY) apply(); });

  document.addEventListener('DOMContentLoaded', function () {
    var header = document.querySelector('header.top');
    if (!header) return;
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'theme-btn';
    btn.className = 'icon-btn theme-btn';
    btn.addEventListener('click', function () {
      var next = CHOICES[(CHOICES.indexOf(choice()) + 1) % CHOICES.length];
      try { localStorage.setItem(KEY, next); } catch (e) { /* storage blocked */ }
      apply();
    });
    header.appendChild(btn);
    apply();
  });
}());
