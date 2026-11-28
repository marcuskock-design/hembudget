/* Hembudget 2 – offline-först budgetapp med en privat del (krypterad backup) och en
   gemensam del (krypterad synk mellan telefoner). */
'use strict';

const APP_VERSION = '2.0.0';            // ändra även VERSION i sw.js vid ny release
const MANADER = ['', 'Januari', 'Februari', 'Mars', 'April', 'Maj', 'Juni', 'Juli',
  'Augusti', 'September', 'Oktober', 'November', 'December'];
const MAN_KORT = ['', 'jan', 'feb', 'mar', 'apr', 'maj', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];
const TYPER = { insattning: 'Insättning', fast: 'Fast utgift', rorlig: 'Rörlig utgift', sparande: 'Sparande' };
const STANDARD = {
  g: [['Boende', 'fast'], ['Mat', 'rorlig'], ['Transport', 'rorlig'], ['Försäkringar', 'fast'], ['Abonnemang', 'fast'],
    ['Nöje & restaurang', 'rorlig'], ['Kläder', 'rorlig'], ['Hälsa', 'rorlig'], ['Övrigt', 'rorlig'],
    ['Sparande', 'sparande'], ['Buffert årskostnader', 'sparande'], ['Hushållskassan', 'insattning', true]],
  p: [['Mat', 'rorlig'], ['Bränsle & transport', 'rorlig'], ['Läkemedel & hälsa', 'rorlig'], ['Resa & semester', 'rorlig'],
    ['Nöje', 'rorlig'], ['Kläder', 'rorlig'], ['Abonnemang', 'fast'], ['Övrigt', 'rorlig'], ['Sparkonto', 'sparande']],
};
const V0 = '0000000000000-0';
const FARG = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2'];  // validerad, fast ordning
const NEUTRAL = '#e5e7eb', OVRIGT = '#9ca3af';
const LANK = '<svg class="lank" viewBox="0 0 24 24" aria-label="länkad"><path d="M10 13a5 5 0 0 0 7.07 0l3-3a5 5 0 0 0-7.07-7.07l-1.5 1.5M14 11a5 5 0 0 0-7.07 0l-3 3a5 5 0 0 0 7.07 7.07l1.5-1.5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';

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
const pct = (a, b) => b ? Math.round(a / b * 100) : 0;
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

// ---------------------------------------------------------------- rum: privat (p) / gemensamt (g)
let R = 'p';
const P = (r = R) => r === 'p' ? 'p:' : '';
const rumAv = id => id.startsWith('p:') ? 'p' : 'g';
const STD_TYP = {}; for (const r of ['g', 'p']) for (const [namn, typ] of STANDARD[r]) STD_TYP[P(r) + 'kat:' + slug(namn)] = typ;
/** Version 1 hade bara 'utgift' – standardkategorier får sin nya typ, övriga blir rörliga. */
const normTyp = (t, id) => t === 'utgift' ? (STD_TYP[id] || 'rorlig') : (t || 'rorlig');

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
    const std = [];
    for (const r of ['g', 'p']) for (const [namn, typ, lankad] of STANDARD[r]) {
      const id = P(r) + 'kat:' + slug(namn), finns = this.recs.get(id);
      // standardkategorier som aldrig ändrats (v = V0) får alltid senaste standardvärden
      if (!finns || finns.v === V0) std.push({ id, t: 'kat', d: { namn, typ, budget: 0, lankad: !!lankad }, v: V0, del: 0, dirty: 0 });
    }
    await this._skriv(std);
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
  async _skriv(recs) {
    if (!recs.length) return;
    recs.forEach(r => this.recs.set(r.id, r));
    await new Promise((res, rej) => {
      const tx = this.db.transaction('rec', 'readwrite'); const s = tx.objectStore('rec');
      recs.forEach(r => s.put(r)); tx.oncomplete = res; tx.onerror = () => rej(tx.error);
    });
  },
  /** Lokala ändringar: skriver, speglar länkade privata poster till gemensamt och startar synk. */
  async putMany(recs) {
    await this._skriv(recs);
    await this._skriv(speglingar(recs));
    Synk.snart();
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
  ny(id, t, d) { return { id, t, d, v: this.nyV(), del: 0, dirty: 1 }; },
  spara(t, id, d) { return this.putMany([this.ny(id, t, d)]); },
  tabort(id) {
    const r = this.recs.get(id); if (!r) return;
    return this.putMany([{ ...r, d: {}, v: this.nyV(), del: 1, dirty: 1 }]);
  },
  alla(t, r = R) {
    const out = [];
    for (const x of this.recs.values()) if (x.t === t && !x.del && rumAv(x.id) === r) out.push({ id: x.id, ...x.d });
    return out;
  },
  get(id) { const r = this.recs.get(id); return r && !r.del ? { id: r.id, ...r.d } : null; },
  inst(nyckel, std, r = R) { const x = this.get(P(r) + 'inst:' + nyckel); return x ? x.varde : std; },
};

// ---------------------------------------------------------------- länkar privat -> gemensamt
const profilnamn = () => Store.inst('namn', 'Jag', 'p');
const arLank = kat => { const k = kat && !kat.startsWith('p:') ? Store.get(kat) : null; return !!(k && normTyp(k.typ, k.id) === 'insattning' && k.lankad); };
function speglingar(recs) {
  const ut = [];
  for (const r of recs) {
    if (!r.id.startsWith('p:tx:')) continue;
    const mid = 'tx:lank:' + r.id.slice(5), finns = Store.recs.get(mid);
    if (!r.del && arLank(r.d.kat)) {
      ut.push(Store.ny(mid, 'tx', { datum: r.d.datum, belopp: r.d.belopp, kat: r.d.kat, text: r.d.text || 'Insättning', fran: profilnamn(), lank: true, fast: null }));
    } else if (finns && !finns.del) {
      ut.push({ ...finns, d: {}, v: Store.nyV(), del: 1, dirty: 1 });
    }
  }
  return ut;
}

// ---------------------------------------------------------------- budgetlogik
const lonedag = (r = R) => Number(Store.inst('lonedag', 25, r));
const sparmal = (r = R) => Number(Store.inst('sparmal', r === 'p' ? 3000 : 0, r));
function periodFor(datum, r = R) {
  const d = typeof datum === 'string' ? parseDatum(datum) : datum, L = lonedag(r);
  if (d.getDate() >= L) return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
  const f = new Date(d.getFullYear(), d.getMonth() - 1, 1);
  return `${f.getFullYear()}-${pad(f.getMonth() + 1)}`;
}
function periodIntervall(p, r = R) {
  const [y, m] = p.split('-').map(Number), L = lonedag(r);
  return [iso(new Date(y, m - 1, L)), iso(new Date(y, m, L - 1))];
}
function flytta(p, steg) { const [y, m] = p.split('-').map(Number); const d = new Date(y, m - 1 + steg, 1); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; }
function periodNamn(p, r = R) {
  const [y, m] = p.split('-').map(Number);
  if (lonedag(r) === 1) return `${MANADER[m]} ${y}`;
  const [s, e] = periodIntervall(p, r).map(parseDatum);
  return `${MANADER[m]} ${y}<small>${s.getDate()}/${s.getMonth() + 1} – ${e.getDate()}/${e.getMonth() + 1}</small>`;
}
const aktuellPeriod = (r = R) => periodFor(new Date(), r);
function fastForfaller(f, p) {
  const m = Number(p.split('-')[1]);
  if (f.intervall === 'manad') return true;
  if (f.intervall === 'kvartal') return ((m - f.startmanad) % 3 + 3) % 3 === 0;
  return m === Number(f.startmanad);
}
function dragdatum(f, p, r) {
  const s = parseDatum(periodIntervall(p, r)[0]);
  let y = s.getFullYear(), m = s.getMonth() + 1;
  if (Number(f.dragdag) < lonedag(r)) { m++; if (m > 12) { m = 1; y++; } }
  return `${y}-${pad(m)}-${pad(Math.min(Number(f.dragdag), dagarIManad(y, m)))}`;
}
const manadskostnad = f => f.belopp / ({ manad: 1, kvartal: 3, ar: 12 }[f.intervall] || 1);

