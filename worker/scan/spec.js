// AI Search Readiness Test: machine-readable scoring specification.
//
// This file is the single source of truth for the methodology. score.js reads every check's
// category, maximum points and label from here and refuses to score a check that isn't listed.
// build.mjs publishes it as /ai-search-test-spec.json, and the ai-search-optimization skill
// reads the same file. Change the methodology here first, bump VERSION, then update the engine.
//
// "basis" says what a check rests on:
//   documented  a requirement or behavior stated in official search-provider documentation
//   practice    widely recommended practice that providers describe but don't require
//   heuristic   Ignite's own programmatic indicator: a proxy, not a known ranking factor

export const VERSION = '2.0.0';
export const REPORT_VERSION = 2;

export const REFS = {
  'google-robots': 'https://developers.google.com/search/docs/crawling-indexing/robots/robots_txt',
  'rfc9309': 'https://www.rfc-editor.org/rfc/rfc9309.html',
  'google-ai-features': 'https://developers.google.com/search/docs/appearance/ai-features',
  'google-genai-controls': 'https://developers.google.com/search/docs/fundamentals/gen-ai-controls',
  'google-robots-meta': 'https://developers.google.com/search/docs/crawling-indexing/robots-meta-tag',
  'google-sd-policies': 'https://developers.google.com/search/docs/appearance/structured-data/sd-policies',
  'google-organization': 'https://developers.google.com/search/docs/appearance/structured-data/organization',
  'google-local-business': 'https://developers.google.com/search/docs/appearance/structured-data/local-business',
  'google-sitemaps': 'https://developers.google.com/search/docs/crawling-indexing/sitemaps/build-sitemap',
  'google-canonical': 'https://developers.google.com/search/docs/crawling-indexing/consolidate-duplicate-urls',
  'google-helpful': 'https://developers.google.com/search/docs/fundamentals/creating-helpful-content',
  'google-js': 'https://developers.google.com/search/docs/crawling-indexing/javascript/javascript-seo-basics',
  'google-titles': 'https://developers.google.com/search/docs/appearance/title-link',
  'google-snippets': 'https://developers.google.com/search/docs/appearance/snippet',
  'openai-bots': 'https://developers.openai.com/api/docs/bots',
  'perplexity-bots': 'https://docs.perplexity.ai/guides/bots',
  'anthropic-bots': 'https://support.claude.com/en/articles/8896518-does-anthropic-crawl-data-from-the-web-and-how-can-site-owners-block-the-crawler',
  'apple-bot': 'https://support.apple.com/en-us/119829',
  'bing-chat-controls': 'https://blogs.bing.com/webmaster/september-2023/Announcing-new-options-for-webmasters-to-control-usage-of-their-content-in-Bing-Chat',
  'wcag-alt': 'https://www.w3.org/WAI/tutorials/images/',
  'html-landmarks': 'https://www.w3.org/WAI/ARIA/apg/practices/landmark-regions/',
};

export const CATEGORIES = [
  { id: 'crawlers', name: 'AI search crawler access', max: 15, summary: 'Whether robots.txt and page directives let the crawlers behind Google AI Overviews, Bing and Copilot, ChatGPT search, Perplexity, Claude and Apple read your key pages. Blocking AI <em>training</em> crawlers like GPTBot or Google-Extended is your choice and never costs points.', why: 'AI search tools can only use pages their crawlers are allowed to read. Google’s AI Overviews and AI Mode use Googlebot, Bing and Copilot use Bingbot, ChatGPT search uses OAI-SearchBot and Perplexity uses PerplexityBot. These checks read robots.txt and page directives. They show what your rules permit, not whether each crawler actually reaches you.' },
  { id: 'schema', name: 'Structured data quality', max: 15, summary: 'Valid schema.org markup that describes your business with real, specific values that match what visitors see, plus page-specific markup on inner pages.', why: 'Structured data (schema.org JSON-LD) states facts about your business in a form machines read without guessing. Google says it must match what visitors can see, and that it isn’t required to appear in AI features. These checks reward markup that is valid, specific, consistent and accurate, not markup that merely exists.' },
  { id: 'answers', name: 'Answer engine optimization', max: 12, summary: 'Real customer questions answered directly, sections that open with a clear statement and stand on their own, and coverage of what customers need to decide: cost, process, timing, area, requirements and guarantees. No FAQ page required.', why: 'People ask AI tools questions. Pages that pose real customer questions, answer them directly, and organize information into clearly headed, self-contained sections are easier to quote. These are programmatic indicators of structure, not judgments of accuracy.' },
  { id: 'depth', name: 'Content depth and specificity', max: 10, summary: 'Whether your pages explain specifically what you do, for whom and how, with menus, footers and repeated text removed first. Length alone never earns full points.', why: 'AI answers favor pages that explain specifically what a business does, for whom and how. These checks look at the substantive content of each page (with menus, footers and repeated site-wide text removed) for explanation, specifics and distinct content. Google says it has no preferred word count, so length alone never earns full points.' },
  { id: 'identity', name: 'Business identity and geographic relevance', max: 10, summary: 'Your business name, how to reach you, and, only if customers depend on your location, where you are and the area you serve.', why: 'AI answers that recommend businesses need your name, how to reach you, and, if customers depend on your location, where you work. Location checks apply only when the site shows that location matters.' },
  { id: 'render', name: 'Content accessibility and rendering', max: 10, summary: 'HTTPS, pages that load, and real content in the HTML your server sends rather than built later by JavaScript.', why: 'Many crawlers read the HTML your server sends and don’t run JavaScript. Content that only appears after scripts run, or pages that fail to load, may never be seen.' },
  { id: 'credibility', name: 'Credibility indicators', max: 5, summary: 'Observable signs of who is behind the business and evidence of the work: an about page, named people, credentials, case studies, attributed testimonials and independent profiles. We check presence, not truth.', why: 'Google’s guidance on helpful content stresses showing who is behind a site and why it can be trusted. These checks look for observable transparency signals. They can’t verify that credentials, testimonials or claims are genuine.' },
  { id: 'meta', name: 'Metadata', max: 5, summary: 'Descriptive, unique titles and descriptions, and canonical tags that point to working pages on your site.', why: 'Titles, descriptions and canonical tags tell search systems what each page is and which address is official. They’re often what people see in results and citations.' },
  { id: 'semantic', name: 'Semantic HTML', max: 5, summary: 'A descriptive main heading, a meaningful heading outline, main content and navigation landmarks, the page language and meaningful alt text.', why: 'Meaningful headings, landmarks and alt text help software separate your content from menus and understand how it’s organized.' },
  { id: 'index', name: 'Sitemap and indexability', max: 5, summary: 'A homepage and key pages search engines may index, and a sitemap that lists your real, working, canonical pages.', why: 'Google’s AI features only use pages that are indexed and eligible for a snippet. A sitemap that lists your real, working, canonical pages helps search engines find them.' },
  { id: 'links', name: 'Internal linking', max: 5, summary: 'Ordinary links to your key pages, links that work and link text that says where it goes.', why: 'Crawlers find pages by following links. Your important pages should be reachable with ordinary links, the links should work, and their text should describe where they go.' },
  { id: 'perf', name: 'Basic performance signals', max: 3, summary: 'Server response time, page weight and compression, and render-blocking scripts. A quick check, not a speed test.', why: 'Simple server-side signals only: response time, page weight and blocking scripts. This is not a Core Web Vitals or real-user speed test.' },
];

