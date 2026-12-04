// HTTP API for the AI Search Readiness Test (/ai-search-test).
//
//   POST /api/scan            { url }  start a scan (or return a recent cached one)
//   POST /api/scan/:id/step            run the scan's next step, return progress or the report
//   GET  /api/scan/:id                 progress or the finished report (for shared report links)
//
// Storage is the site's existing D1 database. Saved per scan: the submitted URL, the crawl
// state and the report, for REPORT_DAYS. Rate limits store a salted hash of the visitor's IP
// (never the IP itself) for two days.

import { normalizeInput, assertPublicHost, ScanError } from './net.js';
import { newState, runStep, progress } from './crawl.js';
import { REPORT_VERSION } from './spec.js';

const CACHE_HOURS = 6; // the same address within this window returns the saved report
const REPORT_DAYS = 30;
const STALE_MINUTES = 10; // unfinished scans older than this are abandoned
const PER_IP_10MIN = 5;
const PER_IP_DAY = 25;
const MAX_STEPS = 20;

let schemaReady = false;

export async function handleScan(request, env, url) {
  try {
    return await route(request, env, url);
  } catch (err) {
    if (err && err.status === 403) return json({ error: err.message }, 403);
    throw err;
  }
}

async function route(request, env, url) {
  const parts = url.pathname.split('/').filter(Boolean); // ["api", "scan", id?, "step"?]
  await ensureSchema(env);
  if (parts.length === 2 && request.method === 'POST') return start(request, env, url);
  const id = parts[2];
  if (!id || !/^[a-f0-9]{32}$/.test(id)) return json({ error: 'Not found.' }, 404);
  if (parts.length === 4 && parts[3] === 'step' && request.method === 'POST') return step(request, env, url, id);
  if (parts.length === 3 && request.method === 'GET') return read(env, id);
  return json({ error: 'Not found.' }, 404);
}

