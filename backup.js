'use strict';
// Reads and writes everything the apps keep in this browser. No interface here; see app.js.

// Which app a localStorage key or an IndexedDB database belongs to. Anything else is still backed up,
// under the first part of its name.
const APPS = [
  { id: 'labkit', name: 'Labkit BML', ls: /^(labkit:|lk[A-Z]|sg-read2?$|pipettes$|afreq$)/, db: /^labkit-/ },
  { id: 'leeromgeving', name: 'Leeromgeving BML', ls: /^leeromgeving:/, db: /^leeromgeving(-|$)/ },
  { id: 'stativiewer', name: 'StatiViewer', ls: /^stativiewer/, db: /^keyval-store$/ },
  { id: 'stagetracker', name: 'Stagetracker', ls: /^stagetracker\./ },
  { id: 'ovtool', name: 'OV-tool', ls: /^ovtool\./ },
  { id: 'tracker', name: 'Investment tracker', ls: /^tracker\./, db: /^tracker$/ },
  { id: 'repo-dashboard', name: 'Repo-dashboard', ls: /^repo-dashboard-/ },
];
const OWN = 'web-app-backup';

// What needs care. A place is the localStorage key, or database/store/key.
//   secret: only in a file with a password
//   device: only works in this browser (a fingerprint lock, a push address), so never in the file
//   cache:  the app fetches or calculates it again, so never in the file
const RULES = [
  { at: /^ovtool\.v1$/, field: 'apiKey', why: 'secret' },
  { at: /^ovtool\.v1$/, field: 'deviceId', why: 'device' },
  { at: /^ovtool\.v1$/, field: 'push', why: 'device' },
  { at: /^tracker\.(token|lees|friend|cal)$/, why: 'secret' },
  { at: /^tracker\.(lock|ordlock|wand|vers|workerOud)$/, why: 'device' },
  { at: /^tracker\.last$/, why: 'cache' },
  { at: /^tracker\/kv\/vers$/, why: 'device' },
  { at: /^tracker\/kv\/(last|home-snap|widget|badge|prefsQueue|calc:.*)$/, why: 'cache' },
  { at: /^leeromgeving:kluis$/, why: 'secret' },
  { at: /^leeromgeving:sync$/, field: 'gistToken', why: 'secret' },
  { at: /^leeromgeving:sync$/, field: 'map', why: 'device' },
  { at: /^leeromgeving:sync$/, field: 'mapTijd', why: 'device' },
  { at: /^leeromgeving\/kv\/map$/, why: 'device' },
  { at: /^stativiewer-ai-key$/, why: 'secret' },
];
// For apps this page does not know: names that suggest a key. For every app: text that looks like a known kind of token.
const SECRET_NAME = /token|secret|passw|wachtwoord|api[-_. ]?key|sleutel|credential|private[-_. ]?key/i;
const SECRET_TEXT = /\b(gh[pousr]_|github_pat_|sk-)[\w-]{16,}/;

const wholeRule = (place) => RULES.find((r) => !r.field && r.at.test(place));
const fieldRules = (place) => RULES.filter((r) => r.field && r.at.test(place));

function ownerOf(name, kind) {
  if (name.startsWith(OWN)) return null;
  const app = APPS.find((a) => a[kind] && a[kind].test(name));
  if (app) return { id: app.id, name: app.name, known: true };
  const start = name.split(/[.:_-]/)[0] || name;
  return { id: 'other:' + start, name: start, known: false };
}
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const parseObject = (s) => { try { const v = JSON.parse(s); return v !== null && typeof v === 'object' ? v : null; } catch { return null; } };
const filled = (v) => v !== undefined && v !== null && v !== '';

/* ---- values that JSON does not have ---- */
const toBase64 = (bytes) => { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s); };
const fromBase64 = (text) => { const s = atob(text), out = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i); return out; };
const TYPED = ['Int8Array', 'Uint8Array', 'Uint8ClampedArray', 'Int16Array', 'Uint16Array', 'Int32Array', 'Uint32Array', 'Float32Array', 'Float64Array', 'BigInt64Array', 'BigUint64Array', 'DataView'];
const kindOf = (v) => Object.prototype.toString.call(v).slice(8, -1);