// Shorthand for check definitions.
const C = (id, cat, max, label, basis, refs, d) => ({ id, cat, max, label, basis, refs, ...d });

export const CHECKS = [
  // ---------- crawlers (15) ----------
  C('crawlers.robots', 'crawlers', 1, 'robots.txt can be read', 'documented', ['google-robots', 'rfc9309'], {
    purpose: 'Whether crawlers get a usable robots.txt answer.',
    method: 'GET /robots.txt on the homepage’s final host. Classified as ok (2xx plain text with rules), missing (404/410 and other 4xx except 401/403/429, or more than 5 redirects, which Google treats as 404), forbidden (401/403), html (2xx HTML page: rule-like lines are still read, as Google does), malformed (2xx text with no recognizable rules), error (429 or 5xx) or unavailable (network failure, timeout or firewall challenge).',
    pass: 'ok or missing (a missing file means no restrictions).', partial: 'forbidden, html or malformed: 0.5.', fail: 'error: 0, critical.', na: 'Never.', unavailable: 'Network failure, timeout or a firewall challenge answered instead.',
    limitations: 'One request from one location. A file that errors only intermittently may be missed or over-reported.',
  }),
  C('crawlers.bot-Googlebot', 'crawlers', 4, 'Googlebot may crawl your key pages (Google Search, AI Overviews, AI Mode)', 'documented', ['google-robots', 'google-ai-features'], { crawler: 'Googlebot' }),
  C('crawlers.bot-Bingbot', 'crawlers', 3, 'Bingbot may crawl your key pages (Bing, Microsoft Copilot)', 'documented', ['bing-chat-controls'], { crawler: 'Bingbot' }),
  C('crawlers.bot-OAI-SearchBot', 'crawlers', 2, 'OAI-SearchBot may crawl your key pages (ChatGPT search)', 'documented', ['openai-bots'], { crawler: 'OAI-SearchBot' }),
  C('crawlers.bot-PerplexityBot', 'crawlers', 2, 'PerplexityBot may crawl your key pages (Perplexity)', 'documented', ['perplexity-bots'], { crawler: 'PerplexityBot' }),
  C('crawlers.bot-Claude-SearchBot', 'crawlers', 1, 'Claude-SearchBot may crawl your key pages (Claude search)', 'documented', ['anthropic-bots'], { crawler: 'Claude-SearchBot' }),
  C('crawlers.bot-Applebot', 'crawlers', 1, 'Applebot may crawl your key pages (Siri, Spotlight, Safari)', 'documented', ['apple-bot'], { crawler: 'Applebot' }),
  C('crawlers.snippet', 'crawlers', 1, 'The homepage may be quoted in AI answers', 'documented', ['google-robots-meta', 'google-ai-features', 'bing-chat-controls'], {
    purpose: 'Directives that keep a page out of AI answers even when it can be crawled.',
    method: 'Homepage meta robots/googlebot/bingbot tags and X-Robots-Tag header.',
    pass: 'No nosnippet, max-snippet:0, noarchive or nocache.', partial: 'Bing nocache: 0.75 (Copilot shows link, title and snippet only). Bing noarchive: 0.5 (excluded from Copilot answers).', fail: 'Google nosnippet or max-snippet:0 (ineligible for AI Overviews/AI Mode): 0.', na: 'Never.', unavailable: 'Homepage not analyzed.',
    limitations: 'data-nosnippet on individual passages isn’t evaluated.',
  }),

  // ---------- schema (15) ----------
  C('schema.valid', 'schema', 2, 'JSON-LD is valid', 'documented', ['google-sd-policies'], {
    purpose: 'Invalid JSON-LD is ignored by search engines.',
    method: 'Every <script type="application/ld+json"> block on analyzed pages is parsed with JSON.parse.',
    pass: 'Every block parses and contains at least one @type.', partial: '2 × (usable blocks / blocks).', fail: 'No block parses.', na: 'No JSON-LD on any analyzed page (nothing to validate; absence is scored by the entity check).', unavailable: 'No pages analyzed.',
    limitations: 'Checks JSON syntax and @type presence, not Google rich-result eligibility.',
  }),
  C('schema.types', 'schema', 1, 'Schema types are recognized schema.org types', 'practice', ['google-sd-policies'], {
    purpose: 'Misspelled or invented types are ignored.',
    method: 'Every @type (JSON-LD and microdata) is compared with a list of ~200 common schema.org types, case-sensitively.',
    pass: 'All types recognized.', partial: 'Fraction recognized.', fail: 'None recognized.', na: 'No structured data.', unavailable: 'No pages analyzed.',
    limitations: 'The list covers common types, not all ~800 schema.org types; rare valid types may be flagged. Evidence names them so a reviewer can check.',
  }),
  C('schema.entity', 'schema', 4, 'Your business is described as an entity (Organization, LocalBusiness or subtype)', 'practice', ['google-organization', 'google-local-business'], {
    purpose: 'A business entity is how structured data says who you are.',
    method: 'The first Organization/LocalBusiness-family node (homepage first). name must be a non-placeholder string; url must be an absolute URL on the scanned site.',
    pass: 'Typed entity with a real name and a same-site url: 4.', partial: 'Name but missing or off-site url: 2.5. Typed entity without a usable name: 1. Microdata entity with a name: 2.5.', fail: 'No business entity: 0.', na: 'Never.', unavailable: 'No pages analyzed.',
    limitations: 'Person, WebSite and other non-business types don’t count. A personal-brand site described only as Person scores 0 here.',
  }),
  C('schema.properties', 'schema', 3, 'Business entity has meaningful contact, location and profile properties', 'practice', ['google-organization', 'google-local-business'], {
    purpose: 'Properties are useful only when they hold real values.',
    method: 'contact: telephone with 7–15 digits or a valid email (also inside contactPoint) = 1. location: a PostalAddress with a locality or region, or a non-empty areaServed = 1 for location-dependent businesses; for others, a description of at least 8 words = 1. profiles: logo or image URL = 0.5; sameAs with at least one valid URL = 0.5. Placeholder values (Lorem, 555-01xx, example.com, “Your Business”, 123 Main St, all-same digits) earn nothing.',
    pass: '3.', partial: 'Sum of the parts.', fail: '0, including when there is no entity.', na: 'Never.', unavailable: 'No pages analyzed.',
    limitations: 'Validates format, not truth. LocalBusiness rich results also require an address; we flag a LocalBusiness without one.',
  }),
  C('schema.consistency', 'schema', 3, 'Structured data matches the visible site and doesn’t conflict', 'documented', ['google-sd-policies'], {
    purpose: 'Google’s policy: markup must represent visible content. Conflicting entities confuse systems.',
    method: 'For the entity: name found in visible text, title, og:site_name or logo alt (normalized); telephone digits found in visible text or tel: links; address locality found in visible text; url host equals the site. Plus: no two business entities on analyzed pages with different names or telephones. Score = 3 × (facts that match / facts checked), minus 1 for a conflict.',
    pass: 'Everything checked matches, no conflicts.', partial: 'Proportional.', fail: '0, including when there is no entity to check.', na: 'Never.', unavailable: 'No pages analyzed.',
    limitations: 'String matching after normalization. Abbreviations (St vs Street, “LLC”) are partly handled; unusual formatting can cause false mismatches.',
  }),
  C('schema.pages', 'schema', 2, 'Inner pages carry page-specific structured data', 'practice', ['google-sd-policies'], {
    purpose: 'Service, article, FAQ and breadcrumb markup describe each page, not just the business.',
    method: 'Inner content pages (not contact or legal) whose valid JSON-LD includes a type other than the site-wide blocks repeated on every page (Organization/WebSite/WebPage copies). Fraction × 2.',
    pass: 'Every inner content page.', partial: 'Fraction.', fail: 'None.', na: 'No inner content pages analyzed (single-page site).', unavailable: 'No pages analyzed.',
    limitations: 'Checks presence of a page-specific type, not whether it’s the best type.',
  }),

  // ---------- answers (12) ----------
  C('answers.questions', 'answers', 2, 'Customer questions are asked and answered', 'heuristic', ['google-helpful'], {
    purpose: 'Question-led sections map directly to how people query AI tools.',
    method: 'Question headings in main content (ending in “?” or starting with a question word, at least 3 words), excluding stock phrases such as “Have questions?” or “Why choose us?”, counted once each (case-insensitive). 1 point: 3+ distinct questions each followed by at least 20 words of answer (0.5 for 1–2). 1 point: questions appear across pages — on at least 2 content pages, or on the only content page of a 1–2 page site (0.5 if on one page of a larger site).',
    pass: '2.', partial: 'As above.', fail: 'No answered customer questions.', na: 'Never: a site can score elsewhere in this category without an FAQ.', unavailable: 'No pages analyzed.',
    limitations: 'Can’t judge whether a question is one customers actually ask.',
  }),
  C('answers.direct', 'answers', 3, 'Sections answer directly under their headings', 'heuristic', ['google-helpful'], {
    purpose: 'AI tools quote the first clear statement after a heading.',
    method: 'Content sections are H2–H4 sections (plus question H1s) in main content, after site-wide repeated text is removed, with 30+ words or a question heading; shorter headed snippets such as feature cards aren’t judged. Direct = the first block after the heading is a paragraph or list item of 8–80 words. 3 × (direct / sections), question sections counting double; 90% or more earns full points.',
    pass: '≥ 90% of sections answer directly.', partial: 'Proportional.', fail: 'No direct sections, or no content headings at all.', na: 'Never.', unavailable: 'No pages analyzed.',
    limitations: 'Structural only: a section can be “direct” and still be unhelpful.',
  }),
  C('answers.topics', 'answers', 3, 'Content covers what customers need to decide', 'heuristic', ['google-helpful'], {
    purpose: 'Decision information: cost, process, timing, where you serve, requirements, guarantees and options.',
    method: 'Seven topic groups detected by phrase patterns in non-boilerplate main content and headings: pricing/cost; process/what to expect; timing; service area/eligibility; requirements/preparation; guarantees/policies/insurance; options/comparisons. 0.6 points per group, max 3 (5 groups).',
    pass: '5 or more groups.', partial: '0.6 per group.', fail: 'None.', na: 'Never.', unavailable: 'No pages analyzed.',
    limitations: 'Pattern detection finds mentions, not complete or accurate information. Some businesses legitimately don’t publish prices.',
  }),
  C('answers.sections', 'answers', 2, 'Information is organized in self-contained, descriptively headed sections', 'heuristic', ['google-helpful'], {
    purpose: 'Sections that make sense on their own can be extracted and cited.',
    method: 'Content sections (as in answers.direct) that have a descriptive heading (not stock text like “Welcome” or “Learn more”), 40–400 words, and don’t begin with a dangling reference (“This”, “It”, “They”, “These” as the first word). 2 × fraction; sites with fewer than 3 sections are capped at 1.',
    pass: '≥ 90% of sections, 3 or more sections.', partial: 'Proportional.', fail: 'No qualifying sections.', na: 'Never.', unavailable: 'No pages analyzed.',
    limitations: 'Approximate. A section can meet these rules and still depend on context.',
  }),
  C('answers.formats', 'answers', 1, 'Lists, tables and definitions are used in content', 'practice', [], {
    purpose: 'Steps, comparisons and specs are easiest to extract from real list and table markup.',
    method: 'In main content (not menus): a list of 3+ items averaging 3+ words, a table of 2+ rows, or a definition list.',
    pass: 'Found on any analyzed page: 1.', partial: '—', fail: 'None: 0.', na: 'Never.', unavailable: 'No pages analyzed.',
    limitations: 'Presence only.',
  }),
  C('answers.originality', 'answers', 1, 'Answers aren’t repeated or generic', 'heuristic', ['google-helpful'], {
    purpose: 'Copy-pasted or boilerplate answers add nothing for an AI answer to cite.',
    method: 'Share of answer/section text that is duplicated in another section or page (identical block fingerprints), plus density of stock marketing phrases (“world-class”, “one-stop shop”, “second to none”...). ≤ 10% duplicated and ≤ 3 stock phrases per 1,000 words = 1; ≤ 25% and ≤ 6 = 0.5; else 0.',
    pass: '1.', partial: '0.5.', fail: '0.', na: 'Fewer than 2 content sections on the site (nothing to compare).', unavailable: 'No pages analyzed.',
    limitations: 'Exact-block duplication only; reworded copies aren’t detected here (see depth.distinct).',
  }),

  // ---------- depth (10) ----------
  C('depth.purpose', 'depth', 2, 'The homepage explains what the business does', 'heuristic', ['google-helpful'], {
    purpose: 'A clear, early statement of what you do and for whom.',
    method: '1 point: homepage substantive content (boilerplate removed) of at least 120 words (0.5 for 50+). 1 point: a descriptive H1 (not stock text, 2+ words) and a paragraph of 15+ words among the first 6 content blocks.',
    pass: '2.', partial: 'As above.', fail: '0.', na: 'Never.', unavailable: 'Homepage not analyzed.',
    limitations: 'Can’t confirm the statement is accurate or clear to a reader.',
  }),
  C('depth.services', 'depth', 2, 'Major services or products have dedicated, developed content', 'heuristic', ['google-helpful'], {
    purpose: 'Each offering needs its own explanation to be matched to specific questions.',
    method: 'Developed offerings = analyzed service-type pages with 150+ substantive words, plus service sections (H2/H3 under a services page or the homepage) with 60+ words. 2+ developed offerings = 2; 1 = 1.',
    pass: '2 or more.', partial: '1.', fail: 'None.', na: 'Never.', unavailable: 'No pages analyzed.',
    limitations: 'Service pages are recognized from URLs, link text and headings, so unusual naming can be missed.',
  }),
  C('depth.audience', 'depth', 1, 'The site says who it serves', 'heuristic', ['google-helpful'], {
    purpose: 'Matching a business to “who is this for” questions.',
    method: 'Audience phrases in substantive content: “we serve/work with...”, “for homeowners/businesses/families...”, “our clients”, “industries we serve”, “who we help”.',
    pass: 'Found: 1.', partial: '—', fail: '0.', na: 'Never.', unavailable: 'No pages analyzed.',
    limitations: 'Pattern-based.',
  }),
  C('depth.specificity', 'depth', 2, 'Content is specific rather than generic', 'heuristic', ['google-helpful'], {
    purpose: 'Specific facts (numbers, places, named products, years, measurements, prices) are what answers cite.',
    method: 'Specific tokens per 100 substantive words across content pages, minus stock-phrase density. ≥ 4 per 100 = 2, ≥ 2 = 1.5, ≥ 1 = 1, > 0 = 0.5. Minus 0.5 if stock phrases exceed 4 per 1,000 words.',
    pass: '2.', partial: 'Bands above.', fail: '0.', na: 'Never.', unavailable: 'No pages analyzed or under 50 substantive words in total.',
    limitations: 'Counts specifics; can’t tell whether they’re relevant or true. Capitalized-word detection is English-oriented.',
  }),
  C('depth.distinct', 'depth', 2, 'Pages have distinct content, not templates or boilerplate', 'heuristic', ['google-helpful'], {
    purpose: 'Near-identical pages (for example, the same text with the town name swapped) and site-wide repeated blocks add little.',
    method: '1 point: no pair of content pages with estimated text similarity ≥ 0.6 (bottom-64 MinHash of 5-word shingles); fraction of pages not near-duplicated otherwise. 1 point: repeated cross-page text is ≤ 30% of all non-menu text (0.5 if ≤ 50%).',
    pass: '2.', partial: 'As above.', fail: '0.', na: 'Fewer than 2 content pages analyzed.', unavailable: 'No pages analyzed.',
    limitations: 'Similarity is estimated from a sample of word sequences.',
  }),
  C('depth.sufficiency', 'depth', 1, 'Each page has enough substance for its purpose', 'heuristic', ['google-helpful'], {
    purpose: 'Thin pages give AI tools nothing to work with. Contact and legal pages are exempt.',
    method: 'Content pages with 150+ substantive words, or 80+ with a content list or table. Fraction × 1.',
    pass: 'All content pages.', partial: 'Fraction.', fail: 'None.', na: 'No content pages other than contact/legal.', unavailable: 'No pages analyzed.',
    limitations: 'A word threshold is a floor, not a quality judgment; Google has no preferred word count.',
  }),

  // ---------- identity (10) ----------
  C('identity.name', 'identity', 1, 'The business name is stated consistently', 'practice', ['google-organization'], {
    purpose: 'One consistent name lets systems connect your site, listings and mentions.',
    method: 'Name candidates from schema name, og:site_name, the brand part of page titles and the logo alt text. The name appears in 2+ sources = 1; one source = 0.5.',
    pass: '1.', partial: '0.5.', fail: 'No name found: 0.', na: 'Never.', unavailable: 'No pages analyzed.',
    limitations: 'Variants (“Acme” vs “Acme Plumbing LLC”) match if one contains the other.',
  }),
  C('identity.contact', 'identity', 3, 'Contact details are easy to find', 'practice', [], {
    purpose: 'People and AI tools need a way to reach you.',
    method: '2 points: a phone number (tel: link or a 10–15 digit phone pattern, international formats included), email (mailto: or visible address) or contact form on an analyzed page, including header and footer. 1 point: a contact page or contact link in the navigation or homepage.',
    pass: '3.', partial: 'Sum.', fail: '0.', na: 'Never.', unavailable: 'No pages analyzed.',
    limitations: 'Contact details shown only as images aren’t detected.',
  }),
  C('identity.location', 'identity', 2, 'The business location or market is stated', 'practice', ['google-local-business'], {
    purpose: 'Location-dependent businesses need a stated location; others need a stated market.',
    method: 'First the business is classified (see geoClassification). Location-dependent: 1 for a visible address or “City, ST” mention, 1 for an address or areaServed in structured data (1 for a visible address alone if it’s a full street address). Not location-dependent: 2 if the site states its market (“nationwide”, “worldwide”, “online”, countries or industries served), else 0. Any location found always passes regardless of classification.',
    pass: '2.', partial: '1.', fail: '0.', na: 'Never.', unavailable: 'Classification is uncertain and no location was found (we don’t assume either way).',
    limitations: 'Address patterns cover US/Canada/UK-style formats best.',
  }),
  C('identity.serviceArea', 'identity', 2, 'The area served is described', 'practice', ['google-local-business'], {
    purpose: 'Answers to “near me” or “in [town]” questions depend on stated service areas.',
    method: 'Location-dependent only. 2: an explicit service area (“serving A, B and C”, a list of 3+ place names, a service-area page, or areaServed naming places). 1: a single place mentioned. 0: none.',
    pass: '2.', partial: '1.', fail: '0.', na: 'The business is classified as not location-dependent (online, national or international), with the evidence shown.', unavailable: 'Classification uncertain and nothing found.',
    limitations: 'Place names are detected from patterns and “City, ST” forms, not a gazetteer.',
  }),
  C('identity.consistency', 'identity', 2, 'Contact and location details are consistent', 'practice', ['google-sd-policies'], {
    purpose: 'Conflicting numbers or addresses undermine trust in which is right.',
    method: 'Distinct phone numbers in visible text and tel: links across the analyzed pages, header and footer included. Up to 2 = 2 (a main line and one more is normal); 3–4 = 1; 5 or more = 0. Whether structured data matches the visible site is scored once, under schema.consistency, not here.',
    pass: '2.', partial: '1.', fail: '0.', na: 'No phone, email or address found anywhere (nothing to compare; absence is scored in identity.contact).', unavailable: 'No pages analyzed.',
    limitations: 'Businesses with many departments or locations may legitimately list several numbers.',
  }),

  // ---------- render (10) ----------
  C('render.https', 'render', 1, 'The site uses HTTPS and redirects HTTP to it', 'practice', [], {
    purpose: 'One secure version of every page.',
    method: '0.5 for an HTTPS homepage; 0.5 when http:// redirects to https:// (or HTTP isn’t offered).',
    pass: '1.', partial: '0.5.', fail: 'Plain HTTP: 0.', na: 'Never.', unavailable: 'Homepage not reached.',
    limitations: 'Certificate quality isn’t checked.',
  }),
  C('render.status', 'render', 2, 'Selected pages load without errors', 'documented', ['google-js'], {
    purpose: 'Pages that error can’t be indexed or cited.',
    method: 'Analyzed pages plus pages that returned an HTTP error. 401, 402, 403, 429 and firewall challenges count as refused (unverified), not as errors. 2 × (2xx / attempted).',
    pass: 'All 2xx.', partial: 'Proportional.', fail: 'None.', na: 'Never.', unavailable: 'Every page refused our tester.',
    limitations: 'Real crawlers may be treated differently than our tester.',
  }),
  C('render.html', 'render', 5, 'Main content is in the server-sent HTML', 'documented', ['google-js'], {
    purpose: 'Most AI crawlers don’t run JavaScript. Google does, but rendering isn’t guaranteed.',
    method: 'A page lacks server-rendered content when its HTML has fewer than 50 words of non-menu text (15 for contact pages) and it shows signs of building content with JavaScript (an app-root element, an “enable JavaScript” notice, or 3+ scripts). A short page without those signs is thin, which is scored under content depth, not here. Text inside elements marked hidden, aria-hidden or inline display:none/visibility:hidden is excluded, except an inline display:none on <html> or <body> (a load-flash guard that scripts remove): that text still counts, and the pattern is noted in the evidence without a deduction. Menu and page-chrome detection ignores layout-state classes on <html>, <body>, <main> and <article> (for example “no-sidebar”). Homepage weight 2, others 1. 5 × weighted fraction of pages with content.',
    pass: 'All pages.', partial: 'Weighted fraction.', fail: 'None.', na: 'Never.', unavailable: 'No pages analyzed.',
    limitations: 'We don’t run JavaScript, so we can’t confirm what a rendering crawler would see.',
  }),
  C('render.shell', 'render', 2, 'Pages aren’t empty JavaScript app shells', 'documented', ['google-js'], {
    purpose: 'An app shell delivers no content without JavaScript.',
    method: 'Shell = fewer than 50 words of server-sent text and (an app-root element, a “enable JavaScript” notice, or 3+ scripts). 2 × (1 − shells / pages).',
    pass: 'No shells.', partial: 'Proportional.', fail: 'All shells.', na: 'Never.', unavailable: 'No pages analyzed.',
    limitations: 'Prerendered single-page apps pass correctly; partial hydration sites may be misjudged.',
  }),

  // ---------- credibility (5) ----------
  C('credibility.indicators', 'credibility', 4, 'Observable credibility and transparency indicators', 'practice', ['google-helpful'], {
    purpose: 'Who is behind the business, and evidence of their work. No single indicator is required.',
    method: 'One point each, up to 4 of 6: (1) an About/company page with 100+ substantive words; (2) named people with roles, team or founder information, or article authors; (3) licenses, certifications, credentials or professional memberships mentioned; (4) case studies, portfolio or project pages/sections with 80+ words; (5) attributed testimonials (a quote with a named attribution) or Review markup with an author; (6) visible links to independent profiles (LinkedIn, Google Business Profile, BBB, Yelp, professional directories). sameAs in structured data isn’t counted here because it’s scored under schema.properties.',
    pass: '4 or more indicators.', partial: '1 point each.', fail: 'None.', na: 'Never.', unavailable: 'No pages analyzed.',
    limitations: 'Presence only. We can’t verify that credentials, testimonials or people are genuine, and we don’t claim to.',
  }),
  C('credibility.specificity', 'credibility', 1, 'Credibility claims include checkable specifics', 'heuristic', ['google-helpful'], {
    purpose: 'Specific claims (founding year, license numbers, named projects and places) are more useful than vague ones.',
    method: 'Blocks that carry a credibility indicator (history, credentials, people, work, testimonials) and also contain specifics (a year, number, named place or proper noun). 2+ such blocks = 1, 1 = 0.5.',
    pass: '1.', partial: '0.5.', fail: '0.', na: 'Never.', unavailable: 'No pages analyzed.',
    limitations: 'Specific isn’t the same as verified.',
  }),

  // ---------- meta (5) ----------
  C('meta.title', 'meta', 1.5, 'Pages have descriptive titles', 'documented', ['google-titles'], {
    purpose: 'Titles name the page in results and citations. Google advises against vague titles like “Home”.',
    method: 'The part of the title that isn’t the site name must be present, not stock or placeholder text (“Home”, “Untitled”, “New page”), and share a meaningful word with the page’s headings, description or opening text. It needs 2+ words, except on pages whose function one word names (About, Contact, Pricing, a top-level Services page). A homepage may be titled with the site name alone. 1.5 × fraction.',
    pass: 'All pages.', partial: 'Fraction.', fail: 'None.', na: 'Never.', unavailable: 'No pages analyzed.',
    limitations: 'Length is reported but never scored (Google sets no limit).',
  }),
  C('meta.titleUnique', 'meta', 1, 'Titles are unique', 'documented', ['google-titles'], {
    purpose: 'Repeated titles make pages hard to tell apart.',
    method: 'Distinct titles / pages with titles. 1 = 1; ≥ 0.75 = 0.5; else 0.',
    pass: '1.', partial: '0.5.', fail: '0.', na: 'Fewer than 2 pages analyzed.', unavailable: 'No pages analyzed.',
    limitations: '—',
  }),
  C('meta.desc', 'meta', 1, 'Pages have informative meta descriptions', 'documented', ['google-snippets'], {
    purpose: 'A summary search systems may show.',
    method: 'Informative = present, 8+ words, not placeholder text, and not identical to the title. Fraction × 1.',
    pass: 'All pages.', partial: 'Fraction.', fail: 'None.', na: 'Never.', unavailable: 'No pages analyzed.',
    limitations: 'Google often writes its own snippet from page content.',
  }),
  C('meta.descUnique', 'meta', 0.5, 'Meta descriptions are unique', 'documented', ['google-snippets'], {
    purpose: 'Google calls identical descriptions across a site unhelpful.',
    method: 'Distinct / present. 1 = 0.5; ≥ 0.75 = 0.25; else 0.',
    pass: '0.5.', partial: '0.25.', fail: '0.', na: 'Fewer than 2 pages with a description.', unavailable: 'No pages analyzed.',
    limitations: '—',
  }),
  C('meta.canonical', 'meta', 1, 'Canonical tags point to working pages on this site', 'documented', ['google-canonical'], {
    purpose: 'Canonicals say which address is official. One that points off-site or to a broken page sends the wrong signal.',
    method: 'Per page: a canonical exists, is absolute or resolves to an http(s) URL on this site, and its target is the page itself or a URL that returned 2xx (we fetch up to 5 targets that weren’t otherwise checked). Fraction × 1.',
    pass: 'All pages.', partial: 'Fraction.', fail: 'None.', na: 'Never.', unavailable: 'No pages analyzed.',
    limitations: 'Cross-domain canonicals are always counted as wrong here, though occasionally intended.',
  }),

  // ---------- semantic (5) ----------
  C('semantic.h1', 'semantic', 1, 'Each page has one descriptive main heading', 'practice', [], {
    purpose: 'The H1 states what the page is about.',
    method: 'Pages with at least one H1 in content whose text isn’t stock (“Welcome”, “Home”). 1 × fraction.',
    pass: 'All pages.', partial: 'Fraction.', fail: 'None.', na: 'Never.', unavailable: 'No pages analyzed.',
    limitations: 'Multiple H1s are allowed and only noted.',
  }),
  C('semantic.headings', 'semantic', 1.5, 'Headings form a meaningful outline', 'practice', [], {
    purpose: 'Descriptive, ordered headings let software navigate a page.',
    method: '0.6 × (pages without skipped levels) + 0.9 × (share of content subheadings that are descriptive), each as a fraction.',
    pass: 'No skips and ≥ 90% descriptive.', partial: 'Weighted.', fail: '0.', na: 'Never.', unavailable: 'No pages analyzed.',
    limitations: 'Descriptiveness is a stock-phrase and length test.',
  }),
  C('semantic.landmarks', 'semantic', 1, 'Main content and navigation are marked up', 'practice', ['html-landmarks'], {
    purpose: 'Landmarks separate content from menus.',
    method: '0.7 × pages with <main>/[role=main] + 0.3 if <nav> or [role=navigation] is used.',
    pass: '1.', partial: 'Weighted.', fail: '0.', na: 'Never.', unavailable: 'No pages analyzed.',
    limitations: 'Modern builders usually add these, so the weight is small.',
  }),
  C('semantic.lang', 'semantic', 0.5, 'The page language is declared', 'practice', [], {
    purpose: 'Tells software which language the content is in.',
    method: '<html lang> on the homepage.', pass: '0.5.', partial: '—', fail: '0.', na: 'Never.', unavailable: 'Homepage not analyzed.',
    limitations: 'Not checked against the actual language.',
  }),
  C('semantic.alt', 'semantic', 1, 'Images have meaningful alternative text', 'practice', ['wcag-alt'], {
    purpose: 'Alt text tells software what images show.',
    method: 'Content images (not role=presentation or aria-hidden) with an alt attribute that is empty (decorative) or meaningful. Alt text that looks like a filename (“IMG_1234.jpg”) or a stock word (“image”, “photo”, “logo” alone) counts as missing. ≥ 95% = 1, otherwise proportional.',
    pass: '≥ 95%.', partial: 'Proportional.', fail: '0.', na: 'No images on analyzed pages.', unavailable: 'No pages analyzed.',
    limitations: 'Can’t judge whether alt text describes the image well.',
  }),

  // ---------- index (5) ----------
  C('index.homeIndex', 'index', 1.5, 'The homepage can be indexed', 'documented', ['google-robots-meta', 'google-ai-features'], {
    purpose: 'Unindexed pages can’t appear in search or AI Overviews.',
    method: 'noindex or none in meta robots/googlebot/bingbot or X-Robots-Tag.',
    pass: '1.5.', partial: '—', fail: 'noindex: 0, critical (score ceiling).', na: 'Never.', unavailable: 'Homepage not analyzed.',
    limitations: '—',
  }),
  C('index.pagesIndex', 'index', 1, 'Important inner pages can be indexed', 'documented', ['google-robots-meta'], {
    purpose: 'Service and about pages hidden with noindex can’t be found.',
    method: 'Analyzed inner pages other than legal/utility pages. 1 × (indexable / pages).',
    pass: 'All.', partial: 'Fraction.', fail: 'None.', na: 'No inner content pages analyzed.', unavailable: 'No pages analyzed.',
    limitations: '—',
  }),
  C('index.sitemap', 'index', 1, 'An XML sitemap is available', 'practice', ['google-sitemaps'], {
    purpose: 'Helps search engines find every page.',
    method: 'robots.txt Sitemap lines (up to 3), else /sitemap.xml, /sitemap_index.xml, /wp-sitemap.xml. Sitemap indexes: up to 3 child sitemaps are read, page/service/location sitemaps first. gzip is supported. ok = 1, invalid = 0.3, missing = 0.',
    pass: '1.', partial: '0.3.', fail: '0.', na: 'Never.', unavailable: 'Every candidate location failed with a server or network error.',
    limitations: 'Reads up to 3 MB and up to 3 child sitemaps.',
  }),
  C('index.sitemapQuality', 'index', 1, 'The sitemap lists working, canonical pages, including the important ones', 'documented', ['google-sitemaps', 'google-canonical'], {
    purpose: 'Sitemaps should list canonical URLs that work.',
    method: '0.5: of the sitemap URLs we fetched (analyzed pages plus up to 5 sampled entries), the share that use HTTPS on this site, return 2xx without redirecting, aren’t noindexed and aren’t canonicalized elsewhere. 0.5: share of the analyzed navigation pages that appear in the sitemap.',
    pass: '1.', partial: 'Sum.', fail: '0.', na: 'No sitemap found or sitemap invalid (scored in index.sitemap).', unavailable: 'Sitemap couldn’t be read.',
    limitations: 'Sampled, not exhaustive.',
  }),
  C('index.robotsRef', 'index', 0.5, 'robots.txt points to the sitemap', 'practice', ['google-sitemaps'], {
    purpose: 'Lets every crawler find the sitemap.',
    method: 'A Sitemap: line in robots.txt.', pass: '0.5.', partial: '—', fail: '0 (including no robots.txt).', na: 'Never.', unavailable: 'robots.txt couldn’t be checked.',
    limitations: '—',
  }),

  // ---------- links (5) ----------
  C('links.discover', 'links', 2, 'Important pages are reachable through ordinary links', 'documented', ['google-js'], {
    purpose: 'Crawlers follow <a href> links.',
    method: '1: the homepage links to 5+ other pages on the site (0.5 for 2–4). 1: of the key page types the site has (services, about, contact), the share linked from the homepage or its navigation.',
    pass: '2.', partial: 'Sum.', fail: '0.', na: 'Single-page site: no other pages linked and the sitemap lists at most one URL.', unavailable: 'Homepage not analyzed.',
    limitations: 'Links built only with JavaScript click handlers aren’t seen.',
  }),
  C('links.broken', 'links', 1.5, 'Sampled internal links work', 'practice', [], {
    purpose: 'Broken links waste crawls and frustrate visitors.',
    method: 'Up to 20 same-site links that the scan didn’t otherwise fetch (HEAD, then GET if HEAD isn’t allowed). Refused responses (401/402/403/429) and network errors are excluded. 1.5 × (working / checked).',
    pass: 'All work.', partial: 'Proportional.', fail: 'None work.', na: 'No other internal links to check.', unavailable: 'Homepage not analyzed.',
    limitations: 'Sampled.',
  }),
  C('links.anchor', 'links', 1.5, 'Link text describes the destination', 'practice', [], {
    purpose: '“Learn more” says nothing about where a link goes.',
    method: 'Same-site links in content and navigation. Generic = empty, stock (“click here”, “learn more”...), or the bare URL. Generic share ≤ 10% = 1.5, ≤ 30% = 0.75, else 0.',
    pass: '1.5.', partial: '0.75.', fail: '0.', na: 'No internal links.', unavailable: 'No pages analyzed.',
    limitations: 'aria-label and image alt count as link text.',
  }),

  // ---------- perf (3) ----------
  C('perf.server', 'perf', 1, 'The server responds quickly', 'practice', [], {
    purpose: 'Slow responses slow crawling.',
    method: 'Server response time of the homepage’s final URL only (redirects and our DNS safety lookups excluded): the faster of two measurements. < 600 ms = 1; < 1,500 ms = 0.5; else 0.',
    pass: '1.', partial: '0.5.', fail: '0.', na: 'Never.', unavailable: 'Homepage not analyzed.',
    limitations: 'Measured from one Cloudflare location; not Core Web Vitals or real-user data.',
  }),
  C('perf.weight', 'perf', 1, 'HTML is lean and compressed', 'practice', [], {
    purpose: 'Large uncompressed HTML is slower to fetch and may be truncated by crawlers.',
    method: '0.5: homepage HTML ≤ 400 KB (0.25 ≤ 1,200 KB). 0.5: gzip/Brotli/zstd compression (or HTML under 10 KB).',
    pass: '1.', partial: 'Sum.', fail: '0.', na: 'Never.', unavailable: 'Homepage not analyzed.',
    limitations: '—',
  }),
  C('perf.blocking', 'perf', 1, 'Few render-blocking scripts; images declare dimensions', 'practice', [], {
    purpose: 'Basic loading hygiene.',
    method: '0.5: ≤ 2 synchronous external scripts in <head> (0.25 ≤ 5). 0.5: ≤ 20% of homepage images lack width/height (0.25 ≤ 50%; full credit with no images).',
    pass: '1.', partial: 'Sum.', fail: '0.', na: 'Never.', unavailable: 'Homepage not analyzed.',
    limitations: 'CSS-sized images aren’t recognized.',
  }),
];

