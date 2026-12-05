// Safe outbound fetching for the AI Search Readiness Test.
//
// Visitors submit arbitrary URLs, so every request the Worker makes on their behalf goes
// through safeFetch(), which:
//   - allows only http/https on the default ports, with no credentials in the URL
//   - refuses IP-address hosts and internal-only names (localhost, .local, .internal, ...)
//   - resolves the hostname over DNS-over-HTTPS first and refuses it if ANY address it
//     returns is private, loopback, link-local, carrier-grade NAT, multicast or reserved
//   - follows redirects by hand (at most MAX_HOPS), repeating every check on every hop
//   - stops reading a body at a byte limit and aborts after a timeout
// Workers cannot pin the IP that fetch() connects to, so a hostile DNS server could still
// answer differently between our lookup and Cloudflare's (DNS rebinding). The Worker has no
// private network, VPC, Tunnel or metadata service attached, so there is nothing internal for
// such a request to reach; the checks here are defense in depth on top of that.

export const USER_AGENT = 'Mozilla/5.0 (compatible; IgniteAISearchTest/2.0; +https://ignitedevelopment.net/ai-search-test)';
export const UA_TOKEN = 'IgniteAISearchTest';
const MAX_HOPS = 5;
const DOH = 'https://cloudflare-dns.com/dns-query';

export class ScanError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

const BLOCKED_SUFFIXES = ['localhost', 'local', 'internal', 'intranet', 'lan', 'home', 'corp', 'private',
  'localdomain', 'home.arpa', 'arpa', 'onion', 'test', 'invalid', 'example', 'alt'];

// Turn what a visitor typed into a URL we are willing to fetch, or throw a friendly error.
export function normalizeInput(raw) {
  let text = String(raw ?? '').trim();
  if (!text) throw new ScanError('empty', 'Enter your website address, like yourbusiness.com.');
  if (text.length > 2000) throw new ScanError('invalid', 'That address is too long.');
  if (/\s/.test(text)) throw new ScanError('invalid', 'Website addresses can’t contain spaces.');
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) {
    if (/^[a-z][a-z0-9+.-]*:/i.test(text) && !/^[^:/]+:\d+/.test(text)) {
      throw new ScanError('protocol', 'Only website addresses starting with http:// or https:// can be tested.');
    }
    text = `https://${text}`;
  }
  let url;
  try { url = new URL(text); } catch { throw new ScanError('invalid', 'That doesn’t look like a website address. Try something like yourbusiness.com.'); }
  checkUrl(url);
  url.hash = '';
  return url;
}

// Rules every URL must pass before we connect to it, including each redirect target.
export function checkUrl(url) {
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new ScanError('protocol', 'Only website addresses starting with http:// or https:// can be tested.');
  }
  if (url.username || url.password) throw new ScanError('invalid', 'Website addresses with a username or password can’t be tested.');
  if (url.port && !((url.protocol === 'https:' && url.port === '443') || (url.protocol === 'http:' && url.port === '80'))) {
    throw new ScanError('port', 'Only websites on the standard web ports can be tested.');
  }
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  if (host.startsWith('[') || /^\d+(\.\d+){3}$/.test(host) || /^[\d.]+$/.test(host) || host.includes(':')) {
    throw new ScanError('ip', 'Please enter a domain name (like yourbusiness.com) rather than an IP address.');
  }
  const labels = host.split('.');
  if (labels.length < 2 || host.length > 253) throw new ScanError('invalid', 'Enter a full domain name, like yourbusiness.com.');
  if (!labels.every((l) => /^(?!-)[a-z0-9-]{1,63}(?<!-)$/.test(l))) throw new ScanError('invalid', 'That domain name isn’t valid.');
  const tld = labels[labels.length - 1];
  if (!/^([a-z]{2,63}|xn--[a-z0-9-]{1,59})$/.test(tld)) throw new ScanError('invalid', 'That domain name isn’t valid.');
  for (const s of BLOCKED_SUFFIXES) {
    if (host === s || host.endsWith(`.${s}`)) throw new ScanError('private', 'That address points to a private or reserved network, so it can’t be tested.');
  }
  // Never let a scan call back into our own API.
  if (/(^|\.)ignitedevelopment\.net$/.test(host) && url.pathname.startsWith('/api/')) {
    throw new ScanError('private', 'That address can’t be tested.');
  }
  return host;
}

// ---------- IP classification ----------

function v4ToInt(ip) {
  const p = ip.split('.').map(Number);
  if (p.length !== 4 || p.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
  return ((p[0] << 24) >>> 0) + (p[1] << 16) + (p[2] << 8) + p[3];
}

const V4_BLOCKED = [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16],
  ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
].map(([base, bits]) => [v4ToInt(base), bits]);

export function isBlockedV4(ip) {
  const n = v4ToInt(ip);
  if (n === null) return true;
  return V4_BLOCKED.some(([base, bits]) => {
    const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
    return ((n & mask) >>> 0) === ((base & mask) >>> 0);
  });
}

