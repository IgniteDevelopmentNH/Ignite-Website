// Deterministic scoring and rule-based recommendations for the AI Search Readiness Test, version 2.
// score(state) is a pure function of what the crawl recorded: the same crawl data always produces
// the same report. Every check is defined in spec.js (category, maximum, label, basis and the
// documented method); this file implements those methods and refuses to score anything else.
//
// Check statuses:
//   pass | warn (partial credit) | fail (no credit)
//   unavailable  we couldn't verify it: excluded from the point estimate, lowers coverage,
//                widens the score range. Never awarded points, never counted as a failure.
//   na           doesn't apply to this site, for a reason the spec lists: excluded entirely.

import { isAllowed } from './robots.js';
import { F, coreName } from './extract.js';
import { classifyUrl, CONTENT_EXEMPT } from './classify.js';
import { CHECK, CATEGORIES, CRAWLERS, PLATFORMS, GATES, GRADES, RATINGS, COVERAGE, VERSION, REPORT_VERSION } from './spec.js';

export const gradeFor = (score) => GRADES.find(([min]) => score >= min)[1];
export const ratingFor = (score) => RATINGS.find(([min]) => score >= min)[1];

const r1 = (n) => Math.round(n * 10) / 10;
const r2 = (n) => Math.round(n * 100) / 100;
const pct = (n) => `${Math.round(n * 100)}%`;
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const list = (a, n = 4) => (a.length > n ? `${a.slice(0, n).join(', ')} and ${a.length - n} more` : a.join(', '));
const clamp01 = (x) => Math.max(0, Math.min(1, x));
const stripWww = (h) => h.toLowerCase().replace(/^www\./, '');
function sameSite(a, b) { try { return stripWww(new URL(a).hostname) === stripWww(new URL(b).hostname); } catch { return false; } }
const pathOf = (u) => { try { const x = new URL(u); return x.pathname + x.search; } catch { return '/'; } };
const shortUrl = (u) => { try { const x = new URL(u); return (x.pathname + x.search) || '/'; } catch { return String(u); } };
const normUrl = (u) => { try { const x = new URL(u); x.hash = ''; return x.href.replace(/\/$/, ''); } catch { return String(u); } };
const normText = (s) => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();

// ---------- vocabularies ----------