// Crawler checks share one definition apart from weight and product.
for (const c of CHECKS) {
  if (!c.crawler) continue;
  Object.assign(c, {
    purpose: `Whether robots.txt lets ${c.crawler} fetch the pages that matter: the homepage, its navigation pages and the pages we selected that are listed in your sitemap.`,
    method: 'Google’s matching rules: the crawler’s own User-agent group if present, otherwise *; longest match wins; Allow wins ties. Points = weight × (permitted key paths / key paths). robots.txt 5xx: 0 for every crawler (Google stops crawling; RFC 9309 requires assuming complete disallow). robots.txt 429: 0 for Googlebot (documented); unavailable for others (undocumented). 4xx and missing files: no restrictions (documented by Google and RFC 9309).',
    pass: 'Every key path permitted.', partial: 'Proportional.', fail: 'Every key path disallowed, or robots.txt 5xx.', na: 'Never.', unavailable: 'robots.txt unreachable (network or firewall), or a 429 for crawlers whose handling isn’t documented.',
    limitations: 'Shows what robots.txt permits. It can’t confirm that the crawler actually reaches your site; firewalls and bot protection can still block it.',
  });
}

export const CRAWLERS = {
  search: [
    { token: 'Googlebot', owner: 'Google', product: 'Google Search, AI Overviews and AI Mode', platform: 'google' },
    { token: 'Bingbot', owner: 'Microsoft', product: 'Bing Search and Microsoft Copilot', platform: 'bing' },
    { token: 'OAI-SearchBot', owner: 'OpenAI', product: 'ChatGPT search', platform: 'chatgpt' },
    { token: 'PerplexityBot', owner: 'Perplexity', product: 'Perplexity answers', platform: 'perplexity' },
    { token: 'Claude-SearchBot', owner: 'Anthropic', product: 'Claude search', platform: 'claude' },
    { token: 'Applebot', owner: 'Apple', product: 'Siri, Spotlight and Safari', platform: 'apple' },
  ],
  info: [
    { token: 'DuckAssistBot', owner: 'DuckDuckGo', product: 'DuckDuckGo AI-assisted answers', kind: 'search' },
    { token: 'GPTBot', owner: 'OpenAI', product: 'Training OpenAI models', kind: 'training' },
    { token: 'Google-Extended', owner: 'Google', product: 'Gemini training and grounding (doesn’t affect Search or AI Overviews)', kind: 'training' },
    { token: 'ClaudeBot', owner: 'Anthropic', product: 'Training Anthropic models', kind: 'training' },
    { token: 'Applebot-Extended', owner: 'Apple', product: 'Training Apple models (doesn’t affect Apple search)', kind: 'training' },
    { token: 'CCBot', owner: 'Common Crawl', product: 'Open web archive widely used for AI training', kind: 'training' },
    { token: 'meta-externalagent', owner: 'Meta', product: 'Training Meta AI models', kind: 'training' },
    { token: 'Bytespider', owner: 'ByteDance', product: 'Training ByteDance models', kind: 'training' },
    { token: 'ChatGPT-User', owner: 'OpenAI', product: 'Pages a ChatGPT user asks it to open (robots.txt may not apply)', kind: 'user' },
    { token: 'Claude-User', owner: 'Anthropic', product: 'Pages a Claude user asks it to open', kind: 'user' },
    { token: 'Perplexity-User', owner: 'Perplexity', product: 'Pages a Perplexity user asks it to open (generally ignores robots.txt)', kind: 'user' },
  ],
};

