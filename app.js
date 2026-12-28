'use strict';
const VERSION = '1.1.0'; // same as version.json
const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const recall = (k) => { try { return localStorage.getItem(`${OWN}:${k}`); } catch { return null; } };
const remember = (k, v) => { try { localStorage.setItem(`${OWN}:${k}`, v); } catch { /* not remembered */ } };
let lang = recall('lang') || (navigator.language.startsWith('nl') ? 'nl' : 'en');
const t = (key, vars = {}) => TEXT[lang][key].replace(/\{(\w+)\}/g, (_, k) => vars[k]);

let snap = null;      // what this browser holds
let file = null;      // the opened backup
let undo = null;      // undoes the last restore
let newer = '';       // version on the website, if it is not this one
let busy = false;
let say = () => [];   // builds the message again in the other language

const date = (iso) => new Date(iso).toLocaleString(lang === 'nl' ? 'nl-NL' : 'en-GB', { dateStyle: 'long', timeStyle: 'short' });
const size = (n) => { if (n < 1000) return '< 1 kB'; const [d, u] = n < 1e6 ? [1e3, 'kB'] : [1e6, 'MB']; return `${(n / d).toLocaleString(lang === 'nl' ? 'nl-NL' : 'en-GB', { maximumFractionDigits: n / d < 10 ? 1 : 0 })} ${u}`; };
const both = (a) => `${a.items} · ${size(a.size)}`;
const line = (text, className = '') => el('p', { textContent: text, className });
function message(build) { say = build; $('message').replaceChildren(...build()); }
function failed(e, fallback) {
  const code = e.name === 'QuotaExceededError' ? 'full' : e.message, known = TEXT[lang].err[code];
  return known || TEXT[lang].err[fallback].replace('{m}', e.message);
}

// "OV-tool (NS-sleutel), StatiViewer (Claude-sleutel)"
function leftText(left, whys) {
  const apps = new Map();
  for (const l of left) {
    if (!whys.includes(l.why)) continue;
    const things = TEXT[lang].things, last = l.path && l.path.at(-1);
    const name = things[last] || things[l.at] || (['device'].includes(l.why) ? null : l.path ? `${l.at}: ${l.path.join('.')}` : l.at);
    if (name) apps.set(l.name, (apps.get(l.name) || new Set()).add(name));
  }
  return [...apps].map(([app, names]) => `${app} (${[...names].join(', ')})`).join(', ');
}

function draw() {
  document.documentElement.lang = lang;
  document.title = t('app');
  for (const e of document.querySelectorAll('[data-t]')) e.textContent = t(e.dataset.t);
  $('lang').textContent = t('other');
  feedback($('feedback'), { id: 'web-app-backup', version: VERSION, lang });
  const last = recall('last');
  $('last').textContent = last ? t('last', { d: date(last) }) : t('never');
  $('update').hidden = !newer || !!undo; // an update reloads the page, and then undo is gone
  $('update').textContent = t('update', { v: newer });
  $('aboutList').replaceChildren(...TEXT[lang].about.map((s) => el('li', { textContent: s.replace('{o}', location.host) })));
  $('network').textContent = `${t('network', { o: location.host })} ${t('version', { v: VERSION })}`;

  const now = snap ? summary(snap) : [];
  $('make').hidden = !!file; $('put').hidden = $('back').hidden = !file;
  $('intro').textContent = location.protocol === 'file:' ? t('local') : !snap ? t('reading') : now.length ? t('intro') : t('empty', { o: location.host });
  $('nowTable').hidden = $('saveForm').hidden = !now.length;
  $('nowRows').replaceChildren(...now.map((a) => el('tr', {},
    el('th', { scope: 'row' }, a.name, ...(a.id === 'tracker' ? [el('small', { textContent: t('trackerNote') })] : [])),
    el('td', { className: 'num', textContent: a.items }), el('td', { className: 'num', textContent: size(a.size) }))));
  if (file) {
    $('fileTitle').textContent = t('restoreTitle', { d: date(file.made) });
    $('from').hidden = file.from === location.origin; $('from').textContent = t('fromElse', { o: file.from });
    const off = new Set([...$('fileRows').querySelectorAll('input:not(:checked)')].map((i) => i.value));
    $('fileRows').replaceChildren(...summary(file).map((a) => {
      const mine = now.find((x) => x.id === a.id), box = el('input', { type: 'checkbox', value: a.id, checked: !off.has(a.id) });
      box.setAttribute('aria-label', t('pick', { a: a.name }));
      return el('tr', {}, el('th', { scope: 'row' }, el('label', {}, box, a.name)),
        el('td', { className: 'num', textContent: both(a) }), el('td', { className: 'num', textContent: mine ? both(mine) : t('nothing') }));
    }));
  }
  $('message').replaceChildren(...say());
}
async function look() {
  if (location.protocol === 'file:') return draw();
  try { snap = await snapshot(); } catch (e) { message(() => [line(failed(e, 'read'), 'bad')]); }
  draw();
}
// One thing at a time: the buttons are off while something runs.
async function work(job) {
  if (busy) return;
  busy = true;
  for (const id of ['save', 'restore', 'file', 'back']) $(id).disabled = true;
  try { await job(); } finally { busy = false; for (const id of ['save', 'restore', 'file', 'back']) $(id).disabled = false; }
}

