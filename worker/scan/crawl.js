// The crawl, split into small steps so no single Worker request does much work:
//   site     robots.txt, the homepage (measured twice for server time) and whether http:// redirects
//   sitemap  find and read the XML sitemap (indexes and gzip included), then select pages
//   pages    analyze up to PAGES_PER_STEP pages per step; service hubs may add a few child pages
//   links    check a sample of internal links
//   verify   check canonical targets and a sample of sitemap entries
//   done     score everything (see score.js)
// Each step reads and returns a plain JSON "state" object, which the API saves in D1 between
// requests. The browser calls the next step until the scan is done, so the progress it shows is real.

import { safeFetch, looksLikeChallenge, UA_TOKEN, normalizeInput, gunzipCapped } from './net.js';
import { parseRobots, compactRobots, isAllowed, ROBOTS_MAX_BYTES } from './robots.js';
import { extractPage } from './extract.js';
import { classifyUrl } from './classify.js';
import { score } from './score.js';
import { CRAWLERS, REPORT_VERSION } from './spec.js';

export const LIMITS = {
  maxPages: 10, // including the homepage
  pagesPerStep: 2,
  linkChecks: 20,
  canonicalChecks: 5,
  sitemapChecks: 5,
  sitemapChildren: 3,
  htmlBytes: 2_000_000,
  sitemapBytes: 3_000_000,
  linksPerPage: 150,
  sitemapSample: 150,
  stepBudget: 40, // stop starting new requests past this many subrequests in one step
};

// Pages selected per type before the remaining slots are filled. Representative, not exhaustive.
const QUOTAS = [['service', 3], ['about', 1], ['contact', 1], ['location', 1], ['faq', 1], ['pricing', 1], ['work', 1], ['team', 1], ['blog', 1], ['other', 2]];
const FILL_ORDER = ['service', 'location', 'other', 'work', 'blog', 'team', 'faq', 'pricing', 'about', 'contact'];

