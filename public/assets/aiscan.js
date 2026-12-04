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
  const STATUS = { pass: 'Passed', warn: 'Warning', fail: 'Failed', unavailable: 'Couldn’t check', na: 'Not applicable' };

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
  function render(id, r) {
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
    ring.setAttribute('aria-label', r.score === null ? 'Overall score withheld' : `AI Search Readiness Score ${r.score} out of 100, grade ${r.grade}`);

    const date = new Date(r.analyzedAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
    const copyBtn = h('button', { class: 'btn btn-line', type: 'button', text: 'Copy report link' });
    copyBtn.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(shareUrl); copyBtn.textContent = 'Link copied'; } catch { copyBtn.textContent = shareUrl; }
      setTimeout(() => { copyBtn.textContent = 'Copy report link'; }, 2400);
    });
    const again = h('button', { class: 'btn btn-line', type: 'button', text: 'Test another website' });
    again.addEventListener('click', reset);

    const head = h('div', { class: 'ast-head' }, ring, h('div', {},
      h('div', { class: 'ast-meta-top' }, h('span', { class: 'kick', style: 'margin:0', text: 'AI Search Readiness Score' })),
      h('h2', { class: 'ast-site', text: hostOf(r.finalUrl || r.url) }),
      r.withheld ? h('p', { class: 'ast-withheld', text: r.withheld }) : null,
      h('p', { class: 'ast-summary', text: r.summary }),
      h('p', { class: 'ast-facts' },
        h('span', {}, 'Analyzed ', h('b', { text: date })),
        h('span', {}, h('b', { text: `${r.pagesAnalyzed} of ${r.pagesPlanned}` }), r.pagesPlanned === 1 ? ' page' : ' pages'),
        h('span', {}, 'Coverage ', h('b', { text: `${r.coverage}%` })),
        h('span', {}, 'Confidence ', h('b', { text: r.confidence })),
        h('span', {}, 'Submitted ', h('b', { text: r.url }))),
      h('div', { class: 'ast-actions' }, again, copyBtn)));

    const c = r.counts;
    const counts = h('div', { class: 'ast-counts', role: 'list', 'aria-label': 'Check results' },
      ...[['pass', 'Passed'], ['warn', 'Warnings'], ['fail', 'Failed'], ['unavailable', 'Couldn’t check'], ['na', 'Not applicable']].map(([k, label]) =>
        h('div', { role: 'listitem' }, h('b', {}, h('i', { class: `st st-${k}`, 'aria-hidden': 'true' }), String(c[k])), h('span', { text: label }))));

    // Recommendations by priority
    const recBlock = h('div', { class: 'ast-block' },
      h('h2', { text: 'Your improvement plan' }),
      h('p', { text: r.recoverable > 0 ? `Ordered by impact. Points show how much each fix could add to this assessment’s score (up to ${fmtPts(r.recoverable)} points in total). They’re not a prediction of AI rankings.` : 'Nothing to fix among the checks we could run.' }));
    if (!r.recommendations.length) recBlock.append(h('p', { class: 'ast-empty', text: 'Every check we could run passed. Keep it that way as your site changes.' }));
    for (const [p, label] of [['high', 'High priority'], ['medium', 'Medium priority'], ['low', 'Low priority']]) {
      const list = r.recommendations.filter((x) => x.priority === p);
      if (!list.length) continue;
      recBlock.append(h('div', { class: `ast-prio p-${p}` }, h('h3', { text: `${label} (${list.length})` }),
        ...list.map((x) => h('details', { class: 'ast-rec' },
          h('summary', {},
            h('span', {}, h('span', { class: 'ast-rec-t', text: x.title }), h('span', { class: 'ast-rec-c', text: x.category })),
            h('span', { class: 'ast-pts', text: x.optional ? 'Optional' : `+${fmtPts(x.points)} pts` }),
            chev()),
          h('div', { class: 'ast-rec-b' }, h('p', { text: x.body }), x.evidence.length ? h('ul', { class: 'ast-ev', 'aria-label': 'What we found' }, ...x.evidence.map((e) => h('li', { text: e }))) : null)))));
    }

    // Categories
    const cats = h('div', { class: 'ast-cats-r' }, ...r.categories.map((cat) => {
      const l = level(cat.ratio);
      const scoreText = cat.evaluatedMax ? `${fmtPts(cat.earned)} / ${fmtPts(cat.evaluatedMax)}` : '—';
      const sub = !cat.evaluatedMax ? 'not checked' : cat.evaluatedMax < cat.weight ? `${fmtPts(cat.weight - cat.evaluatedMax)} pts not scored` : `${cat.weight} pts`;
      const bar = h('span', { class: `ast-cbar lvl-${l}`, 'aria-hidden': 'true' }, h('i', { style: `--p:${cat.ratio === null ? 0 : cat.ratio.toFixed(3)}` }));
      return h('details', { class: 'ast-cat' },
        h('summary', { 'aria-label': `${cat.name}: ${scoreText}` }, h('b', { text: cat.name }), bar, h('span', { class: 'ast-cscore' }, scoreText, h('small', { text: sub })), chev()),
        h('div', { class: 'ast-cat-b' }, h('p', { class: 'ast-why', text: cat.why }),
          ...cat.checks.map((ch) => h('details', { class: 'ast-check' },
            h('summary', {}, h('i', { class: `st st-${ch.status}`, title: STATUS[ch.status] }), h('span', {}, ch.label, h('span', { class: 'sr', text: ` (${STATUS[ch.status]})` })),
              h('span', { class: 'ast-stl', text: ch.status === 'na' || ch.status === 'unavailable' ? STATUS[ch.status] : `${fmtPts(ch.earned)} / ${fmtPts(ch.max)}` })),
            ch.evidence.length ? h('ul', { class: 'ast-ev' }, ...ch.evidence.map((e) => h('li', { text: e }))) : null,
            ch.note ? h('p', { class: 'ast-note', text: ch.note }) : null))));
    }));
    const catBlock = h('div', { class: 'ast-block' }, h('h2', { text: 'Score by category' }), h('p', { text: 'Open a category to see why it matters and the evidence behind each check.' }), cats);

    // Crawlers
    const botRow = (b) => {
      const scored = b.kind === 'search' && b.token !== 'DuckAssistBot';
      const [cls, text] = b.allowed === true ? ['pass', 'Allowed'] : b.allowed === 'partial' ? ['warn', 'Partly blocked'] : b.allowed === false ? [b.kind === 'search' ? 'fail' : 'na', b.kind === 'training' ? 'Blocked (your choice)' : 'Blocked'] : ['unavailable', 'Unknown'];
      return h('tr', {}, h('td', { text: b.token }), h('td', { text: `${b.owner}: ${b.product}` }), h('td', {}, h('span', { class: 'ast-allow' }, h('i', { class: `st st-${cls}`, 'aria-hidden': 'true' }), text)), h('td', { text: scored ? 'Yes' : 'No' }));
    };
    const table = (caption, list) => h('div', { class: 'ast-tablewrap' }, h('table', { class: 'ast-bots' }, h('caption', { text: caption }),
      h('thead', {}, h('tr', {}, h('th', { scope: 'col', text: 'Crawler' }), h('th', { scope: 'col', text: 'Used for' }), h('th', { scope: 'col', text: 'robots.txt' }), h('th', { scope: 'col', text: 'Scored' }))),
      h('tbody', {}, ...list.map(botRow))));
    const botBlock = h('div', { class: 'ast-block' }, h('h2', { text: 'AI crawler access' }),
      h('p', { text: r.robotsStatus === 'ok' ? 'What your robots.txt allows each crawler to do on your key pages. Blocking AI training crawlers is a legitimate choice and doesn’t affect your score.' : r.robotsStatus === 'missing' ? 'You have no robots.txt, so every crawler is allowed.' : 'We couldn’t fully read your robots.txt, so crawler access is uncertain.' }),
      table('AI search and answer crawlers', r.crawlers.filter((b) => b.kind === 'search')),
      table('AI training crawlers (not scored)', r.crawlers.filter((b) => b.kind === 'training')),
      table('Fetchers used when someone asks an AI about a page (not scored)', r.crawlers.filter((b) => b.kind === 'user')));

    // Pages + limitations
    const pageBlock = h('div', { class: 'ast-block' }, h('h2', { text: 'What we analyzed' }),
      h('ul', { class: 'ast-pages', 'aria-label': 'Pages' }, ...r.pages.map((p) => h('li', { text: `${pathOf(p.url)}${p.status === 'done' ? '' : p.status === 'skipped' ? ' (skipped)' : ` (${p.reason || 'not analyzed'})`}` }))),
      h('h3', { class: 'ast-sub', style: 'margin-top:1.6rem', text: 'Limitations' }),
      h('ul', { class: 'ast-limits' }, ...r.limitations.map((l) => h('li', { text: l }))),
      h('p', { class: 'ast-disclaim' }, 'The AI Search Readiness Score is Ignite Development’s own assessment of observable website characteristics against documented best practices. It is not a ranking or metric from OpenAI, Google, Perplexity or any other AI platform, and a high score doesn’t guarantee you’ll appear in AI-generated answers. Reviews, reputation, backlinks, mentions elsewhere, indexing and competition matter too. ',
        h('a', { href: '#checksTitle', text: 'How the test works' }), '.'));

    results.replaceChildren(head, counts, recBlock, catBlock, botBlock, pageBlock);
    results.hidden = false;
    renderCta(id, r);

    requestAnimationFrame(() => requestAnimationFrame(() => {
      const arc = $('.ast-ring .arc', results);
      if (arc && r.score !== null) arc.style.strokeDashoffset = (326.73 * (1 - r.score / 100)).toFixed(2);
    }));
    results.focus({ preventScroll: true });
    results.scrollIntoView({ behavior: still ? 'auto' : 'smooth', block: 'start' });
  }

  function renderCta(id, r) {
    const highs = r.recommendations.filter((x) => x.priority === 'high');
    const top = r.recommendations.slice(0, 2).map((x) => x.title.charAt(0).toLowerCase() + x.title.slice(1));
    let lead;
    if (r.score === null) lead = 'We couldn’t complete a full assessment of your website, but the findings above still point to real opportunities. We can review what our tester couldn’t reach with you.';
    else if (!r.recommendations.some((x) => !x.optional)) lead = 'Your website passed every check we could run, which is a strong foundation. We can help you keep it that way as your site and the AI search landscape change.';
    else if (r.score < 60) lead = `Your assessment found significant opportunities. ${highs.length ? `The ${highs.length} high-priority ${highs.length === 1 ? 'item accounts' : 'items account'} for up to ${fmtPts(r.highPoints)} points on this assessment` : `The recommendations above account for up to ${fmtPts(r.recoverable)} points on this assessment`}, starting with: ${top.join(', and ')}.`;
    else if (r.score < 85) lead = `Your website already has part of the foundation in place. Addressing the recommendations above could add up to ${fmtPts(r.recoverable)} points on this assessment, with the biggest gain from: ${top[0]}.`;
    else lead = `Your website has a strong foundation for AI search. The remaining improvements are worth up to ${fmtPts(r.recoverable)} points on this assessment, and we can help you maintain your readiness as your site grows.`;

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
