// Deterministic scoring and rule-based recommendations for the AI Search Readiness Test.
// score(state) is a pure function of what the crawl recorded: the same crawl data always
// produces the same report. Every check returns one of:
//   pass | warn (partial credit or advisory) | fail (no credit)
//   unavailable (we could not check it: excluded from the score, lowers coverage)
//   na (doesn't apply to this site: excluded from the score, coverage unaffected)

import { isAllowed } from './robots.js';

export const SEARCH_CRAWLERS = [
  { token: 'Googlebot', owner: 'Google', product: 'Google Search, AI Overviews and AI Mode', weight: 5 },
  { token: 'Bingbot', owner: 'Microsoft', product: 'Bing Search and Microsoft Copilot answers', weight: 4 },
  { token: 'OAI-SearchBot', owner: 'OpenAI', product: 'ChatGPT search', weight: 3 },
  { token: 'PerplexityBot', owner: 'Perplexity', product: 'Perplexity answers', weight: 2 },
  { token: 'Claude-SearchBot', owner: 'Anthropic', product: 'Claude search results', weight: 1 },
  { token: 'Applebot', owner: 'Apple', product: 'Siri, Spotlight and Safari suggestions', weight: 1 },
];
export const INFO_CRAWLERS = [
  { token: 'DuckAssistBot', owner: 'DuckDuckGo', product: 'DuckDuckGo AI-assisted answers', kind: 'search' },
  { token: 'GPTBot', owner: 'OpenAI', product: 'Training OpenAI models', kind: 'training' },
  { token: 'Google-Extended', owner: 'Google', product: 'Training and grounding Gemini models (not Google Search)', kind: 'training' },
  { token: 'ClaudeBot', owner: 'Anthropic', product: 'Training Anthropic models', kind: 'training' },
  { token: 'Applebot-Extended', owner: 'Apple', product: 'Training Apple models (not Apple search)', kind: 'training' },
  { token: 'CCBot', owner: 'Common Crawl', product: 'Open web archive widely used for AI training', kind: 'training' },
  { token: 'meta-externalagent', owner: 'Meta', product: 'Training Meta AI models', kind: 'training' },
  { token: 'Bytespider', owner: 'ByteDance', product: 'Training ByteDance models', kind: 'training' },
  { token: 'ChatGPT-User', owner: 'OpenAI', product: 'Pages a ChatGPT user asks it to open', kind: 'user' },
  { token: 'Claude-User', owner: 'Anthropic', product: 'Pages a Claude user asks it to open', kind: 'user' },
  { token: 'Perplexity-User', owner: 'Perplexity', product: 'Pages a Perplexity user asks it to open', kind: 'user' },
];
export const ALL_TOKENS = [...SEARCH_CRAWLERS, ...INFO_CRAWLERS].map((c) => c.token);

export const CATEGORIES = [
  { id: 'crawlers', name: 'AI search crawler access', max: 20, why: 'AI search tools can only cite pages their crawlers are allowed to read. Google’s AI Overviews and AI Mode use Googlebot, ChatGPT search uses OAI-SearchBot, and Perplexity uses PerplexityBot. If robots.txt or page directives shut them out, nothing else on this list matters.' },
  { id: 'schema', name: 'Structured data', max: 15, why: 'Structured data (schema.org JSON-LD) states facts about your business in a format machines read without guessing: who you are, where you are and how to reach you. Search engines use it to understand pages. It doesn’t guarantee you’ll be featured.' },
  { id: 'meta', name: 'Titles and descriptions', max: 10, why: 'Page titles, descriptions and canonical tags tell search systems what each page is about and which address is the official one. They are often what people see in results and citations.' },
  { id: 'semantic', name: 'Page structure and headings', max: 10, why: 'Clear headings, a main content area and a declared language make it easy for software to tell your main content from menus and footers, and to pull out the right section to answer a question.' },
  { id: 'index', name: 'Sitemap and indexability', max: 10, why: 'Google’s AI features only draw on pages that are indexed and eligible to show a snippet. A sitemap helps search engines find every page, and “noindex” directives remove pages from search entirely.' },
  { id: 'render', name: 'Content access and rendering', max: 10, why: 'Many crawlers read the HTML your server sends and don’t run JavaScript the way a browser does. Content that only appears after scripts run, or pages that return errors, may never be seen.' },
  { id: 'identity', name: 'Business identity and contact info', max: 10, why: 'AI answers that recommend businesses need to know who you are, what you do, where you work and how to reach you. Making that easy to find and consistent helps both people and machines.' },
  { id: 'perf', name: 'Basic performance signals', max: 5, why: 'Fast, lightweight pages are easier to crawl and better for visitors. These are simple server-side signals, not a full speed test like Google’s Core Web Vitals.' },
  { id: 'links', name: 'Internal linking', max: 5, why: 'Crawlers discover pages by following links. Working links with descriptive text help them find your important pages and understand what each one is about.' },
  { id: 'answers', name: 'Question-and-answer content', max: 5, why: 'People ask AI tools questions. Pages that pose common customer questions as headings and answer them directly underneath are easy to quote. This is good practice, not a guarantee of being cited.' },
];

const GRADES = [[97, 'A+'], [93, 'A'], [90, 'A-'], [87, 'B+'], [83, 'B'], [80, 'B-'], [77, 'C+'], [73, 'C'], [70, 'C-'], [67, 'D+'], [63, 'D'], [60, 'D-'], [0, 'F']];
export const gradeFor = (score) => GRADES.find(([min]) => score >= min)[1];

const r1 = (n) => Math.round(n * 10) / 10;
const pct = (n) => `${Math.round(n * 100)}%`;
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const UTILITY = /\/(privacy|terms|legal|cookie|thank|thanks|login|log-in|signin|sign-in|account|cart|checkout|search|wp-admin|admin|register|password)/i;

function sameSite(a, b) {
  const strip = (h) => h.toLowerCase().replace(/^www\./, '');
  try { return strip(new URL(a).hostname) === strip(new URL(b).hostname); } catch { return false; }
}
const pathOf = (u) => { try { const x = new URL(u); return x.pathname + x.search; } catch { return '/'; } };
const shortUrl = (u) => { try { const x = new URL(u); return (x.pathname + x.search) || '/'; } catch { return String(u); } };

function directives(page) {
  const out = [];
  for (const m of page.facts?.metaRobots || []) for (const d of m.content.split(',')) out.push({ who: m.name, d: d.trim() });
  const header = page.fetch?.xRobots;
  if (header) {
    // "noindex, nofollow" applies to everyone; "googlebot: noindex" to one crawler.
    for (const part of header.toLowerCase().split(',')) {
      const m = part.trim().match(/^([a-z0-9_-]+)\s*:\s*(.+)$/);
      if (m && !['max-snippet', 'max-image-preview', 'max-video-preview', 'unavailable_after'].includes(m[1])) out.push({ who: m[1], d: m[2].trim(), header: true });
      else out.push({ who: 'robots', d: part.trim(), header: true });
    }
  }
  return out;
}
const appliesToGoogle = (who) => who === 'robots' || who === 'googlebot';
const appliesToBing = (who) => who === 'robots' || who === 'bingbot';
// Shared by the robots.txt check and every search-crawler check when robots.txt returns a
// 429 or 5xx. buildReport merges recommendations with the same group into one.
const ROBOTS_ERROR_FIX = { group: 'robots-error', title: 'Fix the server error on robots.txt', body: 'Your robots.txt returns a server error. While that happens Google treats your whole site as blocked and stops crawling it, which can keep new and updated pages out of search and AI answers, and other crawlers may also stop. Make /robots.txt return the file, or a 404 if you don’t have one.' };
const isNoindex = (page) => directives(page).some((x) => (x.d === 'noindex' || x.d === 'none') && (appliesToGoogle(x.who) || appliesToBing(x.who)));

