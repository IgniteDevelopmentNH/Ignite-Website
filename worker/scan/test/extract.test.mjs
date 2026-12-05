// Regression tests for extraction bugs found during the v2 benchmark.
import './setup.mjs';
const { extractPage } = await import(new URL('../extract.js', import.meta.url).href);
const words = 'Our crew installs and repairs asphalt shingle roofs for homeowners across southern New Hampshire with written warranties.';
const run = async (html) => extractPage(new Response(html).body, 'https://example.com/');
const ctxWords = (f) => { const o = {}; for (const b of f.blocks) o[b.c] = (o[b.c] || 0) + b.w; return o; };
let fail = 0;
const t = (name, ok, info) => { console.log(ok ? 'ok  ' : 'FAIL', name, ok ? '' : JSON.stringify(info)); if (!ok) fail++; };
let f = await run(`<html><body><main><p>${words}<br>${words}</p><hr><p>${words}<img src=a.png alt="Roof"><input type=email></p></main></body></html>`);
t('void elements (br, hr, img, input) parse without errors', (ctxWords(f).m || 0) >= 50, ctxWords(f));
f = await run(`<html><body class="home no-sidebar right-sidebar has-sidebar"><header><nav><a href="/a">A</a></nav></header><main><h1>Roofing</h1><p>${words}</p></main><aside class="sidebar"><p>${words}</p></aside></body></html>`);
const cw = ctxWords(f);
t('layout-state body classes are not chrome', (cw.m || 0) >= 15, cw);
t('a real sidebar is still chrome', (cw.x || 0) >= 15, cw);
f = await run(`<html><body style="display: none;"><main><p>${words}</p><div style="display:none"><p>${words}</p></div></main></body></html>`);
const hw = ctxWords(f);
t('body display:none load guard keeps content and is flagged', (hw.m || 0) >= 15 && f.bodyHidden === true, { hw, bodyHidden: f.bodyHidden });
t('inner display:none is still excluded from content', (hw.m || 0) < 30, hw);
console.log(fail ? `${fail} failed` : 'all passed'); process.exit(fail ? 1 : 0);
