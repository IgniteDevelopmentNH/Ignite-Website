# Ignite Development website

Static marketing site for ignitedevelopment.net. No framework and no npm dependencies.

```bash
node build.mjs   # writes the finished site to the repo root
node serve.mjs   # previews it at http://localhost:8090
```

- `src/pages/`: one file per page. The first line is a JSON comment with the title and description.
- `src/partials/`: shared pieces, included with `{{> name}}`.
- `src/layout.html`: nav, footer, and `<head>` for every page.
- `public/`: CSS, JS, fonts, images, and `_redirects` and `_headers`, copied to the root as is.

## /meet scheduler

`/meet` is an unlisted, noindexed availability poll (a branded when2meet). Clients enter a four-digit code (or open `/meet/1234`) and paint the times they're free. The **Admin** button in the top right opens the dashboard for creating events and reading results.

- `src/pages/meet.html` (uses `src/layout-app.html`), `public/assets/meet.css`, `public/assets/meet.js`: the page.
- `worker/index.js`: the Cloudflare Worker behind `/api/*` and `/meet/*`. Everything else is served as static files without touching it.
- Data lives in a D1 database (`ignite-meet`, binding `DB`). Wrangler creates it on the first deploy and the Worker creates its own tables.
- The admin password is the `ADMIN_PASSWORD` secret. Set or change it with `npx wrangler secret put ADMIN_PASSWORD` or in the Cloudflare dashboard (Workers > ignite-site > Settings > Variables and Secrets). Changing it logs everyone out.

To try it locally with a throwaway database, put `ADMIN_PASSWORD=anything` in `.dev.vars` (git-ignored), then:

```bash
node build.mjs && npx wrangler dev
```

## /ai-search-test (AI Search Readiness Test)

A free, public tool that grades how ready a website is for AI search. It's linked from the nav, the footer and the home page.

- `src/pages/ai-search-test.html`, `public/assets/aiscan.css`, `public/assets/aiscan.js`: the page. Its methodology, limitations and FAQ are static HTML, so crawlers can read them.
- `worker/scan/`: the backend behind `/api/scan`, with no AI and no paid APIs.
  - `net.js`: URL validation and SSRF protection. Only http/https on default ports, no IP-address or internal hosts, DNS-over-HTTPS pre-check of every host and every redirect, 2 MB / 9 s limits.
  - `robots.js`: robots.txt parsing with Google's matching rules.
  - `extract.js`: reads each page with HTMLRewriter.
  - `crawl.js`: runs the scan in small steps (robots + homepage, sitemap, 2 pages at a time, link check), so each request stays under the Workers Free limits.
  - `score.js`: deterministic scoring and recommendations. Ten categories, 48 checks, 100 points.
  - `api.js`: routes, caching (same address for 6 hours), rate limits (5 new tests per IP per 10 minutes, 25 a day, 1,000 a day site-wide) and D1 storage.
- Data goes in the existing `ignite-meet` D1 database, in the `scans` and `scan_hits` tables, which the Worker creates. Reports are kept 30 days. Rate-limit rows store a salted hash of the IP, never the IP itself, for 2 days.
- Optional Worker variables: `SCAN_DAILY_LIMIT` (site-wide new tests per day, default 1000) and `SCAN_SALT` (salt for the IP hash).
- "Schedule a Free Meeting" goes to `/contact?topic=meeting&report=<id>`. The contact page fills in a meeting request and offers a checkbox to attach the report link. There is no self-serve booking calendar yet.

## Editing

Edit `src/` and `public/`, not the generated files at the root (`*.html`, `assets/`, and so on). Run the build, then commit the sources and the generated files together. The host serves the repo root, so no build step is needed when deploying.