// Platform eligibility indicators. Each platform's status comes from its crawler's robots.txt
// result plus the directives that platform documents.
export const PLATFORMS = [
  { id: 'google', name: 'Google Search and AI Overviews', crawler: 'Googlebot', major: true, documents: 'Requires indexing and snippet eligibility (noindex, nosnippet and max-snippet:0 exclude a page). Also controlled by a Search Console setting we can’t see.' },
  { id: 'bing', name: 'Microsoft Bing and Copilot', crawler: 'Bingbot', major: true, documents: 'noindex excludes a page; noarchive excludes it from Copilot/Bing chat answers; nocache limits it to link, title and snippet.' },
  { id: 'chatgpt', name: 'ChatGPT search', crawler: 'OAI-SearchBot', major: true, documents: 'Sites that disallow OAI-SearchBot aren’t shown in ChatGPT search answers (they may still appear as navigational links).' },
  { id: 'perplexity', name: 'Perplexity', crawler: 'PerplexityBot', major: true, documents: 'PerplexityBot surfaces and links sites in Perplexity results.' },
  { id: 'claude', name: 'Claude search', crawler: 'Claude-SearchBot', major: false, documents: 'Disallowing Claude-SearchBot prevents indexing for Claude search.' },
  { id: 'apple', name: 'Apple (Siri, Spotlight, Safari)', crawler: 'Applebot', major: false, documents: 'Applebot powers search in Spotlight, Siri and Safari. Applebot-Extended controls only training.' },
];

