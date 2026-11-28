/* Hembudget – offline-först budgetapp med krypterad synk mellan telefoner. */
'use strict';

const APP_VERSION = '1.0.0';            // ändra även VERSION i sw.js vid ny release
const MANADER = ['', 'Januari', 'Februari', 'Mars', 'April', 'Maj', 'Juni', 'Juli',
  'Augusti', 'September', 'Oktober', 'November', 'December'];
const STANDARD_KATEGORIER = [
  ['Boende', 'utgift'], ['Mat', 'utgift'], ['Transport', 'utgift'], ['Försäkringar', 'utgift'],
  ['Abonnemang', 'utgift'], ['Nöje & restaurang', 'utgift'], ['Kläder', 'utgift'],
  ['Hälsa', 'utgift'], ['Övrigt', 'utgift'], ['Sparande', 'sparande'], ['Buffert årskostnader', 'sparande'],
];
const V0 = '0000000000000-0';

// ---------------------------------------------------------------- hjälpfunktioner
const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const krFmt = new Intl.NumberFormat('sv-SE', { maximumFractionDigits: 0 });
const kr = v => krFmt.format(Math.round(v || 0)) + ' kr';
const slug = s => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const pad = (n, l = 2) => String(n).padStart(l, '0');
const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const idag = () => iso(new Date());
const parseDatum = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const dagarIManad = (y, m) => new Date(y, m, 0).getDate();
const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : [...crypto.getRandomValues(new Uint8Array(16))].map(b => pad(b.toString(16))).join(''));
function parseBelopp(s) {
  s = String(s ?? '').replace(/[\s ]/g, '').replace(/kr$/i, '');
  if (s.includes(',') && s.includes('.')) s = s.replace(/\./g, '');
  const v = parseFloat(s.replace(',', '.'));
  if (!isFinite(v)) throw new Error('Ogiltigt belopp');
  return v;
}
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => t.hidden = true, 2600);
}