async function bokforFasta(p, r) {
  if (periodIntervall(p, r)[0] > idag()) return;
  const nya = [];
  for (const f of Store.alla('fast', r)) {
    if (!f.aktiv || !fastForfaller(f, p)) continue;
    if (f.fran && periodIntervall(p, r)[1] < f.fran) continue;     // bokförs inte före den lades in
    const id = `${P(r)}tx:f:${f.id}:${p}`;           // samma id på alla telefoner => inga dubbletter
    if (Store.recs.has(id)) continue;
    nya.push(Store.ny(id, 'tx', { datum: dragdatum(f, p, r), belopp: f.belopp, kat: f.kat, text: f.namn, fast: f.id }));
  }
  if (nya.length) await Store.putMany(nya);
}
/** Bokför fasta poster i båda rummen (privata fasta överföringar skapar insättningar i gemensamt). */
async function bokforAlla(p, r = R) {
  const [s, e] = periodIntervall(p, r);
  for (const rr of ['p', 'g']) for (const x of new Set([periodFor(s, rr), periodFor(e, rr)])) await bokforFasta(x, rr);
}
function planeradInkomst(p, r = R) {
  const [start] = periodIntervall(p, r);
  const planer = Store.alla('plan', r).filter(x => x.fran <= start).sort((a, b) => a.fran < b.fran ? 1 : -1);
  if (r === 'g') {  // gemensamt: summan av varje persons senaste planerade insättning
    const per = {}; planer.forEach(x => { const k = x.vem || x.id; if (!(k in per)) per[k] = x.belopp; });
    return Object.values(per).reduce((a, b) => a + b, 0);
  }
  return planer.length ? planer[0].belopp : 0;
}
function transaktioner(p, r = R) {
  const [s, e] = periodIntervall(p, r);
  return Store.alla('tx', r).filter(t => t.datum >= s && t.datum <= e);
}
function katInfo(id) {
  const k = Store.get(id);
  if (!k) return { id, namn: '(borttagen)', typ: 'rorlig', budget: 0 };
  return { ...k, typ: normTyp(k.typ, k.id), lank: arLank(id) };
}
/** Alla nyckeltal för en eller flera perioder (antal = hur många månader bakåt som summeras). */
function sammanstall(p, r = R, antal = 1) {
  const perioder = Array.from({ length: antal }, (_, i) => flytta(p, -i));
  const tx = perioder.flatMap(x => transaktioner(x, r));
  const summa = {}; tx.forEach(t => summa[t.kat] = (summa[t.kat] || 0) + t.belopp);
  const g = { insattning: 0, fast: 0, rorlig: 0, sparande: 0, gemensamt: 0 };
  for (const [kat, v] of Object.entries(summa)) { const k = katInfo(kat); g[k.lank && r === 'p' ? 'gemensamt' : k.typ] += v; }
  let plan = 0, inkomst = 0, avvik = null;
  for (const x of perioder) {
    const pl = planeradInkomst(x, r); plan += pl;
    if (r === 'p') { const a = Store.get('p:avvik:' + x); if (a && antal === 1) avvik = a; inkomst += a ? a.belopp : pl; }
  }
  if (r === 'g') inkomst = g.insattning;
  const utgifter = g.fast + g.rorlig;
  const kats = kategorier(r);
  const rader = kats.map(k => ({ ...k, summa: summa[k.id] || 0, budget: (k.budget || 0) * antal }));
  const [start] = periodIntervall(perioder[perioder.length - 1], r), [, slut] = periodIntervall(p, r);
  return { period: p, start, slut, antal, plan, inkomst, avvik, ...g, utgifter, summa, rader, tx,
    kvar: inkomst - utgifter - g.sparande - g.gemensamt, sparat: inkomst - utgifter - g.gemensamt,
    budget: rader.filter(k => k.typ === 'fast' || k.typ === 'rorlig').reduce((a, k) => a + k.budget, 0) };
}
const katNamn = id => katInfo(id).namn;
function kategorier(r = R) {
  const egna = Store.alla('kat', r).map(k => ({ ...k, typ: normTyp(k.typ, k.id), lank: false }));
  const lankar = r === 'p' ? Store.alla('kat', 'g').filter(k => normTyp(k.typ, k.id) === 'insattning' && k.lankad).map(k => ({ ...k, typ: 'insattning', lank: true })) : [];
  const ordning = { rorlig: 0, fast: 1, sparande: 2, insattning: 3 };
  return [...egna, ...lankar].sort((a, b) => (ordning[a.typ] - ordning[b.typ]) || a.namn.localeCompare(b.namn, 'sv'));
}
function katOptions(valt, r = R, filter = () => true) {
  const grupper = {};
  kategorier(r).filter(filter).forEach(k => (grupper[k.lank ? 'lank' : k.typ] ||= []).push(k));
  const rubrik = { rorlig: 'Rörliga utgifter', fast: 'Fasta utgifter', sparande: 'Sparande', insattning: 'Insättningar', lank: '🔗 Till gemensamma kontot' };
  return Object.entries(grupper).map(([g, ks]) => `<optgroup label="${rubrik[g]}">${ks.map(k =>
    `<option value="${k.id}" ${k.id === valt ? 'selected' : ''}>${k.lank ? '🔗 ' : ''}${esc(k.namn)}</option>`).join('')}</optgroup>`).join('');
}
const katEtikett = (k) => `${esc(k.namn)}${k.lank ? LANK : ''}`;

// ---------------------------------------------------------------- grafer (SVG)
let donutData = {};
function donut(nyckel, segs, total, centerRubrik, centerVarde, centerSub, kvarNeg) {
  donutData[nyckel] = { segs, total, centerRubrik, centerVarde, centerSub };
  const R0 = 70, W = 22, C = 2 * Math.PI * R0, gap = segs.filter(s => s.v > 0).length > 1 ? 2 : 0;
  let pos = 0;
  const bas = segs.reduce((a, s) => a + Math.max(0, s.v), 0) || 1;
  const bagar = segs.map((s, i) => {
    if (s.v <= 0) return '';
    const len = s.v / bas * C, start = pos; pos += len;
    const syns = Math.max(0.5, len - gap);
    return `<circle class="seg" data-donut="${nyckel}" data-seg="${i}" r="${R0}" cx="90" cy="90" fill="none" stroke="${s.farg}" stroke-width="${W}"
      stroke-dasharray="${syns} ${C - syns}" stroke-dashoffset="${-start}"><title>${esc(s.namn)}: ${kr(s.v)}</title></circle>`;
  }).join('');
  return `<div class="donut-wrap">
    <svg class="donut" viewBox="0 0 180 180" role="img" aria-label="${esc(centerRubrik)}">
      <circle r="${R0}" cx="90" cy="90" fill="none" stroke="#f1f5f9" stroke-width="${W}"/>
      <g transform="rotate(-90 90 90)">${bagar}</g>
      <text x="90" y="74" text-anchor="middle" class="d-rub" id="dr-${nyckel}">${esc(centerRubrik)}</text>
      <text x="90" y="98" text-anchor="middle" class="d-varde ${kvarNeg ? 'neg' : ''}" id="dv-${nyckel}">${esc(centerVarde)}</text>
      <text x="90" y="117" text-anchor="middle" class="d-sub" id="ds-${nyckel}">${esc(centerSub)}</text>
    </svg>
    <ul class="legend">${segs.map((s, i) => `<li data-donut="${nyckel}" data-seg="${i}" class="${s.v > 0 ? '' : 'tom'}">
      <span class="prick" style="background:${s.farg}"></span><span class="ln">${s.html || esc(s.namn)}</span>
      <span class="lv">${kr(s.v)}<small>${pct(s.v, total)} %</small></span></li>`).join('')}</ul></div>`;
}
function visaSegment(nyckel, i) {
  const d = donutData[nyckel]; if (!d) return;
  const s = d.segs[i];
  document.querySelectorAll(`[data-donut="${nyckel}"]`).forEach(el => el.classList.toggle('dimmad', el.dataset.seg !== String(i)));
  $('#dr-' + nyckel).textContent = s.namn.length > 18 ? s.namn.slice(0, 17) + '…' : s.namn;
  $('#dv-' + nyckel).textContent = kr(s.v);
  $('#ds-' + nyckel).textContent = pct(s.v, d.total) + ' %';
  clearTimeout(visaSegment.t);
  visaSegment.t = setTimeout(() => {
    document.querySelectorAll(`[data-donut="${nyckel}"]`).forEach(el => el.classList.remove('dimmad'));
    if (!$('#dr-' + nyckel)) return;
    $('#dr-' + nyckel).textContent = d.centerRubrik; $('#dv-' + nyckel).textContent = d.centerVarde; $('#ds-' + nyckel).textContent = d.centerSub;
  }, 3500);
}

let stapelData = null;
function stapelgraf(manader, serier) {
  stapelData = { manader, serier };
  const W = 340, H = 170, vm = 34, bm = 22, tm = 8;
  const max = Math.max(1, ...manader.flatMap(m => serier.map(s => m[s.k] || 0)));
  const steg = [1000, 2000, 5000, 10000, 20000, 25000, 50000, 100000].find(s => max / s <= 4) || 200000;
  const ymax = Math.ceil(max / steg) * steg, y = v => tm + (H - tm - bm) * (1 - v / ymax);
  const bredd = (W - vm) / manader.length, bw = Math.min(9, (bredd - 6) / serier.length);
  let svg = '';
  for (let v = 0; v <= ymax; v += steg) svg += `<line x1="${vm}" x2="${W}" y1="${y(v)}" y2="${y(v)}" class="grid"/><text x="${vm - 5}" y="${y(v) + 3.5}" text-anchor="end" class="axel">${v >= 1000 ? v / 1000 + 'k' : v}</text>`;
  manader.forEach((m, i) => {
    const x0 = vm + i * bredd + (bredd - bw * serier.length - 2 * (serier.length - 1)) / 2;
    serier.forEach((s, j) => {
      const v = m[s.k] || 0; if (v <= 0) return;
      const x = x0 + j * (bw + 2), top = y(v), h = (H - bm) - top, rr = Math.min(4, bw / 2, h);
      svg += `<path d="M${x},${H - bm} V${top + rr} Q${x},${top} ${x + rr},${top} H${x + bw - rr} Q${x + bw},${top} ${x + bw},${top + rr} V${H - bm} Z" fill="${s.farg}" opacity="${m.framtid ? 0.25 : 1}"/>`;
    });
    svg += `<text x="${vm + i * bredd + bredd / 2}" y="${H - 6}" text-anchor="middle" class="axel ${m.aktiv ? 'aktiv' : ''}">${m.etikett}</text>
      <rect x="${vm + i * bredd}" y="0" width="${bredd}" height="${H}" fill="transparent" data-stapel="${i}"/>`;
  });
  return `<ul class="legend rad">${serier.map(s => `<li><span class="prick" style="background:${s.farg}"></span>${esc(s.namn)}</li>`).join('')}</ul>
    <svg class="staplar" viewBox="0 0 ${W} ${H}" role="img" aria-label="Månadsstaplar">${svg}</svg>
    <div class="stapel-info" id="stapel-info">Tryck på en månad för detaljer.</div>`;
}
function visaStapel(i) {
  const m = stapelData.manader[i];
  document.querySelectorAll('.staplar .axel.vald').forEach(e => e.classList.remove('vald'));
  $('#stapel-info').innerHTML = m.framtid ? `<b>${m.namn}</b> – inte påbörjad än.` :
    `<b>${m.namn}</b>: ${stapelData.serier.map(s => `${esc(s.namn).toLowerCase()} ${kr(m[s.k])}`).join(' · ')} · sparat <span class="${m.sparat < 0 ? 'neg' : 'pos'}">${kr(m.sparat)}</span>`;
}

// ---------------------------------------------------------------- vyer
const Vyer = {};
let vyPeriod = { p: null, g: null }, antalManader = 3;
const valdPeriod = () => vyPeriod[R] || aktuellPeriod();
const periodval = p => `<div class="periodval"><button data-p="${flytta(p, -1)}" aria-label="Föregående">‹</button><h1>${periodNamn(p)}</h1><button data-p="${flytta(p, 1)}" aria-label="Nästa">›</button></div>`;

function statusSegment(s) {
  const segs = [{ namn: 'Fasta utgifter', v: s.fast, farg: FARG[0] }, { namn: 'Rörliga utgifter', v: s.rorlig, farg: FARG[1] },
    { namn: 'Sparande', v: s.sparande, farg: FARG[2] }];
  if (R === 'p') segs.push({ namn: 'Till gemensamt', html: 'Till gemensamt ' + LANK, v: s.gemensamt, farg: FARG[3] });
  segs.push({ namn: 'Kvar', v: Math.max(0, s.kvar), farg: NEUTRAL });
  return segs;
}