// Throws for what cannot be stored in a file, such as the handle of a folder.
async function encode(v) {
  if (v === undefined) return { $type: 'undefined' };
  if (typeof v === 'number' && !Number.isFinite(v)) return { $type: 'number', v: String(v) };
  if (typeof v === 'bigint') return { $type: 'bigint', v: String(v) };
  if (v === null || typeof v !== 'object') return v;
  if (Array.isArray(v)) { const out = []; for (const x of v) out.push(await encode(x)); return out; }
  const kind = kindOf(v);
  if (kind === 'Date') return { $type: 'date', v: v.getTime() };
  if (kind === 'ArrayBuffer') return { $type: 'buffer', v: toBase64(new Uint8Array(v)) };
  if (TYPED.includes(kind)) return { $type: 'typed', kind, v: toBase64(new Uint8Array(v.buffer, v.byteOffset, v.byteLength)) };
  if (kind === 'Blob' || kind === 'File') return { $type: 'blob', mime: v.type, name: v.name, modified: v.lastModified, v: toBase64(new Uint8Array(await v.arrayBuffer())) };
  if (kind === 'Map') return { $type: 'map', v: await encode([...v]) };
  if (kind === 'Set') return { $type: 'set', v: await encode([...v]) };
  if (kind !== 'Object') throw new TypeError(kind);
  const list = [];
  for (const [k, x] of Object.entries(v)) list.push([k, await encode(x)]);
  return '$type' in v ? { $type: 'object', v: list } : Object.fromEntries(list);
}
function decode(v) {
  if (v === null || typeof v !== 'object') return v;
  if (Array.isArray(v)) return v.map(decode);
  switch (v.$type) {
    case undefined: return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, decode(x)]));
    case 'undefined': return undefined;
    case 'number': return Number(v.v);
    case 'bigint': return BigInt(v.v);
    case 'date': return new Date(v.v);
    case 'buffer': return fromBase64(v.v).buffer;
    case 'typed': if (!TYPED.includes(v.kind)) break; return new globalThis[v.kind](fromBase64(v.v).buffer);
    case 'blob': return v.name === undefined ? new Blob([fromBase64(v.v)], { type: v.mime }) : new File([fromBase64(v.v)], v.name, { type: v.mime, lastModified: v.modified });
    case 'map': return new Map(decode(v.v));
    case 'set': return new Set(decode(v.v));
    case 'object': return Object.fromEntries(v.v.map(([k, x]) => [k, decode(x)]));
  }
  throw new Error('damaged');
}
function sizeOf(v) {
  if (typeof v === 'string') return v.length;
  if (v === null || typeof v !== 'object') return 8;
  if (typeof v.byteLength === 'number') return v.byteLength;
  if (['blob', 'buffer', 'typed'].includes(v.$type)) return Math.floor(v.v.length * 3 / 4); // base64
  if (typeof v.size === 'number' && typeof v.arrayBuffer === 'function') return v.size;
  return Object.entries(v).reduce((n, [k, x]) => n + k.length + sizeOf(x), 0);
}

/* ---- IndexedDB ---- */
const result = (r) => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const finished = (tx) => new Promise((ok, no) => { tx.oncomplete = () => ok(); tx.onerror = tx.onabort = () => no(tx.error || new Error('aborted')); });

function openDb(name, version, upgrade) {
  return new Promise((ok, no) => {
    const r = version ? indexedDB.open(name, version) : indexedDB.open(name);
    let given = false;
    r.onupgradeneeded = () => { if (upgrade) upgrade(r.result, r.transaction); };
    r.onblocked = () => { given = true; no(new Error('blocked')); };
    r.onerror = () => no(r.error);
    r.onsuccess = () => { if (given) r.result.close(); else { r.result.onversionchange = () => r.result.close(); ok(r.result); } };
  });
}
async function readDb({ name, version }) {
  const db = await openDb(name);
  try {
    const stores = [];
    for (const store of db.objectStoreNames) {
      const s = db.transaction(store).objectStore(store);
      const indexes = [...s.indexNames].map((n) => { const i = s.index(n); return { name: n, keyPath: i.keyPath, unique: i.unique, multiEntry: i.multiEntry }; });
      const [keys, values] = await Promise.all([result(s.getAllKeys()), result(s.getAll())]);
      stores.push({ name: store, keyPath: s.keyPath, autoIncrement: s.autoIncrement, indexes, rows: keys.map((k, i) => ({ k, v: values[i] })) });
    }
    return { name, version, stores };
  } finally { db.close(); }
}
// Replaces the contents of one database in one transaction: all of it, or nothing.
async function writeDb(d, keep = () => false) {
  const now = (await indexedDB.databases()).find((x) => x.name === d.name);
  const build = (db, tx) => {
    for (const s of d.stores) {
      if (db.objectStoreNames.contains(s.name)) continue;
      const made = db.createObjectStore(s.name, { keyPath: s.keyPath ?? undefined, autoIncrement: s.autoIncrement });
      for (const i of s.indexes) made.createIndex(i.name, i.keyPath, { unique: i.unique, multiEntry: i.multiEntry });
    }
  };
  const db = await openDb(d.name, now && now.version >= d.version ? undefined : d.version, build);
  try {
    if (!d.stores.length) return;
    if (d.stores.some((s) => !db.objectStoreNames.contains(s.name))) throw new Error('stores');
    const tx = db.transaction(d.stores.map((s) => s.name), 'readwrite'), end = finished(tx);
    end.catch(() => { });
    try {
      for (const s of d.stores) {
        const store = tx.objectStore(s.name);
        for (const k of await result(store.getAllKeys())) if (!keep(`${d.name}/${s.name}/${String(k)}`)) store.delete(k);
        for (const { k, v } of s.rows) store.keyPath === null ? store.put(v, k) : store.put(v);
      }
    } catch (e) { try { tx.abort(); } catch { /* already stopped */ } throw e; }
    await end;
  } finally { db.close(); }
}