export function score(state) {
  const checks = [];
  const pages = state.pages || [];
  const done = pages.filter((p) => p.status === 'done' && p.facts);
  const home = pages[0] && pages[0].status === 'done' && pages[0].facts ? pages[0] : null;
  const others = done.filter((p) => p !== home);
  const robots = state.site?.robots || { kind: 'unavailable' };
  const sitemap = state.site?.sitemap || { kind: 'unavailable' };
  const homeUrl = state.site?.homeUrl || state.start;

  const add = (cat, id, label, max, status, earned, evidence = [], fix = null, extra = {}) => {
    const evaluated = status !== 'unavailable' && status !== 'na';
    const e = evaluated ? r1(Math.max(0, Math.min(max, earned))) : 0;
    let s = status;
    if (evaluated && !extra.keepStatus) s = e >= max ? 'pass' : e <= 0 ? 'fail' : 'warn';
    checks.push({ cat, id, label, max, earned: e, status: s, evidence: evidence.filter(Boolean).slice(0, 8), fix: s === 'pass' && !extra.keepFix ? null : fix, critical: Boolean(extra.critical && s !== 'pass'), note: extra.note || null });
  };
  const fraction = (list, ok) => (list.length ? list.filter(ok).length / list.length : null);
  const missingPages = (list, ok) => list.filter((p) => !ok(p)).map((p) => shortUrl(p.url));

  // ---------- 1. AI search crawler access ----------
  const robotsKnown = ['ok', 'missing', 'forbidden', 'html', 'error'].includes(robots.kind);
  const robotsEvidence = robots.url ? `${robots.url} returned ${robots.status ?? 'no response'}` : null;
  if (robots.kind === 'ok') add('crawlers', 'robots', 'robots.txt is readable', 2, 'pass', 2, [`Found robots.txt (${plural(robots.groupCount || 0, 'crawler group')} relevant to this test).`]);
  else if (robots.kind === 'missing') add('crawlers', 'robots', 'robots.txt is readable', 2, 'pass', 2, [`${robotsEvidence}. With no robots.txt, crawlers treat the whole site as open to crawling.`], null, { note: 'No file is fine. Adding one lets you point crawlers to your sitemap.' });
  else if (robots.kind === 'forbidden') add('crawlers', 'robots', 'robots.txt is readable', 2, 'warn', 1, [`${robotsEvidence}. Google treats this as “no restrictions,” but a blocked robots.txt often means a firewall is turning crawlers away.`], { title: 'Let crawlers read your robots.txt', body: 'Your server refuses requests for robots.txt. Make sure it returns the file (or a plain 404 if you don’t have one), and check that firewall or bot-protection rules aren’t blocking search crawlers.' });
  else if (robots.kind === 'html') add('crawlers', 'robots', 'robots.txt is readable', 2, 'warn', 1, [`${robots.url} returned a web page instead of a plain-text robots.txt file.`], { title: 'Serve a real robots.txt file', body: 'Requests for /robots.txt return an HTML page. Crawlers ignore it, so any rules you meant to set aren’t applied. Serve a plain-text robots.txt, or return a 404 if you don’t need one.' });
  else if (robots.kind === 'error') add('crawlers', 'robots', 'robots.txt is readable', 2, 'fail', 0, [`${robotsEvidence}. When robots.txt returns a server error, Google pauses crawling the site.`], ROBOTS_ERROR_FIX, { critical: true });
  else add('crawlers', 'robots', 'robots.txt is readable', 2, 'unavailable', 0, [robots.challenge ? 'A firewall or bot-protection page answered instead of your robots.txt.' : `We couldn’t retrieve robots.txt (${robots.error || 'no response'}).`]);

  // Judge crawler access on the pages the site itself promotes: the homepage, its navigation
  // and its sitemap. Blocking other pages (tag archives, search results) is often deliberate.
  const knownPaths = [...new Set([pathOf(homeUrl), ...pages.filter((p) => p.source === 'nav' || p.source === 'input' || p.inSitemap).map((p) => pathOf(p.url))])];
  const rules = robots.kind === 'ok' ? robots.rules : null;
  // A 429 or 5xx robots.txt: Google treats the whole site as disallowed while the error lasts,
  // so no search crawler is counted as allowed. One shared recommendation covers all of them.
  const robotsDown = robots.kind === 'error';
  const crawlerTable = [];
  for (const c of SEARCH_CRAWLERS) {
    const label = `${c.token} can crawl your pages (${c.product})`;
    if (!robotsKnown) { add('crawlers', `bot-${c.token}`, label, c.weight, 'unavailable', 0, ['robots.txt could not be checked.']); crawlerTable.push({ ...c, kind: 'search', allowed: null }); continue; }
    if (robotsDown) {
      add('crawlers', `bot-${c.token}`, label, c.weight, 'eval', 0, [`${robotsEvidence}. Google treats a site as fully blocked while its robots.txt returns a server error, and other crawlers may also stop.`], ROBOTS_ERROR_FIX, { critical: c.weight >= 3 });
      crawlerTable.push({ ...c, kind: 'search', allowed: false });
      continue;
    }
    const results = knownPaths.map((p) => ({ p, ...isAllowed(rules, c.token, p) }));
    const blocked = results.filter((x) => !x.allowed);
    const f = (results.length - blocked.length) / results.length;
    const homeBlocked = blocked.some((x) => x.p === pathOf(homeUrl));
    crawlerTable.push({ ...c, kind: 'search', allowed: blocked.length === 0 ? true : f === 0 ? false : 'partial' });
    add('crawlers', `bot-${c.token}`, label, c.weight, 'eval', c.weight * f,
      blocked.length ? blocked.slice(0, 5).map((x) => `${x.p} is blocked by “${x.rule}”`) : [`Allowed on all ${plural(results.length, 'key page')} we checked (homepage, navigation and sitemap pages).`],
      { title: `Allow ${c.token} to crawl your site`, body: `${c.token} is ${c.owner}’s crawler for ${c.product}. Your robots.txt blocks it from ${homeBlocked ? 'your homepage' : plural(blocked.length, 'page')}, so those pages can’t be used there. If that isn’t intentional, remove the rule or add “User-agent: ${c.token}” followed by “Allow: /”. This is separate from AI training crawlers, which you can keep blocking.` },
      { critical: homeBlocked && c.weight >= 3 });
  }
  for (const c of INFO_CRAWLERS) {
    if (!robotsKnown) { crawlerTable.push({ ...c, allowed: null }); continue; }
    if (robotsDown) { crawlerTable.push({ ...c, allowed: false }); continue; }
    const results = knownPaths.map((p) => isAllowed(rules, c.token, p));
    const blockedN = results.filter((x) => !x.allowed).length;
    crawlerTable.push({ ...c, allowed: blockedN === 0 ? true : blockedN === results.length ? false : 'partial' });
  }

  if (home) {
    const ds = directives(home);
    const ev = ds.map((x) => `${x.header ? 'X-Robots-Tag' : `<meta name="${x.who}">`}: ${x.d}`);
    const nosnippet = ds.some((x) => appliesToGoogle(x.who) && (x.d === 'nosnippet' || /^max-snippet\s*:\s*0$/.test(x.d)));
    const noarchive = ds.some((x) => appliesToBing(x.who) && x.d === 'noarchive');
    const nocache = ds.some((x) => appliesToBing(x.who) && x.d === 'nocache');
    if (nosnippet) add('crawlers', 'snippet', 'Pages can be quoted in AI answers', 2, 'eval', 0, ev, { title: 'Remove “nosnippet” from your homepage', body: 'Your homepage tells Google not to show any snippet of it. Google’s AI Overviews and AI Mode only use pages that are eligible to show a snippet, so this keeps your homepage out of them. Remove nosnippet (or max-snippet:0) unless you added it deliberately.' }, { critical: true });
    else if (noarchive) add('crawlers', 'snippet', 'Pages can be quoted in AI answers', 2, 'eval', 1, ev, { title: 'Reconsider “noarchive” on your homepage', body: 'Microsoft says pages marked noarchive are left out of answers in Bing’s AI chat (now Copilot). If you want your homepage used in those answers, remove noarchive.' });
    else if (nocache) add('crawlers', 'snippet', 'Pages can be quoted in AI answers', 2, 'eval', 1.5, ev, { title: 'Reconsider “nocache” on your homepage', body: 'Microsoft says pages marked nocache can appear in Copilot answers only as a link, title and short snippet. Remove nocache if you want more of the page used.' });
    else add('crawlers', 'snippet', 'Pages can be quoted in AI answers', 2, 'eval', 2, ['No nosnippet, noarchive or nocache directives on the homepage.']);
  } else add('crawlers', 'snippet', 'Pages can be quoted in AI answers', 2, 'unavailable', 0, ['The homepage could not be analyzed.']);

  // ---------- 2. Structured data ----------
  const sdPages = done.filter((p) => p.facts.schema.blocks > 0 || p.facts.microdataTypes.length || p.facts.rdfaTypes);
  const allTypes = [...new Set(done.flatMap((p) => [...p.facts.schema.types, ...p.facts.microdataTypes.map((t) => t.replace(/^https?:\/\/schema\.org\//, ''))]))];
  if (!done.length) {
    ['present', 'valid', 'identity', 'details', 'pages'].forEach((id) => add('schema', id, labelFor(id), { present: 3, valid: 2, identity: 5, details: 3, pages: 2 }[id], 'unavailable', 0, ['No pages could be analyzed.']));
  } else {
    const homeHas = home && sdPages.includes(home);
    add('schema', 'present', 'Structured data is present', 3, 'eval', homeHas ? 3 : sdPages.length ? 2 : 0,
      sdPages.length ? [`Found on ${plural(sdPages.length, 'page')}${homeHas ? ', including the homepage' : ' but not the homepage'}.`, allTypes.length ? `Types: ${allTypes.slice(0, 12).join(', ')}` : null] : [`No JSON-LD, microdata or RDFa on the ${plural(done.length, 'page')} we analyzed.`],
      { title: 'Add structured data to your homepage', body: 'Add a JSON-LD block (schema.org) to your homepage describing your business: its name, website, logo, contact details and location or service area. Most website platforms have a setting or plugin for this, or a developer can add it in minutes.' });
    const jsonPages = done.filter((p) => p.facts.schema.blocks > 0);
    const errorPages = jsonPages.filter((p) => p.facts.schema.errors > 0);
    if (!jsonPages.length) add('schema', 'valid', 'JSON-LD is valid', 2, 'na', 0, ['No JSON-LD to validate.']);
    else add('schema', 'valid', 'JSON-LD is valid', 2, 'eval', errorPages.length ? 2 * (1 - errorPages.length / jsonPages.length) : 2,
      errorPages.length ? errorPages.map((p) => `${shortUrl(p.url)}: ${plural(p.facts.schema.errors, 'block')} couldn’t be parsed`) : [`All JSON-LD on ${plural(jsonPages.length, 'page')} parsed without errors.`],
      { title: 'Fix broken structured data', body: 'Some of your JSON-LD isn’t valid JSON, so search engines ignore it. Run the affected pages through Google’s Rich Results Test or the Schema.org validator and fix the syntax errors.' }, { critical: false });
    const idNode = (home && home.facts.schema.identity) || done.map((p) => p.facts.schema.identity).find(Boolean) || null;
    const microId = done.some((p) => p.facts.microdataTypes.some((t) => /Organization|LocalBusiness/i.test(t)));
    let idPts = 0;
    const idEv = [];
    if (idNode) {
      idPts = idNode.name && idNode.url ? 5 : idNode.name ? 3.5 : 2;
      idEv.push(`Found ${idNode.type}${idNode.name ? ` named “${idNode.name}”` : ' without a name'}${idNode.url ? '' : ', with no url'}.`);
    } else if (microId) { idPts = 3; idEv.push('Found Organization or LocalBusiness microdata.'); }
    else idEv.push('No Organization, LocalBusiness or similar business type found.');
    add('schema', 'identity', 'Your business is described with Organization or LocalBusiness schema', 5, 'eval', idPts, idEv,
      { title: idNode ? 'Complete your business schema' : 'Describe your business with Organization or LocalBusiness schema', body: idNode ? 'Your business schema is missing its name or website address. Add both so search engines can connect the markup to your business.' : 'Add Organization schema, or LocalBusiness (or a more specific type such as Plumber or AccountingService) if you serve customers in a particular area. Include your business name and website address at minimum.' });
    if (idNode) {
      const parts = [idNode.telephone || idNode.email, idNode.address || idNode.areaServed, idNode.sameAs > 0 || idNode.logo];
      const missing = [];
      if (!parts[0]) missing.push('a phone number or email');
      if (!parts[1]) missing.push('an address or service area');
      if (!parts[2]) missing.push('a logo or links to your official profiles (sameAs)');
      add('schema', 'details', 'Business schema includes contact, location and profiles', 3, 'eval', parts.filter(Boolean).length,
        missing.length ? [`Missing: ${missing.join('; ')}.`] : ['Contact, location and profile details are all present.'],
        { title: 'Complete the details in your business schema', body: `Your business schema is missing ${missing.join(', ')}. Adding these gives search engines a consistent, machine-readable record of how to reach you and where you operate.` });
    } else add('schema', 'details', 'Business schema includes contact, location and profiles', 3, 'eval', 0, ['There is no business schema to hold these details yet.'], { title: 'Include contact and location details in your schema', body: 'When you add business schema, include a phone number or email, your address or service area, your logo and links to your official profiles (sameAs).' });
    if (!others.length) add('schema', 'pages', 'Inner pages have structured data', 2, 'na', 0, ['Only the homepage was analyzed.']);
    else {
      const f = fraction(others, (p) => sdPages.includes(p));
      add('schema', 'pages', 'Inner pages have structured data', 2, 'eval', 2 * f,
        f < 1 ? [`${pct(f)} of inner pages have structured data.`, `Without: ${missingPages(others, (p) => sdPages.includes(p)).slice(0, 5).join(', ')}`] : ['Every inner page we analyzed has structured data.'],
        { title: 'Add structured data to key inner pages', body: 'Describe important inner pages too, for example Service markup on service pages, Article on blog posts and BreadcrumbList for navigation. Use only types that genuinely match the page.' });
    }
  }

  // ---------- 3. Titles and descriptions ----------
  if (!done.length) {
    [['title', 3], ['titleUnique', 1], ['desc', 3], ['descUnique', 1], ['canonical', 2]].forEach(([id, max]) => add('meta', id, labelFor(id), max, 'unavailable', 0, ['No pages could be analyzed.']));
  } else {
    const hasTitle = (p) => Boolean(p.facts.title);
    const longTitles = done.filter((p) => p.facts.title && (p.facts.title.length > 65 || p.facts.title.length < 10));
    add('meta', 'title', 'Every page has a title', 3, 'eval', 3 * fraction(done, hasTitle),
      [fraction(done, hasTitle) === 1 ? `All ${plural(done.length, 'page')} have a title.` : `Missing a title: ${missingPages(done, hasTitle).join(', ')}`,
        home?.facts.title ? `Homepage title: “${home.facts.title}”` : null,
        longTitles.length ? `${plural(longTitles.length, 'title')} ${longTitles.length === 1 ? 'is' : 'are'} unusually short or long (under 10 or over 65 characters). That may be fine, but long titles get cut off.` : null],
      { title: 'Give every page a descriptive title', body: `Add a unique <title> to ${missingPages(done, hasTitle).join(', ')}. Describe what the page offers and include your business name, for example “Kitchen Remodeling in Concord, NH | Your Business”.` });
    const uniq = (key) => { const vals = done.map((p) => p.facts[key]).filter(Boolean); return vals.length ? new Set(vals.map((v) => v.toLowerCase())).size / vals.length : 1; };
    const dupList = (key) => { const seen = new Map(); done.forEach((p) => { const v = p.facts[key]; if (v) seen.set(v.toLowerCase(), [...(seen.get(v.toLowerCase()) || []), shortUrl(p.url)]); }); return [...seen.values()].filter((x) => x.length > 1).map((x) => `Same on: ${x.slice(0, 4).join(', ')}`); };
    if (done.length < 2) add('meta', 'titleUnique', 'Titles are unique', 1, 'na', 0, ['Only one page analyzed.']);
    else add('meta', 'titleUnique', 'Titles are unique', 1, 'eval', uniq('title') === 1 ? 1 : uniq('title') >= 0.75 ? 0.5 : 0, dupList('title').length ? dupList('title') : ['Every title is different.'],
      { title: 'Make page titles unique', body: 'Several pages share the same title, which makes it harder for search engines to tell them apart. Give each page a title that describes its own content.' });
    const hasDesc = (p) => Boolean(p.facts.description);
    const fd = fraction(done, hasDesc);
    const oddDesc = done.filter((p) => p.facts.description && (p.facts.description.length < 50 || p.facts.description.length > 170));
    add('meta', 'desc', 'Every page has a meta description', 3, 'eval', 3 * fd,
      [fd === 1 ? `All ${plural(done.length, 'page')} have a meta description.` : `Missing a description: ${missingPages(done, hasDesc).slice(0, 6).join(', ')}`,
        oddDesc.length ? `${plural(oddDesc.length, 'description')} ${oddDesc.length === 1 ? 'is' : 'are'} under 50 or over 170 characters.` : null],
      { title: 'Write meta descriptions for your pages', body: `Add a meta description to ${plural(done.length - Math.round(fd * done.length), 'page')}. One or two plain sentences summarizing what the page offers (roughly 50 to 160 characters) give search engines and AI tools an accurate summary to work from.` });
    if (done.length < 2) add('meta', 'descUnique', 'Descriptions are unique', 1, 'na', 0, ['Only one page analyzed.']);
    else add('meta', 'descUnique', 'Descriptions are unique', 1, 'eval', uniq('description') === 1 ? 1 : uniq('description') >= 0.75 ? 0.5 : 0, dupList('description').length ? dupList('description') : ['Every description is different.'],
      { title: 'Make meta descriptions unique', body: 'Several pages reuse the same meta description. Write one for each page that describes that page specifically.' });
    const canonOk = (p) => p.facts.canonical && /^https?:\/\//.test(p.facts.canonical) && sameSite(p.facts.canonical, p.url);
    const crossSite = done.filter((p) => p.facts.canonical && !canonOk(p));
    add('meta', 'canonical', 'Pages declare a canonical URL', 2, 'eval', 2 * fraction(done, canonOk),
      [fraction(done, canonOk) === 1 ? 'Every page declares a canonical URL on your own site.' : null,
        missingPages(done, (p) => Boolean(p.facts.canonical)).length ? `No canonical tag: ${missingPages(done, (p) => Boolean(p.facts.canonical)).slice(0, 6).join(', ')}` : null,
        ...crossSite.map((p) => `${shortUrl(p.url)} points its canonical to ${p.facts.canonical}`)],
      { title: crossSite.length ? 'Fix canonical tags that point to another site' : 'Add canonical tags', body: crossSite.length ? 'Some pages name a different website as their canonical (official) version, which tells search engines to credit that site instead. Point each canonical tag at the page’s own address unless that is deliberate.' : 'Add <link rel="canonical"> to each page with its preferred address. It prevents duplicates (like www and non-www, or tracking parameters) from splitting your visibility.' });
  }

  // ---------- 4. Page structure ----------
  if (!done.length) {
    [['h1', 3], ['order', 2], ['landmarks', 2], ['lang', 1], ['alt', 2]].forEach(([id, max]) => add('semantic', id, labelFor(id), max, 'unavailable', 0, ['No pages could be analyzed.']));
  } else {
    const hasH1 = (p) => p.facts.h1Count > 0;
    const multi = done.filter((p) => p.facts.h1Count > 1);
    add('semantic', 'h1', 'Each page has a main (H1) heading', 3, 'eval', 3 * fraction(done, hasH1),
      [fraction(done, hasH1) === 1 ? `All ${plural(done.length, 'page')} have an H1.` : `No H1: ${missingPages(done, hasH1).slice(0, 6).join(', ')}`,
        home ? `Homepage H1: ${home.facts.headings.find((h) => h.level === 1)?.text ? `“${home.facts.headings.find((h) => h.level === 1).text}”` : 'none'}` : null,
        multi.length ? `${plural(multi.length, 'page')} ${multi.length === 1 ? 'has' : 'have'} more than one H1. That’s allowed, but one clear main heading is easiest to read.` : null],
      { title: 'Give each page one clear main heading', body: `Add an H1 heading that states what the page is about to ${missingPages(done, hasH1).slice(0, 4).join(', ')}. Many sites style text to look like a heading without using heading tags, so software can’t tell it apart from body text.` });
    const skips = (p) => { let prev = 1; for (const h of p.facts.headings) { if (h.level > prev + 1) return `${shortUrl(p.url)} jumps from H${prev} to H${h.level} at “${h.text.slice(0, 50)}”`; prev = h.level; } return null; };
    const skipList = done.map(skips).filter(Boolean);
    add('semantic', 'order', 'Headings follow a logical order', 2, 'eval', 2 * (1 - skipList.length / done.length), skipList.length ? skipList : ['No skipped heading levels.'],
      { title: 'Use headings in order', body: 'Some pages skip heading levels (for example, an H2 followed directly by an H4). Use headings as an outline (H1, then H2 for sections, H3 for sub-sections) rather than for visual size.' });
    const mainF = fraction(done, (p) => p.facts.landmarks.main > 0);
    const navOk = home ? home.facts.landmarks.nav > 0 || home.facts.landmarks.header > 0 : others.some((p) => p.facts.landmarks.nav > 0);
    add('semantic', 'landmarks', 'Pages mark their main content and navigation', 2, 'eval', 1.5 * mainF + (navOk ? 0.5 : 0),
      [mainF === 1 ? 'Every page wraps its content in <main>.' : `No <main> element: ${missingPages(done, (p) => p.facts.landmarks.main > 0).slice(0, 6).join(', ')}`, navOk ? 'Navigation is marked with <nav> or <header>.' : 'No <nav> or <header> element on the homepage.'],
      { title: 'Mark up main content and navigation', body: 'Wrap each page’s primary content in a <main> element and menus in <nav>. This lets search tools, AI crawlers and screen readers separate your content from repeated menus and footers.' });
    if (home) add('semantic', 'lang', 'The page language is declared', 1, 'eval', home.facts.lang ? 1 : 0, [home.facts.lang ? `<html lang="${home.facts.lang}">` : 'The <html> element has no lang attribute.'],
      { title: 'Declare your page language', body: 'Add a lang attribute to the <html> element (for example lang="en"), so software knows which language your content is in.' });
    else add('semantic', 'lang', 'The page language is declared', 1, 'unavailable', 0, ['The homepage could not be analyzed.']);
    const imgs = done.reduce((n, p) => n + p.facts.images, 0);
    const noAlt = done.reduce((n, p) => n + p.facts.imagesNoAlt, 0);
    if (!imgs) add('semantic', 'alt', 'Images have alternative text', 2, 'na', 0, ['No images found.']);
    else {
      const ratio = 1 - noAlt / imgs;
      add('semantic', 'alt', 'Images have alternative text', 2, 'eval', ratio >= 0.95 ? 2 : 2 * ratio, [`${imgs - noAlt} of ${plural(imgs, 'image')} have an alt attribute.`, ...done.filter((p) => p.facts.imagesNoAlt).slice(0, 4).map((p) => `${shortUrl(p.url)}: ${plural(p.facts.imagesNoAlt, 'image')} without alt`)],
        { title: 'Add alt text to images', body: `${plural(noAlt, 'image')} ${noAlt === 1 ? 'has' : 'have'} no alt attribute. Describe meaningful images in a few words (“Technician repairing a furnace”) and give purely decorative ones an empty alt="". This helps accessibility and tells software what images show.` });
    }
  }

  // ---------- 5. Sitemap and indexability ----------
  if (sitemap.kind === 'ok') add('index', 'sitemap', 'An XML sitemap is available', 3, 'eval', 3, [`${sitemap.url} lists ${plural(sitemap.count, 'URL')}${sitemap.index ? ' (sitemap index)' : ''}.`]);
  else if (sitemap.kind === 'invalid') add('index', 'sitemap', 'An XML sitemap is available', 3, 'eval', 1, [`${sitemap.url} was found but ${sitemap.reason || 'isn’t a valid sitemap'}.`], { title: 'Fix your XML sitemap', body: 'Your sitemap exists but couldn’t be read as a valid sitemap. Make sure it’s XML with a <urlset> or <sitemapindex> root and lists the full addresses of your pages.' });
  else if (sitemap.kind === 'missing') add('index', 'sitemap', 'An XML sitemap is available', 3, 'eval', 0, [`Checked ${(sitemap.tried || []).map(shortUrl).join(', ') || 'common locations'}: no sitemap found.`], { title: 'Publish an XML sitemap', body: 'Create an XML sitemap listing every page you want found (most platforms, including WordPress, Squarespace, Wix and Shopify, generate one automatically), then submit it in Google Search Console and Bing Webmaster Tools.' });
  else add('index', 'sitemap', 'An XML sitemap is available', 3, 'unavailable', 0, [`We couldn’t check for a sitemap${sitemap.error ? ` (${sitemap.error})` : ''}.`]);

  if (robots.kind === 'ok') add('index', 'robotsRef', 'robots.txt points to the sitemap', 1, 'eval', robots.sitemaps?.length ? 1 : 0, robots.sitemaps?.length ? robots.sitemaps.slice(0, 3).map((s) => `Sitemap: ${s}`) : ['robots.txt has no Sitemap line.'],
    { title: 'Reference your sitemap in robots.txt', body: 'Add a line such as “Sitemap: https://yourdomain.com/sitemap.xml” to robots.txt so every crawler, not just Google and Bing, can find it.' });
  else if (robotsKnown) add('index', 'robotsRef', 'robots.txt points to the sitemap', 1, 'eval', 0, ['There’s no usable robots.txt to reference a sitemap from.'], { title: 'Reference your sitemap in robots.txt', body: 'Create a robots.txt that includes a “Sitemap:” line with your sitemap’s full address, so every crawler can find it.' });
  else add('index', 'robotsRef', 'robots.txt points to the sitemap', 1, 'unavailable', 0, ['robots.txt could not be checked.']);

  if (sitemap.kind === 'ok' && sitemap.sample?.length) {
    const good = sitemap.sample.filter((u) => /^https:\/\//.test(u) && sameSite(u, homeUrl));
    const f = good.length / sitemap.sample.length;
    add('index', 'sitemapUrls', 'Sitemap lists secure addresses on your site', 1, 'eval', f, f === 1 ? [`All ${plural(sitemap.sample.length, 'sampled URL')} use HTTPS on your domain.`] : sitemap.sample.filter((u) => !good.includes(u)).slice(0, 4).map((u) => `Listed: ${u}`),
      { title: 'Clean up your sitemap addresses', body: 'Some sitemap entries use http:// or another domain. List only the final HTTPS addresses of your own pages.' });
  } else add('index', 'sitemapUrls', 'Sitemap lists secure addresses on your site', 1, sitemap.kind === 'unavailable' ? 'unavailable' : 'na', 0, ['No sitemap entries to check.']);

  if (home) {
    const noindex = isNoindex(home);
    add('index', 'homeIndex', 'Your homepage can be indexed', 3, 'eval', noindex ? 0 : 3, noindex ? directives(home).filter((x) => x.d === 'noindex' || x.d === 'none').map((x) => `${x.header ? 'X-Robots-Tag' : `<meta name="${x.who}">`}: ${x.d}`) : ['No noindex directive on the homepage.'],
      { title: 'Remove “noindex” from your homepage', body: 'Your homepage tells search engines not to index it. Unindexed pages can’t appear in Google Search, AI Overviews or Bing-powered answers. This is often left over from a site launch or a staging setting; remove it unless you really mean to hide the site.' }, { critical: true });
  } else add('index', 'homeIndex', 'Your homepage can be indexed', 3, 'unavailable', 0, ['The homepage could not be analyzed.']);

  const indexCandidates = others.filter((p) => !UTILITY.test(pathOf(p.url)));
  if (!indexCandidates.length) add('index', 'pagesIndex', 'Important pages can be indexed', 2, 'na', 0, ['No inner content pages to check.']);
  else {
    const blocked = indexCandidates.filter(isNoindex);
    add('index', 'pagesIndex', 'Important pages can be indexed', 2, 'eval', 2 * (1 - blocked.length / indexCandidates.length), blocked.length ? blocked.map((p) => `${shortUrl(p.url)} is marked noindex${p.inSitemap ? ' but listed in your sitemap' : ''}`) : [`None of the ${plural(indexCandidates.length, 'inner page')} we checked are marked noindex.`],
      { title: 'Check pages marked “noindex”', body: `${plural(blocked.length, 'page')} that ${blocked.length === 1 ? 'is' : 'are'} linked from your site ${blocked.length === 1 ? 'is' : 'are'} hidden from search with noindex: ${blocked.map((p) => shortUrl(p.url)).slice(0, 4).join(', ')}. If ${blocked.length === 1 ? 'it describes' : 'they describe'} your services or business, remove noindex.` });
  }

  // ---------- 6. Content access and rendering ----------
  const finalHttps = homeUrl && homeUrl.startsWith('https://');
  const hr = state.site?.httpRedirect;
  if (!state.site?.homeFetched) add('render', 'https', 'The site uses HTTPS', 2, 'unavailable', 0, ['The homepage could not be reached.']);
  else {
    let pts = finalHttps ? 1 : 0;
    const ev = [finalHttps ? `Your homepage loads over HTTPS (${homeUrl}).` : `Your homepage loads over plain HTTP (${homeUrl}).`];
    if (finalHttps && hr) {
      if (hr.kind === 'https') { pts += 1; ev.push('http:// addresses redirect to HTTPS.'); }
      else if (hr.kind === 'closed') { pts += 1; ev.push('Plain HTTP isn’t offered at all, which is fine.'); }
      else ev.unshift(`http://${new URL(homeUrl).host}/ ${hr.kind === 'http' ? 'loads over insecure HTTP instead of redirecting to HTTPS' : 'doesn’t redirect to HTTPS'}.`);
    } else if (finalHttps) pts += 1;
    add('render', 'https', 'The site uses HTTPS', 2, 'eval', pts, ev, { title: finalHttps ? 'Redirect HTTP to HTTPS' : 'Move your site to HTTPS', body: finalHttps ? 'Visitors and crawlers who arrive at the http:// version of your site aren’t redirected to HTTPS. Add a permanent (301) redirect so there’s one secure version of every page.' : 'Your site is served over insecure HTTP. Install a TLS certificate (most hosts provide one free) and redirect every page to HTTPS. Browsers warn visitors about HTTP sites.' }, { critical: !finalHttps });
  }
  // A 401/402/403/429 or a bot challenge means our tester was turned away. That's not proof
  // that real search crawlers see an error, so those pages count as unverified, not failed.
  const refused = (p) => p.challenge || [401, 402, 403, 429].includes(p.fetch?.status);
  const attempted = pages.filter((p) => p.status === 'done' || (p.status === 'error' && p.fetch && p.fetch.status && !refused(p)));
  if (!attempted.length) add('render', 'status', 'Pages load without errors', 2, 'unavailable', 0, [pages.some(refused) ? 'Your server refused our tester, so we couldn’t verify what crawlers receive.' : 'No pages could be fetched.']);
  else {
    const ok = (p) => p.fetch && p.fetch.status >= 200 && p.fetch.status < 300;
    add('render', 'status', 'Pages load without errors', 2, 'eval', 2 * fraction(attempted, ok), fraction(attempted, ok) === 1 ? [`All ${plural(attempted.length, 'page')} returned 200 OK.`] : attempted.filter((p) => !ok(p)).map((p) => `${shortUrl(p.url)} returned ${p.fetch.status}`),
      { title: 'Fix pages that return errors', body: 'Some pages linked from your site return an error instead of content. Fix them, or update the links and sitemap to point at pages that exist.' });
  }
  if (!done.length) {
    add('render', 'text', 'Content is in the page’s HTML', 4, 'unavailable', 0, ['No pages could be analyzed.']);
    add('render', 'shell', 'Pages don’t depend on JavaScript to show content', 2, 'unavailable', 0, ['No pages could be analyzed.']);
  } else {
    const weightOf = (p) => (p === home ? 2 : 1);
    const totalW = done.reduce((n, p) => n + weightOf(p), 0);
    const textScore = done.reduce((n, p) => n + weightOf(p) * Math.min(1, p.facts.words / 150), 0) / totalW;
    const thin = done.filter((p) => p.facts.words < 150);
    add('render', 'text', 'Content is in the page’s HTML', 4, 'eval', 4 * textScore,
      [home ? `Homepage: about ${home.facts.words} words of readable text in the HTML.` : null, ...thin.filter((p) => p !== home).slice(0, 4).map((p) => `${shortUrl(p.url)}: about ${p.facts.words} words`)],
      { title: 'Put more of your content in the page itself', body: `${thin.length === 1 ? `${shortUrl(thin[0].url)} has` : `${plural(thin.length, 'page')} have`} very little readable text in the HTML your server sends. Crawlers that don’t run JavaScript see little to work with. Describe your services, who you serve and where in plain text, and make sure it’s present in the initial HTML rather than loaded later.` },
      { critical: Boolean(home && home.facts.words < 30) });
    const isShell = (p) => p.facts.words < 50 && (Boolean(p.facts.appRoot) || p.facts.noscriptJsNotice || p.facts.scripts >= 3);
    const shells = done.filter(isShell);
    add('render', 'shell', 'Pages don’t depend on JavaScript to show content', 2, 'eval', 2 * (1 - shells.length / done.length),
      shells.length ? shells.slice(0, 5).map((p) => `${shortUrl(p.url)} looks like an empty app shell (${p.facts.appRoot ? `${p.facts.appRoot} container, ` : ''}${p.facts.words} words, ${plural(p.facts.scripts, 'script')})`) : ['Every page delivers its content without needing JavaScript.'],
      { title: 'Render your pages on the server', body: 'Some pages send an almost empty HTML shell and build the content with JavaScript in the browser. Google can usually render these, but many AI crawlers don’t run JavaScript. Use server-side rendering or static generation (for example, Next.js or Nuxt in SSR/SSG mode, or prerendering) so the content is in the HTML.' },
      { critical: Boolean(home && isShell(home)) });
  }

  // ---------- 7. Business identity ----------
  if (!done.length) {
    [['name', 2], ['contact', 3], ['location', 2], ['about', 2], ['profiles', 1]].forEach(([id, max]) => add('identity', id, labelFor(id), max, 'unavailable', 0, ['No pages could be analyzed.']));
  } else {
    const idNode = (home && home.facts.schema.identity) || done.map((p) => p.facts.schema.identity).find(Boolean) || null;
    const siteName = idNode?.name || done.map((p) => p.facts.ogSiteName).find(Boolean);
    add('identity', 'name', 'Your business name is clearly stated', 2, 'eval', siteName ? 2 : home?.facts.title ? 1 : 0,
      [siteName ? `Business name: “${siteName}” (${idNode?.name ? 'from structured data' : 'from og:site_name'}).` : home?.facts.title ? 'Your name may be in page titles, but it isn’t stated in structured data or og:site_name.' : 'No business name found in titles, structured data or og:site_name.'],
      { title: 'State your business name in a machine-readable way', body: 'Add your exact business name to your Organization schema and an og:site_name meta tag, and use it consistently in page titles.' });
    const allLinks = done.flatMap((p) => p.facts.links);
    const contactLink = allLinks.some((l) => /contact|get-in-touch|reach-us/i.test(pathOf(l.href)) || /^contact/i.test(l.text || ''));
    const contactSignals = [];
    if (done.some((p) => p.facts.tel)) contactSignals.push('clickable phone link');
    if (done.some((p) => p.facts.mailto)) contactSignals.push('email link');
    if (done.some((p) => p.facts.forms && p.facts.emailInputs)) contactSignals.push('contact form');
    if (idNode?.telephone || idNode?.email) contactSignals.push('contact details in structured data');
    if (done.some((p) => p.facts.hasPhone)) contactSignals.push('phone number in the text');
    add('identity', 'contact', 'Visitors and software can find how to contact you', 3, 'eval', contactSignals.length ? 3 : contactLink ? 2 : 0,
      [contactSignals.length ? `Found: ${contactSignals.join(', ')}.` : contactLink ? 'There’s a link to a contact page, but no phone number, email or form on the pages we analyzed.' : 'No phone number, email address, contact form or contact page found.'],
      { title: 'Make your contact details easy to find', body: 'Show a phone number (as a clickable tel: link), an email address or a contact form on your main pages, typically in the footer, and link to a contact page from your navigation.' });
    const locationFound = Boolean(idNode?.address || idNode?.areaServed || done.some((p) => p.facts.hasAddress));
    if (locationFound) add('identity', 'location', 'Your location or service area is stated', 2, 'eval', 2, [idNode?.address ? 'Address in structured data.' : idNode?.areaServed ? 'Service area in structured data.' : 'A street address appears in the page text.']);
    else add('identity', 'location', 'Your location or service area is stated', 2, 'na', 0, ['We didn’t find an address or service area. Not scored, since it doesn’t apply to every business (for example, online-only companies).'],
      { title: 'State where you work, if it applies', body: 'If you serve customers in specific places, state your city, region or service area in your page text and in your business schema (address or areaServed). People often ask AI tools for businesses “near me” or in a named town.' }, { keepFix: true });
    const aboutRe = /about|our-story|who-we-are|team|company|mission/i;
    const servRe = /service|what-we-do|solutions|products|offerings|pricing|menu|practice-areas|treatments/i;
    const linkOrHeading = (re) => allLinks.some((l) => sameSite(l.href, homeUrl) && (re.test(pathOf(l.href)) || re.test(l.text || ''))) || done.some((p) => re.test(pathOf(p.url)) || p.facts.headings.some((h) => re.test(h.text)));
    const aboutOk = linkOrHeading(aboutRe);
    const servOk = linkOrHeading(servRe);
    add('identity', 'about', 'About and services information is easy to find', 2, 'eval', (aboutOk ? 1 : 0) + (servOk ? 1 : 0),
      [aboutOk ? 'Found an About page or section.' : 'No About page or section found.', servOk ? 'Found a services or products page or section.' : 'No services or products page or section found.'],
      { title: !aboutOk ? 'Add an About page' : 'Describe your services on their own page', body: !aboutOk ? 'Add an About page (or a clearly headed section) explaining who you are, how long you’ve operated and who you serve. AI tools look for that context when describing a business.' : 'Give your services a page (or clearly headed sections) that names each service and explains who it’s for. Specific, plainly written descriptions are easier to match to customer questions.' });
    const profileRe = /(linkedin\.com|facebook\.com|instagram\.com|twitter\.com|x\.com|youtube\.com|tiktok\.com|yelp\.com|bbb\.org|g\.page|maps\.google\.|google\.com\/maps|threads\.net|pinterest\.com|nextdoor\.com|houzz\.com|angi\.com|thumbtack\.com)/i;
    const profiles = [...new Set(allLinks.filter((l) => profileRe.test(l.href)).map((l) => new URL(l.href).hostname.replace(/^www\./, '')))];
    add('identity', 'profiles', 'Links to your official profiles elsewhere', 1, 'eval', profiles.length || idNode?.sameAs ? 1 : 0,
      [profiles.length ? `Links to: ${profiles.slice(0, 6).join(', ')}.` : idNode?.sameAs ? 'Profiles listed in schema sameAs.' : 'No links to social, review or map profiles found.'],
      { title: 'Link to your official profiles', body: 'Link to your Google Business Profile, LinkedIn, Facebook or industry directory listings, and list them in your schema’s sameAs. It helps search systems confirm these profiles all belong to the same business.' });
  }

  // ---------- 8. Performance (basic) ----------
  if (!home) {
    [['ttfb', 1], ['size', 1], ['compress', 1], ['blocking', 1], ['imgsize', 1]].forEach(([id, max]) => add('perf', id, labelFor(id), max, 'unavailable', 0, ['The homepage could not be analyzed.']));
  } else {
    const ms = home.fetch.ms;
    add('perf', 'ttfb', 'The server responds quickly', 1, 'eval', ms < 800 ? 1 : ms < 1800 ? 0.5 : 0, [`The homepage responded in about ${ms} ms in one measurement from our server.`],
      { title: 'Speed up your server response', body: 'Your homepage took a while to start responding. Caching, a CDN or better hosting usually helps. Note that this is a single measurement, so check Google PageSpeed Insights for real-world speed data.' }, { note: 'Single measurement, rounded into bands. Not a Core Web Vitals measurement.' });
    const kb = Math.round(home.fetch.bytes / 1024);
    add('perf', 'size', 'The HTML is a reasonable size', 1, 'eval', kb <= 400 ? 1 : kb <= 1200 ? 0.5 : 0, [`Homepage HTML is about ${kb} KB${home.fetch.truncated ? ' (we stopped reading at our size limit)' : ''}.`],
      { title: 'Trim your page’s HTML', body: 'The homepage’s HTML is unusually large, often from inline data, embedded styles or page-builder markup. Large pages are slower to load and may be cut off by crawlers.' });
    const enc = home.fetch.encoding;
    add('perf', 'compress', 'Text is compressed', 1, 'eval', enc ? 1 : kb < 10 ? 1 : 0, [enc ? `Served with ${enc} compression.` : kb < 10 ? 'The page is small enough that compression barely matters.' : 'The homepage was sent uncompressed.'],
      { title: 'Turn on compression', body: 'Enable gzip or Brotli compression on your server or CDN. It typically shrinks HTML by 70% or more.' });
    const b = home.facts.blockingScripts;
    add('perf', 'blocking', 'Few scripts block the page from showing', 1, 'eval', b <= 2 ? 1 : b <= 5 ? 0.5 : 0, [`${plural(b, 'script')} in the <head> load without async or defer.`],
      { title: 'Defer scripts that block the page', body: 'Several scripts in the page head must finish loading before anything shows. Add async or defer where possible, and remove scripts you no longer use.' });
    if (!home.facts.images) add('perf', 'imgsize', 'Images declare their dimensions', 1, 'na', 0, ['No images on the homepage.']);
    else {
      const ratio = home.facts.imagesNoSize / home.facts.images;
      add('perf', 'imgsize', 'Images declare their dimensions', 1, 'eval', ratio <= 0.2 ? 1 : ratio <= 0.5 ? 0.5 : 0, [`${home.facts.images - home.facts.imagesNoSize} of ${plural(home.facts.images, 'homepage image')} set width and height.`],
        { title: 'Set image width and height', body: 'Give images width and height attributes so the browser reserves space for them and the layout doesn’t jump while loading.' });
    }
  }

  // ---------- 9. Internal linking ----------
  if (!home) {
    [['count', 2], ['broken', 2], ['anchor', 1]].forEach(([id, max]) => add('links', id, labelFor(id), max, 'unavailable', 0, ['The homepage could not be analyzed.']));
  } else {
    const internal = [...new Set(home.facts.links.filter((l) => sameSite(l.href, homeUrl)).map((l) => l.href.replace(/\/$/, '')))].filter((h) => h !== homeUrl.replace(/\/$/, ''));
    const singlePage = internal.length === 0 && (sitemap.kind !== 'ok' || sitemap.count <= 1);
    if (singlePage) add('links', 'count', 'The homepage links to your other pages', 2, 'na', 0, ['This appears to be a single-page website.']);
    else add('links', 'count', 'The homepage links to your other pages', 2, 'eval', internal.length >= 5 ? 2 : internal.length >= 2 ? 1 : 0, [`The homepage links to ${plural(internal.length, 'other page')} on your site with crawlable links.`],
      { title: 'Link to your key pages from the homepage', body: 'Crawlers find pages by following ordinary <a href> links. Link to your main service, about and contact pages from the homepage navigation or body, not only through scripts, buttons or forms.' });
    const lc = state.links;
    // Pages the scan already fetched are scored in "Pages load without errors". Leave them out
    // here so one failing page doesn't cost points twice; this check covers the extra links.
    const pageUrls = new Set(pages.map((p) => p.url));
    const checked = (lc?.checked || []).filter((x) => x.status && ![401, 403, 429].includes(x.status) && !pageUrls.has(x.url));
    if (!lc || !checked.length) add('links', 'broken', 'Links between your pages work', 2, lc ? 'na' : 'unavailable', 0, [lc ? 'No other internal links to check.' : 'Link checking did not run.']);
    else {
      const broken = checked.filter((x) => x.status >= 400);
      add('links', 'broken', 'Links between your pages work', 2, 'eval', 2 * (1 - broken.length / checked.length), broken.length ? broken.slice(0, 6).map((x) => `${shortUrl(x.url)} returned ${x.status}${x.from ? ` (linked from ${shortUrl(x.from)})` : ''}`) : [`All ${plural(checked.length, 'internal link')} we tested work.`],
        { title: 'Fix broken internal links', body: `${plural(broken.length, 'link')} on your site lead${broken.length === 1 ? 's' : ''} to missing pages. Update or remove them, or redirect the old addresses to the right pages.` });
    }
    const allInternal = done.flatMap((p) => p.facts.links.filter((l) => sameSite(l.href, homeUrl)));
    const generic = allInternal.filter((l) => !l.text || /^(click here|here|read more|learn more|more|link|this page|go|details|continue|view|see more|more info)$/i.test(l.text));
    if (!allInternal.length) add('links', 'anchor', 'Link text describes the destination', 1, 'na', 0, ['No internal links found.']);
    else {
      const ratio = generic.length / allInternal.length;
      add('links', 'anchor', 'Link text describes the destination', 1, 'eval', ratio <= 0.1 ? 1 : ratio <= 0.3 ? 0.5 : 0, [`${pct(ratio)} of internal links use empty or generic text like “Learn more”.`],
        { title: 'Use descriptive link text', body: 'Many links say things like “Learn more” or have no text at all (for example, image or icon links without alt text). Text such as “Our roof repair services” tells crawlers and visitors what’s on the other side.' });
    }
  }

  // ---------- 10. Question-and-answer content ----------
  if (!done.length) {
    [['questions', 2], ['answers', 2], ['structure', 1]].forEach(([id, max]) => add('answers', id, labelFor(id), max, 'unavailable', 0, ['No pages could be analyzed.']));
  } else {
    const qs = done.flatMap((p) => p.facts.questions.map((q) => ({ ...q, url: p.url })));
    add('answers', 'questions', 'Content addresses customer questions', 2, 'eval', qs.length >= 3 ? 2 : qs.length ? 1 : 0,
      qs.length ? [`Found ${plural(qs.length, 'question-style heading')}, for example “${qs[0].q}”.`] : ['No headings phrased as questions on the pages we analyzed.'],
      { title: 'Answer common customer questions on your site', body: 'Think about the questions customers ask before hiring you (cost, timing, process, service area) and answer them on your pages, using each question as a heading. Write for people first. This helps AI tools match your pages to real questions, but it doesn’t guarantee they’ll cite you.' });
    if (!qs.length) add('answers', 'answers', 'Answers follow directly after each question', 2, 'na', 0, ['No question headings to check.']);
    else {
      const answered = qs.filter((q) => q.words >= 15);
      add('answers', 'answers', 'Answers follow directly after each question', 2, 'eval', 2 * (answered.length / qs.length), [`${answered.length} of ${plural(qs.length, 'question')} ${qs.length === 1 ? 'is' : 'are'} followed by a written answer of at least 15 words.`, ...qs.filter((q) => q.words < 15).slice(0, 3).map((q) => `No direct answer under “${q.q}” (${shortUrl(q.url)})`)],
        { title: 'Answer each question right under its heading', body: 'Some question headings aren’t followed by a written answer in the HTML (the answer may be missing, very short or loaded by script). Start each answer with a direct one- or two-sentence reply, then add detail.' });
    }
    const structured = done.some((p) => p.facts.lists > 0 || p.facts.tables > 0);
    add('answers', 'structure', 'Lists and tables use proper markup', 1, 'eval', structured ? 1 : 0, [structured ? 'Found HTML lists or tables.' : 'No HTML lists or tables found.'],
      { title: 'Use real lists and tables', body: 'Present steps, features and comparisons as HTML lists (<ul>, <ol>) or tables rather than styled paragraphs or images, so software can read their structure.' });
  }

  return buildReport(state, checks, crawlerTable);
}

function labelFor(id) {
  return ({
    present: 'Structured data is present', valid: 'JSON-LD is valid', identity: 'Your business is described with Organization or LocalBusiness schema', details: 'Business schema includes contact, location and profiles', pages: 'Inner pages have structured data',
    title: 'Every page has a title', titleUnique: 'Titles are unique', desc: 'Every page has a meta description', descUnique: 'Descriptions are unique', canonical: 'Pages declare a canonical URL',
    h1: 'Each page has a main (H1) heading', order: 'Headings follow a logical order', landmarks: 'Pages mark their main content and navigation', lang: 'The page language is declared', alt: 'Images have alternative text',
    name: 'Your business name is clearly stated', contact: 'Visitors and software can find how to contact you', location: 'Your location or service area is stated', about: 'About and services information is easy to find', profiles: 'Links to your official profiles elsewhere',
    ttfb: 'The server responds quickly', size: 'The HTML is a reasonable size', compress: 'Text is compressed', blocking: 'Few scripts block the page from showing', imgsize: 'Images declare their dimensions',
    count: 'The homepage links to your other pages', broken: 'Links between your pages work', anchor: 'Link text describes the destination',
    questions: 'Content addresses customer questions', answers: 'Answers follow directly after each question', structure: 'Lists and tables use proper markup',
  })[id] || id;
}

function buildReport(state, checks, crawlerTable) {
  const evaluated = checks.filter((c) => c.status !== 'unavailable' && c.status !== 'na');
  const applicableMax = checks.filter((c) => c.status !== 'na').reduce((n, c) => n + c.max, 0);
  const evaluatedMax = evaluated.reduce((n, c) => n + c.max, 0);
  const earned = evaluated.reduce((n, c) => n + c.earned, 0);
  const coverage = applicableMax ? evaluatedMax / applicableMax : 0;
  const homeOk = state.pages?.[0]?.status === 'done';
  const pagesDone = (state.pages || []).filter((p) => p.status === 'done').length;

  let withheld = null;
  if (!homeOk) withheld = `We couldn’t analyze your homepage${state.pages?.[0]?.reason ? ` (${state.pages[0].reason})` : ''}, so there isn’t enough information for a fair overall grade.`;
  else if (coverage < 0.7) withheld = `We could only evaluate ${pct(coverage)} of the applicable checks, which isn’t enough for a fair overall grade.`;
  const score = withheld || !evaluatedMax ? null : Math.round((100 * earned) / evaluatedMax);
  const confidence = withheld ? 'Low' : coverage >= 0.9 && (pagesDone >= 3 || (state.pages || []).length <= 2) ? 'High' : 'Moderate';

  const categories = CATEGORIES.map((cat) => {
    const list = checks.filter((c) => c.cat === cat.id);
    const ev = list.filter((c) => c.status !== 'unavailable' && c.status !== 'na');
    const max = ev.reduce((n, c) => n + c.max, 0);
    const got = ev.reduce((n, c) => n + c.earned, 0);
    const ratio = max ? got / max : null;
    return {
      id: cat.id, name: cat.name, weight: cat.max, why: cat.why,
      earned: r1(got), evaluatedMax: r1(max), ratio, level: ratio === null ? 'none' : ratio >= 0.8 ? 'good' : ratio >= 0.5 ? 'fair' : 'poor',
      checks: list.map(({ cat: _c, fix, critical, ...c }) => ({ ...c, recoverable: c.status === 'pass' || c.status === 'unavailable' || c.status === 'na' ? 0 : r1(c.max - c.earned) })),
    };
  });

  const counts = { pass: 0, warn: 0, fail: 0, unavailable: 0, na: 0 };
  checks.forEach((c) => { counts[c.status]++; });

  // Points are reported on the 100-point scale of this assessment.
  const scale = !withheld && evaluatedMax ? 100 / evaluatedMax : 1;
  const merged = [];
  const byGroup = new Map();
  checks
    .filter((c) => c.fix && (c.status === 'fail' || c.status === 'warn' || (c.status === 'na' && c.fix)))
    .forEach((c) => {
      const lost = c.status === 'na' ? 0 : c.max - c.earned;
      // Checks that share a fix group (one cause, several checks) become one recommendation
      // carrying all the points they lost. It keeps the first check's text and evidence.
      const prev = c.fix.group && byGroup.get(c.fix.group);
      if (prev) { prev.lost += lost; prev.critical = prev.critical || c.critical; return; }
      const r = { cat: c.cat, lost, critical: c.critical, title: c.fix.title, body: c.fix.body, category: CATEGORIES.find((x) => x.id === c.cat).name, check: c.label, evidence: c.evidence.slice(0, 4), optional: c.status === 'na', order: merged.length };
      if (c.fix.group) byGroup.set(c.fix.group, r);
      merged.push(r);
    });
  const recs = merged
    .map(({ cat, lost, critical, ...r }) => {
      const points = r1(lost * scale);
      let priority = critical || points >= 3 ? 'high' : points >= 1.5 ? 'medium' : 'low';
      if (cat === 'answers' && priority === 'high') priority = 'medium';
      return { priority, points, ...r };
    })
    .sort((a, b) => ['high', 'medium', 'low'].indexOf(a.priority) - ['high', 'medium', 'low'].indexOf(b.priority) || b.points - a.points || a.order - b.order)
    .map(({ order, ...r }) => r);

  // Per-check points are rounded, so cap the total at what the score can actually gain.
  const recoverable = r1(Math.min(recs.reduce((n, r) => n + r.points, 0), score === null ? Infinity : 100 - score));
  const highPoints = r1(recs.filter((r) => r.priority === 'high').reduce((n, r) => n + r.points, 0));
  const limitations = [];
  const skipped = (state.pages || []).filter((p) => p.status === 'skipped');
  if (skipped.length) limitations.push(`${plural(skipped.length, 'page')} ${skipped.length === 1 ? 'was' : 'were'} not analyzed because your robots.txt asks crawlers like ours not to visit ${skipped.length === 1 ? 'it' : 'them'}.`);
  const failed = (state.pages || []).filter((p) => p.status === 'error');
  if (failed.length) limitations.push(`${plural(failed.length, 'page')} couldn’t be retrieved (${[...new Set(failed.map((p) => p.reason))].join(', ')}).`);
  if (!state.site?.challenge && (state.pages || []).some((p) => [401, 402, 403, 429].includes(p.fetch?.status))) limitations.push('Your server refused some requests from our tester (access denied or rate limited). Search crawlers may be treated differently, so those pages were left out rather than marked as errors.');
  if (state.site?.challenge) limitations.push('A firewall or bot-protection service challenged our tester. AI crawlers may be challenged the same way. Check that your security settings allow verified search crawlers.');
  if ((state.pages || []).some((p) => p.fetch?.truncated)) limitations.push('At least one page was larger than our 2 MB reading limit, so only its first 2 MB was analyzed.');
  limitations.push('We read the HTML your server sends, as most AI crawlers do. We don’t run JavaScript, so content added by scripts isn’t counted.');
  limitations.push('We can’t see settings inside Google Search Console or Bing Webmaster Tools, such as whether your site is verified or excluded from AI features.');

  return {
    version: 1,
    url: state.input,
    finalUrl: state.site?.homeUrl || state.start,
    analyzedAt: state.finishedAt || Date.now(),
    pagesAnalyzed: pagesDone,
    pagesPlanned: (state.pages || []).length,
    pages: (state.pages || []).map((p) => ({ url: p.url, status: p.status, reason: p.reason || null, httpStatus: p.fetch?.status ?? null })),
    score, grade: score === null ? null : gradeFor(score), withheld,
    coverage: Math.round(coverage * 100), confidence,
    earned: r1(earned), evaluatedMax: r1(evaluatedMax),
    counts, categories, recommendations: recs, recoverable, highPoints,
    crawlers: crawlerTable.map(({ token, owner, product, kind, allowed }) => ({ token, owner, product, kind, allowed })),
    robotsStatus: state.site?.robots?.kind || 'unavailable',
    limitations,
    summary: summarize(score, withheld, categories, recs),
  };
}

function summarize(score, withheld, categories, recs) {
  if (withheld) return 'Here is everything we could verify. Crawler access and any other findings below still apply.';
  const lower = (n) => (/^AI /.test(n) ? n : n.charAt(0).toLowerCase() + n.slice(1));
  const strong = categories.filter((c) => c.level === 'good').map((c) => lower(c.name));
  const weak = categories.filter((c) => c.level === 'poor').map((c) => lower(c.name));
  const highs = recs.filter((r) => r.priority === 'high').length;
  let s;
  if (score >= 85) s = 'Your website has a strong foundation for AI search.';
  else if (score >= 70) s = 'Your website covers many of the basics for AI search, with clear room to improve.';
  else if (score >= 50) s = 'Your website has some of the basics in place, but several gaps make it harder for AI search tools to read and understand.';
  else s = 'Your website has significant gaps that make it hard for AI search tools to read and understand.';
  if (strong.length) s += ` Strongest areas: ${strong.slice(0, 3).join(', ')}.`;
  if (weak.length) s += ` Needs the most work: ${weak.slice(0, 3).join(', ')}.`;
  if (highs) s += ` We found ${highs} high-priority ${highs === 1 ? 'issue' : 'issues'} worth fixing first.`;
  return s;
}
