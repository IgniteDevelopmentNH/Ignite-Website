// Reads one fetched HTML page with Cloudflare's streaming HTMLRewriter and returns a compact,
// plain object of facts for scoring. Nothing from the page is executed: scripts are only
// counted, and JSON-LD is read as text and parsed with JSON.parse.
//
// Version 2 splits the page into text blocks (paragraphs, list items, headings, cells...) and
// tags each with its context:
//   m  main content (<main>, [role=main], <article>)
//   c  other content outside menus and page chrome
//   x  chrome: <nav>, <aside>, the site <header>/<footer>, ARIA banner/contentinfo/navigation/
//      complementary/search regions, cookie and consent banners, sidebars, breadcrumbs
//   h  hidden: [hidden], aria-hidden="true", inline display:none / visibility:hidden
// Each block carries a fingerprint (hash of its normalized text), so score.js can drop text that
// repeats across pages (site-wide menus, footers, calls to action) before judging content.
// Contact details are still collected from all visible text, chrome included.

const SKIP = new Set(['script', 'style', 'noscript', 'template', 'svg', 'textarea', 'select', 'iframe', 'object', 'canvas']);
const BLOCKS = new Set(['p', 'div', 'li', 'section', 'article', 'aside', 'header', 'footer', 'nav', 'main', 'ul', 'ol', 'dl', 'table', 'tr', 'td', 'th', 'br', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'dd', 'dt', 'blockquote', 'figure', 'figcaption', 'form', 'details', 'summary', 'address', 'pre', 'hr', 'button', 'label', 'caption']);
const QUESTION_START = /^(how|what|why|when|where|who|which|can|could|do|does|did|is|are|should|will|would|may|whats|what's|how's)\b/i;
const STATEMENT_HEADING = /^(what (to expect|we do|we offer|our clients say|people are saying|makes us different)|how (it works|we work|we help|to reach us)|who we (are|serve)|why (choose|us|work with))\b/i;
const CHROME_ROLES =new Set(['navigation', 'banner', 'contentinfo', 'complementary', 'search']);
const CHROME_TOKEN = /(^|[_-])(cookie|consent|gdpr|ccpa|onetrust|cookiebot|cc-window|sidebar|breadcrumbs?|skip-link|announcement-bar)([_-]|$)/i;
// Layout-state classes such as "no-sidebar", "has-sidebar" or "right-sidebar" (often on <body>) describe the page, not chrome.
const LAYOUT_STATE = /^(no|has|with|without|left|right|both|show|hide|is|enable|disable|sticky|full|one|two|three)[-_]/i;
const NEVER_CHROME = new Set(['html', 'body', 'main', 'article']);
const chromeClass = (tag, cls) => !NEVER_CHROME.has(tag) && cls.split(/\s+/).some((t) => t && CHROME_TOKEN.test(t) && !LAYOUT_STATE.test(t));
const TESTIMONIAL_CLASS = /testimonial|review|quote/i;
const HIDDEN_STYLE = /display\s*:\s*none|visibility\s*:\s*hidden/i;
const MAX_TEXT = 120_000;
const MAX_LINKS = 400;
const MAX_BLOCKS = 320;
const MAX_JSONLD = 12;
const MAX_JSONLD_BYTES = 120_000;

