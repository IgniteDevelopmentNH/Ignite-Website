// The crawl, split into small steps so no single Worker request does much work:
//   site     robots.txt, the homepage, and whether http:// redirects to https://
//   sitemap  find and read the XML sitemap, then pick which pages to analyze
//   pages    analyze up to PAGES_PER_STEP pages per step
//   links    check a sample of internal links for errors
//   done     score everything (see score.js)
// Each step reads and returns a plain JSON "state" object, which the API saves in D1
// between requests. The browser calls the next step until the scan is done, so the
// progress it shows is real.

import { safeFetch, looksLikeChallenge, UA_TOKEN, normalizeInput } from './net.js';
import { parseRobots, compactRobots, isAllowed, ROBOTS_MAX_BYTES } from './robots.js';
import { extractPage } from './extract.js';
import { score, ALL_TOKENS } from './score.js';

export const LIMITS = {
  maxPages: 10, // including the homepage
  pagesPerStep: 2,
  linkChecks: 15,
  htmlBytes: 2_000_000,
  sitemapBytes: 3_000_000,
  linksPerPage: 150,
};

const NON_PAGE = /\.(pdf|jpe?g|png|gif|webp|avif|svg|ico|zip|gz|rar|7z|mp3|mp4|mov|avi|wmv|webm|docx?|xlsx?|pptx?|csv|txt|xml|json|js|css|woff2?|ttf|eot|exe|dmg|apk)$/i;
const NON_CONTENT = /\/(wp-admin|wp-login|wp-json|cart|checkout|my-account|account|login|logout|signin|sign-in|register|feed|cdn-cgi|xmlrpc)(\/|$)/i;
const stripWww = (h) => h.toLowerCase().replace(/^www\./, '');
const sameSite = (a, b) => stripWww(new URL(a).hostname) === stripWww(new URL(b).hostname);
const norm = (u) => { const x = new URL(u); x.hash = ''; return x.href.replace(/\/$/, ''); };
const shortPath = (u) => { try { const x = new URL(u); return x.pathname + x.search; } catch { return u; } };

export function newState(input) {
  const url = input instanceof URL ? input : normalizeInput(input);
  const root = new URL('/', url);
  return {
    v: 1,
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
  const total = 2 + pageSteps + 1;
  const pending = state.pages.slice(1).filter((p) => p.status === 'pending');
  const doneSteps = { site: 0, sitemap: 1, pages: 2 + pageSteps - Math.ceil(pending.length / LIMITS.pagesPerStep), links: 2 + pageSteps, done: total }[state.phase];
  const next = pending.slice(0, LIMITS.pagesPerStep).map((p) => shortPath(p.url));
  const label = {
    site: 'Reading robots.txt and your homepage',
    sitemap: 'Looking for your XML sitemap',
    pages: next.length ? `Analyzing ${next.join(' and ')}` : 'Analyzing your pages',
    links: 'Testing internal links',
    done: 'Scoring your results',
  }[state.phase];
  return {
    phase: state.phase,
    label,
    done: doneSteps,
    total,
    pages: state.pages.map((p) => ({ path: shortPath(p.url), status: p.status })),
  };
}

export async function runStep(state, ctx) {
  ctx.requests = 0; // counted by ctx.fetch; Workers Free allows 50 subrequests per request
  if (state.phase === 'site') await stepSite(state, ctx);
  else if (state.phase === 'sitemap') await stepSitemap(state, ctx);
  else if (state.phase === 'pages') await stepPages(state, ctx);
  else if (state.phase === 'links') await stepLinks(state, ctx);
  if (state.phase === 'done' && !state.report) {
    state.finishedAt = state.finishedAt || Date.now();
    state.report = score(state);
  }
  return state;
}

// ---------- site ----------

async function fetchRobots(origin, ctx) {
  const url = new URL('/robots.txt', origin).href;
  const res = await safeFetch(url, ctx, { accept: 'text/plain,*/*;q=0.5', maxBytes: ROBOTS_MAX_BYTES });
  const out = { url, status: res.status ?? null };
  if (res.error) return { ...out, kind: 'unavailable', error: describeError(res.error) };
  if (looksLikeChallenge(res)) return { ...out, kind: 'unavailable', challenge: true };
  if (res.status === 429 || res.status >= 500) return { ...out, kind: 'error' };
  if (res.status === 401 || res.status === 403) return { ...out, kind: 'forbidden' };
  if (res.status >= 400) return { ...out, kind: 'missing' };
  if (res.status >= 300) return { ...out, kind: 'unavailable', error: 'unexpected response' };
  if (/^\s*<(!doctype|html|head|body)/i.test(res.body) || /text\/html/i.test(res.headers['content-type'] || '') && /<html/i.test(res.body.slice(0, 2000))) return { ...out, kind: 'html' };
  const parsed = parseRobots(res.body);
  const compact = compactRobots(parsed, [UA_TOKEN, ...ALL_TOKENS]);
  return { ...out, kind: 'ok', rules: compact, sitemaps: compact.sitemaps, groupCount: compact.groups.length, finalUrl: res.url };
}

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
  if (res.error) { page.status = 'error'; page.reason = describeError(res.error); page.fetch = pageFetchSummary(res); return res; }
  page.fetch = pageFetchSummary(res);
  page.finalUrl = res.url;
  if (looksLikeChallenge(res)) { page.status = 'error'; page.reason = 'blocked by a firewall or bot-protection check'; page.challenge = true; return res; }
  if (res.status < 200 || res.status >= 300) { page.status = 'error'; page.reason = `HTTP ${res.status}`; return res; }
  const type = res.headers['content-type'] || '';
  if (type && !/html|xml/i.test(type)) { page.status = 'error'; page.reason = 'not an HTML page'; return res; }
  const facts = await extractPage(res.body, res.url);
  facts.links = facts.links.slice(0, LIMITS.linksPerPage);
  page.facts = facts;
  page.status = 'done';
  return res;
}

