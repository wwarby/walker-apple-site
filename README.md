# walker-pro-apple-site

The marketing website for **Walker Pro for Apple Watch and iPhone**, a walking sidecar that shows rich walk data live on the wrist and the story of every walk afterwards.

Plain HTML, CSS and JavaScript with no build step. GitHub Pages serves the `main` branch as it is, at https://walker-pro-apple.wwarby.com (`CNAME`; DNS is a CNAME to wwarby.github.io on Cloudflare, like walker-pro.wwarby.com).

| Path | What |
| --- | --- |
| `index.html` | Home page: hero with a live watch demo, the sidecar idea, multiple screens and densities, walker fields, Find nearby, the iPhone app, after-the-walk insights, pricing and FAQ |
| `privacy/` | Privacy policy (App Store privacy policy URL) |
| `support/` | Support page and contact (App Store support URL) |
| `404.html` | Not found page |
| `assets/css/site.css` | All styles. The page sky runs from golden hour to night as you scroll (`--p`, set by `site.js`) |
| `assets/js/site.js` | Scroll sky, reveal animations, the hero watch faces, field animations and the iPhone tabs |
| `assets/fonts/` | Fraunces and Inter, variable, self-hosted, SIL Open Font License |
| `assets/img/` | Icon, touch icon and social image |

The site sets no cookies and loads nothing from other domains, which the privacy policy relies on. Keep it that way.

To preview locally: `python3 -m http.server` in this folder, then open http://localhost:8000.

Before launch: point the pricing and hero buttons at the App Store listing, and check the privacy policy against the app as built.
