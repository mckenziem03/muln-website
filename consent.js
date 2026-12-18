/* MULN cookie consent.
   Categories: necessary (always on), analytics (GA4 + HubSpot tracking), advertising (no ad tools installed yet).
   Nothing optional loads until the visitor chooses. Choices are stored for 12 months in the
   first-party cookie "muln_consent" and can be changed any time from "Cookie settings" in the footer.
   Future ad pixels: wrap them in MULN_CONSENT.on('advertising', function () { ...load pixel... }). */
(function () {
  'use strict';

  var COOKIE = 'muln_consent';
  var VERSION = 1;
  var MAX_AGE = 60 * 60 * 24 * 365;
  var GA_ID = 'G-S0MH8WLEMH';
  var HS_SRC = 'https://js-na2.hs-scripts.com/247404551.js';
  var gpc = navigator.globalPrivacyControl === true;   // browser opt-out signal: advertising stays off

  var listeners = { analytics: [], advertising: [] };
  var state = read();
  var loaded = { ga: false, hs: false };

  function read() {
    var m = document.cookie.match(/(?:^|; )muln_consent=([^;]*)/);
    if (!m) return null;
    var p = decodeURIComponent(m[1]).split('.');
    if (Number(p[0]) !== VERSION) return null;
    return { analytics: p[1] === '1', advertising: p[2] === '1' && !gpc, ts: Number(p[3]) || 0 };
  }

  function write(s) {
    var v = [VERSION, s.analytics ? 1 : 0, s.advertising ? 1 : 0, Date.now()].join('.');
    var secure = location.protocol === 'https:' ? '; Secure' : '';
    document.cookie = COOKIE + '=' + encodeURIComponent(v) + '; Max-Age=' + MAX_AGE + '; Path=/; SameSite=Lax' + secure;
  }

  /* ---------- optional technologies ---------- */
  function gtagReady() {
    window.dataLayer = window.dataLayer || [];
    if (!window.gtag) window.gtag = function () { window.dataLayer.push(arguments); };
  }

  function adsConsent(on) {
    var v = on ? 'granted' : 'denied';
    return { analytics_storage: 'granted', ad_storage: v, ad_user_data: v, ad_personalization: v };
  }

  function loadGA(s) {
    gtagReady();
    if (loaded.ga) { window.gtag('consent', 'update', adsConsent(s.advertising)); return; }
    loaded.ga = true;
    window.gtag('consent', 'default', adsConsent(s.advertising));
    window.gtag('js', new Date());
    window.gtag('config', GA_ID, { allow_google_signals: s.advertising, allow_ad_personalization_signals: s.advertising });
    var el = document.createElement('script');
    el.async = true;
    el.src = 'https://www.googletagmanager.com/gtag/js?id=' + GA_ID;
    document.head.appendChild(el);
  }

  function loadHubSpot() {
    if (loaded.hs || document.getElementById('hs-script-loader')) { loaded.hs = true; return; }
    loaded.hs = true;
    var el = document.createElement('script');
    el.id = 'hs-script-loader';   // same id as HubSpot's embed code, so it can never load twice
    el.async = true; el.defer = true;
    el.src = HS_SRC;
    document.body.appendChild(el);
  }

  function clearOptionalCookies() {
    var names = ['_ga', '_ga_' + GA_ID.replace(/^G-/, ''), '_gid', '__hstc', 'hubspotutk', '__hssc', '__hssrc'];
    var host = location.hostname;
    var parts = host.split('.');
    var domains = ['', host, '.' + host];
    if (parts.length > 2) domains.push('.' + parts.slice(-2).join('.'));
    names.forEach(function (n) {
      domains.forEach(function (d) {
        document.cookie = n + '=; Max-Age=0; Path=/' + (d ? '; Domain=' + d : '');
      });
    });
  }

  function apply(s, prev) {
    if (s.analytics) { loadGA(s); loadHubSpot(); }
    var withdrawn = prev && ((prev.analytics && !s.analytics) || (prev.advertising && !s.advertising));
    if (withdrawn) {
      try { (window._hsp = window._hsp || []).push(['revokeCookieConsent']); } catch (e) {}
      clearOptionalCookies();
      // Reload so scripts that already ran are gone from the page.
      setTimeout(function () { location.reload(); }, 150);
      return;
    }
    ['analytics', 'advertising'].forEach(function (cat) {
      if (s[cat]) listeners[cat].forEach(function (fn) { try { fn(); } catch (e) {} });
    });
  }

  /* ---------- banner ---------- */
  var box, opts, toggleBtn, a, d, opener;

  function show(focus) {
    if (!box) return;
    a.checked = state ? state.analytics : false;
    d.checked = state ? state.advertising : false;
    box.hidden = false;
    if (focus) { var h = box.querySelector('h2'); if (h) { h.setAttribute('tabindex', '-1'); h.focus(); } }
  }

  function hide() {
    box.hidden = true;
    setCustomize(false);
    if (opener) { try { opener.focus(); } catch (e) {} opener = null; }
  }

  function setCustomize(on) {
    opts.hidden = !on;
    toggleBtn.querySelector('.t').textContent = on ? 'Save choices' : 'Customize';
    toggleBtn.setAttribute('aria-expanded', String(on));
  }

  function choose(s) {
    var prev = state;
    state = { analytics: !!s.analytics, advertising: !!s.advertising && !gpc, ts: Date.now() };
    write(state);
    hide();
    apply(state, prev);
  }

  function init() {
    box = document.getElementById('consent');
    if (!box) return;
    opts = document.getElementById('consent-opts');
    toggleBtn = box.querySelector('[data-consent="customize"]');
    a = document.getElementById('c-analytics');
    d = document.getElementById('c-ads');
    if (gpc) {
      d.disabled = true;
      var note = document.getElementById('c-gpc');
      if (note) note.hidden = false;
    }
    box.addEventListener('click', function (e) {
      var b = e.target.closest('[data-consent]');
      if (!b) return;
      var act = b.getAttribute('data-consent');
      if (act === 'accept') choose({ analytics: true, advertising: true });
      else if (act === 'reject') choose({ analytics: false, advertising: false });
      else if (act === 'customize') {
        if (opts.hidden) { setCustomize(true); a.focus(); }
        else choose({ analytics: a.checked, advertising: d.checked });
      }
    });
    document.addEventListener('click', function (e) {
      var b = e.target.closest('[data-consent-open]');
      if (!b) return;
      e.preventDefault();
      opener = b;
      show(true);
      setCustomize(true);
    });
    if (!state) show(false);
    else apply(state, null);
  }

  window.MULN_CONSENT = {
    get: function () { return state ? { analytics: state.analytics, advertising: state.advertising } : null; },
    on: function (cat, fn) {
      if (!listeners[cat]) return;
      listeners[cat].push(fn);
      if (state && state[cat]) { try { fn(); } catch (e) {} }
    },
    open: function () { show(true); setCustomize(true); }
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
