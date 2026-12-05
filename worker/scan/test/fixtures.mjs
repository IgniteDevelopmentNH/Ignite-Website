// Synthetic fixture sites for the v2 engine. A mock network answers DNS-over-HTTPS with a public
// address and serves each fixture's routes, so every scenario runs through the real crawl and
// scoring code. Usage: node fixtures.mjs [engineDirFileURL]
import './setup.mjs';
import zlib from 'node:zlib';

const ENGINE = process.argv[2] || new URL('../', import.meta.url).href;
const { newState, runStep } = await import(ENGINE + 'crawl.js');

// ---------- a realistic local-business site ----------

const HOST = 'granitepeakroofing.com';
const head = (title, desc, path, extra = '') => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title>${desc ? `<meta name="description" content="${desc}">` : ''}<link rel="canonical" href="https://${HOST}${path}">${extra}</head>`;
const chrome = (main) => `<body><header><a href="/"><img src="/logo.png" alt="Granite Peak Roofing" class="logo" width="120" height="40"></a><nav><a href="/services">Roofing services</a> <a href="/about">About us</a> <a href="/service-area">Service area</a> <a href="/contact">Contact</a></nav></header><main>${main}</main><footer><p>Granite Peak Roofing, 41 Pleasant Street, Concord, NH 03301. Call <a href="tel:+16032248810">(603) 224-8810</a> or email <a href="mailto:office@granitepeakroofing.com">office@granitepeakroofing.com</a>.</p><p>Licensed and insured in New Hampshire since 2006. <a href="https://www.facebook.com/granitepeakroofing">Facebook</a> <a href="https://www.bbb.org/us/nh/concord/profile/granite-peak">BBB profile</a></p></footer></body></html>`;
const ORG = { '@context': 'https://schema.org', '@type': 'RoofingContractor', name: 'Granite Peak Roofing', url: `https://${HOST}/`, telephone: '+1-603-224-8810', email: 'office@granitepeakroofing.com', logo: `https://${HOST}/logo.png`, address: { '@type': 'PostalAddress', streetAddress: '41 Pleasant Street', addressLocality: 'Concord', addressRegion: 'NH', postalCode: '03301' }, areaServed: ['Concord', 'Bow', 'Hopkinton', 'Pembroke'], sameAs: ['https://www.facebook.com/granitepeakroofing'] };
const ld = (o) => `<script type="application/ld+json">${JSON.stringify(o)}</script>`;