/* ---- backup ---- */
// Everything as it is now, unchanged. Also used to undo a restore.
async function snapshot() {
  const ls = {};
  for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (ownerOf(k, 'ls')) ls[k] = localStorage.getItem(k); }
  const dbs = [];
  for (const d of await indexedDB.databases()) if (ownerOf(d.name, 'db')) dbs.push(await readDb(d));
  return { ls, dbs };
}

// Empties fields that look like a key and reports their path. Works on JSON values only.
function scrub(v, known, found, path = []) {
  if (typeof v === 'string') {
    if (!v || !(SECRET_TEXT.test(v) || (!known && path.length && SECRET_NAME.test(String(path.at(-1)))))) return v;
    found.push(path);
    return '';
  }
  if (v === null || typeof v !== 'object') return v;
  if (Array.isArray(v)) return v.map((x, i) => scrub(x, known, found, [...path, i]));
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, scrub(x, known, found, [...path, k])]));
}

// The contents of the backup file. `left` lists what is not in it and why.
async function pack(snap, secrets) {
  const ls = {}, dbs = [], left = [];
  const leave = (owner, why, at, path) => left.push({ app: owner.id, name: owner.name, why, at, ...(path && { path }) });
  for (const [key, text] of Object.entries(snap.ls)) {
    const owner = ownerOf(key, 'ls'), rule = wholeRule(key);
    if (rule && !(rule.why === 'secret' && secrets)) { leave(owner, rule.why, key); continue; }
    let value = parseObject(text), changed = false;
    if (isObject(value)) for (const r of fieldRules(key)) {
      if (!(r.field in value) || (r.why === 'secret' && secrets)) continue;
      if (filled(value[r.field])) leave(owner, r.why, key, [r.field]);
      delete value[r.field]; changed = true;
    }
    if (!secrets) {
      const found = [];
      if (value) { value = scrub(value, owner.known, found); changed ||= found.length > 0; for (const p of found) leave(owner, 'secret', key, p); }
      else if (SECRET_TEXT.test(text) || (!owner.known && SECRET_NAME.test(key))) { leave(owner, 'secret', key); continue; }
    }
    ls[key] = changed ? JSON.stringify(value) : text;
  }
  for (const d of snap.dbs) {
    const owner = ownerOf(d.name, 'db'), stores = [];
    for (const s of d.stores) {
      const rows = [];
      for (const { k, v } of s.rows) {
        const at = `${d.name}/${s.name}/${String(k)}`, rule = wholeRule(at);
        if (rule && !(rule.why === 'secret' && secrets)) { leave(owner, rule.why, at); continue; }
        try {
          let value = await encode(v);
          if (!secrets) {
            if (typeof value === 'string' && (SECRET_TEXT.test(value) || (!owner.known && SECRET_NAME.test(at)))) { leave(owner, 'secret', at); continue; }
            const found = []; value = scrub(value, owner.known, found);
            for (const p of found) leave(owner, 'secret', at, p);
          }
          rows.push({ k: await encode(k), v: value });
        } catch { leave(owner, 'unreadable', at); }
      }
      stores.push({ ...s, rows });
    }
    dbs.push({ ...d, stores });
  }
  return { app: OWN, v: 1, made: new Date().toISOString(), from: location.origin, secrets, ls, dbs, left };
}