async function stepSite(state, ctx) {
  let robots = await fetchRobots(state.start, ctx);
  const home = { url: state.start, source: 'home', status: 'pending' };
  state.pages = [home];
  const homeRes = await analyzePage(home, ctx, robots.kind === 'ok' ? robots.rules : null);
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
  const res = await safeFetch(url, ctx, { accept: 'application/xml,text/xml;q=0.9,*/*;q=0.5', maxBytes: LIMITS.sitemapBytes });
  if (res.error) return { kind: 'unavailable', url, error: describeError(res.error) };
  if (res.status === 404 || res.status === 410) return { kind: 'missing', url };
  if (looksLikeChallenge(res)) return { kind: 'unavailable', url, error: 'blocked by a firewall' };
  if (res.status < 200 || res.status >= 300) return { kind: res.status >= 500 ? 'unavailable' : 'missing', url, status: res.status };
  const body = res.body;
  if (/\.gz$/i.test(url) || body.charCodeAt(0) === 0x1f) return { kind: 'unavailable', url, error: 'compressed sitemaps aren’t supported by this test' };
  if (/<sitemapindex[\s>]/i.test(body)) return { kind: 'index', url: res.url, children: locs(body) };
  if (/<urlset[\s>]/i.test(body)) {
    const list = locs(body);
    return list.length ? { kind: 'ok', url: res.url, urls: list } : { kind: 'invalid', url: res.url, reason: 'it lists no pages' };
  }
  if (/^\s*<(!doctype|html)/i.test(body)) return { kind: 'missing', url, soft: true };
  return { kind: 'invalid', url: res.url, reason: 'it isn’t a valid XML sitemap' };
}