function goodSite() {
  const r = {};
  r['/'] = head('Roof Replacement and Repair in Concord, NH | Granite Peak Roofing', 'Granite Peak Roofing replaces and repairs asphalt and metal roofs for homeowners in Concord, Bow, Hopkinton and Pembroke, NH.', '/', ld(ORG)) + chrome(`
<h1>Roof replacement and repair in Concord, NH</h1>
<p>Granite Peak Roofing replaces and repairs asphalt shingle and standing-seam metal roofs for homeowners in Concord, Bow, Hopkinton and Pembroke. Our crew of 14 has completed more than 2,300 roofs since 2006.</p>
<h2>What does a roof replacement cost in Concord?</h2>
<p>Most asphalt shingle replacements on a 1,800 square foot ranch cost between $11,000 and $16,000 in 2024, including tear-off, ice and water shield and a 50-year shingle warranty. Metal roofs usually run 2 to 2.5 times that. We give a written, itemized estimate after a free inspection.</p>
<h2>How long does a new roof take?</h2>
<p>A typical house takes one to two days. We schedule most jobs within 3 weeks of signing, cover your landscaping with tarps, and run a magnetic sweep for nails before we leave each evening.</p>
<h2>Our roofing services</h2>
<ul><li>Full asphalt shingle replacement with GAF Timberline HDZ shingles</li><li>Standing-seam metal roofing in 24 colors</li><li>Leak repair and storm damage inspections within 48 hours</li><li>Ice dam prevention and attic ventilation upgrades</li></ul>
<h2>Who we work with</h2>
<p>We serve homeowners, landlords and small property managers in Merrimack County. We work directly with insurance adjusters on storm claims and can provide certificates of insurance for condo associations.</p>
<blockquote class="testimonial"><p>The crew finished our roof in a day and a half and left the yard cleaner than they found it. The estimate matched the final bill exactly.</p><p>— Dana Whitcomb, Bow</p></blockquote>`);
  r['/services'] = head('Roofing Services | Granite Peak Roofing', 'Asphalt shingle replacement, metal roofing, leak repair and ice dam prevention for Concord-area homes.', '/services', ld(ORG) + ld({ '@context': 'https://schema.org', '@type': 'Service', name: 'Roof replacement', provider: { '@type': 'RoofingContractor', name: 'Granite Peak Roofing' } })) + chrome(`
<h1>Roofing services for Concord-area homes</h1>
<p>We handle complete replacements, repairs and preventive work on residential roofs up to three stories. Every job includes a written scope, a permit where the town requires one, and a final inspection photo report.</p>
<h2>Asphalt shingle replacement</h2>
<p>We strip the old roof to the deck, replace damaged sheathing at $85 per sheet, install ice and water shield along the eaves and valleys, and finish with architectural shingles. Most homes are done in two days. <a href="/services/roof-replacement">Roof replacement details and pricing</a></p>
<h2>Roof leak repair</h2>
<p>Leaks around chimneys, skylights and plumbing vents are the most common calls we get each spring. We trace the source, replace flashing, and send photos before and after. <a href="/services/roof-repair">How our leak repair works</a></p>
<h2>Metal roofing options</h2>
<p>Standing-seam steel costs more up front but lasts 40 to 70 years and sheds snow. We compare the two options honestly at the estimate so you can decide which fits your budget and how long you plan to stay.</p>`);
  r['/services/roof-replacement'] = head('Asphalt Roof Replacement in Concord, NH | Granite Peak Roofing', 'What a full asphalt roof replacement includes, what it costs, how long it takes and how to prepare.', '/services/roof-replacement', ld(ORG) + ld({ '@context': 'https://schema.org', '@type': 'Service', name: 'Asphalt roof replacement', areaServed: 'Concord, NH' })) + chrome(`
<h1>Asphalt roof replacement</h1>
<p>A full replacement removes every layer down to the deck so we can inspect and repair the sheathing before new underlayment goes on. It is the right choice when shingles are curling, granules collect in the gutters, or the roof is more than 22 years old.</p>
<h2>What is included in a replacement?</h2>
<p>Tear-off and disposal, replacement of up to two sheets of rotted decking, synthetic underlayment, ice and water shield six feet up from the eaves, new drip edge, pipe boots, ridge vent and GAF Timberline HDZ shingles with a 50-year system warranty.</p>
<h2>How should I prepare for installation day?</h2>
<p>Move cars out of the driveway, take fragile items off interior walls on the top floor, and keep pets inside. We arrive at 7 a.m., and a crew lead walks the property with you before work begins.</p>
<h2>Financing and payment</h2>
<p>We take a 10 percent deposit at signing and the balance at completion. Financing through GreenSky is available for terms of 12 to 84 months for approved homeowners.</p>`);
  r['/services/roof-repair'] = head('Roof Leak Repair in Concord, NH | Granite Peak Roofing', 'Leak diagnosis and repair for chimneys, skylights, vents and storm damage, usually within 48 hours.', '/services/roof-repair', ld(ORG)) + chrome(`
<h1>Roof leak repair</h1>
<p>Most leaks we see start at flashing, not at the shingles themselves. We find the entry point with a water test or a moisture meter and fix the cause rather than sealing the symptom with caulk.</p>
<h2>How fast can you come out for a leak?</h2>
<p>We inspect active leaks within 48 hours and tarp the area the same day if rain is forecast. Repairs under $1,500 are usually completed on the first or second visit.</p>
<h2>Storm and insurance claims</h2>
<p>After wind or hail we document damage with dated photos and measurements that adjusters accept, and we can meet the adjuster on site. Your deductible is the only out-of-pocket cost for an approved claim.</p>`);
  r['/about'] = head('About Granite Peak Roofing', 'Family-owned roofing contractor in Concord, NH since 2006, led by Mark Lessard.', '/about', ld(ORG)) + chrome(`
<h1>About Granite Peak Roofing</h1>
<p>Mark Lessard, Owner, started Granite Peak Roofing in 2006 after twelve years as a crew lead for a Manchester contractor. The company is still family-owned, with 14 full-time employees and no subcontracted crews.</p>
<h2>Licensing and certifications</h2>
<p>We are a GAF Master Elite certified contractor, a status held by about two percent of roofers nationally, and a member of the New Hampshire Home Builders Association. We carry $2 million in liability coverage and full workers' compensation.</p>
<h2>Recent projects</h2>
<p>Our recent projects include a 42-square standing-seam roof on a Hopkinton farmhouse, slate repairs on the Bow town library, and more than 180 asphalt replacements across Merrimack County last year.</p>`);
  r['/service-area'] = head('Service Area: Concord, Bow, Hopkinton and Pembroke NH | Granite Peak Roofing', 'Towns we serve within about 25 miles of Concord, NH, and how scheduling works for each.', '/service-area', ld(ORG)) + chrome(`
<h1>Towns we serve around Concord, NH</h1>
<p>We work within roughly 25 miles of our Concord shop. Serving Concord, Bow, Hopkinton, Pembroke, Loudon, Canterbury and Dunbarton, with crews based close enough to respond to leaks the same week.</p>
<h2>Do you work outside Merrimack County?</h2>
<p>For full replacements we travel to Manchester, Weare and Henniker. Repair calls outside the main area may carry a $95 trip charge, which we tell you before booking.</p>`);
  r['/contact'] = head('Contact Granite Peak Roofing', 'Call, email or request a free roof inspection in Concord, NH.', '/contact', ld(ORG)) + chrome(`
<h1>Contact us</h1><p>Call (603) 224-8810, Monday to Friday 7 to 5, or send the form and we will reply within one business day.</p>
<form><label>Email <input type="email" name="email"></label><button>Send</button></form>`);
  r['/robots.txt'] = { type: 'text/plain', body: `User-agent: *\nDisallow: /wp-admin/\n\nUser-agent: GPTBot\nDisallow: /\n\nSitemap: https://${HOST}/sitemap.xml\n` };
  r['/sitemap.xml'] = { type: 'application/xml', body: `<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${['/', '/services', '/services/roof-replacement', '/services/roof-repair', '/about', '/service-area', '/contact'].map((p) => `<url><loc>https://${HOST}${p}</loc><lastmod>2024-05-01</lastmod></url>`).join('')}</urlset>` };
  return r;
}

// ---------- mock network ----------

function mockFetch(routes, opts = {}) {
  return async (input, init = {}) => {
    const url = new URL(typeof input === 'string' ? input : input.url);
    if (url.hostname === 'cloudflare-dns.com') {
      const type = url.searchParams.get('type');
      const name = url.searchParams.get('name');
      if (opts.nxdomain === name) return new Response(JSON.stringify({ Status: 3 }), { headers: { 'content-type': 'application/dns-json' } });
      return new Response(JSON.stringify(type === 'A' ? { Status: 0, Answer: [{ type: 1, data: '93.184.216.34' }] } : { Status: 0 }), { headers: { 'content-type': 'application/dns-json' } });
    }
    if (opts.delay) await new Promise((r) => setTimeout(r, opts.delay));
    if (url.protocol === 'http:') {
      if (opts.httpNoRedirect) return new Response('<html><body>insecure</body></html>', { status: 200, headers: { 'content-type': 'text/html' } });
      return new Response(null, { status: 301, headers: { location: `https://${url.host}${url.pathname}` } });
    }
    if (url.hostname !== HOST && url.hostname !== `www.${HOST}`) return new Response('not found', { status: 404 });
    if (opts.wwwRedirect && url.hostname === HOST) return new Response(null, { status: 301, headers: { location: `https://www.${HOST}${url.pathname}` } });
    const path = url.pathname.replace(/\/$/, '') || '/';
    let r = routes[path] ?? routes[url.pathname];
    if (typeof r === 'function') r = r(init);
    if (r === undefined) return new Response('<html><body><h1>Not found</h1></body></html>', { status: 404, headers: { 'content-type': 'text/html' } });
    if (typeof r === 'string') r = { body: r };
    if (r.throw) throw new TypeError('network error');
    const headers = { 'content-type': r.type || 'text/html; charset=utf-8', ...(r.headers || {}) };
    if (r.redirect) return new Response(null, { status: r.status || 301, headers: { location: r.redirect } });
    return new Response(init.method === 'HEAD' ? null : r.body, { status: r.status || 200, headers });
  };
}

async function scan(routes, opts = {}) {
  const s = newState(opts.input || HOST);
  for (let i = 0; i < 30 && !(s.phase === 'done' && s.report); i++) {
    const ctx = { requests: 0, dns: new Map() };
    const f = mockFetch(routes, opts);
    ctx.fetch = (u, o) => { ctx.requests++; if (ctx.requests > 45) return Promise.reject(new Error('budget')); return f(u, o); };
    await runStep(s, ctx);
  }
  return s.report;
}

// ---------- assertions ----------

let failures = 0;
const results = [];
const check = (r, id) => r.categories.flatMap((c) => c.checks).find((c) => c.id === id);
function expect(name, r, conds) {
  const bad = [];
  for (const [desc, fn] of conds) { let ok; try { ok = fn(r); } catch (e) { ok = false; desc += ` (threw ${e.message})`; } if (!ok) bad.push(desc); }
  failures += bad.length;
  const plat = r.platforms.map((p) => `${p.id[0]}${p.id[1]}:${p.status[0]}`).join(' ');
  results.push({ name, score: r.score, grade: r.grade, status: r.status, coverage: r.coverage, ceilings: r.ceilings.map((g) => g.id), bad });
  console.log(`${bad.length ? 'FAIL' : 'ok  '} ${name.padEnd(44)} ${String(r.score ?? '—').padStart(3)} ${String(r.grade ?? '').padEnd(2)} ${r.status.padEnd(11)} cov ${String(r.coverage).padStart(3)}% range ${r.range ? `${r.range.low}-${r.range.high}` : '-'} ${r.ceilings.length ? `ceil ${r.ceilings.map((g) => g.id).join(',')}` : ''} | ${plat}`);
  for (const b of bad) console.log(`       ✗ ${b}`);
}
const st = (id, status) => [`${id} is ${status}`, (r) => check(r, id).status === status];
const plat = (id, status) => [`platform ${id} ${status}`, (r) => r.platforms.find((p) => p.id === id).status === status];
const ceil = (id) => [`ceiling ${id}`, (r) => r.ceilings.some((g) => g.id === id)];
const noCeil = ['no ceilings', (r) => r.ceilings.length === 0];
const scoreMax = (n) => [`score ≤ ${n}`, (r) => r.score !== null && r.score <= n];
const scoreMin = (n) => [`score ≥ ${n}`, (r) => r.score !== null && r.score >= n];
const status = (s) => [`status ${s}`, (r) => r.status === s];
const deep = (o) => JSON.parse(JSON.stringify(o));

// 1. A strong local business site
const good = await scan(goodSite());
expect('Well-built local business', good, [scoreMin(85), status('definitive'), noCeil, st('crawlers.bot-Googlebot', 'pass'), plat('chatgpt', 'permitted'), ['geo yes', (r) => r.geo.classification === 'yes'], st('identity.serviceArea', 'pass'), st('schema.consistency', 'pass'), st('answers.questions', 'pass'), ['GPTBot blocked shows but isn’t scored', (r) => r.crawlers.find((c) => c.token === 'GPTBot').allowed === false]]);

// 2. Training crawlers blocked only: no penalty
{
  const s = goodSite();
  s['/robots.txt'] = { type: 'text/plain', body: 'User-agent: GPTBot\nDisallow: /\nUser-agent: Google-Extended\nDisallow: /\nUser-agent: ClaudeBot\nDisallow: /\nUser-agent: CCBot\nDisallow: /\nUser-agent: Applebot-Extended\nDisallow: /\nUser-agent: *\nAllow: /\nSitemap: https://' + HOST + '/sitemap.xml\n' };
  const r = await scan(s);
  expect('Only AI training crawlers blocked', r, [['same score as baseline', (x) => x.score === good.score], noCeil, plat('google', 'permitted'), plat('apple', 'permitted')]);
}

// 3. One major platform blocked (Perplexity): no ceiling, points lost only for that crawler
{
  const s = goodSite();
  s['/robots.txt'] = { type: 'text/plain', body: 'User-agent: PerplexityBot\nDisallow: /\nUser-agent: *\nAllow: /\n' };
  const r = await scan(s);
  expect('One platform blocked (PerplexityBot)', r, [noCeil, plat('perplexity', 'restricted'), plat('google', 'permitted'), st('crawlers.bot-PerplexityBot', 'fail'), ['score drops by ≤ 3', (x) => good.score - x.score <= 3]]);
}

// 4. Two and three of Bing/ChatGPT/Perplexity blocked
{
  const s = goodSite();
  s['/robots.txt'] = { type: 'text/plain', body: 'User-agent: Bingbot\nDisallow: /\nUser-agent: OAI-SearchBot\nDisallow: /\nUser-agent: *\nAllow: /\n' };
  expect('Bing and ChatGPT blocked', await scan(s), [ceil('majors-restricted-2'), scoreMax(84), plat('bing', 'restricted'), plat('chatgpt', 'restricted')]);
  s['/robots.txt'] = { type: 'text/plain', body: 'User-agent: Bingbot\nDisallow: /\nUser-agent: OAI-SearchBot\nDisallow: /\nUser-agent: PerplexityBot\nDisallow: /\nUser-agent: *\nAllow: /\n' };
  expect('Bing, ChatGPT and Perplexity blocked', await scan(s), [ceil('majors-restricted-3'), scoreMax(74)]);
}

// 5. Googlebot blocked from the homepage
{
  const s = goodSite();
  s['/robots.txt'] = { type: 'text/plain', body: 'User-agent: Googlebot\nDisallow: /\nUser-agent: *\nAllow: /\n' };
  expect('Googlebot blocked', await scan(s), [ceil('google-restricted'), scoreMax(69), plat('google', 'restricted'), plat('bing', 'permitted')]);
}

// 6. Everything blocked (User-agent: * Disallow: /)
{
  const s = goodSite();
  s['/robots.txt'] = { type: 'text/plain', body: 'User-agent: *\nDisallow: /\n' };
  const r = await scan(s);
  expect('All crawlers blocked (our tester too)', r, [ceil('all-major-restricted'), ['withheld or ≤ 49', (x) => x.score === null ? x.range.high <= 49 : x.score <= 49], ['critical warning shown', (x) => x.criticals.length > 0], ['all crawler checks fail', (x) => x.categories[0].checks.filter((c) => c.id.includes('bot-')).every((c) => c.status === 'fail')]]);
}

// 7. robots.txt 503
{
  const s = goodSite();
  s['/robots.txt'] = { status: 503, type: 'text/html', body: '<html>Service unavailable</html>' };
  const r = await scan(s);
  expect('robots.txt returns 503', r, [ceil('robots-unreachable'), scoreMax(49), st('crawlers.robots', 'fail'), plat('google', 'restricted'), ['one merged recommendation', (x) => x.recommendations.filter((m) => /robots\.txt/.test(m.title) && /server error/.test(m.title)).length === 1]]);
}

// 8. robots.txt 429
{
  const s = goodSite();
  s['/robots.txt'] = { status: 429, type: 'text/plain', body: 'slow down' };
  const r = await scan(s);
  expect('robots.txt returns 429', r, [st('crawlers.bot-Googlebot', 'fail'), st('crawlers.bot-Bingbot', 'unavailable'), plat('google', 'restricted'), plat('bing', 'unknown'), ceil('google-restricted'), ['not robots-unreachable', (x) => !x.ceilings.some((g) => g.id === 'robots-unreachable')]]);
}

// 9. robots.txt missing, 403, HTML, malformed, network failure, too many redirects
{
  const s = goodSite(); delete s['/robots.txt'];
  const r = await scan(s);
  expect('robots.txt missing (404)', r, [st('crawlers.robots', 'pass'), st('crawlers.bot-Googlebot', 'pass'), st('index.robotsRef', 'fail'), noCeil]);
  s['/robots.txt'] = { status: 403, body: 'Forbidden', type: 'text/plain' };
  expect('robots.txt forbidden (403)', await scan(s), [st('crawlers.robots', 'warn'), st('crawlers.bot-Googlebot', 'pass')]);
  s['/robots.txt'] = { body: '<!doctype html><html><body>User-agent: *<br>Disallow: /private</body></html>' };
  expect('robots.txt served as HTML', await scan(s), [st('crawlers.robots', 'warn'), ['robotsStatus html', (x) => x.robotsStatus === 'html']]);
  s['/robots.txt'] = { type: 'text/plain', body: 'this file is not\na valid robots file at all\n' };
  expect('robots.txt malformed', await scan(s), [st('crawlers.robots', 'warn'), ['robotsStatus malformed', (x) => x.robotsStatus === 'malformed'], st('crawlers.bot-Googlebot', 'pass')]);
  s['/robots.txt'] = { throw: true };
  const n = await scan(s);
  expect('robots.txt network failure', n, [st('crawlers.robots', 'unavailable'), st('crawlers.bot-Googlebot', 'unavailable'), plat('google', 'unknown'), ['score < 100 while unverified', (x) => x.score <= 99], ['range is wide', (x) => x.range.high - x.range.low >= 10]]);
  const loop = {}; for (let i = 0; i < 8; i++) loop[`/r${i}`] = { redirect: `https://${HOST}/r${i + 1}` };
  Object.assign(s, loop); s['/robots.txt'] = { redirect: `https://${HOST}/r0` };
  expect('robots.txt redirect loop (>5 hops)', await scan(s), [['treated as missing', (x) => x.robotsStatus === 'missing'], st('crawlers.bot-Googlebot', 'pass')]);
}

// 10. Firewall challenge on every request
{
  const s = goodSite();
  const wall = { status: 403, type: 'text/html', body: '<html><title>Just a moment...</title><body>Checking your browser. Verify you are human.</body></html>', headers: { 'cf-mitigated': 'challenge' } };
  for (const k of Object.keys(s)) s[k] = wall;
  const r = await scan(s);
  expect('Firewall challenges everything', r, [status('withheld'), ['no grade', (x) => x.score === null], st('crawlers.robots', 'unavailable'), plat('google', 'unknown')]);
}

// 11. Homepage noindex; important pages noindexed; nosnippet
{
  const s = goodSite();
  s['/'] = s['/'].replace('<head>', '<head><meta name="robots" content="noindex">');
  expect('Homepage noindex', await scan(s), [ceil('home-noindex'), ceil('google-restricted'), scoreMax(59), plat('google', 'restricted'), plat('bing', 'restricted'), st('index.homeIndex', 'fail')]);
  const t = goodSite();
  for (const p of ['/services', '/about', '/services/roof-replacement', '/service-area']) t[p] = t[p].replace('<head>', '<head><meta name="robots" content="noindex, follow">');
  expect('Most inner pages noindex', await scan(t), [ceil('pages-noindex'), scoreMax(79)]);
  const u = goodSite();
  u['/'] = u['/'].replace('<head>', '<head><meta name="googlebot" content="nosnippet">');
  expect('Homepage nosnippet for Google', await scan(u), [st('crawlers.snippet', 'fail'), plat('google', 'restricted'), plat('bing', 'permitted'), ceil('google-restricted')]);
  const v = goodSite();
  v['/'] = { body: v['/'], headers: { 'x-robots-tag': 'noarchive' } };
  expect('Homepage noarchive (Bing chat)', await scan(v), [st('crawlers.snippet', 'warn'), plat('bing', 'restricted'), noCeil]);
}

// 12. JavaScript app shell
{
  const shell = (t) => `<!doctype html><html lang="en"><head><title>${t}</title><script src="/a.js"></script><script src="/b.js"></script><script src="/c.js"></script></head><body><div id="root"></div><noscript>You need to enable JavaScript to run this app.</noscript></body></html>`;
  const s = goodSite();
  for (const p of ['/', '/services', '/about', '/contact', '/service-area', '/services/roof-replacement', '/services/roof-repair']) s[p] = shell('Granite Peak Roofing');
  s['/'] = shell('Granite Peak Roofing') .replace('</body>', '<a href="/services">x</a><a href="/about">y</a></body>');
  const r = await scan(s);
  expect('JavaScript app shell site', r, [ceil('home-shell'), ceil('content-needs-js'), scoreMax(69), st('render.shell', 'fail'), st('render.html', 'fail')]);
}

// 13. Thin brochure site with generic copy
{
  const s = {};
  const thin = (t, body) => head(t, null, '/') + `<body><nav><a href="/">Home</a> <a href="/about">About</a> <a href="/contact">Contact</a></nav><main>${body}</main><footer>© Acme</footer></body></html>`;
  s['/'] = thin('Home', '<h1>Welcome</h1><p>We provide world-class, top-notch quality service. Your trusted one-stop shop. We exceed expectations.</p>');
  s['/about'] = thin('About', '<h1>About</h1><p>We are passionate about customer satisfaction.</p>');
  s['/contact'] = thin('Contact', '<h1>Contact</h1><p>Get in touch.</p>');
  const r = await scan(s);
  expect('Thin generic brochure site', r, [scoreMax(55), st('depth.purpose', 'fail'), st('schema.entity', 'fail'), ['meta.title not pass', (x) => check(x, 'meta.title').status !== 'pass'], ['no JS ceiling for a static thin site', (x) => !x.ceilings.some((g) => g.id === 'content-needs-js')], ['answers weak', (x) => x.categories.find((c) => c.id === 'answers').ratio < 0.3]]);
}

// 14. Town-swapped duplicate location pages
{
  const s = goodSite();
  const towns = ['Bow', 'Hopkinton', 'Pembroke', 'Loudon'];
  const tpl = (town) => head(`Roofing in ${town}, NH | Granite Peak Roofing`, `Roofers serving ${town}, NH.`, `/roofing-${town.toLowerCase()}-nh`) + chrome(`<h1>Roofing contractor in ${town}, NH</h1><p>Looking for a reliable roofing contractor in ${town}? Granite Peak Roofing provides roof replacement, roof repair and metal roofing to homeowners throughout ${town} and the surrounding area with honest pricing and quality workmanship.</p><h2>Roof replacement in ${town}</h2><p>Our team replaces asphalt shingle roofs for ${town} homeowners using premium materials and an experienced crew, and we clean up thoroughly at the end of every day so your property looks the way it did before we arrived.</p><h2>Roof repair in ${town}</h2><p>When your ${town} home has a leak, our technicians find the source and fix it right the first time, with clear communication from the first call through the final inspection and walkthrough with you.</p>`);
  for (const t of towns) s[`/roofing-${t.toLowerCase()}-nh`] = tpl(t);
  s['/service-area'] = s['/service-area'].replace('</p>', `</p><p>${towns.map((t) => `<a href="/roofing-${t.toLowerCase()}-nh">Roofing in ${t}</a>`).join(' ')}</p>`);
  s['/'] = s['/'].replace('<h2>Who we work with</h2>', `<p>${towns.map((t) => `<a href="/roofing-${t.toLowerCase()}-nh">Roofers in ${t}, NH</a>`).join(' ')}</p><h2>Who we work with</h2>`);
  s['/sitemap.xml'] = { type: 'application/xml', body: `<?xml version="1.0"?><urlset>${['/', '/services', '/about', '/service-area', '/contact', ...towns.map((t) => `/roofing-${t.toLowerCase()}-nh`)].map((p) => `<url><loc>https://${HOST}${p}</loc></url>`).join('')}</urlset>` };
  const r = await scan(s);
  expect('Town-swapped duplicate pages', r, [['depth.distinct penalized', (x) => check(x, 'depth.distinct').earned < 2], ['duplicates named in evidence', (x) => /similar/.test(check(x, 'depth.distinct').evidence.join(' '))]]);
}

// 15. Online-only national business: no location required
{
  const s = {};
  const pg = (t, d, path, body) => head(t, d, path, ld({ '@context': 'https://schema.org', '@type': 'Organization', name: 'Ledgerline', url: `https://${HOST}/`, email: 'help@ledgerline.io', logo: `https://${HOST}/l.png`, description: 'Online bookkeeping software for freelancers and small agencies across the United States.' })) + `<body><header><nav><a href="/features">Bookkeeping features</a> <a href="/pricing">Pricing</a> <a href="/about">About Ledgerline</a> <a href="/contact">Contact support</a></nav></header><main>${body}</main><footer><a href="mailto:help@ledgerline.io">help@ledgerline.io</a></footer></body></html>`;
  s['/'] = pg('Ledgerline | Online Bookkeeping for Freelancers', 'Ledgerline is online bookkeeping software for freelancers and small agencies, used nationwide since 2019.', '/', '<h1>Online bookkeeping for freelancers</h1><p>Ledgerline is an online-only bookkeeping service used by more than 9,000 freelancers and small agencies nationwide. It connects to 12,000 banks, categorizes transactions and prepares Schedule C reports.</p><h2>What does Ledgerline cost?</h2><p>Plans start at $12 a month for one user and $29 a month for teams of up to five, billed monthly with no setup fee and a 30-day free trial.</p><h2>How long does setup take?</h2><p>Most accounts are connected and categorized in under 20 minutes. Historical imports of up to 24 months run in the background.</p>');
  s['/features'] = pg('Bookkeeping Features | Ledgerline', 'Bank feeds, automatic categorization, invoices and Schedule C reports for freelancers.', '/features', '<h1>Bookkeeping features</h1><p>Ledgerline imports bank and card transactions daily, suggests categories based on 400 freelancer-specific rules, and lets you split, tag and attach receipts to any transaction.</p><h2>Invoices and payments</h2><p>Create invoices in 30 seconds, accept card and ACH payments, and match payments to invoices automatically when they arrive in your bank feed.</p><ul><li>Daily bank and card feeds from 12,000 institutions</li><li>Receipt capture by email or phone photo</li><li>Quarterly estimated tax reminders for all 50 states</li></ul>');
  s['/pricing'] = pg('Pricing | Ledgerline', 'Solo plan $12 a month, Team plan $29 a month, 30-day free trial, cancel any time.', '/pricing', '<h1>Pricing</h1><p>The Solo plan costs $12 a month and includes one user, unlimited transactions and invoices. The Team plan costs $29 a month for up to five users with shared categories and approval workflows.</p><table><tr><th>Plan</th><th>Price</th></tr><tr><td>Solo</td><td>$12</td></tr><tr><td>Team</td><td>$29</td></tr></table>');
  s['/about'] = pg('About Ledgerline', 'Founded in 2019 by Priya Raman, CPA, Ledgerline is a fully remote team of 22.', '/about', '<h1>About Ledgerline</h1><p>Priya Raman, Founder, started Ledgerline in 2019 after a decade as a CPA serving freelancers. Ledgerline is a fully remote team of 22 people across 9 states, serving customers worldwide in English.</p>');
  s['/contact'] = pg('Contact Ledgerline Support', 'Email support, answered within one business day.', '/contact', '<h1>Contact support</h1><p>Email help@ledgerline.io and we answer within one business day.</p><form><input type="email"></form>');
  s['/robots.txt'] = { type: 'text/plain', body: `User-agent: *\nAllow: /\nSitemap: https://${HOST}/sitemap.xml\n` };
  s['/sitemap.xml'] = { type: 'application/xml', body: `<?xml version="1.0"?><urlset>${['/', '/features', '/pricing', '/about', '/contact'].map((p) => `<url><loc>https://${HOST}${p}</loc></url>`).join('')}</urlset>` };
  const r = await scan(s);
  expect('Online-only national business', r, [['geo no', (x) => x.geo.classification === 'no'], st('identity.serviceArea', 'na'), st('identity.location', 'pass')]);
}

// 16. Local-looking business with no location stated anywhere: uncertain, not failed
{
  const s = goodSite();
  for (const k of Object.keys(s)) if (typeof s[k] === 'string') s[k] = s[k].replace(/41 Pleasant Street, Concord, NH 03301/g, '').replace(/Concord, NH|Concord-area|Concord|Bow|Hopkinton|Pembroke|Merrimack County|Loudon|Canterbury|Dunbarton|Manchester|Weare|Henniker|New Hampshire|Serving/g, 'the area').replace(/<script type="application\/ld\+json">.*?<\/script>/g, '');
  delete s['/service-area'];
  s['/'] = s['/'].replace('<a href="/service-area">Service area</a>', '');
  s['/sitemap.xml'] = { type: 'application/xml', body: `<?xml version="1.0"?><urlset>${['/', '/services', '/about', '/contact'].map((p) => `<url><loc>https://${HOST}${p}</loc></url>`).join('')}</urlset>` };
  const r = await scan(s);
  expect('No location anywhere, unclear market', r, [['geo uncertain', (x) => x.geo.classification === 'uncertain'], st('identity.location', 'unavailable'), st('identity.serviceArea', 'unavailable')]);
}

// 17. Placeholder and conflicting structured data
{
  const s = goodSite();
  const bad = { '@context': 'https://schema.org', '@type': 'LocalBusiness', name: 'Your Business Name', url: 'https://example.com/', telephone: '555-555-5555', address: { '@type': 'PostalAddress', streetAddress: '123 Main St', addressLocality: 'Anytown' } };
  for (const k of Object.keys(s)) if (typeof s[k] === 'string') s[k] = s[k].replace(ld(ORG), ld(bad));
  s['/about'] = s['/about'].replace('</head>', `${ld({ '@context': 'https://schema.org', '@type': 'Organization', name: 'Summit Exteriors LLC', telephone: '603-555-9000' })}</head>`);
  const r = await scan(s);
  expect('Placeholder and conflicting schema', r, [['entity not full credit', (x) => check(x, 'schema.entity').earned < 4], ['properties ≤ 1', (x) => check(x, 'schema.properties').earned <= 1], ['consistency low', (x) => check(x, 'schema.consistency').earned <= 1]]);
  const t = goodSite();
  t['/'] = t['/'].replace(ld(ORG), '<script type="application/ld+json">{"@context":"https://schema.org","@type":"RoofingContractor", name: broken}</script>' + ld({ '@context': 'https://schema.org', '@type': 'Roofingcontractor', name: 'Granite Peak Roofing' }));
  const r2 = await scan(t);
  expect('Invalid JSON and misspelled type', r2, [st('schema.valid', 'warn'), ['types flagged', (x) => check(x, 'schema.types').status !== 'pass' && /Roofingcontractor/.test(check(x, 'schema.types').evidence.join(' '))]]);
}

// 18. Retrieval failures on inner pages
{
  const s = goodSite();
  for (const p of ['/services', '/about', '/service-area', '/services/roof-replacement', '/services/roof-repair']) s[p] = { status: 500, body: '<html>Error</html>' };
  const r = await scan(s);
  expect('Most inner pages return 500', r, [ceil('retrieval-failures'), scoreMax(69), ['render.status low', (x) => check(x, 'render.status').earned < 1]]);
}

// 19. Inner pages refuse our tester (403, not a challenge): unverified, not errors
{
  const s = goodSite();
  for (const p of ['/services', '/about', '/service-area']) s[p] = { status: 403, body: 'Forbidden' };
  const r = await scan(s);
  expect('Some pages refuse the tester (403)', r, [['no retrieval ceiling', (x) => !x.ceilings.some((g) => g.id === 'retrieval-failures')], st('render.status', 'pass'), ['unavailable pages counted', (x) => x.discovery.unavailable === 3]]);
}

// 20. Sitemap index with gzip children and a sitemap that lists redirects and noindex pages
{
  const s = goodSite();
  const urls = ['/', '/services', '/services/roof-replacement', '/services/roof-repair', '/about', '/service-area', '/contact'];
  const xml = `<?xml version="1.0"?><urlset>${urls.map((p) => `<url><loc>https://${HOST}${p}</loc></url>`).join('')}</urlset>`;
  s['/sitemap.xml'] = { type: 'application/xml', body: `<?xml version="1.0"?><sitemapindex><sitemap><loc>https://${HOST}/post-sitemap.xml.gz</loc></sitemap><sitemap><loc>https://${HOST}/page-sitemap.xml.gz</loc></sitemap><sitemap><loc>https://${HOST}/category-sitemap.xml</loc></sitemap><sitemap><loc>https://${HOST}/tag-sitemap.xml</loc></sitemap></sitemapindex>` };
  s['/page-sitemap.xml.gz'] = { type: 'application/gzip', body: zlib.gzipSync(xml) };
  s['/post-sitemap.xml.gz'] = { type: 'application/gzip', body: zlib.gzipSync(`<?xml version="1.0"?><urlset><url><loc>https://${HOST}/old-post</loc></url><url><loc>http://${HOST}/insecure</loc></url><url><loc>https://${HOST}/hidden</loc></url></urlset>`) };
  s['/old-post'] = { redirect: `https://${HOST}/services` };
  s['/hidden'] = head('Hidden', 'x', '/hidden', '<meta name="robots" content="noindex">') + chrome('<h1>Hidden page</h1><p>Nothing to see.</p>');
  const r = await scan(s);
  expect('Sitemap index with gzip children', r, [st('index.sitemap', 'pass'), ['reads gzip', (x) => /gzip/.test(check(x, 'index.sitemap').evidence[0])], ['quality < 1', (x) => check(x, 'index.sitemapQuality').earned < 1]]);
}

// 21. No sitemap anywhere: one penalty, quality check n/a (no double penalty)
{
  const s = goodSite(); delete s['/sitemap.xml']; s['/robots.txt'] = { type: 'text/plain', body: 'User-agent: *\nAllow: /\n' };
  const r = await scan(s);
  expect('No sitemap', r, [st('index.sitemap', 'fail'), st('index.sitemapQuality', 'na'), st('index.robotsRef', 'fail')]);
}

// 22. Single-page site
{
  const s = { '/': head('Maple Hill Pottery | Handmade Stoneware in Warner, NH', 'Handmade stoneware mugs, bowls and planters from a two-person studio in Warner, NH. Studio open Saturdays.', '/', ld({ '@context': 'https://schema.org', '@type': 'Store', name: 'Maple Hill Pottery', url: `https://${HOST}/`, telephone: '603-456-2231', address: { '@type': 'PostalAddress', addressLocality: 'Warner', addressRegion: 'NH' } })) + `<body><main><h1>Handmade stoneware from Warner, NH</h1><p>Maple Hill Pottery is a two-person studio making wheel-thrown mugs, bowls and planters since 2011. Everything is fired to cone 6 and is dishwasher safe.</p><h2>When is the studio open?</h2><p>The studio shop at 18 Kearsarge Mountain Road in Warner is open Saturdays from 10 to 4, May through December, and by appointment. Call 603-456-2231.</p></main></body></html>` };
  const r = await scan(s);
  expect('Single-page site', r, [st('links.discover', 'na'), st('schema.pages', 'na'), st('depth.distinct', 'na'), ['graded', (x) => x.score !== null]]);
}

// 23. HTTP doesn't redirect; slow server
{
  const r = await scan(goodSite(), { httpNoRedirect: true, delay: 700 });
  expect('No HTTP→HTTPS redirect, slow server', r, [st('render.https', 'warn'), ['perf.server partial or fail', (x) => check(x, 'perf.server').earned <= 0.5]]);
}

// 24. Deterministic: the same crawl twice gives the same report
{
  const a = await scan(goodSite());
  const b = await scan(goodSite());
  const strip = (x) => JSON.stringify({ ...x, analyzedAt: 0, categories: x.categories.map((c) => ({ ...c, checks: c.checks.map((k) => ({ ...k, evidence: k.id === 'perf.server' ? [] : k.evidence })) })), deficiencies: [], strengths: [] });
  expect('Deterministic scoring', a, [['identical reports', () => strip(a) === strip(b)]]);
}

console.log(`\n${results.length} scenarios, ${failures} failed assertions`);
if (process.argv.includes('--json')) console.log(JSON.stringify(results));
process.exitCode = failures ? 1 : 0;
