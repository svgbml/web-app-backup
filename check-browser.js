// node check-browser.js    (needs Playwright; runs the page in a real browser with made-up data)
const { chromium } = require('playwright');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const HOST = 'https://svgbml.github.io', PAGE = `${HOST}/web-app-backup/`;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json' };
const PW = 'correct horse battery', KEY = 'NS-KEY-0123456789abcdef', CODE = 'tracker-code-123456';
let version = null; // pretend the website has another version

async function newBrowser(browser) {
  const ctx = await browser.newContext({ locale: 'nl-NL', viewport: { width: 1200, height: 850 } });
  await ctx.route('**/*', (route) => {
    const u = new URL(route.request().url());
    if (u.pathname === '/empty') return route.fulfill({ contentType: 'text/html', body: '' });
    if (!u.pathname.startsWith('/web-app-backup/')) return route.abort();
    const f = u.pathname.slice('/web-app-backup/'.length) || 'index.html';
    if (f === 'version.json' && version) return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ version }) });
    return route.fulfill({ contentType: TYPES[path.extname(f)], body: fs.readFileSync(path.join(__dirname, f)) });
  });
  const page = await ctx.newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') page.errors.push(m.text()); });
  return page;
}
// The same database layouts as the apps use.
const seed = async ({ KEY, CODE }) => {
  const put = (name, store, keyPath, rows) => new Promise((ok, no) => {
    const r = indexedDB.open(name, 1);
    r.onupgradeneeded = () => { const s = r.result.createObjectStore(store, keyPath ? { keyPath } : undefined); if (name === 'later') s.createIndex('byDate', 'date'); };
    r.onsuccess = () => { const tx = r.result.transaction(store, 'readwrite'); for (const [k, v] of rows) keyPath ? tx.objectStore(store).put(v) : tx.objectStore(store).put(v, k); tx.oncomplete = () => { r.result.close(); ok(); }; tx.onerror = () => no(tx.error); };
  });
  localStorage.setItem('ovtool.v1', JSON.stringify({ apiKey: KEY, deviceId: 'dev-1', push: { enabled: true, synced: KEY }, trajecten: [{ id: 'a', naam: 'Tilburg → Breda' }] }));
  localStorage.setItem('stagetracker.v1', JSON.stringify({ items: [{ id: 1, organisatie: 'Voorbeeld' }] }));
  localStorage.setItem('leeromgeving:de-cel', JSON.stringify({ cards: { a: 1 }, t: 5 }));
  localStorage.setItem('tracker.token', CODE); localStorage.setItem('tracker.lock', '{"id":"x"}'); localStorage.setItem('tracker.theme', 'dark');
  localStorage.setItem('labkit:v1:projects', JSON.stringify({ active: 'p1', list: [{ id: 'p1', name: 'Mijn project' }] })); localStorage.setItem('lkFig', '{"lay":"2x2"}');
  await put('labkit-gels', 'gels', 'id', [[0, { id: 'g1', date: 3, snap: 'data:image/png;base64,AAAA' }]]);
  await put('labkit-fig', 'items', 'id', [[0, { id: 'f1', png: new Blob([new Uint8Array(200000).fill(7)], { type: 'image/png' }), w: 3 }]]);
  await put('keyval-store', 'keyval', null, [['stativiewer', { projects: [{ id: 's1' }] }], ['stativiewer-versions:s1', [{ at: 1, label: 'v', data: new Uint8Array([1, 2, 255]) }]]]);
  await put('tracker', 'kv', null, [['vers', { token: CODE }], ['last', { data: 1 }], ['verberg', true]]);
  await put('leeromgeving-plaatjes', 'plaatjes', 'id', [[0, { id: 'p1', beeld: 'data:image/png;base64,AAAA' }]]);
  await put('later', 'things', 'id', [[0, { id: 1, date: new Date(1000), n: NaN }]]);
};
// All storage as text, so two browsers can be compared.
const dump = async () => { const s = await snapshot(); return JSON.stringify({ ls: Object.entries(s.ls).sort(), dbs: (await Promise.all(s.dbs.map(async (d) => ({ ...d, stores: await encode(d.stores) })))).sort((a, b) => a.name.localeCompare(b.name)) }); };

async function save(page, password) {
  if (password) { await page.check('input[value=pw]'); await page.fill('#pw', password); await page.fill('#pw2', password); } else await page.check('input[value=open]');
  const [d] = await Promise.all([page.waitForEvent('download'), page.click('#save')]);
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'backup-')), d.suggestedFilename());
  await d.saveAs(f); await page.waitForSelector('#message .good');
  return f;
}
async function open(page, file, password) {
  await page.setInputFiles('#file', file);
  if (password) { await page.fill('#askPw', password); await page.click('#askForm .act'); }
  await page.waitForSelector('#put:not([hidden])');
}
async function putBack(page) { await page.click('#restore'); await page.click('#confirm .act'); await page.waitForSelector('#message .good, #message .bad'); return page.textContent('#message'); }
const ready = (page) => page.waitForFunction(() => !document.querySelector('#intro').textContent.startsWith('Bezig'));

