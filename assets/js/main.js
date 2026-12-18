(function () {
  var doc = document;

  // Footer year
  var yr = doc.getElementById('yr');
  if (yr) yr.textContent = new Date().getFullYear();

  // Mobile menu
  var menu = doc.getElementById('menu');
  var openBtn = doc.querySelector('.menu-btn');
  if (menu && openBtn) {
    var closeBtn = menu.querySelector('.close');
    var setOpen = function (open) {
      menu.hidden = !open;
      openBtn.setAttribute('aria-expanded', String(open));
      doc.body.style.overflow = open ? 'hidden' : '';
      if (open) closeBtn.focus(); else openBtn.focus();
    };
    openBtn.addEventListener('click', function () { setOpen(true); });
    closeBtn.addEventListener('click', function () { setOpen(false); });
    doc.addEventListener('keydown', function (e) {
      if (menu.hidden) return;
      if (e.key === 'Escape') { setOpen(false); return; }
      if (e.key !== 'Tab') return;
      // Keep keyboard focus inside the open menu
      var f = [].slice.call(menu.querySelectorAll('a[href], button:not([disabled])'));
      if (!f.length) return;
      var first = f[0], last = f[f.length - 1];
      if (e.shiftKey && doc.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && doc.activeElement === last) { e.preventDefault(); first.focus(); }
    });
    menu.querySelectorAll('a').forEach(function (a) { a.addEventListener('click', function () { menu.hidden = true; doc.body.style.overflow = ''; }); });
  }

  // Right rail shows the section in view
  var rail = doc.getElementById('railr');
  if (rail && 'IntersectionObserver' in window) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (!e.isIntersecting) return;
        var t = e.target.getAttribute('data-rail');
        if (rail.getAttribute('data-t') === t) return;
        rail.style.opacity = 0;
        setTimeout(function () { rail.setAttribute('data-t', t); rail.style.opacity = 1; }, 200);
      });
    }, { rootMargin: '-45% 0px -45% 0px' });
    doc.querySelectorAll('[data-rail]').forEach(function (s) { io.observe(s); });
  }

  // Contact form: validate here, then hand off to assets/js/contact-form.js (Turnstile + server + HubSpot)
  var form = doc.getElementById('contact-form');
  if (form) {
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var ok = true;
      form.querySelectorAll('[required]').forEach(function (f) {
        var msg = doc.getElementById(f.id + '-err');
        var bad = !f.value.trim() || (f.type === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.value));
        f.setAttribute('aria-invalid', String(bad));
        if (msg) msg.hidden = !bad;
        if (bad && ok) { f.focus(); ok = false; }
      });
      if (!ok) return;
      if (window.MULN_CONTACT) { window.MULN_CONTACT.submit(form); return; }
      var errBox = doc.getElementById('form-error');
      if (errBox) { errBox.textContent = "The form couldn't load properly. Refresh the page and try again."; errBox.hidden = false; }
    });
  }
})();