// Score ceilings for fundamental discoverability barriers. A ceiling caps the displayed score
// and is always shown with its reason. These thresholds are Ignite's judgment, not
// search-provider rules: they keep a strong score elsewhere from hiding a site that a major
// platform can't use. Blocking a single non-Google platform carries no ceiling.
export const GATES = [
  { id: 'robots-unreachable', ceiling: 49, when: 'robots.txt returns a 5xx server error.', why: 'Google stops crawling, and RFC 9309 requires crawlers to assume everything is disallowed, until it’s fixed.' },
  { id: 'home-noindex', ceiling: 59, when: 'The homepage is marked noindex for all search engines.', why: 'The homepage can’t appear in Google, Bing or AI Overviews.' },
  { id: 'all-major-restricted', ceiling: 49, when: 'Google, Bing, ChatGPT search and Perplexity are all restricted.', why: 'The site is closed to every major AI search platform.' },
  { id: 'google-restricted', ceiling: 69, when: 'Google Search and AI Overviews are restricted (Googlebot blocked from the homepage, homepage noindex or nosnippet for Google, or robots.txt 429/5xx).', why: 'Google is the largest search and AI answer platform.' },
  { id: 'majors-restricted-3', ceiling: 74, when: 'Three of Bing, ChatGPT search and Perplexity are restricted.', why: 'Most major AI search platforms can’t use the site.' },
  { id: 'majors-restricted-2', ceiling: 84, when: 'Two of Bing, ChatGPT search and Perplexity are restricted.', why: 'Several major AI search platforms can’t use the site. One restricted platform alone carries no ceiling.' },
  { id: 'home-shell', ceiling: 69, when: 'The homepage is an empty JavaScript app shell.', why: 'Crawlers that don’t run JavaScript see no content on the most important page.' },
  { id: 'content-needs-js', ceiling: 79, when: 'Half or more of the analyzed pages lack server-rendered content.', why: 'Most of the site is invisible to crawlers that don’t run JavaScript.' },
  { id: 'pages-noindex', ceiling: 79, when: 'Half or more of the important inner pages (at least 2) are noindexed.', why: 'Most of the site’s substance is excluded from search.' },
  { id: 'retrieval-failures', ceiling: 69, when: 'Half or more of the selected pages (at least 2) return errors.', why: 'Crawlers can’t retrieve most of the site.' },
];