/* ---- make a backup ---- */
const withPassword = () => $('saveForm').elements.mode.value === 'pw';
const showPassword = () => { $('pwRow').hidden = !withPassword(); };
$('saveForm').addEventListener('change', showPassword);
showPassword(); // a reload can bring back the other choice
$('saveForm').addEventListener('submit', (ev) => {
  ev.preventDefault();
  const password = withPassword() ? $('pw').value : '';
  if (withPassword()) {
    const wrong = password.length < 10 ? 'short' : password !== $('pw2').value ? 'differ' : '';
    if (wrong) { message(() => [line(t(wrong), 'bad')]); $(wrong === 'short' ? 'pw' : 'pw2').focus(); return; }
  }
  work(async () => {
    message(() => [line(t('busy'))]);
    try {
      snap = await snapshot(); // again: an app may have changed something since the page opened
      const data = await pack(snap, !!password);
      const blob = new Blob([await toFile(data, password)], { type: 'application/json' });
      const d = new Date(), two = (n) => String(n).padStart(2, '0');
      const name = `web-apps-${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}-${two(d.getHours())}${two(d.getMinutes())}.json`;
      const url = URL.createObjectURL(blob);
      el('a', { href: url, download: name }).click();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      remember('last', data.made);
      $('pw').value = $('pw2').value = '';
      message(() => {
        const list = [line(t('saved', { f: name, s: size(blob.size) }), 'good')];
        for (const [key, why] of [['leftSecret', 'secret'], ['leftDevice', 'device'], ['leftBad', 'unreadable']]) { const l = leftText(data.left, [why]); if (l) list.push(line(t(key, { l }))); }
        return list;
      });
      draw();
    } catch (e) { message(() => [line(failed(e, 'read'), 'bad')]); }
  });
});

/* ---- open a backup ---- */
function askPassword(text) {
  return new Promise((ok) => {
    let got = null;
    $('askPw').value = ''; $('askBad').textContent = '';
    $('askForm').onsubmit = async (ev) => {
      ev.preventDefault();
      if (!$('askPw').value) return;
      $('askBad').textContent = t('busy');
      try { got = await fromFile(text, $('askPw').value); $('ask').close(); } catch (e) { $('askBad').textContent = failed(e, 'damaged'); $('askPw').select(); }
    };
    $('askNo').onclick = () => $('ask').close();
    $('ask').onclose = () => { $('askPw').value = ''; ok(got); };
    $('ask').showModal();
  });
}
$('file').addEventListener('change', () => work(async () => {
  const chosen = $('file').files[0]; $('file').value = '';
  if (!chosen) return;
  try {
    const text = await chosen.text();
    let got; try { got = await fromFile(text); } catch (e) { if (e.message !== 'password') throw e; got = await askPassword(text); }
    if (!got) return;
    file = got; undo = null; $('fileRows').replaceChildren(); message(() => []);
    await look();
  } catch (e) { message(() => [line(failed(e, 'damaged'), 'bad')]); }
}));
$('back').addEventListener('click', () => { file = null; undo = null; message(() => []); look(); });

$('restore').addEventListener('click', () => work(async () => {
  const boxes = [...$('fileRows').querySelectorAll('input:checked')], ids = boxes.map((b) => b.value);
  const names = summary(file).filter((a) => ids.includes(a.id)).map((a) => a.name).join(', ');
  if (!ids.length) { message(() => [line(t('none'), 'bad')]); return; }
  $('sure').textContent = t('sure', { l: names });
  $('confirm').returnValue = 'no'; $('confirm').showModal();
  await new Promise((ok) => $('confirm').addEventListener('close', ok, { once: true }));
  if ($('confirm').returnValue !== 'yes') return;
  message(() => [line(t('busy'))]);
  try {
    undo = await restore(file, ids);
    const left = file.left.filter((l) => ids.includes(l.app));
    message(() => {
      const again = leftText(left, ['secret', 'device']);
      const button = el('button', { type: 'button', id: 'undo', textContent: t('undo') });
      button.addEventListener('click', takeBack);
      return [line(t('done', { l: names }), 'good'), line(t('doneText')), ...(again ? [line(t('again', { l: again }))] : []), el('div', { className: 'row' }, button)];
    });
  } catch (e) { message(() => [line(failed(e, 'restore'), 'bad')]); }
  await look();
}));
const takeBack = () => work(async () => {
  try { await undo(); undo = null; message(() => [line(t('undone'), 'good')]); }
  catch (e) { message(() => [line(failed(e, 'halfway'), 'bad')]); }
  await look();
});

/* ---- updater ---- */
const PARTS = ['./', 'crypt.js', 'backup.js', 'text.js', 'app.js'];
async function checkVersion() {
  if (location.protocol === 'file:') return;
  try {
    const { version } = await (await fetch(`version.json?${Date.now()}`, { cache: 'no-store' })).json();
    if (/^\d+\.\d+\.\d+$/.test(version) && version !== VERSION) { newer = version; draw(); }
  } catch { /* offline */ }
}
$('update').addEventListener('click', async () => {
  try {
    // Refresh the browser's own copy of every part, then load the page again.
    for (const r of await Promise.all(PARTS.map((p) => fetch(p, { cache: 'reload' })))) if (!r.ok) throw new Error(r.status);
    location.reload();
  } catch { message(() => [line(t('updateFail'), 'bad')]); }
});

$('help').addEventListener('click', () => $('about').showModal());
$('lang').addEventListener('click', () => { lang = lang === 'nl' ? 'en' : 'nl'; remember('lang', lang); draw(); });
draw(); look(); checkVersion();