Vyer.oversikt = async () => {
  const p = valdPeriod();
  await bokforAlla(p);
  const s = sammanstall(p), nu = idag();
  const inkNamn = R === 'p' ? 'Inkomst' : 'Insättningar';
  let html = '';
  if (new Date().getMonth() === 0) html += `<div class="notis">Årsrapporten för ${new Date().getFullYear() - 1} är klar. <a href="#/rapport/${new Date().getFullYear() - 1}">Se hur året gick →</a></div>`;
  if (R === 'p' && !Store.alla('plan', 'p').length) html += `<div class="notis varning">Kom igång: ange din lön under <a href="#/inkomst">Mer → Lön</a> och lägg in dina <a href="#/fasta">fasta utgifter</a>.</div>`;
  if (R === 'g' && !Store.meta.hushall) html += `<div class="notis varning">Det gemensamma kontot delas när ni kopplat ihop telefonerna under <a href="#/hushall">Mer → Hushåll &amp; synk</a>.</div>`;
  html += periodval(p);
  const total = Math.max(s.inkomst, s.utgifter + s.sparande + s.gemensamt);
  html += `<div class="kort graf-kort"><h2>Månadens status <span class="dim">· ${inkNamn.toLowerCase()} ${kr(s.inkomst)}</span></h2>
    ${donut('status', statusSegment(s), total, s.kvar < 0 ? 'Över budget' : 'Kvar', kr(s.kvar), `av ${kr(s.inkomst)}`, s.kvar < 0)}
    ${R === 'p' && s.avvik ? `<p class="dim liten-text">${esc(s.avvik.kommentar || 'Avvikande inkomst')} – planerat ${kr(s.plan)}.</p>` : ''}
    ${R === 'g' && s.plan ? `<p class="dim liten-text">Planerade insättningar ${kr(s.plan)} · inkommet ${kr(s.inkomst)} (${pct(s.inkomst, s.plan)} %).</p>` : ''}
  </div>`;
  if (sparmal() > 0 && s.inkomst > 0 && s.sparat < sparmal()) html += `<div class="notis varning">Sparandet (${kr(s.sparat)}) ligger under målet ${kr(sparmal())} denna månad.</div>`;

  // graf 2: vart pengarna gick, 1–12 månader
  html += `<div class="kort graf-kort" id="summerat">${summeratKort(p)}</div>`;

  html += `<div class="kort"><h2>Per kategori</h2><table class="lista-tabell">`;
  const synliga = s.rader.filter(r => (r.summa || r.budget) && (r.typ !== 'insattning' || r.lank));
  html += synliga.length ? synliga.map(r => {
    const pr = r.budget ? r.summa / r.budget * 100 : 0;
    return `<tr><td><div class="kat-rad">${katEtikett(r)}<span class="typ-tag t-${r.lank ? 'lank' : r.typ}">${r.lank ? 'Till gemensamt' : TYPER[r.typ]}</span></div>
      ${r.budget ? `<div class="stapel"><div class="${pr > 100 ? 'over' : ''}" style="width:${Math.min(pr, 100)}%"></div></div>` : ''}</td>
      <td class="n">${kr(r.summa)}${r.budget ? `<div class="dim liten-text">av ${kr(r.budget)}</div>` : ''}</td></tr>`;
  }).join('') : '<tr><td class="dim">Inga utgifter ännu denna period.</td></tr>';
  html += `</table></div><div class="kort"><h2>Fasta dragningar</h2><table class="lista-tabell">`;
  const fasta = s.tx.filter(t => t.fast || t.lank).sort((a, b) => a.datum < b.datum ? -1 : 1);
  html += fasta.length ? fasta.map(t => `<tr class="${t.datum > nu ? 'dim' : ''}"><td class="datum">${t.datum.slice(8)}/${Number(t.datum.slice(5, 7))}</td>
    <td>${esc(t.text)}${t.lank ? LANK + `<div class="dim liten-text">från ${esc(t.fran)}</div>` : ''}</td>
    <td class="n">${kr(t.belopp)}<div class="dim liten-text">${t.datum > nu ? 'kommande' : 'dragen'}</div></td></tr>`).join('')
    : '<tr><td class="dim">Inga fasta poster denna period.</td></tr>';
  return html + '</table></div>';
};

function summeratKort(p) {
  return `<h2>Vart pengarna gick</h2>
    <div class="manadsval"><input type="range" id="antal" min="1" max="12" value="${antalManader}" aria-label="Antal månader">
      <span id="antal-text">${antalText(p)}</span></div><div id="summerat-inner">${summeratInnehall(p)}</div>`;
}
function antalText(p) {
  const forsta = flytta(p, -(antalManader - 1));
  const spann = antalManader === 1 ? MANADER[Number(p.slice(5))] : `${MAN_KORT[Number(forsta.slice(5))]} ${forsta.slice(0, 4)} – ${MAN_KORT[Number(p.slice(5))]} ${p.slice(0, 4)}`;
  return `<b>${antalManader} ${antalManader === 1 ? 'månad' : 'månader'}</b><span class="dim liten-text">${spann}</span>`;
}
function summeratInnehall(p) {
  const s = sammanstall(p, R, antalManader);
  const poster = Object.entries(s.summa).map(([k, v]) => ({ k: katInfo(k), v }))
    .filter(x => x.v > 0 && (x.k.typ !== 'insattning' || (R === 'p' && x.k.lank))).sort((a, b) => b.v - a.v);
  const topp = poster.slice(0, 6), rest = poster.slice(6).reduce((a, x) => a + x.v, 0);
  const ordn = kategorier(R).map(k => k.id);           // färg följer kategorin, inte rangen
  topp.sort((a, b) => ordn.indexOf(a.k.id) - ordn.indexOf(b.k.id));
  const segs = topp.map((x, i) => ({ namn: x.k.namn, html: katEtikett(x.k), v: x.v, farg: FARG[i] }));
  if (rest > 0) segs.push({ namn: 'Övrigt', v: rest, farg: OVRIGT });
  const total = segs.reduce((a, x) => a + x.v, 0);
  return `${total ? donut('summerat', segs, total, 'Totalt', kr(total), antalManader === 1 ? 'denna månad' : `snitt ${kr(total / antalManader)}/mån`)
      : '<p class="dim">Inga utgifter under perioden.</p>'}
    <div class="mini-rad"><span>${R === 'p' ? 'Inkomst' : 'Insättningar'} <b>${kr(s.inkomst)}</b></span><span>Sparat <b class="${s.sparat < 0 ? 'neg' : 'pos'}">${kr(s.sparat)}</b></span></div>`;
}

Vyer.utgifter = async () => {
  const p = valdPeriod();
  await bokforAlla(p);
  const rader = transaktioner(p).sort((a, b) => a.datum === b.datum ? 0 : a.datum < b.datum ? 1 : -1);
  const arIns = k => k.typ === 'insattning' && !(R === 'p' && k.lank);    // privat: överföring till gemensamt är pengar ut
  const ut = rader.filter(t => !arIns(katInfo(t.kat))).reduce((a, t) => a + t.belopp, 0);
  const ins = rader.filter(t => arIns(katInfo(t.kat))).reduce((a, t) => a + t.belopp, 0);
  return `${periodval(p)}
  <div class="knapprad"><button class="knapp" data-act="ny-tx">+ Ny post</button><a class="knapp sek" href="#/import">Importera CSV</a></div>
  <div class="kort"><h2>${rader.length} poster <span class="dim">· utgifter ${kr(ut)}${R === 'g' ? ` · insättningar ${kr(ins)}` : ''}</span></h2><table class="lista-tabell">
  ${rader.map(t => { const k = katInfo(t.kat); return `<tr class="klickbar" data-tx="${t.id}"><td class="datum">${t.datum.slice(8)}/${Number(t.datum.slice(5, 7))}</td>
    <td>${esc(t.text) || '<span class="dim">–</span>'}${t.fast ? '<span class="tag">fast</span>' : ''}${t.lank ? LANK : ''}
      <div class="dim liten-text">${katEtikett(k)}${t.lank ? ' · från ' + esc(t.fran) : ''}</div></td>
    <td class="n ${arIns(k) ? 'pos' : ''}">${arIns(k) ? '+' : ''}${kr(t.belopp)}</td></tr>`; }).join('') || '<tr><td class="dim">Inga poster denna period.</td></tr>'}
  </table></div>`;
};

function txFormular(t) {
  const ny = !t;
  if (t && t.lank) return `<h2>Länkad insättning<button class="stang" data-act="stang" aria-label="Stäng">×</button></h2>
    <div class="kort"><p>${LANK} Den här insättningen kommer från <b>${esc(t.fran)}</b>s privata del (${esc(katNamn(t.kat))}, ${kr(t.belopp)}, ${t.datum}).</p>
    <p class="dim liten-text">Den ändras eller tas bort i den privata delen på ${esc(t.fran)}s telefon.</p></div>`;
  t = t || { datum: idag(), belopp: '', kat: P() + 'kat:mat', text: '' };
  return `<h2>${ny ? 'Ny post' : 'Ändra post'}<button class="stang" data-act="stang" aria-label="Stäng">×</button></h2>
  <form id="txform" data-id="${ny ? '' : t.id}">
    <label>Belopp<input name="belopp" id="belopp" inputmode="decimal" required value="${ny ? '' : t.belopp}" placeholder="0" autocomplete="off"></label>
    <label>Kategori<select name="kat" id="txkat">${katOptions(t.kat)}</select></label>
    <p class="lank-info" id="lank-info" ${arLank(t.kat) && R === 'p' ? '' : 'hidden'}>${LANK} Blir en insättning i det gemensamma kontot.</p>
    <div class="rad2"><label>Datum<input type="date" name="datum" required value="${t.datum}"></label>
    <label>Text<input name="text" value="${esc(t.text)}" placeholder="ICA, tankning…"></label></div>
    <button class="knapp bred">Spara</button>
    ${ny ? '' : '<button type="button" class="knapp fara bred" data-act="ta-bort-tx">Ta bort</button>'}
  </form>`;
}

Vyer.import = async () => `<h1>Importera från banken</h1><div class="kort">
  <p>Exportera kontoutdraget som <b>CSV</b> i bankens app eller på webben, spara det i Filer och välj det här. Posterna hamnar i <b>${R === 'p' ? 'din privata del' : 'det gemensamma kontot'}</b>.</p>
  <p class="dim liten-text">Uttag blir utgifter, insättningar är avbockade. Nyckelord (Mer → Kategorier) väljer kategori automatiskt. Bocka ur fasta poster, för de bokförs redan av appen.</p>
  <label class="filval">Välj CSV-fil<input type="file" id="csvfil" accept=".csv,.txt,text/csv,text/plain"></label></div><div id="importlista"></div>`;

