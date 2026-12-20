/* MULN site worker (Cloudflare Pages "advanced mode").
   - POST /api/contact: verifies Cloudflare Turnstile server-side, then submits to HubSpot.
   - Everything else: served from the static site via env.ASSETS, with security headers added.
   - mulnco.com is redirected to https://www.mulnco.com (only applies once that domain is attached to the project).
   Secrets: TURNSTILE_SECRET_KEY must be set as an encrypted Cloudflare Pages secret. Nothing secret lives in this file. */

const CANONICAL_HOST = 'www.mulnco.com';
const ALLOWED_HOSTS = ['www.mulnco.com', 'mulnco.com', 'muln-website.pages.dev', 'muln.pages.dev'];
const hostAllowed = (h) => !!h && (ALLOWED_HOSTS.includes(h) || h.endsWith('.muln.pages.dev'));

const HUBSPOT = {
  portalId: '247404551',
  formId: 'd275ec19-5e1b-463b-81cf-0755bc7e620f',
  // na2 first; the global host is only tried if na2 can't be reached or doesn't know the form (404).
  endpoints: [
    'https://api-na2.hsforms.com/submissions/v3/integration/submit/',
    'https://api.hsforms.com/submissions/v3/integration/submit/',
  ],
  // Website field -> HubSpot contact property internal name.
  properties: {
    firstname: 'firstname', lastname: 'lastname', email: 'email', company: 'company',
    website: 'website', message: 'message',
    services: 'services_needed', budget: 'project_budget', timing: 'project_timing',
  },
};

// Website option -> HubSpot option internal value (confirmed: internal values are the full labels).
const SERVICES = {
  brand: 'Brand Strategy & Identity',
  web: 'Website Improvement',
  sales: 'Sales & Marketing Materials',
  campaigns: 'Creative Campaigns',
  strategy: 'Marketing Strategy & Consulting',
  ongoing: 'Ongoing Marketing & Sales Enablement',
  unsure: 'Not sure yet',
};
const BUDGETS = ['Not sure yet', 'Under $5k', '$5k to $15k', '$15k to $40k', '$40k and up'];
const TIMINGS = ['As soon as possible', 'In the next 1 to 3 months', 'In 3 to 6 months', 'Just exploring'];

// If HubSpot rejects one of these (missing from the form, or an option value mismatch),
// the answer is moved into the message and the submission is retried once, so no lead is lost.
const OPTIONAL = ['company', 'website', 'services', 'budget', 'timing'];
const LABELS = { company: 'Company', website: 'Website', services: 'Services needed', budget: 'Budget', timing: 'Timing' };

const SECURITY_HEADERS = {
  'Strict-Transport-Security': 'max-age=31536000',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Frame-Options': 'SAMEORIGIN',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
};

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.hostname === 'mulnco.com') {
      url.hostname = CANONICAL_HOST;
      url.protocol = 'https:';
      return Response.redirect(url.toString(), 301);
    }

    if (url.pathname === '/api/contact') {
      return secure(await handleContact(request, env));
    }

    return secure(await env.ASSETS.fetch(request));
  },
};

function secure(res) {
  const out = new Response(res.body, res);
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) out.headers.set(k, v);
  return out;
}

