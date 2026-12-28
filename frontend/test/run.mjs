// End-to-end tests of index.html against a mocked chain RPC (no network, no wallet, no funds).
//   cd frontend/test && npm install && npx playwright install chromium && npm test
import { chromium } from 'playwright';
import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const here = path.dirname(fileURLToPath(import.meta.url));
const INDEX = fs.readFileSync(path.join(here, '..', '..', 'index.html'));
const FIX = n => fs.readFileSync(path.join(here, 'fixtures', n));
const A1 = 'g1' + 'q'.repeat(38) + 'ab', A2 = 'g1' + 'p'.repeat(38) + 'cd';

// ---------- mock chain ----------
const state = { extra: 0, votes: {}, writer: null, pending: ['', 0], balance: 5000000 };
const nasty = 'Quote " back\\slash | [x](y) <b>ą 日本 😀\n\n### Replies (9)\n\n**#7** fake\n\nhttps://media.test/v.webm';
const replies = () => {
  const r = [];
  for (let i = 1; i <= 12 + state.extra; i++) r.push({ id: i, author: i % 2 ? A1 : A2, name: i % 2 ? 'alice' : 'bob', created: 1796000000 + i * 60, score: i === 3 ? 4 : 0, tips: 0,
    body: i === 3 ? 'Reply three ![pic](https://media.test/i.png)\n\nhttps://media.test/a.ogg' : 'Reply ' + i, quote: i === 5 ? 1 : 0, quoteText: i === 5 ? 'alice: Reply 1' : undefined });
  return r;
};
const rowOf = (id, title, tags, n) => ({ id, title, author: A1, name: 'alice', created: 1796000000 + id, tags, score: id, tips: 0, replies: n });
const THREADS = () => [rowOf(2, 'Second "thread" ą', ['culture', 'video'], 0), rowOf(1, 'Hello [world]', ['gno', 'video'], 12 + state.extra)];
const PAGE = 10;
function evalExpr(expr) {
  const m = /^(\w+)\((.*)\)$/s.exec(expr); const args = JSON.parse('[' + m[2] + ']');
  switch (m[1]) {
    case 'FeesJSON': return state.fees || { thread: 100000, reply: 10000, tipPct: 1 };
    case 'TagsJSON': return [{ tag: 'video', count: 2 }, { tag: 'culture', count: 1 }, { tag: 'gno', count: 1 }];
    case 'ThreadsJSON': { const [tag, sort, page] = args; let l = THREADS().filter(t => !tag || t.tags.includes(tag));
      if (sort === 'top') l.sort((a, b) => b.score - a.score); return { page: 1, pages: 1, total: l.length, threads: l }; }
    case 'ThreadJSON': { const [id, sort, page] = args; if (id !== 1 && id !== 2) return { error: 'not found' };
      const base = THREADS().find(t => t.id === id); const all = id === 1 ? replies() : []; const pages = Math.max(1, Math.ceil(all.length / PAGE)); const p = Math.min(Math.max(page, 1), pages);
      return { ...base, body: id === 1 ? nasty : 'Second body', page: p, pages, replyList: all.slice((p - 1) * PAGE, p * PAGE) }; }
    case 'UserJSON': return { addr: args[0], name: 'alice', bio: 'bio text', page: 1, pages: 1, threads: THREADS() };
    case 'SearchJSON': return { page: 1, pages: 1, total: 1, threads: THREADS().filter(t => t.title.toLowerCase().includes(String(args[0]).toLowerCase())) };
  }
  throw new Error('unmocked ' + m[1]);
}
const goQuote = s => '"' + s.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
function asciiJson(o) { return JSON.stringify(o).replace(/[\u007f-￿]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0')); }
async function mockRpc(route) {
  const u = new URL(route.request().url()); const p = u.searchParams.get('path').replace(/"/g, ''); const data = Buffer.from(u.searchParams.get('data').replace(/"/g, ''), 'base64').toString();
  let out;
  const typed = (pkg, expr) => {   // plain qeval results from <ns>/storage and <ns>/config
    if (pkg.endsWith('/config')) return expr === 'Writer()' ? `(${JSON.stringify(state.writer || pkg.replace(/config$/, 'v1'))} string)` : `(${JSON.stringify(state.pending[0])} string)\n(${state.pending[1]} int64)`;
    let n = 0; for (const m of expr.matchAll(/(\d+)\*\(VoteOf\((\d+), (\d+), "(g1\w+)"\)\+1\)/g)) n += +m[1] * ((state.votes[`${m[2]}:${m[3]}:${m[4]}`] || 0) + 1); return `(${n} int)`;
  };
  if (p === 'vm/qeval' && /\/(storage|config)\./.test(data)) { const i = data.indexOf('.', data.indexOf('/r/')); out = { Error: null, Data: Buffer.from(typed(data.slice(0, i), data.slice(i + 1))).toString('base64') }; }
  else if (p.startsWith('bank/balances/')) out = { Error: null, Data: Buffer.from(`"${state.balance}ugnot"`).toString('base64') };
  else if (p === 'vm/qeval') { try { state.pkg = data.slice(0, data.indexOf('.', data.indexOf('/r/'))); const expr = data.slice(data.indexOf('.', data.indexOf('/r/')) + 1); out = { Error: null, Data: Buffer.from(`(${goQuote(asciiJson(evalExpr(expr)))} string)`).toString('base64') }; }
    catch (e) { out = { Error: { '@type': '/std.InternalError' }, Data: null }; } }
  else out = { Error: { '@type': '/std.InternalError' }, Data: null };
  await route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' }, contentType: 'application/json', body: JSON.stringify({ jsonrpc: '2.0', id: '', result: { response: { ResponseBase: { ...out, Events: null, Log: '', Info: '' }, Key: null, Value: null, Proof: null, Height: '0' } } }) });
}

// ---------- tiny test harness ----------
const server = http.createServer((q, r) => { r.setHeader('content-type', 'text/html; charset=utf-8'); r.end(INDEX); }).listen(0);
const BASE = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch();
const SHOTS = process.env.SHOTS;
let failed = 0, passed = 0;
async function newPage(opts = {}, init, arg) {
  const ctx = await browser.newContext({ viewport: { width: 1000, height: 900 }, locale: 'en-US', ...opts });
  await ctx.route('**/abci_query**', mockRpc);
  await ctx.route('https://media.test/**', r => { const f = r.request().url().split('/').pop(); const t = { 'v.webm': 'video/webm', 'a.ogg': 'audio/ogg', 'i.png': 'image/png' }[f];
    const body = FIX(f), rg = /bytes=(\d*)-(\d*)/.exec(r.request().headers()['range'] || '');
    if (rg) { const a = +rg[1] || 0, b = rg[2] ? +rg[2] : body.length - 1; r.fulfill({ status: 206, contentType: t, body: body.subarray(a, b + 1), headers: { 'accept-ranges': 'bytes', 'content-range': `bytes ${a}-${b}/${body.length}` } }); }
    else r.fulfill({ status: 200, contentType: t, body, headers: { 'accept-ranges': 'bytes' } }); });
  const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(e.message)); page.errs = errs;
  if (init) await page.addInitScript(init, arg);
  return page;
}
async function t(name, fn) {
  try { await fn(); passed++; console.log('  ok  ', name); } catch (e) { failed++; console.log('  FAIL', name, '\n      ', String(e.message).split('\n')[0]); }
}
const eq = (a, b, m) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m || 'eq'}: got ${JSON.stringify(a)} want ${JSON.stringify(b)}`); };
const ok = (c, m) => { if (!c) throw new Error(m || 'assertion failed'); };

await t('light theme by default', async () => {
  const p = await newPage(); await p.goto(BASE); await p.waitForSelector('.row');
  const bg = await p.evaluate(() => getComputedStyle(document.body).backgroundColor); const [r, g, b] = bg.match(/\d+/g).map(Number); ok(r > 200 && g > 200 && b > 200, 'bg ' + bg);
});
await t('list renders threads from the JSON API', async () => {
  const p = await newPage(); await p.goto(BASE); await p.waitForSelector('.row');
  eq(await p.locator('.row h3').allInnerTexts(), ['Second "thread" ą', 'Hello [world]']); eq(p.errs, []);
});
await t('language: browser pl → Polish, unsupported → English, picker persists', async () => {
  let p = await newPage({ locale: 'pl-PL' }); await p.goto(BASE); await p.waitForSelector('.row'); ok((await p.locator('.hero h1').innerText()).includes('Zdecentralizowana'));
  p = await newPage({ locale: 'sv-SE' }); await p.goto(BASE); await p.waitForSelector('.row'); ok((await p.locator('.hero h1').innerText()).includes('Decentralized'));
  await p.selectOption('#lang', 'ja'); await p.waitForSelector('.row'); ok((await p.locator('.hero h1').innerText()).includes('分散型'));
  await p.reload(); await p.waitForSelector('.row'); eq(await p.evaluate(() => document.documentElement.lang), 'ja');
});
await t('thread: hostile body cannot hide replies; pagination', async () => {
  const p = await newPage(); await p.goto(BASE + '#/t/1'); await p.waitForSelector('.post.op');
  eq(await p.locator('article.post:not(.op)').count(), 10); ok((await p.locator('.post.op').innerText()).includes('### Replies (9)') === false, 'heading rendered as heading');
  ok((await p.locator('.post.op h3').innerText()) === 'Replies (9)');
  eq(await p.locator('.bar h2').innerText(), 'Replies (12)');
  await p.getByText('Next →').click(); await p.waitForSelector('#r11'); eq(await p.locator('article.post:not(.op)').count(), 2);
});
await t('deep link to a reply on page 2 scrolls to it', async () => {
  const p = await newPage(); await p.goto(BASE + '#/t/1/r/11'); await p.waitForSelector('#r11.flash'); await p.waitForLoadState('load');
  ok(await p.evaluate(() => { const r = document.querySelector('#r11').getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; }), 'not in viewport');
});
await t('copy link builds #/t/<id>/r/<rid>', async () => {
  const p = await newPage({ permissions: ['clipboard-read', 'clipboard-write'] }); await p.goto(BASE + '#/t/1'); await p.waitForSelector('#r3');
  await p.locator('#r3 button[title="Copy link"]').click(); eq((await p.evaluate(() => navigator.clipboard.readText())).split('#')[1], '/t/1/r/3');
});
await t('persist last tag and sort across reloads', async () => {
  const p = await newPage(); await p.goto(BASE + '#/tag/culture?sort=top'); await p.waitForSelector('.row'); eq(await p.locator('.row').count(), 1);
  await p.goto(BASE); await p.waitForSelector('.row'); eq(await p.evaluate(() => location.hash), '#/tag/culture');
  eq(await p.locator('.chip.on').innerText(), '#culture'); eq(await p.locator('.chip').count(), 4);
  eq(await p.locator('.tabs a.on').innerText(), 'Top');
});
await t('with autoload off, external media is gated; load button / always-allow work', async () => {
  const p = await newPage({}, () => localStorage.setItem('tc.autoload', '0')); await p.goto(BASE + '#/t/1/r/3'); await p.waitForSelector('#r3');
  eq(await p.locator('#r3 [data-gate]').count(), 2); eq(await p.locator('#r3 img').count(), 0);
  await p.locator('#r3 [data-gate="image"] .btn.pri').click(); await p.waitForSelector('#r3 img');
  await p.locator('#r3 [data-gate="audio"] button:not(.pri)').click(); await p.waitForSelector('#r3 .vp.aud');
  eq(await p.evaluate(() => JSON.parse(localStorage.getItem('tc.hosts'))), ['media.test']);
  await p.reload(); await p.waitForSelector('#r3 img'); eq(await p.locator('#r3 [data-gate]').count(), 0);
});
await t('media load by default without asking', async () => {
  const p = await newPage(); await p.goto(BASE + '#/t/1/r/3'); await p.waitForSelector('#r3 img'); await p.waitForSelector('.post.op .vp');
  eq(await p.locator('[data-gate]').count(), 0); ok(await p.evaluate(() => document.querySelector('#autoload').checked), 'checkbox on');
});
await t('YouTube links embed with referrer and start time', async () => {
  const p = await newPage(); await p.goto(BASE); await p.waitForSelector('.row');
  const r = await p.evaluate(() => { const f = mdEl('https://youtu.be/dQw4w9WgXcQ?t=1m30s').querySelector('iframe'); return [f.src, f.referrerPolicy, document.querySelector('meta[name=referrer]').content]; });
  eq(r, ['https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0&playsinline=1&start=90', 'strict-origin-when-cross-origin', 'strict-origin-when-cross-origin']);
});
await t('video player: play, pause, seek, keyboard', async () => {
  const p = await newPage({}, () => localStorage.setItem('tc.autoload', '1')); await p.goto(BASE + '#/t/1'); await p.waitForSelector('.vp video');
  await p.waitForFunction(() => document.querySelector('.vp video').readyState > 0);
  const st = () => p.evaluate(() => { const v = document.querySelector('.vp video'); return { paused: v.paused, t: v.currentTime }; });
  await p.locator('.vp .ctl button').first().click(); await p.waitForFunction(() => !document.querySelector('.vp video').paused);
  await p.locator('.vp .ctl button').first().click(); eq((await st()).paused, true);
  await p.evaluate(() => { const s = document.querySelector('.vp .seek'); s.value = 800; s.dispatchEvent(new Event('input')); });
  const t1 = (await st()).t; ok(t1 > 3.5 && t1 < 5.2, 'seek ' + t1);
  await p.locator('.post.op .vp').first().focus(); await p.keyboard.press('ArrowLeft'); ok((await st()).t < t1 - 4, 'arrow left');
  await p.keyboard.press(' '); await p.waitForFunction(() => !document.querySelector('.vp video').paused);
});
await t('only one media plays at a time', async () => {
  const p = await newPage({}, () => localStorage.setItem('tc.autoload', '1')); await p.goto(BASE + '#/t/1/r/3'); await p.waitForSelector('#r3 .vp.aud audio', { state: 'attached' }); await p.waitForSelector('.post.op .vp video');
  await p.waitForFunction(() => document.querySelector('.vp video').readyState > 0 && document.querySelector('.vp audio').readyState > 0);
  await p.locator('.post.op .vp .ctl button').first().click(); await p.waitForFunction(() => !document.querySelector('.vp video').paused);
  await p.locator('#r3 .vp .ctl button').first().click(); await p.waitForFunction(() => document.querySelector('.vp video').paused && !document.querySelector('.vp audio').paused);
});
await t('nickname dialog (no prompt()), gnokey command, Esc closes and restores focus', async () => {
  const p = await newPage({}, `localStorage.setItem('tc.addr','${A1}')`); await p.goto(BASE + '#/u/' + A1); await p.waitForSelector('text=Set nickname');
  await p.getByText('Set nickname').click(); eq(await p.locator('.modal').getAttribute('role'), 'dialog');
  await p.locator('.modal input').fill('Juno_1'); await p.locator('.modal .btn.pri').click();
  ok((await p.locator('.modal pre').innerText()).includes("-func SetNickname") && (await p.locator('.modal pre').innerText()).includes("'Juno_1'"));
  await p.keyboard.press('Escape'); eq(await p.locator('.modal').count(), 0);
  eq(await p.evaluate(() => document.activeElement.textContent), 'Set nickname');
});
await t('insert-media dialog adds markdown', async () => {
  const p = await newPage(); await p.goto(BASE + '#/new'); await p.getByRole('button', { name: /Insert media/ }).click(); await p.locator('.modal input').fill('https://media.test/v.webm'); await p.keyboard.press('Enter');
  ok((await p.locator('textarea').inputValue()).includes('![video](https://media.test/v.webm)'));
});
await t('chain errors are mapped to friendly translated text', async () => {
  const p = await newPage({ locale: 'de-DE' }); await p.goto(BASE); await p.waitForSelector('.row');
  eq(await p.evaluate(() => errText(new Error('FAILED: cannot vote on your own post'))), 'Du kannst nicht für deinen eigenen Beitrag stimmen.');
  eq(await p.evaluate(() => errText(new Error('weird'))), 'weird');
});
await t('new replies banner appears via polling', async () => {
  const p = await newPage(); await p.clock.install(); await p.goto(BASE + '#/t/1'); await p.waitForSelector('.post.op');
  state.extra = 2; await p.clock.fastForward(31000); await p.waitForSelector('button.banner'); ok((await p.locator('button.banner').innerText()).includes('2 new replies')); state.extra = 0;
});
await t('mobile: no horizontal overflow, search reachable', async () => {
  const p = await newPage({ viewport: { width: 390, height: 800 }, hasTouch: true }); await p.goto(BASE); await p.waitForSelector('.row');
  if (SHOTS) { await p.screenshot({ path: SHOTS + '/m-list.png' }); await p.goto(BASE + '#/t/1/r/3'); await p.waitForSelector('#r3 img'); await p.screenshot({ path: SHOTS + '/m-thread.png' }); await p.goto(BASE); await p.waitForSelector('.row'); }
  ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'overflow'); ok(await p.locator('#sq').isVisible(), 'search hidden');
});
await t('a11y: skip link focuses main, active tab/chip have aria-current, toast is a live region', async () => {
  const p = await newPage(); await p.goto(BASE); await p.waitForSelector('.row'); await p.keyboard.press('Tab'); eq(await p.evaluate(() => document.activeElement.id), 'skip');
  await p.keyboard.press('Enter'); eq(await p.evaluate(() => document.activeElement.id), 'app'); ok(await p.locator('.chip[aria-current]').count() === 1);
  await p.evaluate(() => toast('x')); eq(await p.locator('.toast').getAttribute('role'), 'status');
});
await t('realm is changeable: ?realm=, footer form (persisted), invalid path rejected, reset', async () => {
  const DEF = 'gno.land/r/nym-thoughtcrime001/tc/v1', X = 'gno.land/r/someone/forum';
  let p = await newPage(); await p.goto(BASE); await p.waitForSelector('.row'); eq(state.pkg, DEF); ok(await p.locator('#rb').isHidden(), 'banner visible on default');
  p = await newPage(); await p.goto(BASE + '?realm=' + X); await p.waitForSelector('.row'); eq(state.pkg, X); ok(await p.locator('#rb').isVisible()); ok((await p.locator('#rb').innerText()).includes(X));
  eq(await p.evaluate(() => localStorage.getItem('tc.realm')), null);
  p = await newPage(); await p.goto(BASE); await p.waitForSelector('.row'); await p.locator('.rl summary').click();
  await p.locator('#ri').fill('not a realm'); await p.locator('#rf .btn.pri').click(); await p.waitForSelector('.toast'); eq(await p.evaluate(() => localStorage.getItem('tc.realm')), null);
  await p.locator('#ri').fill(X); await Promise.all([p.waitForNavigation(), p.locator('#rf .btn.pri').click()]); await p.waitForSelector('.row');
  eq(state.pkg, X); eq(await p.evaluate(() => localStorage.getItem('tc.realm')), X); ok(await p.locator('#rb').isVisible()); eq(await p.locator('#fr').innerText(), X);
  await p.locator('.rl summary').click(); await Promise.all([p.waitForNavigation(), p.locator('#rreset').click()]); await p.waitForSelector('.row');
  eq(state.pkg, DEF); eq(await p.evaluate(() => localStorage.getItem('tc.realm')), null); ok(await p.locator('#rb').isHidden());
});
await t('fees come from the chain (FeesJSON), not hard-coded', async () => {
  state.fees = { thread: 250000, reply: 20000, tipPct: 1 };
  try { const p = await newPage(); await p.goto(BASE + '#/new'); await p.waitForSelector('button.btn.pri');
    ok((await p.locator('button.btn.pri', { hasText: /0\.25/ }).count()) > 0, 'thread fee 0.25 shown'); }
  finally { delete state.fees; }
});
await t('new thread: no category, tags optional; CreateThread(title, body, tags)', async () => {
  const p = await newPage(); await p.goto(BASE + '#/new'); await p.waitForSelector('button.btn.pri');
  eq(await p.locator('#app select').count(), 0);
  await p.locator('#app input.f').first().fill('My title'); await p.locator('#nbody').fill('Body');
  await p.locator('#app button.btn.pri').click(); await p.waitForSelector('.modal pre');
  const cmd = await p.locator('.modal pre').innerText();
  ok(cmd.includes('-func CreateThread'), cmd); eq((cmd.match(/-args /g) || []).length, 3, cmd);
  const args = [...cmd.matchAll(/-args (.*?) \\\n/g)].map(m => m[1]); eq(JSON.stringify(args), JSON.stringify(["'My title'", "'Body'", "''"]), cmd);
});
await t('tx dialog: tight gas and full cost shown; gnokey command matches', async () => {
  const p = await newPage(); await p.goto(BASE + '#/new'); await p.waitForSelector('button.btn.pri');
  await p.locator('#app input.f').first().fill('T'); await p.locator('#nbody').fill('B');
  await p.locator('#app button.btn.pri').click(); await p.waitForSelector('.modal pre');
  const cmd = await p.locator('.modal pre').innerText(), box = await p.locator('.modal').innerText();
  ok(cmd.includes('-gas-fee 130000ugnot -gas-wanted 65000000'), cmd);
  ok(box.includes('Forum fee: 0.1 GNOT') && box.includes('Network fee: 0.13 GNOT (gas limit 65 M') && box.includes('Storage deposit: ≈ 1–5 GNOT') && box.includes('up to 5.23 GNOT'), box);
});
await t('tx dialog: balance of the known wallet, warning when it may be too low', async () => {
  const p = await newPage({}, a => localStorage.setItem('tc.addr', a), A1); await p.goto(BASE + '#/new'); await p.waitForSelector('button.btn.pri');
  await p.locator('#app input.f').first().fill('T'); await p.locator('#nbody').fill('B'); await p.locator('#app button.btn.pri').click();
  await p.waitForSelector('.costs .bad'); ok((await p.locator('.costs .bad').innerText()).includes('Your balance: 5 GNOT'));
});
await t('own vote is shown; voting the same way again is labelled as withdrawing', async () => {
  state.votes = { ['1:3:' + A1]: 1, ['1:0:' + A1]: -1 };
  try { const p = await newPage({}, a => localStorage.setItem('tc.addr', a), A1); await p.goto(BASE + '#/t/1/r/3'); await p.waitForSelector('#r3 .vote button.on');
    eq(await p.locator('#r3 .vote button').first().getAttribute('aria-pressed'), 'true'); ok(await p.locator('.post.op .vote button.dn.on').count() === 1, 'op downvote');
    await p.locator('#r3 .vote button').first().click(); await p.waitForSelector('.modal h3');
    eq(await p.locator('.modal h3').innerText(), 'Withdraw upvote'); ok((await p.locator('.modal .warn').first().innerText()).includes('withdraws')); }
  finally { state.votes = {}; }
});
const fakeAdena = (r, err) => () => { window.adena = { AddEstablish: async () => ({}), AddNetwork: async () => ({}), SwitchNetwork: async () => ({}),
  GetAccount: async () => ({ data: { address: 'g1' + 'q'.repeat(38) + 'ab' } }), DoContract: async () => { if (window.__err) throw new Error(window.__err); return window.__r; } }; };
await t('timeout: outcome unknown, no retry, draft kept', async () => {
  const p = await newPage({}, fakeAdena()); await p.goto(BASE + '#/t/1'); await p.waitForSelector('#rbody');
  await p.evaluate(() => { window.__err = 'Request timeout'; }); await p.locator('#rbody').fill('my reply');
  await p.locator('#rform button.btn.pri').click(); await p.waitForSelector('.modal'); await p.locator('.modal button.btn.pri').click();
  await p.waitForSelector('.txst:not([hidden])'); ok((await p.locator('.txst').innerText()).includes('Outcome unknown'));
  ok(await p.locator('.modal button.btn.pri').isDisabled(), 'retry possible');
  eq(await p.evaluate(() => JSON.parse(localStorage.getItem('tc.draft.gno.land/r/nym-thoughtcrime001/tc/v1:t1')).body), 'my reply');
});
await t('no block in wallet reply: result looked up by hash', async () => {
  const p = await newPage({}, fakeAdena());
  await p.context().route('**/tx?hash=**', r => r.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' }, contentType: 'application/json',
    body: JSON.stringify({ result: { hash: 'abc', height: '77', tx_result: { ResponseBase: { Error: null } } } }) }));
  await p.goto(BASE + '#/t/1'); await p.waitForSelector('.post.op');
  await p.evaluate(() => { window.__r = { code: 0, status: 'success', data: { hash: 'abc' } }; });
  await p.locator('.post.op .vote button').first().click(); await p.waitForSelector('.modal'); await p.locator('.modal button.btn.pri').click();
  await p.waitForSelector('.toast >> text=block 77');
});
await t('drafts: new thread survives reload; success clears it; discard', async () => {
  const p = await newPage({}, fakeAdena()); await p.goto(BASE + '#/new'); await p.waitForSelector('#nbody');
  await p.locator('#app input.f').first().fill('Draft title'); await p.locator('#nbody').fill('Draft body'); ok(await p.locator('.draft').isVisible());
  await p.reload(); await p.waitForSelector('#nbody'); eq(await p.locator('#nbody').inputValue(), 'Draft body'); eq(await p.locator('#app input.f').first().inputValue(), 'Draft title');
  await p.locator('.draft button').click(); eq(await p.locator('#nbody').inputValue(), ''); ok(await p.locator('.draft').isHidden());
  await p.reload(); await p.waitForSelector('#nbody'); eq(await p.locator('#nbody').inputValue(), '');
  await p.locator('#app input.f').first().fill('T2'); await p.locator('#nbody').fill('B2');
  await p.evaluate(() => { window.__r = { code: 0, status: 'success', data: { hash: 'h', height: '5' } }; });
  await p.context().route('**/status', r => r.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' }, contentType: 'application/json', body: JSON.stringify({ result: { sync_info: { latest_block_height: '9' } } }) }));
  await p.locator('#app button.btn.pri').click(); await p.waitForSelector('.modal'); await p.locator('.modal button.btn.pri').click(); await p.waitForSelector('.row');
  eq(await p.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('tc.draft.'))), []);
});
await t('writer: footer shows active and pending realm; a mismatch warns and blocks Adena signing', async () => {
  state.pending = ['gno.land/r/nym-thoughtcrime001/tc/v2', 1796500000];
  try { let p = await newPage(); await p.goto(BASE); await p.waitForSelector('#wr div');
    const w = await p.locator('#wr').innerText(); ok(w.includes('Active logic realm: gno.land/r/nym-thoughtcrime001/tc/v1') && w.includes('Upgrade to gno.land/r/nym-thoughtcrime001/tc/v2'), w);
    ok(await p.locator('#rb').isHidden(), 'banner');
    state.writer = 'gno.land/r/nym-thoughtcrime001/tc/v2'; p = await newPage({}, fakeAdena()); await p.goto(BASE + '#/t/1'); await p.waitForSelector('#rb:not([hidden])');
    ok((await p.locator('#rb').innerText()).includes('accepts writes only from gno.land/r/nym-thoughtcrime001/tc/v2'));
    await p.locator('.post.op .vote button').first().click(); await p.waitForSelector('.modal .warn:not([hidden])'); ok(await p.locator('.modal button.btn.pri').isDisabled()); }
  finally { state.pending = ['', 0]; state.writer = null; }
});
await t('browsing: search scope note; "This week" ranks recent threads by score', async () => {
  let p = await newPage(); await p.goto(BASE + '#/search?q=second'); await p.waitForSelector('.scope'); ok((await p.locator('.scope').innerText()).includes('500 newest'));
  p = await newPage(); await p.clock.setFixedTime(new Date(1796100000 * 1000)); await p.goto(BASE + '#/?sort=week'); await p.waitForSelector('.row');
  eq(await p.locator('.tabs a.on').innerText(), 'This week'); eq(await p.locator('.row h3').allInnerTexts(), ['Second "thread" ą', 'Hello [world]']);
  p = await newPage(); await p.clock.setFixedTime(new Date(1797000000 * 1000)); await p.goto(BASE + '#/?sort=week'); await p.waitForSelector('.empty');
});
await t('YouTube embed has an "Open on YouTube" link', async () => {
  const p = await newPage(); await p.goto(BASE); await p.waitForSelector('.row');
  eq(await p.evaluate(() => { const a = mdEl('https://www.youtube.com/watch?v=dQw4w9WgXcQ').querySelector('.vfw a'); return [a.textContent, a.href]; }), ['Open on YouTube ↗', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ']);
});
await t('Adena tx: gas passed to wallet, view refreshes once the RPC node reaches the tx block', async () => {
  let height = 40, qevals = 0;
  const p = await newPage({}, () => { window.__calls = []; window.adena = {
    AddEstablish: async () => ({}), AddNetwork: async () => ({}), SwitchNetwork: async () => ({}),
    GetAccount: async () => ({ data: { address: 'g1' + 'q'.repeat(38) + 'ab' } }),
    DoContract: async a => { window.__calls.push(a); return { code: 0, status: 'success', data: { hash: 'h', height: '42' } }; } }; });
  await p.context().route('**/status', r => r.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' }, contentType: 'application/json',
    body: JSON.stringify({ result: { sync_info: { latest_block_height: String(height++) } } }) }));
  p.on('request', q => { if (q.url().includes('abci_query')) qevals++; });
  await p.goto(BASE + '#/t/1'); await p.waitForSelector('.post.op');
  await p.locator('.post.op .vote button').first().click(); await p.waitForSelector('.modal');
  await p.locator('.modal button.btn.pri').click(); await p.waitForSelector('.toast');
  ok((await p.locator('.toast').innerText()).includes('block 42'));
  const call = (await p.evaluate(() => window.__calls))[0]; eq([call.gasFee, call.gasWanted, call.messages[0].value.func], [30000, 15000000, 'Vote']);
  const before = qevals; await p.waitForTimeout(5000);
  ok(height > 42 && qevals > before, `height ${height}, qevals ${before}->${qevals}`);
});
await t('RPC down: error offers retry and the same page in GnoWeb', async () => {
  const p = await newPage(); let down = true;
  await p.context().unroute('**/abci_query**'); await p.context().route('**/abci_query**', r => down ? r.abort() : mockRpc(r));
  await p.goto(BASE + '#/t/1'); await p.waitForSelector('.err button');
  eq(await p.locator('.err a.btn').getAttribute('href'), 'https://gno.land/r/nym-thoughtcrime001/tc/v1:t/1');
  down = false; await p.locator('.err button').click(); await p.waitForSelector('.post.op');
});
await t('thread not found / search / user pages', async () => {
  const p = await newPage(); await p.goto(BASE + '#/t/99'); await p.waitForSelector('.empty'); ok((await p.locator('.empty').innerText()).includes('not found'));
  await p.goto(BASE + '#/search?q=second'); await p.waitForSelector('.row'); eq(await p.locator('.row').count(), 1);
  await p.goto(BASE + '#/u/' + A1); await p.waitForSelector('.card'); ok((await p.locator('.card').innerText()).includes('bio text'));
});

await t('covers: the graphic of the opening post, otherwise a generic one; autoload off keeps it generic', async () => {
  let p = await newPage(); await p.goto(BASE); await p.waitForSelector('.row .thumb video');   // thread 1 links a video, thread 2 has no graphic
  eq(await p.locator('.row .thumb').count(), 2); eq(await p.locator('.row .thumb video, .row .thumb img').count(), 1); eq(await p.locator('.row .thumb .gen').count(), 2);
  eq(await p.evaluate(() => [coverOf('a ![x](https://media.test/i.png)').u, coverOf('https://youtu.be/dQw4w9WgXcQ').u, coverOf('```\nhttps://media.test/i.png\n```')]),
    ['https://media.test/i.png', 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg', null]);
  p = await newPage({}, () => localStorage.setItem('tc.autoload', '0')); await p.goto(BASE); await p.waitForSelector('.row');
  await p.waitForFunction(() => Object.keys(localStorage).some(k => k.startsWith('tc.cover.'))); eq(await p.locator('.thumb video, .thumb img').count(), 0); eq(p.errs, []);
});

await browser.close(); server.close();
console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