// ---------------------------------------------------------------- lagring (IndexedDB)
const Store = {
  recs: new Map(), meta: {}, db: null, dev: null, senaste: 0,

  async open() {
    this.db = await new Promise((res, rej) => {
      const r = indexedDB.open('hembudget', 1);
      r.onupgradeneeded = () => { r.result.createObjectStore('rec', { keyPath: 'id' }); r.result.createObjectStore('meta'); };
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    });
    const [recs, meta] = await Promise.all([this._all('rec'), this._allMeta()]);
    recs.forEach(r => this.recs.set(r.id, r));
    this.meta = meta;
    if (!this.meta.dev) await this.setMeta('dev', [...crypto.getRandomValues(new Uint8Array(4))].map(b => pad(b.toString(16))).join(''));
    this.dev = this.meta.dev;
    for (const [namn, typ] of STANDARD_KATEGORIER) {
      const id = 'kat:' + slug(namn);
      if (!this.recs.has(id)) await this._put({ id, t: 'kat', d: { namn, typ, budget: 0 }, v: V0, del: 0, dirty: 0 });
    }
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  },
  _tx(store, mode = 'readonly') { return this.db.transaction(store, mode).objectStore(store); },
  _all(store) { return new Promise((res, rej) => { const r = this._tx(store).getAll(); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); },
  _allMeta() {
    return new Promise((res, rej) => {
      const out = {}; const r = this._tx('meta').openCursor();
      r.onsuccess = () => { const c = r.result; if (c) { out[c.key] = c.value; c.continue(); } else res(out); };
      r.onerror = () => rej(r.error);
    });
  },
  _put(rec) {
    this.recs.set(rec.id, rec);
    return new Promise((res, rej) => { const r = this._tx('rec', 'readwrite').put(rec); r.onsuccess = res; r.onerror = () => rej(r.error); });
  },
  async putMany(recs) {
    recs.forEach(r => this.recs.set(r.id, r));
    await new Promise((res, rej) => {
      const tx = this.db.transaction('rec', 'readwrite'); const s = tx.objectStore('rec');
      recs.forEach(r => s.put(r)); tx.oncomplete = res; tx.onerror = () => rej(tx.error);
    });
  },
  setMeta(k, v) {
    this.meta[k] = v;
    return new Promise((res, rej) => { const r = this._tx('meta', 'readwrite').put(v, k); r.onsuccess = res; r.onerror = () => rej(r.error); });
  },
  delMeta(k) {
    delete this.meta[k];
    return new Promise(res => { const r = this._tx('meta', 'readwrite').delete(k); r.onsuccess = res; r.onerror = res; });
  },
  nyV() {
    const ts = Math.max(Date.now(), this.senaste + 1); this.senaste = ts;
    return pad(ts, 13) + '-' + this.dev;
  },
  async spara(t, id, d) {
    await this._put({ id, t, d, v: this.nyV(), del: 0, dirty: 1 });
    Synk.snart();
  },
  async tabort(id) {
    const r = this.recs.get(id); if (!r) return;
    await this._put({ ...r, d: {}, v: this.nyV(), del: 1, dirty: 1 });
    Synk.snart();
  },
  alla(t) {
    const out = [];
    for (const r of this.recs.values()) if (r.t === t && !r.del) out.push({ id: r.id, ...r.d });
    return out;
  },
  get(id) { const r = this.recs.get(id); return r && !r.del ? { id: r.id, ...r.d } : null; },
  inst(nyckel, std) { const r = this.get('inst:' + nyckel); return r ? r.varde : std; },
};

// ---------------------------------------------------------------- budgetlogik
const lonedag = () => Number(Store.inst('lonedag', 25));
const sparmal = () => Number(Store.inst('sparmal', 3000));
function periodFor(datum) {
  const d = typeof datum === 'string' ? parseDatum(datum) : datum, L = lonedag();
  if (d.getDate() >= L) return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
  const f = new Date(d.getFullYear(), d.getMonth() - 1, 1);
  return `${f.getFullYear()}-${pad(f.getMonth() + 1)}`;
}
function periodIntervall(p) {
  const [y, m] = p.split('-').map(Number), L = lonedag();
  const start = new Date(y, m - 1, L), slut = new Date(y, m, L - 1);
  return [iso(start), iso(slut)];
}
function flytta(p, steg) { const [y, m] = p.split('-').map(Number); const d = new Date(y, m - 1 + steg, 1); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; }
function periodNamn(p) {
  const [y, m] = p.split('-').map(Number);
  if (lonedag() === 1) return `${MANADER[m]} ${y}`;
  const [s, e] = periodIntervall(p).map(parseDatum);
  return `${MANADER[m]} ${y} <span class="dim liten-text">(${s.getDate()}/${s.getMonth() + 1}–${e.getDate()}/${e.getMonth() + 1})</span>`;
}
const aktuellPeriod = () => periodFor(new Date());
function fastForfaller(f, p) {
  const m = Number(p.split('-')[1]);
  if (f.intervall === 'manad') return true;
  if (f.intervall === 'kvartal') return ((m - f.startmanad) % 3 + 3) % 3 === 0;
  return m === Number(f.startmanad);
}
function dragdatum(f, p) {
  const [start] = periodIntervall(p); const s = parseDatum(start);
  let y = s.getFullYear(), m = s.getMonth() + 1;
  if (Number(f.dragdag) < lonedag()) { m++; if (m > 12) { m = 1; y++; } }
  return `${y}-${pad(m)}-${pad(Math.min(Number(f.dragdag), dagarIManad(y, m)))}`;
}
const manadskostnad = f => f.belopp / ({ manad: 1, kvartal: 3, ar: 12 }[f.intervall] || 1);

async function bokforFasta(p) {
  const [start] = periodIntervall(p);
  if (start > idag()) return;
  const nya = [];
  for (const f of Store.alla('fast')) {
    if (!f.aktiv || !fastForfaller(f, p)) continue;
    const id = `tx:f:${f.id}:${p}`;           // samma id på alla telefoner => inga dubbletter
    if (Store.recs.has(id)) continue;
    nya.push({ id, t: 'tx', d: { datum: dragdatum(f, p), belopp: f.belopp, kat: f.kat, text: f.namn, fast: f.id }, v: Store.nyV(), del: 0, dirty: 1 });
  }
  if (nya.length) { await Store.putMany(nya); Synk.snart(); }
}
function planeradInkomst(p) {
  const [start] = periodIntervall(p);
  const planer = Store.alla('plan').filter(x => x.fran <= start).sort((a, b) => a.fran < b.fran ? 1 : -1);
  return planer.length ? planer[0].belopp : 0;
}
function transaktioner(p) {
  const [s, e] = periodIntervall(p);
  return Store.alla('tx').filter(t => t.datum >= s && t.datum <= e);
}
function sammanstall(p) {
  const [start, slut] = periodIntervall(p);
  const plan = planeradInkomst(p);
  const avvik = Store.get('avvik:' + p);
  const inkomst = avvik ? avvik.belopp : plan;
  const kats = Store.alla('kat');
  const summa = {}; transaktioner(p).forEach(t => summa[t.kat] = (summa[t.kat] || 0) + t.belopp);
  const rader = kats.map(k => ({ ...k, summa: summa[k.id] || 0 }))
    .sort((a, b) => (a.typ === b.typ ? b.summa - a.summa : a.typ === 'sparande' ? -1 : 1));
  const utgifter = rader.filter(r => r.typ === 'utgift').reduce((a, r) => a + r.summa, 0);
  const overfort = rader.filter(r => r.typ === 'sparande').reduce((a, r) => a + r.summa, 0);
  // transaktioner på borttagna kategorier räknas som utgift
  const okand = Object.entries(summa).filter(([k]) => !kats.find(x => x.id === k)).reduce((a, [, v]) => a + v, 0);
  return { period: p, start, slut, plan, avvik, inkomst, rader, utgifter: utgifter + okand, overfort,
    kvar: inkomst - utgifter - okand - overfort, sparat: inkomst - utgifter - okand,
    budget: rader.filter(r => r.typ === 'utgift').reduce((a, r) => a + (r.budget || 0), 0) };
}
const katNamn = id => (Store.get(id) || { namn: '(borttagen)' }).namn;
const kategorier = () => Store.alla('kat').sort((a, b) => (a.typ === b.typ ? a.namn.localeCompare(b.namn, 'sv') : a.typ === 'utgift' ? -1 : 1));
const katOptions = (valt) => kategorier().map(k => `<option value="${k.id}" ${k.id === valt ? 'selected' : ''}>${esc(k.namn)}</option>`).join('');

// ---------------------------------------------------------------- vyer
const Vyer = {};
let vyPeriod = null;

Vyer.oversikt = async () => {
  const p = vyPeriod || aktuellPeriod();
  await bokforFasta(p);
  const s = sammanstall(p);
  const fasta = transaktioner(p).filter(t => t.fast).sort((a, b) => a.datum < b.datum ? -1 : 1);
  const nu = idag();
  let html = '';
  if (new Date().getMonth() === 0) html += `<div class="notis">Årsrapporten för ${new Date().getFullYear() - 1} är klar. <a href="#/rapport/${new Date().getFullYear() - 1}">Se hur året gick →</a></div>`;
  if (!Store.alla('plan').length) html += `<div class="notis varning">Kom igång: ange din grundinkomst under <a href="#/inkomst">Mer → Inkomst</a> och lägg in dina <a href="#/fasta">fasta utgifter</a>. Ska ni vara två? Koppla ihop telefonerna under <a href="#/hushall">Mer → Hushåll</a> först.</div>`;
  html += `<div class="periodval"><button data-p="${flytta(p, -1)}">‹</button><h1>${periodNamn(p)}</h1><button data-p="${flytta(p, 1)}">›</button></div>
  <div class="rutnat">
    <div class="nyckel"><div class="etikett">Inkomst</div><div class="varde">${kr(s.inkomst)}</div>
      <div class="sub">${s.avvik ? esc(s.avvik.kommentar || 'Avvikande') + ' · plan ' + kr(s.plan) : 'Enligt grundinkomst'}</div></div>
    <div class="nyckel"><div class="etikett">Utgifter</div><div class="varde">${kr(s.utgifter)}</div><div class="sub">Budget ${kr(s.budget)}</div></div>
    <div class="nyckel"><div class="etikett">Till sparande</div><div class="varde">${kr(s.overfort)}</div><div class="sub">Sparkonton &amp; buffert</div></div>
    <div class="nyckel"><div class="etikett">Kvar att använda</div><div class="varde ${s.kvar < 0 ? 'neg' : 'pos'}">${kr(s.kvar)}</div><div class="sub">Efter utgifter &amp; sparande</div></div>
  </div>`;
  if (s.inkomst > 0 && s.sparat < sparmal()) html += `<div class="notis varning">Sparandet (inkomst − utgifter = ${kr(s.sparat)}) ligger under målet ${kr(sparmal())}.</div>`;
  html += `<div class="kort"><h2>Per kategori</h2><table>`;
  const synliga = s.rader.filter(r => r.summa || r.budget);
  html += synliga.length ? synliga.map(r => {
    const pct = r.budget ? r.summa / r.budget * 100 : 0;
    return `<tr><td>${esc(r.namn)}${r.typ === 'sparande' ? '<span class="tag">sparande</span>' : ''}
      ${r.budget ? `<div class="stapel"><div class="${pct > 100 ? 'over' : ''}" style="width:${Math.min(pct, 100)}%"></div></div>` : ''}</td>
      <td class="n">${kr(r.summa)}${r.budget ? `<div class="dim liten-text">av ${kr(r.budget)}</div>` : ''}</td></tr>`;
  }).join('') : '<tr><td class="dim">Inga utgifter ännu denna period.</td></tr>';
  html += `</table></div><div class="kort"><h2>Fasta dragningar</h2><table>`;
  html += fasta.length ? fasta.map(t => `<tr class="${t.datum > nu ? 'dim' : ''}"><td class="nw">${t.datum.slice(5)}</td><td>${esc(t.text)}</td>
    <td class="n">${kr(t.belopp)}</td><td class="n dim liten-text">${t.datum > nu ? 'kommande' : 'dragen'}</td></tr>`).join('')
    : '<tr><td class="dim">Inga fasta utgifter denna period.</td></tr>';
  return html + '</table></div>';
};

Vyer.utgifter = async () => {
  const p = vyPeriod || aktuellPeriod();
  await bokforFasta(p);
  const rader = transaktioner(p).sort((a, b) => a.datum === b.datum ? 0 : a.datum < b.datum ? 1 : -1);
  const sum = rader.reduce((a, t) => a + t.belopp, 0);
  return `<div class="periodval"><button data-p="${flytta(p, -1)}">‹</button><h1>${periodNamn(p)}</h1><button data-p="${flytta(p, 1)}">›</button></div>
  <div class="knapprad" style="margin-bottom:14px"><button class="knapp" data-act="ny-tx">+ Ny utgift</button>
    <a class="knapp sek" style="text-decoration:none;padding:10px 14px;border:1px solid var(--bla);border-radius:9px" href="#/import">Importera CSV</a></div>
  <div class="kort"><h2>${rader.length} transaktioner · ${kr(sum)}</h2><table>
  ${rader.map(t => `<tr class="klickbar" data-tx="${t.id}"><td class="nw">${t.datum.slice(5)}</td>
    <td>${esc(t.text) || '<span class="dim">–</span>'}${t.fast ? '<span class="tag">fast</span>' : ''}<div class="dim liten-text">${esc(katNamn(t.kat))}</div></td>
    <td class="n">${kr(t.belopp)}</td></tr>`).join('') || '<tr><td class="dim">Inga transaktioner denna period.</td></tr>'}
  </table></div>`;
};

function txFormular(t) {
  const ny = !t;
  t = t || { datum: idag(), belopp: '', kat: 'kat:mat', text: '' };
  return `<h2>${ny ? 'Ny utgift' : 'Ändra utgift'}<button class="stang" data-act="stang">×</button></h2>
  <form id="txform" data-id="${ny ? '' : t.id}">
    <label>Belopp<input name="belopp" id="belopp" inputmode="decimal" required value="${ny ? '' : t.belopp}" placeholder="0" autocomplete="off"></label>
    <label>Kategori<select name="kat">${katOptions(t.kat)}</select></label>
    <div class="rad2"><label>Datum<input type="date" name="datum" required value="${t.datum}"></label>
    <label>Text<input name="text" value="${esc(t.text)}" placeholder="ICA, tankning…"></label></div>
    <button class="knapp bred">Spara</button>
    ${ny ? '' : '<button type="button" class="knapp fara bred" style="margin-top:10px" data-act="ta-bort-tx">Ta bort</button>'}
  </form>`;
}

Vyer.import = async () => `<h1>Importera från banken</h1><div class="kort">
  <p>Exportera kontoutdraget som <b>CSV</b> i bankens app eller på webben, spara det i Filer och välj det här.</p>
  <p class="dim liten-text">Uttag blir utgifter. Insättningar är avbockade. Regler (Mer → Kategorier) väljer kategori automatiskt. Bocka ur fasta utgifter, för de bokförs redan av appen.</p>
  <input type="file" id="csvfil" accept=".csv,.txt,text/csv,text/plain"></div><div id="importlista"></div>`;

Vyer.fasta = async () => {
  const rader = Store.alla('fast').sort((a, b) => (b.aktiv - a.aktiv) || (a.dragdag - b.dragdag));
  const total = rader.filter(f => f.aktiv).reduce((a, f) => a + manadskostnad(f), 0);
  return `<h1>Fasta utgifter</h1>
  <div class="rutnat"><div class="nyckel" style="grid-column:1/-1"><div class="etikett">Fasta kostnader per månad (snitt)</div><div class="varde">${kr(total)}</div>
  <div class="sub">Års- och kvartalskostnader utslagna per månad</div></div></div>
  <button class="knapp" data-act="ny-fast" style="margin-bottom:14px">+ Lägg till</button>
  <div class="kort"><table>${rader.map(f => `<tr class="klickbar ${f.aktiv ? '' : 'dim'}" data-fast="${f.id}">
    <td>${esc(f.namn)}<div class="dim liten-text">den ${f.dragdag}:e${f.intervall === 'kvartal' ? ', kvartal' : f.intervall === 'ar' ? ', ' + MANADER[f.startmanad].toLowerCase() : ''} · ${esc(katNamn(f.kat))}${f.aktiv ? '' : ' · pausad'}</div></td>
    <td class="n">${kr(f.belopp)}${f.intervall !== 'manad' ? `<div class="dim liten-text">${kr(manadskostnad(f))}/mån</div>` : ''}</td></tr>`).join('')
    || '<tr><td class="dim">Inga fasta utgifter ännu. Lägg in hyra, el, abonnemang, försäkringar och månadssparande.</td></tr>'}</table></div>`;
};

function fastFormular(f) {
  const ny = !f;
  f = f || { namn: '', belopp: '', dragdag: 27, intervall: 'manad', startmanad: 1, kat: 'kat:boende', aktiv: true };
  return `<h2>${ny ? 'Ny fast utgift' : 'Ändra fast utgift'}<button class="stang" data-act="stang">×</button></h2>
  <form id="fastform" data-id="${ny ? '' : f.id}">
    <label>Namn<input name="namn" required value="${esc(f.namn)}" placeholder="Hyra"></label>
    <div class="rad2"><label>Belopp<input name="belopp" inputmode="decimal" required value="${f.belopp}"></label>
    <label>Dragdag<input name="dragdag" type="number" min="1" max="31" required value="${f.dragdag}"></label></div>
    <div class="rad2"><label>Intervall<select name="intervall">
      ${[['manad', 'Varje månad'], ['kvartal', 'Kvartal'], ['ar', 'År']].map(([v, t]) => `<option value="${v}" ${f.intervall === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
    <label>Första månad<select name="startmanad">${MANADER.slice(1).map((m, i) => `<option value="${i + 1}" ${Number(f.startmanad) === i + 1 ? 'selected' : ''}>${m}</option>`).join('')}</select></label></div>
    <label>Kategori<select name="kat">${katOptions(f.kat)}</select></label>
    <p class="dim liten-text">Första månad gäller kvartals- och årskostnader. Sparande läggs in med en sparkategori.</p>
    <button class="knapp bred">Spara</button>
    ${ny ? '' : `<div class="knapprad" style="margin-top:10px"><button type="button" class="knapp sek" style="flex:1" data-act="vaxla-fast">${f.aktiv ? 'Pausa' : 'Aktivera'}</button>
      <button type="button" class="knapp fara" style="flex:1" data-act="ta-bort-fast">Ta bort</button></div>`}
  </form>`;
}

Vyer.inkomst = async () => {
  const planer = Store.alla('plan').sort((a, b) => a.fran < b.fran ? 1 : -1);
  const avvik = Store.alla('avvik').sort((a, b) => a.period < b.period ? 1 : -1);
  return `<h1>Inkomst</h1>
  <div class="kort"><h2>Grundinkomst (netto)</h2>
    <p class="dim liten-text">Din normala lön som allt planeras utifrån. Vid löneförhöjning lägger du in ett nytt belopp med datum. Är ni två lägger ni ihop era löner, eller lägger in en rad var med samma datum och summerar.</p>
    <form id="planform"><div class="rad2"><label>Belopp/mån<input name="belopp" inputmode="decimal" required></label>
    <label>Gäller från<input type="date" name="fran" required value="${idag().slice(0, 8)}01"></label></div>
    <button class="knapp">Spara</button></form>
    ${planer.length ? `<table style="margin-top:10px">${planer.map(p => `<tr><td>${p.fran}</td><td class="n">${kr(p.belopp)}</td>
      <td class="n"><button class="liten" data-act="ta-bort" data-id="${p.id}">✕</button></td></tr>`).join('')}</table>` : ''}
  </div>
  <div class="kort"><h2>Avvikande månad</h2>
    <p class="dim liten-text">Sjuk, VAB, tjänstledig, bonus? Ange vad som faktiskt kom in, så räknas månaden och årsrapporten om.</p>
    <form id="avvikform"><div class="rad2"><label>Period<input type="month" name="period" required value="${aktuellPeriod()}"></label>
    <label>Faktisk inkomst<input name="belopp" inputmode="decimal" required></label></div>
    <label>Orsak<input name="kommentar" placeholder="Sjuk 3 dagar"></label>
    <button class="knapp">Spara</button></form>
    ${avvik.length ? `<table style="margin-top:10px">${avvik.map(a => `<tr><td>${a.period}<div class="dim liten-text">${esc(a.kommentar)}</div></td>
      <td class="n">${kr(a.belopp)}</td><td class="n"><button class="liten" data-act="ta-bort" data-id="${a.id}">Återställ</button></td></tr>`).join('')}</table>` : ''}
  </div>`;
};

Vyer.rapport = async (arg) => {
  const nu = new Date();
  const ar = Number(arg) || (nu.getMonth() === 0 ? nu.getFullYear() - 1 : nu.getFullYear());
  const manader = [];
  for (let m = 1; m <= 12; m++) {
    const p = `${ar}-${pad(m)}`;
    if (periodIntervall(p)[0] > idag()) break;
    await bokforFasta(p);
    manader.push(sammanstall(p));
  }
  let html = `<div class="periodval"><button data-rapport="${ar - 1}">‹</button><h1>Årsrapport ${ar}</h1><button data-rapport="${ar + 1}">›</button></div>`;
  if (!manader.length) return html + `<div class="kort dim">Inga perioder för ${ar} ännu.</div>`;
  const start = manader[0].start, slut = manader[manader.length - 1].slut;
  const tx = Store.alla('tx').filter(t => t.datum >= start && t.datum <= slut);
  const kats = Object.fromEntries(Store.alla('kat').map(k => [k.id, k]));
  const perKat = {};
  tx.forEach(t => { const k = kats[t.kat]; if (k && k.typ === 'sparande') return; perKat[t.kat] = (perKat[t.kat] || 0) + t.belopp; });
  const katLista = Object.entries(perKat).sort((a, b) => b[1] - a[1]);
  const maxK = katLista.length ? katLista[0][1] : 1;
  const storsta = tx.filter(t => !t.fast && !(kats[t.kat] && kats[t.kat].typ === 'sparande')).sort((a, b) => b.belopp - a.belopp).slice(0, 5);
  const tot = k => manader.reduce((a, m) => a + m[k], 0);
  const inkomst = tot('inkomst'), utgifter = tot('utgifter'), sparat = tot('sparat'), overfort = tot('overfort');
  const tappad = manader.reduce((a, m) => a + (m.plan - m.inkomst), 0);
  const kompletta = manader.filter(m => m.slut < idag()); const urval = kompletta.length ? kompletta : manader;
  const bast = urval.reduce((a, m) => m.sparat > a.sparat ? m : a), samst = urval.reduce((a, m) => m.sparat < a.sparat ? m : a);
  const mNamn = m => MANADER[Number(m.period.slice(5))];
  if (manader.length < 12) html += `<div class="notis">Året pågår – ${manader.length} av 12 månader hittills. Hela rapporten är klar i januari.</div>`;
  html += `<div class="rutnat">
    <div class="nyckel"><div class="etikett">Total inkomst</div><div class="varde">${kr(inkomst)}</div>${tappad > 0 ? `<div class="sub neg">${kr(tappad)} under plan</div>` : ''}</div>
    <div class="nyckel"><div class="etikett">Utgifter</div><div class="varde">${kr(utgifter)}</div><div class="sub">Snitt ${kr(utgifter / manader.length)}/mån</div></div>
    <div class="nyckel"><div class="etikett">Sparat</div><div class="varde pos">${kr(sparat)}</div><div class="sub">${inkomst ? Math.round(sparat / inkomst * 100) : 0} % av inkomsten</div></div>
    <div class="nyckel"><div class="etikett">Till sparkonton</div><div class="varde">${kr(overfort)}</div></div></div>`;
  if (katLista.length) html += `<div class="notis varning"><b>Mest pengar gick till: ${esc(katNamn(katLista[0][0]))}</b> – ${kr(katLista[0][1])} (${Math.round(katLista[0][1] / utgifter * 100)} % av utgifterna).
    ${storsta.length ? `<br>Största enskilda köp: <b>${esc(storsta[0].text || katNamn(storsta[0].kat))}</b> (${storsta[0].datum}) för ${kr(storsta[0].belopp)}.` : ''}
    <br>Bästa sparmånad: <b>${mNamn(bast)}</b> (${kr(bast.sparat)}) · sämsta: <b>${mNamn(samst)}</b> (${kr(samst.sparat)}${samst.avvik && samst.avvik.kommentar ? ', ' + esc(samst.avvik.kommentar.toLowerCase()) : ''}).</div>`;
  html += `<div class="kort"><h2>Utgifter per kategori</h2><table>${katLista.map(([k, v]) => `<tr><td>${esc(katNamn(k))}
    <div class="stapel"><div style="width:${v / maxK * 100}%"></div></div></td><td class="n">${kr(v)}<div class="dim liten-text">${kr(v / manader.length)}/mån</div></td></tr>`).join('')}</table></div>
  <div class="kort"><h2>Månad för månad</h2><table><tr><th>Månad</th><th class="n">Inkomst</th><th class="n">Utgifter</th><th class="n">Sparat</th></tr>
    ${manader.map(m => `<tr><td>${mNamn(m)}${m.avvik ? `<div class="dim liten-text">${esc(m.avvik.kommentar)}</div>` : ''}</td><td class="n">${kr(m.inkomst)}</td>
    <td class="n">${kr(m.utgifter)}</td><td class="n ${m.sparat < 0 ? 'neg' : 'pos'}">${kr(m.sparat)}</td></tr>`).join('')}</table></div>
  <div class="kort"><h2>Största köpen (utöver fasta)</h2><table>${storsta.map(t => `<tr><td class="nw">${t.datum}</td><td>${esc(t.text)}</td><td class="n">${kr(t.belopp)}</td></tr>`).join('')}</table></div>`;
  return html;
};

Vyer.mer = async () => `<h1>Mer</h1><div class="kort lista">
  <a href="#/inkomst">Inkomst</a><a href="#/kategorier">Kategorier, budget &amp; regler</a>
  <a href="#/hushall">Hushåll &amp; synk</a><a href="#/installningar">Inställningar &amp; säkerhetskopia</a></div>
  <p class="dim liten-text" style="text-align:center">Hembudget ${APP_VERSION}</p>`;

Vyer.kategorier = async () => {
  const regler = Store.alla('regel').sort((a, b) => a.nyckelord.localeCompare(b.nyckelord, 'sv'));
  return `<h1>Kategorier</h1><div class="kort"><table>
    ${kategorier().map(k => `<tr class="klickbar" data-kat="${k.id}"><td>${esc(k.namn)}${k.typ === 'sparande' ? '<span class="tag">sparande</span>' : ''}</td>
    <td class="n">${k.budget ? kr(k.budget) + '/mån' : '<span class="dim">ingen budget</span>'}</td></tr>`).join('')}</table>
    <button class="knapp sek" data-act="ny-kat" style="margin-top:10px">+ Ny kategori</button></div>
  <div class="kort"><h2>Regler för CSV-import</h2><p class="dim liten-text">Om texten innehåller nyckelordet väljs kategorin automatiskt.</p>
    <form id="regelform"><div class="rad2"><label>Nyckelord<input name="nyckelord" required placeholder="ICA"></label>
    <label>Kategori<select name="kat">${katOptions('kat:mat')}</select></label></div><button class="knapp">Lägg till</button></form>
    <table style="margin-top:10px">${regler.map(r => `<tr><td>"${esc(r.nyckelord)}"</td><td>→ ${esc(katNamn(r.kat))}</td>
      <td class="n"><button class="liten" data-act="ta-bort" data-id="${r.id}">✕</button></td></tr>`).join('')}</table></div>`;
};

function katFormular(k) {
  const ny = !k; k = k || { namn: '', typ: 'utgift', budget: 0 };
  return `<h2>${ny ? 'Ny kategori' : 'Ändra kategori'}<button class="stang" data-act="stang">×</button></h2>
  <form id="katform" data-id="${ny ? '' : k.id}">
    <label>Namn<input name="namn" required value="${esc(k.namn)}"></label>
    <div class="rad2"><label>Typ<select name="typ"><option value="utgift" ${k.typ === 'utgift' ? 'selected' : ''}>Utgift</option>
      <option value="sparande" ${k.typ === 'sparande' ? 'selected' : ''}>Sparande</option></select></label>
    <label>Budget/mån<input name="budget" inputmode="decimal" value="${k.budget || ''}" placeholder="0"></label></div>
    <button class="knapp bred">Spara</button>
    ${ny ? '' : '<button type="button" class="knapp fara bred" style="margin-top:10px" data-act="ta-bort-kat">Ta bort</button>'}
  </form>`;
}

Vyer.installningar = async () => `<h1>Inställningar</h1>
  <div class="kort"><form id="instform">
    <div class="rad2"><label>Lönedag (1–28)<input name="lonedag" type="number" min="1" max="28" value="${lonedag()}"></label>
    <label>Sparmål/mån<input name="sparmal" inputmode="decimal" value="${sparmal()}"></label></div>
    <p class="dim liten-text">Budgetmånaden går från lönedagen till dagen före nästa lön. Sätt 1 för kalendermånader. Gäller båda telefonerna.</p>
    <button class="knapp">Spara</button></form></div>
  <div class="kort"><h2>Säkerhetskopia</h2>
    <p class="dim liten-text">Spara en kopia av all data som fil, eller läs in en kopia. Här läser du också in exporten från datorversionen av Hembudget.</p>
    <div class="knapprad"><button class="knapp" data-act="exportera">Exportera</button>
    <label class="knapp sek" style="margin:0;border:1px solid var(--bla);border-radius:9px;padding:10px 14px">Läs in fil<input type="file" id="importfil" accept=".json,application/json" hidden></label></div></div>
  <div class="kort"><h2>Testa</h2>
    <button class="knapp sek" data-act="exempeldata" ${Store.alla('tx').length ? 'disabled' : ''}>Fyll med exempeldata</button>
    <p class="dim liten-text">Bara när budgeten är tom.</p>
    <button class="knapp fara" data-act="rensa">Rensa all data på den här telefonen</button></div>`;

// ---------------------------------------------------------------- hushåll & synk (vy)
Vyer.hushall = async () => {
  const h = Store.meta.hushall;
  if (!h) return `<h1>Hushåll &amp; synk</h1>
    <div class="kort"><p>Koppla ihop två telefoner så synkas allt automatiskt. Datan krypteras i telefonen och kan bara läsas av era telefoner.</p>
    <p class="dim liten-text">Gör så här: den ena skapar hushållet och visar QR-koden. Den andra trycker på <b>Gå med</b> och skannar koden. Gå med <i>innan</i> du lagt in egen data, annars slås den ihop med hushållets.</p></div>
    <div class="kort"><h2>Skapa nytt hushåll</h2>
      <label>Synkserver (adress till din Cloudflare Worker)<input id="synkurl" inputmode="url" autocapitalize="off" autocorrect="off" value="${esc(window.HB_CONFIG?.syncUrl || '')}" placeholder="https://hembudget-synk.namn.workers.dev"></label>
      <button class="knapp" data-act="skapa-hushall">Skapa hushåll</button></div>
    <div class="kort"><h2>Gå med i ett hushåll</h2>
      <div class="knapprad"><button class="knapp" data-act="skanna">Skanna QR-kod</button></div>
      <div id="skannyta"></div>
      <label style="margin-top:12px">…eller klistra in kopplingskoden<textarea id="kodfalt" rows="3" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="HB1.…"></textarea></label>
      <button class="knapp sek" data-act="ga-med">Gå med</button></div>`;
  const st = Synk.status;
  return `<h1>Hushåll &amp; synk</h1>
    <div class="kort"><table>
      <tr><td>Status</td><td class="n">${esc(st.text)}</td></tr>
      <tr><td>Senast synkad</td><td class="n">${Store.meta.senastSynk ? new Date(Store.meta.senastSynk).toLocaleString('sv-SE') : '–'}</td></tr>
      <tr><td>Synkserver</td><td class="n liten-text">${esc(h.url.replace(/^https:\/\//, ''))}</td></tr></table>
      <div class="knapprad" style="margin-top:10px"><button class="knapp" data-act="synka">Synka nu</button></div></div>
    <div class="kort"><h2>Bjud in en telefon</h2>
      <p class="dim liten-text">Den andra telefonen öppnar Hembudget → Mer → Hushåll → <b>Skanna QR-kod</b>. Visa bara koden för personer som ska se er budget.</p>
      <div id="inbjudan"><button class="knapp" data-act="visa-qr">Visa QR-kod</button></div></div>
    <div class="kort"><button class="knapp fara" data-act="lamna">Koppla bort den här telefonen</button>
      <p class="dim liten-text">Datan ligger kvar på telefonen men synkas inte längre.</p></div>`;
};

// ---------------------------------------------------------------- krypto & synk
const b64u = {
  enc: buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''),
  dec: s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), c => c.charCodeAt(0)),
};
const te = new TextEncoder(), td = new TextDecoder();

const Krypto = {
  async nycklar(nyckelB64) {
    const master = await crypto.subtle.importKey('raw', b64u.dec(nyckelB64), 'HKDF', false, ['deriveKey', 'deriveBits']);
    const hk = info => ({ name: 'HKDF', hash: 'SHA-256', salt: te.encode('hembudget-v1'), info: te.encode(info) });
    const enc = await crypto.subtle.deriveKey(hk('enc'), master, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    const macBits = await crypto.subtle.deriveBits(hk('mac'), master, 256);
    const mac = await crypto.subtle.importKey('raw', macBits, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const tok = [...new Uint8Array(await crypto.subtle.sign('HMAC', mac, te.encode('auth')))].map(b => pad(b.toString(16))).join('');
    return { enc, mac, tok };
  },
  async idHash(k, id) { return b64u.enc(await crypto.subtle.sign('HMAC', k.mac, te.encode('id:' + id))).slice(0, 32); },
  async kryptera(k, obj) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, k.enc, te.encode(JSON.stringify(obj)));
    const ut = new Uint8Array(12 + ct.byteLength); ut.set(iv); ut.set(new Uint8Array(ct), 12);
    return b64u.enc(ut);
  },
  async dekryptera(k, blob) {
    const b = b64u.dec(blob);
    return JSON.parse(td.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.slice(0, 12) }, k.enc, b.slice(12))));
  },
};

const Synk = {
  status: { klass: '', text: 'Inte ihopkopplad' }, k: null, kor: false, igen: false, timer: null,

  async init() {
    if (Store.meta.hushall) this.k = await Krypto.nycklar(Store.meta.hushall.nyckel);
    this.visa();
    document.addEventListener('visibilitychange', () => { if (!document.hidden) this.nu(); });
    window.addEventListener('online', () => this.nu());
    setInterval(() => { if (!document.hidden) this.nu(); }, 60000);
    this.nu();
  },
  visa(klass, text) {
    if (klass !== undefined) this.status = { klass, text };
    else if (!Store.meta.hushall) this.status = { klass: '', text: 'Inte ihopkopplad' };
    const el = $('#synkstatus'); el.className = this.status.klass;
    el.textContent = Store.meta.hushall ? (this.status.klass === 'ok' ? 'Synkad' : this.status.klass === 'fel' ? 'Offline' : 'Synkar…') : '';
  },
  snart() { clearTimeout(this.timer); this.timer = setTimeout(() => this.nu(), 1500); },
  async nu() {
    const h = Store.meta.hushall; if (!h || !this.k) return;
    if (this.kor) { this.igen = true; return; }
    this.kor = true;
    try {
      this.visa('', 'Synkar…');
      let andrat = await this.hamta(h);
      await this.skicka(h);
      andrat = (await this.hamta(h)) || andrat;
      await Store.setMeta('senastSynk', Date.now());
      this.visa('ok', 'Synkad');
      if (andrat) rendera(true);
    } catch (e) {
      console.warn('Synk', e);
      this.visa('fel', navigator.onLine ? 'Kunde inte nå synkservern: ' + e.message : 'Offline – synkar när nätet är tillbaka');
    } finally {
      this.kor = false;
      if (this.igen) { this.igen = false; this.snart(); }
    }
  },
  async anrop(h, vag, body) {
    const r = await fetch(h.url.replace(/\/$/, '') + '/api/' + h.id + vag, {
      method: body ? 'POST' : 'GET',
      headers: { 'Authorization': 'Bearer ' + this.k.tok, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined, cache: 'no-store',
    });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return r.json();
  },
  async skicka(h) {
    const smutsiga = [...Store.recs.values()].filter(r => r.dirty);
    for (let i = 0; i < smutsiga.length; i += 100) {
      const del = smutsiga.slice(i, i + 100);
      const items = await Promise.all(del.map(async r => ({
        id: await Krypto.idHash(this.k, r.id), v: r.v,
        blob: await Krypto.kryptera(this.k, { id: r.id, t: r.t, d: r.d, v: r.v, del: r.del }),
      })));
      await this.anrop(h, '/push', { items });
      const klara = del.filter(r => Store.recs.get(r.id)?.v === r.v).map(r => ({ ...Store.recs.get(r.id), dirty: 0 }));
      await Store.putMany(klara);
    }
  },
  async hamta(h) {
    let andrat = false, mer = true;
    while (mer) {
      const svar = await this.anrop(h, '/pull?since=' + (Store.meta.seq || 0));
      const nya = [];
      for (const it of svar.items) {
        let r; try { r = await Krypto.dekryptera(this.k, it.blob); } catch { continue; }
        const lokal = Store.recs.get(r.id);
        if (!lokal || r.v > lokal.v) nya.push({ id: r.id, t: r.t, d: r.d || {}, v: r.v, del: r.del ? 1 : 0, dirty: 0 });
      }
      if (nya.length) { await Store.putMany(nya); andrat = true; }
      if (svar.items.length) await Store.setMeta('seq', svar.items[svar.items.length - 1].seq);
      mer = svar.more;
    }
    return andrat;
  },
  async anslut(hushall) {
    this.k = await Krypto.nycklar(hushall.nyckel);
    // provanrop så att fel adress upptäcks direkt
    await this.anrop(hushall, '/pull?since=0&limit=1');
    await Store.setMeta('hushall', hushall);
    await Store.setMeta('seq', 0);
    const egna = [...Store.recs.values()].filter(r => r.v !== V0).map(r => ({ ...r, dirty: 1 }));
    await Store.putMany(egna);
    await this.nu();
  },
  kod(h) { return 'HB1.' + b64u.enc(b64u.dec(h.id)) + '.' + h.nyckel + '.' + b64u.enc(te.encode(h.url)); },
  tolka(kod) {
    const m = String(kod).trim().match(/^HB1\.([A-Za-z0-9_-]{22})\.([A-Za-z0-9_-]{43})\.([A-Za-z0-9_-]+)$/);
    if (!m) throw new Error('Koden känns inte igen');
    const url = td.decode(b64u.dec(m[3]));
    if (!/^https?:\/\//.test(url)) throw new Error('Felaktig serveradress i koden');
    return { id: m[1], nyckel: m[2], url };
  },
};

// ---------------------------------------------------------------- QR
function visaQR(el, text) {
  const qr = qrcode(0, 'M'); qr.addData(text); qr.make();
  el.innerHTML = `<div id="qr">${qr.createSvgTag({ cellSize: 6, margin: 2, scalable: true })}</div>
    <p class="dim liten-text" style="margin-top:10px">Går det inte att skanna? Skicka koden via AirDrop eller Meddelanden och klistra in den i appen (inte i Safari):</p>
    <div class="kod">${esc(text)}</div>
    <div class="knapprad" style="margin-top:8px"><button class="knapp sek" data-act="kopiera-kod">Kopiera kod</button><button class="knapp sek" data-act="dolj-qr">Dölj</button></div>`;
}
let skanStream = null;
function laddaJsQR() {
  if (window.jsQR) return Promise.resolve();
  return new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'lib/jsQR.js'; s.onload = res; s.onerror = rej; document.head.appendChild(s); });
}
async function startaSkanner() {
  const yta = $('#skannyta');
  try {
    await laddaJsQR();
    skanStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
  } catch (e) {
    yta.innerHTML = `<p class="neg liten-text">Kameran kunde inte startas (${esc(e.message || e.name)}). Tillåt kamera för appen i Inställningar, eller klistra in koden nedan.</p>`;
    return;
  }
  yta.innerHTML = `<video id="skanner" playsinline muted autoplay></video><button class="knapp sek bred" style="margin-top:8px" data-act="stoppa-skanner">Avbryt</button>`;
  const video = $('#skanner'); video.srcObject = skanStream; await video.play().catch(() => {});
  const canvas = document.createElement('canvas'); const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const loop = async () => {
    if (!skanStream) return;
    if (video.readyState >= 2 && video.videoWidth) {
      const w = Math.min(640, video.videoWidth), hgt = Math.round(video.videoHeight * w / video.videoWidth);
      canvas.width = w; canvas.height = hgt; ctx.drawImage(video, 0, 0, w, hgt);
      const res = jsQR(ctx.getImageData(0, 0, w, hgt).data, w, hgt, { inversionAttempts: 'dontInvert' });
      if (res && res.data.startsWith('HB1.')) { stoppaSkanner(); $('#kodfalt').value = res.data; await gaMed(res.data); return; }
    }
    setTimeout(loop, 200);
  };
  loop();
}
function stoppaSkanner() {
  if (skanStream) skanStream.getTracks().forEach(t => t.stop());
  skanStream = null; const y = $('#skannyta'); if (y) y.innerHTML = '';
}
async function gaMed(kod) {
  try {
    const h = Synk.tolka(kod);
    toast('Ansluter…');
    await Synk.anslut(h);
    toast('Klart! Telefonen är ihopkopplad.');
    location.hash = '#/oversikt';
  } catch (e) { toast('Kunde inte gå med: ' + e.message); }
}

// ---------------------------------------------------------------- CSV-import
function lasCSV(text) {
  const forsta = text.split(/\r?\n/).find(l => l.trim()) || '';
  const sep = [';', '\t', ','].map(s => [s, forsta.split(s).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rader = []; let rad = [], f = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"') q = true;
    else if (c === sep) { rad.push(f); f = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; rad.push(f); rader.push(rad); rad = []; f = ''; }
    else f += c;
  }
  if (f || rad.length) { rad.push(f); rader.push(rad); }
  return rader;
}
function hittaKolumner(rader) {
  const namn = { datum: ['bokföringsdag', 'bokföringsdatum', 'transaktionsdag', 'datum', 'date', 'valutadag'],
    text: ['text', 'beskrivning', 'rubrik', 'mottagare', 'specifikation', 'referens'], belopp: ['belopp', 'summa', 'amount'] };
  for (let i = 0; i < Math.min(20, rader.length); i++) {
    const low = rader[i].map(c => c.trim().toLowerCase()); const kol = {};
    for (const [k, kand] of Object.entries(namn)) { const hit = kand.find(x => low.includes(x)); kol[k] = hit ? low.indexOf(hit) : -1; }
    if (kol.datum >= 0 && kol.belopp >= 0) return [i, kol];
  }
  return [0, null];
}
let importForslag = [];
async function importeraCSV(fil) {
  let text = await fil.text();
  if (text.includes('�')) text = new TextDecoder('windows-1252').decode(await fil.arrayBuffer());
  text = text.replace(/^﻿/, '');
  const rader = lasCSV(text); const [ri, kol] = hittaKolumner(rader);
  if (!kol) { toast('Hittade inga kolumner för datum och belopp.'); return; }
  const regler = Store.alla('regel');
  importForslag = [];
  for (const r of rader.slice(ri + 1)) {
    const d = (r[kol.datum] || '').trim().slice(0, 10); let b;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) continue;
    try { b = parseBelopp(r[kol.belopp]); } catch { continue; }
    const t = kol.text >= 0 ? (r[kol.text] || '').trim() : '';
    const regel = regler.find(x => t.toLowerCase().includes(x.nyckelord.toLowerCase()));
    importForslag.push({ datum: d, text: t, belopp: -b, kat: regel ? regel.kat : 'kat:ovrigt', valj: b < 0 });
  }
  $('#importlista').innerHTML = `<form id="importform" class="kort"><h2>${importForslag.length} rader – kontrollera och spara</h2><table>
    ${importForslag.map((f, i) => `<tr><td><input type="checkbox" name="v${i}" ${f.valj ? 'checked' : ''}></td>
      <td><div class="liten-text">${f.datum} · ${esc(f.text)}</div><select name="k${i}" style="margin-top:4px;width:100%;padding:6px">${katOptions(f.kat)}</select></td>
      <td class="n">${kr(f.belopp)}</td></tr>`).join('')}</table>
    <button class="knapp bred" style="margin-top:10px">Spara markerade</button></form>`;
}

// ---------------------------------------------------------------- säkerhetskopia
async function exportera() {
  const data = { format: 'hembudget', version: 1, exporterad: new Date().toISOString(),
    records: [...Store.recs.values()].filter(r => r.v !== V0 || r.t === 'kat').map(({ id, t, d, del }) => ({ id, t, d, del })) };
  const fil = new File([JSON.stringify(data)], `hembudget-${idag()}.json`, { type: 'application/json' });
  if (navigator.canShare && navigator.canShare({ files: [fil] })) {
    try { await navigator.share({ files: [fil], title: 'Hembudget säkerhetskopia' }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(fil); a.download = fil.name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
async function lasInBackup(fil) {
  try {
    const data = JSON.parse(await fil.text());
    if (data.format !== 'hembudget' || !Array.isArray(data.records)) throw new Error('Inte en Hembudget-fil');
    const recs = data.records.filter(r => r.id && r.t).map(r => ({ id: String(r.id), t: r.t, d: r.d || {}, v: Store.nyV(), del: r.del ? 1 : 0, dirty: 1 }));
    await Store.putMany(recs); Synk.snart();
    toast(`${recs.length} poster inlästa.`); location.hash = '#/oversikt';
  } catch (e) { toast('Kunde inte läsa filen: ' + e.message); }
}
async function exempeldata() {
  const r = mulberry(42), recs = [], put = (id, t, d) => recs.push({ id, t, d, v: Store.nyV(), del: 0, dirty: 1 });
  const budget = { boende: 10600, mat: 4500, transport: 1500, forsakringar: 600, abonnemang: 1300, 'noje-restaurang': 1500, klader: 600, halsa: 300, ovrigt: 800 };
  for (const k of Store.alla('kat')) { const b = budget[k.id.slice(4)]; if (b) put(k.id, 'kat', { namn: k.namn, typ: k.typ, budget: b }); }
  const ar = new Date().getFullYear();
  put('plan:' + uuid(), 'plan', { belopp: 32000, fran: `${ar - 1}-12-01` });
  put(`avvik:${ar}-03`, 'avvik', { period: `${ar}-03`, belopp: 28400, kommentar: 'Sjuk 3 dagar' });
  put(`avvik:${ar}-07`, 'avvik', { period: `${ar}-07`, belopp: 24500, kommentar: 'Tjänstledig 1 vecka' });
  [['Hyra', 9200, 28, 'manad', 1, 'boende'], ['El', 900, 30, 'manad', 1, 'boende'], ['Bredband', 449, 27, 'manad', 1, 'abonnemang'],
   ['Mobil', 299, 27, 'manad', 1, 'abonnemang'], ['Streaming', 149, 3, 'manad', 1, 'abonnemang'], ['Gym', 399, 1, 'manad', 1, 'halsa'],
   ['Hemförsäkring', 1050, 1, 'kvartal', 1, 'forsakringar'], ['Bilförsäkring', 4800, 15, 'ar', 3, 'forsakringar'],
   ['Fondsparande', 2500, 25, 'manad', 1, 'sparande'], ['Buffert årskostnader', 800, 25, 'manad', 1, 'buffert-arskostnader']]
    .forEach(([namn, belopp, dragdag, intervall, startmanad, kat]) => put('fast:' + uuid(), 'fast', { namn, belopp, dragdag, intervall, startmanad, kat: 'kat:' + kat, aktiv: true }));
  [['ICA', 'mat'], ['Willys', 'mat'], ['Coop', 'mat'], ['Circle K', 'transport'], ['Apotek', 'halsa']].forEach(([n, k]) => put('regel:' + uuid(), 'regel', { nyckelord: n, kat: 'kat:' + k }));
  const d = parseDatum(periodIntervall(`${ar}-01`)[0]), slut = idag();
  const tx = (datum, belopp, kat, text) => put('tx:' + uuid(), 'tx', { datum, belopp, kat: 'kat:' + kat, text, fast: null });
  for (; iso(d) <= slut; d.setDate(d.getDate() + 1)) {
    const s = iso(d), wd = d.getDay();
    if (wd === 2 || wd === 5) tx(s, 350 + Math.floor(r() * 400), 'mat', ['ICA Maxi', 'Willys', 'Coop'][Math.floor(r() * 3)]);
    if (wd === 6 && r() < 0.6) tx(s, 250 + Math.floor(r() * 650), 'noje-restaurang', ['Restaurang', 'Bio', 'Pub', 'Konsert'][Math.floor(r() * 4)]);
    if (d.getDate() === 5 || d.getDate() === 19) tx(s, 550 + Math.floor(r() * 250), 'transport', 'Circle K');
    if (d.getDate() === 12 && r() < 0.5) tx(s, 150 + Math.floor(r() * 1050), 'klader', 'Kläder');
  }
  [[`${ar}-04-18`, 6490, 'ovrigt', 'Diskmaskin'], [`${ar}-06-20`, 3200, 'noje-restaurang', 'Midsommarresa'], [`${ar}-10-10`, 2800, 'klader', 'Vinterjacka'], [`${ar}-05-08`, 4200, 'transport', 'Bilservice']]
    .forEach(([dt, b, k, t]) => { if (dt <= slut) tx(dt, b, k, t); });
  await Store.putMany(recs); Synk.snart();
}
function mulberry(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

// ---------------------------------------------------------------- ark (bottom sheet)
function oppnaArk(html) { $('#ark-innehall').innerHTML = html; $('#ark').hidden = false; const f = $('#ark-innehall input'); if (f) setTimeout(() => f.focus(), 50); }
function stangArk() { $('#ark').hidden = true; $('#ark-innehall').innerHTML = ''; }

// ---------------------------------------------------------------- router
let renderar = false, renderaIgen = false;
async function rendera(tyst) {
  if (renderar) { renderaIgen = true; return; }
  renderar = true;
  try {
    const [, vy = 'oversikt', arg] = (location.hash || '#/oversikt').split('/');
    const fn = Vyer[vy] || Vyer.oversikt;
    const scroll = window.scrollY;
    if (vy !== 'hushall') stoppaSkanner();
    $('#vy').innerHTML = await fn(arg);
    if (tyst) window.scrollTo(0, scroll);
    const flik = { inkomst: 'mer', kategorier: 'mer', hushall: 'mer', installningar: 'mer', import: 'utgifter' }[vy] || vy;
    document.querySelectorAll('#flikar a').forEach(a => a.classList.toggle('aktiv', a.dataset.flik === flik));
    $('#fab').hidden = !['oversikt', 'utgifter'].includes(vy);
  } finally {
    renderar = false;
    if (renderaIgen) { renderaIgen = false; rendera(true); }
  }
}
window.addEventListener('hashchange', () => { stangArk(); window.scrollTo(0, 0); rendera(); });

// ---------------------------------------------------------------- händelser
document.addEventListener('click', async e => {
  const el = e.target.closest('[data-act],[data-p],[data-rapport],[data-tx],[data-fast],[data-kat]');
  if (!el) { if (e.target.id === 'ark') stangArk(); return; }
  if (el.dataset.p) { vyPeriod = el.dataset.p; return rendera(); }
  if (el.dataset.rapport) { location.hash = '#/rapport/' + el.dataset.rapport; return; }
  if (el.dataset.tx) return oppnaArk(txFormular(Store.get(el.dataset.tx)));
  if (el.dataset.fast) return oppnaArk(fastFormular(Store.get(el.dataset.fast)));
  if (el.dataset.kat) return oppnaArk(katFormular(Store.get(el.dataset.kat)));
  const act = el.dataset.act, aktivForm = $('#ark-innehall form');
  switch (act) {
    case 'stang': return stangArk();
    case 'ny-tx': return oppnaArk(txFormular());
    case 'ny-fast': return oppnaArk(fastFormular());
    case 'ny-kat': return oppnaArk(katFormular());
    case 'ta-bort': await Store.tabort(el.dataset.id); return rendera(true);
    case 'ta-bort-tx': case 'ta-bort-fast': await Store.tabort(aktivForm.dataset.id); stangArk(); toast('Borttagen'); return rendera(true);
    case 'ta-bort-kat': {
      const id = aktivForm.dataset.id;
      if (Store.alla('tx').some(t => t.kat === id) || Store.alla('fast').some(f => f.kat === id)) { toast('Kategorin används och kan inte tas bort.'); return; }
      await Store.tabort(id); stangArk(); return rendera(true);
    }
    case 'vaxla-fast': { const f = Store.get(aktivForm.dataset.id); const { id, ...d } = f; d.aktiv = !d.aktiv; await Store.spara('fast', id, d); stangArk(); return rendera(true); }
    case 'exportera': return exportera();
    case 'exempeldata': await exempeldata(); toast('Exempeldata inlagd'); location.hash = '#/oversikt'; return;
    case 'rensa':
      if (!confirm('Radera all budgetdata på den här telefonen? (Är telefonen ihopkopplad finns datan kvar hos den andra.)')) return;
      indexedDB.deleteDatabase('hembudget'); setTimeout(() => location.reload(), 300); return;
    case 'skapa-hushall': {
      const url = $('#synkurl').value.trim();
      if (!/^(https:\/\/.+|http:\/\/(localhost|127\.0\.0\.1)(:\d+)?)/.test(url)) { toast('Ange adressen till synkservern (börjar med https://)'); return; }
      const h = { id: b64u.enc(crypto.getRandomValues(new Uint8Array(16))), nyckel: b64u.enc(crypto.getRandomValues(new Uint8Array(32))), url };
      try { toast('Skapar hushåll…'); await Synk.anslut(h); toast('Hushållet är skapat!'); rendera(); } catch (err) { toast('Kunde inte nå synkservern: ' + err.message); }
      return;
    }
    case 'skanna': return startaSkanner();
    case 'stoppa-skanner': return stoppaSkanner();
    case 'ga-med': return gaMed($('#kodfalt').value);
    case 'visa-qr': return visaQR($('#inbjudan'), Synk.kod(Store.meta.hushall));
    case 'dolj-qr': return rendera(true);
    case 'kopiera-kod': try { await navigator.clipboard.writeText(Synk.kod(Store.meta.hushall)); toast('Koden är kopierad'); } catch { toast('Markera koden och kopiera manuellt'); } return;
    case 'synka': await Synk.nu(); toast(Synk.status.text); return rendera(true);
    case 'lamna':
      if (!confirm('Koppla bort telefonen från hushållet?')) return;
      await Store.delMeta('hushall'); await Store.delMeta('seq'); Synk.k = null; Synk.visa(); return rendera();
  }
});

document.addEventListener('submit', async e => {
  e.preventDefault();
  const f = e.target, v = Object.fromEntries(new FormData(f));
  try {
    switch (f.id) {
      case 'txform': {
        const id = f.dataset.id || 'tx:' + uuid(), gammal = Store.get(id);
        await Store.spara('tx', id, { datum: v.datum, belopp: parseBelopp(v.belopp), kat: v.kat, text: v.text.trim(), fast: gammal ? gammal.fast : null });
        stangArk(); toast('Sparad'); vyPeriod = periodFor(v.datum); break;
      }
      case 'fastform': {
        const id = f.dataset.id || 'fast:' + uuid(), gammal = Store.get(id);
        await Store.spara('fast', id, { namn: v.namn.trim(), belopp: parseBelopp(v.belopp), dragdag: Math.max(1, Math.min(31, Number(v.dragdag))),
          intervall: v.intervall, startmanad: Number(v.startmanad), kat: v.kat, aktiv: gammal ? gammal.aktiv : true });
        stangArk(); toast('Sparad – gäller kommande månader'); break;
      }
      case 'katform': {
        const id = f.dataset.id || 'kat:' + uuid();
        await Store.spara('kat', id, { namn: v.namn.trim(), typ: v.typ, budget: v.budget ? parseBelopp(v.budget) : 0 });
        stangArk(); break;
      }
      case 'planform': await Store.spara('plan', 'plan:' + uuid(), { belopp: parseBelopp(v.belopp), fran: v.fran }); toast('Grundinkomst sparad'); break;
      case 'avvikform': await Store.spara('avvik', 'avvik:' + v.period, { period: v.period, belopp: parseBelopp(v.belopp), kommentar: v.kommentar.trim() }); toast('Sparad'); break;
      case 'regelform': await Store.spara('regel', 'regel:' + uuid(), { nyckelord: v.nyckelord.trim(), kat: v.kat }); break;
      case 'instform':
        await Store.spara('inst', 'inst:lonedag', { varde: Math.max(1, Math.min(28, Number(v.lonedag) || 25)) });
        await Store.spara('inst', 'inst:sparmal', { varde: parseBelopp(v.sparmal) }); vyPeriod = null; toast('Sparat'); break;
      case 'importform': {
        const nya = importForslag.map((x, i) => v['v' + i] ? { id: 'tx:' + uuid(), t: 'tx', d: { datum: x.datum, belopp: x.belopp, kat: v['k' + i], text: x.text, fast: null }, v: Store.nyV(), del: 0, dirty: 1 } : null).filter(Boolean);
        await Store.putMany(nya); Synk.snart(); toast(`${nya.length} transaktioner importerade`); location.hash = '#/utgifter'; return;
      }
    }
    rendera(true);
  } catch (err) { toast(err.message === 'Ogiltigt belopp' ? 'Kontrollera beloppet' : 'Fel: ' + err.message); }
});

document.addEventListener('change', e => {
  if (e.target.id === 'csvfil' && e.target.files[0]) importeraCSV(e.target.files[0]);
  if (e.target.id === 'importfil' && e.target.files[0]) lasInBackup(e.target.files[0]);
});
$('#fab').addEventListener('click', () => oppnaArk(txFormular()));

// ---------------------------------------------------------------- uppdateringar (service worker)
function initUppdateringar() {
  if (!('serviceWorker' in navigator)) return;
  navigator.serviceWorker.register('sw.js').then(reg => {
    const visa = () => { $('#uppdatering').hidden = false; };
    if (reg.waiting && navigator.serviceWorker.controller) visa();
    reg.addEventListener('updatefound', () => {
      const ny = reg.installing;
      ny && ny.addEventListener('statechange', () => { if (ny.state === 'installed' && navigator.serviceWorker.controller) visa(); });
    });
    const kolla = () => reg.update().catch(() => {});
    document.addEventListener('visibilitychange', () => { if (!document.hidden) kolla(); });
    setInterval(kolla, 30 * 60 * 1000);
    $('#uppdatera-knapp').addEventListener('click', () => {
      uppdaterar = true;
      if (reg.waiting) reg.waiting.postMessage('skipWaiting'); else location.reload();
    });
  }).catch(e => console.warn('SW', e));
  // ladda om bara när användaren själv valt att uppdatera (inte vid första installationen)
  let uppdaterar = false, laddar = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (uppdaterar && !laddar) { laddar = true; location.reload(); } });
}

// ---------------------------------------------------------------- start
(async () => {
  try {
    await Store.open();
    await rendera();
    await Synk.init();
    initUppdateringar();
  } catch (e) {
    $('#vy').innerHTML = `<div class="notis varning">Appen kunde inte starta: ${esc(e.message)}</div>`;
    console.error(e);
  }
})();
