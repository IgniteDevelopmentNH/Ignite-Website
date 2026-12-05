# AI Search Readiness Test: offline engine tests

Not deployed: `worker/` is in `.assetsignore`, and the Worker bundle only includes modules imported from `worker/index.js`.

```
cd worker/scan/test
npm install
npm test
```

- `extract.test.mjs`: extraction regressions found during the v2 benchmark (void elements, layout-state classes such as `no-sidebar` on `<body>`, a `display:none` load guard on `<body>`).
- `fixtures.mjs`: 34 synthetic sites served from a mocked network and DNS (robots.txt status kinds, blocked platforms and ceilings, noindex/nosnippet, JavaScript shells, thin and duplicated content, online vs local geography, placeholder and conflicting schema, gzip sitemap indexes, firewalls, determinism). Each scenario asserts score ranges, statuses, ceilings and platform indicators. Pass a different engine directory as the first argument to compare versions: `node fixtures.mjs file:///path/to/worker/scan/`.

Node runs the engine with Miniflare's HTMLRewriter port (`setup.mjs`). CPU timings from Node aren't comparable to Workers CPU time.
