// AI Search Readiness Test page. Starts a scan, drives it step by step (each step is one
// small server request, so the progress shown is real), then renders the report.
// Everything that came from a scanned website is inserted with textContent, never as HTML.
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const form = $('#astForm');
  if (!form) return;
  const input = $('#astUrl');
  const go = $('#astGo');
  const errorBox = $('#astError');
  const run = $('#astRun');
  const results = $('#astResults');
  const cta = $('#astCta');
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let busy = false;

  /* ---------- Helpers ---------- */
  const h = (tag, props = {}, ...kids) => {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (v === null || v === undefined || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k === 'style') el.setAttribute('style', v);
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids.flat()) if (kid !== null && kid !== undefined && kid !== false) el.append(kid instanceof Node ? kid : String(kid));
    return el;
  };
  const svg = (markup) => { const t = document.createElement('template'); t.innerHTML = markup; return t.content.firstChild; }; // static icons only
  const chev = () => svg('<svg class="chev" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 6l5 5 5-5" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>');
  const arrow = () => svg('<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h15M13 5l7 7-7 7" fill="none" stroke="currentColor" stroke-width="2.4"/></svg>');
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } };
  const pathOf = (u) => { try { const x = new URL(u); return x.pathname + x.search; } catch { return u; } };
  const fmtPts = (n) => (Math.round(n * 10) / 10).toString();
  const level = (ratio) => (ratio === null || ratio === undefined ? 'none' : ratio >= 0.8 ? 'good' : ratio >= 0.5 ? 'fair' : 'poor');
  const STATUS = { pass: 'Passed', warn: 'Partial credit', fail: 'Failed', unavailable: 'Couldn’t verify', na: 'Not applicable' };

  async function api(path, body) {
    const res = await fetch(path, body === undefined
      ? { headers: { accept: 'application/json' } }
      : { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify(body) });
    let data = {};
    try { data = await res.json(); } catch {}
    if (!res.ok) throw Object.assign(new Error(data.error || 'Something went wrong. Please try again.'), { status: res.status });
    return data;
  }

  /* ---------- Flow ---------- */
  function showError(msg) {
    errorBox.textContent = msg;
    run.hidden = true;
    input.setAttribute('aria-invalid', 'true');
    input.focus();
  }

  function setBusy(on) {
    busy = on;
    go.disabled = on;
    input.readOnly = on;
  }

  function showProgress(p, host) {
    run.hidden = false;
    $('.ast-run-host', run).textContent = host;
    const pct = p && p.total ? Math.min(1, p.done / p.total) : 0.04;
    const bar = $('.ast-bar', run);
    bar.style.setProperty('--p', Math.max(0.04, pct).toFixed(3));
    bar.setAttribute('aria-valuenow', Math.round(pct * 100));
    $('#astRunLabel').textContent = p ? `${p.label}…` : 'Starting…';
    const list = $('#astRunPages');
    list.replaceChildren(...((p && p.pages) || []).map((pg) => h('li', { class: `is-${pg.status}`, title: pg.path, text: pg.path })));
  }

  async function start(raw) {
    if (busy) return;
    errorBox.textContent = '';
    input.removeAttribute('aria-invalid');
    const value = raw.trim();
    if (!value) return showError('Enter your website address, like yourbusiness.com.');
    setBusy(true);
    results.hidden = true;
    cta.hidden = true;
    const host = hostOf(/^https?:\/\//i.test(value) ? value : `https://${value}`);
    showProgress(null, host);
    run.scrollIntoView({ behavior: still ? 'auto' : 'smooth', block: 'center' });
    try {
      const first = await api('/api/scan', { url: value });
      await follow(first, host);
    } catch (err) {
      showError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function follow(data, host) {
    let tries = 0;
    while (data.status === 'running') {
      showProgress(data.progress, host);
      try {
        data = await api(`/api/scan/${data.id}/step`, {});
        tries = 0;
      } catch (err) {
        if (err.status && err.status < 500) throw err;
        if (++tries > 2) throw new Error('We lost the connection while testing. Please try again.');
        await sleep(1200 * tries);
      }
    }
    if (data.status === 'failed') throw new Error(data.error || 'This test didn’t finish. Please run it again.');
    showProgress({ done: 1, total: 1, label: 'Done', pages: [] }, host);
    run.hidden = true;
    render(data.id, data.report);
  }

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    start(input.value);
  });

  /* ---------- Report ---------- */
  const BASIS = { documented: 'Documented requirement', practice: 'Recommended practice', heuristic: 'Ignite indicator' };
  const STATE_TEXT = { definitive: 'Definitive grade', provisional: 'Provisional grade', withheld: 'No grade' };
  const PLATFORM_TEXT = { permitted: 'Permitted', restricted: 'Restricted', unknown: 'Unknown' };
  const PLATFORM_CLS = { permitted: 'pass', restricted: 'fail', unknown: 'unavailable' };

  function render(id, r) {
    const v2 = r.version >= 2;
    const status = r.status || (r.score === null ? 'withheld' : 'definitive');
    const lvl = r.score === null ? 'none' : level(r.score / 100);
    const url = new URL(location.href);
    url.searchParams.set('report', id);
    url.searchParams.delete('url');
    history.replaceState(null, '', url);
    const shareUrl = `${location.origin}${location.pathname}?report=${id}`;

    const ring = h('div', { class: `ast-ring lvl-${lvl}` });
    ring.append(svg('<svg viewBox="0 0 120 120" aria-hidden="true"><circle class="track" cx="60" cy="60" r="52"/><circle class="arc" cx="60" cy="60" r="52"/></svg>'));
    ring.append(h('div', { class: 'ast-ring-v' },
      h('b', { text: r.score === null ? '—' : String(r.score) }),
      h('span', { text: r.score === null ? 'No grade' : 'out of 100' }),
      r.grade ? h('span', { class: 'ast-grade', text: r.grade, 'aria-hidden': 'true' }) : null));
    ring.setAttribute('role', 'img');
    ring.setAttribute('aria-label', r.score === null ? 'Overall score withheld' : `AI Search Readiness Score ${r.score} out of 100, grade ${r.grade}${r.rating ? `, ${r.rating}` : ''}${v2 ? `, ${STATE_TEXT[status].toLowerCase()}` : ", methodology version 1"}`);

    const date = new Date(r.analyzedAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
    const copyBtn = h('button', { class: 'btn btn-line', type: 'button', text: 'Copy report link' });
    copyBtn.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(shareUrl); copyBtn.textContent = 'Link copied'; } catch { copyBtn.textContent = shareUrl; }
      setTimeout(() => { copyBtn.textContent = 'Copy report link'; }, 2400);
    });
    const again = h('button', { class: 'btn btn-line', type: 'button', text: 'Test another website' });
    again.addEventListener('click', reset);

    const rangeText = r.range && r.range.high !== r.range.low ? `${r.range.low}–${r.range.high}` : null;
    const d = r.discovery;
    const head = h('div', { class: 'ast-head' }, ring, h('div', {},
      h('div', { class: 'ast-meta-top' },
        h('span', { class: 'kick', style: 'margin:0', text: 'AI Search Readiness Score' }),
        r.rating ? h('span', { class: `ast-rating lvl-${lvl}`, text: r.rating }) : null,
        v2 ? h('span', { class: `ast-state s-${status}`, text: STATE_TEXT[status] }) : null),
      h('h2', { class: 'ast-site', text: hostOf(r.finalUrl || r.url) }),
      !v2 ? h('p', { class: 'ast-withheld', text: 'This report was produced with an earlier version of our methodology (version 1). Run the test again to see your results under the current methodology.' }) : null,
      r.withheld ? h('p', { class: 'ast-withheld', text: r.withheld }) : null,
      status === 'provisional' ? h('p', { class: 'ast-withheld', text: `This grade is provisional: we could verify ${r.coverage}% of the applicable checks. Depending on what we couldn’t check, your score would fall between ${r.range.low} and ${r.range.high}.` }) : null,
      h('p', { class: 'ast-summary', text: r.summary }),
      h('p', { class: 'ast-facts' },
        h('span', {}, 'Analyzed ', h('b', { text: date })),
        h('span', {}, h('b', { text: `${r.pagesAnalyzed} of ${r.pagesPlanned}` }), r.pagesPlanned === 1 ? ' page' : ' pages'),
        h('span', {}, 'Coverage ', h('b', { text: `${r.coverage}%` })),
        rangeText ? h('span', {}, 'Score range ', h('b', { text: rangeText })) : null,
        h('span', {}, 'Confidence ', h('b', { text: r.confidence })),
        h('span', {}, 'Methodology ', h('b', { text: v2 ? `v${r.methodology}` : 'v1' })),
        h('span', {}, 'Submitted ', h('b', { text: r.url }))),
      h('div', { class: 'ast-actions' }, again, copyBtn)));

    const c = r.counts;
    const counts = h('div', { class: 'ast-counts', role: 'list', 'aria-label': 'Check results' },
      ...[['pass', 'Passed'], ['warn', 'Partial'], ['fail', 'Failed'], ['unavailable', 'Couldn’t verify'], ['na', 'Not applicable']].map(([k, label]) =>
        h('div', { role: 'listitem' }, h('b', {}, h('i', { class: `st st-${k}`, 'aria-hidden': 'true' }), String(c[k])), h('span', { text: label }))));

    // Critical warnings: score ceilings and critical findings.
    const crit = r.criticals || [];
    const critBlock = crit.length ? h('div', { class: 'ast-crit', role: 'region', 'aria-label': 'Critical findings' },
      h('h2', { text: crit.some((x) => x.kind === 'ceiling') ? 'Critical findings that cap your score' : 'Critical findings' }),
      h('ul', {}, ...crit.map((x) => h('li', {},
        h('b', { text: x.kind === 'ceiling' ? `${x.title} Score capped at ${x.ceiling}.` : x.title }),
        x.why ? h('span', { text: ` ${x.why}` }) : null)))) : null;

    // Platform eligibility indicators.
    const platBlock = r.platforms ? h('div', { class: 'ast-block' },
      h('h2', { text: 'AI search platform eligibility' }),
      h('p', { text: 'Whether each platform’s crawler and page-level directives permit your site to be used. This shows what your settings allow, not whether a platform has actually indexed or cited you.' }),
      h('div', { class: 'ast-plats', role: 'list' }, ...r.platforms.map((p) => h('div', { class: `ast-plat pl-${p.status}`, role: 'listitem' },
        h('div', { class: 'ast-plat-h' }, h('b', { text: p.name }), h('span', { class: 'ast-allow' }, h('i', { class: `st st-${PLATFORM_CLS[p.status]}`, 'aria-hidden': 'true' }), PLATFORM_TEXT[p.status])),
        h('small', { text: `${p.crawler}${p.major ? '' : ' · not used for score ceilings'}` }),
        h('p', { text: p.reasons.join('; ') })))))
      : null;

    // Strengths and deficiencies, taken only from scored checks.
    const sd = r.strengths ? h('div', { class: 'ast-block ast-sd' },
      h('div', {}, h('h2', { text: 'Strengths' }), r.strengths.length ? h('ul', { class: 'ast-sdl' }, ...r.strengths.map((x) => h('li', {}, h('b', { text: x.label }), h('span', { text: x.evidence })))) : h('p', { text: 'No category passed in full yet.' })),
      h('div', {}, h('h2', { text: 'Main gaps' }), r.deficiencies.length ? h('ul', { class: 'ast-sdl gaps' }, ...r.deficiencies.map((x) => h('li', {}, h('b', { text: `${x.label} (−${fmtPts(x.lost)})` }), h('span', { text: x.evidence })))) : h('p', { text: 'Nothing lost points on the checks we could run.' })))
      : null;

    // Recommendations by priority
    const recBlock = h('div', { class: 'ast-block' },
      h('h2', { text: 'Your improvement plan' }),
      h('p', { text: r.recommendations.length ? `Ordered by impact. Points show how much each fix could add to this assessment’s score (up to ${fmtPts(r.recoverable)} points in total, including points held back by score ceilings). They’re not a prediction of AI rankings.` : 'Nothing to fix among the checks we could run.' }));
    if (!r.recommendations.length) recBlock.append(h('p', { class: 'ast-empty', text: 'Every check we could run passed. Keep it that way as your site changes.' }));
    for (const [p, label] of [['high', 'High priority'], ['medium', 'Medium priority'], ['low', 'Low priority']]) {
      const list = r.recommendations.filter((x) => x.priority === p);
      if (!list.length) continue;
      recBlock.append(h('div', { class: `ast-prio p-${p}` }, h('h3', { text: `${label} (${list.length})` }),
        ...list.map((x) => h('details', { class: 'ast-rec' },
          h('summary', {},
            h('span', {}, h('span', { class: 'ast-rec-t', text: x.title }), h('span', { class: 'ast-rec-c', text: `${x.category}${x.basis ? ` · ${BASIS[x.basis]}` : ''}` })),
            h('span', { class: 'ast-pts', text: x.optional ? 'Optional' : `+${fmtPts(x.points)} pts` }),
            chev()),
          h('div', { class: 'ast-rec-b' }, h('p', { text: x.body }),
            x.ceilings && x.ceilings.length ? h('p', { class: 'ast-note', text: 'Fixing this also removes a score ceiling.' }) : null,
            x.evidence.length ? h('ul', { class: 'ast-ev', 'aria-label': 'What we found' }, ...x.evidence.map((e) => h('li', { text: e }))) : null)))));
    }

    // Categories
    const cats = h('div', { class: 'ast-cats-r' }, ...r.categories.map((cat) => {
      const l = level(cat.ratio);
      const scoreText = cat.evaluatedMax ? `${fmtPts(cat.earned)} / ${fmtPts(cat.evaluatedMax)}` : '—';
      const sub = !cat.evaluatedMax ? 'not checked' : cat.evaluatedMax < cat.weight ? `of ${cat.weight} pts · ${fmtPts(cat.weight - cat.evaluatedMax)} not scored` : `${cat.weight} pts`;
      const bar = h('span', { class: `ast-cbar lvl-${l}`, 'aria-hidden': 'true' }, h('i', { style: `--p:${cat.ratio === null ? 0 : cat.ratio.toFixed(3)}` }));
      return h('details', { class: 'ast-cat' },
        h('summary', { 'aria-label': `${cat.name}: ${scoreText}` }, h('b', { text: cat.name }), bar, h('span', { class: 'ast-cscore' }, scoreText, h('small', { text: sub })), chev()),
        h('div', { class: 'ast-cat-b' }, h('p', { class: 'ast-why', text: cat.why }),
          ...cat.checks.map((ch) => h('details', { class: 'ast-check' },
            h('summary', {}, h('i', { class: `st st-${ch.status}`, title: STATUS[ch.status] }), h('span', {}, ch.label, h('span', { class: 'sr', text: ` (${STATUS[ch.status]})` }), ch.basis ? h('span', { class: `ast-basis b-${ch.basis}`, text: BASIS[ch.basis] }) : null),
              h('span', { class: 'ast-stl', text: ch.status === 'na' || ch.status === 'unavailable' ? STATUS[ch.status] : `${fmtPts(ch.earned)} / ${fmtPts(ch.max)}` })),
            ch.evidence.length ? h('ul', { class: 'ast-ev' }, ...ch.evidence.map((e) => h('li', { text: e }))) : null,
            ch.note ? h('p', { class: 'ast-note', text: ch.note }) : null))));
    }));
    const catBlock = h('div', { class: 'ast-block' }, h('h2', { text: 'Score by category' }), h('p', { text: 'Open a category to see why it matters, the evidence behind each check, and whether the check rests on a documented requirement, a recommended practice or one of our own indicators.' }), cats);

    // Crawlers
    const botRow = (b) => {
      const scored = b.scored !== undefined ? b.scored : b.kind === 'search' && b.token !== 'DuckAssistBot';
      const [cls, text] = b.allowed === true ? ['pass', 'Permitted'] : b.allowed === 'partial' ? ['warn', 'Partly disallowed'] : b.allowed === false ? [b.kind === 'search' ? 'fail' : 'na', b.kind === 'training' ? 'Disallowed (your choice)' : 'Disallowed'] : ['unavailable', 'Unknown'];
      return h('tr', {}, h('td', { text: b.token }), h('td', { text: `${b.owner}: ${b.product}` }), h('td', {}, h('span', { class: 'ast-allow' }, h('i', { class: `st st-${cls}`, 'aria-hidden': 'true' }), text)), h('td', { text: scored ? 'Yes' : 'No' }));
    };
    const table = (caption, list) => h('div', { class: 'ast-tablewrap' }, h('table', { class: 'ast-bots' }, h('caption', { text: caption }),
      h('thead', {}, h('tr', {}, h('th', { scope: 'col', text: 'Crawler' }), h('th', { scope: 'col', text: 'Used for' }), h('th', { scope: 'col', text: 'robots.txt' }), h('th', { scope: 'col', text: 'Scored' }))),
      h('tbody', {}, ...list.map(botRow))));
    const robotsLine = {
      ok: 'What your robots.txt permits each crawler to do on your key pages. Blocking AI training crawlers is a legitimate choice and doesn’t affect your score. robots.txt permission isn’t proof of access: firewalls can still block crawlers.',
      missing: 'You have no robots.txt, so every crawler is permitted.',
      forbidden: 'Your server refuses requests for robots.txt. Google treats that as no restrictions, so every crawler is shown as permitted.',
      html: 'Your robots.txt is served as a web page. We applied the rules we could read from it, as Google does.',
      malformed: 'Your robots.txt has no rules crawlers recognize, so no restrictions apply.',
      error: 'Your robots.txt returned an error, so crawlers stop until it’s fixed.',
    }[r.robotsStatus] || 'We couldn’t read your robots.txt, so crawler access is unknown.';
    const botBlock = h('div', { class: 'ast-block' }, h('h2', { text: 'AI crawler access' }), h('p', { text: robotsLine }),
      table('AI search and answer crawlers', r.crawlers.filter((b) => b.kind === 'search')),
      table('AI training crawlers (not scored)', r.crawlers.filter((b) => b.kind === 'training')),
      table('Fetchers used when someone asks an AI about a page (not scored)', r.crawlers.filter((b) => b.kind === 'user')));

    // Pages, sampling and limitations
    const TYPE = { home: 'Homepage', service: 'Service', about: 'About', contact: 'Contact', location: 'Location', faq: 'FAQ', work: 'Work', team: 'Team', pricing: 'Pricing', blog: 'Article', other: 'Other', legal: 'Legal' };
    const GEO = { yes: 'Location-dependent', no: 'Not location-dependent', uncertain: 'Couldn’t tell' };
    const pageBlock = h('div', { class: 'ast-block' }, h('h2', { text: 'What we analyzed' }),
      d ? h('p', { text: `We found ${d.discovered} pages linked from your homepage or listed in your sitemap${d.sitemapUrls ? ` (${d.sitemapUrls} sitemap entries)` : ''}, selected ${d.selected} to represent the site, analyzed ${d.analyzed}${d.unavailable ? `, and couldn’t retrieve ${d.unavailable}` : ''}.` }) : null,
      h('ul', { class: 'ast-pages', 'aria-label': 'Pages' }, ...r.pages.map((p) => h('li', { text: `${p.type ? `${TYPE[p.type] || p.type}: ` : ''}${pathOf(p.url)}${p.status === 'done' ? (p.words !== null && p.words !== undefined ? ` · ${p.words} words` : '') : p.status === 'skipped' ? ' (skipped)' : ` (${p.reason || 'not analyzed'})`}` }))),
      r.geo ? h('p', { class: 'ast-note', text: `Business type: ${GEO[r.geo.classification]}${r.geo.evidence.length ? ` (${r.geo.evidence.join('; ')})` : ''}. Location checks apply only to location-dependent businesses.` }) : null,
      h('h3', { class: 'ast-sub', style: 'margin-top:1.6rem', text: 'Limitations' }),
      h('ul', { class: 'ast-limits' }, ...r.limitations.map((l) => h('li', { text: l }))),
      h('p', { class: 'ast-disclaim' }, 'The AI Search Readiness Score is Ignite Development’s own assessment of observable website characteristics against documented requirements and recommended practices. It is not a ranking or metric from OpenAI, Google, Microsoft, Perplexity or any other AI platform, and a high score doesn’t guarantee you’ll appear in AI-generated answers. Reviews, reputation, backlinks, mentions elsewhere, indexing and competition matter too. ',
        h('a', { href: '#checksTitle', text: 'How the test works' }), ' · ', h('a', { href: '/ai-search-test-spec.json', text: 'Full methodology (JSON)' }), '.'));

    results.replaceChildren(...[head, critBlock, counts, platBlock, sd, recBlock, catBlock, botBlock, pageBlock].filter(Boolean));
    results.hidden = false;
    renderCta(id, r);

    requestAnimationFrame(() => requestAnimationFrame(() => {
      const arc = $('.ast-ring .arc', results);
      if (arc && r.score !== null) arc.style.strokeDashoffset = (326.73 * (1 - r.score / 100)).toFixed(2);
    }));
    results.focus({ preventScroll: true });
    results.scrollIntoView({ behavior: still ? 'auto' : 'smooth', block: 'start' });
  }

  // The lead paragraph is built only from this report's actual findings.
  function renderCta(id, r) {
    const recs = r.recommendations.filter((x) => !x.optional);
    const highs = recs.filter((x) => x.priority === 'high');
    const top = recs.slice(0, 2).map((x) => x.title.charAt(0).toLowerCase() + x.title.slice(1));
    const ceiling = (r.ceilings || [])[0];
    let lead;
    if (r.score === null) lead = 'We couldn’t complete a full assessment of your website, but the findings above still apply. We can review what our tester couldn’t reach with you.';
    else if (!recs.length) lead = 'Your website passed every check we could run. We can help you keep it that way as your site and the AI search landscape change.';
    else if (ceiling) lead = `Your score is capped at ${ceiling.ceiling} because ${ceiling.when.charAt(0).toLowerCase()}${ceiling.when.slice(1)} Fixing that comes first; together, the recommendations above account for up to ${fmtPts(r.recoverable)} points on this assessment.`;
    else if (highs.length) lead = `The ${highs.length} high-priority ${highs.length === 1 ? 'item accounts' : 'items account'} for up to ${fmtPts(r.highPoints)} points on this assessment, starting with: ${top.join(', and ')}.`;
    else if (r.score < 85) lead = `Addressing the recommendations above could add up to ${fmtPts(r.recoverable)} points on this assessment, with the biggest gain from: ${top[0]}.`;
    else lead = `Your website is well prepared for AI search. The remaining improvements are worth up to ${fmtPts(r.recoverable)} points on this assessment, starting with: ${top[0]}.`;

    const q = `report=${encodeURIComponent(id)}`;
    cta.replaceChildren(h('div', { class: 'ast-cta-in' },
      h('div', {},
        h('span', { class: 'kick', text: 'Next step' }),
        h('h2', { id: 'astCtaTitle' }, 'Let’s Maximize Your ', h('em', { text: 'AI Search Readiness.' })),
        h('p', { class: 'ast-cta-lead', text: lead }),
        h('p', { text: 'At Ignite Development, we build and optimize websites around the unique needs of each business. Our team can help address the technical and structural opportunities identified in your assessment.' }),
        h('p', { text: 'Schedule a free, 20-minute meeting with our team to review your results, discuss your website, and find out how we can help improve your score.' })),
      h('div', { class: 'ast-cta-side' },
        h('a', { class: 'btn', href: `/contact?topic=meeting&${q}` }, 'Schedule a Free Meeting', arrow()),
        h('a', { class: 'btn btn-line', href: `/contact?${q}`, text: 'Contact Our Team' }),
        h('small', { text: 'No obligation. You can choose to share this report with us so we can review it before we talk.' }))));
    cta.hidden = false;
  }

  function reset() {
    results.hidden = true;
    cta.hidden = true;
    run.hidden = true;
    const url = new URL(location.href);
    url.searchParams.delete('report');
    history.replaceState(null, '', url);
    input.value = '';
    input.focus({ preventScroll: true });
    form.scrollIntoView({ behavior: still ? 'auto' : 'smooth', block: 'center' });
  }

  /* ---------- Shared report links and prefill ---------- */
  const params = new URLSearchParams(location.search);
  const reportId = params.get('report');
  if (params.get('url')) input.value = params.get('url').slice(0, 2000);
  if (reportId && /^[a-f0-9]{32}$/.test(reportId)) {
    setBusy(true);
    api(`/api/scan/${reportId}`)
      .then((data) => {
        if (data.status === 'done') { input.value = data.report.url; return render(data.id, data.report); }
        if (data.status === 'running') return follow(data, 'your website');
        throw new Error(data.error || 'This report isn’t available.');
      })
      .catch((err) => { errorBox.textContent = err.message; })
      .finally(() => setBusy(false));
  }
})();