Vyer.fasta = async () => {
  const rader = Store.alla('fast').sort((a, b) => (b.aktiv - a.aktiv) || (a.dragdag - b.dragdag));
  const total = rader.filter(f => f.aktiv).reduce((a, f) => a + manadskostnad(f), 0);
  return `<h1>Fasta poster</h1>
  <div class="kort summa-kort"><div><div class="dim liten-text">Fasta kostnader per månad (snitt)</div><div class="stor">${kr(total)}</div>
    <div class="dim liten-text">Års- och kvartalskostnader utslagna per månad</div></div><button class="knapp" data-act="ny-fast">+ Lägg till</button></div>
  <div class="kort"><table class="lista-tabell">${rader.map(f => { const k = katInfo(f.kat); return `<tr class="klickbar ${f.aktiv ? '' : 'dim'}" data-fast="${f.id}">
    <td>${esc(f.namn)}${k.lank ? LANK : ''}<div class="dim liten-text">den ${f.dragdag}:e${f.intervall === 'kvartal' ? ', kvartal' : f.intervall === 'ar' ? ', ' + MANADER[f.startmanad].toLowerCase() : ''} · ${katEtikett(k)}${f.aktiv ? '' : ' · pausad'}</div></td>
    <td class="n">${kr(f.belopp)}${f.intervall !== 'manad' ? `<div class="dim liten-text">${kr(manadskostnad(f))}/mån</div>` : ''}</td></tr>`; }).join('')
    || `<tr><td class="dim">Inga fasta poster ännu. ${R === 'p' ? 'Lägg in mobil, gym, sparande – och din fasta överföring till hushållskassan 🔗.' : 'Lägg in hyra, el, bredband och försäkringar.'}</td></tr>`}</table></div>`;
};