export const GRADES = [[97, 'A+'], [93, 'A'], [90, 'A-'], [87, 'B+'], [83, 'B'], [80, 'B-'], [77, 'C+'], [73, 'C'], [70, 'C-'], [67, 'D+'], [63, 'D'], [60, 'D-'], [0, 'F']];
export const RATINGS = [[95, 'Exceptional'], [85, 'Strong'], [70, 'Good'], [50, 'Needs Improvement'], [0, 'Significant Improvement Needed']];

export const COVERAGE = {
  definitive: 0.9, // at or above: definitive grade
  withhold: 0.7, // below: no grade
};

export const RULES = {
  score: 'score = round(100 × earned / evaluatedMax), capped by any score ceiling, and capped at 99 while any applicable check is unavailable. evaluatedMax counts pass/warn/fail checks only; n/a checks are excluded entirely; unavailable checks are excluded from the point estimate but reported in coverage and the score range.',
  range: 'low = 100 × earned / applicableMax (every unavailable check scored 0); high = 100 × (earned + unavailableMax) / applicableMax (every unavailable check scored full). Both are capped by score ceilings.',
  coverage: 'coverage = evaluatedMax / applicableMax, where applicableMax = every check that isn’t n/a.',
  status: 'withheld if the homepage wasn’t analyzed or coverage < 70%; provisional if coverage < 90%; definitive otherwise.',
  rating: 'Rating bands: 95+ Exceptional, 85+ Strong, 70+ Good, 50+ Needs Improvement, below 50 Significant Improvement Needed. “Exceptional” also requires a definitive status and no critical findings; otherwise the rating is Strong.',
  na: 'A check may be n/a only for the reasons listed in its “na” field, and every n/a result states its reason.',
  recommendations: 'points = lost × 100 / evaluatedMax. High priority if critical or ≥ 3 points; Medium if ≥ 1.5; Low otherwise. Checks with the same fix group merge into one recommendation. A fix that removes a score ceiling also lists the ceiling. Total recoverable = min(100 − score, Σ points + points held back by ceilings).',
  confidence: 'High: definitive, at least 80% of selected pages analyzed, and either 5+ pages analyzed or every discovered content page analyzed. Low: withheld. Moderate otherwise.',
};

export const SPEC = { version: VERSION, reportVersion: REPORT_VERSION, categories: CATEGORIES, checks: CHECKS, crawlers: CRAWLERS, platforms: PLATFORMS, gates: GATES, grades: GRADES, ratings: RATINGS, coverage: COVERAGE, rules: RULES, refs: REFS };

// Self-check at import: category maxima must equal the sum of their checks, and total 100.
{
  const sum = (a) => Math.round(a.reduce((n, x) => n + x, 0) * 100) / 100;
  for (const cat of CATEGORIES) {
    const s = sum(CHECKS.filter((c) => c.cat === cat.id).map((c) => c.max));
    if (s !== cat.max) throw new Error(`spec: ${cat.id} checks sum to ${s}, expected ${cat.max}`);
  }
  if (sum(CATEGORIES.map((c) => c.max)) !== 100) throw new Error('spec: categories must total 100');
  const ids = new Set();
  for (const c of CHECKS) { if (ids.has(c.id)) throw new Error(`spec: duplicate ${c.id}`); ids.add(c.id); }
}
export const CHECK = Object.fromEntries(CHECKS.map((c) => [c.id, c]));