async function stepSitemap(state, ctx) {
  const origin = new URL(state.site.homeUrl || state.start).origin;
  const declared = (state.site.robots?.sitemaps || []).filter((u) => /^https?:\/\//i.test(u)).slice(0, 3);
  const candidates = declared.length ? declared : ['/sitemap.xml', '/sitemap_index.xml', '/wp-sitemap.xml'].map((p) => origin + p);
  const tried = [];
  let result = null;
  let unavailable = null;
  for (const url of candidates) {
    tried.push(url);
    let r;
    try { r = await readSitemap(url, ctx); } catch (err) { r = { kind: 'unavailable', url, error: err.code === 'private' ? 'it points to a private network address' : 'it couldn’t be read' }; }
    if (r.kind === 'index') {
      const child = r.children.find((c) => /page/i.test(c)) || r.children[0];
      if (!child) { result = { kind: 'invalid', url: r.url, reason: 'the sitemap index lists no sitemaps' }; break; }
      let c;
      try { c = await readSitemap(child, ctx); } catch { c = { kind: 'unavailable' }; }
      result = c.kind === 'ok'
        ? { kind: 'ok', url: r.url, index: true, count: c.urls.length, sample: c.urls.slice(0, 60), childCount: r.children.length }
        : c.kind === 'unavailable' ? { kind: 'unavailable', url: r.url, error: c.error || 'its first child sitemap couldn’t be read' }
          : { kind: 'invalid', url: r.url, reason: 'its first child sitemap couldn’t be read' };
      break;
    }
    if (r.kind === 'ok') { result = { kind: 'ok', url: r.url, count: r.urls.length, sample: r.urls.slice(0, 60) }; break; }
    if (r.kind === 'invalid') { result = r; break; }
    if (r.kind === 'unavailable') unavailable = unavailable || r;
  }
  // If nothing was found but a location errored, we can't say for sure that there's no sitemap.
  state.site.sitemap = { ...(result || unavailable || { kind: 'missing' }), tried };
  planPages(state);
  state.phase = state.pages.length > 1 ? 'pages' : 'links';
}

function planPages(state) {
  const home = state.pages[0];
  const homeUrl = state.site.homeUrl || state.start;
  const seen = new Set([norm(homeUrl), norm(state.start)]);
  const sitemapSet = new Set((state.site.sitemap?.sample || []).map((u) => { try { return norm(u); } catch { return u; } }));
  const out = [];
  const consider = (raw, source) => {
    if (out.length >= LIMITS.maxPages - 1) return;
    let u;
    try { u = new URL(raw, homeUrl); } catch { return; }
    if (!/^https?:$/.test(u.protocol) || !sameSite(u.href, homeUrl)) return;
    if (u.search || NON_PAGE.test(u.pathname) || NON_CONTENT.test(u.pathname)) return;
    u.hash = '';
    const key = norm(u.href);
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ url: u.href, source, status: 'pending', inSitemap: sitemapSet.has(key) });
  };
  if (state.extra) consider(state.extra, 'input');
  const links = home.facts?.links || [];
  links.filter((l) => l.nav).forEach((l) => consider(l.href, 'nav'));
  links.filter((l) => !l.nav).forEach((l) => consider(l.href, 'link'));
  (state.site.sitemap?.sample || []).forEach((u) => consider(u, 'sitemap'));
  home.inSitemap = sitemapSet.has(norm(homeUrl));
  state.pages = [home, ...out];
  state.pagesPlannedCount = state.pages.length;
}

// ---------- pages ----------

async function stepPages(state, ctx) {
  const robots = state.site.robots?.kind === 'ok' ? state.site.robots.rules : null;
  const batch = state.pages.filter((p) => p.status === 'pending').slice(0, LIMITS.pagesPerStep);
  await Promise.all(batch.map((p) => analyzePage(p, ctx, robots).catch((err) => {
    p.status = 'error';
    p.reason = err && err.code === 'private' ? 'it points to a private network address' : 'it couldn’t be analyzed';
  })));
  if (!state.pages.some((p) => p.status === 'pending')) state.phase = 'links';
}

// ---------- links ----------

async function stepLinks(state, ctx) {
  const homeUrl = state.site.homeUrl || state.start;
  const robots = state.site.robots?.kind === 'ok' ? state.site.robots.rules : null;
  const analyzed = new Set(state.pages.flatMap((p) => [p.url, p.finalUrl].filter(Boolean).map(norm)));
  const queue = [];
  const queued = new Set();
  for (const p of state.pages) {
    for (const l of p.facts?.links || []) {
      if (queue.length >= LIMITS.linkChecks) break;
      let key;
      try { if (!sameSite(l.href, homeUrl)) continue; key = norm(l.href); } catch { continue; }
      if (analyzed.has(key) || queued.has(key) || NON_CONTENT.test(new URL(l.href).pathname)) continue;
      if (robots && !isAllowed(robots, UA_TOKEN, shortPath(l.href)).allowed) continue;
      queued.add(key);
      queue.push({ url: l.href, from: p.url });
    }
  }
  // Only links the scan hasn't already fetched: analyzed pages are scored separately in
  // "Pages load without errors", so counting them here too would penalize one page twice.
  const checked = [];
  let i = 0;
  const worker = async () => {
    while (i < queue.length) {
      const item = queue[i++];
      try {
        let res = await safeFetch(item.url, ctx, { method: 'HEAD', read: false, timeout: 7000 });
        if (!res.error && (res.status === 405 || res.status === 501 || res.status === 403)) res = await safeFetch(item.url, ctx, { read: false, timeout: 7000 });
        checked.push({ url: item.url, from: item.from, status: res.error ? null : res.status });
      } catch {
        checked.push({ url: item.url, from: item.from, status: null });
      }
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  checked.sort((a, b) => (a.url < b.url ? -1 : a.url > b.url ? 1 : 0));
  state.links = { checked };
  state.phase = 'done';
}
