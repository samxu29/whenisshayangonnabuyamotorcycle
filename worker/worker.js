// Cloudflare Worker: turns the site's "Submit an event" form into a GitHub issue.
// Secrets/vars (set in Cloudflare):
//   GITHUB_TOKEN     (secret) fine-grained token, this repo only, Issues: read & write
//   TURNSTILE_SECRET (secret) Cloudflare Turnstile secret key; when set, a CAPTCHA pass is required
//   REPO             "owner/name"
//   ALLOWED_ORIGIN   comma-separated site origins, e.g. "https://samxu29.github.io,https://yourdomain.com"
// Binding: SUBMIT_LIMITER (rate limit, see wrangler.toml).
const MARKER = '<!-- via-site -->';

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    const allowed = (env.ALLOWED_ORIGIN || 'https://samxu29.github.io').split(',').map(s => s.trim());
    const cors = {
      'Access-Control-Allow-Origin': allowed.includes(origin) ? origin : allowed[0],
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Vary': 'Origin',
    };
    const reply = (status, data) => new Response(JSON.stringify(data), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (request.method !== 'POST') return reply(405, { ok: false, error: 'Use POST.' });
    if (!allowed.includes(origin)) return reply(403, { ok: false, error: 'Not allowed from this site.' });

    let input;
    try { input = await request.json(); } catch { return reply(400, { ok: false, error: 'Bad request.' }); }

    // Honeypot: real people never fill the hidden "website" field.
    if (input.website) return reply(200, { ok: true });

    // Rate limit per visitor IP.
    const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
    if (env.SUBMIT_LIMITER) {
      const { success } = await env.SUBMIT_LIMITER.limit({ key: ip });
      if (!success) return reply(429, { ok: false, error: 'Slow down! Try again in a minute.' });
    }

    const clean = (v, max) => String(v ?? '').replace(/\r/g, '').replace(/<!--|-->/g, '').trim().slice(0, max);
    const title = clean(input.title, 120).replace(/\s+/g, ' ');
    const date = clean(input.date, 16);
    const details = clean(input.details, 1000).replace(/^#{1,6}\s/gm, '');
    const name = clean(input.name, 40).replace(/\s+/g, ' ');

    if (!title) return reply(400, { ok: false, error: 'The event needs a title.' });
    if (date && !/^\d{4}-\d{2}-\d{2}( \d{2}:\d{2})?$/.test(date)) return reply(400, { ok: false, error: 'Date must be YYYY-MM-DD, optionally with HH:MM.' });

    // CAPTCHA check (Cloudflare Turnstile).
    if (env.TURNSTILE_SECRET) {
      const form = new FormData();
      form.append('secret', env.TURNSTILE_SECRET);
      form.append('response', String(input.captcha || ''));
      form.append('remoteip', ip);
      const v = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body: form })
        .then(r => r.json()).catch(() => ({ success: false }));
      if (!v.success) return reply(403, { ok: false, error: 'CAPTCHA check failed. Please try again.' });
    }

    const body = [
      '### Date', '', date || '_No response_', '',
      '### Details', '', details || '_No response_', '',
      '### Submitted by', '', name || '_No response_', '',
      MARKER,
    ].join('\n');

    const gh = await fetch(`https://api.github.com/repos/${env.REPO}/issues`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.GITHUB_TOKEN}`,
        Accept: 'application/vnd.github+json',
        'User-Agent': 'shayan-moto-news-worker',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ title, body }),
    });
    if (!gh.ok) {
      console.log('GitHub error', gh.status, await gh.text());
      return reply(502, { ok: false, error: 'Could not save the event right now.' });
    }
    const issue = await gh.json();
    return reply(200, { ok: true, number: issue.number });
  },
};