function fastFormular(f) {
  const ny = !f;
  f = f || { namn: '', belopp: '', dragdag: 25, intervall: 'manad', startmanad: 1, kat: P() + (R === 'p' ? 'kat:abonnemang' : 'kat:boende'), aktiv: true };
  return `<h2>${ny ? 'Ny fast post' : 'Ändra fast post'}<button class="stang" data-act="stang" aria-label="Stäng">×</button></h2>
  <form id="fastform" data-id="${ny ? '' : f.id}">
    <label>Namn<input name="namn" required value="${esc(f.namn)}" placeholder="${R === 'p' ? 'Till hushållskassan' : 'Hyra'}"></label>
    <div class="rad2"><label>Belopp<input name="belopp" inputmode="decimal" required value="${f.belopp}"></label>
    <label>Dragdag<input name="dragdag" type="number" inputmode="numeric" min="1" max="31" required value="${f.dragdag}"></label></div>
    <div class="rad2"><label>Intervall<select name="intervall">
      ${[['manad', 'Varje månad'], ['kvartal', 'Kvartal'], ['ar', 'År']].map(([v, t]) => `<option value="${v}" ${f.intervall === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
    <label>Första månad<select name="startmanad">${MANADER.slice(1).map((m, i) => `<option value="${i + 1}" ${Number(f.startmanad) === i + 1 ? 'selected' : ''}>${m}</option>`).join('')}</select></label></div>
    <label>Kategori<select name="kat" id="txkat">${katOptions(f.kat)}</select></label>
    <p class="lank-info" id="lank-info" ${arLank(f.kat) && R === 'p' ? '' : 'hidden'}>${LANK} Varje dragning blir en insättning i det gemensamma kontot.</p>
    <p class="dim liten-text">Första månad gäller kvartals- och årskostnader.</p>
    <button class="knapp bred">Spara</button>
    ${ny ? '' : `<div class="rad2"><button type="button" class="knapp sek" data-act="vaxla-fast">${f.aktiv ? 'Pausa' : 'Aktivera'}</button>
      <button type="button" class="knapp fara" data-act="ta-bort-fast">Ta bort</button></div>`}
  </form>`;
}

Vyer.inkomst = async () => {
  const planer = Store.alla('plan').sort((a, b) => a.fran < b.fran ? 1 : -1);
  if (R === 'g') return `<h1>Planerade insättningar</h1>
    <div class="kort"><p class="dim liten-text">Hur mycket var och en planerar att sätta in per månad. Jämförs mot de faktiska insättningarna på översikten.
      Med en fast länkad överföring ${LANK} i din privata del kommer insättningen automatiskt.</p>
    <form id="planform"><div class="rad2"><label>Vem<input name="vem" required value="${esc(profilnamn())}"></label>
      <label>Belopp/mån<input name="belopp" inputmode="decimal" required></label></div>
      <label>Gäller från<input type="date" name="fran" required value="${idag().slice(0, 8)}01"></label>
      <button class="knapp">Spara</button></form>
    ${planer.length ? `<table class="lista-tabell">${planer.map(p => `<tr><td>${esc(p.vem || '–')}<div class="dim liten-text">från ${p.fran}</div></td><td class="n">${kr(p.belopp)}</td>
      <td class="n"><button class="liten" data-act="ta-bort" data-id="${p.id}" aria-label="Ta bort">✕</button></td></tr>`).join('')}</table>` : ''}</div>`;
  const avvik = Store.alla('avvik').sort((a, b) => a.period < b.period ? 1 : -1);
  return `<h1>Lön</h1>
  <div class="kort"><h2>Grundlön (netto)</h2>
    <p class="dim liten-text">Din normala lön som allt planeras utifrån. Vid löneförhöjning lägger du in ett nytt belopp med datum.</p>
    <form id="planform"><div class="rad2"><label>Belopp/mån<input name="belopp" inputmode="decimal" required></label>
    <label>Gäller från<input type="date" name="fran" required value="${idag().slice(0, 8)}01"></label></div>
    <button class="knapp">Spara</button></form>
    ${planer.length ? `<table class="lista-tabell">${planer.map(p => `<tr><td>${p.fran}</td><td class="n">${kr(p.belopp)}</td>
      <td class="n"><button class="liten" data-act="ta-bort" data-id="${p.id}" aria-label="Ta bort">✕</button></td></tr>`).join('')}</table>` : ''}
  </div>
  <div class="kort"><h2>Avvikande månad</h2>
    <p class="dim liten-text">Sjuk, VAB, tjänstledig, bonus? Ange vad som faktiskt kom in, så räknas månaden och årsrapporten om.</p>
    <form id="avvikform"><div class="rad2"><label>Period<input type="month" name="period" required value="${aktuellPeriod()}"></label>
    <label>Faktisk lön<input name="belopp" inputmode="decimal" required></label></div>
    <label>Orsak<input name="kommentar" placeholder="Sjuk 3 dagar"></label>
    <button class="knapp">Spara</button></form>
    ${avvik.length ? `<table class="lista-tabell">${avvik.map(a => `<tr><td>${a.period}<div class="dim liten-text">${esc(a.kommentar)}</div></td>
      <td class="n">${kr(a.belopp)}</td><td class="n"><button class="liten" data-act="ta-bort" data-id="${a.id}">Återställ</button></td></tr>`).join('')}</table>` : ''}
  </div>`;
};

function arMedData() {
  const ar = new Set([new Date().getFullYear()]);
  Store.alla('tx').forEach(t => ar.add(Number(t.datum.slice(0, 4))));
  return [...ar].sort();
}
Vyer.rapport = async (arg) => {
  const nu = new Date(), aren = arMedData();
  let ar = Number(arg) || (nu.getMonth() === 0 ? nu.getFullYear() - 1 : nu.getFullYear());
  if (!aren.includes(ar)) aren.push(ar), aren.sort();
  const i = aren.indexOf(ar), forra = aren[i - 1], nasta = aren[i + 1];
  const alla = [];
  for (let m = 1; m <= 12; m++) {
    const p = `${ar}-${pad(m)}`, framtid = periodIntervall(p)[0] > idag();
    if (!framtid) await bokforAlla(p);
    alla.push({ ...sammanstall(p), framtid, m });
  }
  const manader = alla.filter(m => !m.framtid);
  let html = `<div class="periodval"><button data-rapport="${forra || ''}" ${forra ? '' : 'disabled'} aria-label="Föregående år">‹</button>
    <h1>Årsrapport ${ar}<small>${R === 'p' ? 'Privat' : 'Gemensamt'}</small></h1>
    <button data-rapport="${nasta || ''}" ${nasta ? '' : 'disabled'} aria-label="Nästa år">›</button></div>`;
  const inkNamn = R === 'p' ? 'Inkomst' : 'Insättningar';
  const serier = [{ k: 'inkomst', namn: inkNamn, farg: FARG[0] }, { k: 'utg', namn: 'Utgifter', farg: FARG[1] }];
  const aktuell = aktuellPeriod();
  html += `<div class="kort graf-kort"><h2>Månad för månad</h2>${stapelgraf(alla.map(m => ({ etikett: MAN_KORT[m.m].slice(0, 1).toUpperCase() + MAN_KORT[m.m].slice(1, 3),
    namn: MANADER[m.m], inkomst: m.inkomst, utg: m.utgifter + m.gemensamt, sparat: m.sparat, framtid: m.framtid, aktiv: m.period === aktuell })), serier)}</div>`;
  if (!manader.length) return html + `<div class="kort dim">Året har inte börjat än.</div>`;
  const tot = k => manader.reduce((a, m) => a + m[k], 0);
  const inkomst = tot('inkomst'), utgifter = tot('utgifter') + tot('gemensamt'), sparat = tot('sparat'), sparande = tot('sparande');
  const tappad = R === 'p' ? manader.reduce((a, m) => a + (m.plan - m.inkomst), 0) : 0;
  const perKat = {};
  manader.forEach(m => Object.entries(m.summa).forEach(([k, v]) => { const ki = katInfo(k); if (ki.typ !== 'sparande' && ki.typ !== 'insattning') perKat[k] = (perKat[k] || 0) + v; }));
  if (R === 'p') manader.forEach(m => Object.entries(m.summa).forEach(([k, v]) => { if (katInfo(k).lank) perKat[k] = (perKat[k] || 0) + v; }));
  const katLista = Object.entries(perKat).sort((a, b) => b[1] - a[1]), maxK = katLista.length ? katLista[0][1] : 1;
  const tx = manader.flatMap(m => m.tx);
  const storsta = tx.filter(t => !t.fast && !t.lank && ['fast', 'rorlig'].includes(katInfo(t.kat).typ)).sort((a, b) => b.belopp - a.belopp).slice(0, 5);
  const kompletta = manader.filter(m => m.slut < idag()), urval = kompletta.length ? kompletta : manader;
  const bast = urval.reduce((a, m) => m.sparat > a.sparat ? m : a), samst = urval.reduce((a, m) => m.sparat < a.sparat ? m : a);
  if (manader.length < 12) html += `<div class="notis">Året pågår – ${manader.length} av 12 månader hittills. Hela rapporten är klar i januari.</div>`;
  html += `<div class="rutnat">
    <div class="nyckel"><div class="etikett">${inkNamn}</div><div class="varde">${kr(inkomst)}</div>${tappad > 0 ? `<div class="sub neg">${kr(tappad)} under plan</div>` : '<div class="sub">&nbsp;</div>'}</div>
    <div class="nyckel"><div class="etikett">Utgifter</div><div class="varde">${kr(utgifter)}</div><div class="sub">Snitt ${kr(utgifter / manader.length)}/mån</div></div>
    <div class="nyckel"><div class="etikett">Sparat</div><div class="varde ${sparat < 0 ? 'neg' : 'pos'}">${kr(sparat)}</div><div class="sub">${pct(sparat, inkomst)} % av ${inkNamn.toLowerCase()}</div></div>
    <div class="nyckel"><div class="etikett">Till sparkonton</div><div class="varde">${kr(sparande)}</div><div class="sub">&nbsp;</div></div></div>`;
  if (katLista.length) html += `<div class="notis varning"><b>Mest pengar gick till: ${esc(katNamn(katLista[0][0]))}</b> – ${kr(katLista[0][1])} (${pct(katLista[0][1], utgifter)} % av utgifterna).
    ${storsta.length ? `<br>Största enskilda köp: <b>${esc(storsta[0].text || katNamn(storsta[0].kat))}</b> (${storsta[0].datum}) för ${kr(storsta[0].belopp)}.` : ''}
    <br>Bästa sparmånad: <b>${MANADER[bast.m]}</b> (${kr(bast.sparat)}) · sämsta: <b>${MANADER[samst.m]}</b> (${kr(samst.sparat)}${samst.avvik && samst.avvik.kommentar ? ', ' + esc(samst.avvik.kommentar.toLowerCase()) : ''}).</div>`;
  html += `<div class="kort"><h2>Utgifter per kategori</h2><table class="lista-tabell">${katLista.map(([k, v]) => `<tr><td>${katEtikett(katInfo(k))}
    <div class="stapel"><div style="width:${v / maxK * 100}%"></div></div></td><td class="n">${kr(v)}<div class="dim liten-text">${kr(v / manader.length)}/mån</div></td></tr>`).join('')}</table></div>
  <div class="kort"><h2>Alla månader</h2><table class="lista-tabell manadstabell"><tr><th>Månad</th><th class="n">${R === 'p' ? 'Inkomst' : 'Insatt'}</th><th class="n">Utgifter</th><th class="n">Sparat</th></tr>
    ${alla.map(m => m.framtid ? `<tr class="dim"><td>${MANADER[m.m]}</td><td class="n">–</td><td class="n">–</td><td class="n">–</td></tr>` :
      `<tr><td>${MANADER[m.m]}${m.avvik ? `<div class="dim liten-text">${esc(m.avvik.kommentar)}</div>` : ''}</td><td class="n">${kr(m.inkomst)}</td>
      <td class="n">${kr(m.utgifter + m.gemensamt)}</td><td class="n ${m.sparat < 0 ? 'neg' : 'pos'}">${kr(m.sparat)}</td></tr>`).join('')}
    <tr class="summa"><td>Totalt</td><td class="n">${kr(inkomst)}</td><td class="n">${kr(utgifter)}</td><td class="n ${sparat < 0 ? 'neg' : 'pos'}">${kr(sparat)}</td></tr></table></div>
  ${storsta.length ? `<div class="kort"><h2>Största köpen (utöver fasta)</h2><table class="lista-tabell">${storsta.map(t => `<tr><td class="datum">${t.datum.slice(8)}/${Number(t.datum.slice(5, 7))}</td><td>${esc(t.text)}</td><td class="n">${kr(t.belopp)}</td></tr>`).join('')}</table></div>` : ''}`;
  return html;
};

Vyer.mer = async () => R === 'p' ? `<h1>Mer – privat</h1><div class="kort lista">
  <a href="#/inkomst">Lön &amp; avvikande månader</a><a href="#/kategorier">Kategorier &amp; nyckelord</a>
  <a href="#/profil">Profil &amp; privat backup</a><a href="#/installningar">Inställningar &amp; export</a></div>
  <p class="dim liten-text center">Din privata del syns bara på den här telefonen. Backupen på servern är krypterad med din egen nyckel.</p>
  <p class="dim liten-text center">Hembudget ${APP_VERSION}</p>` :
  `<h1>Mer – gemensamt</h1><div class="kort lista">
  <a href="#/inkomst">Planerade insättningar</a><a href="#/kategorier">Kategorier, typer &amp; länkar</a>
  <a href="#/hushall">Hushåll &amp; synk</a><a href="#/installningar">Inställningar &amp; export</a></div>
  <p class="dim liten-text center">Hembudget ${APP_VERSION}</p>`;

Vyer.kategorier = async () => {
  const regler = Store.alla('regel').sort((a, b) => a.nyckelord.localeCompare(b.nyckelord, 'sv'));
  const egna = kategorier().filter(k => !k.lank), lankar = kategorier().filter(k => k.lank);
  const grupp = typ => egna.filter(k => k.typ === typ);
  const typer = R === 'p' ? ['rorlig', 'fast', 'sparande'] : ['insattning', 'fast', 'rorlig', 'sparande'];
  return `<h1>Kategorier</h1>
  ${R === 'g' ? `<div class="notis">Markera en <b>insättning</b> som länkad ${LANK} så kan ni välja den i era privata delar. Det ni lägger där blir automatiskt en insättning här.</div>` : ''}
  <div class="kort">${typer.map(typ => grupp(typ).length ? `<h3>${TYPER[typ]}</h3><table class="lista-tabell">${grupp(typ).map(k => `<tr class="klickbar" data-kat="${k.id}">
    <td>${esc(k.namn)}${k.lankad ? LANK : ''}</td><td class="n">${k.budget ? kr(k.budget) + '/mån' : typ === 'insattning' ? '' : '<span class="dim">ingen budget</span>'}</td></tr>`).join('')}</table>` : '').join('')}
    <button class="knapp sek" data-act="ny-kat">+ Ny kategori</button></div>
  ${R === 'p' ? `<div class="kort"><h3>Länkade från gemensamma kontot</h3>${lankar.length ? `<table class="lista-tabell">${lankar.map(k => `<tr><td>${esc(k.namn)}${LANK}</td><td class="n dim liten-text">blir insättning</td></tr>`).join('')}</table>` :
    `<p class="dim liten-text">Inga länkade kategorier än. Skapa en insättning och markera den som länkad under Gemensamt → Mer → Kategorier.</p>`}</div>` : ''}
  <div class="kort"><h2>Nyckelord för CSV-import</h2><p class="dim liten-text">Om bankens text innehåller nyckelordet väljs kategorin automatiskt.</p>
    <form id="regelform"><div class="rad2"><label>Nyckelord<input name="nyckelord" required placeholder="ICA"></label>
    <label>Kategori<select name="kat">${katOptions(P() + 'kat:mat')}</select></label></div><button class="knapp">Lägg till</button></form>
    <table class="lista-tabell">${regler.map(r => `<tr><td>"${esc(r.nyckelord)}"</td><td>→ ${katEtikett(katInfo(r.kat))}</td>
      <td class="n"><button class="liten" data-act="ta-bort" data-id="${r.id}" aria-label="Ta bort">✕</button></td></tr>`).join('')}</table></div>`;
};

function katFormular(k) {
  const ny = !k; k = k ? { ...k, typ: normTyp(k.typ, k.id) } : { namn: '', typ: 'rorlig', budget: 0, lankad: false };
  const typer = R === 'p' ? ['rorlig', 'fast', 'sparande'] : ['insattning', 'fast', 'rorlig', 'sparande'];
  return `<h2>${ny ? 'Ny kategori' : 'Ändra kategori'}<button class="stang" data-act="stang" aria-label="Stäng">×</button></h2>
  <form id="katform" data-id="${ny ? '' : k.id}">
    <label>Namn<input name="namn" required value="${esc(k.namn)}"></label>
    <div class="rad2"><label>Typ<select name="typ" id="kattyp">${typer.map(t => `<option value="${t}" ${k.typ === t ? 'selected' : ''}>${TYPER[t]}</option>`).join('')}</select></label>
    <label>Budget/mån<input name="budget" inputmode="decimal" value="${k.budget || ''}" placeholder="0"></label></div>
    ${R === 'g' ? `<label class="vaxel" id="lankval" ${k.typ === 'insattning' ? '' : 'hidden'}><input type="checkbox" name="lankad" ${k.lankad ? 'checked' : ''}>
      <span>${LANK} Länkad – kan väljas i era privata delar och blir då en insättning här</span></label>` : ''}
    <button class="knapp bred">Spara</button>
    ${ny ? '' : '<button type="button" class="knapp fara bred" data-act="ta-bort-kat">Ta bort</button>'}
  </form>`;
}

Vyer.installningar = async () => `<h1>Inställningar <small>${R === 'p' ? 'privat' : 'gemensamt'}</small></h1>
  <div class="kort"><form id="instform">
    <div class="rad2"><label>Lönedag (1–28)<input name="lonedag" type="number" inputmode="numeric" min="1" max="28" value="${lonedag()}"></label>
    <label>Sparmål/mån<input name="sparmal" inputmode="decimal" value="${sparmal()}"></label></div>
    <p class="dim liten-text">${R === 'p' ? 'Din budgetmånad går från din lönedag till dagen före nästa lön.' : 'Det gemensamma kontots månad – gäller båda telefonerna.'} Sätt 1 för kalendermånader.</p>
    <button class="knapp">Spara</button></form></div>
  <div class="kort"><h2>Säkerhetskopia</h2>
    <p class="dim liten-text">Exportera sparar <b>både</b> din privata och den gemensamma delen i en fil. Läser du in en fil från datorversionen hamnar den i ${R === 'p' ? 'den privata delen' : 'det gemensamma kontot'} (den del du står i nu).</p>
    <div class="rad2"><button class="knapp" data-act="exportera">Exportera</button>
    <label class="knapp sek filknapp">Läs in fil<input type="file" id="importfil" accept=".json,application/json" hidden></label></div></div>
  <div class="kort"><h2>Testa</h2>
    <button class="knapp sek bred" data-act="exempeldata" ${Store.alla('tx').length ? 'disabled' : ''}>Fyll ${R === 'p' ? 'privat' : 'gemensamt'} med exempeldata</button>
    <p class="dim liten-text">Bara när den här delen är tom.</p>
    <button class="knapp fara bred" data-act="rensa">Rensa all data på den här telefonen</button></div>`;

Vyer.profil = async () => {
  const pv = Store.meta.privat;
  return `<h1>Profil &amp; privat backup</h1>
  <div class="kort"><form id="profilform"><label>Ditt namn<input name="namn" required value="${esc(profilnamn())}" placeholder="Marcus"></label>
    <p class="dim liten-text">Visas vid dina länkade insättningar i det gemensamma kontot.</p><button class="knapp">Spara</button></form></div>
  <div class="kort"><h2>Krypterad backup</h2>
    ${pv ? `<p>Din privata del säkerhetskopieras krypterat. Bara din telefon har nyckeln – inte ens den andra telefonen i hushållet kan läsa den.</p>
      <table class="lista-tabell"><tr><td>Status</td><td class="n">${esc(Synk.status.p || 'Väntar')}</td></tr></table>
      <div class="notis varning"><b>Spara återställningskoden</b> (t.ex. i Lösenord/nyckelring eller som skärmdump). Utan den går den privata delen inte att få tillbaka om telefonen försvinner.</div>
      <div id="aterkod"><button class="knapp" data-act="visa-aterkod">Visa återställningskod</button></div>`
    : `<p class="dim liten-text">Ingen synkserver angiven i config.js – backup är avstängd.</p>`}</div>
  <div class="kort"><h2>Återställ på ny telefon</h2>
    <p class="dim liten-text">Klistra in återställningskoden för att hämta tillbaka din privata del. Det som redan finns privat på den här telefonen slås ihop med backupen.</p>
    <textarea id="aterfalt" rows="3" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="HBP1.…"></textarea>
    <button class="knapp sek" data-act="aterstall">Återställ</button></div>`;
};

// ---------------------------------------------------------------- hushåll & synk (vy)
Vyer.hushall = async () => {
  const h = Store.meta.hushall;
  if (!h) return `<h1>Hushåll &amp; synk</h1>
    <div class="kort"><p>Koppla ihop två telefoner så synkas det gemensamma kontot automatiskt. Datan krypteras i telefonen och kan bara läsas av era telefoner. Er privata del delas aldrig.</p>
    <p class="dim liten-text">Den ena skapar hushållet och visar QR-koden, den andra trycker på <b>Skanna QR-kod</b>.</p></div>
    <div class="kort"><h2>Skapa nytt hushåll</h2>
      <label>Synkserver<input id="synkurl" inputmode="url" autocapitalize="off" autocorrect="off" value="${esc(window.HB_CONFIG?.syncUrl || '')}" placeholder="https://hembudget-synk.namn.workers.dev"></label>
      <button class="knapp bred" data-act="skapa-hushall">Skapa hushåll</button></div>
    <div class="kort"><h2>Gå med i ett hushåll</h2>
      <button class="knapp bred" data-act="skanna">Skanna QR-kod</button>
      <div id="skannyta"></div>
      <label class="mt">…eller klistra in kopplingskoden<textarea id="kodfalt" rows="3" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="HB1.…"></textarea></label>
      <button class="knapp sek bred" data-act="ga-med">Gå med</button></div>`;
  return `<h1>Hushåll &amp; synk</h1>
    <div class="kort"><table class="lista-tabell">
      <tr><td>Status</td><td class="n">${esc(Synk.status.g || 'Väntar')}</td></tr>
      <tr><td>Senast synkad</td><td class="n">${Store.meta.senastSynk ? new Date(Store.meta.senastSynk).toLocaleString('sv-SE') : '–'}</td></tr>
      <tr><td>Synkserver</td><td class="n liten-text">${esc(h.url.replace(/^https?:\/\//, ''))}</td></tr></table>
      <button class="knapp bred" data-act="synka">Synka nu</button></div>
    <div class="kort"><h2>Bjud in en telefon</h2>
      <p class="dim liten-text">Den andra telefonen öppnar Hembudget → Gemensamt → Mer → Hushåll → <b>Skanna QR-kod</b>. Visa bara koden för den som ska se ert gemensamma konto.</p>
      <div id="inbjudan"><button class="knapp bred" data-act="visa-qr">Visa QR-kod</button></div></div>
    <div class="kort"><button class="knapp fara bred" data-act="lamna">Koppla bort den här telefonen</button>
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

/* Två kanaler: g = gemensamt hushåll (delas), p = privat backup (bara din nyckel). */
const KANALER = {
  g: { meta: 'hushall', seq: 'seq', prefix: 'HB1', tillhor: id => !id.startsWith('p:') },
  p: { meta: 'privat', seq: 'pseq', prefix: 'HBP1', tillhor: id => id.startsWith('p:') },
};
const Synk = {
  status: { g: '', p: '' }, klass: '', k: {}, kor: false, igen: false, timer: null,

  async init() {
    const url = window.HB_CONFIG?.syncUrl;
    if (!Store.meta.privat && url) {   // privat backup slås på automatiskt med en egen nyckel
      await Store.setMeta('privat', { id: b64u.enc(crypto.getRandomValues(new Uint8Array(16))), nyckel: b64u.enc(crypto.getRandomValues(new Uint8Array(32))), url });
      await Store._skriv([...Store.recs.values()].filter(r => r.id.startsWith('p:') && r.v !== V0).map(r => ({ ...r, dirty: 1 })));
    }
    for (const kn of ['g', 'p']) if (Store.meta[KANALER[kn].meta]) this.k[kn] = await Krypto.nycklar(Store.meta[KANALER[kn].meta].nyckel);
    this.visa();
    document.addEventListener('visibilitychange', () => { if (!document.hidden) this.nu(); });
    window.addEventListener('online', () => this.nu());
    setInterval(() => { if (!document.hidden) this.nu(); }, 60000);
    this.nu();
  },
  visa() {
    const el = $('#synkstatus');
    const kn = R === 'g' ? 'g' : 'p', aktiv = Store.meta[KANALER[kn].meta];
    el.className = aktiv ? this.klass : '';
    el.textContent = !aktiv ? (R === 'g' ? 'Ej delad' : '') : this.klass === 'ok' ? (R === 'g' ? 'Synkad' : 'Säkrad') : this.klass === 'fel' ? 'Offline' : 'Synkar…';
  },
  snart() { clearTimeout(this.timer); this.timer = setTimeout(() => this.nu(), 1500); },
  async nu() {
    if (this.kor) { this.igen = true; return; }
    const aktiva = ['g', 'p'].filter(kn => Store.meta[KANALER[kn].meta] && this.k[kn]);
    if (!aktiva.length) return;
    this.kor = true; let andrat = false, fel = false;
    this.klass = ''; this.visa();
    for (const kn of aktiva) {
      const h = Store.meta[KANALER[kn].meta];
      try {
        andrat = (await this.hamta(kn, h)) || andrat;
        await this.skicka(kn, h);
        andrat = (await this.hamta(kn, h)) || andrat;
        this.status[kn] = 'Synkad ' + new Date().toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' });
        if (kn === 'g') await Store.setMeta('senastSynk', Date.now());
      } catch (e) {
        console.warn('Synk', kn, e); fel = true;
        this.status[kn] = navigator.onLine ? 'Kunde inte nå servern (' + e.message + ')' : 'Offline – synkar när nätet är tillbaka';
      }
    }
    this.klass = fel ? 'fel' : 'ok'; this.visa();
    this.kor = false;
    if (andrat) rendera(true);
    if (this.igen) { this.igen = false; this.snart(); }
  },
  async anrop(h, k, vag, body) {
    const r = await fetch(h.url.replace(/\/$/, '') + '/api/' + h.id + vag, {
      method: body ? 'POST' : 'GET',
      headers: { 'Authorization': 'Bearer ' + k.tok, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined, cache: 'no-store',
    });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return r.json();
  },
  async skicka(kn, h) {
    const k = this.k[kn], kanal = KANALER[kn];
    const smutsiga = [...Store.recs.values()].filter(r => r.dirty && kanal.tillhor(r.id));
    for (let i = 0; i < smutsiga.length; i += 100) {
      const del = smutsiga.slice(i, i + 100);
      const items = await Promise.all(del.map(async r => ({
        id: await Krypto.idHash(k, r.id), v: r.v,
        blob: await Krypto.kryptera(k, { id: r.id, t: r.t, d: r.d, v: r.v, del: r.del }),
      })));
      await this.anrop(h, k, '/push', { items });
      await Store._skriv(del.filter(r => Store.recs.get(r.id)?.v === r.v).map(r => ({ ...Store.recs.get(r.id), dirty: 0 })));
    }
  },
  async hamta(kn, h) {
    const k = this.k[kn], kanal = KANALER[kn];
    let andrat = false, mer = true;
    while (mer) {
      const svar = await this.anrop(h, k, '/pull?since=' + (Store.meta[kanal.seq] || 0));
      const nya = [];
      for (const it of svar.items) {
        let r; try { r = await Krypto.dekryptera(k, it.blob); } catch { continue; }
        if (!r || typeof r.id !== 'string' || !kanal.tillhor(r.id)) continue;   // gemensamt kan aldrig skriva i privat
        const lokal = Store.recs.get(r.id);
        if (!lokal || r.v > lokal.v) nya.push({ id: r.id, t: r.t, d: r.d || {}, v: r.v, del: r.del ? 1 : 0, dirty: 0 });
      }
      if (nya.length) { await Store._skriv(nya); andrat = true; }
      if (svar.items.length) await Store.setMeta(kanal.seq, svar.items[svar.items.length - 1].seq);
      mer = svar.more;
    }
    return andrat;
  },
  async anslut(kn, h) {
    const k = await Krypto.nycklar(h.nyckel);
    await this.anrop(h, k, '/pull?since=0&limit=1');   // fel adress/nyckel upptäcks direkt
    this.k[kn] = k;
    await Store.setMeta(KANALER[kn].meta, h);
    await Store.setMeta(KANALER[kn].seq, 0);
    await Store._skriv([...Store.recs.values()].filter(r => r.v !== V0 && KANALER[kn].tillhor(r.id)).map(r => ({ ...r, dirty: 1 })));
    await this.nu();
  },
  kod(kn) { const h = Store.meta[KANALER[kn].meta]; return KANALER[kn].prefix + '.' + h.id + '.' + h.nyckel + '.' + b64u.enc(te.encode(h.url)); },
  tolka(kod, kn) {
    const m = String(kod).trim().match(/^(HBP?1)\.([A-Za-z0-9_-]{22})\.([A-Za-z0-9_-]{43})\.([A-Za-z0-9_-]+)$/);
    if (!m) throw new Error('Koden känns inte igen');
    if (m[1] !== KANALER[kn].prefix) throw new Error(kn === 'g' ? 'Det där är en privat återställningskod, inte en hushållskod' : 'Det där är en hushållskod, inte en återställningskod');
    const url = td.decode(b64u.dec(m[4]));
    if (!/^https?:\/\//.test(url)) throw new Error('Felaktig serveradress i koden');
    return { id: m[2], nyckel: m[3], url };
  },
};

// ---------------------------------------------------------------- QR
function visaQR(el, text, knapp) {
  const qr = qrcode(0, 'M'); qr.addData(text); qr.make();
  el.innerHTML = `<div id="qr">${qr.createSvgTag({ cellSize: 6, margin: 2, scalable: true })}</div>
    <p class="dim liten-text">Går det inte att skanna? Kopiera koden och skicka den via Meddelanden. Klistra sedan in den i appen, inte i Safari.</p>
    <div class="kod">${esc(text)}</div>
    <div class="rad2"><button class="knapp sek" data-act="kopiera" data-kod="${esc(text)}">Kopiera kod</button><button class="knapp sek" data-act="dolj">Dölj</button></div>`;
}
let skanStream = null;
function laddaJsQR() {
  if (window.jsQR) return Promise.resolve();
  return new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'jsQR.js'; s.onload = res; s.onerror = rej; document.head.appendChild(s); });
}
async function startaSkanner() {
  const yta = $('#skannyta');
  try {
    await laddaJsQR();
    skanStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
  } catch (e) {
    yta.innerHTML = `<p class="neg liten-text">Kameran kunde inte startas (${esc(e.message || e.name)}). Tillåt kamera för appen, eller klistra in koden nedan.</p>`;
    return;
  }
  yta.innerHTML = `<video id="skanner" playsinline muted autoplay></video><button class="knapp sek bred" data-act="stoppa-skanner">Avbryt</button>`;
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
    const h = Synk.tolka(kod, 'g');
    toast('Ansluter…');
    await Synk.anslut('g', h);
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
    importForslag.push({ datum: d, text: t, belopp: -b, kat: regel ? regel.kat : P() + 'kat:ovrigt', valj: b < 0 });
  }
  $('#importlista').innerHTML = `<form id="importform" class="kort"><h2>${importForslag.length} rader – kontrollera och spara</h2><table class="lista-tabell">
    ${importForslag.map((f, i) => `<tr><td class="kryss"><input type="checkbox" name="v${i}" ${f.valj ? 'checked' : ''}></td>
      <td><div class="liten-text">${f.datum} · ${esc(f.text)}</div><select name="k${i}" class="kompakt">${katOptions(f.kat)}</select></td>
      <td class="n">${kr(f.belopp)}</td></tr>`).join('')}</table>
    <button class="knapp bred">Spara markerade</button></form>`;
}

// ---------------------------------------------------------------- säkerhetskopia & exempeldata
async function exportera() {
  const data = { format: 'hembudget', version: 2, exporterad: new Date().toISOString(),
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
    const blandad = data.records.some(r => String(r.id).startsWith('p:'));
    const tillRum = id => (blandad || !id || R === 'g' || String(id).startsWith('p:')) ? id : 'p:' + id;
    const recs = data.records.filter(r => r.id && r.t).map(r => {
      const d = { ...(r.d || {}) };
      if (!blandad && R === 'p') { if (d.kat) d.kat = tillRum(d.kat); if (d.fast) d.fast = tillRum(d.fast); if (d.typ === 'utgift') d.typ = 'rorlig'; }
      let id = tillRum(String(r.id));
      if (!blandad && R === 'p' && id.startsWith('p:tx:f:fast:')) id = 'p:tx:f:p:fast:' + id.slice(12);   // fasta bokningar följer med
      return { id, t: r.t, d, v: Store.nyV(), del: r.del ? 1 : 0, dirty: 1 };
    });
    await Store.putMany(recs);
    toast(`${recs.length} poster inlästa.`); location.hash = '#/oversikt';
  } catch (e) { toast('Kunde inte läsa filen: ' + e.message); }
}
async function exempeldata() {
  const rnd = mulberry(R === 'p' ? 42 : 7), recs = [], P0 = P();
  const put = (id, t, d) => recs.push(Store.ny(P0 + id, t, d));
  const ar = new Date().getFullYear();
  const tx = (datum, belopp, kat, text) => put('tx:' + uuid(), 'tx', { datum, belopp, kat: P0 + 'kat:' + kat, text, fast: null });
  const fast = (namn, belopp, dragdag, intervall, startmanad, kat) => put('fast:' + uuid(), 'fast', { namn, belopp, dragdag, intervall, startmanad, kat: kat.startsWith('!') ? kat.slice(1) : P0 + 'kat:' + kat, aktiv: true, fran: `${ar - 1}-12-01` });
  const budget = R === 'p' ? { mat: 1500, 'bransle-transport': 1500, 'nöje': 1200, noje: 1200, klader: 600, 'lakemedel-halsa': 300, 'resa-semester': 1000, ovrigt: 500, abonnemang: 800 }
    : { boende: 10600, mat: 5500, transport: 800, forsakringar: 600, abonnemang: 900, 'noje-restaurang': 1200, ovrigt: 800 };
  for (const k of Store.alla('kat')) { const b = budget[k.id.replace(P0 + 'kat:', '')]; if (b) put(k.id.replace(P0, ''), 'kat', { namn: k.namn, typ: normTyp(k.typ, k.id), budget: b, lankad: !!k.lankad }); }
  const d = parseDatum(periodIntervall(`${ar}-01`)[0]), slut = idag();
  if (R === 'p') {
    put('plan:' + uuid(), 'plan', { belopp: 32000, fran: `${ar - 1}-12-01` });
    put(`avvik:${ar}-03`, 'avvik', { period: `${ar}-03`, belopp: 28400, kommentar: 'Sjuk 3 dagar' });
    put(`avvik:${ar}-07`, 'avvik', { period: `${ar}-07`, belopp: 24500, kommentar: 'Tjänstledig 1 vecka' });
    fast('Till hushållskassan', 13000, 25, 'manad', 1, '!kat:hushallskassan');
    fast('Mobil', 299, 27, 'manad', 1, 'abonnemang'); fast('Gym', 399, 1, 'manad', 1, 'abonnemang');
    fast('Månadssparande', 3000, 25, 'manad', 1, 'sparkonto');
    [['Circle K', 'bransle-transport'], ['Apotek', 'lakemedel-halsa'], ['SJ', 'resa-semester']].forEach(([n, k]) => put('regel:' + uuid(), 'regel', { nyckelord: n, kat: P0 + 'kat:' + k }));
    for (; iso(d) <= slut; d.setDate(d.getDate() + 1)) {
      const s = iso(d), wd = d.getDay();
      if (wd === 3 && rnd() < 0.7) tx(s, 80 + Math.floor(rnd() * 200), 'mat', 'Lunch');
      if (wd === 6 && rnd() < 0.5) tx(s, 200 + Math.floor(rnd() * 600), 'noje', ['Bio', 'Pub', 'Konsert'][Math.floor(rnd() * 3)]);
      if (d.getDate() === 5 || d.getDate() === 19) tx(s, 550 + Math.floor(rnd() * 250), 'bransle-transport', 'Circle K');
      if (d.getDate() === 12 && rnd() < 0.5) tx(s, 150 + Math.floor(rnd() * 1050), 'klader', 'Kläder');
      if (d.getDate() === 9 && rnd() < 0.3) tx(s, 90 + Math.floor(rnd() * 300), 'lakemedel-halsa', 'Apotek');
    }
    [[`${ar}-06-20`, 4200, 'resa-semester', 'Sommarresa'], [`${ar}-10-10`, 2800, 'klader', 'Vinterjacka']].forEach(([dt, b, k, t]) => { if (dt <= slut) tx(dt, b, k, t); });
  } else {
    put('plan:' + uuid(), 'plan', { belopp: 13000, fran: `${ar - 1}-12-01`, vem: profilnamn() });
    put('plan:' + uuid(), 'plan', { belopp: 13000, fran: `${ar - 1}-12-01`, vem: 'Partner' });
    fast('Hyra', 9200, 28, 'manad', 1, 'boende'); fast('El', 900, 30, 'manad', 1, 'boende');
    fast('Bredband', 449, 27, 'manad', 1, 'abonnemang'); fast('Streaming', 149, 3, 'manad', 1, 'abonnemang');
    fast('Hemförsäkring', 1050, 1, 'kvartal', 1, 'forsakringar'); fast('Buffert årskostnader', 1500, 25, 'manad', 1, 'buffert-arskostnader');
    [['ICA', 'mat'], ['Willys', 'mat'], ['Coop', 'mat']].forEach(([n, k]) => put('regel:' + uuid(), 'regel', { nyckelord: n, kat: 'kat:' + k }));
    for (; iso(d) <= slut; d.setDate(d.getDate() + 1)) {
      const s = iso(d), wd = d.getDay();
      if (wd === 2 || wd === 5) tx(s, 450 + Math.floor(rnd() * 500), 'mat', ['ICA Maxi', 'Willys', 'Coop'][Math.floor(rnd() * 3)]);
      if (d.getDate() === 25) tx(s, 13000, 'hushallskassan', 'Insättning Partner');
      if (wd === 6 && rnd() < 0.3) tx(s, 300 + Math.floor(rnd() * 600), 'noje-restaurang', 'Restaurang');
    }
    [[`${ar}-04-18`, 6490, 'ovrigt', 'Diskmaskin']].forEach(([dt, b, k, t]) => { if (dt <= slut) tx(dt, b, k, t); });
  }
  await Store.putMany(recs);
  for (const r of ['p', 'g']) { const nu = aktuellPeriod(r); for (let i = 12; i >= 0; i--) await bokforFasta(flytta(nu, -i), r); }
}
function mulberry(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

// ---------------------------------------------------------------- ark (bottom sheet)
function oppnaArk(html) { $('#ark-innehall').innerHTML = html; $('#ark').hidden = false; document.body.classList.add('ark-oppet'); const f = $('#ark-innehall input:not([type=checkbox])'); if (f) setTimeout(() => f.focus(), 60); }
function stangArk() { $('#ark').hidden = true; $('#ark-innehall').innerHTML = ''; document.body.classList.remove('ark-oppet'); }

// ---------------------------------------------------------------- router
let renderar = false, renderaIgen = false;
async function rendera(tyst) {
  if (renderar) { renderaIgen = true; return; }
  renderar = true;
  try {
    const [, vy = 'oversikt', arg] = (location.hash || '#/oversikt').split('/');
    if (vy === 'hushall' && R !== 'g') vaxlaRum('g', false);
    if (vy === 'profil' && R !== 'p') vaxlaRum('p', false);
    const fn = Vyer[vy] || Vyer.oversikt;
    const scroll = window.scrollY;
    if (vy !== 'hushall') stoppaSkanner();
    donutData = {};
    $('#vy').innerHTML = await fn(arg);
    if (tyst) window.scrollTo(0, scroll);
    const flik = { inkomst: 'mer', kategorier: 'mer', hushall: 'mer', installningar: 'mer', profil: 'mer', import: 'utgifter' }[vy] || vy;
    document.querySelectorAll('#flikar a').forEach(a => a.classList.toggle('aktiv', a.dataset.flik === flik));
    $('#fab').hidden = !['oversikt', 'utgifter'].includes(vy);
  } finally {
    renderar = false;
    if (renderaIgen) { renderaIgen = false; rendera(true); }
  }
}
function vaxlaRum(r, rita = true) {
  R = r; Store.setMeta('rum', r);
  document.body.dataset.rum = r;
  document.querySelectorAll('#rumval button').forEach(b => b.classList.toggle('aktiv', b.dataset.rum === r));
  Synk.visa();
  if (rita) rendera();
}
window.addEventListener('hashchange', () => { stangArk(); window.scrollTo(0, 0); rendera(); });

// ---------------------------------------------------------------- händelser
document.addEventListener('click', async e => {
  const el = e.target.closest('[data-act],[data-p],[data-rapport],[data-tx],[data-fast],[data-kat],[data-rum],[data-seg],[data-stapel]');
  if (!el) { if (e.target.id === 'ark') stangArk(); return; }
  if (el.dataset.rum) { if (el.dataset.rum !== R) { vaxlaRum(el.dataset.rum, false); const vy = (location.hash.split('/')[1] || 'oversikt'); if (['hushall', 'profil'].includes(vy)) location.hash = '#/mer'; else rendera(); } return; }
  if (el.dataset.seg !== undefined) return visaSegment(el.dataset.donut, Number(el.dataset.seg));
  if (el.dataset.stapel !== undefined) return visaStapel(Number(el.dataset.stapel));
  if (el.dataset.p) { vyPeriod[R] = el.dataset.p; return rendera(); }
  if (el.dataset.rapport !== undefined) { if (el.dataset.rapport) location.hash = '#/rapport/' + el.dataset.rapport; return; }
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
      if (Store.alla('tx').some(t => t.kat === id) || Store.alla('fast').some(f => f.kat === id) || Store.alla('tx', 'p').some(t => t.kat === id)) { toast('Kategorin används och kan inte tas bort.'); return; }
      await Store.tabort(id); stangArk(); return rendera(true);
    }
    case 'vaxla-fast': { const f = Store.get(aktivForm.dataset.id); const { id, ...d } = f; d.aktiv = !d.aktiv; await Store.spara('fast', id, d); stangArk(); return rendera(true); }
    case 'exportera': return exportera();
    case 'exempeldata': await exempeldata(); toast('Exempeldata inlagd'); location.hash = '#/oversikt'; return;
    case 'rensa':
      if (!confirm('Radera ALL budgetdata (privat och gemensam) på den här telefonen?')) return;
      indexedDB.deleteDatabase('hembudget'); setTimeout(() => location.reload(), 300); return;
    case 'skapa-hushall': {
      const url = $('#synkurl').value.trim();
      if (!/^(https:\/\/.+|http:\/\/(localhost|127\.0\.0\.1)(:\d+)?)/.test(url)) { toast('Ange adressen till synkservern (börjar med https://)'); return; }
      const h = { id: b64u.enc(crypto.getRandomValues(new Uint8Array(16))), nyckel: b64u.enc(crypto.getRandomValues(new Uint8Array(32))), url };
      try { toast('Skapar hushåll…'); await Synk.anslut('g', h); toast('Hushållet är skapat!'); rendera(); } catch (err) { toast('Kunde inte nå synkservern: ' + err.message); }
      return;
    }
    case 'skanna': return startaSkanner();
    case 'stoppa-skanner': return stoppaSkanner();
    case 'ga-med': return gaMed($('#kodfalt').value);
    case 'visa-qr': return visaQR($('#inbjudan'), Synk.kod('g'));
    case 'visa-aterkod': return visaQR($('#aterkod'), Synk.kod('p'));
    case 'dolj': return rendera(true);
    case 'kopiera': try { await navigator.clipboard.writeText(el.dataset.kod); toast('Koden är kopierad'); } catch { toast('Markera koden och kopiera manuellt'); } return;
    case 'synka': await Synk.nu(); toast(Synk.status.g || 'Klart'); return rendera(true);
    case 'aterstall': try {
      const h = Synk.tolka($('#aterfalt').value, 'p'); toast('Återställer…');
      await Synk.anslut('p', h); toast('Din privata del är återställd'); location.hash = '#/oversikt';
    } catch (err) { toast('Kunde inte återställa: ' + err.message); } return;
    case 'lamna':
      if (!confirm('Koppla bort telefonen från hushållet?')) return;
      await Store.delMeta('hushall'); await Store.delMeta('seq'); delete Synk.k.g; Synk.visa(); return rendera();
  }
});

document.addEventListener('submit', async e => {
  e.preventDefault();
  const f = e.target, v = Object.fromEntries(new FormData(f));
  try {
    switch (f.id) {
      case 'txform': {
        const id = f.dataset.id || P() + 'tx:' + uuid(), gammal = Store.get(id);
        await Store.spara('tx', id, { datum: v.datum, belopp: parseBelopp(v.belopp), kat: v.kat, text: v.text.trim(), fast: gammal ? gammal.fast : null });
        stangArk(); toast(arLank(v.kat) && R === 'p' ? 'Sparad – insättning skickad till gemensamt' : 'Sparad'); vyPeriod[R] = periodFor(v.datum); break;
      }
      case 'fastform': {
        const id = f.dataset.id || P() + 'fast:' + uuid(), gammal = Store.get(id);
        await Store.spara('fast', id, { namn: v.namn.trim(), belopp: parseBelopp(v.belopp), dragdag: Math.max(1, Math.min(31, Number(v.dragdag))),
          intervall: v.intervall, startmanad: Number(v.startmanad), kat: v.kat, aktiv: gammal ? gammal.aktiv : true,
          fran: gammal ? (gammal.fran || null) : periodIntervall(aktuellPeriod())[0] });
        stangArk(); toast('Sparad – gäller kommande månader'); break;
      }
      case 'katform': {
        const id = f.dataset.id || P() + 'kat:' + uuid();
        await Store.spara('kat', id, { namn: v.namn.trim(), typ: v.typ, budget: v.budget ? parseBelopp(v.budget) : 0, lankad: R === 'g' && v.typ === 'insattning' && !!v.lankad });
        stangArk(); break;
      }
      case 'planform': await Store.spara('plan', P() + 'plan:' + uuid(), { belopp: parseBelopp(v.belopp), fran: v.fran, ...(R === 'g' ? { vem: v.vem.trim() } : {}) }); toast('Sparad'); break;
      case 'avvikform': await Store.spara('avvik', 'p:avvik:' + v.period, { period: v.period, belopp: parseBelopp(v.belopp), kommentar: v.kommentar.trim() }); toast('Sparad'); break;
      case 'regelform': await Store.spara('regel', P() + 'regel:' + uuid(), { nyckelord: v.nyckelord.trim(), kat: v.kat }); break;
      case 'profilform': await Store.spara('inst', 'p:inst:namn', { varde: v.namn.trim() }); toast('Sparat'); break;
      case 'instform':
        await Store.spara('inst', P() + 'inst:lonedag', { varde: Math.max(1, Math.min(28, Number(v.lonedag) || 25)) });
        await Store.spara('inst', P() + 'inst:sparmal', { varde: parseBelopp(v.sparmal || '0') }); vyPeriod[R] = null; toast('Sparat'); break;
      case 'importform': {
        const nya = importForslag.map((x, i) => v['v' + i] ? Store.ny(P() + 'tx:' + uuid(), 'tx', { datum: x.datum, belopp: x.belopp, kat: v['k' + i], text: x.text, fast: null }) : null).filter(Boolean);
        await Store.putMany(nya); toast(`${nya.length} poster importerade`); location.hash = '#/utgifter'; return;
      }
    }
    rendera(true);
  } catch (err) { toast(err.message === 'Ogiltigt belopp' ? 'Kontrollera beloppet' : 'Fel: ' + err.message); }
});

document.addEventListener('change', e => {
  if (e.target.id === 'csvfil' && e.target.files[0]) importeraCSV(e.target.files[0]);
  if (e.target.id === 'importfil' && e.target.files[0]) lasInBackup(e.target.files[0]);
  if (e.target.id === 'txkat') { const i = $('#lank-info'); if (i) i.hidden = !(R === 'p' && arLank(e.target.value)); }
  if (e.target.id === 'kattyp') { const l = $('#lankval'); if (l) l.hidden = e.target.value !== 'insattning'; }
});
document.addEventListener('input', e => {
  if (e.target.id === 'antal') { antalManader = Number(e.target.value); $('#antal-text').innerHTML = antalText(valdPeriod()); $('#summerat-inner').innerHTML = summeratInnehall(valdPeriod()); }
});
$('#fab').addEventListener('click', () => oppnaArk(txFormular()));

// ---------------------------------------------------------------- uppdateringar (service worker)
function initUppdateringar() {
  if (!('serviceWorker' in navigator)) return;
  let uppdaterar = false, laddar = false;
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
    $('#uppdatera-knapp').addEventListener('click', () => { uppdaterar = true; if (reg.waiting) reg.waiting.postMessage('skipWaiting'); else location.reload(); });
  }).catch(e => console.warn('SW', e));
  // ladda om bara när användaren själv valt att uppdatera (inte vid första installationen)
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (uppdaterar && !laddar) { laddar = true; location.reload(); } });
}

// ---------------------------------------------------------------- start
(async () => {
  try {
    await Store.open();
    vaxlaRum(Store.meta.rum || 'p', false);
    // bokför fasta poster ett år bakåt i båda delarna, så att länkade överföringar alltid finns i gemensamt
    for (const r of ['p', 'g']) { const nu = aktuellPeriod(r); for (let i = 12; i >= 0; i--) await bokforFasta(flytta(nu, -i), r); }
    await rendera();
    await Synk.init();
    initUppdateringar();
  } catch (e) {
    $('#vy').innerHTML = `<div class="notis varning">Appen kunde inte starta: ${esc(e.message)}</div>`;
    console.error(e);
  }
})();