function v6ToWords(ip) {
  let s = ip.toLowerCase().replace(/^\[|\]$/g, '').split('%')[0];
  // Rewrite a trailing dotted IPv4 part (::ffff:1.2.3.4) as two hex words.
  const v4 = s.match(/(\d+\.\d+\.\d+\.\d+)$/);
  if (v4) {
    const n = v4ToInt(v4[1]);
    if (n === null) return null;
    s = s.slice(0, -v4[1].length) + `${(n >>> 16).toString(16)}:${(n & 0xffff).toString(16)}`;
  }
  if (!/^[0-9a-f:]+$/.test(s)) return null;
  const halves = s.split('::');
  if (halves.length > 2) return null;
  const parse = (part) => (part ? part.split(':').map((h) => (/^[0-9a-f]{1,4}$/.test(h) ? parseInt(h, 16) : NaN)) : []);
  const head = parse(halves[0]);
  const rest = halves.length === 2 ? parse(halves[1]) : [];
  const fill = 8 - head.length - rest.length;
  if (halves.length === 1 ? fill !== 0 : fill < 1) return null;
  const words = [...head, ...Array(halves.length === 2 ? fill : 0).fill(0), ...rest];
  return words.length === 8 && words.every((w) => Number.isInteger(w)) ? words : null;
}

export function isBlockedV6(ip) {
  const w = v6ToWords(ip);
  if (!w) return true;
  const embeddedV4 = (hi, lo) => `${hi >>> 8}.${hi & 255}.${lo >>> 8}.${lo & 255}`;
  if (w.every((x) => x === 0)) return true; // ::
  if (w.slice(0, 7).every((x) => x === 0) && w[7] === 1) return true; // ::1
  if (w.slice(0, 5).every((x) => x === 0) && w[5] === 0xffff) return isBlockedV4(embeddedV4(w[6], w[7])); // ::ffff:a.b.c.d
  if (w.slice(0, 6).every((x) => x === 0)) return true; // deprecated IPv4-compatible
  if (w[0] === 0x64 && w[1] === 0xff9b) return isBlockedV4(embeddedV4(w[6], w[7])); // NAT64
  if (w[0] === 0x2002) return isBlockedV4(embeddedV4(w[1], w[2])); // 6to4
  if (w[0] === 0x2001 && w[1] === 0) return true; // Teredo
  if (w[0] === 0x2001 && w[1] === 0xdb8) return true; // documentation
  if (w[0] === 0x100 && w[1] === 0 && w[2] === 0 && w[3] === 0) return true; // discard
  if ((w[0] & 0xfe00) === 0xfc00) return true; // unique local fc00::/7
  if ((w[0] & 0xffc0) === 0xfe80) return true; // link-local
  if ((w[0] & 0xffc0) === 0xfec0) return true; // site-local (deprecated)
  if ((w[0] & 0xff00) === 0xff00) return true; // multicast
  return false;
}

// ---------- DNS ----------

async function doh(host, type, fetcher) {
  const res = await fetcher(`${DOH}?name=${encodeURIComponent(host)}&type=${type}`, {
    headers: { accept: 'application/dns-json' },
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) throw new ScanError('dns', 'We couldn’t look up that domain right now. Please try again.');
  return res.json();
}

// Resolves a hostname and refuses it unless every address is public.
export async function assertPublicHost(host, ctx) {
  const cache = ctx.dns || (ctx.dns = new Map());
  if (cache.has(host)) {
    const cached = cache.get(host);
    if (cached instanceof Error) throw cached;
    return cached;
  }
  try {
    let a, aaaa;
    try {
      [a, aaaa] = await Promise.all([doh(host, 'A', ctx.fetch), doh(host, 'AAAA', ctx.fetch)]);
    } catch (err) {
      if (err instanceof ScanError) throw err;
      throw new ScanError('dns', 'We couldn’t look up that domain right now. Please try again.');
    }
    if (a.Status === 3 && aaaa.Status === 3) throw new ScanError('nxdomain', `We couldn’t find a website at ${host}. Check the spelling and try again.`);
    if (a.Status !== 0 && aaaa.Status !== 0) throw new ScanError('dns', `We couldn’t look up ${host}. Check the spelling and try again.`);
    const v4 = (a.Answer || []).filter((r) => r.type === 1).map((r) => String(r.data).trim());
    const v6 = (aaaa.Answer || []).filter((r) => r.type === 28).map((r) => String(r.data).trim());
    if (!v4.length && !v6.length) throw new ScanError('nxdomain', `${host} doesn’t point to a website. Check the address and try again.`);
    if (v4.some(isBlockedV4) || v6.some(isBlockedV6)) {
      throw new ScanError('private', 'That address points to a private or reserved network, so it can’t be tested.');
    }
    const result = { v4, v6 };
    cache.set(host, result);
    return result;
  } catch (err) {
    cache.set(host, err);
    throw err;
  }
}

// ---------- Fetch ----------

async function readCapped(res, maxBytes) {
  if (!res.body) return { bytes: new Uint8Array(0), truncated: false };
  const reader = res.body.getReader();
  const chunks = [];
  let size = 0;
  let truncated = false;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (size + value.byteLength > maxBytes) {
      chunks.push(value.subarray(0, maxBytes - size));
      size = maxBytes;
      truncated = true;
      try { await reader.cancel(); } catch {}
      break;
    }
    chunks.push(value);
    size += value.byteLength;
  }
  const out = new Uint8Array(size);
  let off = 0;
  for (const c of chunks) { out.set(c, off); off += c.byteLength; }
  return { bytes: out, truncated };
}