/* ---- the file ---- */
async function toFile(data, password) {
  if (!password) return JSON.stringify(data);
  return JSON.stringify({ app: OWN, v: 1, encrypted: toBase64(await encrypt(JSON.stringify(data), password)) });
}
// Throws Error with message notbackup, newer, password (needed), wrong (password) or damaged.
async function fromFile(text, password) {
  let f; try { f = JSON.parse(text); } catch { throw new Error('notbackup'); }
  if (!isObject(f) || f.app !== OWN) throw new Error('notbackup');
  if (!(f.v <= 1)) throw new Error('newer');
  if (f.encrypted !== undefined) {
    if (!password) throw new Error('password');
    let plain; try { plain = await decrypt(fromBase64(f.encrypted), password); } catch { throw new Error('wrong'); }
    f = JSON.parse(plain);
  }
  const ok = isObject(f.ls) && Object.values(f.ls).every((v) => typeof v === 'string') && Array.isArray(f.left) && Array.isArray(f.dbs)
    && f.dbs.every((d) => isObject(d) && typeof d.name === 'string' && Number.isInteger(d.version) && Array.isArray(d.stores)
      && d.stores.every((s) => isObject(s) && typeof s.name === 'string' && Array.isArray(s.indexes) && Array.isArray(s.rows) && s.rows.every(isObject)));
  if (!ok) throw new Error('damaged');
  return f;
}

// Per app: how many items and how large. Works on a snapshot and on the contents of a file.
function summary({ ls, dbs }) {
  const apps = new Map();
  const add = (owner, items, size) => {
    if (!owner || !items) return;
    const a = apps.get(owner.id) || { ...owner, items: 0, size: 0 };
    a.items += items; a.size += size; apps.set(owner.id, a);
  };
  for (const [k, v] of Object.entries(ls)) add(ownerOf(k, 'ls'), 1, k.length + v.length);
  for (const d of dbs) for (const s of d.stores) add(ownerOf(d.name, 'db'), s.rows.length, s.rows.reduce((n, r) => n + sizeOf(r.v), 0));
  const order = (a) => { const i = APPS.findIndex((x) => x.id === a.id); return i < 0 ? APPS.length : i; };
  return [...apps.values()].sort((a, b) => order(a) - order(b) || a.name.localeCompare(b.name));
}

/* ---- restore ---- */
const getPath = (v, path) => path.reduce((x, k) => (x !== null && typeof x === 'object' ? x[k] : undefined), v);
function setPath(v, path, x) { const o = getPath(v, path.slice(0, -1)); if (o !== null && typeof o === 'object') o[path.at(-1)] = x; }

// A key or device setting that is not in the file keeps the value it has in this browser.
function merge(key, text, nowText, left) {
  const value = parseObject(text), now = nowText === null ? null : parseObject(nowText);
  if (!value || !now) return text;
  let changed = false;
  for (const r of fieldRules(key)) {
    if (!filled(now[r.field]) || (r.why === 'secret' && filled(value[r.field]))) continue;
    value[r.field] = now[r.field]; changed = true;
  }
  for (const l of left) {
    if (l.at !== key || l.why !== 'secret' || !Array.isArray(l.path)) continue;
    const mine = getPath(now, l.path);
    if (filled(mine) && !filled(getPath(value, l.path))) { setPath(value, l.path, mine); changed = true; }
  }
  return changed ? JSON.stringify(value) : text;
}

function writeLs(items, ids, keep) {
  const old = Object.keys(localStorage).filter((k) => ids.has(ownerOf(k, 'ls')?.id));
  for (const k of old) if (!(k in items) && !keep(k)) localStorage.removeItem(k);
  for (const [k, v] of Object.entries(items)) localStorage.setItem(k, v);
}

// Replaces the data of the chosen apps. If anything fails, everything goes back to how it was.
// Returns a function that undoes the restore.
async function restore(file, appIds) {
  const ids = new Set(appIds), before = await snapshot();
  const mine = (name, kind) => ids.has(ownerOf(name, kind)?.id);
  const leftWhole = new Set(file.left.filter((l) => !l.path).map((l) => l.at));
  const keep = (place) => leftWhole.has(place) || !!wholeRule(place);
  const items = Object.fromEntries(Object.entries(file.ls).filter(([k]) => mine(k, 'ls')).map(([k, v]) => [k, merge(k, v, localStorage.getItem(k), file.left)]));
  const dbs = file.dbs.filter((d) => mine(d.name, 'db')).map((d) => ({ ...d, stores: d.stores.map((s) => ({ ...s, rows: s.rows.map((r) => ({ k: decode(r.k), v: decode(r.v) })) })) }));

  const undo = async () => {
    writeLs(Object.fromEntries(Object.entries(before.ls).filter(([k]) => mine(k, 'ls'))), ids, () => false);
    for (const d of dbs) {
      const old = before.dbs.find((x) => x.name === d.name);
      if (old) await writeDb(old); else await result(indexedDB.deleteDatabase(d.name));
    }
  };
  try {
    writeLs(items, ids, keep);
    for (const d of dbs) await writeDb(d, keep);
  } catch (e) {
    try { await undo(); } catch (e2) { throw new Error('halfway', { cause: e2 }); }
    throw e;
  }
  return undo;
}

if (typeof module !== 'undefined') module.exports = { ownerOf, encode, decode, scrub, pack, merge, summary, fromFile, toFile };