async function ensureSchema(env) {
  if (schemaReady) return;
  await env.DB.batch([
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS scans (
      id TEXT PRIMARY KEY, cache_key TEXT NOT NULL, host TEXT NOT NULL, status TEXT NOT NULL,
      steps INTEGER NOT NULL DEFAULT 0, state TEXT NOT NULL, report TEXT,
      created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)`),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS scans_key ON scans (cache_key, created_at)'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS scan_hits (k TEXT NOT NULL, at INTEGER NOT NULL)'),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS scan_hits_k ON scan_hits (k, at)'),
  ]);
  schemaReady = true;
}

async function start(request, env, url) {
  sameOrigin(request, url);
  let body;
  try { body = await request.json(); } catch { return json({ error: 'Bad request.' }, 400); }
  let target;
  try {
    target = normalizeInput(body && body.url);
  } catch (err) {
    if (err instanceof ScanError) return json({ error: err.message, code: err.code }, 400);
    throw err;
  }
  const key = cacheKey(target);
  const now = Date.now();
  // Refuse unknown or private hosts up front (every request later repeats this check).
  try {
    await assertPublicHost(target.hostname, makeContext());
  } catch (err) {
    if (err instanceof ScanError) return json({ error: err.message, code: err.code }, 400);
    throw err;
  }

  // Reuse a recent report, but not one without a definitive grade: those are often a temporary
  // outage, so retest. The cache key carries the methodology version, so reports made under an
  // older methodology are never reused for a new test (they stay readable by their own link).
  const cached = await env.DB.prepare(`SELECT id, status, updated_at FROM scans WHERE cache_key = ? AND created_at > ?
    AND (status = 'done' OR updated_at > ?)
    AND (report IS NULL OR (json_extract(report, '$.withheld') IS NULL AND IFNULL(json_extract(report, '$.status'), '') <> 'provisional')) ORDER BY created_at DESC LIMIT 1`)
    .bind(key, now - CACHE_HOURS * 3600e3, now - STALE_MINUTES * 60e3).first();
  if (cached) {
    const row = await env.DB.prepare('SELECT * FROM scans WHERE id = ?').bind(cached.id).first();
    return json(payload(row, { cached: row.status === 'done' }));
  }

  // Rate limits apply to new scans only. The daily total is a backstop for runaway usage.
  const ip = request.headers.get('CF-Connecting-IP') || 'local';
  const day = Math.floor(now / 864e5);
  const ipKey = `ip:${await sha256(`${env.SCAN_SALT || 'ignite-ai-search-test'}:${day}:${ip}`)}`;
  const dailyCap = Number(env.SCAN_DAILY_LIMIT) || 1000;
  const [recent, today, global] = await env.DB.batch([
    env.DB.prepare('SELECT COUNT(*) AS n FROM scan_hits WHERE k = ? AND at > ?').bind(ipKey, now - 10 * 60e3),
    env.DB.prepare('SELECT COUNT(*) AS n FROM scan_hits WHERE k = ? AND at > ?').bind(ipKey, now - 864e5),
    env.DB.prepare('SELECT COUNT(*) AS n FROM scan_hits WHERE k = ? AND at > ?').bind('all', now - 864e5),
  ]);
  if (recent.results[0].n >= PER_IP_10MIN) return json({ error: 'You’ve run several tests in a row. Please wait about 10 minutes and try again.', code: 'rate' }, 429, { 'Retry-After': '600' });
  if (today.results[0].n >= PER_IP_DAY) return json({ error: 'You’ve reached today’s limit for free tests. Please try again tomorrow.', code: 'rate' }, 429, { 'Retry-After': '3600' });
  if (global.results[0].n >= dailyCap) return json({ error: 'The test is very busy right now. Please try again later today.', code: 'busy' }, 503, { 'Retry-After': '3600' });

  const state = newState(target);
  const id = randomHex(16);
  await env.DB.batch([
    env.DB.prepare('INSERT INTO scans (id, cache_key, host, status, steps, state, report, created_at, updated_at) VALUES (?, ?, ?, ?, 0, ?, NULL, ?, ?)')
      .bind(id, key, target.hostname, 'running', JSON.stringify(state), now, now),
    env.DB.prepare('INSERT INTO scan_hits (k, at) VALUES (?, ?), (?, ?)').bind(ipKey, now, 'all', now),
    env.DB.prepare('DELETE FROM scan_hits WHERE at < ?').bind(now - 2 * 864e5),
    env.DB.prepare('DELETE FROM scans WHERE created_at < ?').bind(now - REPORT_DAYS * 864e5),
  ]);
  return json({ id, status: 'running', progress: progress(state) });
}

async function step(request, env, url, id) {
  sameOrigin(request, url);
  const row = await env.DB.prepare('SELECT * FROM scans WHERE id = ?').bind(id).first();
  if (!row) return json({ error: 'This test has expired. Please run it again.' }, 404);
  if (row.status !== 'running') return json(payload(row));
  if (row.steps >= MAX_STEPS || Date.now() - row.created_at > STALE_MINUTES * 60e3) {
    await env.DB.prepare("UPDATE scans SET status = 'failed', updated_at = ? WHERE id = ?").bind(Date.now(), id).run();
    return json({ error: 'This test took too long and was stopped. Please try again.' }, 410);
  }

  const state = JSON.parse(row.state);
  // A scan started under an older methodology can't be finished by this engine.
  if (state.v !== REPORT_VERSION) {
    await env.DB.prepare("UPDATE scans SET status = 'failed', updated_at = ? WHERE id = ?").bind(Date.now(), id).run();
    return json({ error: 'The test was updated while this scan was running. Please run it again.' }, 410);
  }
  const ctx = makeContext();
  const began = Date.now();
  try {
    await runStep(state, ctx);
  } catch (err) {
    if (err instanceof ScanError) {
      await env.DB.prepare("UPDATE scans SET status = 'failed', updated_at = ? WHERE id = ?").bind(Date.now(), id).run();
      return json({ error: err.message, code: err.code }, 400);
    }
    throw err;
  }
  const done = state.phase === 'done';
  const report = done ? state.report : null;
  if (done) delete state.report;
  // Only the first request to finish a given step saves it, so duplicate calls can't double-count.
  const res = await env.DB.prepare('UPDATE scans SET steps = steps + 1, state = ?, status = ?, report = ?, updated_at = ? WHERE id = ? AND steps = ?')
    .bind(JSON.stringify(state), done ? 'done' : 'running', report ? JSON.stringify(report) : null, Date.now(), id, row.steps).run();
  if (!res.meta || res.meta.changes === 0) {
    const fresh = await env.DB.prepare('SELECT * FROM scans WHERE id = ?').bind(id).first();
    return json(payload(fresh));
  }
  if (done) console.log(JSON.stringify({ event: 'ai_scan_done', host: row.host, methodology: report.methodology, score: report.score, status: report.status, pages: report.pagesAnalyzed, coverage: report.coverage }));
  else console.log(JSON.stringify({ event: 'ai_scan_step', host: row.host, phase: state.phase, ms: Date.now() - began, subrequests: ctx.requests }));
  return json(done ? { id, status: 'done', report } : { id, status: 'running', progress: progress(state) });
}

async function read(env, id) {
  const row = await env.DB.prepare('SELECT * FROM scans WHERE id = ?').bind(id).first();
  if (!row) return json({ error: 'This report has expired or doesn’t exist. Run a new test below.' }, 404);
  return json(payload(row));
}

function payload(row, extra = {}) {
  if (row.status === 'done') return { id: row.id, status: 'done', report: JSON.parse(row.report), ...extra };
  if (row.status === 'failed') return { id: row.id, status: 'failed', error: 'This test didn’t finish. Please run it again.' };
  return { id: row.id, status: 'running', progress: progress(JSON.parse(row.state)) };
}

// Counts every outbound request (DNS lookups included) so one step stays under the
// Workers Free limit of 50 subrequests.
function makeContext() {
  const ctx = { requests: 0, dns: new Map() };
  ctx.fetch = (input, init) => {
    ctx.requests++;
    if (ctx.requests > 45) return Promise.reject(new Error('subrequest budget reached'));
    return fetch(input, init);
  };
  return ctx;
}

function cacheKey(url) {
  return `v${REPORT_VERSION}:${url.protocol}//${url.hostname.toLowerCase()}${url.pathname.replace(/\/+$/, '') || '/'}${url.search}`;
}

function sameOrigin(request, url) {
  const origin = request.headers.get('Origin');
  if (!origin || origin !== url.origin) throw Object.assign(new Error('Cross-site request blocked.'), { status: 403 });
}

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers },
  });
}

function randomHex(bytes) {
  return [...crypto.getRandomValues(new Uint8Array(bytes))].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function sha256(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 32);
}