// Fetches a URL safely. Returns { ok, status, url, hops, headers, body, bytes, truncated, ms, ttfb, dnsMs, error }.
//   ms     total time, including our DNS safety lookups and every redirect hop
//   ttfb   time from sending the final request to receiving its response headers (server response time)
//   dnsMs  time spent in our DNS-over-HTTPS safety checks
// With raw: true, body is a Uint8Array instead of text (used for gzip sitemaps).
// Network failures come back as { error } rather than throwing, so callers can mark checks
// "unavailable" instead of failing them. Policy violations (private hosts, bad schemes) throw.
export async function safeFetch(input, ctx, { method = 'GET', maxBytes = 2_000_000, timeout = 9000, accept = 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.5', read = true, raw = false } = {}) {
  let url = input instanceof URL ? new URL(input) : new URL(input);
  const hops = [];
  const started = Date.now();
  let dnsMs = 0;
  for (let hop = 0; hop <= MAX_HOPS; hop++) {
    const host = checkUrl(url);
    const d0 = Date.now();
    await assertPublicHost(host, ctx);
    dnsMs += Date.now() - d0;
    let res;
    const sent = Date.now();
    try {
      res = await ctx.fetch(url.href, {
        method,
        redirect: 'manual',
        headers: { 'user-agent': USER_AGENT, accept, 'accept-language': 'en-US,en;q=0.8' },
        signal: AbortSignal.timeout(timeout),
      });
    } catch (err) {
      const timedOut = err && (err.name === 'TimeoutError' || err.name === 'AbortError');
      return { error: timedOut ? 'timeout' : 'network', hops, url: url.href, ms: Date.now() - started, dnsMs };
    }
    const location = res.headers.get('location');
    if (res.status >= 300 && res.status < 400 && location) {
      try { await res.body?.cancel(); } catch {}
      let next;
      try { next = new URL(location, url); } catch { return { error: 'bad-redirect', hops, url: url.href, status: res.status }; }
      next.hash = '';
      hops.push({ from: url.href, to: next.href, status: res.status });
      if (hop === MAX_HOPS) return { error: 'too-many-redirects', hops, url: url.href, status: res.status };
      url = next;
      continue;
    }
    const ttfb = Date.now() - sent;
    const ms = Date.now() - started;
    const headers = {};
    for (const [k, v] of res.headers) headers[k.toLowerCase()] = v;
    if (!read || method === 'HEAD') {
      try { await res.body?.cancel(); } catch {}
      return { ok: res.ok, status: res.status, url: url.href, hops, headers, ms, ttfb, dnsMs, body: '', bytes: 0, truncated: false };
    }
    let body;
    try {
      body = await readCapped(res, maxBytes);
    } catch {
      return { error: 'network', hops, url: url.href, status: res.status, headers, ms, ttfb, dnsMs };
    }
    const out = raw ? body.bytes : new TextDecoder('utf-8', { fatal: false }).decode(body.bytes);
    return { ok: res.ok, status: res.status, url: url.href, hops, headers, ms, ttfb, dnsMs, body: out, bytes: body.bytes.byteLength, truncated: body.truncated };
  }
  return { error: 'too-many-redirects', hops, url: url.href };
}

// Did a firewall or bot-protection service answer instead of the site?
export function looksLikeChallenge(res) {
  if (!res || res.error) return false;
  const h = res.headers || {};
  if (h['cf-mitigated'] === 'challenge') return true;
  if ((res.status === 403 || res.status === 503 || res.status === 429) && /just a moment|attention required|captcha|access denied|are you a robot|verify you are human|ddos protection/i.test(String(res.body || '').slice(0, 20000))) return true;
  return false;
}

// Decompresses gzip bytes, stopping at maxBytes of output. Returns { text, truncated }, or null if
// the data isn't valid gzip. DecompressionStream is native in Workers (and Node 18+).
export async function gunzipCapped(bytes, maxBytes) {
  try {
    const stream = new Response(bytes).body.pipeThrough(new DecompressionStream('gzip'));
    const { bytes: out, truncated } = await readCapped({ body: stream }, maxBytes);
    return { text: new TextDecoder('utf-8', { fatal: false }).decode(out), truncated };
  } catch {
    return null;
  }
}