const STOCK_HEADING = /^(welcome( to .*)?|home|homepage|about|about us|services|our services|contact|contact us|get in touch|learn more|read more|more|menu|overview|introduction|intro|hello|hi there|untitled|new page|page|title|heading|subheading|section|blog|news|testimonials|reviews|gallery|faq|faqs|why choose us|why us|our team|team|follow us|connect with us|stay connected|newsletter|subscribe|get started|let'?s talk|ready to get started\??|call us( today)?|questions\??|have questions\??|need help\??|lorem ipsum.*)$/i;
const STOCK_QUESTION = /^(have|got|any|still have|more) (a |any |more )?questions|^questions\?$|^why (choose|work with|us)|^ready to|^need (help|a quote)|^looking for|^what are you waiting|^want to (learn|know) more|^how can we help|^who we are\??$|^what we do\??$/i;
const STOCK_TITLE = /^(home|homepage|home page|untitled|untitled document|new page|page|index|welcome|default|document|my site|my website|site title|blog|just another wordpress site)$/i;
const PLACEHOLDER = /lorem ipsum|dolor sit|your (business|company) name|company name|business name|example\.(com|org)|test(ing)? site|sample text|\bxxx+\b|^n\/?a$|^tbd$|^todo$/i;
const PLACEHOLDER_PHONE = /^(\d)\1{6,}$|5550\d\d\d$|^1234567|0123456789/;
const PLACEHOLDER_STREET = /^123 (main|any|fake|example)/i;
const DANGLING = new Set(['this', 'it', 'they', 'these', 'those', 'that', 'he', 'she', 'its', 'their']);
const GENERIC_ANCHOR = /^(click here|here|read more|learn more|more|link|this page|go|details|continue|view|see more|more info|more information|info|find out more|discover more|explore|view more|see all|view all|start|next|previous|prev|back|submit|›|»|→|>+)$/i;
const SERVICE_WORDS = /\b(service|services|repair|install|installation|replacement|maintenance|cleaning|design|consult|consulting|planning|preparation|audit|accounting|bookkeeping|payroll|tax|law|legal|litigation|divorce|estate|injury|landscap|lawn|hardscap|roof|plumb|heating|cooling|hvac|remodel|construction|development|marketing|seo|branding|treatment|therapy|care|cater|delivery|training|coaching|management|insurance|wealth|financial|investment|advisory|inspection|removal|painting|framing|siding|gutter|window|door|flooring|kitchen|bath|solution|solutions|product|products|program|programs|package|packages|plan|plans)\b/i;
const PROFILE_HOSTS = /(linkedin\.com|facebook\.com|instagram\.com|twitter\.com|(^|\.)x\.com|youtube\.com|tiktok\.com|yelp\.com|bbb\.org|g\.page|maps\.app\.goo\.gl|google\.com\/maps|maps\.google\.|business\.google\.com|threads\.net|pinterest\.com|nextdoor\.com|houzz\.com|angi\.com|angieslist\.com|thumbtack\.com|homeadvisor\.com|avvo\.com|martindale\.com|justia\.com|superlawyers\.com|healthgrades\.com|zocdoc\.com|glassdoor\.com|crunchbase\.com|clutch\.co|github\.com|tripadvisor\.|opentable\.com|trustpilot\.com|cpaverify\.org|finra\.org|brokercheck|nerdwallet\.com\/advisors)/i;
// LocalBusiness and its common subtypes: markup that says the business serves a physical area.
const LOCAL_TYPES = /^(LocalBusiness|ProfessionalService|LegalService|Attorney|Dentist|Physician|MedicalClinic|MedicalBusiness|HomeAndConstructionBusiness|Plumber|Electrician|HVACBusiness|RoofingContractor|GeneralContractor|HousePainter|Locksmith|MovingCompany|AutomotiveBusiness|AutoRepair|AutoDealer|FinancialService|AccountingService|InsuranceAgency|RealEstateAgent|HealthAndBeautyBusiness|BeautySalon|HairSalon|DaySpa|SportsActivityLocation|ExerciseGym|LodgingBusiness|Hotel|ChildCare|EmploymentAgency|TravelAgency|EntertainmentBusiness|AnimalShelter|VeterinaryCare|Brewery|Winery|Bakery|CafeOrCoffeeShop|BarOrPub|Florist|ShoppingCenter|Restaurant|FoodEstablishment|Store|LandscapingBusiness|CleaningService)$/;
const ONLINE_TYPES = /^(OnlineBusiness|OnlineStore)$/;

// Common schema.org types (case-sensitive). Not exhaustive: unknown types are reported, and a
// reviewer can confirm them at schema.org.
const KNOWN_TYPES = new Set(`Thing Action AggregateOffer AggregateRating Answer Article AudioObject Audience Brand BreadcrumbList Book BlogPosting Blog Product Offer Service Organization LocalBusiness Corporation ProfessionalService Person Place PostalAddress GeoCoordinates GeoShape OpeningHoursSpecification ContactPoint ImageObject VideoObject MediaObject WebPage WebSite WebPageElement WPHeader WPFooter WPSideBar SiteNavigationElement Table ItemList ListItem HowTo HowToStep HowToSection HowToDirection HowToTip HowToSupply HowToTool FAQPage QAPage Question Review Rating Event Course CourseInstance EducationalOrganization CollegeOrUniversity School NGO GovernmentOrganization MedicalOrganization SportsOrganization NewsMediaOrganization OnlineBusiness OnlineStore Store Restaurant FoodEstablishment Menu MenuSection MenuItem LegalService Attorney Dentist Physician MedicalClinic MedicalBusiness MedicalSpecialty MedicalProcedure MedicalCondition HomeAndConstructionBusiness Plumber Electrician HVACBusiness RoofingContractor GeneralContractor HousePainter Locksmith MovingCompany AutomotiveBusiness AutoRepair AutoDealer FinancialService AccountingService InsuranceAgency RealEstateAgent HealthAndBeautyBusiness BeautySalon HairSalon DaySpa SportsActivityLocation ExerciseGym LodgingBusiness Hotel ChildCare EmploymentAgency TravelAgency EntertainmentBusiness AnimalShelter VeterinaryCare Brewery Winery Bakery CafeOrCoffeeShop BarOrPub Florist ShoppingCenter Library LandscapingBusiness CleaningService ProfessionalOrganization Consortium Cooperative ResearchOrganization PerformingGroup MusicGroup WorkersUnion PoliticalParty FundingScheme SearchRescueOrganization CollectionPage AboutPage ContactPage ProfilePage CheckoutPage SearchResultsPage ItemPage MedicalWebPage RealEstateListing NewsArticle Report ScholarlyArticle TechArticle SocialMediaPosting DiscussionForumPosting Comment CreativeWork CreativeWorkSeries Dataset DigitalDocument SoftwareApplication WebApplication MobileApplication VideoGame Movie MusicRecording MusicAlbum Podcast PodcastEpisode PodcastSeries Photograph Painting Recipe NutritionInformation JobPosting Occupation MonetaryAmount MonetaryAmountDistribution PriceSpecification UnitPriceSpecification CompoundPriceSpecification QuantitativeValue PropertyValue DefinedTerm DefinedTermSet CategoryCode Intangible StructuredValue Duration Distance Country State City AdministrativeArea Continent Residence Accommodation Apartment House SingleFamilyResidence Room Product ProductModel ProductGroup IndividualProduct Vehicle Car OfferCatalog OfferForPurchase OfferShippingDetails ShippingDeliveryTime DeliveryChargeSpecification MerchantReturnPolicy Demand Order Invoice Reservation Ticket Trip Flight EventSeries BusinessEvent EducationEvent Festival FoodEvent MusicEvent SportsEvent TheaterEvent VirtualLocation EntryPoint ReadAction SearchAction ViewAction OrderAction ReserveAction CommunicateAction ContactPage Language Audience BusinessAudience PeopleAudience EducationalAudience Claim ClaimReview CorrectionComment EducationalOccupationalCredential EducationalOccupationalProgram WorkersUnion Grant MonetaryGrant Permit GovernmentPermit Certification Award SpeakableSpecification Clip Episode Season TVSeries TVEpisode BroadcastEvent BroadcastService CableOrSatelliteService FinancialProduct LoanOrCredit BankAccount InvestmentOrDeposit PaymentCard PaymentMethod Quotation LearningResource Quiz Syllabus ImageGallery VideoGallery MediaGallery Map Guide Legislation ArchiveComponent ArchiveOrganization Airline Airport BusStation Museum Park Church PlaceOfWorship TouristAttraction TouristDestination LandmarksOrHistoricalBuildings CivicStructure Hospital Pharmacy Optician MedicalTherapy PhysicalTherapy Psychiatric DietNutrition Notary RealEstateAgent SelfStorage StorageFacility HomeGoodsStore HardwareStore ClothingStore ElectronicsStore FurnitureStore GardenStore JewelryStore PetStore SportingGoodsStore ToyStore BookStore AutoPartsStore BikeStore MobilePhoneStore OfficeEquipmentStore OutletStore PawnShop ConvenienceStore GroceryStore LiquorStore DepartmentStore WholesaleStore Campground EmergencyService FireStation PoliceStation GovernmentOffice PostOffice ProfessionalService TaxiService Taxi TravelAction FoodService CateringService Brand Organization PropertyValueSpecification ServiceChannel Collection ContactPointOption GeoCircle PostalCodeRangeSpecification Schedule LiveBlogPosting VideoGallery WebContent HealthTopicContent ItemPage OccupationalExperienceRequirements Specialty`.split(/\s+/));

// ---------- page helpers ----------

function directives(page) {
  const out = [];
  for (const m of page.facts?.metaRobots || []) for (const d of m.content.split(',')) out.push({ who: m.name, d: d.trim() });
  const header = page.fetch?.xRobots;
  if (header) {
    for (const part of header.toLowerCase().split(',')) {
      const m = part.trim().match(/^([a-z0-9_-]+)\s*:\s*(.+)$/);
      if (m && !['max-snippet', 'max-image-preview', 'max-video-preview', 'unavailable_after'].includes(m[1])) out.push({ who: m[1], d: m[2].trim(), header: true });
      else out.push({ who: 'robots', d: part.trim(), header: true });
    }
  }
  return out;
}
const forGoogle = (who) => who === 'robots' || who === 'googlebot';
const forBing = (who) => who === 'robots' || who === 'bingbot';
const noindexFor = (page, test) => directives(page).some((x) => (x.d === 'noindex' || x.d === 'none') && test(x.who));
const isNoindex = (page) => noindexFor(page, forGoogle) || noindexFor(page, forBing);
const describeDirective = (x) => `${x.header ? 'X-Robots-Tag' : `<meta name="${x.who}">`}: ${x.d}`;

// robots.txt kinds whose rules apply (missing, forbidden and malformed files impose none).
const appliedRules = (robots) => (robots && (robots.kind === 'ok' || robots.kind === 'html') ? robots.rules : null);

// ---------- content model ----------

// Splits each analyzed page into substantive blocks (main content with site-wide repeats removed)
// and headed sections. Repeated = the same block on 3+ analyzed pages, or on 2+ when 4 or fewer
// pages were analyzed: menus, footers, calls to action and other boilerplate.
function buildContent(done) {
  const n = done.length;
  const threshold = n <= 4 ? 2 : 3;
  const freq = new Map();
  for (const p of done) {
    const seen = new Set();
    for (const b of p.facts.blocks) if (b.c !== 'h' && !seen.has(b.h)) { seen.add(b.h); freq.set(b.h, (freq.get(b.h) || 0) + 1); }
  }
  const repeated = (b) => n >= 2 && (freq.get(b.h) || 0) >= threshold;
  let allWords = 0;
  let repeatedWords = 0;
  for (const p of done) {
    const blocks = p.facts.blocks;
    const content = blocks.filter((b) => b.c === 'm' || b.c === 'c');
    const subs = content.filter((b) => !repeated(b));
    const textBlocks = subs.filter((b) => !b.l);
    for (const b of content) if (!b.l) { allWords += b.w; if (repeated(b)) repeatedWords += b.w; }
    const sections = [];
    let cur = null;
    for (const b of subs) {
      if (b.l) {
        if (cur) sections.push(cur);
        cur = (b.l >= 2 && b.l <= 4) || (b.l === 1 && b.q) ? { heading: b.t || '', level: b.l, q: Boolean(b.q), blocks: [], words: 0, url: p.url } : null;
        continue;
      }
      if (cur) { cur.blocks.push(b); cur.words += b.w; }
    }
    if (cur) sections.push(cur);
    p.model = {
      subs,
      textBlocks,
      words: textBlocks.reduce((s, b) => s + b.w, 0), // substantive words
      contentWords: content.filter((b) => !b.l).reduce((s, b) => s + b.w, 0), // server-sent content words, repeats included
      sections: sections.filter((s) => s.blocks.length || s.q),
    };
  }
  return { repeated, freq, allWords, repeatedWords, threshold };
}

// Page similarity from bottom-k sketches of 5-word shingles (k = 64).
function pageSketch(p) {
  const hs = new Set();
  for (const b of p.model.textBlocks) if (b.m) for (const h of b.m) hs.add(h);
  return [...hs].sort((a, b) => a - b).slice(0, 64);
}
function similarity(a, b) {
  if (a.length < 8 || b.length < 8) return 0;
  const sa = new Set(a);
  const sb = new Set(b);
  const union = [...new Set([...a, ...b])].sort((x, y) => x - y).slice(0, 64);
  let both = 0;
  for (const h of union) if (sa.has(h) && sb.has(h)) both++;
  return both / union.length;
}

// Business name candidates: schema name, og:site_name, the brand part of titles, logo alt.
function nameSources(done) {
  const src = [];
  for (const p of done) for (const e of p.facts.schema.entities) if (e.name && !PLACEHOLDER.test(e.name)) src.push({ from: 'structured data', name: e.name });
  for (const p of done) if (p.facts.ogSiteName) src.push({ from: 'og:site_name', name: p.facts.ogSiteName });
  const segs = new Map();
  for (const p of done) {
    for (const s of new Set(String(p.facts.title || '').split(/\s+[|–—\-:·•]\s+/).map((x) => x.trim()).filter((x) => x.length > 1))) segs.set(s, (segs.get(s) || 0) + 1);
  }
  const brandSeg = [...segs.entries()].filter(([, c]) => c >= 2).sort((a, b) => b[1] - a[1])[0];
  if (brandSeg) src.push({ from: 'page titles', name: brandSeg[0] });
  else if (done.length === 1 && done[0].facts.title) { const parts = done[0].facts.title.split(/\s+[|–—\-:·•]\s+/); if (parts.length > 1) src.push({ from: 'page titles', name: parts[parts.length - 1] }); }
  for (const p of done) if (p.facts.logoAlt && !/^logo$/i.test(p.facts.logoAlt)) { src.push({ from: 'logo alt text', name: p.facts.logoAlt.replace(/\s*logo\s*$/i, '') }); break; }
  return src.filter((s) => coreName(s.name).length >= 2);
}
const namesMatch = (a, b) => { const x = coreName(a); const y = coreName(b); return Boolean(x && y && (x === y || x.includes(y) || y.includes(x))); };

// ---------- scoring ----------

export function score(state) {
  const checks = [];
  const pages = state.pages || [];
  const homeUrl = state.site?.homeUrl || state.start;
  const done = pages.filter((p) => p.status === 'done' && p.facts);
  const home = pages[0] && pages[0].status === 'done' && pages[0].facts ? pages[0] : null;
  for (const p of pages) p.type = p === pages[0] ? 'home' : p.type || classifyUrl(p.url);
  const others = done.filter((p) => p !== home);
  const contentPages = done.filter((p) => !CONTENT_EXEMPT.has(p.type));
  const robots = state.site?.robots || { kind: 'unavailable' };
  const sitemap = state.site?.sitemap || { kind: 'unavailable' };
  const none = !done.length;
  const C = done.length ? buildContent(done) : null;
  let geoCache = null;

  const add = (id, status, earned, evidence = [], fix = null, extra = {}) => {
    const def = CHECK[id];
    if (!def) throw new Error(`score: ${id} isn’t in the spec`);
    const evaluated = status !== 'unavailable' && status !== 'na';
    const e = evaluated ? r2(Math.max(0, Math.min(def.max, earned))) : 0;
    const s = evaluated ? (e >= def.max - 1e-9 ? 'pass' : e <= 0 ? 'fail' : 'warn') : status;
    checks.push({
      id, cat: def.cat, label: def.label, basis: def.basis, max: def.max, earned: e, status: s,
      evidence: evidence.filter(Boolean).slice(0, 8),
      fix: s === 'pass' || s === 'na' || s === 'unavailable' ? null : fix,
      critical: Boolean(extra.critical && (s === 'fail' || s === 'warn')),
      note: extra.note || null,
    });
  };
  const ua = (id, why) => add(id, 'unavailable', 0, [why]);
  const na = (id, why) => add(id, 'na', 0, [why]);
  const NO_PAGES = 'No pages could be analyzed.';
  const NO_HOME = 'The homepage couldn’t be analyzed.';

  // ===== 1. Crawler access (15) =====
  const robotsDesc = robots.url ? `${shortUrl(robots.url)} returned ${robots.status ?? 'no response'}` : 'robots.txt';
  const ROBOTS_FIX = { group: 'robots-error', title: 'Fix the server error on robots.txt', body: `${robotsDesc}. While robots.txt returns a server error, Google stops crawling your site and RFC 9309 tells every crawler to assume the whole site is off limits. Make /robots.txt return the file, or a 404 if you don’t want one.` };
  const ROBOTS_429_FIX = { group: 'robots-error', title: 'Stop rate-limiting robots.txt', body: `${robotsDesc} (Too Many Requests). Google treats a 429 on robots.txt like a server error and pauses crawling. Exempt /robots.txt from rate limits and bot rules.` };
  {
    const k = robots.kind;
    if (k === 'ok') add('crawlers.robots', 'eval', 1, [`robots.txt was read (${plural(robots.groupCount || 0, 'user-agent group')}).`]);
    else if (k === 'missing') add('crawlers.robots', 'eval', 1, [`${robotsDesc}${robots.reason ? ` (${robots.reason})` : ''}. With no robots.txt, crawlers treat the whole site as open.`], null, { note: 'No file is fine. Adding one lets you point crawlers to your sitemap.' });
    else if (k === 'forbidden') add('crawlers.robots', 'eval', 0.5, [`${robotsDesc}. Google treats this as “no restrictions”, but a refused robots.txt usually means a firewall is turning crawlers away.`], { title: 'Let crawlers read your robots.txt', body: 'Your server refuses requests for robots.txt. Return the file (or a plain 404 if you don’t have one), and check that firewall or bot-protection rules don’t block search crawlers.' });
    else if (k === 'html') add('crawlers.robots', 'eval', 0.5, [`${shortUrl(robots.url)} returned a web page instead of a plain-text file.${robots.groupCount ? ` We still read ${plural(robots.groupCount, 'rule group')} from it, as Google does.` : ''}`], { title: 'Serve a real robots.txt file', body: 'Requests for /robots.txt return an HTML page. Google reads rule-like lines from it, but other crawlers may not. Serve a plain-text robots.txt, or a 404 if you don’t need one.' });
    else if (k === 'malformed') add('crawlers.robots', 'eval', 0.5, [`${shortUrl(robots.url)} returned text with no rules crawlers recognize, so no restrictions apply.`], { title: 'Fix the syntax of robots.txt', body: 'Your robots.txt has no lines crawlers recognize (User-agent, Allow, Disallow, Sitemap), so any rules you meant to set are ignored. Rewrite it in the standard format.' });
    else if (k === 'error') add('crawlers.robots', 'eval', 0, [`${robotsDesc}.${robots.rateLimited ? ' Google treats a rate-limited robots.txt like a server error.' : ' Crawlers stop while robots.txt returns a server error.'}`], robots.rateLimited ? ROBOTS_429_FIX : ROBOTS_FIX, { critical: true });
    else ua('crawlers.robots', robots.challenge ? 'A firewall or bot-protection page answered instead of robots.txt, so we couldn’t read it.' : `We couldn’t retrieve robots.txt (${robots.error || 'no response'}).`);
  }

  // Key paths: the homepage, its navigation pages, the URL the visitor entered and selected pages
  // listed in the sitemap. Blocking other pages (archives, search results) is often deliberate.
  const homePath = pathOf(homeUrl);
  const keyPaths = [...new Set([homePath, ...pages.filter((p) => p !== pages[0] && (p.nav || p.source === 'nav' || p.source === 'input' || p.inSitemap)).map((p) => pathOf(p.finalUrl || p.url))])];
  const rules = appliedRules(robots);
  const crawlerState = {}; // token -> { allowed: true|false|'partial'|null, homeBlocked, reason }
  const crawlerTable = [];
  for (const c of CRAWLERS.search) {
    const id = `crawlers.bot-${c.token}`;
    const def = CHECK[id];
    if (robots.kind === 'unavailable' || !robots.kind) { ua(id, 'robots.txt couldn’t be read, so we can’t tell what it permits.'); crawlerState[c.token] = { allowed: null }; continue; }
    if (robots.kind === 'error' && !robots.rateLimited) {
      add(id, 'eval', 0, [`${robotsDesc}. Google stops crawling and RFC 9309 says crawlers must assume everything is disallowed.`], ROBOTS_FIX, { critical: def.max >= 3 });
      crawlerState[c.token] = { allowed: false, homeBlocked: true, reason: 'robots.txt server error' };
      continue;
    }
    if (robots.kind === 'error' && robots.rateLimited) {
      if (c.token === 'Googlebot') { add(id, 'eval', 0, [`${robotsDesc}. Google documents that it handles a 429 on robots.txt like a server error and pauses crawling.`], ROBOTS_429_FIX, { critical: true }); crawlerState[c.token] = { allowed: false, homeBlocked: true, reason: 'robots.txt rate-limited (429)' }; }
      else { ua(id, `${robotsDesc}. ${c.owner} doesn’t document how ${c.token} handles a rate-limited robots.txt.`); crawlerState[c.token] = { allowed: null, reason: 'robots.txt rate-limited (429)' }; }
      continue;
    }
    if (!rules) {
      add(id, 'eval', def.max, [`No robots.txt rules apply (${robots.kind === 'missing' ? 'no file' : robots.kind === 'forbidden' ? 'access refused, which Google treats as no restrictions' : 'no recognizable rules'}).`]);
      crawlerState[c.token] = { allowed: true };
      continue;
    }
    const results = keyPaths.map((p) => ({ p, ...isAllowed(rules, c.token, p) }));
    const blocked = results.filter((x) => !x.allowed);
    const f = (results.length - blocked.length) / results.length;
    const homeBlocked = blocked.some((x) => x.p === homePath);
    crawlerState[c.token] = { allowed: blocked.length === 0 ? true : f === 0 ? false : 'partial', homeBlocked };
    add(id, 'eval', def.max * f,
      blocked.length ? blocked.slice(0, 5).map((x) => `${x.p} is disallowed by “${x.rule}”`) : [`Permitted on all ${plural(results.length, 'key page')} we checked.`],
      { title: `Allow ${c.token} in robots.txt`, body: `${c.token} is ${c.owner}’s crawler for ${c.product}. Your robots.txt disallows it from ${homeBlocked ? 'your homepage' : plural(blocked.length, 'key page')} (${list(blocked.map((x) => x.p), 3)}), so ${homeBlocked ? 'your site' : 'those pages'} can’t be used there. If that isn’t intentional, remove the rule or add “User-agent: ${c.token}” with “Allow: /”. Blocking AI training crawlers such as GPTBot is separate and isn’t penalized.` },
      { critical: homeBlocked && def.max >= 3 });
  }
  for (const c of CRAWLERS.search) crawlerTable.push({ token: c.token, owner: c.owner, product: c.product, kind: 'search', allowed: crawlerState[c.token]?.allowed ?? null, scored: true });
  for (const c of CRAWLERS.info) {
    let allowed = null;
    if (robots.kind === 'error' && !robots.rateLimited) allowed = false;
    else if (['missing', 'forbidden', 'malformed'].includes(robots.kind)) allowed = true;
    else if (rules) { const r = keyPaths.map((p) => isAllowed(rules, c.token, p)); const b = r.filter((x) => !x.allowed).length; allowed = b === 0 ? true : b === r.length ? false : 'partial'; }
    crawlerTable.push({ token: c.token, owner: c.owner, product: c.product, kind: c.kind, allowed, scored: false });
  }

  const homeDirs = home ? directives(home) : [];
  const googleNoSnippet = homeDirs.some((x) => forGoogle(x.who) && (x.d === 'nosnippet' || /^max-snippet\s*:\s*0$/.test(x.d)));
  const bingNoArchive = homeDirs.some((x) => forBing(x.who) && x.d === 'noarchive');
  const bingNoCache = homeDirs.some((x) => forBing(x.who) && x.d === 'nocache');
  if (!home) ua('crawlers.snippet', NO_HOME);
  else {
    const ev = homeDirs.map(describeDirective);
    if (googleNoSnippet) add('crawlers.snippet', 'eval', 0, ev, { title: 'Remove “nosnippet” from your homepage', body: 'Your homepage tells Google not to show any snippet of it. Google’s AI Overviews and AI Mode only use pages eligible to show a snippet, so this keeps your homepage out of them. Remove nosnippet (or max-snippet:0) unless it’s deliberate.' }, { critical: true });
    else if (bingNoArchive) add('crawlers.snippet', 'eval', 0.5, ev, { title: 'Reconsider “noarchive” on your homepage', body: 'Microsoft says pages marked noarchive are left out of Bing’s AI chat answers (now Copilot). Remove noarchive if you want your homepage used there.' });
    else if (bingNoCache) add('crawlers.snippet', 'eval', 0.75, ev, { title: 'Reconsider “nocache” on your homepage', body: 'Microsoft says pages marked nocache appear in Copilot answers only as a link, title and short snippet. Remove nocache if you want more of the page used.' });
    else add('crawlers.snippet', 'eval', 1, ['No nosnippet, max-snippet:0, noarchive or nocache directives on the homepage.']);
  }

  // ===== 2. Structured data (15) =====
  const entities = [];
  for (const p of (home ? [home, ...others] : done)) for (const e of p.facts.schema.entities) entities.push({ ...e, page: p });
  const entity = entities[0] || null;
  const microTypes = done.flatMap((p) => p.facts.microdataTypes.map((t) => t.replace(/^https?:\/\/schema\.org\//, '')));
  const jsonPages = done.filter((p) => p.facts.schema.blocks > 0);
  const anySD = jsonPages.length > 0 || microTypes.length > 0 || done.some((p) => p.facts.rdfaTypes);
  if (none) ['schema.valid', 'schema.types', 'schema.entity', 'schema.properties', 'schema.consistency', 'schema.pages'].forEach((id) => ua(id, NO_PAGES));
  else {
    // valid
    if (!jsonPages.length) na('schema.valid', 'No JSON-LD on the analyzed pages (the absence of a business entity is scored separately).');
    else {
      const blocks = jsonPages.reduce((n, p) => n + p.facts.schema.blocks, 0);
      const bad = jsonPages.reduce((n, p) => n + p.facts.schema.errors + p.facts.schema.untyped, 0);
      add('schema.valid', 'eval', 2 * (1 - bad / blocks),
        bad ? jsonPages.filter((p) => p.facts.schema.errors + p.facts.schema.untyped).slice(0, 5).map((p) => `${shortUrl(p.url)}: ${p.facts.schema.errors ? `${plural(p.facts.schema.errors, 'block')} isn’t valid JSON` : ''}${p.facts.schema.errors && p.facts.schema.untyped ? '; ' : ''}${p.facts.schema.untyped ? `${plural(p.facts.schema.untyped, 'block')} has no @type` : ''}`) : [`All ${plural(blocks, 'JSON-LD block')} on ${plural(jsonPages.length, 'page')} parse and declare a type.`],
        { title: 'Fix invalid structured data', body: `${plural(bad, 'JSON-LD block')} can’t be used by search engines because ${bad === 1 ? 'it isn’t' : 'they aren’t'} valid JSON or ${bad === 1 ? 'has' : 'have'} no @type. Run the affected pages through the Schema.org validator and fix the syntax.` });
    }
    // types
    const allTypes = [...new Set([...done.flatMap((p) => p.facts.schema.types), ...microTypes])];
    if (!allTypes.length) na('schema.types', anySD ? 'Only RDFa markup was found, which this test doesn’t evaluate.' : 'No structured data on the analyzed pages.');
    else {
      const unknown = allTypes.filter((t) => !KNOWN_TYPES.has(t));
      add('schema.types', 'eval', 1 - unknown.length / allTypes.length,
        [`Types found: ${list(allTypes, 10)}.`, unknown.length ? `Not recognized: ${list(unknown, 6)}. Check the spelling and capitalization at schema.org (rare valid types may not be on our list).` : null],
        { title: 'Use recognized schema.org types', body: `These types aren’t recognized: ${list(unknown, 4)}. Search engines ignore misspelled or invented types; schema.org types are case-sensitive (for example “LocalBusiness”, not “Localbusiness”).` });
    }
    // entity
    const microEntity = done.some((p) => p.facts.microdataTypes.some((t) => /Organization|LocalBusiness|Corporation/i.test(t)));
    const entityFix = { group: 'schema-entity', title: 'Describe your business with Organization or LocalBusiness structured data', body: 'Add a JSON-LD block to your homepage with Organization, or LocalBusiness (or a specific type such as Plumber or AccountingService) if you serve customers in particular places. Include your exact business name, website address, phone, address or service area, logo and links to official profiles (sameAs). Use only facts shown on your site.' };
    if (entity) {
      const nameOk = entity.name && !PLACEHOLDER.test(entity.name) && coreName(entity.name).length >= 2;
      let urlOk = false;
      try { urlOk = Boolean(entity.url) && /^https?:\/\//i.test(entity.url) && sameSite(entity.url, homeUrl); } catch { urlOk = false; }
      const pts = nameOk && urlOk ? 4 : nameOk ? 2.5 : 1;
      add('schema.entity', 'eval', pts,
        [`${entity.type}${entity.name ? ` “${entity.name}”` : ' with no name'} on ${shortUrl(entity.page.url)}.`, !urlOk ? (entity.url ? `Its url (${entity.url}) isn’t an address on this site.` : 'It has no url property.') : null, !nameOk && entity.name ? 'The name looks like placeholder text.' : null],
        { group: 'schema-entity', title: 'Complete your business entity', body: `Your ${entity.type} markup ${!nameOk ? 'needs your real business name' : ''}${!nameOk && !urlOk ? ' and ' : ''}${!urlOk ? 'needs a url property with your website’s full address' : ''}. These two properties let systems connect the markup to your business.` });
    } else if (microEntity) add('schema.entity', 'eval', 2.5, ['Found Organization or LocalBusiness microdata, but no JSON-LD business entity.'], { group: 'schema-entity', title: 'Add a JSON-LD business entity', body: 'Your business is described in microdata. Google accepts microdata, but JSON-LD is easier to maintain and complete. Add an Organization or LocalBusiness JSON-LD block with your name, website, contact details and location.' });
    else add('schema.entity', 'eval', 0, [anySD ? `Structured data was found (${list(allTypes, 5)}), but none describes the business itself.` : 'No structured data on the analyzed pages.'], entityFix);
    // properties
    if (!entity) add('schema.properties', 'eval', 0, ['There’s no business entity to hold contact, location or profile details.'], entityFix);
    else {
      const parts = [];
      const missing = [];
      const tel = (entity.telephone || '').replace(/\D/g, '');
      const telOk = tel.length >= 7 && tel.length <= 15 && !PLACEHOLDER_PHONE.test(tel);
      const emailOk = entity.email && /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(entity.email.replace(/^mailto:/i, '')) && !PLACEHOLDER.test(entity.email);
      const contact = telOk || emailOk ? 1 : 0;
      if (contact) parts.push(telOk ? `telephone ${entity.telephone}` : `email ${entity.email}`); else missing.push(entity.telephone ? 'a real telephone number (the one listed looks invalid or like a placeholder)' : 'a telephone or email');
      const addr = entity.address;
      const addrOk = addr && (addr.locality || addr.region || addr.text) && !PLACEHOLDER_STREET.test(addr.street || addr.text || '') && !PLACEHOLDER.test(addr.locality || addr.text || '');
      const areaOk = entity.areaServed.filter((x) => !PLACEHOLDER.test(x)).length > 0;
      let loc = 0;
      if (geoNeeded()) { loc = addrOk || areaOk ? 1 : 0; if (loc) parts.push(addrOk ? 'address' : `areaServed (${list(entity.areaServed, 3)})`); else missing.push('an address with a city, or areaServed'); }
      else { loc = addrOk || areaOk || entity.descriptionWords >= 8 ? 1 : 0; if (loc) parts.push(addrOk ? 'address' : areaOk ? 'areaServed' : 'description'); else missing.push('a description (or address)'); }
      const logoOk = entity.logo && /^(https?:)?\/\//i.test(entity.logo) && !PLACEHOLDER.test(entity.logo);
      const sameAsOk = entity.sameAs.some((u) => /^https?:\/\/[^/]+\.[a-z]{2,}/i.test(u) && !PLACEHOLDER.test(u));
      if (logoOk) parts.push('logo'); else missing.push('a logo or image URL');
      if (sameAsOk) parts.push(`sameAs (${entity.sameAs.length})`); else missing.push('sameAs links to your official profiles');
      if (/LocalBusiness|Plumber|Electrician|Roofing|Contractor|Dentist|Restaurant|Store|Bakery/.test(entity.type) && !addrOk) missing.push('an address (required for Google’s LocalBusiness features)');
      add('schema.properties', 'eval', contact + loc + (logoOk ? 0.5 : 0) + (sameAsOk ? 0.5 : 0),
        [parts.length ? `Has: ${parts.join(', ')}.` : null, missing.length ? `Missing: ${missing.join('; ')}.` : null],
        { title: 'Fill in your business entity’s details', body: `Your ${entity.type} markup is missing ${list(missing, 4)}. Add them with the same values shown on your site.` });
    }
    // consistency
    if (!entity) add('schema.consistency', 'eval', 0, ['There’s no business entity to compare with the visible site.'], entityFix);
    else {
      const facts = [];
      const v = entity.vis || {};
      if (entity.name) facts.push({ ok: v.name !== false || nameSources(done).some((s) => s.from !== 'structured data' && namesMatch(s.name, entity.name)), what: `name “${entity.name}”` });
      if (v.phone !== null && v.phone !== undefined) facts.push({ ok: v.phone, what: `telephone ${entity.telephone}` });
      if (v.locality !== null && v.locality !== undefined) facts.push({ ok: v.locality, what: `city “${entity.address.locality}”` });
      if (entity.url) facts.push({ ok: sameSite(entity.url, homeUrl), what: `url ${entity.url}` });
      const names = [...new Set(entities.filter((e) => e.name).map((e) => coreName(e.name)))];
      const phones = [...new Set(entities.filter((e) => e.telephone).map((e) => e.telephone.replace(/\D/g, '').slice(-10)))];
      const conflict = names.filter((a, i) => names.some((b, j) => j < i && !a.includes(b) && !b.includes(a))).length > 0 || phones.length > 2;
      const okN = facts.filter((x) => x.ok).length;
      const pts = facts.length ? 3 * okN / facts.length - (conflict ? 1 : 0) : 0;
      const bad = facts.filter((x) => !x.ok).map((x) => x.what);
      add('schema.consistency', facts.length ? 'eval' : 'unavailable', pts,
        [facts.length ? `${okN} of ${plural(facts.length, 'fact')} in your structured data match the visible page.` : 'The business entity has no name, phone, city or url to compare.', bad.length ? `Not found on the page: ${list(bad, 3)}.` : null, conflict ? `Different business entities conflict: ${names.length > 1 ? `names ${list(names.map((x) => `“${x}”`), 3)}` : `${phones.length} different phone numbers`}.` : null],
        { title: 'Make structured data match your visible site', body: `Google requires structured data to describe what visitors can see. ${bad.length ? `These values aren’t shown on the page: ${list(bad, 3)}. ` : ''}${conflict ? 'Different pages also describe the business differently. ' : ''}Use one set of business facts everywhere.` });
    }
    // pages
    const inner = others.filter((p) => !CONTENT_EXEMPT.has(p.type));
    if (!inner.length) na('schema.pages', 'No inner content pages were analyzed (single-page site or only contact/legal pages).');
    else {
      const sigCount = new Map();
      for (const p of done) for (const s of new Set(p.facts.schema.blockSigs.map((b) => b.h))) sigCount.set(s, (sigCount.get(s) || 0) + 1);
      const siteWide = /^(Organization|LocalBusiness|WebSite|WebPage|SiteNavigationElement|WPHeader|WPFooter|ImageObject|SearchAction|EntryPoint|PostalAddress|ContactPoint|GeoCoordinates|OpeningHoursSpecification|Person|ReadAction)$/;
      const has = (p) => p.facts.schema.blockSigs.some((b) => (sigCount.get(b.h) || 0) < Math.max(2, done.length) && b.types.some((t) => !siteWide.test(t) && !entities.some((e) => e.type === t))) || p.facts.schema.blockSigs.some((b) => b.types.some((t) => /^(Service|Product|Article|BlogPosting|NewsArticle|FAQPage|BreadcrumbList|HowTo|Event|Course|Offer|Review|AboutPage|ContactPage|CollectionPage|ItemList|Recipe|JobPosting|MedicalProcedure)$/.test(t)));
      const f = inner.filter(has).length / inner.length;
      add('schema.pages', 'eval', 2 * f,
        [`${inner.filter(has).length} of ${plural(inner.length, 'inner content page')} have page-specific structured data.`, f < 1 ? `Without: ${list(inner.filter((p) => !has(p)).map((p) => shortUrl(p.url)), 5)}` : null],
        { title: 'Add page-specific structured data', body: 'Describe key inner pages, not just the business: Service on service pages, Article or BlogPosting on articles, FAQPage where a page has visible questions and answers, and BreadcrumbList for navigation. Use only types that match what the page shows.' });
    }
  }

  // ===== 3. Answer engine optimization (12) =====
  // Content sections: 30+ words under a heading, or a question. Shorter headed snippets (feature
  // cards, teasers) aren't judged as answers.
  const allSections = done.flatMap((p) => (CONTENT_EXEMPT.has(p.type) ? [] : p.model.sections.filter((x) => x.words >= 30 || x.q)));
  if (none) ['answers.questions', 'answers.direct', 'answers.topics', 'answers.sections', 'answers.formats', 'answers.originality'].forEach((id) => ua(id, NO_PAGES));
  else {
    // questions
    const qSecs = allSections.filter((s) => s.q && !STOCK_QUESTION.test(s.heading.trim()));
    const answered = new Map();
    for (const s of qSecs) if (s.words >= 20) { const k = normText(s.heading); if (!answered.has(k)) answered.set(k, s); }
    const qPages = new Set([...answered.values()].map((s) => s.url));
    const qCount = answered.size;
    const p1 = qCount >= 3 ? 1 : qCount ? 0.5 : 0;
    const p2 = qPages.size >= 2 || (qPages.size === 1 && contentPages.length <= 2) ? 1 : qPages.size === 1 ? 0.5 : 0;
    add('answers.questions', 'eval', p1 + p2,
      [qCount ? `${plural(qCount, 'customer question')} answered with at least 20 words, on ${plural(qPages.size, 'page')}. For example: “${[...answered.values()][0].heading}”.` : qSecs.length ? `${plural(qSecs.length, 'question heading')} found, but none is followed by a 20-word answer.` : 'No question-style headings in the main content of the analyzed pages.'],
      { title: 'Answer the questions customers ask, where they ask them', body: `${qCount ? `You answer ${plural(qCount, 'question')}${qPages.size === 1 ? ' on one page' : ''}.` : 'We found no answered questions.'} Think about what people ask before buying from you (cost, timing, process, eligibility, service area) and answer those questions on the pages where they arise, for example on each service page. A separate FAQ page isn’t required.` });
    // direct
    const direct = (s) => {
      const first = s.blocks[0];
      return first && first.w >= 8 && first.w <= 80 && !['button', 'label', 'form'].includes(first.k);
    };
    if (!allSections.length) add('answers.direct', 'eval', 0, ['No headed content sections were found on the content pages.'], { group: 'answers-sections', title: 'Organize pages into headed sections', body: 'Break your pages into sections with descriptive H2 or H3 headings, each starting with a direct one- or two-sentence statement. Software (and readers) can then find and quote the right part.' });
    else {
      let w = 0, d = 0;
      for (const s of allSections) { const wt = s.q ? 2 : 1; w += wt; if (direct(s)) d += wt; }
      const f = d / w;
      const indirect = allSections.filter((s) => !direct(s)).map((s) => `“${s.heading.slice(0, 60)}” (${shortUrl(s.url)})`);
      add('answers.direct', 'eval', f >= 0.9 ? 3 : 3 * f,
        [`${pct(f)} of ${plural(allSections.length, 'content section')} open with a direct statement (question sections count double).`, indirect.length ? `Not direct: ${list(indirect, 3)}` : null],
        { title: 'Start each section with a direct answer', body: 'Several sections open with a fragment, a button or nothing at all. Start each one with a plain sentence that answers its heading (8 to 80 words), then add detail. AI tools tend to quote that first statement.' });
    }
    // topics
    const groups = [[F.PRICE, 'pricing or cost'], [F.PROCESS, 'process or what to expect'], [F.TIMELINE, 'timing'], [F.AREA, 'service area or eligibility'], [F.REQUIRE, 'requirements or preparation'], [F.POLICY, 'guarantees, policies or insurance'], [F.OPTIONS, 'options or comparisons']];
    const subs = contentPages.flatMap((p) => p.model.subs);
    const found = groups.filter(([bit]) => subs.some((b) => b.f & bit));
    const missing = groups.filter((g) => !found.includes(g)).map(([, n]) => n);
    add('answers.topics', 'eval', 0.6 * found.length,
      [found.length ? `Covered: ${found.map(([, n]) => n).join(', ')}.` : 'None of the decision topics were found in the main content.', missing.length ? `Not found: ${missing.join(', ')}.` : null],
      { title: 'Cover what customers need to decide', body: `People ask AI tools practical questions before they buy. Your pages don’t appear to cover ${list(missing, 4)}. Add plain, specific information on the topics that apply to your business; it’s fine to skip ones that don’t (for example, prices you quote individually can be described as “how we price”).` });
    // sections
    if (!allSections.length) add('answers.sections', 'eval', 0, ['No headed content sections were found.'], { group: 'answers-sections', title: 'Organize pages into headed sections', body: 'Break your pages into sections with descriptive H2 or H3 headings, each starting with a direct one- or two-sentence statement.' });
    else {
      const good = (s) => s.heading.split(/\s+/).length >= 2 && !STOCK_HEADING.test(s.heading.trim()) && s.words >= 40 && s.words <= 400 && !(s.blocks[0] && DANGLING.has(s.blocks[0].a));
      const f = allSections.filter(good).length / allSections.length;
      let pts = f >= 0.9 ? 2 : 2 * f;
      if (allSections.length < 3) pts = Math.min(pts, 1);
      add('answers.sections', 'eval', pts,
        [`${allSections.filter(good).length} of ${plural(allSections.length, 'section')} are descriptively headed, 40–400 words and self-contained.`, allSections.length < 3 ? 'Fewer than 3 content sections in total (capped at half credit).' : null],
        { title: 'Make sections self-contained', body: 'Give each section a heading that says what it covers (not “Welcome” or “Learn more”), keep it focused (roughly 40–400 words), and start it so it makes sense on its own, not with “This” or “They”.' });
    }
    // formats
    const fmt = done.filter((p) => p.facts.contentLists || p.facts.contentTables || p.facts.contentDl);
    add('answers.formats', 'eval', fmt.length ? 1 : 0,
      [fmt.length ? `Content lists, tables or definitions on ${plural(fmt.length, 'page')}.` : 'No lists (3+ substantial items), tables or definition lists in the main content.'],
      { title: 'Use real lists and tables for steps and comparisons', body: 'Present steps, features, options and specifications as HTML lists or tables rather than styled paragraphs or images, so software can read their structure.' });
    // originality
    if (allSections.length < 2) na('answers.originality', 'Fewer than 2 content sections on the analyzed pages (nothing to compare).');
    else {
      const occ = new Map();
      for (const s of allSections) for (const b of s.blocks) occ.set(b.h, (occ.get(b.h) || 0) + 1);
      let tot = 0, dup = 0, g = 0;
      for (const s of allSections) for (const b of s.blocks) { tot += b.w; g += b.g; if (occ.get(b.h) > 1 && b.w >= 6) dup += b.w; }
      const share = tot ? dup / tot : 0;
      const per1k = tot ? (g * 1000) / tot : 0;
      const pts = share <= 0.1 && per1k <= 3 ? 1 : share <= 0.25 && per1k <= 6 ? 0.5 : 0;
      add('answers.originality', 'eval', pts,
        [`${pct(share)} of section text is repeated in another section or page; ${r1(per1k)} stock marketing phrases per 1,000 words.`],
        { title: 'Replace repeated and generic copy with specifics', body: `${share > 0.1 ? 'Some answers are copied between sections or pages. ' : ''}${per1k > 3 ? 'Stock phrases (“world-class”, “one-stop shop”, “exceed expectations”) take the place of facts. ' : ''}Say specifically what you do, for whom, how and where.` });
    }
  }

  // ===== 4. Content depth (10) =====
  if (none) ['depth.purpose', 'depth.services', 'depth.audience', 'depth.specificity', 'depth.distinct', 'depth.sufficiency'].forEach((id) => ua(id, NO_PAGES));
  else {
    if (!home) ua('depth.purpose', NO_HOME);
    else {
      const hw = home.model.words;
      const h1 = home.facts.headings.find((h) => h.level === 1 && h.c !== 'h' && h.c !== 'x');
      const h1Ok = h1 && h1.text.split(/\s+/).length >= 2 && !STOCK_HEADING.test(h1.text.trim());
      const early = home.model.subs.slice(0, 6).some((b) => !b.l && b.w >= 15);
      add('depth.purpose', 'eval', (hw >= 120 ? 1 : hw >= 50 ? 0.5 : 0) + (h1Ok && early ? 1 : 0),
        [`Homepage: about ${hw} words of substantive content (menus, footers and repeated text removed).`, h1 ? `H1: “${h1.text}”${h1Ok ? '' : ' (not descriptive)'}` : 'No H1 in the homepage content.', early ? null : 'No explanatory paragraph near the top of the homepage.'],
        { title: 'Say what you do, for whom, at the top of your homepage', body: 'Open the homepage with a descriptive H1 (what you do and where, not “Welcome”) followed by a sentence or two explaining what the business does and for whom, then enough plain text to cover your main offerings.' });
    }
    const svcPages = done.filter((p) => p.type === 'service' && p.model.words >= 150);
    const hubSecs = done.filter((p) => p === home || (p.type === 'service' && pathOf(p.url).split('/').filter(Boolean).length <= 1))
      .flatMap((p) => p.model.sections.filter((s) => s.level <= 3 && s.words >= 60 && (p.type === 'service' || SERVICE_WORDS.test(s.heading)) && !s.q));
    const offerings = svcPages.length + hubSecs.length;
    add('depth.services', 'eval', offerings >= 2 ? 2 : offerings ? 1 : 0,
      [`${plural(svcPages.length, 'service page')} with 150+ substantive words; ${plural(hubSecs.length, 'developed service section')} (60+ words).`, svcPages.length ? `Pages: ${list(svcPages.map((p) => shortUrl(p.url)), 4)}` : null],
      { title: 'Give each main service its own developed content', body: 'Each main service or product should have its own page, or at least its own section, explaining what it is, who it’s for, how it works and what it costs or depends on. A list of service names doesn’t give AI tools anything to match a question to.' });
    const aud = contentPages.flatMap((p) => p.model.subs).some((b) => b.f & F.AUDIENCE);
    add('depth.audience', 'eval', aud ? 1 : 0, [aud ? 'The content says who the business serves.' : 'We didn’t find a statement of who the business serves.'],
      { title: 'Say who you serve', body: 'State plainly who your customers are, for example “homeowners in the Lakes Region”, “small manufacturers” or “families planning an estate”. It helps AI tools match you to “who is this for” questions.' });
    const cw = contentPages.reduce((n, p) => n + p.model.words, 0);
    if (cw < 50) ua('depth.specificity', `Only ${cw} substantive words on the analyzed content pages, too little to measure.`);
    else {
      const s = contentPages.reduce((n, p) => n + p.model.textBlocks.reduce((m, b) => m + b.s, 0), 0);
      const g = contentPages.reduce((n, p) => n + p.model.textBlocks.reduce((m, b) => m + b.g, 0), 0);
      const rate = (s * 100) / cw;
      const per1k = (g * 1000) / cw;
      let pts = rate >= 4 ? 2 : rate >= 2 ? 1.5 : rate >= 1 ? 1 : rate > 0 ? 0.5 : 0;
      if (per1k > 4) pts -= 0.5;
      add('depth.specificity', 'eval', pts, [`${r1(rate)} specific details (numbers, places, names, years) per 100 words; ${r1(per1k)} stock phrases per 1,000 words.`],
        { title: 'Add specifics', body: 'Replace general claims with checkable details: years in business, numbers of projects, the towns you work in, the brands and methods you use, typical timelines and price ranges.' });
    }
    if (contentPages.length < 2) na('depth.distinct', 'Fewer than 2 content pages were analyzed.');
    else {
      const sk = contentPages.map((p) => ({ p, s: pageSketch(p) }));
      const dupPages = new Set();
      const pairs = [];
      for (let i = 0; i < sk.length; i++) for (let j = i + 1; j < sk.length; j++) {
        const sim = similarity(sk[i].s, sk[j].s);
        if (sim >= 0.6) { dupPages.add(sk[i].p); dupPages.add(sk[j].p); pairs.push(`${shortUrl(sk[i].p.url)} and ${shortUrl(sk[j].p.url)} (${pct(sim)} similar)`); }
      }
      const part1 = pairs.length ? 1 - dupPages.size / contentPages.length : 1;
      const rep = C.allWords ? C.repeatedWords / C.allWords : 0;
      const part2 = rep <= 0.3 ? 1 : rep <= 0.5 ? 0.5 : 0;
      add('depth.distinct', 'eval', part1 + part2,
        [pairs.length ? `Near-duplicate pages: ${list(pairs, 3)}.` : 'No near-duplicate pages among those analyzed.', `${pct(rep)} of non-menu text repeats across pages.`],
        { title: 'Make each page’s content distinct', body: `${pairs.length ? 'Some pages are close copies of each other (often the same text with a town or service name swapped). ' : ''}${rep > 0.3 ? 'Much of the text repeats on every page. ' : ''}Give each page content that’s specific to its topic, so it has something of its own to be found and quoted for.` });
    }
    const suffPages = contentPages;
    if (!suffPages.length) na('depth.sufficiency', 'Only contact or legal pages were analyzed.');
    else {
      const ok = (p) => p.model.words >= 150 || (p.model.words >= 80 && (p.facts.contentLists || p.facts.contentTables));
      const thin = suffPages.filter((p) => !ok(p));
      add('depth.sufficiency', 'eval', 1 - thin.length / suffPages.length,
        [`${suffPages.length - thin.length} of ${plural(suffPages.length, 'content page')} have enough substance for their purpose.`, thin.length ? `Thin: ${list(thin.map((p) => `${shortUrl(p.url)} (${p.model.words} words)`), 4)}` : null],
        { title: 'Develop thin pages', body: `${list(thin.map((p) => shortUrl(p.url)), 3)} ${thin.length === 1 ? 'has' : 'have'} little substantive text once menus and repeated blocks are removed. Expand ${thin.length === 1 ? 'it' : 'them'} with what a customer needs to know, or combine ${thin.length === 1 ? 'it with a related page' : 'them'}.` });
    }
  }

  // ===== 5. Business identity and geography (10) =====
  const geo = classifyGeo();
  function geoNeeded() { return classifyGeo().classification === 'yes'; }
  function classifyGeo() {
    if (geoCache) return geoCache;
    const ev = [];
    const types = entities.map((e) => e.type);
    const localType = types.find((t) => LOCAL_TYPES.test(t));
    const onlineType = types.find((t) => ONLINE_TYPES.test(t));
    const blocks = done.flatMap((p) => p.facts.blocks.filter((b) => b.c !== 'h'));
    const local = blocks.filter((b) => b.f & F.LOCAL).length;
    const area = blocks.filter((b) => b.f & F.AREA).length;
    const market = blocks.filter((b) => b.f & F.MARKET).length;
    const served = Math.max(0, ...done.map((p) => p.facts.servedPlaces || 0));
    const locPages = (state.site?.discovery?.byType?.location || 0) + done.filter((p) => p.type === 'location').length;
    const visibleAddr = done.some((p) => p.facts.hasAddress);
    const cityStates = done.some((p) => p.facts.cityStates.length);
    if (localType) ev.push(`structured data type ${localType}`);
    if (served >= 2) ev.push(`“serving …” lists ${served} places`);
    if (locPages) ev.push('service-area or location pages');
    if (local) ev.push('local-service language (for example “in-home”, “near you”, “showroom”)');
    if (area) ev.push('service-area language');
    if (market) ev.push('national, international or online market language');
    if (onlineType) ev.push(`structured data type ${onlineType}`);
    const strongLocal = Boolean(localType) || served >= 2 || locPages > 0 || (local > 0 && (visibleAddr || cityStates)) || (area > 0 && (visibleAddr || cityStates));
    const marketSig = market > 0 || Boolean(onlineType);
    let classification = 'uncertain';
    if (strongLocal && !marketSig) classification = 'yes';
    else if (marketSig && !strongLocal) classification = 'no';
    else if (strongLocal && marketSig) classification = localType || served >= 2 ? 'yes' : 'uncertain';
    geoCache = { classification, evidence: ev };
    return geoCache;
  }
  if (none) ['identity.name', 'identity.contact', 'identity.location', 'identity.serviceArea', 'identity.consistency'].forEach((id) => ua(id, NO_PAGES));
  else {
    const srcs = nameSources(done);
    const kinds = new Set();
    const main = srcs[0];
    if (main) for (const s of srcs) if (namesMatch(s.name, main.name)) kinds.add(s.from);
    add('identity.name', 'eval', kinds.size >= 2 ? 1 : kinds.size ? 0.5 : 0,
      [main ? `“${main.name}” appears in ${list([...kinds], 4)}.` : 'No business name found in structured data, og:site_name, page titles or logo alt text.'],
      { title: 'State your business name consistently', body: 'Use your exact business name in page titles (for example “Service | Business Name”), an og:site_name tag, your logo’s alt text and your Organization structured data.' });
    const phones = [...new Set(done.flatMap((p) => p.facts.phones))];
    const emails = [...new Set(done.flatMap((p) => p.facts.emails))];
    const forms = done.filter((p) => p.facts.forms && (p.facts.emailInputs || p.type === 'contact'));
    const homeLinks = home ? home.facts.links : [];
    const contactLink = homeLinks.some((l) => sameSite(l.href, homeUrl) && classifyUrl(l.href, l.text) === 'contact') || done.some((p) => p.type === 'contact');
    const got = [phones.length && `phone (${phones.length})`, emails.length && 'email', forms.length && 'contact form'].filter(Boolean);
    add('identity.contact', 'eval', (got.length ? 2 : 0) + (contactLink ? 1 : 0),
      [got.length ? `Found: ${got.join(', ')}.` : 'No phone number, email address or contact form on the analyzed pages.', contactLink ? 'A contact page is linked from the homepage.' : 'No contact page linked from the homepage.'],
      { title: 'Make it easy to contact you', body: `${got.length ? '' : 'Show a phone number (as a tel: link), an email address or a contact form on your main pages, typically in the header or footer. '}${contactLink ? '' : 'Link to a contact page from your main navigation.'}`.trim() });
    const visAddr = done.some((p) => p.facts.hasAddress);
    const fullStreet = done.some((p) => p.facts.streetAddress);
    const cs = [...new Set(done.flatMap((p) => p.facts.cityStates))];
    const sdLoc = entities.some((e) => (e.address && (e.address.locality || e.address.region || e.address.text)) || e.areaServed.length);
    const anyLoc = visAddr || cs.length > 0 || sdLoc;
    const marketBlocks = done.some((p) => p.facts.blocks.some((b) => b.c !== 'h' && b.f & F.MARKET));
    const locEv = [`Location-dependent business: ${geo.classification}${geo.evidence.length ? ` (${list(geo.evidence, 4)})` : ''}.`];
    const LOC_FIX = { title: 'State where you are and where you work', body: 'Show your city and state (or full address, if customers visit you) in the page text, for example in the footer, and add the same address or areaServed to your business structured data. People ask AI tools for businesses in a named town or “near me”.' };
    if (geo.classification === 'yes') {
      const pts = (visAddr || cs.length ? 1 : 0) + (sdLoc || fullStreet ? 1 : 0);
      add('identity.location', 'eval', pts, [...locEv, visAddr ? 'An address appears in the page text.' : cs.length ? `Places mentioned: ${list(cs, 3)}.` : 'No address or “City, ST” in the page text.', sdLoc ? 'Location in structured data.' : 'No address or areaServed in structured data.'], LOC_FIX);
    } else if (anyLoc) add('identity.location', 'eval', 2, [...locEv, visAddr ? 'An address appears in the page text.' : cs.length ? `Places mentioned: ${list(cs, 3)}.` : 'Location in structured data.']);
    else if (geo.classification === 'no') add('identity.location', 'eval', marketBlocks ? 2 : 0, [...locEv, marketBlocks ? 'The site states the market it serves.' : 'The site doesn’t say where or whom it serves.'], { title: 'Say what market you serve', body: 'State the market you serve, such as “nationwide”, “across New England”, “worldwide” or the industries you serve, so AI tools can tell whether you fit a question.' });
    else ua('identity.location', `${locEv[0]} No location was found, and we can’t tell whether this business needs one, so we don’t assume either way.`);
    const served = Math.max(0, ...done.map((p) => p.facts.servedPlaces || 0));
    const sdAreas = [...new Set(entities.flatMap((e) => e.areaServed))];
    const locPage = (state.site?.discovery?.byType?.location || 0) > 0 || done.some((p) => p.type === 'location');
    const explicit = served >= 3 || cs.length >= 3 || locPage || sdAreas.length >= 2;
    const single = served >= 1 || cs.length >= 1 || sdAreas.length >= 1 || entities.some((e) => e.address?.locality);
    const areaEv = [served ? `“Serving …” lists ${plural(served, 'place')}.` : null, cs.length ? `Places mentioned: ${list(cs, 4)}.` : null, sdAreas.length ? `areaServed: ${list(sdAreas, 4)}.` : null, locPage ? 'Service-area or location pages exist.' : null].filter(Boolean);
    if (geo.classification === 'no') na('identity.serviceArea', `Not location-dependent (${list(geo.evidence, 3) || 'no local-service signals'}).`);
    else if (geo.classification === 'uncertain' && !single && !explicit) ua('identity.serviceArea', 'No service area was found, and we can’t tell whether this business needs one.');
    else add('identity.serviceArea', 'eval', explicit ? 2 : single ? 1 : 0, areaEv.length ? areaEv : ['No service area described.'],
      { title: 'Describe the area you serve', body: 'Name the towns, counties or region you serve, in a sentence (“We serve Concord, Bow, Hopkinton and the surrounding Merrimack County area”), on a service-area page, and in areaServed in your structured data.' });
    if (!phones.length && !emails.length && !visAddr) na('identity.consistency', 'No phone, email or address found to compare (scored under contact details).');
    else {
      const inc = phones.length > 4 ? 2 : phones.length > 2 ? 1 : 0;
      add('identity.consistency', 'eval', inc === 0 ? 2 : inc === 1 ? 1 : 0,
        [phones.length ? `${plural(phones.length, 'distinct phone number')} across the analyzed pages.` : 'No phone numbers to compare.'],
        { title: 'Use one main phone number', body: `We found ${phones.length} different phone numbers. If they’re for different departments or locations, label each clearly; otherwise use one main number everywhere so customers and AI tools don’t have to guess.` }, { note: 'Comparison with structured data is scored under structured data consistency.' });
    }
  }

  // ===== 6. Rendering (10) =====
  const finalHttps = homeUrl && homeUrl.startsWith('https://');
  const hr = state.site?.httpRedirect;
  if (!state.site?.homeFetched) ua('render.https', 'The homepage couldn’t be reached.');
  else {
    let pts = finalHttps ? 0.5 : 0;
    const ev = [finalHttps ? `The homepage loads over HTTPS (${homeUrl}).` : `The homepage loads over plain HTTP (${homeUrl}).`];
    if (finalHttps && hr) {
      if (hr.kind === 'https') { pts += 0.5; ev.push('http:// redirects to https://.'); }
      else if (hr.kind === 'closed') { pts += 0.5; ev.push('Plain HTTP isn’t offered at all.'); }
      else ev.push(`http://${new URL(homeUrl).host}/ ${hr.kind === 'http' ? 'loads over insecure HTTP instead of redirecting' : 'doesn’t redirect to HTTPS'}.`);
    } else if (finalHttps) pts += 0.5;
    add('render.https', 'eval', pts, ev, { title: finalHttps ? 'Redirect HTTP to HTTPS' : 'Move your site to HTTPS', body: finalHttps ? 'Visitors and crawlers who reach the http:// version aren’t redirected. Add a permanent (301) redirect to HTTPS.' : 'Your site is served over insecure HTTP. Install a TLS certificate (most hosts provide one free) and redirect every page to HTTPS.' });
  }
  const refused = (p) => p.challenge || p.failure === 'refused' || p.failure === 'firewall';
  const attempted = pages.filter((p) => p.status === 'done' || (p.status === 'error' && p.fetch?.status && !refused(p)));
  const httpFailed = attempted.filter((p) => p.status === 'error');
  if (!attempted.length) ua('render.status', pages.some(refused) ? 'Your server refused our tester, so we couldn’t verify what crawlers receive.' : 'No pages could be fetched.');
  else add('render.status', 'eval', 2 * (1 - httpFailed.length / attempted.length),
    httpFailed.length ? httpFailed.slice(0, 6).map((p) => `${shortUrl(p.url)} returned ${p.reason || p.fetch.status}`) : [`All ${plural(attempted.length, 'selected page')} loaded successfully.`],
    { title: 'Fix pages that return errors', body: `${plural(httpFailed.length, 'page')} linked from your site or listed in your sitemap return an error: ${list(httpFailed.map((p) => shortUrl(p.url)), 3)}. Fix them, or update links and the sitemap.` }, { critical: httpFailed.length >= 2 && httpFailed.length / attempted.length >= 0.5 });
  const isShell = (p) => p.model.contentWords < 50 && (Boolean(p.facts.appRoot) || p.facts.noscriptJsNotice || p.facts.scripts >= 3);
  // Content counts as missing from the HTML only when the page shows signs of building it with
  // JavaScript. A short static page is thin (scored under content depth), not JavaScript-dependent.
  const jsSigns = (p) => Boolean(p.facts.appRoot) || p.facts.noscriptJsNotice || p.facts.scripts >= 3;
  const hasHtml = (p) => p.model.contentWords >= (p.type === 'contact' ? 15 : 50) || !jsSigns(p);
  if (none) { ua('render.html', NO_PAGES); ua('render.shell', NO_PAGES); }
  else {
    const wt = (p) => (p === home ? 2 : 1);
    const tw = done.reduce((n, p) => n + wt(p), 0);
    const f = done.reduce((n, p) => n + (hasHtml(p) ? wt(p) : 0), 0) / tw;
    const lacking = done.filter((p) => !hasHtml(p));
    add('render.html', 'eval', 5 * f,
      [lacking.length ? `Little or no content in the server-sent HTML: ${list(lacking.map((p) => `${shortUrl(p.url)} (${p.model.contentWords} words)`), 4)}.` : `Every analyzed page has its content in the HTML (homepage: ${home ? home.model.contentWords : '—'} words).`, ...(done.some((p) => p.facts.bodyHidden) ? [`The page body is hidden with an inline style until scripts run (${list(done.filter((p) => p.facts.bodyHidden).map((p) => shortUrl(p.url)), 2)}). The text is in the HTML, so crawlers can read it, but visitors without JavaScript see a blank page.`] : [])],
      { title: 'Put your content in the HTML your server sends', body: `${list(lacking.map((p) => shortUrl(p.url)), 3)} ${lacking.length === 1 ? 'has' : 'have'} almost no text in the HTML your server sends. Many AI crawlers don’t run JavaScript, so they see nothing. Use server-side rendering or static generation, or move the text out of scripts and into the page.` },
      { critical: Boolean(home && !hasHtml(home)) });
    const shells = done.filter(isShell);
    add('render.shell', 'eval', 2 * (1 - shells.length / done.length),
      shells.length ? shells.slice(0, 5).map((p) => `${shortUrl(p.url)} looks like an empty app shell (${p.facts.appRoot ? `${p.facts.appRoot}, ` : ''}${p.model.contentWords} words, ${plural(p.facts.scripts, 'script')})`) : ['No page is an empty JavaScript app shell.'],
      { title: 'Render your pages on the server', body: 'Some pages send an empty HTML shell and build everything with JavaScript. Google can usually render these, but many AI crawlers can’t. Use server-side rendering, static generation or prerendering.' },
      { critical: Boolean(home && isShell(home)) });
  }

  // ===== 7. Credibility (5) =====
  if (none) { ua('credibility.indicators', NO_PAGES); ua('credibility.specificity', NO_PAGES); }
  else {
    const visibleBlocks = done.flatMap((p) => p.facts.blocks.filter((b) => b.c !== 'h'));
    const ind = [];
    const aboutPage = done.find((p) => ['about', 'team'].includes(p.type) && p.model.words >= 100);
    const aboutSec = done.flatMap((p) => p.model.sections).find((s) => /\b(about|our story|who we are|our history|our company|our firm|meet)\b/i.test(s.heading) && s.words >= 100);
    if (aboutPage || aboutSec) ind.push(`about the business (${aboutPage ? shortUrl(aboutPage.url) : `section “${aboutSec.heading}”`})`);
    if (visibleBlocks.some((b) => b.f & F.PERSON) || done.some((p) => p.facts.schema.persons || p.facts.schema.authors || p.facts.authorMeta) || done.some((p) => p.type === 'team' && p.model.words >= 60)) ind.push('named people, roles or authors');
    if (visibleBlocks.some((b) => b.f & F.CRED)) ind.push('licenses, certifications, credentials or memberships');
    const workPage = done.find((p) => p.type === 'work' && p.model.words >= 80);
    const workSec = done.flatMap((p) => p.model.sections).find((s) => s.blocks.some((b) => b.f & F.WORK) && s.words >= 80);
    if (workPage || workSec) ind.push('case studies, projects or portfolio');
    if (done.some((p) => p.facts.testimonialsAttributed || p.facts.schema.reviewsWithAuthor)) ind.push('attributed testimonials or reviews');
    const profileHosts = [...new Set(done.flatMap((p) => p.facts.links).filter((l) => PROFILE_HOSTS.test(l.href) && !sameSite(l.href, homeUrl)).map((l) => { try { return new URL(l.href).hostname.replace(/^www\./, ''); } catch { return null; } }).filter(Boolean))];
    if (profileHosts.length) ind.push(`links to independent profiles (${list(profileHosts, 3)})`);
    const allInd = ['about the business', 'named people, roles or authors', 'licenses, certifications, credentials or memberships', 'case studies, projects or portfolio', 'attributed testimonials or reviews', 'links to independent profiles'];
    const missingInd = allInd.filter((x) => !ind.some((y) => y.startsWith(x)));
    add('credibility.indicators', 'eval', Math.min(4, ind.length),
      [ind.length ? `Found ${ind.length} of 6: ${ind.join('; ')}.` : 'None of the six transparency indicators were found.', missingInd.length ? `Not found: ${list(missingInd, 5)}.` : null],
      { title: 'Show who’s behind the business and evidence of your work', body: `Pick the indicators that fit your business. You don’t need all of them: ${list(missingInd, 4)}. We check that these are present, not that they’re true, so only publish what you can stand behind.` },
      { note: 'Presence only. We can’t verify credentials, testimonials or people.' });
    const credBits = F.HISTORY | F.CRED | F.PERSON | F.WORK | F.TESTIMONIAL;
    const spec = new Set(visibleBlocks.filter((b) => (b.f & credBits) && b.s > 0).map((b) => b.h));
    add('credibility.specificity', 'eval', spec.size >= 2 ? 1 : spec.size ? 0.5 : 0,
      [`${plural(spec.size, 'credibility statement')} with checkable specifics (a year, number, name or place).`],
      { title: 'Make credibility claims specific', body: 'Instead of “experienced and licensed”, say “licensed in New Hampshire since 2009 (license #…)”, name the people and projects, and give years and numbers. Specific claims are more useful and easier to check.' });
  }

  // ===== 8. Metadata (5) =====
  if (none) ['meta.title', 'meta.titleUnique', 'meta.desc', 'meta.descUnique', 'meta.canonical'].forEach((id) => ua(id, NO_PAGES));
  else {
    const brand = nameSources(done)[0]?.name || null;
    const words = (s) => new Set(normText(s).split(' ').filter((w) => w.length >= 4));
    const descriptiveTitle = (p) => {
      const t = (p.facts.title || '').trim();
      if (!t || PLACEHOLDER.test(t)) return false;
      const segs = t.split(/\s+[|–—\-:·•]\s+/).map((x) => x.trim()).filter(Boolean);
      const own = brand ? segs.filter((x) => !namesMatch(x, brand)) : segs;
      if (!own.length) return p === home && t.split(/\s+/).length >= 2; // a homepage may be titled with the site name
      const core = own.join(' ');
      // A one-word label is enough for pages whose function it names (About, Contact, Pricing...).
      const functional = p === home || ['about', 'contact', 'team', 'faq', 'pricing', 'work', 'blog'].includes(p.type) || (p.type === 'service' && pathOf(p.url).split('/').filter(Boolean).length <= 1);
      if (STOCK_TITLE.test(core) || core.split(/\s+/).length < (functional ? 1 : 2)) return false;
      const tw = words(core);
      const ctx = words(`${p.facts.headings.map((h) => h.text).join(' ')} ${p.facts.description || ''} ${p.facts.textSample || ''}`);
      return [...tw].some((w) => ctx.has(w)) || p === home;
    };
    const badT = done.filter((p) => !descriptiveTitle(p));
    add('meta.title', 'eval', 1.5 * (1 - badT.length / done.length),
      [badT.length ? `Missing or not descriptive: ${list(badT.map((p) => `${shortUrl(p.url)}${p.facts.title ? ` (“${p.facts.title.slice(0, 50)}”)` : ' (none)'}`), 3)}.` : `All ${plural(done.length, 'page')} have descriptive titles.`, home?.facts.title ? `Homepage title: “${home.facts.title}” (${home.facts.title.length} characters).` : null],
      { title: 'Give every page a descriptive title', body: 'Each title should say what that page offers, for example “Roof Replacement in Concord, NH | Business Name”, not “Home” or just the business name.' });
    const titled = done.filter((p) => p.facts.title);
    const dups = (key) => { const m = new Map(); for (const p of done) { const v = p.facts[key]; if (v) m.set(v.toLowerCase(), [...(m.get(v.toLowerCase()) || []), shortUrl(p.url)]); } return [...m.values()].filter((x) => x.length > 1); };
    if (done.length < 2) na('meta.titleUnique', 'Only one page was analyzed.');
    else {
      const u = titled.length ? new Set(titled.map((p) => p.facts.title.toLowerCase())).size / titled.length : 0;
      add('meta.titleUnique', 'eval', u === 1 ? 1 : u >= 0.75 ? 0.5 : 0, dups('title').length ? dups('title').slice(0, 3).map((x) => `Same title on ${list(x, 4)}`) : ['Every title is different.'],
        { title: 'Make page titles unique', body: 'Several pages share a title, which makes them hard to tell apart in results and citations. Give each page a title that names its own topic.' });
    }
    const goodDesc = (p) => { const d = (p.facts.description || '').trim(); return d.split(/\s+/).length >= 8 && !PLACEHOLDER.test(d) && d.toLowerCase() !== (p.facts.title || '').trim().toLowerCase(); };
    const badD = done.filter((p) => !goodDesc(p));
    add('meta.desc', 'eval', 1 - badD.length / done.length,
      [badD.length ? `Missing or uninformative: ${list(badD.map((p) => shortUrl(p.url)), 5)}.` : `All ${plural(done.length, 'page')} have informative descriptions.`],
      { title: 'Write informative meta descriptions', body: 'Write one or two plain sentences for each page summarizing what it offers and for whom. Search systems may use it as the summary of your page.' });
    const described = done.filter((p) => p.facts.description);
    if (described.length < 2) na('meta.descUnique', 'Fewer than 2 pages have a description.');
    else {
      const u = new Set(described.map((p) => p.facts.description.toLowerCase())).size / described.length;
      add('meta.descUnique', 'eval', u === 1 ? 0.5 : u >= 0.75 ? 0.25 : 0, dups('description').length ? dups('description').slice(0, 3).map((x) => `Same description on ${list(x, 4)}`) : ['Every description is different.'],
        { title: 'Make meta descriptions unique', body: 'Google calls identical descriptions across a site unhelpful. Write one for each page that describes that page.' });
    }
    const statusOf = new Map();
    for (const p of pages) if (p.fetch?.status) { statusOf.set(normUrl(p.url), p.fetch.hops ? 300 : p.fetch.status); if (p.finalUrl) statusOf.set(normUrl(p.finalUrl), p.fetch.status); }
    for (const l of state.links?.checked || []) if (l.status) statusOf.set(normUrl(l.url), l.status);
    for (const c of state.verify?.canonical || []) if (c.status) statusOf.set(normUrl(c.url), c.hops ? 300 : c.status);
    const canonRes = done.map((p) => {
      const c = p.facts.canonical;
      if (!c) return { p, ok: false, why: 'no canonical tag' };
      if (!/^https?:\/\//i.test(c)) return { p, ok: false, why: `canonical “${c}” isn’t a web address` };
      if (!sameSite(c, homeUrl)) return { p, ok: false, why: `canonical points to another site (${c})` };
      if (normUrl(c) === normUrl(p.finalUrl || p.url)) return { p, ok: true };
      const st = statusOf.get(normUrl(c));
      if (st === undefined) return { p, ok: null };
      return st >= 200 && st < 300 ? { p, ok: true } : { p, ok: false, why: `canonical target ${shortUrl(c)} ${st === 300 ? 'redirects' : `returned ${st}`}` };
    });
    const known = canonRes.filter((x) => x.ok !== null);
    if (!known.length) ua('meta.canonical', 'We couldn’t check where the canonical tags point.');
    else {
      const bad = known.filter((x) => !x.ok);
      add('meta.canonical', 'eval', 1 - bad.length / known.length,
        [bad.length ? list(bad.map((x) => `${shortUrl(x.p.url)}: ${x.why}`), 4) : `All ${plural(known.length, 'page')} have a canonical tag pointing to a working page on this site.`, canonRes.length > known.length ? `${canonRes.length - known.length} canonical target(s) couldn’t be checked and weren’t counted.` : null],
        { title: 'Fix canonical tags', body: 'Each page should have a <link rel="canonical"> with its own preferred address (or the working page it duplicates). Canonicals that are missing, point to another site or point to redirects or errors send the wrong signal.' });
    }
  }

  // ===== 9. Semantic HTML (5) =====
  if (none) ['semantic.h1', 'semantic.headings', 'semantic.landmarks', 'semantic.lang', 'semantic.alt'].forEach((id) => ua(id, NO_PAGES));
  else {
    const goodH1 = (p) => p.facts.headings.some((h) => h.level === 1 && h.c !== 'h' && !STOCK_HEADING.test(h.text.trim()) && h.text.trim().length > 1);
    const noH1 = done.filter((p) => !goodH1(p));
    add('semantic.h1', 'eval', 1 - noH1.length / done.length,
      [noH1.length ? `No descriptive H1: ${list(noH1.map((p) => shortUrl(p.url)), 5)}.` : `Every page has a descriptive H1.`, done.some((p) => p.facts.h1Count > 1) ? 'Some pages have more than one H1 (allowed).' : null],
      { title: 'Give each page one descriptive main heading', body: 'Add an H1 that says what the page is about (not “Welcome”). Text styled to look like a heading without heading tags isn’t recognized.' });
    const skip = (p) => { let prev = 0; for (const h of p.facts.headings.filter((x) => x.c !== 'h')) { if (prev && h.level > prev + 1) return `${shortUrl(p.url)} jumps from H${prev} to H${h.level}`; prev = h.level; } return null; };
    const skips = done.map(skip).filter(Boolean);
    const subH = done.flatMap((p) => p.model.subs.filter((b) => b.l >= 2 && b.t));
    const descr = subH.filter((b) => b.t.split(/\s+/).length >= 2 && !STOCK_HEADING.test(b.t.trim())).length;
    const share = subH.length ? descr / subH.length : 0;
    add('semantic.headings', 'eval', 0.6 * (1 - skips.length / done.length) + 0.9 * (share >= 0.9 ? 1 : share),
      [skips.length ? list(skips, 3) : 'No skipped heading levels.', subH.length ? `${pct(share)} of ${plural(subH.length, 'content subheading')} are descriptive.` : 'No content subheadings (H2–H6).'],
      { title: 'Use headings as a descriptive outline', body: 'Use H2 for sections and H3 for sub-sections without skipping levels, and make each heading say what its section covers rather than using headings for visual size or slogans.' });
    const mainF = done.filter((p) => p.facts.landmarks.main > 0).length / done.length;
    const navOk = done.some((p) => p.facts.landmarks.nav > 0);
    add('semantic.landmarks', 'eval', 0.7 * mainF + (navOk ? 0.3 : 0),
      [mainF === 1 ? 'Every page wraps its content in <main>.' : `No <main> element on ${list(done.filter((p) => !p.facts.landmarks.main).map((p) => shortUrl(p.url)), 4)}.`, navOk ? 'Navigation is marked with <nav>.' : 'No <nav> element found.'],
      { title: 'Mark up main content and navigation', body: 'Wrap each page’s primary content in <main> and menus in <nav>, so software can separate your content from repeated menus and footers.' });
    if (!home) ua('semantic.lang', NO_HOME);
    else add('semantic.lang', 'eval', home.facts.lang ? 0.5 : 0, [home.facts.lang ? `<html lang="${home.facts.lang}">` : 'The <html> element has no lang attribute.'], { title: 'Declare your page language', body: 'Add lang="en" (or your language) to the <html> element.' });
    const imgs = done.reduce((n, p) => n + p.facts.images - p.facts.imagesDecorative, 0);
    const bad = done.reduce((n, p) => n + p.facts.imagesNoAlt + p.facts.imagesBadAlt, 0);
    if (!done.some((p) => p.facts.images)) na('semantic.alt', 'No images on the analyzed pages.');
    else if (!imgs) add('semantic.alt', 'eval', 1, ['Every image is marked decorative.']);
    else {
      const ok = 1 - bad / imgs;
      add('semantic.alt', 'eval', ok >= 0.95 ? 1 : ok, [`${imgs - bad} of ${plural(imgs, 'content image')} have meaningful or intentionally empty alt text.`, ...done.filter((p) => p.facts.imagesNoAlt + p.facts.imagesBadAlt).slice(0, 3).map((p) => `${shortUrl(p.url)}: ${p.facts.imagesNoAlt} without alt, ${p.facts.imagesBadAlt} with filename-like or one-word alt`)],
        { title: 'Write meaningful alt text', body: `${plural(bad, 'image')} ${bad === 1 ? 'has' : 'have'} no alt text, or alt text like “IMG_1234.jpg” or “image”. Describe meaningful images in a few words and give decorative ones alt="".` });
    }
  }

  // ===== 10. Sitemap and indexability (5) =====
  if (!home) ua('index.homeIndex', NO_HOME);
  else {
    const ni = isNoindex(home);
    add('index.homeIndex', 'eval', ni ? 0 : 1.5, ni ? homeDirs.filter((x) => x.d === 'noindex' || x.d === 'none').map(describeDirective) : ['No noindex directive on the homepage.'],
      { title: 'Remove “noindex” from your homepage', body: 'Your homepage tells search engines not to index it, so it can’t appear in Google, Bing or AI Overviews. This is often left over from a site launch; remove it unless you mean to hide the site.' }, { critical: true });
  }
  const innerIdx = others.filter((p) => p.type !== 'legal');
  const noindexInner = innerIdx.filter(isNoindex);
  if (none) ua('index.pagesIndex', NO_PAGES);
  else if (!innerIdx.length) na('index.pagesIndex', 'No inner content pages were analyzed.');
  else add('index.pagesIndex', 'eval', 1 - noindexInner.length / innerIdx.length,
    noindexInner.length ? noindexInner.map((p) => `${shortUrl(p.url)} is marked noindex${p.inSitemap ? ' but listed in your sitemap' : ''}`) : [`None of the ${plural(innerIdx.length, 'inner page')} are marked noindex.`],
    { title: 'Remove “noindex” from important pages', body: `${list(noindexInner.map((p) => shortUrl(p.url)), 3)} ${noindexInner.length === 1 ? 'is' : 'are'} hidden from search with noindex. If ${noindexInner.length === 1 ? 'it describes' : 'they describe'} your services or business, remove it.` });
  const SM_FIX = { title: 'Publish an XML sitemap', body: 'Create an XML sitemap of the pages you want found (WordPress, Squarespace, Wix and Shopify generate one automatically), reference it in robots.txt and submit it in Google Search Console and Bing Webmaster Tools.' };
  if (sitemap.kind === 'ok') add('index.sitemap', 'eval', 1, [`${shortUrl(sitemap.url)} lists ${plural(sitemap.count, 'URL')}${sitemap.index ? ` (index of ${plural(sitemap.childCount, 'sitemap')}; read ${sitemap.childrenRead})` : ''}${sitemap.gzip ? ', gzip-compressed' : ''}.`]);
  else if (sitemap.kind === 'invalid') add('index.sitemap', 'eval', 0.3, [`${shortUrl(sitemap.url)} was found but ${sitemap.reason || 'isn’t a valid sitemap'}.`], { title: 'Fix your XML sitemap', body: 'Your sitemap exists but can’t be read. It must be XML with a <urlset> or <sitemapindex> root listing full page addresses.' });
  else if (sitemap.kind === 'missing') add('index.sitemap', 'eval', 0, [`Checked ${list((sitemap.tried || []).map(shortUrl), 3) || 'common locations'}: no sitemap found.`], SM_FIX);
  else ua('index.sitemap', `We couldn’t read a sitemap${sitemap.error ? ` (${sitemap.error})` : ''}.`);
  if (sitemap.kind === 'missing' || sitemap.kind === 'invalid') na('index.sitemapQuality', 'No usable sitemap (scored in “An XML sitemap is available”).');
  else if (sitemap.kind !== 'ok') ua('index.sitemapQuality', 'The sitemap couldn’t be read.');
  else {
    const fetched = [];
    for (const p of pages) if (p.inSitemap && p.fetch?.status) fetched.push({ url: p.url, status: p.fetch.status, hops: p.fetch.hops, noindex: p.facts ? isNoindex(p) : false, canonical: p.facts?.canonical || null, finalUrl: p.finalUrl || p.url });
    for (const v of state.verify?.sitemap || []) if (v.status) fetched.push(v);
    const good = (x) => /^https:\/\//.test(x.url) && sameSite(x.url, homeUrl) && x.status >= 200 && x.status < 300 && !x.hops && !x.noindex && (!x.canonical || normUrl(x.canonical) === normUrl(x.finalUrl || x.url));
    const q = sitemap.quality || {};
    let partA;
    let evA;
    if (fetched.length) {
      const g = fetched.filter(good).length;
      partA = 0.5 * g / fetched.length;
      const badList = fetched.filter((x) => !good(x)).map((x) => `${shortUrl(x.url)} (${x.status !== 200 && !(x.status >= 200 && x.status < 300) ? `HTTP ${x.status}` : x.hops ? 'redirects' : x.noindex ? 'noindex' : x.canonical && normUrl(x.canonical) !== normUrl(x.finalUrl || x.url) ? 'canonical points elsewhere' : 'not HTTPS on this site'})`);
      evA = `${g} of ${plural(fetched.length, 'sitemap URL')} we fetched are working, indexable, canonical HTTPS pages.${badList.length ? ` Problems: ${list(badList, 3)}.` : ''}`;
    } else {
      const okN = Math.max(0, (q.unique || 0) - (q.offSite || 0) - (q.insecure || 0) - (q.relative || 0));
      partA = q.unique ? 0.5 * okN / q.unique : 0;
      evA = `${okN} of ${q.unique || 0} listed URLs are HTTPS addresses on this site (none could be fetched to check further).`;
    }
    const navPages = pages.filter((p) => p !== pages[0] && p.nav && p.status === 'done' && p.type !== 'legal');
    const knownNav = navPages.filter((p) => p.inSitemap !== null && p.inSitemap !== undefined);
    const partB = knownNav.length ? 0.5 * knownNav.filter((p) => p.inSitemap).length / knownNav.length : home?.inSitemap ? 0.5 : 0;
    const missingNav = knownNav.filter((p) => !p.inSitemap).map((p) => shortUrl(p.url));
    add('index.sitemapQuality', 'eval', partA + partB,
      [evA, knownNav.length ? `${knownNav.length - missingNav.length} of ${plural(knownNav.length, 'navigation page')} are listed in the sitemap.${missingNav.length ? ` Missing: ${list(missingNav, 3)}.` : ''}` : null, q.duplicates ? `${plural(q.duplicates, 'duplicate entry', 'duplicate entries')}.` : null],
      { title: 'Clean up your sitemap', body: 'List only the final, working, indexable HTTPS addresses of your pages (no redirects, noindexed pages or pages whose canonical points elsewhere), and make sure your main navigation pages are included.' });
  }
  if (robots.kind === 'ok' || robots.kind === 'html') add('index.robotsRef', 'eval', robots.sitemaps?.length ? 0.5 : 0, robots.sitemaps?.length ? robots.sitemaps.slice(0, 3).map((s) => `Sitemap: ${s}`) : ['robots.txt has no Sitemap line.'],
    { title: 'Reference your sitemap in robots.txt', body: 'Add “Sitemap: https://yourdomain/sitemap.xml” to robots.txt so every crawler can find it.' });
  else if (['missing', 'forbidden', 'malformed'].includes(robots.kind)) add('index.robotsRef', 'eval', 0, ['There’s no usable robots.txt to reference a sitemap from.'], { title: 'Reference your sitemap in robots.txt', body: 'Create a plain-text robots.txt with a “Sitemap:” line giving your sitemap’s full address.' });
  else ua('index.robotsRef', 'robots.txt couldn’t be read.');

  // ===== 11. Internal linking (5) =====
  if (!home) ['links.discover', 'links.broken'].forEach((id) => ua(id, NO_HOME));
  else {
    const homeKey = normUrl(homeUrl);
    const internal = [...new Set(home.facts.links.filter((l) => sameSite(l.href, homeUrl)).map((l) => normUrl(l.href)))].filter((h) => h !== homeKey && h !== normUrl(state.start));
    const single = internal.length === 0 && (sitemap.kind !== 'ok' || (sitemap.count || 0) <= 1);
    if (single) na('links.discover', 'Single-page site: no other pages are linked and the sitemap lists at most one URL.');
    else {
      const part1 = internal.length >= 5 ? 1 : internal.length >= 2 ? 0.5 : 0;
      const homeTypes = new Set(home.facts.links.filter((l) => sameSite(l.href, homeUrl)).map((l) => classifyUrl(l.href, l.text)));
      const existing = ['service', 'about', 'contact'].filter((t) => homeTypes.has(t) || (state.site?.discovery?.byType?.[t] || 0) > 0);
      const linked = existing.filter((t) => homeTypes.has(t));
      const part2 = existing.length ? linked.length / existing.length : part1;
      add('links.discover', 'eval', part1 + part2,
        [`The homepage links to ${plural(internal.length, 'other page')} with ordinary links.`, existing.length ? `Key pages linked from the homepage: ${linked.length ? linked.join(', ') : 'none'}${existing.length > linked.length ? `; not linked: ${existing.filter((t) => !linked.includes(t)).join(', ')}` : ''}.` : null],
        { title: 'Link to your key pages from the homepage', body: 'Crawlers find pages through ordinary <a href> links. Link your main service, about and contact pages from the homepage navigation or body, not only through scripts, buttons or forms.' });
    }
    const analyzedUrls = new Set(pages.flatMap((p) => [p.url, p.finalUrl].filter(Boolean).map(normUrl)));
    const checked = (state.links?.checked || []).filter((x) => x.status && ![401, 402, 403, 429].includes(x.status) && !analyzedUrls.has(normUrl(x.url)));
    if (!state.links) ua('links.broken', 'Link checking didn’t run.');
    else if (!checked.length) na('links.broken', 'No other internal links to check.');
    else {
      const broken = checked.filter((x) => x.status >= 400);
      add('links.broken', 'eval', 1.5 * (1 - broken.length / checked.length),
        broken.length ? broken.slice(0, 6).map((x) => `${shortUrl(x.url)} returned ${x.status}${x.from ? ` (linked from ${shortUrl(x.from)})` : ''}`) : [`All ${plural(checked.length, 'internal link')} we tested work.`],
        { title: 'Fix broken internal links', body: `${plural(broken.length, 'link')} lead${broken.length === 1 ? 's' : ''} to missing pages: ${list(broken.map((x) => shortUrl(x.url)), 3)}. Update or remove them, or redirect the old addresses.` });
    }
  }
  if (none) ua('links.anchor', NO_PAGES);
  else {
    const internalLinks = done.flatMap((p) => p.facts.links.filter((l) => sameSite(l.href, homeUrl)));
    if (!internalLinks.length) na('links.anchor', 'No internal links found.');
    else {
      const generic = internalLinks.filter((l) => { const t = (l.text || '').trim(); return !t || GENERIC_ANCHOR.test(t) || /^https?:\/\//i.test(t); });
      const ratio = generic.length / internalLinks.length;
      add('links.anchor', 'eval', ratio <= 0.1 ? 1.5 : ratio <= 0.3 ? 0.75 : 0, [`${pct(ratio)} of ${plural(internalLinks.length, 'internal link')} have empty or generic text such as “Learn more”.`],
        { title: 'Use descriptive link text', body: 'Many links say “Learn more” or have no text (icon or image links without alt text). Text such as “Our roof repair services” tells crawlers and visitors what’s on the other side.' });
    }
  }

  // ===== 12. Performance (3) =====
  if (!home) ['perf.server', 'perf.weight', 'perf.blocking'].forEach((id) => ua(id, NO_HOME));
  else {
    const t = state.site?.ttfb;
    if (!Number.isFinite(t)) ua('perf.server', 'The server response time couldn’t be measured.');
    else add('perf.server', 'eval', t < 600 ? 1 : t < 1500 ? 0.5 : 0,
      [`Server response time: about ${t} ms (the faster of ${plural((state.site.ttfbSamples || [t]).length, 'measurement')}; redirects and our DNS checks excluded).`, home.fetch?.hops ? `The homepage also redirected ${plural(home.fetch.hops, 'time')} before loading.` : null],
      { title: 'Speed up your server response', body: 'Your server takes a while to start responding. Page caching, a CDN or better hosting usually helps. This is a simple measurement from one location; use PageSpeed Insights for real-user data.' }, { note: 'Measured from one Cloudflare location. Not Core Web Vitals.' });
    const kb = Math.round((home.fetch?.bytes || 0) / 1024);
    const enc = home.fetch?.encoding;
    add('perf.weight', 'eval', (kb <= 400 ? 0.5 : kb <= 1200 ? 0.25 : 0) + (enc || kb < 10 ? 0.5 : 0),
      [`Homepage HTML is about ${kb} KB${home.fetch?.truncated ? ' (cut off at our 2 MB limit)' : ''}, ${enc ? `sent with ${enc} compression` : kb < 10 ? 'small enough that compression barely matters' : 'sent uncompressed'}.`],
      { title: kb > 400 ? 'Trim your page’s HTML' : 'Turn on compression', body: kb > 400 ? 'The homepage HTML is unusually large, often from inline data or page-builder markup. Large pages load slowly and may be cut off by crawlers.' : 'Enable gzip or Brotli compression on your server or CDN; it typically shrinks HTML by 70% or more.' });
    const b = home.facts.blockingScripts;
    const imgR = home.facts.images ? home.facts.imagesNoSize / home.facts.images : 0;
    add('perf.blocking', 'eval', (b <= 2 ? 0.5 : b <= 5 ? 0.25 : 0) + (imgR <= 0.2 ? 0.5 : imgR <= 0.5 ? 0.25 : 0),
      [`${plural(b, 'script')} in <head> load without async or defer.`, home.facts.images ? `${home.facts.images - home.facts.imagesNoSize} of ${plural(home.facts.images, 'homepage image')} set width and height.` : 'No images on the homepage.'],
      { title: 'Reduce render-blocking scripts and set image sizes', body: 'Add async or defer to scripts in the page head where possible, and give images width and height attributes so the layout doesn’t jump while loading.' });
  }

  return buildReport({ state, checks, crawlerTable, crawlerState, home, done, pages, robots, sitemap, geo, homeDirs, googleNoSnippet, bingNoArchive, bingNoCache, isShell, hasHtml, noindexInner, innerIdx, attempted, httpFailed });
}

// ---------- platforms, ceilings and the report ----------

function platformStatus(ctx) {
  const { crawlerState, home, robots, homeDirs, googleNoSnippet, bingNoArchive, bingNoCache } = ctx;
  return PLATFORMS.map((pl) => {
    const cs = crawlerState[pl.crawler] || { allowed: null };
    const reasons = [];
    let status = 'permitted';
    if (cs.allowed === null) { status = 'unknown'; reasons.push(cs.reason || (robots.challenge ? 'a firewall answered instead of robots.txt' : 'robots.txt couldn’t be read')); }
    else if (cs.allowed === false || cs.homeBlocked) { status = 'restricted'; reasons.push(cs.reason || `robots.txt disallows ${pl.crawler}${cs.allowed === false ? '' : ' from the homepage'}`); }
    else if (cs.allowed === 'partial') reasons.push(`robots.txt disallows ${pl.crawler} from some key pages`);
    if (home) {
      if (pl.id === 'google' && (noindexFor(home, forGoogle))) { status = 'restricted'; reasons.push('the homepage is marked noindex'); }
      if (pl.id === 'google' && googleNoSnippet) { status = 'restricted'; reasons.push('nosnippet keeps the homepage out of AI Overviews and AI Mode'); }
      if (pl.id === 'bing' && noindexFor(home, forBing)) { status = 'restricted'; reasons.push('the homepage is marked noindex'); }
      if (pl.id === 'bing' && bingNoArchive) { status = 'restricted'; reasons.push('noarchive excludes the homepage from Copilot answers'); }
      if (pl.id === 'bing' && bingNoCache && status === 'permitted') reasons.push('nocache limits Copilot to a link, title and snippet');
      if (!['google', 'bing'].includes(pl.id) && homeDirs.some((x) => x.who === 'robots' && (x.d === 'noindex' || x.d === 'none'))) reasons.push('the homepage is marked noindex, which many search systems honor');
    } else if (status === 'permitted') reasons.push('the homepage couldn’t be analyzed for page-level directives');
    if (status === 'permitted') reasons.unshift('robots.txt permits its crawler');
    return { id: pl.id, name: pl.name, crawler: pl.crawler, major: pl.major, status, reasons, documents: pl.documents };
  });
}

function evaluateGates(ctx, platforms) {
  const { robots, home, done, isShell, hasHtml, noindexInner, innerIdx, attempted, httpFailed, pages } = ctx;
  const st = Object.fromEntries(platforms.map((p) => [p.id, p.status]));
  const restrictedOthers = ['bing', 'chatgpt', 'perplexity'].filter((id) => st[id] === 'restricted').length;
  const active = new Set();
  if (robots.kind === 'error' && !robots.rateLimited) active.add('robots-unreachable');
  if (home && noindexFor(home, (w) => w === 'robots')) active.add('home-noindex');
  if (['google', 'bing', 'chatgpt', 'perplexity'].every((id) => st[id] === 'restricted')) active.add('all-major-restricted');
  if (st.google === 'restricted') active.add('google-restricted');
  if (restrictedOthers >= 3) active.add('majors-restricted-3');
  else if (restrictedOthers === 2) active.add('majors-restricted-2');
  if (home && isShell(home)) active.add('home-shell');
  if (done.length && done.filter((p) => !hasHtml(p)).length / done.length >= 0.5) active.add('content-needs-js');
  if (noindexInner.length >= 2 && noindexInner.length / innerIdx.length >= 0.5) active.add('pages-noindex');
  const selected = pages.filter((p) => p.status === 'done' || p.status === 'error');
  void attempted;
  if (httpFailed.length >= 2 && selected.length && httpFailed.length / selected.length >= 0.5) active.add('retrieval-failures');
  return GATES.filter((g) => active.has(g.id)).map((g) => ({ ...g }));
}

function buildReport(ctx) {
  const { state, checks, crawlerTable, done, pages, geo } = ctx;
  const evaluated = checks.filter((c) => c.status !== 'unavailable' && c.status !== 'na');
  const unavailable = checks.filter((c) => c.status === 'unavailable');
  const applicableMax = checks.filter((c) => c.status !== 'na').reduce((n, c) => n + c.max, 0);
  const evaluatedMax = evaluated.reduce((n, c) => n + c.max, 0);
  const unavailableMax = unavailable.reduce((n, c) => n + c.max, 0);
  const earned = evaluated.reduce((n, c) => n + c.earned, 0);
  const coverage = applicableMax ? evaluatedMax / applicableMax : 0;
  const homeOk = pages[0]?.status === 'done';

  const platforms = platformStatus(ctx);
  const gates = evaluateGates(ctx, platforms);
  const ceiling = gates.length ? Math.min(...gates.map((g) => g.ceiling)) : 100;

  let status = 'definitive';
  let withheld = null;
  if (!homeOk) { status = 'withheld'; withheld = `We couldn’t analyze your homepage${pages[0]?.reason ? ` (${pages[0].reason})` : ''}, so there isn’t enough information for a fair overall grade.`; }
  else if (coverage < COVERAGE.withhold) { status = 'withheld'; withheld = `We could verify only ${pct(coverage)} of the applicable checks, which isn’t enough for a fair overall grade.`; }
  else if (coverage < COVERAGE.definitive) status = 'provisional';

  const raw = evaluatedMax ? (100 * earned) / evaluatedMax : 0;
  let scoreVal = null;
  let capped = null;
  if (status !== 'withheld' && evaluatedMax) {
    scoreVal = Math.round(raw);
    if (scoreVal > ceiling) { capped = { from: scoreVal, to: ceiling }; scoreVal = ceiling; }
    if (unavailable.length && scoreVal > 99) scoreVal = 99;
  }
  const range = applicableMax ? {
    low: Math.min(ceiling, Math.round((100 * earned) / applicableMax)),
    high: Math.min(ceiling, unavailable.length ? 99 : 100, Math.round((100 * (earned + unavailableMax)) / applicableMax)),
  } : null;

  const criticalChecks = checks.filter((c) => c.critical);
  const criticals = [
    ...gates.map((g) => ({ kind: 'ceiling', id: g.id, title: g.when, why: g.why, ceiling: g.ceiling })),
    ...criticalChecks.map((c) => ({ kind: 'check', id: c.id, title: c.label, why: c.evidence[0] || '' })),
  ];
  let rating = scoreVal === null ? null : ratingFor(scoreVal);
  if (rating === 'Exceptional' && (status !== 'definitive' || criticals.length)) rating = 'Strong';

  const analyzed = done.length;
  const selected = pages.length;
  const discovery = state.site?.discovery || { discovered: 0, selected };
  const unavailablePages = pages.filter((p) => p.status === 'error' || p.status === 'skipped').length;
  const contentDiscovered = discovery.eligible ?? discovery.discovered ?? 0;
  let confidence = 'Moderate';
  if (status === 'withheld') confidence = 'Low';
  else if (status === 'definitive' && analyzed / Math.max(1, selected) >= 0.8 && (analyzed >= 5 || analyzed >= contentDiscovered + 1)) confidence = 'High';

  const categories = CATEGORIES.map((cat) => {
    const lst = checks.filter((c) => c.cat === cat.id);
    const ev = lst.filter((c) => c.status !== 'unavailable' && c.status !== 'na');
    const max = ev.reduce((n, c) => n + c.max, 0);
    const got = ev.reduce((n, c) => n + c.earned, 0);
    const ratio = max ? got / max : null;
    return {
      id: cat.id, name: cat.name, weight: cat.max, why: cat.why,
      earned: r1(got), evaluatedMax: r1(max), ratio, level: ratio === null ? 'none' : ratio >= 0.8 ? 'good' : ratio >= 0.5 ? 'fair' : 'poor',
      unavailable: lst.filter((c) => c.status === 'unavailable').length,
      checks: lst.map(({ cat: _c, fix, ...c }) => ({ ...c, recoverable: c.status === 'warn' || c.status === 'fail' ? r2(c.max - c.earned) : 0 })),
    };
  });
  const counts = { pass: 0, warn: 0, fail: 0, unavailable: 0, na: 0 };
  checks.forEach((c) => { counts[c.status]++; });

  // Recommendations: one per fix group, points on the 100-point scale, ceilings attached.
  const scale = evaluatedMax ? 100 / evaluatedMax : 1;
  const gateFixes = { 'robots-unreachable': ['crawlers.robots'], 'home-noindex': ['index.homeIndex'], 'google-restricted': ['crawlers.bot-Googlebot', 'crawlers.snippet', 'index.homeIndex'], 'all-major-restricted': ['crawlers.bot-Googlebot', 'crawlers.bot-Bingbot', 'crawlers.bot-OAI-SearchBot', 'crawlers.bot-PerplexityBot'], 'majors-restricted-3': ['crawlers.bot-Bingbot', 'crawlers.bot-OAI-SearchBot', 'crawlers.bot-PerplexityBot'], 'majors-restricted-2': ['crawlers.bot-Bingbot', 'crawlers.bot-OAI-SearchBot', 'crawlers.bot-PerplexityBot', 'crawlers.snippet'], 'home-shell': ['render.shell', 'render.html'], 'content-needs-js': ['render.html'], 'pages-noindex': ['index.pagesIndex'], 'retrieval-failures': ['render.status'] };
  const merged = [];
  const byGroup = new Map();
  for (const c of checks) {
    if (!c.fix || (c.status !== 'fail' && c.status !== 'warn')) continue;
    const lost = c.max - c.earned;
    const key = c.fix.group || c.id;
    const prev = byGroup.get(key);
    if (prev) { prev.lost += lost; prev.critical = prev.critical || c.critical; prev.checks.push(c.id); continue; }
    const r = { key, cat: c.cat, lost, critical: c.critical, title: c.fix.title, body: c.fix.body, category: CATEGORIES.find((x) => x.id === c.cat).name, check: c.label, checks: [c.id], basis: c.basis, evidence: c.evidence.slice(0, 4), order: merged.length };
    byGroup.set(key, r);
    merged.push(r);
  }
  for (const r of merged) r.ceilings = gates.filter((g) => (gateFixes[g.id] || []).some((id) => r.checks.includes(id))).map((g) => g.id);
  const recs = merged
    .map(({ cat, lost, critical, key, ...r }) => {
      const points = r1(lost * scale);
      const priority = critical || r.ceilings.length || points >= 3 ? 'high' : points >= 1.5 ? 'medium' : 'low';
      return { priority, points, critical: Boolean(critical), ...r };
    })
    .sort((a, b) => ['high', 'medium', 'low'].indexOf(a.priority) - ['high', 'medium', 'low'].indexOf(b.priority) || b.points - a.points || a.order - b.order)
    .map(({ order, ...r }) => r);
  const held = capped ? capped.from - capped.to : 0;
  const recoverable = scoreVal === null ? null : r1(Math.min(100 - scoreVal, recs.reduce((n, r) => n + r.points, 0) + held));
  const highPoints = r1(recs.filter((r) => r.priority === 'high').reduce((n, r) => n + r.points, 0));

  // Strengths and deficiencies come only from scored checks, never invented.
  const strengths = checks.filter((c) => c.status === 'pass' && c.max >= 1).sort((a, b) => b.max - a.max).slice(0, 6).map((c) => ({ id: c.id, label: c.label, evidence: c.evidence[0] || '' }));
  const deficiencies = checks.filter((c) => c.status === 'fail' || c.status === 'warn').sort((a, b) => (b.max - b.earned) - (a.max - a.earned)).slice(0, 8).map((c) => ({ id: c.id, label: c.label, lost: r1((c.max - c.earned) * scale), evidence: c.evidence[0] || '' }));

  const limitations = [];
  const skipped = pages.filter((p) => p.status === 'skipped');
  if (skipped.length) limitations.push(`${plural(skipped.length, 'page')} ${skipped.length === 1 ? 'was' : 'were'} not analyzed because robots.txt asks crawlers like ours not to visit ${skipped.length === 1 ? 'it' : 'them'}.`);
  const failed = pages.filter((p) => p.status === 'error');
  if (failed.length) limitations.push(`${plural(failed.length, 'page')} couldn’t be retrieved (${[...new Set(failed.map((p) => p.reason))].join(', ')}).`);
  if (pages.some((p) => p.failure === 'refused')) limitations.push('Your server refused some of our requests (access denied or rate limited). Search crawlers may be treated differently, so those pages were left out rather than counted as errors.');
  if (state.site?.challenge) limitations.push('A firewall or bot-protection service challenged our tester. AI crawlers may be challenged the same way; check that your security settings allow verified search crawlers.');
  if (pages.some((p) => p.fetch?.truncated)) limitations.push('At least one page was larger than our 2 MB limit, so only its first 2 MB was analyzed.');
  if (unavailable.length) limitations.push(`${plural(unavailable.length, 'check')} couldn’t be verified and ${unavailable.length === 1 ? 'is' : 'are'} excluded from the score (see the score range).`);
  limitations.push(`We analyzed ${plural(analyzed, 'page')} chosen to represent the site, not every page.`);
  limitations.push('We read the HTML your server sends, as most AI crawlers do. We don’t run JavaScript.');
  limitations.push('robots.txt shows what crawlers are permitted to do. It can’t confirm that a crawler actually reaches your site, and we can’t see settings inside Google Search Console or Bing Webmaster Tools.');
  limitations.push('Content checks are programmatic indicators of structure and specificity. They don’t judge accuracy or quality, and no test can guarantee being cited by AI tools.');

  return {
    version: REPORT_VERSION,
    methodology: VERSION,
    url: state.input,
    finalUrl: state.site?.homeUrl || state.start,
    analyzedAt: state.finishedAt || Date.now(),
    score: scoreVal,
    grade: scoreVal === null ? null : gradeFor(scoreVal),
    rating,
    status,
    withheld,
    range,
    capped,
    ceilings: gates,
    coverage: Math.round(coverage * 100),
    confidence,
    earned: r2(earned), evaluatedMax: r2(evaluatedMax), applicableMax: r2(applicableMax), unavailableMax: r2(unavailableMax),
    counts, categories, platforms, criticals, strengths, deficiencies,
    recommendations: recs, recoverable, highPoints,
    crawlers: crawlerTable,
    robotsStatus: state.site?.robots?.kind || 'unavailable',
    robots: { kind: state.site?.robots?.kind || 'unavailable', status: state.site?.robots?.status ?? null, rateLimited: Boolean(state.site?.robots?.rateLimited), failure: state.site?.robots?.failure || null },
    geo,
    discovery: { discovered: discovery.discovered ?? 0, eligible: discovery.eligible ?? 0, sitemapUrls: discovery.sitemapUrls ?? 0, selected, analyzed, unavailable: unavailablePages, hubAdded: discovery.hubAdded ?? 0 },
    pagesAnalyzed: analyzed,
    pagesPlanned: selected,
    pages: pages.map((p) => ({ url: p.url, type: p.type, source: p.source || null, status: p.status, reason: p.reason || null, httpStatus: p.fetch?.status ?? null, words: p.model ? p.model.words : null })),
    limitations,
    summary: summarize(scoreVal, status, withheld, categories, recs, gates),
  };
}

function summarize(score, status, withheld, categories, recs, gates) {
  if (withheld) return 'Here is everything we could verify. Crawler access and the other findings below still apply.';
  const lower = (n) => (/^AI /.test(n) ? n : n.charAt(0).toLowerCase() + n.slice(1));
  const strong = categories.filter((c) => c.level === 'good').map((c) => lower(c.name));
  const weak = categories.filter((c) => c.level === 'poor').map((c) => lower(c.name));
  const highs = recs.filter((r) => r.priority === 'high').length;
  let s;
  if (score >= 95) s = 'Your website is exceptionally well prepared for AI search.';
  else if (score >= 85) s = 'Your website is strongly prepared for AI search.';
  else if (score >= 70) s = 'Your website covers many of the fundamentals for AI search, with clear room to improve.';
  else if (score >= 50) s = 'Your website has some fundamentals in place, but several gaps make it harder for AI search tools to find, read and cite.';
  else s = 'Your website has significant gaps that make it hard for AI search tools to find, read and cite.';
  if (gates.length) s += ` The score is capped because ${gates[0].when.charAt(0).toLowerCase()}${gates[0].when.slice(1)}`;
  if (strong.length) s += ` Strongest areas: ${strong.slice(0, 3).join(', ')}.`;
  if (weak.length) s += ` Needs the most work: ${weak.slice(0, 3).join(', ')}.`;
  if (highs) s += ` ${highs} high-priority ${highs === 1 ? 'fix' : 'fixes'} would make the biggest difference.`;
  if (status === 'provisional') s += ' This grade is provisional because some checks couldn’t be verified.';
  return s;
}
