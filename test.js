// node --test    (made-up data; storage itself is tested in a real browser, see check-browser.js)
const test = require('node:test');
const assert = require('node:assert');
Object.assign(globalThis, require('./crypt.js'), { location: { origin: 'https://example.github.io' } });
const { ownerOf, encode, decode, pack, merge, summary, fromFile, toFile } = require('./backup.js');
const { TEXT } = require('./text.js');

const KEY = 'NS-KEY-0123456789abcdef', CODE = 'tracker-code-123456';
const TOKEN = 'ghp_' + 'a'.repeat(36);
const snap = () => ({
  ls: {
    'ovtool.v1': JSON.stringify({ apiKey: KEY, deviceId: 'dev-1', push: { enabled: true, synced: JSON.stringify([KEY, []]) }, trajecten: [{ id: 'a' }] }),
    'tracker.token': CODE, 'tracker.lock': '{"id":"x"}', 'tracker.theme': 'dark',
    'leeromgeving:sync': JSON.stringify({ gistToken: TOKEN, gistId: 'g1', map: 'OneDrive' }), 'leeromgeving:kluis': 'a2x1aXM=',
    'stativiewer-ai-key': 'sk-ant-' + 'b'.repeat(40), 'stagetracker.v1': '{"items":[1,2]}',
    'newtool.settings': JSON.stringify({ colour: 'red', account: { password: 'hunter2hunter2' } }), 'newtool-apikey': 'abc',
  },
  dbs: [{ name: 'tracker', version: 1, stores: [{ name: 'kv', keyPath: null, autoIncrement: false, indexes: [], rows: [{ k: 'vers', v: { token: CODE } }, { k: 'last', v: { data: 1 } }, { k: 'verberg', v: true }] }] }],
});
const secrets = [KEY, CODE, TOKEN, 'a2x1aXM=', 'sk-ant-', 'hunter2', 'dev-1'];

test('without a password no key or code is in the file', async () => {
  const text = await toFile(await pack(snap(), false), '');
  for (const s of secrets) assert.ok(!text.includes(s), s);
  const f = await fromFile(text);
  assert.deepEqual(JSON.parse(f.ls['ovtool.v1']), { trajecten: [{ id: 'a' }] });
  assert.equal(f.ls['tracker.theme'], 'dark');
  assert.equal(f.ls['stagetracker.v1'], '{"items":[1,2]}');
  assert.equal(JSON.parse(f.ls['newtool.settings']).colour, 'red');
  assert.ok(!('newtool-apikey' in f.ls));
  assert.deepEqual(f.dbs[0].stores[0].rows, [{ k: 'verberg', v: true }]);
  assert.ok(f.left.some((l) => l.at === 'ovtool.v1' && l.path[0] === 'apiKey'));
});

test('with a password keys are in the file, but not readable, and device settings stay out', async () => {
  const text = await toFile(await pack(snap(), true), 'correct horse battery');
  for (const s of [...secrets, 'stagetracker']) assert.ok(!text.includes(s), s);
  await assert.rejects(fromFile(text), /password/);
  await assert.rejects(fromFile(text, 'wrong password'), /wrong/);
  const f = await fromFile(text, 'correct horse battery');
  assert.equal(JSON.parse(f.ls['ovtool.v1']).apiKey, KEY);
  assert.equal(f.ls['tracker.token'], CODE);
  assert.ok(!('tracker.lock' in f.ls));
  assert.ok(!('push' in JSON.parse(f.ls['ovtool.v1'])));
  assert.equal(JSON.parse(f.ls['leeromgeving:sync']).gistToken, TOKEN);
});

test('a restore without keys keeps the key and device settings of this browser', async () => {
  const f = await pack(snap(), false), now = JSON.stringify({ apiKey: 'MINE', deviceId: 'dev-2', trajecten: [] });
  const out = JSON.parse(merge('ovtool.v1', f.ls['ovtool.v1'], now, f.left));
  assert.deepEqual(out, { trajecten: [{ id: 'a' }], apiKey: 'MINE', deviceId: 'dev-2' });
  const own = JSON.parse(merge('newtool.settings', f.ls['newtool.settings'], '{"account":{"password":"other"}}', f.left));
  assert.equal(own.account.password, 'other');
  const full = await pack(snap(), true);
  assert.equal(JSON.parse(merge('ovtool.v1', full.ls['ovtool.v1'], now, full.left)).apiKey, KEY);
});

test('values that JSON does not have survive', async () => {
  const v = { d: new Date(5), u: undefined, n: NaN, i: -Infinity, big: 12n, m: new Map([['a', new Set([1])]]), f: new Float32Array([1.5, 2]), part: new Uint8Array([9, 8, 7]).subarray(1), $type: 'mine', list: [null, { x: 1 }], ['__proto__x']: 1 };
  const back = decode(JSON.parse(JSON.stringify(await encode(v))));
  assert.deepEqual(back, { ...v, part: new Uint8Array([8, 7]) });
  const blob = decode(JSON.parse(JSON.stringify(await encode(new Blob(['gel'], { type: 'image/png' })))));
  assert.equal(await blob.text(), 'gel'); assert.equal(blob.type, 'image/png');
  const handle = { [Symbol.toStringTag]: 'FileSystemDirectoryHandle' };
  await assert.rejects(encode(handle)); // the link to a folder cannot go in a file
});

test('apps are recognised, unknown ones are kept under their own name', () => {
  assert.equal(ownerOf('labkit-gels', 'db').id, 'labkit');
  assert.equal(ownerOf('leeromgeving-plaatjes', 'db').id, 'leeromgeving');
  assert.equal(ownerOf('lkFig', 'ls').id, 'labkit');
  assert.equal(ownerOf('lang', 'ls').id, 'other:lang');
  assert.equal(ownerOf('web-app-backup:last', 'ls'), null);
  assert.deepEqual(summary({ ls: { 'zeta.a': '1', 'zeta.b': '22', 'ovtool.v1': '{}' }, dbs: [] }).map((a) => [a.name, a.items]), [['OV-tool', 1], ['zeta', 2]]);
});

test('wrong files are refused', async () => {
  await assert.rejects(fromFile('hello'), /notbackup/);
  await assert.rejects(fromFile('{"app":"Labkit BML"}'), /notbackup/);
  await assert.rejects(fromFile('{"app":"web-app-backup","v":2}'), /newer/);
  await assert.rejects(fromFile('{"app":"web-app-backup","v":1,"ls":{"a":1},"dbs":[],"left":[]}'), /damaged/);
});

test('both languages have the same texts, and the version numbers match', () => {
  const keys = (o) => Object.entries(o).flatMap(([k, v]) => (Array.isArray(v) ? [`${k}:${v.length}`] : typeof v === 'object' ? keys(v).map((x) => `${k}.${x}`) : [`${k}${(v.match(/\{\w+\}/g) || []).sort()}`])).sort();
  assert.deepEqual(keys(TEXT.nl), keys(TEXT.en));
  const app = require('node:fs').readFileSync(`${__dirname}/app.js`, 'utf8');
  assert.equal(app.match(/VERSION = '(.+?)'/)[1], require('./version.json').version);
});
