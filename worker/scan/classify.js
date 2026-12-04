// Classifies a page by its URL path and link text, so the crawler can pick representative pages
// and the scorer can tell service, about, contact and other pages apart. Rules are checked in
// order; the first match wins. Unknown pages are "other".

const RULES = [
  ['legal', /(^|[/-])(privacy|terms|legal|cookies?|accessibility|disclaimers?|sitemap|login|log-in|signin|sign-in|account|cart|checkout|register|careers?|jobs|employment|wp-admin|wp-login|feed|tag|category|author)([/-]|$)/],
  ['contact', /(^|[/-])(contact|contact-us|get-in-touch|reach-us|request-a-quote|request-quote|free-estimate|get-a-quote|schedule|book|appointments?)([/-]|$)/],
  ['faq', /(^|[/-])(faqs?|frequently-asked-questions|questions)([/-]|$)/],
  ['about', /(^|[/-])(about|about-us|our-story|who-we-are|company|mission|history|why-us|why-choose-us|our-firm|the-firm)([/-]|$)/],
  ['team', /(^|[/-])(team|our-team|staff|people|our-people|leadership|attorneys|lawyers|professionals|advisors|meet-[a-z-]+|bios?)([/-]|$)/],
  ['work', /(^|[/-])(portfolio|projects?|case-stud(y|ies)|our-work|work|gallery|testimonials?|reviews?|results|success-stories)([/-]|$)/],
  ['pricing', /(^|[/-])(pricing|prices|rates|fees|plans|packages|cost)([/-]|$)/],
  ['location', /(^|[/-])(service-areas?|areas-we-serve|areas-served|locations?|where-we-work)([/-]|$)|-(nh|ma|me|vt|ct|ri|ny|nj|pa)([/-]|$)/],
  ['blog', /(^|[/-])(blog|news|articles?|insights|resources|press|events|podcasts?|webinars?)([/-]|$)|\/20\d{2}\//],
  ['service', /(^|[/-])(services?|what-we-do|solutions|practice-areas?|areas-of-practice|treatments?|offerings|capabilities|specialt(y|ies)|products?|industries)([/-]|$)|install|repair|replace|maintenance|cleaning|remodel|roof|plumb|heating|cooling|hvac|air-condition|furnace|boiler|heat-pump|landscap|lawn|hardscap|patio|masonry|irrigation|snow|tax|audit|accounting|bookkeep|payroll|estate-plan|divorce|injury|litigation|criminal|wealth|retirement|financial-plan|investment|insurance|consult|design|develop|marketing|seo|branding/],
];

export const PAGE_TYPES = ['home', 'service', 'about', 'contact', 'location', 'faq', 'work', 'team', 'pricing', 'blog', 'other', 'legal'];

export function classifyUrl(url, linkText = '') {
  let path;
  try { path = new URL(url).pathname.toLowerCase().replace(/\/+$/, ''); } catch { return 'other'; }
  if (!path || path === '/index.html' || path === '/index.php' || path === '/home') return 'home';
  const text = String(linkText || '').toLowerCase().trim().replace(/[^a-z0-9]+/g, '-');
  for (const [type, re] of RULES) if (re.test(path)) return type;
  if (text) for (const [type, re] of RULES) if (type !== 'legal' && re.test(`/${text}`)) return type;
  return 'other';
}

// A page that only lists or describes contact details, or legal text, isn't judged on depth.
export const CONTENT_EXEMPT = new Set(['contact', 'legal']);