export const ALL_TOKENS = [...CRAWLERS.search, ...CRAWLERS.info].map((c) => c.token);
const NON_PAGE = /\.(pdf|jpe?g|png|gif|webp|avif|svg|ico|zip|gz|rar|7z|mp3|mp4|mov|avi|wmv|webm|docx?|xlsx?|pptx?|csv|txt|xml|json|js|css|woff2?|ttf|eot|exe|dmg|apk|rss|atom)$/i;
const NON_CONTENT = /\/(wp-admin|wp-login|wp-json|wp-content|cart|checkout|my-account|account|login|logout|signin|sign-in|register|feed|cdn-cgi|xmlrpc|search|tag|category|author|page\/\d+)(\/|$)/i;
const stripWww = (h) => h.toLowerCase().replace(/^www\./, '');
const sameSite = (a, b) => stripWww(new URL(a).hostname) === stripWww(new URL(b).hostname);
export const norm = (u) => { const x = new URL(u); x.hash = ''; return x.href.replace(/\/$/, ''); };
// Cheap string form for matching against every sitemap entry without parsing each one.
const loose = (u) => String(u).trim().replace(/#.*$/, '').replace(/\/$/, '').replace(/^https?:\/\/(www\.)?/i, '').toLowerCase();
const shortPath = (u) => { try { const x = new URL(u); return x.pathname + x.search; } catch { return u; } };
const depth = (u) => { try { return new URL(u).pathname.split('/').filter(Boolean).length; } catch { return 9; } };

export function newState(input) {
  const url = input instanceof URL ? input : normalizeInput(input);
  const root = new URL('/', url);
  return {
    v: REPORT_VERSION,
    input: url.href,
    start: root.href,
    extra: url.pathname !== '/' || url.search ? url.href : null,
    phase: 'site',
    site: {},
    pages: [],
    startedAt: Date.now(),
  };
}

export function progress(state) {
  const pageSteps = Math.max(1, Math.ceil(Math.max(0, (state.pagesPlannedCount ?? LIMITS.maxPages) - 1) / LIMITS.pagesPerStep));
  const total = 2 + pageSteps + 2;
  const pending = state.pages.slice(1).filter((p) => p.status === 'pending');
  const doneSteps = { site: 0, sitemap: 1, pages: Math.max(2, 2 + pageSteps - Math.ceil(pending.length / LIMITS.pagesPerStep)), links: 2 + pageSteps, verify: 3 + pageSteps, done: total }[state.phase];
  const next = pending.slice(0, LIMITS.pagesPerStep).map((p) => shortPath(p.url));
  const label = {
    site: 'Reading robots.txt and your homepage',
    sitemap: 'Reading your XML sitemap and choosing pages',
    pages: next.length ? `Analyzing ${next.join(' and ')}` : 'Analyzing your pages',
    links: 'Testing internal links',
    verify: 'Checking canonical tags and sitemap entries',
    done: 'Scoring your results',
  }[state.phase];
  return {
    phase: state.phase,
    label,
    done: Math.min(doneSteps, total),
    total,
    pages: state.pages.map((p) => ({ path: shortPath(p.url), status: p.status, type: p.type })),
  };
}

export async function runStep(state, ctx) {
  if (state.v !== REPORT_VERSION) throw Object.assign(new Error('outdated scan state'), { code: 'version' });
  ctx.requests = 0; // counted by ctx.fetch; Workers Free allows 50 subrequests per request
  unpackPages(state);
  if (state.phase === 'site') await stepSite(state, ctx);
  else if (state.phase === 'sitemap') await stepSitemap(state, ctx);
  else if (state.phase === 'pages') await stepPages(state, ctx);
  else if (state.phase === 'links') await stepLinks(state, ctx);
  else if (state.phase === 'verify') await stepVerify(state, ctx);
  if (state.phase === 'done' && !state.report) {
    state.finishedAt = state.finishedAt || Date.now();
    state.report = score(state);
    // The per-page content model is scratch work for scoring; don't persist it with the finished state.
    for (const p of state.pages || []) delete p.model;
  }
  packPages(state);
  return state;
}

// The scan state is re-read and re-written on every step, so analyzed pages are stored compactly:
// zero-valued block fields and false link flags are dropped, and same-site links keep only their path.
// unpackPages restores the full shape before any step reads it.
const ZERO_FIELDS = ['s', 'g', 'f'];
const originOf = (p) => { try { return new URL(p.finalUrl || p.url).origin; } catch { return null; } };
function packPages(state) {
  for (const p of state.pages || []) {
    if (!p.facts || p.packed) continue;
    const origin = originOf(p);
    for (const b of p.facts.blocks || []) for (const k of ZERO_FIELDS) if (!b[k]) delete b[k];
    for (const l of p.facts.links || []) {
      if (!l.nav) delete l.nav;
      if (!l.x) delete l.x;
      if (origin && l.href.startsWith(origin + '/')) l.href = l.href.slice(origin.length);
    }
    p.packed = origin || true;
  }
}
function unpackPages(state) {
  for (const p of state.pages || []) {
    if (!p.packed) continue;
    const origin = typeof p.packed === 'string' ? p.packed : null;
    for (const b of p.facts.blocks || []) for (const k of ZERO_FIELDS) b[k] = b[k] || 0;
    for (const l of p.facts.links || []) {
      l.nav = Boolean(l.nav);
      l.x = l.x || 0;
      if (origin && l.href.startsWith('/')) l.href = origin + l.href;
    }
    delete p.packed;
  }
}

// ---------- robots.txt ----------

// Classification follows Google's documented handling and RFC 9309:
//   ok         2xx plain text (an empty file is valid and allows everything)
//   missing    404/410 and other 4xx except 401/403/429, or more than 5 redirects (Google: treat as 404)
//   forbidden  401/403: Google treats these as "no restrictions" too, but they usually mean a misconfiguration
//   html       2xx HTML page; Google still reads rule-like lines from it, and so do we
//   malformed  2xx text with no line Google would recognize (no restrictions apply)
//   error      429 (rate limited) or 5xx (server error): crawlers stop
//   unavailable  we couldn't get an answer at all (network failure, timeout, firewall challenge)
async function fetchRobots(origin, ctx) {
  const url = new URL('/robots.txt', origin).href;
  const res = await safeFetch(url, ctx, { accept: 'text/plain,*/*;q=0.5', maxBytes: ROBOTS_MAX_BYTES });
  const out = { url, status: res.status ?? null, hops: (res.hops || []).length };
  if (res.error === 'too-many-redirects') return { ...out, kind: 'missing', reason: 'more than 5 redirects' };
  if (res.error) return { ...out, kind: 'unavailable', error: describeError(res.error), failure: res.error === 'timeout' ? 'timeout' : 'network' };
  if (looksLikeChallenge(res)) return { ...out, kind: 'unavailable', challenge: true, failure: 'firewall' };
  if (res.status === 429) return { ...out, kind: 'error', rateLimited: true };
  if (res.status >= 500) return { ...out, kind: 'error' };
  if (res.status === 401 || res.status === 403) return { ...out, kind: 'forbidden' };
  if (res.status >= 400) return { ...out, kind: 'missing' };
  if (res.status < 200 || res.status >= 300) return { ...out, kind: 'unavailable', error: 'unexpected response', failure: 'network' };
  const isHtml = /^\s*<(!doctype|html|head|body)/i.test(res.body) || (/text\/html/i.test(res.headers['content-type'] || '') && /<html/i.test(res.body.slice(0, 2000)));
  const parsed = parseRobots(res.body);
  const compact = compactRobots(parsed, [UA_TOKEN, ...ALL_TOKENS]);
  const base = { ...out, rules: compact, sitemaps: compact.sitemaps, groupCount: parsed.groups.length, finalUrl: res.url, bytes: res.bytes, truncated: res.truncated };
  if (isHtml) return { ...base, kind: 'html' };
  if (res.body.trim() && !parsed.recognized) return { ...base, kind: 'malformed' };
  return { ...base, kind: 'ok' };
}

// robots.txt kinds whose rules we apply (missing, forbidden and malformed impose none).
export const robotsRules = (robots) => (robots && (robots.kind === 'ok' || robots.kind === 'html') ? robots.rules : null);

function describeError(code) {
  return ({
    timeout: 'the server took too long to respond',
    network: 'the connection failed',
    'too-many-redirects': 'too many redirects',
    'bad-redirect': 'an invalid redirect',
    budget: 'our request limit for this scan',
  })[code] || 'no response';
}

function pageFetchSummary(res) {
  return {
    status: res.status ?? null,
    ms: res.ms ?? null,
    ttfb: res.ttfb ?? null,
    dnsMs: res.dnsMs ?? null,
    bytes: res.bytes ?? 0,
    truncated: Boolean(res.truncated),
    hops: (res.hops || []).length,
    contentType: res.headers?.['content-type'] || null,
    encoding: res.headers?.['content-encoding'] || null,
    xRobots: res.headers?.['x-robots-tag'] || null,
  };
}

async function analyzePage(page, ctx, robots) {
  if (robots && !isAllowed(robots, UA_TOKEN, shortPath(page.url)).allowed) {
    page.status = 'skipped';
    page.reason = 'robots.txt asks crawlers like ours not to visit';
    return null;
  }
  const res = await safeFetch(page.url, ctx, { maxBytes: LIMITS.htmlBytes });
  page.fetch = pageFetchSummary(res);
  if (res.error) { page.status = 'error'; page.failure = res.error === 'timeout' ? 'timeout' : 'network'; page.reason = describeError(res.error); return res; }
  page.finalUrl = res.url;
  if (looksLikeChallenge(res)) { page.status = 'error'; page.reason = 'blocked by a firewall or bot-protection check'; page.challenge = true; page.failure = 'firewall'; return res; }
  if (res.status < 200 || res.status >= 300) {
    page.status = 'error';
    page.reason = `HTTP ${res.status}`;
    page.failure = [401, 402, 403, 429].includes(res.status) ? 'refused' : 'http';
    return res;
  }
  const type = res.headers['content-type'] || '';
  if (type && !/html|xml/i.test(type)) { page.status = 'error'; page.reason = 'not an HTML page'; page.failure = 'type'; return res; }
  const facts = await extractPage(res.body, res.url);
  facts.links = facts.links.slice(0, LIMITS.linksPerPage);
  page.facts = facts;
  page.status = 'done';
  return res;
}

// ---------- site ----------

async function stepSite(state, ctx) {
  let robots = await fetchRobots(state.start, ctx);
  const home = { url: state.start, source: 'home', type: 'home', status: 'pending' };
  state.pages = [home];
  const homeRes = await analyzePage(home, ctx, robotsRules(robots));
  state.site.homeFetched = Boolean(homeRes && !homeRes.error && !home.challenge && home.fetch?.status);
  if (home.challenge) state.site.challenge = true;
  if (home.finalUrl) {
    state.site.homeUrl = home.finalUrl;
    home.url = home.finalUrl;
    // Redirected to another host (for example example.com -> www.example.com): its robots.txt is the one that applies.
    if (new URL(home.finalUrl).origin !== new URL(state.start).origin) robots = await fetchRobots(new URL(home.finalUrl).origin, ctx);
  }
  state.site.robots = robots;
  if (robots.challenge) state.site.challenge = true;

  const finalUrl = state.site.homeUrl || state.start;
  if (home.status === 'done') {
    // Server response time: the faster of two measurements of the final URL, excluding redirects
    // and our DNS safety lookups. One sample is easily skewed by a cold cache.
    const again = await safeFetch(finalUrl, ctx, { read: false });
    const samples = [home.fetch?.ttfb, again.error ? null : again.ttfb].filter((x) => Number.isFinite(x));
    state.site.ttfb = samples.length ? Math.min(...samples) : null;
    state.site.ttfbSamples = samples;
  }
  if (state.site.homeFetched && finalUrl.startsWith('https://')) {
    const httpRes = await safeFetch(`http://${new URL(finalUrl).host}/`, ctx, { read: false });
    if (httpRes.error === 'timeout' || httpRes.error === 'network') state.site.httpRedirect = { kind: 'closed' };
    else if (httpRes.error) state.site.httpRedirect = { kind: 'other' };
    else if (httpRes.hops.length && httpRes.url.startsWith('https://')) state.site.httpRedirect = { kind: 'https' };
    else state.site.httpRedirect = { kind: httpRes.url.startsWith('http://') ? 'http' : 'other' };
  }
  state.phase = home.status === 'done' ? 'sitemap' : 'done';
  if (state.phase === 'done') state.pagesPlannedCount = 1;
}

// ---------- sitemap ----------

const locs = (xml) => [...xml.matchAll(/<loc>\s*(?:<!\[CDATA\[)?\s*([^<\]]+?)\s*(?:\]\]>)?\s*<\/loc>/gi)].map((m) => m[1].replace(/&amp;/g, '&').trim());