// Block flags (bitmask). Topic flags feed the answer checks; the rest feed depth and credibility.
export const F = {
  PRICE: 1, PROCESS: 2, TIMELINE: 4, AREA: 8, REQUIRE: 16, POLICY: 32, OPTIONS: 64,
  AUDIENCE: 128, CRED: 256, WORK: 512, TESTIMONIAL: 1024, PERSON: 2048, HISTORY: 4096,
  MARKET: 8192, LOCAL: 16384,
};
const FLAG_RES = [
  [F.PRICE, /\b(price[sd]?|pricing|costs?|fees?|rates|quotes?|estimates?|budget|financing|affordable|how much)\b|\$\s?\d/i],
  [F.PROCESS, /\b(our process|the process|how it works|what to expect|step \d|steps? (one|two|1|2)|step-by-step|consultation|we start (by|with)|walk you through|initial (visit|meeting|assessment|call)|getting started)\b/i],
  [F.TIMELINE, /\b(how long|timeline|time ?frame|turnaround|same[- ]day|next[- ]day|within \d+ (hours?|days?|weeks?|business days)|\d+\s?(-|to|–)\s?\d+ (hours|days|weeks|months)|takes? (about |around |approximately )?\d+)/i],
  [F.AREA, /\b(service areas?|areas we serve|we serve|serving|servicing|locations we serve|within \d+ miles|count(y|ies))\b/i],
  [F.REQUIRE, /\b(requirements?|eligib(le|ility)|qualif(y|ies)|what (you'?ll |you will )?need|what to bring|documents? (needed|required)|prepare for|preparation|before your (appointment|visit|consultation))\b/i],
  [F.POLICY, /\b(warrant(y|ies)|guarantee[ds]?|insured|insurance|cancellation|refunds?|return policy|bonded)\b/i],
  [F.OPTIONS, /\b(compare|comparison|versus|vs\.?|options|packages|plans|tiers|which (one|option|plan) is right|difference between|alternatives)\b/i],
  [F.AUDIENCE, /\b(we (serve|work with|help|partner with)|for (homeowners|home ?owners|businesses|small businesses|families|individuals|companies|nonprofits|non-profits|contractors|landlords|property managers|retirees|startups|seniors|professionals|organizations)|our clients|industries|who we (serve|help|work with)|ideal for|designed for)\b/i],
  [F.CRED, /\b(licensed|licen[cs]e (#|no\.?|number)|certified|certifications?|accredited|accreditation|member of|members? of the|association|board[- ]certified|CPA|CFP|CFA|Esq\.?|J\.?D\.?|NATE|bonded|award[- ]winning|awards?|bar admissions?|admitted to)\b/],
  [F.WORK, /\b(case stud(y|ies)|portfolio|our (recent )?(work|projects)|recent projects|project (gallery|showcase)|before (and|&) after|client results|success stor(y|ies))\b/i],
  [F.HISTORY, /\b(since|founded( in)?|established( in)?|est\.?)\s+(18|19|20)\d{2}\b|\b\d{1,3}\+? years (of experience|in business|of service)|family[- ]owned/i],
  [F.MARKET, /\b(nationwide|across the (country|u\.?s\.?|united states|world|globe)|worldwide|around the world|in all 50 states|customers in \d+ countries|ship(s|ping)? (nationwide|worldwide|to all 50 states|internationally)|online[- ]only|100% online|fully online|fully remote|(serv(e|ing)|clients|customers) (across|throughout) (the )?(u\.?s\.?|united states|north america|europe|country))\b/i],
  [F.LOCAL, /\b(near you|near me|locally[- ]owned|local(ly)? (owned|operated|business|company|team)|in your area|on-site|in-home|house calls|service calls?|our (local )?technicians|showroom|visit (us|our (office|store|shop|showroom)))\b/i],
];
const PERSON_RE = /\b[A-Z][a-z]+(?: [A-Z]\.)? [A-Z][a-z]+(?:-[A-Z][a-z]+)?\s*(?:,|–|—|-|\||\(|\bis\b|\bour\b)?\s*(?:the )?(Owner|Founder|Co-Founder|President|CEO|COO|CFO|Principal|Partner|Managing Partner|Attorney|Lawyer|CPA|CFP|Director|Manager|Esq\.?|Master Plumber|Master Electrician|Vice President|Associate|Advisor|Adviser)\b|\b(Owner|Founder|President|CEO|Principal|Managing Partner)\s*[:,–—-]?\s*[A-Z][a-z]+ [A-Z][a-z]+/;
const GENERIC_RE = /\b(best[- ]in[- ]class|world[- ]class|one[- ]stop[- ]shop|top[- ]notch|second to none|quality (service|work(manship)?)|customer satisfaction|we are (committed|dedicated) to|look no further|your (trusted|go-to)|exceed(s|ing)? (your )?expectations|state[- ]of[- ]the[- ]art|cutting[- ]edge|unparalleled|premier|we pride ourselves|lorem ipsum|dolor sit amet|peace of mind|hassle[- ]free|unmatched|industry[- ]leading|tailored solutions|solutions that work|passionate about)\b/gi;
const SPECIFIC_RE = /\$\s?\d[\d,]*(\.\d+)?|\b\d[\d,.]*\s?(%|percent|years?|yrs|months?|weeks?|days?|hours?|hrs|minutes|sq\.? ?ft|square feet|feet|ft|inches|lbs|pounds|miles|acres?|gallons?|btu|seer2?|kw|kwh|tons?|people|clients|customers|projects|homes|locations|employees|states|countries)\b|\b(18|19|20)\d{2}\b/gi;
const STOP_CAPS = new Set(['I', 'We', 'Our', 'You', 'Your', 'The', 'A', 'An', 'And', 'Or', 'Of', 'In', 'On', 'At', 'To', 'For', 'With', 'Is', 'Are', 'It', 'This', 'That', 'These', 'Those', 'If', 'As', 'By', 'From', 'Get', 'Call', 'Contact', 'Learn', 'Read', 'More', 'Click', 'Here', 'Home', 'About', 'Services', 'Us', 'Free', 'New', 'All', 'Every', 'Each', 'Why', 'How', 'What', 'When', 'Where', 'Who']);
const PHONE_RE = /(?:\+\d{1,3}[\s.-]?)?(?:\(\d{2,4}\)|\b\d{2,4})[\s.-]\d{3,4}[\s.-]\d{3,4}\b/g;
const EMAIL_RE = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,24}\b/gi;
const STATES = 'AL|AK|AZ|AR|CA|CO|CT|DE|DC|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY|Alabama|Alaska|Arizona|Arkansas|California|Colorado|Connecticut|Delaware|Florida|Georgia|Hawaii|Idaho|Illinois|Indiana|Iowa|Kansas|Kentucky|Louisiana|Maine|Maryland|Massachusetts|Michigan|Minnesota|Mississippi|Missouri|Montana|Nebraska|Nevada|New Hampshire|New Jersey|New Mexico|New York|North Carolina|North Dakota|Ohio|Oklahoma|Oregon|Pennsylvania|Rhode Island|South Carolina|South Dakota|Tennessee|Texas|Utah|Vermont|Virginia|Washington|West Virginia|Wisconsin|Wyoming|ON|QC|BC|AB|MB|SK|NS|NB|NL|PE|Ontario|Quebec|British Columbia|Alberta';
const CITY_STATE_RE = new RegExp(`\\b([A-Z][a-z]+(?:[ -][A-Z][a-z]+){0,2}),\\s+(${STATES})\\b`, 'g');
const STREET_RE = /\b\d{1,6}\s+[A-Za-z0-9.' ]{2,40}\s(Street|St|Avenue|Ave|Road|Rd|Boulevard|Blvd|Drive|Dr|Lane|Ln|Way|Court|Ct|Place|Pl|Highway|Hwy|Parkway|Pkwy|Square|Sq|Route|Rte|Turnpike|Tpke)\b\.?/i;
const POSTAL_RE = new RegExp(`\\b(${STATES})\\s+\\d{5}(-\\d{4})?\\b|\\b[A-Z]\\d[A-Z] ?\\d[A-Z]\\d\\b|\\b[A-Z]{1,2}\\d[A-Z\\d]? ?\\d[A-Z]{2}\\b`);
const SERVING_RE = /\b(?:proudly )?(?:serving|servicing|service areas? (?:include|includes|:)|areas we serve(?: include)?:?|we serve)\s+((?:[A-Z][\w.'-]*(?:\s[A-Z][\w.'-]*){0,2}(?:,\s*|\s+and\s+|\s*&\s*|\s*\/\s*)?){1,30})/g;

export const fnv = (s) => {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
};
const squash = (s) => String(s || '').replace(/\s+/g, ' ').trim();
const cut = (s, n) => { const t = squash(s); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
const normText = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
const wordsOf = (s) => (s ? s.split(' ').filter((w) => /[\p{L}\p{N}]/u.test(w)) : []);
// Void elements never have an end tag; registering an end-tag handler on one throws.
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr', 'keygen', 'frame', 'basefont', 'bgsound', 'command', 'image', 'menuitem']);
const endable = (el) => !el.selfClosing && el.canHaveContent !== false && !VOID.has(el.tagName);

function specifics(text, words) {
  const nums = (text.match(SPECIFIC_RE) || []).length;
  let caps = 0;
  const toks = text.split(/\s+/);
  for (let i = 1; i < toks.length; i++) {
    const t = toks[i].replace(/[^\p{L}]/gu, '');
    if (t.length > 1 && /^\p{Lu}\p{Ll}/u.test(t) && !/[.!?:]$/.test(toks[i - 1]) && !STOP_CAPS.has(t)) caps++;
  }
  return nums + Math.min(caps, Math.ceil(words / 4));
}

export async function extractPage(html, pageUrl) {
  const base = new URL(pageUrl);
  const f = {
    title: null, titleCount: 0, description: null, canonical: null, canonicalCount: 0,
    lang: null, metaRobots: [], ogSiteName: null, ogTitle: null, generator: null, authorMeta: null,
    headings: [], h1Count: 0, landmarks: { main: 0, nav: 0, header: 0, footer: 0, article: 0 },
    images: 0, imagesDecorative: 0, imagesNoAlt: 0, imagesBadAlt: 0, imagesNoSize: 0, logoAlt: null,
    blockingScripts: 0, scripts: 0,
    links: [], linkCount: 0, telNumbers: [], emails: [], forms: 0, emailInputs: 0,
    microdataTypes: [], rdfaTypes: 0,
    appRoot: null, noscriptJsNotice: false, bodyHidden: false,
    contentLists: 0, contentTables: 0, contentDl: 0, testimonialsAttributed: 0,
    blocks: [],
  };

  // Context counters. One end-tag callback per element (HTMLRewriter keeps only one), which
  // undoes everything that element's start tag changed.
  let skip = 0, hidden = 0, chrome = 0, main = 0, nav = 0, testimonial = 0;
  let seenBody = false;
  let inTitle = false, titleText = '';
  let jsonld = null, noscript = null;
  const jsonldRaw = [];
  let jsonldBytes = 0;
  let anchor = null;
  const lists = [];
  const tables = [];
  const testimonialBoxes = [];
  const blockStack = [];
  const text = [];
  let textLen = 0;
  let cur = null; // block being collected: { t, k, c }

  const ctxCode = () => (hidden ? 'h' : chrome ? 'x' : main ? 'm' : 'c');
  const flush = () => {
    if (!cur) return;
    const b = cur;
    cur = null;
    const raw = squash(b.t);
    if (!raw) return;
    const words = wordsOf(raw).length;
    const isHeading = /^h[1-6]$/.test(b.k);
    if (!words && !isHeading) return;
    if (b.c !== 'h') {
      // Lists and tables in content count toward the formats check.
      const list = lists[lists.length - 1];
      if (b.k === 'li' && list) { list.items++; list.words += words; }
      const box = testimonialBoxes[testimonialBoxes.length - 1];
      if (box) {
        if (words >= 8) box.quotes++;
        else if (/^[—–-]?\s*[A-Z][a-z]+(?:\s[A-Z][a-z.]*){0,3}\s*(?:,|$)/.test(raw) && words <= 6) box.named = true;
      }
    }
    if (f.blocks.length >= MAX_BLOCKS) return;
    let flags = 0;
    for (const [bit, re] of FLAG_RES) if (re.test(raw)) flags |= bit;
    if (PERSON_RE.test(raw)) flags |= F.PERSON;
    if (b.inTestimonial || b.k === 'blockquote') flags |= F.TESTIMONIAL;
    const g = (raw.match(GENERIC_RE) || []).length;
    const block = { h: fnv(normText(raw)), w: words, c: b.c, k: b.k, s: specifics(raw, words), g, f: flags };
    if (isHeading) {
      block.l = Number(b.k[1]);
      block.t = cut(raw, 160);
      // A question: ends in “?”, or opens with a question word and runs 4+ words without being
      // a stock section label such as “What to expect” or “How it works”.
      const q = raw.endsWith('?') || (QUESTION_START.test(raw) && words >= 4 && !STATEMENT_HEADING.test(raw));
      if (q) block.q = 1;
      if (f.headings.length < 80) f.headings.push({ level: block.l, text: block.t, c: b.c });
    } else if (words >= 3) {
      // A short lead-in for “dangling reference” detection.
      block.a = raw.split(' ')[0].replace(/[^\p{L}]/gu, '').toLowerCase().slice(0, 12);
    }
    if (!isHeading && words >= 8 && (b.c === 'm' || b.c === 'c')) block.m = miniSketch(raw);
    f.blocks.push(block);
  };
  const startBlock = (tag) => { flush(); blockStack.push(tag); };
  const endBlock = () => { flush(); blockStack.pop(); };
  const push = (s) => {
    if (textLen >= MAX_TEXT) return;
    text.push(s);
    textLen += s.length;
  };
  const resolve = (href) => { try { return new URL(href, base); } catch { return null; } };

  const element = (el) => {
    const tag = el.tagName;
    const closers = [];
    const attr = (n) => el.getAttribute(n);

    if (tag === 'html') { f.lang = attr('lang'); return; }
    if (tag === 'body') { seenBody = true; }
    if (tag === 'base') { const u = resolve(attr('href') || ''); if (u) base.href = u.href; return; }
    if (tag === 'meta') {
      const name = (attr('name') || '').toLowerCase();
      const prop = (attr('property') || '').toLowerCase();
      const content = attr('content');
      if (content === null) return;
      if (name === 'description') { if (f.description === null) f.description = cut(content, 400); }
      else if (['robots', 'googlebot', 'bingbot'].includes(name)) f.metaRobots.push({ name, content: cut(content, 200).toLowerCase() });
      else if (name === 'generator') f.generator = cut(content, 80);
      else if (name === 'author') f.authorMeta = cut(content, 120);
      else if (prop === 'og:site_name') f.ogSiteName = cut(content, 120);
      else if (prop === 'og:title') f.ogTitle = cut(content, 200);
      else if (prop === 'article:author') f.authorMeta = f.authorMeta || cut(content, 120);
      return;
    }
    if (tag === 'link') {
      const rel = (attr('rel') || '').toLowerCase().split(/\s+/);
      if (rel.includes('canonical')) {
        f.canonicalCount++;
        if (f.canonical === null) { const u = resolve(attr('href') || ''); f.canonical = u ? u.href : cut(attr('href'), 300); }
      }
      return;
    }
    if (tag === 'title') {
      if (skip) return;
      f.titleCount++;
      if (!endable(el)) return;
      inTitle = true;
      titleText = '';
      el.onEndTag(() => { inTitle = false; if (f.title === null) f.title = cut(titleText, 300); });
      return;
    }

    // Elements whose text we never read (scripts and similar), with JSON-LD and <noscript> capture.
    if (SKIP.has(tag)) {
      if (tag === 'script') {
        const type = (attr('type') || '').toLowerCase().trim();
        if (!type || /(java|ecma)script|module/.test(type)) {
          f.scripts++;
          if (!seenBody && el.hasAttribute('src') && !el.hasAttribute('async') && !el.hasAttribute('defer') && type !== 'module') f.blockingScripts++;
        }
        if (type === 'application/ld+json' && jsonldRaw.length < MAX_JSONLD) jsonld = { raw: '' };
      }
      if (tag === 'noscript') noscript = { t: '' };
      if (!endable(el)) { jsonld = null; noscript = null; return; }
      skip++;
      el.onEndTag(() => {
        skip = Math.max(0, skip - 1);
        if (tag === 'script' && jsonld) {
          if (jsonldBytes < MAX_JSONLD_BYTES) { jsonldRaw.push(jsonld.raw.slice(0, MAX_JSONLD_BYTES)); jsonldBytes += jsonld.raw.length; }
          jsonld = null;
        }
        if (tag === 'noscript' && noscript) {
          if (/enable javascript|javascript (is )?(required|disabled)|need(s)? javascript|turn on javascript/i.test(noscript.t)) f.noscriptJsNotice = true;
          noscript = null;
        }
      });
      return;
    }

    if (tag === 'img') {
      const decorative = attr('role') === 'presentation' || attr('aria-hidden') === 'true';
      const alt = attr('alt');
      f.images++;
      if (decorative) f.imagesDecorative++;
      else if (alt === null) f.imagesNoAlt++;
      else if (alt.trim() && (/\.(jpe?g|png|gif|webp|svg|avif|bmp)$/i.test(alt.trim()) || /^(img|dsc|image|photo|pic|screenshot|untitled)[-_ ]?\d*$/i.test(alt.trim()) || /^(image|photo|picture|logo|icon|banner|graphic|img)$/i.test(alt.trim()))) f.imagesBadAlt++;
      if (!el.hasAttribute('width') || !el.hasAttribute('height')) f.imagesNoSize++;
      if (alt && /logo/i.test((attr('class') || '') + (attr('src') || '') + (attr('id') || '')) && !f.logoAlt) f.logoAlt = cut(alt, 120);
      if (anchor && alt) anchor.t += ` ${alt}`;
      return;
    }
    if (tag === 'input') { if ((attr('type') || '').toLowerCase() === 'email') f.emailInputs++; return; }
    if (tag === 'form') f.forms++;
    if (el.hasAttribute('itemtype') && f.microdataTypes.length < 20) f.microdataTypes.push(cut(attr('itemtype'), 120));
    if (el.hasAttribute('typeof')) f.rdfaTypes++;
    const id = attr('id') || '';
    if (!f.appRoot && (['root', 'app', '__next', '__nuxt', '___gatsby', 'svelte'].includes(id) || tag === 'app-root' || el.hasAttribute('ng-version') || el.hasAttribute('data-reactroot'))) f.appRoot = id ? `#${id}` : tag;

    const isEndable = endable(el);
    if (!isEndable) { if (tag === 'br' || tag === 'hr') flush(); return; }

    // Context changes.
    const role = (attr('role') || '').toLowerCase();
    const cls = `${attr('class') || ''} ${id}`;
    // An inline display:none on <html> or <body> is a load-flash guard that scripts remove; the content is still in the HTML.
    const rootTag = tag === 'html' || tag === 'body';
    if (rootTag && HIDDEN_STYLE.test(attr('style') || '')) f.bodyHidden = true;
    const isHidden = el.hasAttribute('hidden') || attr('aria-hidden') === 'true' || (!rootTag && HIDDEN_STYLE.test(attr('style') || ''));
    const isMain = tag === 'main' || tag === 'article' || role === 'main';
    const isChrome = tag === 'nav' || tag === 'aside' || CHROME_ROLES.has(role) || ((tag === 'header' || tag === 'footer') && !main) || chromeClass(tag, cls);
    const isNav = tag === 'nav' || role === 'navigation' || (tag === 'header' && !main);
    if (tag === 'main' || role === 'main') f.landmarks.main++;
    if (tag === 'article') f.landmarks.article++;
    if (tag === 'nav' || role === 'navigation') f.landmarks.nav++;
    if (tag === 'header') f.landmarks.header++;
    if (tag === 'footer') f.landmarks.footer++;
    if (isHidden) { hidden++; closers.push(() => { hidden--; }); }
    if (isMain) { main++; closers.push(() => { main--; }); }
    if (isChrome) { chrome++; closers.push(() => { chrome--; }); }
    if (isNav) { nav++; closers.push(() => { nav--; }); }
    if (tag === 'blockquote' || (TESTIMONIAL_CLASS.test(cls) && /^(div|section|article|li|figure|blockquote)$/.test(tag))) {
      testimonial++;
      const box = { quotes: 0, named: false };
      testimonialBoxes.push(box);
      closers.push(() => { testimonial--; testimonialBoxes.pop(); if (box.quotes && box.named) f.testimonialsAttributed++; });
    }
    if ((tag === 'ul' || tag === 'ol') && !chrome && !hidden) {
      const list = { items: 0, words: 0 };
      lists.push(list);
      closers.push(() => { lists.pop(); if (list.items >= 3 && list.words / list.items >= 3) f.contentLists++; });
    }
    if (tag === 'table' && !chrome && !hidden) {
      const t = { rows: 0 };
      tables.push(t);
      closers.push(() => { tables.pop(); if (t.rows >= 2) f.contentTables++; });
    }
    if (tag === 'tr' && tables.length) tables[tables.length - 1].rows++;
    if (tag === 'dl' && !chrome && !hidden) f.contentDl++;
    if (/^h[1-6]$/.test(tag) && tag === 'h1') f.h1Count++;

    if (tag === 'a' && el.hasAttribute('href')) {
      const href = (attr('href') || '').trim();
      if (/^tel:/i.test(href)) { const d = href.replace(/\D/g, ''); if (d.length >= 7 && f.telNumbers.length < 8 && !f.telNumbers.includes(d)) f.telNumbers.push(d); }
      if (/^mailto:/i.test(href)) { const e = href.slice(7).split('?')[0].toLowerCase(); if (e && f.emails.length < 8 && !f.emails.includes(e)) f.emails.push(e); }
      if (href && !href.startsWith('#') && !/^(javascript|tel|mailto|sms|data):/i.test(href)) {
        const u = resolve(href);
        if (u && /^https?:$/.test(u.protocol)) {
          f.linkCount++;
          if (f.links.length < MAX_LINKS) {
            u.hash = '';
            const record = { href: u.href, nav: nav > 0, x: chrome > 0 ? 1 : 0, t: '', label: attr('aria-label') || attr('title') || '' };
            f.links.push(record);
            anchor = record;
            closers.push(() => { if (anchor === record) anchor = null; });
          }
        }
      }
    }

    if (BLOCKS.has(tag)) {
      startBlock(tag);
      closers.push(endBlock);
    }
    if (closers.length) el.onEndTag(() => { for (let i = closers.length - 1; i >= 0; i--) closers[i](); });
  };

  const rewriter = new HTMLRewriter()
    .on('*', { element })
    .onDocument({
      text(chunk) {
        const s = chunk.text;
        if (jsonld) { jsonld.raw += s; return; }
        if (noscript) noscript.t += s;
        if (inTitle) { titleText += s; return; }
        if (skip || hidden) return;
        if (anchor && anchor.t.length < 300) anchor.t += s;
        push(s);
        if (chunk.lastInTextNode) push(' ');
        if (!s.trim() && !cur) return;
        if (!cur) cur = { t: '', k: blockStack[blockStack.length - 1] || 'body', c: ctxCode(), inTestimonial: testimonial > 0 };
        if (cur.t.length < 4000) cur.t += s;
        if (chunk.lastInTextNode) cur.t += ' ';
      },
    });

  await rewriter.transform(new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8' } })).arrayBuffer();
  flush();

  for (const l of f.links) { l.text = cut(l.t || l.label, 100); delete l.t; delete l.label; }
  const body = squash(text.join(''));
  f.words = body ? wordsOf(body).length : 0;
  f.textSample = cut(body, 280);

  // Contact and location facts come from all visible text, chrome included.
  const phones = new Set(f.telNumbers.map((d) => d.slice(-10)));
  for (const m of body.matchAll(PHONE_RE)) {
    const d = m[0].replace(/\D/g, '');
    if (d.length >= 10 && d.length <= 15 && !/^(\d)\1+$/.test(d)) phones.add(d.slice(-10));
    if (phones.size >= 8) break;
  }
  f.phones = [...phones];
  for (const m of body.matchAll(EMAIL_RE)) {
    const e = m[0].toLowerCase();
    if (!/\.(png|jpe?g|gif|webp|svg)$/.test(e) && f.emails.length < 8 && !f.emails.includes(e)) f.emails.push(e);
  }
  f.streetAddress = STREET_RE.test(body);
  f.hasAddress = f.streetAddress || POSTAL_RE.test(body);
  const places = new Set();
  for (const m of body.matchAll(CITY_STATE_RE)) { places.add(`${m[1]}, ${m[2]}`); if (places.size >= 20) break; }
  f.cityStates = [...places];
  let servedPlaces = 0;
  for (const m of body.matchAll(SERVING_RE)) {
    const n = m[1].split(/,\s*|\s+and\s+|\s*&\s*|\s*\/\s*/).filter((x) => /^[A-Z]/.test(x.trim())).length;
    servedPlaces = Math.max(servedPlaces, n);
  }
  f.servedPlaces = servedPlaces;
  f.schema = summarizeJsonLd(jsonldRaw);
  // Does each structured-data entity match what visitors can see on this page? (Google requires
  // markup to represent visible content.) Checked here because the page text isn't kept.
  if (f.schema.entities.length) {
    const visible = ` ${normText(`${body} ${f.title || ''} ${f.ogSiteName || ''} ${f.logoAlt || ''}`)} `;
    for (const e of f.schema.entities) {
      const name = e.name ? coreName(e.name) : '';
      const locality = e.address?.locality ? normText(e.address.locality) : '';
      const digits = e.telephone ? e.telephone.replace(/\D/g, '').slice(-10) : '';
      e.vis = {
        name: name ? visible.includes(` ${name} `) : null,
        locality: locality ? visible.includes(` ${locality} `) : null,
        phone: digits.length >= 7 ? f.phones.some((p) => p.endsWith(digits) || digits.endsWith(p)) : null,
      };
    }
  }
  return f;
}

// A business name without legal suffixes or punctuation, for matching.
export function coreName(name) {
  return normText(String(name)).replace(/\b(llc|l l c|inc|incorporated|co|corp|corporation|company|ltd|limited|pllc|pc|p c|llp|lp|group|the)\b/g, ' ').replace(/\s+/g, ' ').trim();
}

// The 4 smallest hashes of a block's 5-word shingles. score.js unions these over a page's
// non-repeated content blocks and keeps the 64 smallest as the page's similarity sketch.
// Capitalized words (other than a sentence's first) and numbers are masked first, so two pages
// with the same text and a town, name or number swapped produce the same shingles.
function miniSketch(raw) {
  const masked = raw.split(/\s+/).map((t, i, a) => {
    if (/\d/.test(t)) return '0';
    if (i > 0 && /^\p{Lu}/u.test(t) && !/[.!?]$/.test(a[i - 1])) return 'X';
    return t;
  }).join(' ');
  const toks = normText(masked).split(' ');
  const hs = [];
  for (let i = 0; i + 5 <= toks.length && i < 400; i++) hs.push(fnv(toks.slice(i, i + 5).join(' ')));
  if (!hs.length) hs.push(fnv(toks.join(" ")));
  return [...new Set(hs)].sort((a, b) => a - b).slice(0, 4);
}

// ---------- JSON-LD ----------

const IDENTITY_TYPES = /^(Organization|LocalBusiness|Corporation|ProfessionalService|NGO|EducationalOrganization|MedicalOrganization|GovernmentOrganization|SportsOrganization|NewsMediaOrganization|OnlineBusiness|OnlineStore|Store|Restaurant|FoodEstablishment|LegalService|Attorney|Dentist|Physician|MedicalClinic|MedicalBusiness|HomeAndConstructionBusiness|Plumber|Electrician|HVACBusiness|RoofingContractor|GeneralContractor|HousePainter|Locksmith|MovingCompany|AutomotiveBusiness|AutoRepair|AutoDealer|FinancialService|AccountingService|InsuranceAgency|RealEstateAgent|HealthAndBeautyBusiness|BeautySalon|HairSalon|DaySpa|SportsActivityLocation|ExerciseGym|LodgingBusiness|Hotel|ChildCare|EmploymentAgency|TravelAgency|EntertainmentBusiness|AnimalShelter|VeterinaryCare|Brewery|Winery|Bakery|CafeOrCoffeeShop|BarOrPub|Florist|ShoppingCenter|Library|LandscapingBusiness|CleaningService|ProfessionalOrganization|Consortium|FundingScheme|Cooperative|SearchRescueOrganization|PerformingGroup|MusicGroup|WorkersUnion|PoliticalParty|ResearchOrganization)$/;

function typesOf(node) {
  const t = node && node['@type'];
  return (Array.isArray(t) ? t : t ? [t] : []).map((x) => String(x).replace(/^https?:\/\/schema\.org\//, ''));
}

function flatten(value, out, depth = 0) {
  if (!value || typeof value !== 'object' || depth > 6 || out.length > 200) return out;
  if (Array.isArray(value)) { value.forEach((v) => flatten(v, out, depth + 1)); return out; }
  if (value['@type']) out.push(value);
  if (value['@graph']) flatten(value['@graph'], out, depth + 1);
  for (const [k, v] of Object.entries(value)) {
    if (k !== '@graph' && v && typeof v === 'object') flatten(v, out, depth + 1);
  }
  return out;
}

const str = (v, n = 200) => (typeof v === 'string' ? cut(v, n) : v && typeof v === 'object' && typeof v['@id'] === 'string' && !v['@type'] ? null : null);
const urlOf = (v) => (typeof v === 'string' ? v : v && typeof v === 'object' && typeof v.url === 'string' ? v.url : v && typeof v === 'object' && typeof v.contentUrl === 'string' ? v.contentUrl : null);
const arr = (v) => (Array.isArray(v) ? v : v === undefined || v === null ? [] : [v]);

function placeNames(v) {
  return arr(v).map((x) => (typeof x === 'string' ? x : x && typeof x === 'object' ? x.name || x.addressLocality || x.addressRegion : null)).filter((x) => typeof x === 'string' && x.trim()).map((x) => cut(x, 60)).slice(0, 20);
}

function entityOf(node, type) {
  const addrs = arr(node.address).filter(Boolean);
  const a = addrs.find((x) => typeof x === 'object') || null;
  const contacts = arr(node.contactPoint).filter((x) => x && typeof x === 'object');
  return {
    type,
    name: str(node.name, 120),
    url: str(node.url, 200),
    telephone: str(node.telephone, 40) || contacts.map((c) => str(c.telephone, 40)).find(Boolean) || null,
    email: str(node.email, 120) || contacts.map((c) => str(c.email, 120)).find(Boolean) || null,
    address: a ? { street: str(a.streetAddress, 120), locality: str(a.addressLocality, 80), region: str(a.addressRegion, 60), postal: str(a.postalCode, 20), country: typeof a.addressCountry === 'string' ? cut(a.addressCountry, 40) : str(a.addressCountry?.name, 40) } : (typeof addrs[0] === 'string' ? { text: cut(addrs[0], 160) } : null),
    areaServed: placeNames(node.areaServed || node.serviceArea),
    logo: urlOf(node.logo) || urlOf(node.image) || null,
    sameAs: arr(node.sameAs).filter((x) => typeof x === 'string').slice(0, 20),
    descriptionWords: typeof node.description === 'string' ? squash(node.description).split(' ').length : 0,
  };
}

export function summarizeJsonLd(blocks) {
  const s = { blocks: blocks.length, errors: 0, untyped: 0, types: [], entities: [], reviewsWithAuthor: 0, persons: 0, authors: 0, blockSigs: [] };
  for (const raw of blocks) {
    let data;
    try {
      data = JSON.parse(raw.trim().replace(/^<!--|-->$/g, ''));
    } catch {
      s.errors++;
      continue;
    }
    const nodes = flatten(data, []);
    if (!nodes.length) { s.untyped++; continue; }
    const blockTypes = [];
    for (const node of nodes) {
      for (const t of typesOf(node)) {
        if (!s.types.includes(t) && s.types.length < 40) s.types.push(t);
        if (!blockTypes.includes(t)) blockTypes.push(t);
      }
      const types = typesOf(node);
      const identityType = types.find((t) => IDENTITY_TYPES.test(t));
      if (identityType && s.entities.length < 6) s.entities.push(entityOf(node, identityType));
      if (types.includes('Review') && node.author) s.reviewsWithAuthor++;
      if (types.includes('Person') && typeof node.name === 'string') s.persons++;
      if (node.author && (types.some((t) => /Article|BlogPosting|NewsArticle/.test(t)))) s.authors++;
    }
    s.blockSigs.push({ h: fnv(raw.replace(/\s+/g, '')), types: blockTypes.slice(0, 10) });
  }
  return s;
}
