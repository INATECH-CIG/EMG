// Instructor lock, shared by index.html, host.html and docs/instructor-guide.html (classic script, load it in <head>).
// NOT a security measure: the site is static, the password is in the README and in this file.
// It only makes a new host read the README (what the game does, where the data is stored) before hosting.
//   <script src="js/hostlock.js" data-require></script>  -> pages that need the unlock send visitors to the landing page
(function () {
  var PASSWORD = 'EMG-INATECH';
  var KEY = 'mog_host_unlocked';
  var get = function () { try { return localStorage.getItem(KEY) === '1'; } catch (e) { return false; } };
  window.hostLock = {
    unlocked: get,
    /** True and remembered in this browser if the password is right (case and spaces ignored). */
    unlock: function (pw) {
      var ok = String(pw || '').trim().toUpperCase() === PASSWORD;
      if (ok) { try { localStorage.setItem(KEY, '1'); } catch (e) { /* storage blocked: unlocked for this page only */ } }
      return ok;
    },
    lock: function () { try { localStorage.removeItem(KEY); } catch (e) { /* ignore */ } },
  };
  var me = document.currentScript;
  if (me && me.hasAttribute('data-require') && !get()) {
    // The landing page sits next to js/, so resolve it from this script's own URL (works from docs/ too).
    location.replace(new URL('../index.html#instructor', me.src).href);
  }
}());