async function readSitemap(url, ctx) {
  const res = await safeFetch(url, ctx, { accept: 'application/xml,text/xml;q=0.9,*/*;q=0.5', maxBytes: LIMITS.sitemapBytes, raw: true });
  if (res.error) return { kind: 'unavailable', url, error: describeError(res.error) };
  if (res.status === 404 || res.status === 410) return { kind: 'missing', url };
  const text0 = new TextDecoder('utf-8', { fatal: false }).decode(res.body.subarray(0, 20000));
  if (looksLikeChallenge({ ...res, body: text0 })) return { kind: 'unavailable', url, error: 'blocked by a firewall' };
  if (res.status < 200 || res.status >= 300) return { kind: res.status >= 500 || res.status === 429 ? 'unavailable' : 'missing', url, status: res.status };
  let body;
  let gzip = false;
  let truncated = res.truncated;
  if (res.body[0] === 0x1f && res.body[1] === 0x8b) {
    const out = await gunzipCapped(res.body, LIMITS.sitemapBytes);
    if (!out) return { kind: 'invalid', url: res.url, reason: 'the gzip file couldn’t be decompressed' };
    body = out.text;
    gzip = true;
    truncated = truncated || out.truncated;
  } else {
    body = new TextDecoder('utf-8', { fatal: false }).decode(res.body);
  }
  const redirected = (res.hops || []).length > 0;
  if (/<sitemapindex[\s>]/i.test(body)) return { kind: 'index', url: res.url, children: locs(body), gzip, redirected };
  if (/<urlset[\s>]/i.test(body)) {
    const list = locs(body);
    const lastmod = (body.match(/<lastmod>/gi) || []).length;
    return list.length ? { kind: 'ok', url: res.url, urls: list, gzip, truncated, lastmod, redirected } : { kind: 'invalid', url: res.url, reason: 'it lists no pages', gzip };
  }
  if (/^\s*<(!doctype|html)/i.test(body)) return { kind: 'missing', url, soft: true };
  return { kind: 'invalid', url: res.url, reason: 'it isn’t a valid XML sitemap', gzip };
}

