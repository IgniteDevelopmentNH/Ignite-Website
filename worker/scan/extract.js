// Reads one fetched HTML page with Cloudflare's streaming HTMLRewriter (native code, so it
// costs very little CPU) and returns a small, plain object of facts for scoring. Nothing from
// the page is ever executed: scripts are only counted, and JSON-LD is read as text and
// parsed with JSON.parse.

const SKIP = new Set(['script', 'style', 'noscript', 'template', 'svg', 'textarea', 'select', 'iframe', 'object']);
const BLOCKS = new Set(['p', 'div', 'li', 'section', 'article', 'aside', 'header', 'footer', 'nav', 'main', 'ul', 'ol', 'table', 'tr', 'td', 'th', 'br', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'dd', 'dt', 'blockquote', 'figure', 'form', 'details', 'summary']);
const QUESTION_START = /^(how|what|why|when|where|who|which|can|could|do|does|did|is|are|should|will|would|may)\b/i;
const MAX_TEXT = 120_000;
const MAX_LINKS = 400;
const MAX_JSONLD = 12;
const MAX_JSONLD_BYTES = 120_000;

// Some elements (void or self-closing like <svg/>) never get an end tag; only count those that do.
const endable = (el) => !el.selfClosing && el.canHaveContent !== false;
const squash = (s) => String(s || '').replace(/\s+/g, ' ').trim();
const cut = (s, n) => { const t = squash(s); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };

export async function extractPage(html, pageUrl) {
  const base = new URL(pageUrl);
  const f = {
    title: null, titleCount: 0, description: null, descriptionCount: 0, canonical: null, canonicalCount: 0,
    lang: null, metaRobots: [], ogSiteName: null, ogTitle: null, ogDescription: null,
    headings: [], h1Count: 0, landmarks: { main: 0, nav: 0, header: 0, footer: 0, article: 0 },
    images: 0, imagesNoAlt: 0, imagesNoSize: 0, blockingScripts: 0, scripts: 0,
    links: [], linkCount: 0, tel: 0, mailto: 0, forms: 0, emailInputs: 0,
    jsonld: [], jsonldBytes: 0, microdataTypes: [], rdfaTypes: 0,
    appRoot: null, noscriptJsNotice: false,
    questions: [], lists: 0, tables: 0, details: 0,
  };

  const text = [];
  let textLen = 0;
  let skipDepth = 0;
  let inTitle = false;
  let titleText = '';
  let seenBody = false;
  let navDepth = 0;
  let anchor = null;
  let heading = null;
  let question = null; // a question heading whose answer text we are reading
  let jsonld = null;
  let noscript = null;

  const push = (s) => {
    if (textLen >= MAX_TEXT) return;
    text.push(s);
    textLen += s.length;
  };
  const closeQuestion = () => {
    if (!question) return;
    const words = squash(question.answer).split(' ').filter(Boolean).length;
    f.questions.push({ q: question.q, words: Math.min(words, 999) });
    question = null;
  };
  // An unclosed heading is still recorded when the next one starts, just not read as a question.
  const endHeading = (closed) => {
    if (!heading) return;
    const t = cut(heading.t, 160);
    if (f.headings.length < 80) f.headings.push({ level: heading.level, text: t });
    if (closed && t && (t.endsWith('?') || (QUESTION_START.test(t) && t.split(' ').length >= 3))) question = { q: t, answer: '' };
    heading = null;
  };
  const resolve = (href) => {
    try { return new URL(href, base); } catch { return null; }
  };
  const meta = (el) => {
    const name = (el.getAttribute('name') || '').toLowerCase();
    const prop = (el.getAttribute('property') || '').toLowerCase();
    const content = el.getAttribute('content');
    if (content === null) return;
    if (name === 'description') { f.descriptionCount++; if (f.description === null) f.description = cut(content, 400); }
    else if (['robots', 'googlebot', 'bingbot'].includes(name)) f.metaRobots.push({ name, content: cut(content, 200).toLowerCase() });
    else if (prop === 'og:site_name') f.ogSiteName = cut(content, 120);
    else if (prop === 'og:title') f.ogTitle = cut(content, 200);
    else if (prop === 'og:description') f.ogDescription = cut(content, 300);
  };

  const rewriter = new HTMLRewriter()
    .on('html', { element(el) { f.lang = el.getAttribute('lang'); } })
    .on('base[href]', { element(el) { const u = resolve(el.getAttribute('href')); if (u) base.href = u.href; } })
    .on('body', { element() { seenBody = true; } })
    .on('title', {
      element(el) {
        if (skipDepth) return;
        f.titleCount++;
        if (!endable(el)) return;
        inTitle = true;
        titleText = '';
        el.onEndTag(() => { inTitle = false; if (f.title === null) f.title = cut(titleText, 300); });
      },
    })
    .on('meta', { element: meta })
    .on('link[rel]', {
      element(el) {
        const rel = (el.getAttribute('rel') || '').toLowerCase().split(/\s+/);
        if (!rel.includes('canonical')) return;
        f.canonicalCount++;
        if (f.canonical === null) { const u = resolve(el.getAttribute('href') || ''); f.canonical = u ? u.href : cut(el.getAttribute('href'), 300); }
      },
    })
    // One handler for every element whose text we skip. An element keeps only one end-tag
    // callback, so JSON-LD and <noscript> capture live here too.
    .on('script, style, noscript, template, svg, textarea, select, iframe, object', {
      element(el) {
        const tag = el.tagName;
        if (tag === 'script') {
          const type = (el.getAttribute('type') || '').toLowerCase().trim();
          if (!type || /(java|ecma)script|module/.test(type)) {
            f.scripts++;
            if (!seenBody && el.hasAttribute('src') && !el.hasAttribute('async') && !el.hasAttribute('defer') && type !== 'module') f.blockingScripts++;
          }
          if (type === 'application/ld+json' && f.jsonld.length < MAX_JSONLD) jsonld = { raw: '' };
        }
        if (tag === 'noscript') noscript = { t: '' };
        if (!endable(el)) { jsonld = null; noscript = null; return; }
        skipDepth++;
        el.onEndTag(() => {
          skipDepth = Math.max(0, skipDepth - 1);
          if (tag === 'script' && jsonld) {
            if (f.jsonldBytes < MAX_JSONLD_BYTES) { f.jsonld.push(jsonld.raw.slice(0, MAX_JSONLD_BYTES)); f.jsonldBytes += jsonld.raw.length; }
            jsonld = null;
          }
          if (tag === 'noscript' && noscript) {
            if (/enable javascript|javascript (is )?(required|disabled)|need(s)? javascript|turn on javascript/i.test(noscript.t)) f.noscriptJsNotice = true;
            noscript = null;
          }
        });
      },
    })
    .on('main, [role=main]', { element() { f.landmarks.main++; } })
    .on('header', { element() { f.landmarks.header++; } })
    .on('footer', { element() { f.landmarks.footer++; } })
    .on('article', { element() { f.landmarks.article++; } })
    .on('nav, [role=navigation], header', {
      element(el) {
        if (el.tagName === 'nav' || el.getAttribute('role') === 'navigation') f.landmarks.nav++;
        if (!endable(el)) return;
        navDepth++;
        el.onEndTag(() => { navDepth = Math.max(0, navDepth - 1); });
      },
    })
    .on('h1, h2, h3, h4, h5, h6', {
      element(el) {
        closeQuestion();
        endHeading(false);
        const level = Number(el.tagName[1]);
        if (level === 1) f.h1Count++;
        heading = { level, t: '' };
        if (endable(el)) el.onEndTag(() => endHeading(true));
      },
    })
    .on('a[href]', {
      element(el) {
        const href = (el.getAttribute('href') || '').trim();
        if (/^tel:/i.test(href)) f.tel++;
        if (/^mailto:/i.test(href)) f.mailto++;
        if (!href || href.startsWith('#') || /^(javascript|tel|mailto|sms|data):/i.test(href)) return;
        const u = resolve(href);
        if (!u || !/^https?:$/.test(u.protocol)) return;
        f.linkCount++;
        if (f.links.length >= MAX_LINKS) return;
        u.hash = '';
        const record = { href: u.href, nav: navDepth > 0, nofollow: /nofollow/i.test(el.getAttribute('rel') || ''), t: '', label: el.getAttribute('aria-label') || el.getAttribute('title') || '' };
        f.links.push(record);
        if (!endable(el)) return;
        anchor = record;
        el.onEndTag(() => { if (anchor === record) anchor = null; });
      },
    })
    .on('img', {
      element(el) {
        f.images++;
        const decorative = el.getAttribute('role') === 'presentation' || el.getAttribute('aria-hidden') === 'true';
        if (!decorative && el.getAttribute('alt') === null) f.imagesNoAlt++;
        if (!el.hasAttribute('width') || !el.hasAttribute('height')) f.imagesNoSize++;
        if (anchor && el.getAttribute('alt')) anchor.t += ` ${el.getAttribute('alt')}`;
      },
    })
    .on('form', { element() { f.forms++; } })
    .on('input[type=email]', { element() { f.emailInputs++; } })
    .on('ul, ol', { element() { f.lists++; } })
    .on('table', { element() { f.tables++; } })
    .on('details', { element() { f.details++; } })
    .on('#root, #app, #__next, #__nuxt, #___gatsby, #svelte, app-root, [ng-version], [data-reactroot]', {
      element(el) { if (!f.appRoot) f.appRoot = el.getAttribute('id') ? `#${el.getAttribute('id')}` : el.tagName; },
    })
    .on('[itemtype]', { element(el) { if (f.microdataTypes.length < 20) f.microdataTypes.push(cut(el.getAttribute('itemtype'), 120)); } })
    .on('[typeof]', { element() { f.rdfaTypes++; } })
    .on('*', {
      element(el) {
        if (BLOCKS.has(el.tagName)) {
          push(' ');
          if (question && /^(p|li|dd|div|td)$/.test(el.tagName)) question.answer += ' ';
        }
      },
    })
    .onDocument({
      text(chunk) {
        const s = chunk.text;
        if (jsonld) { jsonld.raw += s; return; }
        if (noscript) noscript.t += s;
        if (inTitle) { titleText += s; return; }
        if (skipDepth) return;
        if (heading) heading.t += s;
        if (anchor && anchor.t.length < 300) anchor.t += s;
        if (question && !heading && question.answer.length < 1200) question.answer += s;
        push(s);
        if (chunk.lastInTextNode) push(' ');
      },
    });

  await rewriter.transform(new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8' } })).arrayBuffer();
  closeQuestion();

  for (const l of f.links) { l.text = cut(l.t || l.label, 100); delete l.t; delete l.label; }
  const body = squash(text.join(''));
  f.words = body ? body.split(' ').filter((w) => /[\p{L}\p{N}]/u.test(w)).length : 0;
  f.textSample = cut(body, 280);
  f.hasPhone = /(\+?1[\s.-]?)?\(?\b\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}\b/.test(body);
  f.hasAddress = /\b\d{1,6}\s+[A-Za-z0-9.' ]{2,40}\s(Street|St|Avenue|Ave|Road|Rd|Boulevard|Blvd|Drive|Dr|Lane|Ln|Way|Court|Ct|Place|Pl|Highway|Hwy|Parkway|Pkwy|Square|Sq)\b\.?/i.test(body)
    || /\b(A[KLRZ]|C[AOT]|D[CE]|FL|GA|HI|I[ADLN]|K[SY]|LA|M[ADEINOST]|N[CDEHJMVY]|O[HKR]|PA|RI|S[CD]|T[NX]|UT|V[AT]|W[AIVY])\s+\d{5}(-\d{4})?\b/.test(body);
  f.schema = summarizeJsonLd(f.jsonld);
  delete f.jsonld;
  delete f.jsonldBytes;
  return f;
}

// ---------- JSON-LD ----------

const IDENTITY_TYPES = /^(Organization|LocalBusiness|Corporation|ProfessionalService|NGO|EducationalOrganization|MedicalOrganization|GovernmentOrganization|SportsOrganization|NewsMediaOrganization|OnlineBusiness|OnlineStore|Store|Restaurant|FoodEstablishment|LegalService|Attorney|Dentist|Physician|MedicalClinic|HomeAndConstructionBusiness|Plumber|Electrician|HVACBusiness|RoofingContractor|GeneralContractor|HousePainter|Locksmith|MovingCompany|AutomotiveBusiness|AutoRepair|AutoDealer|FinancialService|AccountingService|InsuranceAgency|RealEstateAgent|HealthAndBeautyBusiness|BeautySalon|HairSalon|DaySpa|SportsActivityLocation|ExerciseGym|LodgingBusiness|Hotel|ChildCare|EmploymentAgency|TravelAgency|EntertainmentBusiness|AnimalShelter|VeterinaryCare|Brewery|Winery|Bakery|CafeOrCoffeeShop|BarOrPub|Florist|ShoppingCenter|Library|Person)$/;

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

export function summarizeJsonLd(blocks) {
  const s = { blocks: blocks.length, errors: 0, types: [], identity: null };
  for (const raw of blocks) {
    let data;
    try {
      data = JSON.parse(raw.trim().replace(/^<!--|-->$/g, ''));
    } catch {
      s.errors++;
      continue;
    }
    for (const node of flatten(data, [])) {
      for (const t of typesOf(node)) if (!s.types.includes(t) && s.types.length < 30) s.types.push(t);
      const identityType = typesOf(node).find((t) => IDENTITY_TYPES.test(t) && t !== 'Person');
      if (identityType && !s.identity) {
        const addr = node.address;
        const contact = node.contactPoint;
        s.identity = {
          type: identityType,
          name: typeof node.name === 'string' ? cut(node.name, 120) : null,
          url: typeof node.url === 'string' ? cut(node.url, 200) : null,
          logo: Boolean(node.logo),
          address: Boolean(addr && (typeof addr === 'string' || addr.streetAddress || addr.addressLocality || addr.addressRegion)),
          areaServed: Boolean(node.areaServed || node.serviceArea),
          telephone: Boolean(node.telephone || (contact && (Array.isArray(contact) ? contact.some((c) => c.telephone) : contact.telephone))),
          email: Boolean(node.email || (contact && (Array.isArray(contact) ? contact.some((c) => c.email) : contact.email))),
          sameAs: Array.isArray(node.sameAs) ? node.sameAs.length : node.sameAs ? 1 : 0,
          description: Boolean(node.description),
        };
      }
    }
  }
  return s;
}
