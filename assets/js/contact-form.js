/* MULN contact form: Turnstile + submit to /api/contact (the site worker verifies Turnstile and
   forwards to HubSpot). No keys or secrets here: the Turnstile Site Key is public by design. */
(function () {
  'use strict';

  var SITE_KEY = '0x4AAAAAAG5UNNRE9BuqZbot';
  var ENDPOINT = '/api/contact';
  var TIMEOUT_MS = 20000;

  var widgetId = null;
  var token = '';
  var waiters = [];
  var busy = false;

  var MESSAGES = {
    verification_failed: "We couldn't confirm this came from a person. Please try again.",
    verification_unavailable: "Our spam check didn't respond. Please try again in a moment.",
    invalid_email: "That email address didn't go through. Check it for typos, or try a different address.",
    rate_limited: 'Too many attempts in a short time. Wait a minute, then try again.',
    network: "We couldn't reach our server. Check your connection and try again.",
    fallback: "Something went wrong and your message wasn't sent. Your answers are still here, so please try again, or email hello@mulnco.com."
  };

  /* ---------- Turnstile ---------- */
  function gotToken(t) { token = t; var w = waiters; waiters = []; w.forEach(function (fn) { fn(t); }); }

  window.mulnTurnstileReady = function () {
    var el = document.getElementById('ts-box');
    if (!el || !window.turnstile) return;
    widgetId = window.turnstile.render(el, {
      sitekey: SITE_KEY,
      action: 'contact',
      appearance: 'interaction-only',   // invisible unless Cloudflare needs the visitor to click once
      theme: 'dark',
      callback: gotToken,
      'expired-callback': function () { token = ''; },
      'error-callback': function () { token = ''; gotToken(''); return true; }
    });
  };

  function resetTurnstile() {
    token = '';
    if (window.turnstile && widgetId !== null) { try { window.turnstile.reset(widgetId); } catch (e) {} }
  }

  function waitForToken(ms) {
    if (token) return Promise.resolve(token);
    return new Promise(function (resolve) {
      var done = false;
      waiters.push(function (t) { if (!done) { done = true; resolve(t); } });
      setTimeout(function () { if (!done) { done = true; resolve(''); } }, ms);
    });
  }

  /* ---------- form ---------- */
  function cookie(name) {
    var m = document.cookie.match(new RegExp('(?:^|; )' + name + '=([^;]*)'));
    return m ? decodeURIComponent(m[1]) : '';
  }

  function readForm(form) {
    var get = function (id) { var el = form.querySelector('#' + id); return el ? el.value.trim() : ''; };
    var name = get('f-name').split(/\s+/).filter(Boolean);
    return {
      firstname: name.shift() || '',
      lastname: name.join(' '),
      email: get('f-email'),
      company: get('f-company'),
      website: get('f-site'),
      services: [].slice.call(form.querySelectorAll('input[name="services"]:checked')).map(function (c) { return c.value; }),
      budget: get('f-budget'),
      timing: get('f-time'),
      message: get('f-msg'),
      context: { hutk: cookie('hubspotutk'), pageUri: location.href.split('#')[0], pageName: document.title }
    };
  }

  function setBusy(form, on, label) {
    busy = on;
    var btn = form.querySelector('button[type="submit"]');
    var t = btn && btn.querySelector('.t');
    form.setAttribute('aria-busy', String(on));
    if (btn) btn.disabled = on;
    if (t) {
      if (!t.dataset.idle) t.dataset.idle = t.textContent;
      t.textContent = on ? (label || 'Sending…') : t.dataset.idle;
    }
  }

  function showError(text, fieldId) {
    var box = document.getElementById('form-error');
    if (fieldId) {
      var f = document.getElementById(fieldId);
      if (f) { f.setAttribute('aria-invalid', 'true'); f.focus(); }
    }
    if (box) { box.textContent = text; box.hidden = false; }
  }

  function post(payload) {
    var ctrl = 'AbortController' in window ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, TIMEOUT_MS) : null;
    return fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: ctrl ? ctrl.signal : undefined,
      credentials: 'same-origin'
    }).then(function (r) {
      clearTimeout(timer);
      return r.json().catch(function () { return { ok: false, code: 'fallback' }; });
    }, function (e) { clearTimeout(timer); throw e; });
  }

  function trackLead() {
    // Counted only after a confirmed submission, once per submission, and only with analytics consent.
    var c = window.MULN_CONSENT && window.MULN_CONSENT.get();
    if (c && c.analytics && typeof window.gtag === 'function') {
      window.gtag('event', 'generate_lead', { form_name: 'contact' });
    }
  }

  function submit(form) {
    if (busy) return Promise.resolve();
    var status = document.getElementById('form-status');
    var box = document.getElementById('form-error');
    if (status) status.hidden = true;
    if (box) box.hidden = true;

    var payload = readForm(form);
    setBusy(form, true, token ? 'Sending…' : 'Checking…');

    return waitForToken(12000).then(function (t) {
      if (!t) throw { code: 'verification_failed' };
      setBusy(form, true, 'Sending…');
      payload.turnstileToken = t;
      return post(payload);
    }).then(function (res) {
      if (!res || !res.ok) throw res || { code: 'fallback' };
      form.reset();
      form.querySelectorAll('[aria-invalid]').forEach(function (f) { f.removeAttribute('aria-invalid'); });
      if (status) { status.hidden = false; status.focus(); }
      trackLead();
    }).catch(function (err) {
      var code = err && err.code;
      if (err instanceof Error) code = 'network';
      if (code === 'invalid' && err.fields && err.fields.length) {
        var map = { name: 'f-name', email: 'f-email', message: 'f-msg' };
        showError('Please check the highlighted field and try again.', map[err.fields[0]]);
        return;
      }
      if (window.console && code !== 'verification_failed') console.error('[MULN] Contact form error:', code || err);
      showError(MESSAGES[code] || MESSAGES.fallback, code === 'invalid_email' ? 'f-email' : null);
    }).then(function () {
      resetTurnstile();   // tokens are single-use
      setBusy(form, false);
    });
  }

  window.MULN_CONTACT = { submit: submit };

  // Load Turnstile (strictly necessary security check for the form).
  var s = document.createElement('script');
  s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=mulnTurnstileReady';
  s.async = true; s.defer = true;
  document.head.appendChild(s);
})();