(async () => {
  const browser = await chromium.launch();
  try {
    const a = await newBrowser(browser);
    await a.goto(`${HOST}/empty`); await a.evaluate(seed, { KEY, CODE });
    await a.goto(PAGE); await a.waitForSelector('#nowRows tr');
    assert.equal(await a.locator('#nowRows tr').count(), 7);
    assert.ok(await a.isChecked('input[value=open]') && await a.locator('#pwRow').isHidden()); // no password is the standard choice
    const full = await save(a, PW);
    assert.ok(!fs.readFileSync(full, 'utf8').includes('Tilburg'));
    const plain = await save(a, '');
    const text = fs.readFileSync(plain, 'utf8');
    assert.ok(text.includes('Tilburg') && !text.includes(KEY) && !text.includes(CODE));
    assert.match(await a.textContent('#message'), /NS-sleutel.*toegangscode/);
    console.log('ok   backup with and without password');

    const b = await newBrowser(browser);
    await b.goto(PAGE); await ready(b);
    await b.setInputFiles('#file', full); await b.fill('#askPw', 'not the password'); await b.click('#askForm .act');
    await b.waitForFunction(() => document.querySelector('#askBad').textContent.includes('klopt niet'));
    await b.click('#askNo');
    await open(b, full, PW); await putBack(b);
    // Everything is equal except what belongs to one browser or can be fetched again.
    const expected = await a.evaluate(async () => {
      const o = JSON.parse(localStorage.getItem('ovtool.v1')); delete o.deviceId; delete o.push; localStorage.setItem('ovtool.v1', JSON.stringify(o)); localStorage.removeItem('tracker.lock');
      const db = await openDb('tracker'), tx = db.transaction('kv', 'readwrite'); tx.objectStore('kv').delete('vers'); tx.objectStore('kv').delete('last'); await finished(tx); db.close();
    }).then(() => a.evaluate(dump));
    assert.equal(await b.evaluate(dump), expected);
    console.log('ok   restore in an empty browser gives the same data');
    await b.click('#undo'); await b.waitForFunction(() => document.querySelector('#message').textContent.includes('Ongedaan gemaakt'));
    assert.deepEqual(await b.evaluate(async () => [Object.keys((await snapshot()).ls), (await indexedDB.databases()).length]), [[], 0]);
    console.log('ok   undo');

    const c = await newBrowser(browser);
    await c.goto(PAGE); await ready(c);
    await c.evaluate(() => {
      localStorage.setItem('ovtool.v1', JSON.stringify({ apiKey: 'MINE', deviceId: 'dev-9', trajecten: [] })); localStorage.setItem('tracker.token', 'MY-CODE');
      localStorage.setItem('tracker.lock', 'MY-LOCK'); localStorage.setItem('tracker.accent', 'old'); localStorage.setItem('stagetracker.v1', 'MINE');
    });
    await open(c, plain); await c.uncheck('input[value=stagetracker]'); await putBack(c);
    const got = await c.evaluate(() => ({ ...localStorage }));
    assert.equal(JSON.parse(got['ovtool.v1']).apiKey, 'MINE'); assert.equal(JSON.parse(got['ovtool.v1']).deviceId, 'dev-9'); assert.equal(JSON.parse(got['ovtool.v1']).trajecten.length, 1);
    assert.equal(got['tracker.token'], 'MY-CODE'); assert.equal(got['tracker.lock'], 'MY-LOCK'); assert.equal(got['tracker.accent'], undefined); assert.equal(got['stagetracker.v1'], 'MINE');
    console.log('ok   keys, locks and unticked apps stay');

    const d = await newBrowser(browser);
    await d.goto(`${HOST}/empty`); await d.evaluate(seed, { KEY: 'k', CODE: 'c' });
    await d.evaluate(() => { let n = 4e6; localStorage.setItem('fill.up', ''); for (; n > 100; n = Math.floor(n / 2)) try { localStorage.setItem('fill.up', localStorage.getItem('fill.up') + 'x'.repeat(n)); } catch { /* full */ } });
    await d.goto(PAGE); await ready(d);
    const big = JSON.parse(text); big.ls['stagetracker.v1'] = JSON.stringify({ items: ['y'.repeat(50000)] });
    const bigFile = path.join(path.dirname(plain), 'big.json'); fs.writeFileSync(bigFile, JSON.stringify(big));
    const before = await d.evaluate(dump);
    await open(d, bigFile);
    assert.match(await putBack(d), /te weinig opslagruimte/);
    assert.equal(await d.evaluate(dump), before);
    console.log('ok   a failed restore changes nothing');

    version = '9.0.0'; await a.goto(PAGE); await a.waitForSelector('#update:not([hidden])');
    assert.equal(await a.textContent('#update'), 'Bijwerken naar versie 9.0.0');
    version = null; await Promise.all([a.waitForEvent('load'), a.click('#update')]);
    await a.waitForSelector('#nowRows tr'); assert.ok(await a.locator('#update').isHidden());
    console.log('ok   updater');

    for (const p of [a, b, c, d]) assert.deepEqual(p.errors, []);
    if (process.argv[2]) {
      await a.goto(PAGE); await a.waitForSelector('#nowRows tr'); await a.screenshot({ path: `${process.argv[2]}/make.png` });
      await open(a, full, PW); await a.screenshot({ path: `${process.argv[2]}/restore.png`, fullPage: true }); await putBack(a); await a.screenshot({ path: `${process.argv[2]}/done.png`, fullPage: true });
      await a.setViewportSize({ width: 360, height: 740 }); await a.click('#lang'); await a.screenshot({ path: `${process.argv[2]}/phone.png`, fullPage: true });
      assert.ok(await a.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    }
  } finally { await browser.close(); }
})().catch((e) => { console.error(e); process.exit(1); });
