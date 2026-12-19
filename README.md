# walker-apple-site

The marketing website for **Walker for Apple Watch and iPhone**, a walking sidecar that shows rich walk data live on the wrist and the story of every walk afterwards.

Plain HTML, CSS and JavaScript with no build step. GitHub Pages serves the `main` branch as it is, at https://walker-apple.wwarby.com (`CNAME`; DNS is a CNAME to wwarby.github.io on Cloudflare, like walker-pro.wwarby.com).

| Path | What |
| --- | --- |
| `index.html` | Home page: hero with a live watch demo, the sidecar idea, multiple screens and densities, walker fields, Find nearby, the iPhone app, after-the-walk insights, pricing and FAQ |
| `privacy/` | Privacy policy (App Store privacy policy URL) |
| `support/` | Support page and the Get in touch contact form (App Store support URL) |
| `404.html` | Not found page |
| `assets/css/site.css` | All styles. The page sky runs from golden hour to night as you scroll (`--p`, set by `site.js`) |
| `assets/js/site.js` | Scroll sky, reveal animations, the hero watch faces, field animations and the iPhone tabs |
| `assets/js/contact.js` | The support page's contact form: attachments, invisible Turnstile, sending and its sent and failed states |
| `contact-worker/` | Cloudflare Worker behind the web contact form and the iPhone app's support form (see Contact form) |
| `assets/fonts/` | Fraunces and Inter, variable, self-hosted, SIL Open Font License |
| `assets/img/` | Icon, touch icon and social image |

The site sets no cookies and loads nothing from other domains, which the privacy policy relies on. Two exceptions, both in the privacy policy: Cloudflare Turnstile on the support page, loaded only once the visitor starts using the contact form, and William's own usage statistics. Keep it that way.

## Usage analytics

Every page loads `https://i.wwarby.com/s.js` with `data-site="walker-apple-site"` (William's `wwarby/usage-analytics`; rules in `skills/app-telemetry` in wwarby/claude-config). It sends `page_view`, `page_leave`, `outbound_click`, `support_click` (mailto links) and `not_found` (404 page, via its `analytics-page` meta tag) on its own, and `store_click` for any App Store link. `contact.js` sends `form_submit` (form `contact`, outcome `sent`, `offline`, `failed`, `captcha`, `rate`, `too_big`, `required`). The privacy page's "Usage statistics" section has the opt-out and opt-in links (`data-analytics-opt-out` / `-opt-in`) and a status line from `site.js`. No cookies; nothing on localhost.

At launch, the nav, hero, pricing and finale buttons become App Store links. They already carry `data-placement` (`nav`, `hero`, `pricing-annual`, `pricing-lifetime`, `finale`). Give each link campaign tokens so App Store Connect shows which button sent each install: `?pt=<William's provider token>&ct=walker-apple-site-<placement>` (the provider token is shown by App Store Connect's campaign link generator).

To preview locally: `python3 -m http.server` in this folder, then open http://localhost:8000.

Before launch: point the pricing and hero buttons at the App Store listing (with campaign tokens, see Usage analytics), and check the privacy policy against the app as built.

## Contact form

The **Get in touch** form on the support page (`assets/js/contact.js`) posts to a Cloudflare Worker in
`contact-worker/`, served at `https://walker-apple-api.wwarby.com/contact`. The Worker checks the form's Cloudflare
Turnstile token (invisible, run when Send is pressed), then emails the message and up to 5 attachments (10 MB in all) to
walker-pro@wwarby.com through Resend, with the sender's address as Reply-To when they give one. Name, email and device
are optional; what it's about (bug, idea or question) and the message are required. It also has a honeypot field and
allows 5 messages a minute per IP address. The Turnstile script (challenges.cloudflare.com) loads only when the visitor
first focuses or touches the form.

The same Worker serves `POST /support` for the iPhone app's in-app support form, which can't run Turnstile. It takes
JSON (`kind` bug/idea/question, `message` 3 to 5,000 characters, optional `email`, `app`, `device`, `os`, `locale` and an
optional base64 PNG or JPEG `screenshot` of up to 5 MB), and is protected by the same per-IP rate limit, a required
`X-Walker-App: ios` header, strict size and type checks, and by refusing any request with an `Origin` header, so a web
page can't use it to skip Turnstile. It sends no CORS headers. Replies are `{ "ok": true }` or
`{ "ok": false, "error": "forbidden" | "invalid" | "too_big" | "rate" | "failed" }`. Emails from the two routes have
subjects starting `[Walker website]` and `[Walker app]`, so they stand apart from the Garmin app's in the shared inbox.

Tests for both routes, with Turnstile, Resend and the rate limiter faked: `cd contact-worker && node --test`. On
`localhost` the page uses Turnstile's always-pass test key.

### Deploying

The Worker is `walker-apple-contact` on William's Cloudflare account; its settings are in `contact-worker/wrangler.jsonc`.
It is deployed and live at `walker-apple-api.wwarby.com` (a Worker custom domain). It depends on:

1. The invisible Turnstile widget "Walker (Apple Watch) contact form" for hostname `walker-apple.wwarby.com`, whose site
   key is `TURNSTILE_SITE_KEY` in `assets/js/contact.js`.
2. `walker-apple-site@wwarby.com` can send through Resend (the wwarby.com sending domain).
3. Its two secrets: `npx wrangler secret put TURNSTILE_SECRET` (the widget's secret key) and
   `npx wrangler secret put RESEND_API_KEY` (a Resend key with sending access for wwarby.com). They stay set between
   deploys.

Then run `npx wrangler deploy` in `contact-worker/`. That needs `npx wrangler login` first (or a
`CLOUDFLARE_API_TOKEN`). Without either, deploy through the Cloudflare API connector: bundle with
`npx wrangler deploy --dry-run --minify --outdir scratch/worker`, then `PUT /accounts/{id}/workers/scripts/walker-apple-contact`
with the bundle as `index.js` and metadata listing every binding in `wrangler.jsonc` (the `vars` as `plain_text`, the
`LIMITER` rate limit) plus `"keep_bindings": ["secret_text"]`, so the two secrets survive. The custom domain
`walker-apple-api.wwarby.com` is attached once, with the Workers custom domains API or in the dashboard.