// Child sitemaps most likely to list the pages that matter come first.
function childPriority(u) {
  const p = u.toLowerCase();
  if (/page|service|location|area|landing|main/.test(p)) return 0;
  if (/(^|[/_-])(post|blog|news|article)/.test(p)) return 2;
  if (/tag|category|author|product_cat|attachment|image|video|format/.test(p)) return 4;
  if (/product/.test(p)) return 3;
  return 1;
}

async function stepSitemap(state, ctx) {
  const homeUrl = state.site.homeUrl || state.start;
  const origin = new URL(homeUrl).origin;
  const declared = (state.site.robots?.sitemaps || []).filter((u) => /^https?:\/\//i.test(u)).slice(0, 3);
  const candidates = declared.length ? declared : ['/sitemap.xml', '/sitemap_index.xml', '/wp-sitemap.xml'].map((p) => origin + p);
  const tried = [];
  let result = null;
  let unavailable = null;
  const safeRead = async (url) => {
    try { return await readSitemap(url, ctx); } catch (err) { return { kind: 'unavailable', url, error: err.code === 'private' ? 'it points to a private network address' : 'it couldn’t be read' }; }
  };
  for (const url of candidates) {
    tried.push(url);
    const r = await safeRead(url);
    if (r.kind === 'index') {
      const children = [...new Set(r.children)].sort((a, b) => childPriority(a) - childPriority(b));
      if (!children.length) { result = { kind: 'invalid', url: r.url, reason: 'the sitemap index lists no sitemaps' }; break; }
      const read = [];
      const urls = [];
      let gzip = r.gzip;
      let failed = 0;
      for (const child of children.slice(0, LIMITS.sitemapChildren)) {
        const c = await safeRead(child);
        if (c.kind === 'ok') { read.push(child); urls.push(...c.urls); gzip = gzip || c.gzip; } else failed++;
      }
      result = urls.length
        ? { kind: 'ok', url: r.url, index: true, childCount: children.length, childrenRead: read.length, childrenFailed: failed, urls, gzip }
        : { kind: failed ? 'unavailable' : 'invalid', url: r.url, index: true, childCount: children.length, reason: 'its child sitemaps couldn’t be read', error: 'its child sitemaps couldn’t be read' };
      break;
    }
    if (r.kind === 'ok') { result = r; break; }
    if (r.kind === 'invalid') { result = r; break; }
    if (r.kind === 'unavailable') unavailable = unavailable || r;
  }
  // If nothing was found but a location errored, we can't say for sure that there's no sitemap.
  const out = { ...(result || unavailable || { kind: 'missing' }), tried };
  let fullSet = null;
  if (out.urls) {
    const all = out.urls;
    const unique = [...new Set(all)];
    fullSet = new Set(unique.map(loose));
    let offSite = 0, insecure = 0, withQuery = 0, relative = 0;
    for (const u of unique.slice(0, 2000)) {
      let x;
      try { x = new URL(u); } catch { relative++; continue; }
      if (!/^https?:$/.test(x.protocol)) { relative++; continue; }
      if (!sameSite(x.href, homeUrl)) offSite++;
      if (x.protocol === 'http:' && homeUrl.startsWith('https://')) insecure++;
      if (x.search) withQuery++;
    }
    out.count = all.length;
    out.quality = { unique: unique.length, duplicates: all.length - unique.length, offSite, insecure, withQuery, relative };
    out.sample = unique.filter((u) => { try { return sameSite(u, homeUrl); } catch { return false; } }).slice(0, LIMITS.sitemapSample);
    delete out.urls;
  }
  state.site.sitemap = out;
  planPages(state, fullSet);
  state.phase = state.pages.length > 1 ? 'pages' : 'links';
}

// ---------- page selection ----------

function candidateUrl(raw, homeUrl) {
  let u;
  try { u = new URL(raw, homeUrl); } catch { return null; }
  if (!/^https?:$/.test(u.protocol) || !sameSite(u.href, homeUrl)) return null;
  if (u.search || NON_PAGE.test(u.pathname) || NON_CONTENT.test(u.pathname)) return null;
  u.hash = '';
  return u;
}

function planPages(state, fullSet) {
  const home = state.pages[0];
  const homeUrl = state.site.homeUrl || state.start;
  const homeKeys = new Set([norm(homeUrl), norm(state.start)]);
  const inMap = (u) => Boolean(fullSet && fullSet.has(loose(u)));
  const cands = new Map();
  const add = (raw, { text = '', nav = false, onHome = false, sitemap = false } = {}) => {
    const u = candidateUrl(raw, homeUrl);
    if (!u) return;
    const key = norm(u.href);
    if (homeKeys.has(key)) return;
    let c = cands.get(key);
    if (!c) { c = { url: u.href, key, text: '', nav: false, onHome: false, inSitemap: inMap(u.href) }; cands.set(key, c); }
    if (text && !c.text) c.text = text;
    c.nav = c.nav || nav;
    c.onHome = c.onHome || onHome;
    c.inSitemap = c.inSitemap || sitemap;
  };
  for (const l of home.facts?.links || []) add(l.href, { text: l.text, nav: l.nav, onHome: true });
  for (const u of state.site.sitemap?.sample || []) add(u, { sitemap: true });
  for (const c of cands.values()) c.type = classifyUrl(c.url, c.text);
  const usable = [...cands.values()].filter((c) => c.type !== 'legal');
  const rank = (c) => (c.nav ? 0 : 4) + (c.onHome ? 0 : 2) + (c.inSitemap ? 0 : 1) + depth(c.url) * 0.5;
  const byType = new Map();
  for (const c of usable.sort((a, b) => rank(a) - rank(b) || (a.url < b.url ? -1 : 1))) {
    if (!byType.has(c.type)) byType.set(c.type, []);
    byType.get(c.type).push(c);
  }
  const room = LIMITS.maxPages - 1;
  const picked = [];
  const take = (c, source) => { if (picked.length < room && !picked.some((p) => p.key === c.key)) picked.push({ ...c, source }); };
  if (state.extra) {
    const u = candidateUrl(state.extra, homeUrl);
    if (u && !homeKeys.has(norm(u.href))) {
      const key = norm(u.href);
      const existing = cands.get(key);
      take({ url: u.href, key, text: existing?.text || '', nav: existing?.nav || false, onHome: existing?.onHome || false, inSitemap: inMap(u.href), type: classifyUrl(u.href, existing?.text) }, 'input');
    }
  }
  for (const [type, n] of QUOTAS) for (const c of (byType.get(type) || []).slice(0, n)) take(c, c.nav ? 'nav' : c.onHome ? 'link' : 'sitemap');
  // Fill the remaining slots round-robin across types, so one kind of page can't crowd out the rest.
  let added = true;
  while (picked.length < room && added) {
    added = false;
    for (const type of FILL_ORDER) {
      const next = (byType.get(type) || []).find((c) => !picked.some((p) => p.key === c.key));
      if (next && picked.length < room) { take(next, next.nav ? 'nav' : next.onHome ? 'link' : 'sitemap'); added = true; }
    }
  }
  home.inSitemap = fullSet ? inMap(homeUrl) || inMap(state.start) : null;
  if (!fullSet) for (const c of picked) c.inSitemap = null;
  state.pages = [home, ...picked.map((c) => ({ url: c.url, source: c.source, type: c.type, nav: c.nav, onHome: c.onHome, inSitemap: c.inSitemap, status: 'pending' }))];
  state.pagesPlannedCount = state.pages.length;
  const typeCounts = {};
  for (const c of usable) typeCounts[c.type] = (typeCounts[c.type] || 0) + 1;
  state.site.discovery = {
    discovered: cands.size, // unique same-site page URLs from the homepage's links and the sitemaps we read
    eligible: usable.length, // excluding legal, account and utility pages
    sitemapUrls: state.site.sitemap?.count ?? 0,
    homeLinks: new Set((home.facts?.links || []).map((l) => candidateUrl(l.href, homeUrl)).filter(Boolean).map((u) => norm(u.href))).size,
    selected: picked.length + 1,
    byType: typeCounts,
    hubAdded: 0,
  };
}

// A services or locations hub that links to detail pages we haven't selected: add up to two of
// them while there's room, so a site whose homepage links only to the hub is still represented.
function discoverFromHub(state, page) {
  const room = LIMITS.maxPages - state.pages.length;
  if (room <= 0 || !page.facts || !['service', 'location'].includes(page.type)) return;
  const selectedSameType = state.pages.filter((p) => p.type === page.type).length;
  if (selectedSameType >= 4) return;
  const homeUrl = state.site.homeUrl || state.start;
  const have = new Set(state.pages.flatMap((p) => [p.url, p.finalUrl].filter(Boolean).map(norm)));
  const hubPath = new URL(page.finalUrl || page.url).pathname.replace(/\/$/, '');
  const kids = [];
  for (const l of page.facts.links) {
    if (l.x) continue; // links in menus and footers aren't the hub's own children
    const u = candidateUrl(l.href, homeUrl);
    if (!u || have.has(norm(u.href))) continue;
    const type = classifyUrl(u.href, l.text);
    const child = hubPath && hubPath !== '' && u.pathname.startsWith(`${hubPath}/`);
    if (type !== page.type && !child) continue;
    have.add(norm(u.href));
    kids.push({ url: u.href, source: 'hub', type: type === 'other' ? page.type : type, status: 'pending', via: page.url });
    if (kids.length >= Math.min(2, room)) break;
  }
  if (!kids.length) return;
  state.pages.push(...kids);
  state.pagesPlannedCount = state.pages.length;
  if (state.site.discovery) { state.site.discovery.hubAdded += kids.length; state.site.discovery.selected += kids.length; }
}

// ---------- pages ----------

async function stepPages(state, ctx) {
  const robots = robotsRules(state.site.robots);
  const batch = state.pages.filter((p) => p.status === 'pending').slice(0, LIMITS.pagesPerStep);
  await Promise.all(batch.map((p) => analyzePage(p, ctx, robots).catch((err) => {
    p.status = 'error';
    p.failure = 'network';
    p.reason = err && err.code === 'private' ? 'it points to a private network address' : 'it couldn’t be analyzed';
  })));
  for (const p of batch) if (p.status === 'done' && p.source !== 'hub') discoverFromHub(state, p);
  if (!state.pages.some((p) => p.status === 'pending')) state.phase = 'links';
}

// ---------- links ----------

async function checkUrlStatus(url, ctx) {
  try {
    let res = await safeFetch(url, ctx, { method: 'HEAD', read: false, timeout: 7000 });
    if (!res.error && [403, 405, 501].includes(res.status)) res = await safeFetch(url, ctx, { read: false, timeout: 7000 });
    return { status: res.error ? null : res.status, hops: (res.hops || []).length, finalUrl: res.url, error: res.error || null };
  } catch (err) {
    return { status: null, error: err?.code || 'network' };
  }
}

async function pool(items, n, fn, ctx) {
  let i = 0;
  const run = async () => {
    while (i < items.length) {
      const item = items[i++];
      if (ctx.requests >= LIMITS.stepBudget) { item.skipped = true; continue; }
      await fn(item);
    }
  };
  await Promise.all(Array.from({ length: n }, run));
}

async function stepLinks(state, ctx) {
  const homeUrl = state.site.homeUrl || state.start;
  const robots = robotsRules(state.site.robots);
  const analyzed = new Set(state.pages.flatMap((p) => [p.url, p.finalUrl].filter(Boolean).map(norm)));
  const queue = [];
  const queued = new Set();
  // Content links first, then menu links, so the sample isn't just the navigation again.
  const all = state.pages.flatMap((p) => (p.facts?.links || []).map((l) => ({ ...l, from: p.url })));
  all.sort((a, b) => a.x - b.x);
  for (const l of all) {
    if (queue.length >= LIMITS.linkChecks) break;
    let key;
    try { if (!sameSite(l.href, homeUrl)) continue; key = norm(l.href); } catch { continue; }
    let path;
    try { path = new URL(l.href).pathname; } catch { continue; }
    if (analyzed.has(key) || queued.has(key) || NON_CONTENT.test(path) || NON_PAGE.test(path)) continue;
    if (robots && !isAllowed(robots, UA_TOKEN, shortPath(l.href)).allowed) continue;
    queued.add(key);
    queue.push({ url: l.href, from: l.from });
  }
  // Only links the scan hasn't already fetched: analyzed pages are scored separately in
  // "Selected pages load without errors", so counting them here too would penalize one page twice.
  const checked = [];
  await pool(queue, 4, async (item) => {
    const r = await checkUrlStatus(item.url, ctx);
    checked.push({ url: item.url, from: item.from, status: r.status });
  }, ctx);
  checked.sort((a, b) => (a.url < b.url ? -1 : a.url > b.url ? 1 : 0));
  state.links = { checked, queued: queue.length, budgetSkipped: queue.filter((q) => q.skipped).length };
  state.phase = 'verify';
}

// ---------- verify ----------

// Reads just enough of a page to see its status, robots directives and canonical tag.
async function peekPage(url, ctx) {
  try {
    const res = await safeFetch(url, ctx, { maxBytes: 200_000, timeout: 7000 });
    if (res.error) return { status: null, error: res.error };
    const head = String(res.body).slice(0, 200_000);
    const robotsMeta = [...head.matchAll(/<meta[^>]+name=["']?(robots|googlebot)["']?[^>]*>/gi)].map((m) => (m[0].match(/content=["']([^"']*)/i) || [])[1] || '').join(',').toLowerCase();
    const canon = (head.match(/<link[^>]+rel=["']?canonical["']?[^>]*>/i) || [])[0];
    let canonical = null;
    if (canon) { const h = (canon.match(/href=["']([^"']+)/i) || [])[1]; try { canonical = h ? new URL(h, res.url).href : null; } catch { canonical = null; } }
    return {
      status: res.status,
      hops: (res.hops || []).length,
      finalUrl: res.url,
      noindex: /\b(noindex|none)\b/.test(`${robotsMeta},${(res.headers['x-robots-tag'] || '').toLowerCase()}`),
      canonical,
      challenge: looksLikeChallenge(res),
    };
  } catch (err) {
    return { status: null, error: err?.code || 'network' };
  }
}

async function stepVerify(state, ctx) {
  const homeUrl = state.site.homeUrl || state.start;
  const known = new Map(); // normalized URL -> status we already observed
  for (const p of state.pages) if (p.fetch?.status) { known.set(norm(p.url), p.fetch.status); if (p.finalUrl) known.set(norm(p.finalUrl), p.fetch.status); }
  for (const l of state.links?.checked || []) if (l.status) known.set(norm(l.url), l.status);

  // Canonical targets that point elsewhere on the site and that we haven't otherwise fetched.
  const canonTargets = [];
  for (const p of state.pages) {
    const c = p.facts?.canonical;
    if (!c || canonTargets.length >= LIMITS.canonicalChecks) continue;
    let key;
    try { if (!/^https?:/i.test(c) || !sameSite(c, homeUrl)) continue; key = norm(c); } catch { continue; }
    if (key === norm(p.finalUrl || p.url) || known.has(key) || canonTargets.some((t) => t.key === key)) continue;
    canonTargets.push({ url: c, key });
  }
  // Sitemap entries we didn't select, spread across the list.
  const sample = state.site.sitemap?.sample || [];
  const sitemapTargets = [];
  if (sample.length) {
    const analyzed = new Set(state.pages.flatMap((p) => [p.url, p.finalUrl].filter(Boolean).map(norm)));
    const pool0 = sample.filter((u) => { try { return !analyzed.has(norm(u)); } catch { return false; } });
    const stepN = Math.max(1, Math.floor(pool0.length / LIMITS.sitemapChecks));
    for (let i = 0; i < pool0.length && sitemapTargets.length < LIMITS.sitemapChecks; i += stepN) sitemapTargets.push({ url: pool0[i] });
  }
  const canonical = [];
  await pool(canonTargets, 3, async (t) => { const r = await checkUrlStatus(t.url, ctx); canonical.push({ url: t.url, status: r.status, hops: r.hops || 0 }); }, ctx);
  const sitemap = [];
  await pool(sitemapTargets, 3, async (t) => { const r = await peekPage(t.url, ctx); sitemap.push({ url: t.url, ...r }); }, ctx);
  state.verify = { canonical, sitemap };
  state.phase = 'done';
}
