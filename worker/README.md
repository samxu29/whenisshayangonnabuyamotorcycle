# Submit-form relay (Cloudflare Worker)

The website's "Submit an event" popup posts to this Worker. The Worker checks a CAPTCHA,
rate-limits each visitor, and creates a GitHub issue using a token that stays secret on
Cloudflare. The auto-approve workflow then reviews the issue.

## 1. GitHub token (expires in a year)
github.com → Settings → Developer settings → Personal access tokens → **Fine-grained tokens** → Generate new token
- Expiration: **1 year** (set a reminder to renew it)
- Repository access: **Only select repositories** → `whenisshayangonnabuyamotorcycle`
- Permissions → Repository → **Issues: Read and write** (nothing else)

Copy the token.

## 2. Turnstile CAPTCHA
Cloudflare dashboard → **Turnstile** → Add widget
- Hostnames: `samxu29.github.io` (add your custom domain later)
- Widget mode: **Managed**

Copy the **Site Key** (public) and **Secret Key** (private).

## 3. Deploy the Worker
From this `worker/` folder (needs Node.js):

```sh
npx wrangler login
npx wrangler deploy
npx wrangler secret put GITHUB_TOKEN       # paste the GitHub token
npx wrangler secret put TURNSTILE_SECRET   # paste the Turnstile secret key
```

`wrangler.toml` already sets `REPO`, `ALLOWED_ORIGIN` and the rate limit
(3 submissions per minute per visitor). The deploy prints the Worker URL,
like `https://shayan-moto-news.<you>.workers.dev`.

## 4. Connect the site
In `index.html`, set:
- `SUBMIT_URL` to the Worker URL
- `TURNSTILE_SITE_KEY` to the Turnstile site key

## Custom domain later
- Add the domain to `ALLOWED_ORIGIN` in `wrangler.toml` (comma-separated) and redeploy.
- Add the domain to the Turnstile widget's hostnames.
- Optionally give the Worker a route like `api.yourdomain.com` and update `SUBMIT_URL`.

## If something goes wrong
- Spam getting through: lower the limit in `wrangler.toml`, or switch the Turnstile widget to a stricter mode.
- Token leaked: revoke it on GitHub (step 1 page) and create a new one with `wrangler secret put GITHUB_TOKEN`.