function json(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

const clean = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

async function handleContact(request, env) {
  if (request.method !== 'POST') {
    return new Response('Method not allowed', { status: 405, headers: { Allow: 'POST' } });
  }

  const origin = request.headers.get('Origin');
  if (origin) {
    let oh = '';
    try { oh = new URL(origin).hostname; } catch (e) {}
    if (!hostAllowed(oh) && oh !== 'localhost' && oh !== '127.0.0.1') return json(403, { ok: false, code: 'forbidden' });
  }

  let raw;
  try { raw = await request.text(); } catch (e) { return json(400, { ok: false, code: 'bad_request' }); }
  if (raw.length > 20000) return json(413, { ok: false, code: 'too_large' });
  let body;
  try { body = JSON.parse(raw); } catch (e) { return json(400, { ok: false, code: 'bad_request' }); }

  // ---- validate (mirrors the form's own checks) ----
  const data = {
    firstname: clean(body.firstname, 100),
    lastname: clean(body.lastname, 100),
    email: clean(body.email, 254),
    company: clean(body.company, 200),
    website: clean(body.website, 300),
    message: clean(body.message, 5000),
    services: Array.isArray(body.services) ? body.services.filter((s) => SERVICES[s]).slice(0, 7) : [],
    budget: BUDGETS.includes(body.budget) ? body.budget : '',
    timing: TIMINGS.includes(body.timing) ? body.timing : '',
  };
  const invalid = [];
  if (!data.firstname) invalid.push('name');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email)) invalid.push('email');
  if (!data.message) invalid.push('message');
  if (invalid.length) return json(400, { ok: false, code: 'invalid', fields: invalid });

  // ---- Turnstile (server-side; the secret never reaches the browser) ----
  if (!env.TURNSTILE_SECRET_KEY) {
    console.error('[contact] TURNSTILE_SECRET_KEY is not set in Cloudflare Pages settings');
    return json(500, { ok: false, code: 'not_configured' });
  }
  const token = clean(body.turnstileToken, 2048);
  if (!token) return json(403, { ok: false, code: 'verification_failed' });

  const ip = request.headers.get('CF-Connecting-IP') || '';
  let verdict;
  try {
    const form = new URLSearchParams({ secret: env.TURNSTILE_SECRET_KEY, response: token, idempotency_key: crypto.randomUUID() });
    if (ip) form.set('remoteip', ip);
    const r = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body: form });
    verdict = await r.json();
  } catch (e) {
    console.error('[contact] Turnstile siteverify unreachable', e);
    return json(502, { ok: false, code: 'verification_unavailable' });
  }
  const testKey = env.TURNSTILE_SECRET_KEY.startsWith('1x0000000000000000000000000000000') || env.TURNSTILE_SECRET_KEY.startsWith('2x0000000000000000000000000000000');
  const hostOk = testKey || hostAllowed(verdict.hostname);
  if (!verdict.success || !hostOk || (verdict.action && verdict.action !== 'contact')) {
    console.warn('[contact] Turnstile rejected', verdict['error-codes'], verdict.hostname);
    return json(403, { ok: false, code: 'verification_failed' });
  }

  // ---- HubSpot ----
  const ctx = body.context || {};
  const context = {};
  const hutk = clean(ctx.hutk, 64);
  if (/^[a-f0-9]{32}$/i.test(hutk)) context.hutk = hutk;
  const pageUri = clean(ctx.pageUri, 500);
  try { if (hostAllowed(new URL(pageUri).hostname)) context.pageUri = pageUri; } catch (e) {}
  const pageName = clean(ctx.pageName, 200);
  if (pageName) context.pageName = pageName;
  if (ip) context.ipAddress = ip;

  let fold = [];
  for (let attempt = 0; attempt < 2; attempt++) {
    let res;
    try {
      res = await sendToHubSpot(buildPayload(data, fold, context));
    } catch (e) {
      console.error('[contact] HubSpot unreachable', e);
      return json(502, { ok: false, code: 'crm_unreachable' });
    }
    if (res.status >= 200 && res.status < 300) {
      if (fold.length) console.warn('[contact] Submitted with these answers moved into the message:', fold.map((k) => HUBSPOT.properties[k]));
      return json(200, { ok: true });
    }
    const errors = (res.body && res.body.errors) || [];
    const types = errors.map((e) => e.errorType);
    if (types.includes('INVALID_EMAIL') || types.includes('BLOCKED_EMAIL')) {
      return json(400, { ok: false, code: 'invalid_email' });
    }
    const bad = res.status === 400 && attempt === 0 ? rejectedOptional(errors) : [];
    if (bad.length) {
      console.warn('[contact] HubSpot rejected these properties; retrying with them in the message:', bad.map((k) => HUBSPOT.properties[k]), errors);
      fold = bad;
      continue;
    }
    console.error('[contact] HubSpot rejected the submission', res.status, JSON.stringify(res.body));
    return json(502, { ok: false, code: res.status === 429 ? 'rate_limited' : 'crm_rejected' });
  }
  return json(502, { ok: false, code: 'crm_rejected' });
}

function buildPayload(data, fold, context) {
  const P = HUBSPOT.properties;
  const fields = [];
  const extra = [];
  const push = (name, value) => { if (value) fields.push({ objectTypeId: '0-1', name, value }); };

  push(P.firstname, data.firstname);
  push(P.lastname, data.lastname);
  push(P.email, data.email);

  const values = {
    company: data.company,
    website: data.website,
    services: data.services.map((s) => SERVICES[s]).join(';'),
    budget: data.budget,
    timing: data.timing,
  };
  for (const k of OPTIONAL) {
    if (!values[k]) continue;
    if (fold.includes(k)) extra.push(`${LABELS[k]}: ${values[k].split(';').join(', ')}`);
    else push(P[k], values[k]);
  }
  push(P.message, data.message + (extra.length ? '\n\n---\n' + extra.join('\n') : ''));

  return { submittedAt: String(Date.now()), fields, context };
}

async function sendToHubSpot(payload) {
  let lastErr;
  for (let i = 0; i < HUBSPOT.endpoints.length; i++) {
    let r;
    try {
      r = await fetch(HUBSPOT.endpoints[i] + HUBSPOT.portalId + '/' + HUBSPOT.formId, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
    } catch (e) { lastErr = e; continue; }
    if (r.status === 404 && i < HUBSPOT.endpoints.length - 1) continue;
    let body = {};
    try { body = await r.json(); } catch (e) {}
    return { status: r.status, body };
  }
  throw lastErr || new Error('HubSpot unreachable');
}

function rejectedOptional(errors) {
  const bad = [];
  for (const e of errors) {
    if (e.errorType !== 'FIELD_NOT_IN_FORM_DEFINITION' && e.errorType !== 'VALUE_NOT_IN_FIELD_DEFINITION') continue;
    for (const k of OPTIONAL) {
      const prop = HUBSPOT.properties[k];
      if (e.message && e.message.includes(prop) && !bad.includes(k)) bad.push(k);
    }
  }
  return bad;
}
