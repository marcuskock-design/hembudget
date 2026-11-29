/* Hembudget 4 – offline-först budgetapp med en privat del (krypterad backup) och en
   gemensam del (krypterad synk mellan telefoner), notiser och gemensamma potter. */
'use strict';

const APP_VERSION = '4.2.0';            // ändra även VERSION i sw.js vid ny release
const MANADER = ['', 'Januari', 'Februari', 'Mars', 'April', 'Maj', 'Juni', 'Juli',
  'Augusti', 'September', 'Oktober', 'November', 'December'];
const MAN_KORT = ['', 'jan', 'feb', 'mar', 'apr', 'maj', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];
const TYPER = { insattning: 'Insättning', fast: 'Fast utgift', rorlig: 'Rörlig utgift', sparande: 'Sparande', pott: 'Gemensam pott', inkomst: 'Övrig inkomst' };
const STANDARD = {
  g: [['Boende', 'fast'], ['Mat', 'rorlig'], ['Transport', 'rorlig'], ['Försäkringar', 'fast'], ['Abonnemang', 'fast'],
    ['Nöje & restaurang', 'rorlig'], ['Kläder', 'rorlig'], ['Hälsa', 'rorlig'], ['Övrigt', 'rorlig'],
    ['Sparande', 'sparande'], ['Buffert årskostnader', 'sparande'], ['Hushållskassan', 'insattning', true],
    ['Gemensamt sparande', 'pott'], ['Gemensam semester', 'pott']],
  p: [['Mat', 'rorlig'], ['Bränsle & transport', 'rorlig'], ['Läkemedel & hälsa', 'rorlig'], ['Resa & semester', 'rorlig'],
    ['Nöje', 'rorlig'], ['Kläder', 'rorlig'], ['Abonnemang', 'fast'], ['Övrigt', 'rorlig'], ['Sparkonto', 'sparande'],
    ['Barnbidrag', 'inkomst'], ['Försäljning', 'inkomst'], ['Återbetalning & Swish', 'inkomst'], ['Övrig inkomst', 'inkomst']],
  x: [['Insättning', 'insattning'], ['Fasta kostnader', 'fast'], ['Mat', 'rorlig'], ['Övrigt', 'rorlig'], ['Sparande', 'sparande']],
};
const V0 = '0000000000000-0';
// validerad palett (dataviz), fast ordning – egna steg för mörkt läge
const PALETT = { ljus: ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2'],
  mork: ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef'] };
const arMorkt = () => document.documentElement.dataset.tema === 'mork';
const farg = i => (arMorkt() ? PALETT.mork : PALETT.ljus)[i];
const neutral = () => arMorkt() ? '#334155' : '#e5e7eb';
const ovrigtFarg = () => arMorkt() ? '#64748b' : '#9ca3af';
const LANK = '<svg class="lank" viewBox="0 0 24 24" aria-label="länkad"><path d="M10 13a5 5 0 0 0 7.07 0l3-3a5 5 0 0 0-7.07-7.07l-1.5 1.5M14 11a5 5 0 0 0-7.07 0l-3 3a5 5 0 0 0 7.07 7.07l1.5-1.5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const POTT = '<span class="pott-tag"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7.07 0l3-3a5 5 0 0 0-7.07-7.07l-1.5 1.5M14 11a5 5 0 0 0-7.07 0l-3 3a5 5 0 0 0 7.07 7.07l1.5-1.5" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>pott</span>';
const KLOCKA = '<svg class="ikon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 7v5l3 2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
const KLOCKA_NOTIS = '<svg class="ikon" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 21h4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';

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

// ---------------------------------------------------------------- rum (konton): privat 'p', gemensamt 'g' och egna konton
/* Prefix i id: privat 'p:', gemensamt '', eget delat konto 'x<rid>:', eget privat konto 'p:x<rid>:'.
   Egna konton registreras privat som 'p:rum:<rid>' {namn, delad}. */
let R = 'p';
const RID = /^(p:)?x([a-z0-9]{6}):/;
const rumAv = id => { const m = id.match(RID); return m ? m[2] : id.startsWith('p:') ? 'p' : 'g'; };
const egnaRum = () => { const out = []; for (const x of Store.recs.values()) if (x.t === 'rum' && !x.del && x.id.startsWith('p:rum:') && x.id !== 'p:rum:g') out.push({ id: x.id.slice(6), ...x.d }); return out.sort((a, b) => (a.skapad || 0) - (b.skapad || 0)); };
const rumInfo = r => r === 'p' ? { id: 'p', delad: false, typ: 'privat' } : r === 'g' ? { id: 'g', delad: true, typ: 'delat' } : (egnaRum().find(x => x.id === r) || { id: r, delad: false });
const P = (r = R) => r === 'p' ? 'p:' : r === 'g' ? '' : (rumInfo(r).delad ? `x${r}:` : `p:x${r}:`);
const arDelat = (r = R) => r === 'g' || (r !== 'p' && !!rumInfo(r).delad);
const rumNamn = r => {
  if (r === 'p') return 'Privat';
  if (r === 'g') { const x = Store.get('inst:kontonamn'); return (x && x.varde) || 'Gemensamt'; }
  const x = Store.get(P(r) + 'inst:kontonamn'); return (x && x.varde) || rumInfo(r).namn || 'Konto';
};
const harG = () => !!Store.get('p:rum:g');            // det ursprungliga gemensamma kontot (bara för de som redan använder det)
const allaRum = () => ['p', ...(harG() ? ['g'] : []), ...egnaRum().map(x => x.id)];
const deladeRum = () => allaRum().filter(arDelat);
const STD_TYP = {}; for (const r of ['g', 'p']) for (const [namn, typ] of STANDARD[r]) STD_TYP[(r === 'p' ? 'p:' : '') + 'kat:' + slug(namn)] = typ;
/** Version 1 hade bara 'utgift' – standardkategorier får sin nya typ, övriga blir rörliga. */
const normTyp = (t, id) => t === 'utgift' ? (STD_TYP[id] || 'rorlig') : (t || 'rorlig');
function standardKategorier(r) {
  const lista = r === 'p' ? STANDARD.p : arDelat(r) ? STANDARD.g : STANDARD.x;
  return lista.map(([namn, typ, lankad]) => ({ id: P(r) + 'kat:' + slug(namn), t: 'kat', d: { namn, typ, budget: 0, lankad: !!lankad }, v: V0, del: 0, dirty: 0 }));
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
    await this.standard();
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  },
  /** Standardkategorier för alla konton. Aldrig ändrade (v = V0) får alltid senaste standardvärden. */
  async standard() {
    const std = allaRum().flatMap(standardKategorier).filter(x => { const f = this.recs.get(x.id); return !f || f.v === V0; });
    await this._skriv(std);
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
    Synk.snart(); Notiser.snart();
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
/** Gemensam kategori som kan väljas privat: länkad insättning eller pott. */
const arLank = kat => {
  const r = kat ? rumAv(kat) : 'p'; const k = r !== 'p' && arDelat(r) && allaRum().includes(r) ? Store.get(kat) : null; if (!k) return false;
  const t = normTyp(k.typ, k.id); return (t === 'insattning' && !!k.lankad) || t === 'pott';
};
const arPott = kat => arLank(kat) && normTyp(Store.get(kat).typ, kat) === 'pott';
/** Inkomst ur kontots perspektiv: övrig inkomst eller insättning (länkade insättningar är utgifter från privat). */
const arIntakt = k => k.typ === 'inkomst' || (k.typ === 'insattning' && R !== 'p');
function speglingar(recs) {
  const ut = [];
  for (const r of recs) {
    if (!r.id.startsWith('p:tx:')) continue;
    const suffix = r.id.slice(5), mal = !r.del && arLank(r.d.kat) ? rumAv(r.d.kat) : null;
    for (const rr of deladeRum()) {
      const mid = P(rr) + 'tx:lank:' + suffix, finns = Store.recs.get(mid);
      if (rr === mal) ut.push(Store.ny(mid, 'tx', { datum: r.d.datum, belopp: r.d.belopp, kat: r.d.kat, text: r.d.text || (arPott(r.d.kat) ? 'Till potten' : 'Insättning'),
        fran: profilnamn(), franDev: Store.dev, lank: true, fast: null }));
      else if (finns && !finns.del) ut.push({ ...finns, d: {}, v: Store.nyV(), del: 1, dirty: 1 });
    }
  }
  return ut;
}
/** Hushållets medlemmar (registreras när man anger namn eller går med). */
function medlemmar(r = R) {
  if (r === 'p') r = deladeRum()[0] || 'p';
  const m = Store.alla('medlem', r).filter(x => x.namn);
  if (!m.some(x => x.dev === Store.dev)) m.push({ id: P(r) + 'medlem:' + Store.dev, dev: Store.dev, namn: profilnamn() });
  return m.sort((a, b) => (a.dev === Store.dev ? -1 : b.dev === Store.dev ? 1 : a.namn.localeCompare(b.namn, 'sv')));
}
async function registreraMedlem() {
  if (!!!Store.get('p:inst:namn')) return;
  for (const r of allaRum().filter(arDelat)) {
    if (!Store.meta[kanalMeta(r)]) continue;
    const id = P(r) + 'medlem:' + Store.dev, m = Store.get(id), namn = profilnamn();
    // pushDev + deltok gör att andra medlemmar kan schemalägga notiser åt den här telefonen (krypterat i kontot)
    const push = Store.meta.push && Notiser.paslagen() ? { pushDev: Store.meta.push.dev, deltok: Store.meta.push.deltok || null } : { pushDev: null, deltok: null };
    if (!m || m.namn !== namn || (m.pushDev || null) !== push.pushDev || (m.deltok || null) !== push.deltok) await Store.spara('medlem', id, { namn, dev: Store.dev, ...push });
  }
}
const planKat = (x, r = 'g') => x.kat || (r === 'g' ? 'kat:hushallskassan' : P(r) + 'kat:insattning');
const planForMig = kat => Store.alla('plan', rumAv(kat)).filter(x => planKat(x) === kat && (x.vem === Store.dev || x.vem === profilnamn())).reduce((a, x) => a + x.belopp, 0);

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
const manDiff = (a, b) => (Number(b.slice(0, 4)) - Number(a.slice(0, 4))) * 12 + Number(b.slice(5)) - Number(a.slice(5));
function periodNamn(p, r = R) {
  const [y, m] = p.split('-').map(Number);
  if (lonedag(r) === 1) return `${MANADER[m]} ${y}`;
  const [s, e] = periodIntervall(p, r).map(parseDatum);
  return `${MANADER[m]} ${y}<small>${s.getDate()}/${s.getMonth() + 1} – ${e.getDate()}/${e.getMonth() + 1}</small>`;
}
const aktuellPeriod = (r = R) => periodFor(new Date(), r);
const datumText = d => { const x = parseDatum(d); return `${x.getDate()} ${MAN_KORT[x.getMonth() + 1]}`; };

/** Gäller serien (återkommande utgift) den här perioden? */
function serieGaller(f, p, r) {
  if (!f.aktiv) return false;
  if (f.fran) {
    const idx = manDiff(periodFor(f.fran, r), p);
    if (idx < 0 || (f.antal && idx >= f.antal)) return false;
  }
  const m = Number(p.slice(5));
  if (f.intervall === 'kvartal') return ((m - f.startmanad) % 3 + 3) % 3 === 0;
  if (f.intervall === 'ar') return m === Number(f.startmanad);
  return true;
}
const slutPeriod = (f, r) => f.antal && f.fran ? flytta(periodFor(f.fran, r), f.antal - 1) : null;
function dragdatum(f, p, r) {
  const s = parseDatum(periodIntervall(p, r)[0]);
  let y = s.getFullYear(), m = s.getMonth() + 1;
  if (f.dragdag === 'sista') return `${y}-${pad(m)}-${pad(dagarIManad(y, m))}`;   // sista dagen i månaden
  if (Number(f.dragdag) < lonedag(r)) { m++; if (m > 12) { m = 1; y++; } }
  return `${y}-${pad(m)}-${pad(Math.min(Number(f.dragdag), dagarIManad(y, m)))}`;
}
const dagText = f => f.dragdag === 'sista' ? 'sista dagen' : `den ${f.dragdag}:e`;
const manadskostnad = f => f.belopp / ({ manad: 1, kvartal: 3, ar: 12 }[f.intervall] || 1);
function upprepText(f) {
  if (f.intervall === 'kvartal') return 'varje kvartal';
  if (f.intervall === 'ar') return 'varje år i ' + MAN_KORT[f.startmanad];
  if (!f.antal) return 'varje månad';
  const kvar = f.antal - Math.max(0, manDiff(periodFor(f.fran, rumAv(f.id)), aktuellPeriod(rumAv(f.id))) + 1);
  return `${f.antal} mån · ${kvar > 0 ? kvar + ' kvar efter denna' : kvar === 0 ? 'sista månaden' : 'avslutad'}`;
}

async function bokforFasta(p, r) {
  if (periodIntervall(p, r)[0] > idag()) return;
  const nya = [];
  for (const f of Store.alla('fast', r)) {
    if (!serieGaller(f, p, r)) continue;
    const id = `${P(r)}tx:f:${f.id}:${p}`;           // samma id på alla telefoner => inga dubbletter
    if (Store.recs.has(id)) continue;
    nya.push(Store.ny(id, 'tx', { datum: dragdatum(f, p, r), belopp: f.belopp, kat: f.kat, text: f.namn, fast: f.id }));
  }
  if (nya.length) await Store.putMany(nya);
}
/** Bokför fasta poster i båda rummen (privata fasta överföringar skapar insättningar i gemensamt). */
async function bokforAlla(p, r = R) {
  const [s, e] = periodIntervall(p, r);
  for (const rr of allaRum()) for (const x of new Set([periodFor(s, rr), periodFor(e, rr)])) await bokforFasta(x, rr);
}
function planeradInkomst(p, r = R) {
  if (r !== 'p') return Store.alla('plan', r).filter(x => katInfo(planKat(x, r)).typ === 'insattning').reduce((a, x) => a + x.belopp, 0);
  const [start] = periodIntervall(p, r);
  const planer = Store.alla('plan', r).filter(x => x.fran <= start).sort((a, b) => a.fran < b.fran ? 1 : -1);
  return planer.length ? planer[0].belopp : 0;
}
function transaktioner(p, r = R) {
  const [s, e] = periodIntervall(p, r);
  const lista = Store.alla('tx', r).filter(t => t.datum >= s && t.datum <= e);
  if (s > idag()) {   // framtida månad: visa återkommande utgifter som prognos
    for (const f of Store.alla('fast', r)) if (serieGaller(f, p, r) && !lista.some(t => t.fast === f.id))
      lista.push({ id: 'prognos:' + f.id + ':' + p, datum: dragdatum(f, p, r), belopp: f.belopp, kat: f.kat, text: f.namn, fast: f.id, prognos: true });
  }
  return lista;
}
function katInfo(id) {
  const k = Store.get(id);
  if (!k) return { id, namn: '(borttagen)', typ: 'rorlig', budget: 0 };
  return { ...k, typ: normTyp(k.typ, k.id), lank: arLank(id) };
}
/** Alla nyckeltal för en eller flera perioder (antal = hur många månader bakåt som summeras).
    Privat: överföringar till gemensamt och potter räknas som utgift. Gemensamt: potter räknas inte alls. */
function sammanstall(p, r = R, antal = 1) {
  const perioder = Array.from({ length: antal }, (_, i) => flytta(p, -i));
  const tx = perioder.flatMap(x => transaktioner(x, r));
  const summa = {}; tx.forEach(t => summa[t.kat] = (summa[t.kat] || 0) + t.belopp);
  const g = { insattning: 0, fast: 0, rorlig: 0, sparande: 0, gemensamt: 0, pott: 0, inkomst: 0 };
  for (const [kat, v] of Object.entries(summa)) {
    const k = katInfo(kat);
    const hink = r === 'p' && rumAv(kat) !== 'p' ? (k.typ === 'pott' ? 'pott' : 'gemensamt') : k.typ;   // privat: allt till delade konton är utgift
    g[hink] = (g[hink] || 0) + v;
  }
  let plan = 0, inkomst = 0, avvik = null;
  for (const x of perioder) {
    const pl = planeradInkomst(x, r); plan += pl;
    if (r === 'p') { const a = Store.get('p:avvik:' + x); if (a && antal === 1) avvik = a; inkomst += a ? a.belopp : pl; }
  }
  const lon = inkomst;
  if (r === 'p') inkomst += g.inkomst;          // övriga inkomster utöver lönen
  let beraknad = false;
  if (r !== 'p') {
    inkomst = g.insattning + g.inkomst;
    if (!inkomst && periodIntervall(perioder[0], r)[0] > idag()) { inkomst = plan; beraknad = true; }   // framtid: planerat
  }
  const utgifter = g.fast + g.rorlig;
  const ut = r === 'p' ? g.gemensamt + g.pott : 0;
  const rader = kategorier(r).map(k => ({ ...k, summa: summa[k.id] || 0, budget: (k.budget || 0) * antal }));
  const [start] = periodIntervall(perioder[perioder.length - 1], r), [, slut] = periodIntervall(p, r);
  return { period: p, start, slut, antal, plan, inkomst, lon, ovrigt: g.inkomst, avvik, beraknad: beraknad || (r === 'p' && !avvik), ...g, utgifter, summa, rader, tx,
    kvar: inkomst - utgifter - g.sparande - ut, sparat: inkomst - utgifter - ut,
    budget: rader.filter(k => k.typ === 'fast' || k.typ === 'rorlig').reduce((a, k) => a + k.budget, 0) };
}
const katNamn = id => katInfo(id).namn;
function kategorier(r = R) {
  const egna = Store.alla('kat', r).map(k => ({ ...k, typ: normTyp(k.typ, k.id), lank: false }))
    .filter(k => arDelat(r) || k.typ !== 'pott');
  const lankar = r === 'p' ? deladeRum().flatMap(rr => Store.alla('kat', rr).filter(k => arLank(k.id)).map(k => ({ ...k, typ: normTyp(k.typ, k.id), lank: true, rum: rr }))) : [];
  const ordning = { rorlig: 0, fast: 1, sparande: 2, inkomst: 3, insattning: 4, pott: 5 };
  return [...egna, ...lankar].sort((a, b) => (ordning[a.typ] - ordning[b.typ]) || a.namn.localeCompare(b.namn, 'sv'));
}
function katOptions(valt, r = R, filter = () => true) {
  const grupper = {}, ordn = ['rorlig', 'fast', 'sparande', 'inkomst', 'insattning', 'pott'];
  const rubrik = { rorlig: 'Rörliga utgifter', fast: 'Fasta utgifter', sparande: 'Sparande', inkomst: 'Övriga inkomster', insattning: 'Insättningar', pott: 'Gemensamma potter (info)' };
  kategorier(r).filter(filter).forEach(k => {
    const g = k.lank ? (k.typ === 'pott' ? 'lpott:' : 'lank:') + rumAv(k.id) : k.typ;
    if (k.lank && !ordn.includes(g)) { ordn.push(g); rubrik[g] = (k.typ === 'pott' ? '🔗 Pott i ' : '🔗 Till ') + rumNamn(rumAv(k.id)); }
    (grupper[g] ||= []).push(k);
  });
  const bas = ordn.filter(g => !g.includes(':')), lank = ordn.filter(g => g.includes(':'))
    .sort((x, y) => (allaRum().indexOf(x.split(':')[1]) - allaRum().indexOf(y.split(':')[1])) || (x < y ? -1 : 1));
  ordn.splice(0, ordn.length, ...bas, ...lank);
  return ordn.filter(g => grupper[g]).map(g => `<optgroup label="${esc(rubrik[g])}">${grupper[g].map(k =>
    `<option value="${k.id}" data-typ="${k.typ}" ${k.id === valt ? 'selected' : ''}>${k.lank ? '🔗 ' : ''}${esc(k.namn)}</option>`).join('')}</optgroup>`).join('');
}
const katEtikett = k => `${esc(k.namn)}${k.typ === 'pott' ? POTT : k.lank ? LANK : ''}${k.lank && R === 'p' ? `<span class="rum-tag">${esc(rumNamn(rumAv(k.id)))}</span>` : ''}`;

/** Manuella betalningar som inte är markerade som betalda. */
const attBetala = (r = R) => Store.alla('tx', r).filter(t => t.kommande && !t.betald).sort((a, b) => a.datum < b.datum ? -1 : 1);
/** Serier med begränsat antal månader som nått sin sista månad. */
const behoverUppdateras = (r = R) => Store.alla('fast', r).filter(f => f.aktiv && f.antal && !f.klar && aktuellPeriod(r) >= slutPeriod(f, r));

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
const kortDatum = d => `${Number(d.slice(8))}/${Number(d.slice(5, 7))}`;

function statusSegment(s) {
  const segs = [{ namn: 'Fasta utgifter', v: s.fast, farg: farg(0) }, { namn: 'Rörliga utgifter', v: s.rorlig, farg: farg(1) },
    { namn: 'Sparande', v: s.sparande, farg: farg(2) }];
  if (R === 'p') {
    segs.push({ namn: 'Till delade konton', html: 'Till delade konton ' + LANK, v: s.gemensamt, farg: farg(3) });
    segs.push({ namn: 'Till potter', html: 'Till gemensamma potter ' + POTT, v: s.pott, farg: farg(4) });
  }
  segs.push({ namn: 'Kvar', v: Math.max(0, s.kvar), farg: neutral() });
  return segs;
}

/** Kort: manuella betalningar som ska göras. */
function attBetalaKort(kompakt) {
  const lista = attBetala(); if (!lista.length) return '';
  const nu = idag();
  return `<div class="kort betala-kort"><h2>${KLOCKA} Att betala manuellt <span class="antal">${lista.length}</span></h2><table class="lista-tabell">
    ${lista.slice(0, kompakt ? 4 : 50).map(t => { const sen = t.datum < nu, idagD = t.datum === nu; return `<tr>
      <td class="klickbar" data-tx="${t.id}"><b>${esc(t.text || katNamn(t.kat))}</b>${t.notis && t.notis.length ? ' ' + KLOCKA_NOTIS : ''}
        <div class="liten-text ${sen ? 'neg' : idagD ? 'varn' : 'dim'}">${sen ? 'Förfallen ' : idagD ? 'Idag · ' : 'Senast '}${datumText(t.datum)} · ${katEtikett(katInfo(t.kat))}</div></td>
      <td class="n">${kr(t.belopp)}<div><button class="liten betald" data-act="betald" data-id="${t.id}">✓ Betald</button></div></td></tr>`; }).join('')}
  </table>${kompakt && lista.length > 4 ? `<a href="#/utgifter" class="liten-text">Visa alla ${lista.length} →</a>` : ''}</div>`;
}
/** Kort: rörliga utgifter vars antal månader är slut. */
function uppdateraKort() {
  const lista = behoverUppdateras(); if (!lista.length) return '';
  return `<div class="kort uppdatera-kort"><h2>Behöver uppdateras</h2><table class="lista-tabell">${lista.map(f => `<tr>
    <td><b>${esc(f.namn)}</b><div class="dim liten-text">${kr(f.belopp)}/mån i ${f.antal} mån – ${aktuellPeriod() > slutPeriod(f, R) ? 'har tagit slut' : 'sista månaden nu'}</div></td>
    <td class="n"><button class="liten" data-act="forlang" data-id="${f.id}">Förläng</button> <button class="liten" data-act="klar" data-id="${f.id}">Klar</button></td></tr>`).join('')}</table></div>`;
}
/** Privat: önskade insättningar från gemensamt som inte lagts in som återkommande. */
function onskadeKort() {
  if (R !== 'p') return '';
  const planer = deladeRum().flatMap(rr => Store.alla('plan', rr).map(x => ({ ...x, kat: planKat(x, rr) }))).filter(x => x.vem === Store.dev || x.vem === profilnamn());
  const saknas = planer.filter(x => arLank(planKat(x)) && !Store.alla('fast', 'p').some(f => f.aktiv && f.kat === planKat(x) && !f.antal));
  if (!saknas.length) return '';
  return `<div class="kort onskad-kort"><h2>${LANK} Önskade insättningar</h2>${saknas.map(x => `<div class="onskad-rad">
    <span>${katEtikett(katInfo(planKat(x)))}<br><b>${kr(x.belopp)}</b><span class="dim liten-text"> /mån</span></span>
    <button class="knapp sek" data-act="lagg-in-plan" data-kat="${planKat(x)}" data-belopp="${x.belopp}">Lägg in</button></div>`).join('')}
    <p class="dim liten-text">Önskat i ett delat konto. Lägg in som återkommande så skickas insättningen automatiskt varje månad.</p></div>`;
}
/** Gemensamt: insättningar per person denna månad. */
function personKort(s) {
  const ins = s.tx.filter(t => katInfo(t.kat).typ === 'insattning');
  const rader = medlemmar().map(m => {
    const insatt = ins.filter(t => t.franDev === m.dev || (!t.franDev && t.fran && t.fran === m.namn)).reduce((a, t) => a + t.belopp, 0);
    const plan = Store.alla('plan', R).filter(x => (x.vem === m.dev || x.vem === m.namn) && katInfo(planKat(x, R)).typ === 'insattning').reduce((a, x) => a + x.belopp, 0);
    return { ...m, insatt, plan };
  });
  const ovrigt = ins.filter(t => !t.fran).reduce((a, t) => a + t.belopp, 0);
  return `<div class="kort"><h2>Insättningar denna månad</h2><table class="lista-tabell">${rader.map(m => `<tr><td><div class="person">
    <span class="avatar">${esc(m.namn.slice(0, 1).toUpperCase())}</span><span>${esc(m.namn)}${m.dev === Store.dev ? ' <span class="dim">(du)</span>' : ''}
    ${m.plan ? `<div class="stapel"><div class="${m.insatt >= m.plan ? 'klar' : ''}" style="width:${Math.min(100, pct(m.insatt, m.plan))}%"></div></div>` : ''}</span></div></td>
    <td class="n">${kr(m.insatt)}${m.plan ? `<div class="dim liten-text">av ${kr(m.plan)} ${m.insatt >= m.plan ? '✓' : ''}</div>` : ''}</td></tr>`).join('')}
    ${ovrigt ? `<tr><td class="dim">Övriga insättningar</td><td class="n">${kr(ovrigt)}</td></tr>` : ''}</table></div>`;
}
/** Gemensamt: potter (gemensamt sparande, semester) – bara information, räknas inte i kontot. */
function potterKort(s) {
  const potter = kategorier(R).filter(k => k.typ === 'pott'); if (!potter.length) return '';
  const allaTx = Store.alla('tx', R);
  return `<div class="kort potter-kort"><h2>Gemensamma potter ${POTT}</h2>
    <p class="dim liten-text">Länkas från era privata delar. Räknas inte in i det gemensamma kontot – visas som information.</p>
    ${potter.map(k => {
      const tx = allaTx.filter(t => t.kat === k.id), tot = tx.reduce((a, t) => a + t.belopp, 0);
      const man = s.tx.filter(t => t.kat === k.id).reduce((a, t) => a + t.belopp, 0);
      const plan = Store.alla('plan', R).filter(x => planKat(x, R) === k.id).reduce((a, x) => a + x.belopp, 0);
      const per = {}; tx.forEach(t => { const n = t.fran || 'Övrigt'; per[n] = (per[n] || 0) + t.belopp; });
      return `<div class="pott"><div class="pott-topp"><span>${esc(k.namn)}</span><b>${kr(tot)}</b></div>
        <div class="dim liten-text">Denna månad ${kr(man)}${plan ? ` · planerat ${kr(plan)}/mån` : ''}</div>
        ${Object.keys(per).length ? `<div class="pott-per">${Object.entries(per).map(([n, v]) => `<span>${esc(n)} <b>${kr(v)}</b></span>`).join('')}</div>` : ''}</div>`;
    }).join('')}</div>`;
}

Vyer.oversikt = async () => {
  const p = valdPeriod();
  await bokforAlla(p);
  const s = sammanstall(p), nu = idag();
  const inkNamn = R === 'p' ? 'Inkomst' : 'Insättningar';
  let html = '';
  if (new Date().getMonth() === 0) html += `<div class="notis">Årsrapporten för ${new Date().getFullYear() - 1} är klar. <a href="#/rapport/${new Date().getFullYear() - 1}">Se hur året gick →</a></div>`;
  if (R === 'p' && !Store.alla('plan', 'p').length) html += `<div class="notis varning">Kom igång: ange din lön under <a href="#/inkomst">Mer → Lön</a> och ditt namn under <a href="#/profil">Mer → Profil</a>.</div>`;
  if (arDelat(R) && !Store.meta[kanalMeta(R)]) html += `<div class="notis varning">${esc(rumNamn(R))} delas när ni kopplat ihop telefonerna under <a href="#/hushall">Mer → ${R === 'g' ? 'Hushåll' : 'Delning'} &amp; synk</a>.</div>`;
  html += attBetalaKort(true) + uppdateraKort() + onskadeKort();
  html += periodval(p);
  const total = Math.max(s.inkomst, s.utgifter + s.sparande + (R === 'p' ? s.gemensamt + s.pott : 0));
  html += `<div class="kort graf-kort"><h2>Månadens status <span class="dim">· ${inkNamn.toLowerCase()} ${kr(s.inkomst)}</span></h2>
    ${donut('status', statusSegment(s), total, s.kvar < 0 ? 'Över budget' : 'Kvar', kr(s.kvar), `av ${kr(s.inkomst)}`, s.kvar < 0)}
    ${R === 'p' ? `<div class="lon-rad"><div><span class="dim liten-text">Beräknad lön</span><b>${kr(s.plan)}</b></div>
      <div><span class="dim liten-text">Aktuell lön</span>${s.avvik ? `<b>${kr(s.avvik.belopp)}</b>${s.avvik.kommentar ? `<small>${esc(s.avvik.kommentar)}</small>` : ''}` : '<b class="dim">ej angiven</b><small>beräknad används</small>'}</div>
      <button class="knapp sek" data-act="aktuell-lon" data-period="${p}">${s.avvik ? 'Ändra' : 'Ange'}</button></div>
      ${s.ovrigt ? `<a class="ovrig-rad" href="#/inkomster"><span>+ Övriga inkomster</span><b class="pos">${kr(s.ovrigt)}</b></a>` : ''}` : ''}
    ${R !== 'p' && s.plan ? `<p class="dim liten-text">${s.beraknad ? 'Beräknat utifrån planerade insättningar' : `Planerade insättningar ${kr(s.plan)} · inkommet ${kr(s.inkomst)} (${pct(s.inkomst, s.plan)} %)`}.</p>` : ''}
  </div>`;
  if (arDelat(R)) html += personKort(s);
  if (arDelat(R)) html += potterKort(s);
  if (sparmal() > 0 && s.inkomst > 0 && s.sparat < sparmal()) html += `<div class="notis varning">Sparandet (${kr(s.sparat)}) ligger under målet ${kr(sparmal())} denna månad.</div>`;
  html += `<div class="kort graf-kort" id="summerat">${summeratKort(p)}</div>`;
  html += `<div class="kort"><h2>Per kategori</h2><table class="lista-tabell">`;
  const synliga = s.rader.filter(r => (r.summa || r.budget) && (['fast', 'rorlig', 'sparande'].includes(r.typ) || (R === 'p' && r.lank)));
  html += synliga.length ? synliga.map(r => {
    const pr = r.budget ? r.summa / r.budget * 100 : 0;
    const tag = r.lank ? (r.typ === 'pott' ? ['lpott', 'Pott'] : ['lank', 'Till gemensamt']) : [r.typ, TYPER[r.typ]];
    return `<tr><td><div class="kat-rad">${katEtikett(r)}<span class="typ-tag t-${tag[0]}">${tag[1]}</span></div>
      ${r.budget ? `<div class="stapel"><div class="${pr > 100 ? 'over' : ''}" style="width:${Math.min(pr, 100)}%"></div></div>` : ''}</td>
      <td class="n">${kr(r.summa)}${r.budget ? `<div class="dim liten-text">av ${kr(r.budget)}</div>` : ''}</td></tr>`;
  }).join('') : '<tr><td class="dim">Inga utgifter ännu denna period.</td></tr>';
  html += `</table></div><div class="kort"><h2>Dragningar denna månad</h2><table class="lista-tabell">`;
  const fasta = s.tx.filter(t => t.fast || t.lank || t.kommande).sort((a, b) => a.datum < b.datum ? -1 : 1);
  html += fasta.length ? fasta.map(t => `<tr class="${t.datum > nu && !t.kommande ? 'dim' : ''}"><td class="datum">${kortDatum(t.datum)}</td>
    <td>${esc(t.text)}${t.lank ? (arPott(t.kat) ? POTT : LANK) + `<div class="dim liten-text">från ${esc(t.fran)}</div>` : ''}${t.kommande ? `<div class="liten-text ${t.betald ? 'pos' : 'varn'}">${t.betald ? '✓ betald' : 'manuell betalning'}</div>` : ''}</td>
    <td class="n">${kr(t.belopp)}<div class="dim liten-text">${t.kommande ? '' : t.datum > nu ? 'kommande' : 'dragen'}</div></td></tr>`).join('')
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
    .filter(x => x.v > 0 && (['fast', 'rorlig', 'sparande'].includes(x.k.typ) || (R === 'p' && x.k.lank))).sort((a, b) => b.v - a.v);
  const topp = poster.slice(0, 6), rest = poster.slice(6).reduce((a, x) => a + x.v, 0);
  const ordn = kategorier(R).map(k => k.id);           // färg följer kategorin, inte rangen
  topp.sort((a, b) => ordn.indexOf(a.k.id) - ordn.indexOf(b.k.id));
  const segs = topp.map((x, i) => ({ namn: x.k.namn, html: katEtikett(x.k), v: x.v, farg: farg(i) }));
  if (rest > 0) segs.push({ namn: 'Övrigt', v: rest, farg: ovrigtFarg() });
  const total = segs.reduce((a, x) => a + x.v, 0);
  return `${total ? donut('summerat', segs, total, 'Totalt', kr(total), antalManader === 1 ? 'denna månad' : `snitt ${kr(total / antalManader)}/mån`)
      : '<p class="dim">Inga utgifter under perioden.</p>'}
    <div class="mini-rad"><span>${R === 'p' ? 'Inkomst' : 'Insättningar'} <b>${kr(s.inkomst)}</b></span><span>Sparat <b class="${s.sparat < 0 ? 'neg' : 'pos'}">${kr(s.sparat)}</b></span></div>`;
}

/** Gemensam listvy för Utgifter och Inkomster. */
async function listaVy(lage) {
  const ink = lage === 'inkomst', p = valdPeriod();
  await bokforAlla(p);
  const hor = t => arIntakt(katInfo(t.kat)) === ink && !(arDelat(R) && katInfo(t.kat).typ === 'pott' && !ink);
  const alla = transaktioner(p), rader = alla.filter(hor).sort((a, b) => a.datum === b.datum ? 0 : a.datum < b.datum ? 1 : -1);
  const summa = rader.reduce((a, t) => a + t.belopp, 0);
  const serier = Store.alla('fast').filter(f => arIntakt(katInfo(f.kat)) === ink).sort((a, b) => (b.aktiv - a.aktiv) || (String(a.dragdag).localeCompare(String(b.dragdag), 'sv', { numeric: true })));
  const perManad = serier.filter(f => f.aktiv && serieGaller(f, aktuellPeriod(), R)).reduce((a, f) => a + manadskostnad(f), 0);
  const s = sammanstall(p);
  let topp = '';
  if (ink && R === 'p') topp = `<div class="notis lon-notis"><b>Lönen skrivs inte in här.</b> Den räknas med automatiskt – beräknad lön ${kr(s.plan)}${s.avvik ? `, aktuell ${kr(s.avvik.belopp)}` : ''}.
    <a href="#/inkomst">Gå till Lön &amp; aktuell lön →</a></div>`;
  if (!ink && R === 'p') {
    const l = {}; alla.filter(t => katInfo(t.kat).lank).forEach(t => l[t.kat] = (l[t.kat] || 0) + t.belopp);
    if (Object.keys(l).length) topp = `<div class="kort lankat-kort"><h2>${LANK} Länkat till delade konton denna månad</h2><div class="pott-per">
      ${Object.entries(l).map(([k, v]) => `<span>${katEtikett(katInfo(k))} <b>${kr(v)}</b></span>`).join('')}</div>
      <p class="dim liten-text">Räknas som utgift här och syns i respektive delat konto med ditt namn.</p></div>`;
  }
  const namnPost = ink ? (R === 'p' ? 'inkomst' : 'insättning') : 'utgift';
  return `${periodval(p)}
  <div class="knapprad"><button class="knapp" data-act="${ink ? 'ny-ink' : 'ny-tx'}">+ Ny ${namnPost}</button><a class="knapp sek" href="#/import">Importera CSV</a></div>
  ${ink ? '' : attBetalaKort(false) + uppdateraKort()}${topp}
  <div class="kort"><h2>${rader.length} ${ink ? (R === 'p' ? 'inkomster' : 'insättningar') : 'utgifter'} <span class="dim">· ${kr(summa)}</span></h2><table class="lista-tabell">
  ${rader.map(t => { const k = katInfo(t.kat); return `<tr class="klickbar ${t.prognos ? 'prognos' : ''}" ${t.prognos ? `data-serie="${t.fast}"` : `data-tx="${t.id}"`}><td class="datum">${kortDatum(t.datum)}</td>
    <td>${esc(t.text) || '<span class="dim">–</span>'}${t.prognos ? '<span class="tag t-prognos">prognos</span>' : t.fast ? '<span class="tag">återk.</span>' : ''}${t.kommande ? `<span class="tag ${t.betald ? 't-sparande' : 't-varn'}">${t.betald ? 'betald' : 'manuell'}</span>` : ''}${t.notis && t.notis.length ? ' ' + KLOCKA_NOTIS : ''}
      <div class="dim liten-text">${katEtikett(k)}${t.lank ? ' · från ' + esc(t.fran) : ''}</div></td>
    <td class="n ${ink ? 'pos' : ''}">${ink ? '+' : ''}${kr(t.belopp)}</td></tr>`; }).join('') || `<tr><td class="dim">Inga ${ink ? (R === 'p' ? 'övriga inkomster' : 'insättningar') : 'utgifter'} denna period.</td></tr>`}
  </table></div>
  <div class="kort"><h2>Återkommande <span class="dim">· ${kr(perManad)}/mån</span></h2><table class="lista-tabell">
  ${serier.map(f => { const k = katInfo(f.kat); return `<tr class="klickbar ${f.aktiv && !f.klar ? '' : 'dim'}" data-serie="${f.id}">
    <td>${esc(f.namn)}${f.notis && f.notis.length ? ' ' + KLOCKA_NOTIS : ''}<div class="dim liten-text">${dagText(f)} · ${upprepText(f)} · ${katEtikett(k)}${f.aktiv ? '' : ' · pausad'}</div></td>
    <td class="n ${ink ? 'pos' : ''}">${kr(f.belopp)}</td></tr>`; }).join('') || `<tr><td class="dim">Inga återkommande ${ink ? 'inkomster, t.ex. barnbidrag' : 'utgifter'}. Välj "Hur länge?" när du lägger in en ${namnPost}.</td></tr>`}
  </table></div>`;
}
Vyer.utgifter = () => listaVy('utgift');
Vyer.inkomster = () => listaVy('inkomst');

/** Formulär för ny/ändrad utgift. Kategori först; upprepning, dragningsdag, manuell betalning och notiser. */
const dagVal = (valt, extra = []) => [...extra, ...Array.from({ length: 28 }, (_, i) => [String(i + 1), `Den ${i + 1}:e`]),
  ...(Number(valt) > 28 ? [[String(valt), `Den ${valt}:e (eller sista)`]] : []), ['sista', 'Sista dagen i månaden']]
  .map(([v, t]) => `<option value="${v}" ${String(valt) === v ? 'selected' : ''}>${t}</option>`).join('');
function utgiftFormular({ tx = null, serie = null, forval = {}, baraDenna = false, forlanger = '', lage = null } = {}) {
  if (tx && tx.lank) return `<h2>Länkad insättning<button class="stang" data-act="stang" aria-label="Stäng">×</button></h2>
    <div class="kort"><p>${arPott(tx.kat) ? POTT : LANK} Kommer från <b>${esc(tx.fran)}</b>s privata del (${esc(katNamn(tx.kat))}, ${kr(tx.belopp)}, ${tx.datum}).</p>
    <p class="dim liten-text">Den ändras eller tas bort i den privata delen på ${esc(tx.fran)}s telefon.</p></div>`;
  const dagenFore = d => { const x = parseDatum(d); x.setDate(x.getDate() - 1); return iso(x); };
  let d;
  if (serie) {
    const forsta = serie.fran ? dragdatum(serie, periodFor(serie.fran), R) : idag();
    d = { kat: serie.kat, belopp: serie.belopp, datum: forsta, dag: String(serie.dragdag), manad: forsta.slice(0, 7), text: serie.namn,
      upprepa: serie.intervall === 'manad' ? (serie.antal ? String(serie.antal) : 'tv') : serie.intervall, notis: serie.notis || [] };
  } else if (tx) d = { kat: tx.kat, belopp: tx.belopp, datum: tx.datum, text: tx.text, upprepa: '1', kommande: tx.kommande, notis: tx.notis || [] };
  else d = { kat: forval.kat || (lage === 'inkomst' ? (kategorier().find(k => arIntakt(k)) || {}).id : P() + 'kat:mat'), belopp: forval.belopp || '', datum: forval.datum || idag(), text: forval.text || '', upprepa: forval.upprepa || null, notis: [] };
  if (!d.dag) { const dd = Number(d.datum.slice(8)); d.dag = forval.dag || (dd > 28 ? 'sista' : String(dd)); d.manad = d.datum.slice(0, 7); }
  const typ = katInfo(d.kat).typ;
  const ink = lage ? lage === 'inkomst' : arIntakt(katInfo(d.kat));
  const filter = k => arIntakt(k) === ink;
  const upp = d.upprepa || (typ === 'fast' ? 'tv' : '1');
  const eng = upp === '1' || d.kommande;
  const harNotis = d.notis.length > 0;
  const kalla = serie || tx, valdaTill = kalla ? Notiser.mottagare(kalla).filter(Boolean) : [Store.dev];
  const n = i => d.notis[i] || {};
  const notisDag = x => x.dag || (x.dagar === undefined ? null : Number(x.dagar) === 0 ? 'drag' : 'fore');
  const onskat = R === 'p' && arLank(d.kat) ? planForMig(d.kat) : 0;
  const ord = ink ? (R === 'p' ? 'inkomst' : 'insättning') : 'utgift';
  const titel = serie ? 'Ändra återkommande ' + ord : tx ? (baraDenna ? 'Ändra bara denna gång' : 'Ändra ' + ord) : 'Ny ' + ord;
  const upprepVal = [['1', 'Engång (1 månad)'], ...Array.from({ length: 11 }, (_, i) => [String(i + 2), `Samma belopp i ${i + 2} månader`]),
    ['tv', 'Varje månad tills vidare'], ['kvartal', 'Varje kvartal'], ['ar', 'Varje år']];
  const notisDagVal = [['fore', 'Dagen före dragningen'], ['drag', 'Samma dag som dragningen']];
  return `<h2>${titel}<button class="stang" data-act="stang" aria-label="Stäng">×</button></h2>
  <form id="utgiftform" data-tx="${tx ? tx.id : ''}" data-serie="${serie ? serie.id : ''}" data-forlanger="${forlanger}" data-bara="${baraDenna ? 1 : ''}" data-lage="${ink ? 'inkomst' : 'utgift'}">
    ${ink && R === 'p' ? '<p class="notis liten-text">Lönen skrivs inte in här – den hanteras under <a href="#/inkomst">Lön &amp; aktuell lön</a>.</p>' : ''}
    <label>Kategori<select name="kat" id="txkat">${katOptions(d.kat, R, filter)}</select></label>
    <p class="lank-info" id="lank-info" ${R === 'p' && arLank(d.kat) ? '' : 'hidden'}></p>
    <div class="onskad" id="onskad" ${onskat ? '' : 'hidden'}>Önskad insättning: <b id="onskad-belopp">${kr(onskat)}</b>/mån <button type="button" class="liten" data-act="anvand-onskad">Använd</button></div>
    <label>Belopp<input name="belopp" id="belopp" inputmode="decimal" required value="${d.belopp}" placeholder="0" autocomplete="off"></label>
    ${baraDenna ? '' : `<div id="upprepning" ${d.kommande ? 'hidden' : ''}><label>Hur länge?<select name="upprepa" id="upprepa">${upprepVal.map(([v, t]) => `<option value="${v}" ${v === upp ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
      <p class="dim liten-text upprepa-info" id="upprepa-info" ${/^\d+$/.test(upp) && upp !== '1' ? '' : 'hidden'}>När sista månaden kommer får du en påminnelse om att uppdatera beloppet.</p></div>`}
    <div class="datum-eng" ${eng ? '' : 'hidden'}><label>${ink ? 'Datum' : 'Datum för dragning'}<input type="date" name="datum" value="${d.datum}"></label></div>
    <div class="datum-serie rad2" ${eng ? 'hidden' : ''}><label>${ink ? 'Kommer' : 'Dras'}<select name="dag">${dagVal(d.dag)}</select></label>
      <label>Första dragning<input type="month" name="manad" value="${d.manad}"></label></div>
    <label>Text<input name="text" value="${esc(d.text)}" placeholder="ICA, tankning…"></label>
    ${serie || baraDenna || ink ? '' : `<label class="vaxel"><input type="checkbox" name="kommande" id="kommande" ${d.kommande ? 'checked' : ''}>
      <span><b>Kommande utgift – betalas manuellt</b><br><span class="dim liten-text">Engångsbetalning som du själv måste betala. Visas tydligt tills du bockar av den.</span></span></label>`}
    <label class="vaxel"><input type="checkbox" name="notis" id="notisval" ${harNotis ? 'checked' : ''}>
      <span><b>${KLOCKA_NOTIS} Påminn mig med notis</b><br><span class="dim liten-text">Två notiser med valfri tid.</span></span></label>
    <div id="notisfalt" ${harNotis ? '' : 'hidden'}>
      <div class="notis-eng" ${eng ? '' : 'hidden'}>
        <label>Notis 1<input type="datetime-local" name="n1" value="${n(0).tid || dagenFore(d.datum) + 'T18:00'}"></label>
        <label>Notis 2<input type="datetime-local" name="n2" value="${n(1).tid || d.datum + 'T09:00'}"></label></div>
      <div class="notis-serie" ${eng ? 'hidden' : ''}>
        <div class="notisrad"><span class="etikett">Notis 1</span><select name="n1dag">${dagVal(notisDag(n(0)) || 'fore', notisDagVal)}</select><input type="time" name="t1" value="${n(0).klock || '18:00'}"></div>
        <div class="notisrad"><span class="etikett">Notis 2</span><select name="n2dag">${dagVal(notisDag(n(1)) || 'drag', notisDagVal)}</select><input type="time" name="t2" value="${n(1).klock || '09:00'}"></div>
        <p class="dim liten-text">Upprepas varje månad så länge utgiften dras.</p></div>
      ${arDelat(R) && medlemmar(R).length > 1 ? `<div class="mottagare"><span class="etikett">Vem ska få notis?</span><div class="chips">
        ${medlemmar(R).map(m => `<label class="chip"><input type="checkbox" name="till" value="${m.dev}" ${valdaTill.includes(m.dev) ? 'checked' : ''}><span>${esc(m.namn)}${m.dev === Store.dev ? ' (du)' : ''}${m.pushDev || m.dev === Store.dev ? '' : ' <small>notiser av</small>'}</span></label>`).join('')}
        </div></div>` : ''}
      ${Notiser.paslagen() ? '' : `<p class="notis varning liten-text">Notiser är inte påslagna på den här telefonen. <a href="#/profil">Slå på under Privat → Mer → Profil</a>.</p>`}
    </div>
    <button class="knapp bred">Spara</button>
    ${serie && tx && !tx.prognos ? `<button type="button" class="knapp sek bred" data-act="bara-denna" data-id="${tx.id}">Ändra bara den här dragningen</button>` : ''}
    ${serie ? `<div class="rad2"><button type="button" class="knapp sek" data-act="vaxla-serie">${serie.aktiv ? 'Pausa' : 'Aktivera'}</button>
      <button type="button" class="knapp fara" data-act="ta-bort-serie">Ta bort</button></div>`
      : tx ? `${tx.kommande && !tx.betald ? `<button type="button" class="knapp sek bred" data-act="betald" data-id="${tx.id}">✓ Markera som betald</button>` : ''}
        <button type="button" class="knapp fara bred" data-act="ta-bort-tx">Ta bort</button>` : ''}
  </form>`;
}
function aktuellLonFormular(p) {
  const a = Store.get('p:avvik:' + p), plan = planeradInkomst(p, 'p');
  return `<h2>Aktuell lön – ${MANADER[Number(p.slice(5))]}<button class="stang" data-act="stang" aria-label="Stäng">×</button></h2>
  <form id="avvikform" data-sheet="1"><input type="hidden" name="period" value="${p}">
    <p class="dim liten-text">Beräknad lön är <b>${kr(plan)}</b>. Fyll i vad du faktiskt fick – lämnar du tomt används den beräknade.</p>
    <label>Aktuell lön<input name="belopp" inputmode="decimal" value="${a ? a.belopp : ''}" placeholder="${plan}"></label>
    <label>Kommentar<input name="kommentar" value="${a ? esc(a.kommentar) : ''}" placeholder="Sjuk 3 dagar, övertid…"></label>
    <button class="knapp bred">Spara</button>
    ${a ? `<button type="button" class="knapp sek bred" data-act="ta-bort" data-id="${a.id}">Använd beräknad lön</button>` : ''}
  </form>`;
}

Vyer.import = async () => `<h1>Importera från banken</h1><div class="kort">
  <p>Exportera kontoutdraget som <b>CSV</b> i bankens app eller på webben, spara det i Filer och välj det här. Posterna hamnar i <b>${esc(rumNamn(R))}</b>.</p>
  <p class="dim liten-text">Uttag blir utgifter, insättningar är avbockade. Nyckelord (Mer → Kategorier) väljer kategori automatiskt. Bocka ur återkommande poster, för de bokförs redan av appen.</p>
  <label class="filval">Välj CSV-fil<input type="file" id="csvfil" accept=".csv,.txt,text/csv,text/plain"></label></div><div id="importlista"></div>`;

Vyer.inkomst = async () => {
  if (R !== 'p') {
    const planer = Store.alla('plan', R), med = medlemmar(R);
    const lankKat = arDelat(R) ? kategorier(R).filter(k => arLank(k.id)) : kategorier(R).filter(k => k.typ === 'insattning');
    const namnFor = x => (med.find(m => m.dev === x.vem) || {}).namn || x.namn || x.vem || '–';
    return `<h1>Planerade insättningar</h1>
    <div class="kort"><p class="dim liten-text">Välj användare och länkad kategori. Användaren ser beloppet som <b>Önskad insättning</b> när hen lägger in en utgift på kategorin i sin privata del. Sker varje månad.</p>
    <form id="planform"><div class="rad2"><label>Användare<select name="vem">${med.map(m => `<option value="${m.dev}">${esc(m.namn)}${m.dev === Store.dev ? ' (du)' : ''}</option>`).join('')}</select></label>
      <label>Belopp/mån<input name="belopp" inputmode="decimal" required></label></div>
      <label>Kategori${arDelat(R) ? ' (länkade)' : ''}<select name="kat">${lankKat.map(k => `<option value="${k.id}">${k.typ === 'pott' ? '🔗 Pott: ' : '🔗 '}${esc(k.namn)}</option>`).join('')}</select></label>
      <button class="knapp">Spara</button></form>
    ${med.length < 2 ? '<p class="dim liten-text">Den andra telefonen visas här när den gått med i hushållet och angett sitt namn.</p>' : ''}</div>
    ${planer.length ? `<div class="kort"><table class="lista-tabell">${planer.map(x => `<tr><td><div class="person"><span class="avatar">${esc(namnFor(x).slice(0, 1).toUpperCase())}</span>
      <span>${esc(namnFor(x))}<div class="dim liten-text">${katEtikett(katInfo(planKat(x, R)))}</div></span></div></td><td class="n">${kr(x.belopp)}<div class="dim liten-text">/mån</div></td>
      <td class="n"><button class="liten" data-act="ta-bort" data-id="${x.id}" aria-label="Ta bort">✕</button></td></tr>`).join('')}</table></div>` : ''}`;
  }
  const planer = Store.alla('plan').sort((a, b) => a.fran < b.fran ? 1 : -1);
  const avvik = Store.alla('avvik').sort((a, b) => a.period < b.period ? 1 : -1);
  return `<h1>Lön</h1>
  <div class="kort"><h2>Beräknad lön (netto)</h2>
    <p class="dim liten-text">Din normala lön som allt – även kommande månader – räknas på. Vid löneförhöjning lägger du in ett nytt belopp med datum.</p>
    <form id="planform"><div class="rad2"><label>Belopp/mån<input name="belopp" inputmode="decimal" required></label>
    <label>Gäller från<input type="date" name="fran" required value="${idag().slice(0, 8)}01"></label></div>
    <button class="knapp">Spara</button></form>
    ${planer.length ? `<table class="lista-tabell">${planer.map(p => `<tr><td>${p.fran}</td><td class="n">${kr(p.belopp)}</td>
      <td class="n"><button class="liten" data-act="ta-bort" data-id="${p.id}" aria-label="Ta bort">✕</button></td></tr>`).join('')}</table>` : ''}
  </div>
  <div class="kort"><h2>Aktuell lön per månad</h2>
    <p class="dim liten-text">Allt räknas på den beräknade lönen tills du anger vad du faktiskt fick (sjuk, VAB, ledighet, övertid…). Tomt = beräknad lön.</p>
    <form id="avvikform"><div class="rad2"><label>Period<input type="month" name="period" required value="${aktuellPeriod()}"></label>
    <label>Aktuell lön<input name="belopp" inputmode="decimal" required></label></div>
    <label>Kommentar<input name="kommentar" placeholder="Sjuk 3 dagar"></label>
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
    <h1>Årsrapport ${ar}<small>${esc(rumNamn(R))}</small></h1>
    <button data-rapport="${nasta || ''}" ${nasta ? '' : 'disabled'} aria-label="Nästa år">›</button></div>`;
  const inkNamn = R === 'p' ? 'Inkomst' : 'Insättningar';
  const serier = [{ k: 'inkomst', namn: inkNamn, farg: farg(0) }, { k: 'utg', namn: 'Utgifter', farg: farg(1) }];
  const aktuell = aktuellPeriod();
  html += `<div class="kort graf-kort"><h2>Månad för månad</h2>${stapelgraf(alla.map(m => ({ etikett: MAN_KORT[m.m].slice(0, 1).toUpperCase() + MAN_KORT[m.m].slice(1, 3),
    namn: MANADER[m.m], inkomst: m.inkomst, utg: m.utgifter + m.gemensamt, sparat: m.sparat, framtid: m.framtid, aktiv: m.period === aktuell })), serier)}</div>`;
  if (!manader.length) return html + `<div class="kort dim">Året har inte börjat än.</div>`;
  const tot = k => manader.reduce((a, m) => a + m[k], 0);
  const inkomst = tot('inkomst'), utgifter = tot('utgifter') + tot('gemensamt'), sparat = tot('sparat'), sparande = tot('sparande');
  const tappad = R === 'p' ? manader.reduce((a, m) => a + (m.plan - m.inkomst), 0) : 0;
  const perKat = {};
  manader.forEach(m => Object.entries(m.summa).forEach(([k, v]) => { const ki = katInfo(k); if (!['sparande', 'insattning', 'pott', 'inkomst'].includes(ki.typ)) perKat[k] = (perKat[k] || 0) + v; }));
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
    ${alla.map(m => m.framtid ? `<tr class="prognos"><td>${MANADER[m.m]}<div class="liten-text">prognos</div></td><td class="n">${kr(m.inkomst)}</td><td class="n">${kr(m.utgifter + m.gemensamt + m.pott)}</td><td class="n">${kr(m.sparat)}</td></tr>` :
      `<tr><td>${MANADER[m.m]}${m.avvik ? `<div class="dim liten-text">${esc(m.avvik.kommentar)}</div>` : ''}</td><td class="n">${kr(m.inkomst)}</td>
      <td class="n">${kr(m.utgifter + m.gemensamt + m.pott)}</td><td class="n ${m.sparat < 0 ? 'neg' : 'pos'}">${kr(m.sparat)}</td></tr>`).join('')}
    <tr class="summa"><td>Totalt</td><td class="n">${kr(inkomst)}</td><td class="n">${kr(utgifter)}</td><td class="n ${sparat < 0 ? 'neg' : 'pos'}">${kr(sparat)}</td></tr></table></div>
  ${storsta.length ? `<div class="kort"><h2>Största köpen (utöver fasta)</h2><table class="lista-tabell">${storsta.map(t => `<tr><td class="datum">${t.datum.slice(8)}/${Number(t.datum.slice(5, 7))}</td><td>${esc(t.text)}</td><td class="n">${kr(t.belopp)}</td></tr>`).join('')}</table></div>` : ''}`;
  return html;
};



Vyer.mer = async () => {
  const delat = arDelat(R);
  const rader = R === 'p' ? [['inkomst', 'Lön – beräknad &amp; aktuell'], ['kategorier', 'Kategorier &amp; nyckelord'], ['profil', 'Profil, notiser &amp; backup'], ['installningar', 'Inställningar &amp; export']]
    : [['inkomst', 'Planerade insättningar'], ['kategorier', delat ? 'Kategorier, typer &amp; länkar' : 'Kategorier'],
      ...(delat ? [['hushall', 'Delning &amp; synk']] : []), ['installningar', 'Inställningar &amp; export']];
  return `<h1>Mer – ${esc(rumNamn(R))}</h1><div class="kort lista">${rader.map(([h, t]) => `<a href="#/${h}">${t}</a>`).join('')}</div>
  <h3 class="sektion">Allmänt</h3><div class="kort lista"><a href="#/konton">Konton – namn, nya &amp; delade</a><a href="#/tema">Tema &amp; utseende</a><a href="#/dela">Dela appen med någon</a></div>
  <p class="dim liten-text center">${R === 'p' ? 'Din privata del syns bara på den här telefonen. Backupen är krypterad med din egen nyckel.' : delat ? 'Delas bara med dem som skannat kontots egen QR-kod.' : 'Privat konto – syns bara på den här telefonen.'}</p>
  <p class="dim liten-text center">Hembudget ${APP_VERSION}</p>`;
};

Vyer.konton = async () => {
  const status = r => {
    if (r === 'p') return 'Bara din – syns aldrig för andra';
    if (r === 'g') return Store.meta.hushall ? `Delat med ${Math.max(0, medlemmar('g').length - 1)} · namnet syns för alla` : 'Inte delat än';
    const x = rumInfo(r); if (!x.delad) return 'Privat konto – bara på den här telefonen';
    if (!Store.meta[kanalMeta(r)]) return 'Delat – inte anslutet';
    const n = medlemmar(r).length - 1; return n > 0 ? `Delat med ${n} ${n === 1 ? 'person' : 'personer'}` : 'Delat – ingen har gått med än';
  };
  const ikon = r => `<span class="konto-ikon ${r === 'p' ? 'privat' : arDelat(r) ? 'delat' : 'eget'}">${RUM_IKON[r] || RUM_IKON.x}</span>`;
  const rad = (r, namnbar, borttag) => `<div class="konto-rad ${r === R ? 'aktuellt' : ''}">${ikon(r)}
    <div class="konto-info">${namnbar ? `<form class="namnbyte" data-rumnamn="${r}"><input name="namn" value="${esc(rumNamn(r))}" aria-label="Kontonamn" maxlength="30"><button class="knapp sek">Spara</button></form>`
      : `<div class="konto-namn">${esc(rumNamn(r))}</div>`}
      <div class="dim liten-text">${status(r)}${r === R ? ' · <b>visas nu</b>' : ''}</div></div>
    ${borttag ? `<button class="ikonknapp fara-text" data-act="ta-bort-rum" data-id="${r}" aria-label="Ta bort ${esc(rumNamn(r))}"><svg viewBox="0 0 24 24"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg></button>` : '<span class="ikonplats"></span>'}
  </div>`;
  return `<h1>Konton</h1>
  <div class="kort konton">${rad('p', false, false)}${harG() ? rad('g', true, true) : ''}${egnaRum().map(x => rad(x.id, true, true)).join('')}
    ${allaRum().length === 1 ? '<p class="notis liten-text">Du har bara ditt privata konto. Skapa ett delat konto nedan om du vill dela en budget med någon.</p>' : ''}
    <p class="dim liten-text">Byt konto med flikarna högst upp.</p></div>
  <div class="kort"><h2>Skapa nytt konto</h2>
    <form id="nyttrumform"><label>Namn<input name="namn" required placeholder="T.ex. Bilen, Sommarstugan, Barnen"></label>
    <label class="vaxel"><input type="checkbox" name="delad"><span><b>Dela med någon</b><br><span class="dim liten-text">Kontot får en egen QR-kod. Bara de som skannar den ser kontot – det kopplas aldrig ihop med era andra konton.</span></span></label>
    <button class="knapp bred">Skapa konto</button></form></div>
  <div class="kort"><h2>Gå med i ett delat konto</h2>
    <button class="knapp bred" data-act="skanna">Skanna QR-kod</button><div id="skannyta"></div>
    <label class="mt">…eller klistra in kopplingskoden<textarea id="kodfalt" rows="3" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="HBR1.… eller HB1.…"></textarea></label>
    <button class="knapp sek bred" data-act="ga-med">Gå med</button></div>`;
};

const TEMAN = { accent: [['#0f766e', 'Teal'], ['#1d4ed8', 'Blå'], ['#7c3aed', 'Lila'], ['#db2777', 'Rosa'], ['#ea580c', 'Orange'], ['#15803d', 'Grön'], ['#334155', 'Grafit']],
  bakgrund: [['gra', 'Ljusgrå'], ['varm', 'Varm'], ['sval', 'Sval'], ['vit', 'Vit']] };
const tema = () => ({ lage: 'standard', accentP: '#0f766e', accentG: '#1d4ed8', bakgrund: 'gra', ...(Store.meta.tema || {}) });
function tillampaTema() {
  const t = tema(), html = document.documentElement;
  const mork = t.lage === 'mork' || (t.lage === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  html.dataset.tema = mork ? 'mork' : 'ljus'; html.dataset.bakgrund = t.bakgrund;
  html.style.setProperty('--accent-p', t.accentP); html.style.setProperty('--accent-g', t.accentG);
  const meta = document.querySelector('meta[name=theme-color]'); if (meta) meta.content = mork ? '#0b1120' : '#1d2330';
}
matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => { if (tema().lage === 'auto') { tillampaTema(); rendera(true); } });
Vyer.tema = async () => {
  const t = tema();
  const swatch = (falt, valt) => `<div class="swatchar">${TEMAN.accent.map(([c, n]) => `<button class="swatch ${c === valt ? 'vald' : ''}" style="--c:${c}" data-act="tema" data-falt="${falt}" data-varde="${c}" aria-label="${n}"></button>`).join('')}</div>`;
  return `<h1>Tema</h1>
  <div class="kort"><h2>Läge</h2><div class="segment">${[['standard', 'Standard'], ['mork', 'Mörkt'], ['auto', 'Automatiskt']].map(([v, n]) =>
    `<button class="${t.lage === v ? 'vald' : ''}" data-act="tema" data-falt="lage" data-varde="${v}">${n}</button>`).join('')}</div>
    <p class="dim liten-text">Automatiskt följer telefonens inställning för mörkt läge.</p></div>
  <div class="kort"><h2>Färg – Privat</h2>${swatch('accentP', t.accentP)}</div>
  <div class="kort"><h2>Färg – delade konton</h2>${swatch('accentG', t.accentG)}</div>
  <div class="kort"><h2>Bakgrund <span class="dim">(standardläge)</span></h2><div class="segment">${TEMAN.bakgrund.map(([v, n]) =>
    `<button class="${t.bakgrund === v ? 'vald' : ''}" data-act="tema" data-falt="bakgrund" data-varde="${v}">${n}</button>`).join('')}</div></div>
  <button class="knapp sek bred" data-act="tema-aterstall">Återställ standard</button>
  <p class="dim liten-text center">Temat sparas bara på den här telefonen.</p>`;
};

Vyer.dela = async () => {
  const url = location.origin + location.pathname;
  return `<h1>Dela appen</h1>
  <div class="kort"><p>Andra kan använda Hembudget gratis. Den som öppnar länken och lägger till appen på hemskärmen får en <b>egen, tom</b> app.</p>
    <ul class="punkter"><li>De ser <b>ingenting</b> av dina konton – varken privat eller gemensamt.</li>
    <li>Vill de dela med någon skapar de en egen delning med egen QR-kod. Den är unik för dem och kan inte kopplas ihop med dina eller någon annans konton.</li>
    <li>All data krypteras i telefonen med nycklar som bara deras telefoner har.</li></ul></div>
  <div class="kort center"><div id="appqr"></div><div class="kod">${esc(url)}</div>
    <div class="rad2"><button class="knapp" data-act="dela-app">Dela länk</button><button class="knapp sek" data-act="kopiera" data-kod="${esc(url)}">Kopiera</button></div></div>
  <div class="kort"><h2>Så installerar de</h2><ol class="punkter"><li>Öppna länken i <b>Safari</b> på iPhone.</li><li>Tryck på dela-knappen → <b>Lägg till på hemskärmen</b>.</li><li>Öppna appen från ikonen och skriv in sitt namn.</li></ol></div>`;
};
function visaNamnRuta() {
  if ($('#namnruta')) return;
  const el = document.createElement('div'); el.id = 'namnruta';
  el.innerHTML = `<form id="namnform" class="namnkort"><div class="namn-ikon">👋</div><h2>Välkommen till Hembudget</h2>
    <p class="dim">Vad heter du? Namnet visas för dem du delar konton med, t.ex. vid insättningar.</p>
    <input name="namn" required autocomplete="given-name" placeholder="Ditt namn" maxlength="40">
    <button class="knapp bred">Spara och börja</button></form>`;
  document.body.appendChild(el); document.body.classList.add('ark-oppet');
  setTimeout(() => el.querySelector('input').focus(), 100);
}

Vyer.kategorier = async () => {
  const regler = Store.alla('regel').sort((a, b) => a.nyckelord.localeCompare(b.nyckelord, 'sv'));
  const egna = kategorier().filter(k => !k.lank), lankar = kategorier().filter(k => k.lank);
  const grupp = typ => egna.filter(k => k.typ === typ);
  const typer = R === 'p' ? ['rorlig', 'fast', 'sparande', 'inkomst'] : arDelat(R) ? ['insattning', 'pott', 'fast', 'rorlig', 'sparande'] : ['insattning', 'fast', 'rorlig', 'sparande'];
  return `<h1>Kategorier <small>${esc(rumNamn(R))}</small></h1>
  ${arDelat(R) ? `<div class="notis">Markera en <b>insättning</b> som länkad ${LANK} så kan ni välja den i era privata delar – det blir då en insättning här.
    <b>Potter</b> ${POTT} är alltid länkade men räknas inte i kontot, de visas bara som information.</div>` : ''}
  <div class="kort">${typer.map(typ => grupp(typ).length ? `<h3>${TYPER[typ]}${typ === 'pott' ? ' (info)' : ''}</h3><table class="lista-tabell">${grupp(typ).map(k => `<tr class="klickbar" data-kat="${k.id}">
    <td>${katEtikett({ ...k, lank: k.lankad })}</td><td class="n">${k.budget ? kr(k.budget) + '/mån' : ['insattning', 'pott'].includes(typ) ? '' : '<span class="dim">ingen budget</span>'}</td></tr>`).join('')}</table>` : '').join('')}
    <button class="knapp sek" data-act="ny-kat">+ Ny kategori</button></div>
  ${R === 'p' ? `<div class="kort"><h3>Länkade från delade konton</h3>${lankar.length ? `<table class="lista-tabell">${lankar.map(k => `<tr><td>${katEtikett(k)}</td>
      <td class="n dim liten-text">${k.typ === 'pott' ? 'pott (info)' : 'blir insättning'}${planForMig(k.id) ? `<br>önskat ${kr(planForMig(k.id))}/mån` : ''}</td></tr>`).join('')}</table>` :
    `<p class="dim liten-text">Inga länkade kategorier än.</p>`}</div>` : ''}
  <div class="kort"><h2>Nyckelord för CSV-import</h2><p class="dim liten-text">Om bankens text innehåller nyckelordet väljs kategorin automatiskt.</p>
    <form id="regelform"><div class="rad2"><label>Nyckelord<input name="nyckelord" required placeholder="ICA"></label>
    <label>Kategori<select name="kat">${katOptions(P() + 'kat:mat')}</select></label></div><button class="knapp">Lägg till</button></form>
    <table class="lista-tabell">${regler.map(r => `<tr><td>"${esc(r.nyckelord)}"</td><td>→ ${katEtikett(katInfo(r.kat))}</td>
      <td class="n"><button class="liten" data-act="ta-bort" data-id="${r.id}" aria-label="Ta bort">✕</button></td></tr>`).join('')}</table></div>`;
};

function katFormular(k) {
  const ny = !k; k = k ? { ...k, typ: normTyp(k.typ, k.id) } : { namn: '', typ: 'rorlig', budget: 0, lankad: false };
  const typer = R === 'p' ? ['rorlig', 'fast', 'sparande', 'inkomst'] : arDelat(R) ? ['insattning', 'pott', 'fast', 'rorlig', 'sparande'] : ['insattning', 'fast', 'rorlig', 'sparande'];
  return `<h2>${ny ? 'Ny kategori' : 'Ändra kategori'}<button class="stang" data-act="stang" aria-label="Stäng">×</button></h2>
  <form id="katform" data-id="${ny ? '' : k.id}">
    <label>Namn<input name="namn" required value="${esc(k.namn)}"></label>
    <div class="rad2"><label>Typ<select name="typ" id="kattyp">${typer.map(t => `<option value="${t}" ${k.typ === t ? 'selected' : ''}>${TYPER[t]}</option>`).join('')}</select></label>
    <label>Budget/mån<input name="budget" inputmode="decimal" value="${k.budget || ''}" placeholder="0"></label></div>
    ${arDelat(R) ? `<label class="vaxel" id="lankval" ${k.typ === 'insattning' ? '' : 'hidden'}><input type="checkbox" name="lankad" ${k.lankad ? 'checked' : ''}>
      <span>${LANK} Länkad – kan väljas i era privata delar och blir då en insättning här</span></label>
      <p class="lank-info" id="pottinfo" ${k.typ === 'pott' ? '' : 'hidden'}>${POTT} En pott är alltid länkad. Det ni lägger privat summeras här som information, men räknas inte i det gemensamma kontot.</p>` : ''}
    <button class="knapp bred">Spara</button>
    ${ny ? '' : '<button type="button" class="knapp fara bred" data-act="ta-bort-kat">Ta bort</button>'}
  </form>`;
}

Vyer.installningar = async () => `<h1>Inställningar <small>${esc(rumNamn(R))}</small></h1>
  <div class="kort"><form id="instform">
    <div class="rad2"><label>Lönedag (1–28)<input name="lonedag" type="number" inputmode="numeric" min="1" max="28" value="${lonedag()}"></label>
    <label>Sparmål/mån<input name="sparmal" inputmode="decimal" value="${sparmal()}"></label></div>
    <p class="dim liten-text">${R === 'p' ? 'Din budgetmånad går från din lönedag till dagen före nästa lön.' : `Kontots månad${arDelat(R) ? ' – gäller alla som delar kontot' : ''}.`} Sätt 1 för kalendermånader.</p>
    <button class="knapp">Spara</button></form></div>
  <div class="kort"><h2>Säkerhetskopia</h2>
    <p class="dim liten-text">Exportera sparar <b>alla</b> dina konton i en fil. Läser du in en fil från datorversionen hamnar den i <b>${esc(rumNamn(R))}</b> (kontot du står i nu).</p>
    <div class="rad2"><button class="knapp" data-act="exportera">Exportera</button>
    <label class="knapp sek filknapp">Läs in fil<input type="file" id="importfil" accept=".json,application/json" hidden></label></div></div>
  <div class="kort"><h2>Testa</h2>
    ${R === 'p' || arDelat(R) ? `<button class="knapp sek bred" data-act="exempeldata" ${Store.alla('tx').length ? 'disabled' : ''}>Fyll ${esc(rumNamn(R))} med exempeldata</button>
    <p class="dim liten-text">Bara när den här delen är tom.</p>` : ''}
    <button class="knapp fara bred" data-act="rensa">Rensa all data på den här telefonen</button></div>`;

Vyer.profil = async () => {
  const pv = Store.meta.privat;
  return `<h1>Profil</h1>
  <div class="kort"><form id="profilform"><label>Ditt namn<input name="namn" required value="${esc(profilnamn())}" placeholder="Marcus"></label>
    <p class="dim liten-text">Visas i det gemensamma kontot vid dina insättningar, och när planerade insättningar väljs.</p><button class="knapp">Spara</button></form></div>
  <div class="kort"><h2>${KLOCKA_NOTIS} Notiser</h2>
    <p>${Notiser.statusText()}</p>
    ${Notiser.paslagen() ? `<div class="rad2"><button class="knapp sek" data-act="testnotis">Skicka testnotis</button><button class="knapp sek" data-act="notiser-pa">Förnya</button></div>
      <p class="dim liten-text">${(Store.meta.notiser || []).length} kommande notiser schemalagda.${(Store.meta.notiser || [])[0] ? ` Nästa: ${new Date(Store.meta.notiser[0].tid).toLocaleString('sv-SE', { dateStyle: 'short', timeStyle: 'short' })}.` : ''}</p>`
      : Notiser.kanSlasPa() ? '<button class="knapp bred" data-act="notiser-pa">Slå på notiser</button>' : ''}
  </div>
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

// ---------------------------------------------------------------- hushåll & synk (vy) – för gemensamt och egna delade konton
Vyer.hushall = async () => {
  const h = Store.meta[kanalMeta(R)], namn = esc(rumNamn(R));
  if (!h) return `<h1>Dela ${namn}</h1>
    <div class="kort"><p>Koppla ihop telefoner så synkas <b>${namn}</b> automatiskt. Datan krypteras i telefonen och kan bara läsas av era telefoner. Privata delar delas aldrig.</p>
    <p class="dim liten-text">Den ena skapar delningen och visar QR-koden, den andra trycker på <b>Skanna QR-kod</b>.</p></div>
    <div class="kort"><h2>Starta delning</h2>
      <label>Synkserver<input id="synkurl" inputmode="url" autocapitalize="off" autocorrect="off" value="${esc(serverUrl())}" placeholder="https://hembudget-synk.namn.workers.dev"></label>
      <button class="knapp bred" data-act="skapa-hushall">Starta delning</button></div>
    ${R === 'g' ? `<div class="kort"><h2>Gå med i ett hushåll</h2>
      <button class="knapp bred" data-act="skanna">Skanna QR-kod</button>
      <div id="skannyta"></div>
      <label class="mt">…eller klistra in kopplingskoden<textarea id="kodfalt" rows="3" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="HB1.…"></textarea></label>
      <button class="knapp sek bred" data-act="ga-med">Gå med</button></div>` : ''}`;
  const med = medlemmar(R);
  return `<h1>Delning – ${namn}</h1>
    <div class="kort"><table class="lista-tabell">
      <tr><td>Status</td><td class="n">${esc(Synk.status[R] || 'Väntar')}</td></tr>
      <tr><td>Senast synkad</td><td class="n">${Store.meta['senastSynk:' + R] ? new Date(Store.meta['senastSynk:' + R]).toLocaleString('sv-SE', { dateStyle: 'short', timeStyle: 'short' }) : '–'}</td></tr>
      <tr><td>Medlemmar</td><td class="n">${med.map(m => esc(m.namn)).join(', ')}</td></tr></table>
      <button class="knapp bred" data-act="synka">Synka nu</button></div>
    <div class="kort"><h2>Bjud in en telefon</h2>
      <p class="dim liten-text">Den andra telefonen öppnar Hembudget → Mer → Konton → <b>Skanna QR-kod</b>. Koden gäller bara <b>${namn}</b> – inga andra konton. Visa den bara för den som ska vara med.</p>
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

/* Kanaler: 'p' = privat backup (bara din nyckel, även egna privata konton), 'g' = gemensamt hushåll,
   och en kanal per eget delat konto (egen nyckel, egna medlemmar – helt separat). */
const kanalMeta = r => r === 'p' ? 'privat' : r === 'g' ? 'hushall' : 'hushall:' + r;
const kanalSeq = r => r === 'p' ? 'pseq' : r === 'g' ? 'seq' : 'seq:' + r;
const tillhor = (kn, id) => kn === 'p' ? id.startsWith('p:') : kn === 'g' ? !id.startsWith('p:') && !RID.test(id) : id.startsWith('x' + kn + ':');
const kanaler = () => ['p', 'g', ...egnaRum().filter(x => x.delad).map(x => x.id)].filter(kn => Store.meta[kanalMeta(kn)]);
const Synk = {
  status: {}, klass: '', k: {}, kor: false, igen: false, timer: null,

  async init() {
    const url = window.HB_CONFIG?.syncUrl;
    if (!Store.meta.privat && url) {   // privat backup slås på automatiskt med en egen nyckel
      await Store.setMeta('privat', { id: b64u.enc(crypto.getRandomValues(new Uint8Array(16))), nyckel: b64u.enc(crypto.getRandomValues(new Uint8Array(32))), url });
      await Store._skriv([...Store.recs.values()].filter(r => r.id.startsWith('p:') && r.v !== V0).map(r => ({ ...r, dirty: 1 })));
    }
    for (const kn of kanaler()) this.k[kn] = await Krypto.nycklar(Store.meta[kanalMeta(kn)].nyckel);
    this.visa();
    document.addEventListener('visibilitychange', () => { if (!document.hidden) this.nu(); });
    window.addEventListener('online', () => this.nu());
    setInterval(() => { if (!document.hidden) this.nu(); }, 60000);
    this.nu();
  },
  visa() {
    const el = $('#synkstatus'), delat = arDelat(R), kn = delat ? R : 'p', aktiv = Store.meta[kanalMeta(kn)];
    el.className = aktiv ? this.klass : '';
    el.textContent = !aktiv ? (delat ? 'Ej delad' : '') : this.klass === 'ok' ? (delat ? 'Synkad' : 'Säkrad') : this.klass === 'fel' ? 'Offline' : 'Synkar…';
  },
  snart() { clearTimeout(this.timer); this.timer = setTimeout(() => this.nu(), 1500); },
  async nu() {
    if (this.kor) { this.igen = true; return; }
    const aktiva = kanaler().filter(kn => this.k[kn]);
    if (!aktiva.length) return;
    this.kor = true; let andrat = false, fel = false;
    this.klass = ''; this.visa();
    for (const kn of aktiva) {
      const h = Store.meta[kanalMeta(kn)];
      try {
        andrat = (await this.hamta(kn, h)) || andrat;
        await this.skicka(kn, h);
        andrat = (await this.hamta(kn, h)) || andrat;
        this.status[kn] = 'Synkad ' + new Date().toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' });
        if (kn !== 'p') await Store.setMeta('senastSynk:' + kn, Date.now());
      } catch (e) {
        console.warn('Synk', kn, e); fel = true;
        this.status[kn] = navigator.onLine ? 'Kunde inte nå servern (' + e.message + ')' : 'Offline – synkar när nätet är tillbaka';
      }
    }
    this.klass = fel ? 'fel' : 'ok'; this.visa();
    this.kor = false;
    if (andrat) { await Store.standard(); ritaRumval(); rendera(true); Notiser.snart(); }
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
    const k = this.k[kn];
    const smutsiga = [...Store.recs.values()].filter(r => r.dirty && tillhor(kn, r.id));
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
    const k = this.k[kn];
    let andrat = false, mer = true;
    while (mer) {
      const svar = await this.anrop(h, k, '/pull?since=' + (Store.meta[kanalSeq(kn)] || 0));
      const nya = [];
      for (const it of svar.items) {
        let r; try { r = await Krypto.dekryptera(k, it.blob); } catch { continue; }
        if (!r || typeof r.id !== 'string' || !tillhor(kn, r.id)) continue;   // en kanal kan aldrig skriva i en annan
        const lokal = Store.recs.get(r.id);
        if (!lokal || r.v > lokal.v) nya.push({ id: r.id, t: r.t, d: r.d || {}, v: r.v, del: r.del ? 1 : 0, dirty: 0 });
      }
      if (nya.length) { await Store._skriv(nya); andrat = true; }
      if (svar.items.length) await Store.setMeta(kanalSeq(kn), svar.items[svar.items.length - 1].seq);
      mer = svar.more;
    }
    return andrat;
  },
  async anslut(kn, h) {
    const k = await Krypto.nycklar(h.nyckel);
    await this.anrop(h, k, '/pull?since=0&limit=1');   // fel adress/nyckel upptäcks direkt
    this.k[kn] = k;
    await Store.setMeta(kanalMeta(kn), h);
    await Store.setMeta(kanalSeq(kn), 0);
    await Store._skriv([...Store.recs.values()].filter(r => r.v !== V0 && tillhor(kn, r.id)).map(r => ({ ...r, dirty: 1 })));
    await this.nu();
    if (kn !== 'p') await registreraMedlem();
  },
  async koppla(kn) {
    await Store.delMeta(kanalMeta(kn)); await Store.delMeta(kanalSeq(kn)); delete this.k[kn]; this.visa();
  },
  kod(kn) {
    const h = Store.meta[kanalMeta(kn)], url = b64u.enc(te.encode(h.url));
    return kn === 'p' ? `HBP1.${h.id}.${h.nyckel}.${url}` : kn === 'g' ? `HB1.${h.id}.${h.nyckel}.${url}` : `HBR1.${kn}.${h.id}.${h.nyckel}.${url}`;
  },
  /** Tolkar en kopplingskod. typ: 'g' hushåll, 'p' privat återställning, 'r' eget delat konto. */
  tolka(kod) {
    const m = String(kod).trim().match(/^(HBP1|HB1|HBR1\.([a-z0-9]{6}))\.([A-Za-z0-9_-]{22})\.([A-Za-z0-9_-]{43})\.([A-Za-z0-9_-]+)$/);
    if (!m) throw new Error('Koden känns inte igen');
    const url = td.decode(b64u.dec(m[5]));
    if (!/^https?:\/\//.test(url)) throw new Error('Felaktig serveradress i koden');
    return { typ: m[1] === 'HBP1' ? 'p' : m[1] === 'HB1' ? 'g' : 'r', rid: m[2] || null, id: m[3], nyckel: m[4], url };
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
      if (res && /^HBR?1\./.test(res.data)) { stoppaSkanner(); $('#kodfalt').value = res.data; await gaMed(res.data); return; }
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
    if (h.typ === 'p') throw new Error('Det där är en privat återställningskod – den används under Privat → Mer → Profil');
    toast('Ansluter…');
    if (h.typ === 'g') { if (!harG()) await Store.spara('rum', 'p:rum:g', { namn: 'Gemensamt', delad: true, skapad: 0 }); await Store.standard(); await Synk.anslut('g', h); ritaRumval(); vaxlaRum('g', false); }
    else {
      if (!egnaRum().some(x => x.id === h.rid)) await Store.spara('rum', 'p:rum:' + h.rid, { namn: 'Delat konto', delad: true, skapad: Date.now() });
      await Store.standard();
      await Synk.anslut(h.rid, h); ritaRumval(); vaxlaRum(h.rid, false);
    }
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
    const pre = blandad ? '' : P(R);           // fil utan konton (t.ex. från datorn) läses in i kontot du står i
    const tillRum = id => (!id || blandad) ? id : pre + id;
    const recs = data.records.filter(r => r.id && r.t).map(r => {
      const d = { ...(r.d || {}) };
      if (!blandad && pre) { if (d.kat) d.kat = tillRum(d.kat); if (d.fast) d.fast = tillRum(d.fast); }
      if (!blandad && R !== 'g' && d.typ === 'utgift') d.typ = 'rorlig';
      const sid = String(r.id);
      const id = !blandad && sid.startsWith('tx:f:fast:') ? `${pre}tx:f:${pre}fast:` + sid.slice(10) : tillRum(sid);   // fasta bokningar följer med
      return { id, t: r.t, d, v: Store.nyV(), del: r.del ? 1 : 0, dirty: 1 };
    });
    await Store.putMany(recs);
    toast(`${recs.length} poster inlästa.`); location.hash = '#/oversikt';
  } catch (e) { toast('Kunde inte läsa filen: ' + e.message); }
}
async function exempeldata() {
  const rnd = mulberry(R === 'p' ? 42 : 7), recs = [], P0 = P();
  const put = (id, t, d) => recs.push(Store.ny(P0 + id, t, d));
  const ar = new Date().getFullYear(), fran = periodIntervall(`${ar}-01`)[0];
  const tx = (datum, belopp, kat, text, extra = {}) => put('tx:' + uuid(), 'tx', { datum, belopp, kat: P0 + 'kat:' + kat, text, fast: null, ...extra });
  const serie = (namn, belopp, dragdag, intervall, startmanad, kat, extra = {}) => put('fast:' + uuid(), 'fast', { namn, belopp, dragdag, intervall, startmanad,
    kat: kat.startsWith('!') ? kat.slice(1) : P0 + 'kat:' + kat, aktiv: true, fran, antal: null, notis: [], notisDev: Store.dev, agare: Store.dev, ...extra });
  const budget = R === 'p' ? { mat: 1500, 'bransle-transport': 1500, noje: 1200, klader: 600, 'lakemedel-halsa': 300, 'resa-semester': 1000, ovrigt: 500, abonnemang: 800 }
    : { boende: 10600, mat: 5500, transport: 800, forsakringar: 600, abonnemang: 900, 'noje-restaurang': 1200, ovrigt: 800 };
  for (const k of Store.alla('kat')) { const b = budget[k.id.replace(P0 + 'kat:', '')]; if (b) put(k.id.replace(P0, ''), 'kat', { namn: k.namn, typ: normTyp(k.typ, k.id), budget: b, lankad: !!k.lankad }); }
  const d = parseDatum(periodIntervall(`${ar}-01`)[0]), slut = idag();
  const om = n => { const x = new Date(); x.setDate(x.getDate() + n); return iso(x); };
  if (R === 'p') {
    put('plan:' + uuid(), 'plan', { belopp: 32000, fran: `${ar - 1}-12-01` });
    put(`avvik:${ar}-03`, 'avvik', { period: `${ar}-03`, belopp: 28400, kommentar: 'Sjuk 3 dagar' });
    put(`avvik:${ar}-07`, 'avvik', { period: `${ar}-07`, belopp: 24500, kommentar: 'Tjänstledig 1 vecka' });
    const r0 = deladeRum()[0];        // länkade överföringar bara om det finns ett delat konto
    if (r0) {
      if (Store.get(P(r0) + 'kat:hushallskassan')) serie('Till hushållskassan', 13000, 25, 'manad', 1, '!' + P(r0) + 'kat:hushallskassan');
      if (Store.get(P(r0) + 'kat:gemensamt-sparande')) serie('Gemensamt sparande', 1500, 25, 'manad', 1, '!' + P(r0) + 'kat:gemensamt-sparande');
      if (Store.get(P(r0) + 'kat:gemensam-semester')) serie('Semesterpotten', 800, 25, 'manad', 1, '!' + P(r0) + 'kat:gemensam-semester');
    }
    serie('Barnbidrag', 1250, 20, 'manad', 1, 'barnbidrag');
    serie('Mobil', 299, 27, 'manad', 1, 'abonnemang', { notis: [{ dagar: 1, klock: '18:00' }] });
    serie('Gym', 399, 1, 'manad', 1, 'abonnemang');
    serie('Månadssparande', 3000, 25, 'manad', 1, 'sparkonto');
    const tre = flytta(aktuellPeriod('p'), -2);
    serie('Glasögon (avbetalning)', 450, 28, 'manad', 1, 'lakemedel-halsa', { fran: periodIntervall(tre, 'p')[0], antal: 3 });
    [['Circle K', 'bransle-transport'], ['Apotek', 'lakemedel-halsa'], ['SJ', 'resa-semester']].forEach(([n, k]) => put('regel:' + uuid(), 'regel', { nyckelord: n, kat: P0 + 'kat:' + k }));
    for (; iso(d) <= slut; d.setDate(d.getDate() + 1)) {
      const s = iso(d), wd = d.getDay();
      if (wd === 3 && rnd() < 0.7) tx(s, 80 + Math.floor(rnd() * 200), 'mat', 'Lunch');
      if (wd === 6 && rnd() < 0.5) tx(s, 200 + Math.floor(rnd() * 600), 'noje', ['Bio', 'Pub', 'Konsert'][Math.floor(rnd() * 3)]);
      if (d.getDate() === 5 || d.getDate() === 19) tx(s, 550 + Math.floor(rnd() * 250), 'bransle-transport', 'Circle K');
      if (d.getDate() === 12 && rnd() < 0.5) tx(s, 150 + Math.floor(rnd() * 1050), 'klader', 'Kläder');
      if (d.getDate() === 9 && rnd() < 0.3) tx(s, 90 + Math.floor(rnd() * 300), 'lakemedel-halsa', 'Apotek');
    }
    [[`${ar}-06-20`, 4200, 'resa-semester', 'Sommarresa'], [`${ar}-10-10`, 2800, 'klader', 'Vinterjacka'], [`${ar}-05-12`, 1800, 'forsaljning', 'Sålde cykel (Blocket)']].forEach(([dt, b, k, t]) => { if (dt <= slut) tx(dt, b, k, t); });
    tx(om(4), 1200, 'lakemedel-halsa', 'Tandläkare', { kommande: true, betald: false, notis: [{ tid: om(3) + 'T18:00' }, { tid: om(4) + 'T08:00' }], notisDev: Store.dev, agare: Store.dev });
  } else {
    put('medlem:demo-partner', 'medlem', { namn: 'Partner', dev: 'demo-partner' });
    put(`plan:${Store.dev}:${P0}kat:hushallskassan`, 'plan', { belopp: 13000, vem: Store.dev, namn: profilnamn(), kat: P0 + 'kat:hushallskassan' });
    put(`plan:demo-partner:${P0}kat:hushallskassan`, 'plan', { belopp: 13000, vem: 'demo-partner', namn: 'Partner', kat: P0 + 'kat:hushallskassan' });
    put(`plan:${Store.dev}:${P0}kat:gemensamt-sparande`, 'plan', { belopp: 1500, vem: Store.dev, namn: profilnamn(), kat: P0 + 'kat:gemensamt-sparande' });
    serie('Hyra', 9200, 28, 'manad', 1, 'boende'); serie('El', 900, 30, 'manad', 1, 'boende');
    serie('Bredband', 449, 27, 'manad', 1, 'abonnemang'); serie('Streaming', 149, 3, 'manad', 1, 'abonnemang');
    serie('Hemförsäkring', 1050, 1, 'kvartal', 1, 'forsakringar'); serie('Buffert årskostnader', 1500, 25, 'manad', 1, 'buffert-arskostnader');
    [['ICA', 'mat'], ['Willys', 'mat'], ['Coop', 'mat']].forEach(([n, k]) => put('regel:' + uuid(), 'regel', { nyckelord: n, kat: P0 + 'kat:' + k }));
    for (; iso(d) <= slut; d.setDate(d.getDate() + 1)) {
      const s = iso(d), wd = d.getDay();
      if (wd === 2 || wd === 5) tx(s, 450 + Math.floor(rnd() * 500), 'mat', ['ICA Maxi', 'Willys', 'Coop'][Math.floor(rnd() * 3)]);
      if (d.getDate() === 25) { tx(s, 13000, 'hushallskassan', 'Insättning', { fran: 'Partner', franDev: 'demo-partner' }); tx(s, 1000, 'gemensamt-sparande', 'Sparande', { fran: 'Partner', franDev: 'demo-partner' }); }
      if (wd === 6 && rnd() < 0.3) tx(s, 300 + Math.floor(rnd() * 600), 'noje-restaurang', 'Restaurang');
    }
    [[`${ar}-04-18`, 6490, 'ovrigt', 'Diskmaskin']].forEach(([dt, b, k, t]) => { if (dt <= slut) tx(dt, b, k, t); });
    tx(om(6), 2400, 'ovrigt', 'Kommunal avgift (faktura)', { kommande: true, betald: false, notis: [], notisDev: Store.dev, agare: Store.dev });
  }
  await Store.putMany(recs);
  for (const r of allaRum()) { const nu = aktuellPeriod(r); for (let i = 12; i >= 0; i--) await bokforFasta(flytta(nu, -i), r); }
}
function mulberry(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

// ---------------------------------------------------------------- notiser (Web Push via synkservern)
/* Servern får bara ett slumpat id och en tidpunkt. Texten sparas i telefonen (IndexedDB) och
   service workern slår upp den när pushen kommer – servern ser aldrig vad notisen handlar om. */
const serverUrl = () => (Store.meta.privat || Store.meta.hushall || {}).url || window.HB_CONFIG?.syncUrl || '';
function hashId(s) {   // FNV-1a 52 bitar -> base36
  let h1 = 0x811c9dc5, h2 = 0x01000193;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); h1 = Math.imul(h1 ^ c, 16777619) >>> 0; h2 = Math.imul(h2 ^ c, 2246822519) >>> 0; }
  return 'n' + h1.toString(36) + (h2 & 0xfffff).toString(36);
}
const vid = (datum, klock) => new Date(`${datum}T${klock || '09:00'}`);
/** Återkommande notis: 'fore' = dagen före, 'drag' = samma dag, '1'–'28' = den dagen i dragningens månad, 'sista' = sista dagen. */
function notisTid(dd, n) {
  const [y, m] = dd.split('-').map(Number);
  if (n.dagar !== undefined && !n.dag) { const x = vid(dd, n.klock); x.setDate(x.getDate() - Number(n.dagar || 0)); return x; }
  if (n.dag === 'fore') { const x = vid(dd, n.klock); x.setDate(x.getDate() - 1); return x; }
  if (n.dag === 'sista') return vid(`${y}-${pad(m)}-${pad(dagarIManad(y, m))}`, n.klock);
  if (/^\d+$/.test(String(n.dag))) return vid(`${y}-${pad(m)}-${pad(Math.min(Number(n.dag), dagarIManad(y, m)))}`, n.klock);
  return vid(dd, n.klock);
}
const Notiser = {
  timer: null,
  stod: () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window,
  installerad: () => navigator.standalone === true || matchMedia('(display-mode: standalone)').matches,
  paslagen: () => !!Store.meta.push && 'Notification' in window && Notification.permission === 'granted',
  kanSlasPa() { return this.stod() && !!serverUrl() && (this.installerad() || !/iPhone|iPad/.test(navigator.userAgent)); },
  statusText() {
    if (!this.stod() || (/iPhone|iPad/.test(navigator.userAgent) && !this.installerad()))
      return 'Notiser kräver att appen är <b>tillagd på hemskärmen</b> och öppnad därifrån (iOS 16.4 eller senare).';
    if (!serverUrl()) return 'Notiser kräver en synkserver.';
    if (Notification.permission === 'denied') return 'Notiser är blockerade. Slå på dem under iPhone-inställningar → Notiser → Budget.';
    return this.paslagen() ? '✓ Notiser är påslagna på den här telefonen.' : 'Notiser är avstängda på den här telefonen.';
  },
  async aktivera() {
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') throw new Error('Notiser tilläts inte');
    await this.prenumerera(true);
    await registreraMedlem();
    await this.synka();
  },
  /** Registrerar (eller förnyar) telefonens push-prenumeration hos servern. */
  async prenumerera(nyKanSkapas) {
    const reg = await navigator.serviceWorker.ready;
    const url = serverUrl().replace(/\/$/, '');
    const { publicKey } = await (await fetch(url + '/push/nyckel', { cache: 'no-store' })).json();
    let sub = await reg.pushManager.getSubscription();
    if (sub) { const k = new Uint8Array(sub.options.applicationServerKey || []); if (b64u.enc(k) !== publicKey) { await sub.unsubscribe(); sub = null; } }
    if (!sub) sub = nyKanSkapas ? await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64u.dec(publicKey) })
      : await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64u.dec(publicKey) }).catch(() => null);
    if (!sub) return;
    const hex = () => [...crypto.getRandomValues(new Uint8Array(32))].map(b => pad(b.toString(16))).join('');
    const push = { dev: b64u.enc(crypto.getRandomValues(new Uint8Array(16))), tok: hex(), ...(Store.meta.push || {}) };
    if (!push.deltok) push.deltok = hex();
    const r = await fetch(url + '/push/prenumerera', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dev: push.dev, tok: push.tok, deltok: push.deltok, sub: sub.toJSON(), avsandare: location.origin + location.pathname }) });
    if (!r.ok) throw new Error('Servern svarade ' + r.status);
    await Store.setMeta('push', push); await Store.delMeta('notisSig');
  },
  /** Vid varje start: håll prenumerationen färsk (iOS kan byta ut den). */
  async fornya() {
    if (!Store.meta.push || !this.stod() || Notification.permission !== 'granted' || !serverUrl()) return;
    try { await this.prenumerera(false); await registreraMedlem(); } catch (e) { console.warn('Notiser', e); }
  },
  async test() {
    const p = Store.meta.push;
    const r = await fetch(serverUrl().replace(/\/$/, '') + '/push/test', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dev: p.dev, tok: p.tok }) });
    if (!r.ok) throw new Error('Servern svarade ' + r.status);
  },
  /** Alla kommande notiser för den här telefonen (90 dagar framåt). */
  /** Vem i ett delat konto ska få notis för en post? Äldre poster: den som skapade den. */
  mottagare(x) { return Array.isArray(x.notisTill) && x.notisTill.length ? x.notisTill : [x.notisDev || x.agare]; },
  /** Kommande notiser (90 dagar) för en viss medlem (dev) i de angivna kontona. */
  berakna(dev = Store.dev, rumLista = allaRum()) {
    const ut = [], nu = Date.now(), grans = nu + 90 * 864e5;
    const add = (nyckel, nar, titel, text) => { const t = nar.getTime(); if (t > nu && t < grans) ut.push({ id: hashId(nyckel + '|' + t), tid: t, titel, text }); };
    for (const r of rumLista) {
      const delat = arDelat(r);
      if (!delat && dev !== Store.dev) continue;                  // privata konton: bara den egna telefonen
      const galler = x => !delat || this.mottagare(x).includes(dev);
      const var_ = delat ? ` (${rumNamn(r)})` : '';
      for (const t of Store.alla('tx', r)) {
        if (t.lank || (t.kommande && t.betald) || !galler(t)) continue;
        const namn = t.text || katNamn(t.kat), manuell = t.kommande && !t.betald, notiser = t.notis || [];
        notiser.forEach((n, i) => n.tid && add(t.id + 'n' + i, new Date(n.tid), manuell ? 'Manuell betalning' : 'Påminnelse',
          `${namn} – ${kr(t.belopp)} ${manuell ? 'ska betalas' : 'dras'} ${datumText(t.datum)}${var_}.`));
        if (manuell && !notiser.length) add(t.id + 'auto', vid(t.datum, '09:00'), 'Manuell betalning idag', `${namn} – ${kr(t.belopp)} ska betalas idag${var_}.`);
      }
      for (const f of Store.alla('fast', r)) {
        if (!f.aktiv || !galler(f)) continue;
        let p = aktuellPeriod(r);
        for (let i = 0; i < 4; i++, p = flytta(p, 1)) {
          if (!serieGaller(f, p, r)) continue;
          const dd = dragdatum(f, p, r), typ = katInfo(f.kat).typ;
          (f.notis || []).forEach((n, j) => add(f.id + p + 'n' + j, notisTid(dd, n), 'Påminnelse',
            `${f.namn} – ${kr(f.belopp)} ${typ === 'inkomst' || (typ === 'insattning' && r !== 'p') ? 'väntas' : 'dras'} ${datumText(dd)}${var_}.`));
          if (f.antal && !f.klar && p === slutPeriod(f, r)) add(f.id + 'slut', vid(dd, '09:00'), 'Dags att uppdatera',
            `${f.namn}: sista månaden med ${kr(f.belopp)}. Öppna Hembudget och uppdatera beloppet.`);
        }
      }
    }
    return ut.sort((a, b) => a.tid - b.tid).slice(0, 150);
  },
  snart() { clearTimeout(this.timer); this.timer = setTimeout(() => this.synka().catch(e => console.warn('Notiser', e)), 2000); },
  async synka() {
    const lista = this.berakna();
    await Store.setMeta('notiser', lista);
    const push = Store.meta.push, url = serverUrl().replace(/\/$/, '');
    if (!push || !url) return;
    const post = (vag, body) => fetch(url + vag, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const sig = JSON.stringify(lista.map(n => [n.id, n.tid]));
    if (sig !== Store.meta.notisSig) {
      const r = await post('/push/schema', { dev: push.dev, tok: push.tok, notiser: lista.map(n => ({ id: n.id, tid: n.tid })) });
      if (r.ok) await Store.setMeta('notisSig', sig);
    }
    // Notiser åt de andra i delade konton – texten krypteras med kontots nyckel, så servern kan inte läsa den
    const signaturer = { ...(Store.meta.notisSigAndra || {}) };
    for (const r of deladeRum().filter(r => Synk.k[r])) {
      for (const m of medlemmar(r).filter(m => m.dev !== Store.dev && m.pushDev && m.deltok)) {
        const andra = this.berakna(m.dev, [r]);
        const nyckel = r + ':' + m.dev, s2 = JSON.stringify(andra.map(n => [n.id, n.tid, n.text]));
        if (signaturer[nyckel] === s2) continue;
        const notiser = await Promise.all(andra.map(async n => ({ id: n.id, tid: n.tid, data: { k: r, c: await Krypto.kryptera(Synk.k[r], { titel: n.titel, text: n.text }) } })));
        const svar = await post('/push/andra', { dev: m.pushDev, deltok: m.deltok, kalla: (push.dev + (r === 'g' ? '' : '-' + r)).slice(0, 64), notiser });
        if (svar.ok) signaturer[nyckel] = s2;
      }
    }
    await Store.setMeta('notisSigAndra', signaturer);
  },
};

// ---------------------------------------------------------------- ark (bottom sheet)
function oppnaArk(html) { $('#ark-innehall').innerHTML = html; $('#ark').hidden = false; document.body.classList.add('ark-oppet'); uppdateraFormular(); const f = $('#ark-innehall input:not([type=checkbox])'); if (f) setTimeout(() => f.focus(), 60); }
function stangArk() { $('#ark').hidden = true; $('#ark-innehall').innerHTML = ''; document.body.classList.remove('ark-oppet'); }

// ---------------------------------------------------------------- router
let renderar = false, renderaIgen = false;
async function rendera(tyst) {
  if (renderar) { renderaIgen = true; return; }
  renderar = true;
  try {
    let [, vy = 'oversikt', arg] = (location.hash || '#/oversikt').split('/');
    if (vy === 'fasta') vy = 'utgifter';
    if (vy === 'hushall' && !arDelat(R)) { if (deladeRum()[0]) vaxlaRum(deladeRum()[0], false); else vy = 'konton'; }
    if (vy === 'profil' && R !== 'p') vaxlaRum('p', false);
    const fn = Vyer[vy] || Vyer.oversikt;
    const scroll = window.scrollY;
    if (vy !== 'hushall') stoppaSkanner();
    donutData = {};
    $('#vy').innerHTML = await fn(arg);
    if (tyst) window.scrollTo(0, scroll);
    const flik = { inkomst: 'mer', kategorier: 'mer', hushall: 'mer', installningar: 'mer', profil: 'mer', konton: 'mer', tema: 'mer', dela: 'mer', import: 'utgifter' }[vy] || vy;
    aktuellVy = vy;
    document.querySelectorAll('#flikar a').forEach(a => a.classList.toggle('aktiv', a.dataset.flik === flik));
    $('#fab').hidden = !['oversikt', 'utgifter', 'inkomster'].includes(vy);
    if (vy === 'dela') { const qr = qrcode(0, 'M'); qr.addData(location.origin + location.pathname); qr.make(); $('#appqr').innerHTML = `<div id="qr">${qr.createSvgTag({ cellSize: 6, margin: 2, scalable: true })}</div>`; }
    const badge = $('#flikar [data-flik=utgifter] .badge'), n = allaRum().reduce((a, r) => a + attBetala(r).length + behoverUppdateras(r).length, 0);
    if (badge) { badge.textContent = n; badge.hidden = !n; }
  } finally {
    renderar = false;
    if (renderaIgen) { renderaIgen = false; rendera(true); }
  }
}
const RUM_IKON = {
  p: '<svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7"/></svg>',
  g: '<svg viewBox="0 0 24 24"><circle cx="8.5" cy="8.5" r="3.3"/><circle cx="16.5" cy="9.5" r="2.8"/><path d="M2 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6M15 14.3c3.6-.4 7 1.6 7 5.7"/></svg>',
  x: '<svg viewBox="0 0 24 24"><rect x="3" y="6" width="18" height="13" rx="2.5"/><path d="M3 10h18M16 14.5h2"/></svg>' };
function ritaRumval() {
  const el = $('#rumval'); if (!el) return;
  el.innerHTML = allaRum().map(r => `<button data-rum="${r}" role="tab" class="${r === R ? 'aktiv' : ''}">${RUM_IKON[r] || RUM_IKON.x}<span>${esc(rumNamn(r))}</span></button>`).join('')
    + `<button class="ny-rum" data-act="till-konton" aria-label="Lägg till konto">＋${allaRum().length === 1 ? '<span>Delat konto</span>' : ''}</button>`;
  el.classList.toggle('manga', allaRum().length > 2);
}
function vaxlaRum(r, rita = true) {
  if (!allaRum().includes(r)) r = 'p';
  R = r; Store.setMeta('rum', r);
  document.body.dataset.rumtyp = r === 'p' ? 'p' : 'g';
  document.querySelectorAll('#rumval button').forEach(b => b.classList.toggle('aktiv', b.dataset.rum === r));
  const aktiv = $('#rumval button.aktiv'); if (aktiv && aktiv.scrollIntoView) aktiv.scrollIntoView({ inline: 'center', block: 'nearest' });
  Synk.visa();
  if (rita) rendera();
}
window.addEventListener('hashchange', () => { stangArk(); window.scrollTo(0, 0); rendera(); });

// ---------------------------------------------------------------- händelser
function uppdateraFormular() {
  const f = $('#utgiftform'); if (!f) return;
  const kat = f.kat.value, kommande = f.kommande && f.kommande.checked, upp = f.upprepa ? f.upprepa.value : '1';
  const li = $('#lank-info');
  if (li) {
    li.hidden = !(R === 'p' && arLank(kat));
    li.innerHTML = (arPott(kat) ? POTT + ' Läggs i en gemensam pott – syns som information i gemensamma kontot.' : LANK + ' Blir en insättning i det gemensamma kontot med ditt namn.') + ' Räknas som utgift här.';
  }
  const onskat = R === 'p' && arLank(kat) ? planForMig(kat) : 0;
  $('#onskad').hidden = !onskat; $('#onskad-belopp').textContent = kr(onskat);
  if ($('#upprepning')) $('#upprepning').hidden = !!kommande;
  const ui = $('#upprepa-info'); if (ui) ui.hidden = !(/^\d+$/.test(upp) && upp !== '1') || kommande;
  const eng = kommande || upp === '1';
  $('.notis-eng', f).hidden = !eng; $('.notis-serie', f).hidden = eng;
  $('.datum-eng', f).hidden = !eng; $('.datum-serie', f).hidden = eng;
  $('#notisfalt').hidden = !f.notis.checked;
}

document.addEventListener('click', async e => {
  const el = e.target.closest('[data-act],[data-p],[data-rapport],[data-tx]:not(form),[data-serie]:not(form),[data-kat]:not(button):not(form),[data-rum]:not(form),[data-seg],[data-stapel]');
  if (!el || el.closest('form') && !el.dataset.act && el.tagName !== 'BUTTON') { if (e.target.id === 'ark') stangArk(); return; }
  if (el.dataset.rum) {
    const vy = (location.hash.split('/')[1] || 'oversikt');
    if (el.dataset.rum !== R) vaxlaRum(el.dataset.rum, false);
    if (vy === 'konton') location.hash = '#/oversikt'; else if (['hushall', 'profil'].includes(vy)) location.hash = '#/mer'; else rendera();
    return;
  }
  if (el.dataset.seg !== undefined) return visaSegment(el.dataset.donut, Number(el.dataset.seg));
  if (el.dataset.stapel !== undefined) return visaStapel(Number(el.dataset.stapel));
  if (el.dataset.p) { vyPeriod[R] = el.dataset.p; return rendera(); }
  if (el.dataset.rapport !== undefined) { if (el.dataset.rapport) location.hash = '#/rapport/' + el.dataset.rapport; return; }
  if (el.dataset.act === undefined) {
    if (el.dataset.tx) { const t = Store.get(el.dataset.tx); const s = t && t.fast ? Store.get(t.fast) : null; return oppnaArk(utgiftFormular(s ? { serie: s, tx: t } : { tx: t })); }
    if (el.dataset.serie) return oppnaArk(utgiftFormular({ serie: Store.get(el.dataset.serie) }));
    if (el.dataset.kat) return oppnaArk(katFormular(Store.get(el.dataset.kat)));
  }
  const act = el.dataset.act, aktivForm = $('#ark-innehall form');
  const andra = async (id, fn) => { const x = Store.get(id); if (!x) return; const { id: _, ...d } = x; fn(d); await Store.spara(Store.recs.get(id).t, id, d); };
  switch (act) {
    case 'stang': return stangArk();
    case 'ny-tx': return oppnaArk(utgiftFormular({ lage: 'utgift' }));
    case 'ny-ink': return oppnaArk(utgiftFormular({ lage: 'inkomst' }));
    case 'till-konton': location.hash = '#/konton'; return;
    case 'ny-kat': return oppnaArk(katFormular());
    case 'ta-bort': await Store.tabort(el.dataset.id); if (!$('#ark').hidden) stangArk(); return rendera(true);
    case 'ta-bort-tx': await Store.tabort(aktivForm.dataset.tx); stangArk(); toast('Borttagen'); return rendera(true);
    case 'ta-bort-serie':
      if (!confirm('Ta bort den återkommande utgiften? Redan bokförda månader ligger kvar.')) return;
      await Store.tabort(aktivForm.dataset.serie); stangArk(); toast('Borttagen'); return rendera(true);
    case 'vaxla-serie': await andra(aktivForm.dataset.serie, d => d.aktiv = !d.aktiv); stangArk(); return rendera(true);
    case 'bara-denna': return oppnaArk(utgiftFormular({ tx: Store.get(el.dataset.id), baraDenna: true }));
    case 'betald': await andra(el.dataset.id, d => { d.betald = true; d.betaldDatum = idag(); }); stangArk(); toast('Markerad som betald'); return rendera(true);
    case 'klar': await andra(el.dataset.id, d => d.klar = true); return rendera(true);
    case 'forlang': {
      const f = Store.get(el.dataset.id), slut = slutPeriod(f, R);
      return oppnaArk(utgiftFormular({ forlanger: f.id, forval: { kat: f.kat, belopp: f.belopp, text: f.namn, upprepa: String(f.antal),
        datum: dragdatum(f, flytta(slut, 1) > aktuellPeriod() ? flytta(slut, 1) : flytta(aktuellPeriod(), 1), R) } }));
    }
    case 'lagg-in-plan': return oppnaArk(utgiftFormular({ forval: { kat: el.dataset.kat, belopp: el.dataset.belopp, upprepa: 'tv', text: katNamn(el.dataset.kat),
      datum: iso(new Date(new Date().getFullYear(), new Date().getMonth(), Math.max(new Date().getDate(), lonedag('p')))) } }));
    case 'anvand-onskad': $('#belopp').value = planForMig($('#txkat').value); return;
    case 'ta-bort-kat': {
      const id = aktivForm.dataset.id;
      if (Store.alla('tx').some(t => t.kat === id) || Store.alla('fast').some(f => f.kat === id) || Store.alla('tx', 'p').some(t => t.kat === id)) { toast('Kategorin används och kan inte tas bort.'); return; }
      await Store.tabort(id); stangArk(); return rendera(true);
    }
    case 'exportera': return exportera();
    case 'aktuell-lon': return oppnaArk(aktuellLonFormular(el.dataset.period));
    case 'tema': { const t = tema(); t[el.dataset.falt] = el.dataset.varde; await Store.setMeta('tema', t); tillampaTema(); return rendera(true); }
    case 'tema-aterstall': await Store.delMeta('tema'); tillampaTema(); return rendera(true);
    case 'dela-app': {
      const url = location.origin + location.pathname;
      try { if (navigator.share) await navigator.share({ title: 'Hembudget', text: 'Hembudget – en enkel budgetapp. Öppna i Safari och lägg till på hemskärmen.', url }); else { await navigator.clipboard.writeText(url); toast('Länken är kopierad'); } } catch { }
      return;
    }
    case 'ta-bort-rum': {
      const rid = el.dataset.id;
      if (!confirm(`Ta bort kontot "${rumNamn(rid)}" från den här telefonen?${rumInfo(rid).delad ? ' De andra i kontot behåller sin data. Länkade utgifter i din privata del blir vanliga utgifter.' : ' Datan raderas.'}`)) return;
      if (rumInfo(rid).delad) { if (Store.meta[kanalMeta(rid)]) await Synk.koppla(rid); }
      else await Store.putMany([...Store.recs.values()].filter(x => rumAv(x.id) === rid && !x.del).map(x => ({ ...x, d: {}, v: Store.nyV(), del: 1, dirty: 1 })));
      await Store.tabort('p:rum:' + rid);
      if (R === rid) vaxlaRum('p', false);
      ritaRumval(); return rendera();
    }
    case 'exempeldata': await exempeldata(); toast('Exempeldata inlagd'); location.hash = '#/oversikt'; return;
    case 'rensa':
      if (!confirm('Radera ALL budgetdata (privat och gemensam) på den här telefonen?')) return;
      indexedDB.deleteDatabase('hembudget'); setTimeout(() => location.reload(), 300); return;
    case 'notiser-pa': try { toast('Slår på notiser…'); await Notiser.aktivera(); toast('Notiser är påslagna'); } catch (err) { toast('Kunde inte slå på notiser: ' + err.message); } return rendera(true);
    case 'testnotis': try { await Notiser.test(); toast('Testnotis skickad'); } catch (err) { toast('Testnotisen misslyckades: ' + err.message); } return;
    case 'skapa-hushall': {
      const url = $('#synkurl').value.trim();
      if (!/^(https:\/\/.+|http:\/\/(localhost|127\.0\.0\.1)(:\d+)?)/.test(url)) { toast('Ange adressen till synkservern (börjar med https://)'); return; }
      const h = { id: b64u.enc(crypto.getRandomValues(new Uint8Array(16))), nyckel: b64u.enc(crypto.getRandomValues(new Uint8Array(32))), url };
      try { toast('Startar delning…'); await Synk.anslut(R, h); await registreraMedlem(); toast('Delningen är startad!'); rendera(); } catch (err) { toast('Kunde inte nå synkservern: ' + err.message); }
      return;
    }
    case 'skanna': return startaSkanner();
    case 'stoppa-skanner': return stoppaSkanner();
    case 'ga-med': return gaMed($('#kodfalt').value);
    case 'visa-qr': return visaQR($('#inbjudan'), Synk.kod(R));
    case 'visa-aterkod': return visaQR($('#aterkod'), Synk.kod('p'));
    case 'dolj': return rendera(true);
    case 'kopiera': try { await navigator.clipboard.writeText(el.dataset.kod); toast('Koden är kopierad'); } catch { toast('Markera koden och kopiera manuellt'); } return;
    case 'synka': await Synk.nu(); toast(Synk.status[R] || 'Klart'); return rendera(true);
    case 'aterstall': try {
      const h = Synk.tolka($('#aterfalt').value);
      if (h.typ !== 'p') throw new Error('Det där är en delningskod, inte en återställningskod');
      toast('Återställer…');
      await Synk.anslut('p', h); toast('Din privata del är återställd'); location.hash = '#/oversikt';
    } catch (err) { toast('Kunde inte återställa: ' + err.message); } return;
    case 'lamna':
      if (!confirm('Koppla bort telefonen från hushållet?')) return;
      await Synk.koppla(R); return rendera();
  }
});

/** Första dragningsdatum för en serie utifrån vald dag (1–28 eller 'sista') och månad (ÅÅÅÅ-MM). */
function forstaDragning(dag, manad) {
  const [y, m] = manad.split('-').map(Number);
  return `${y}-${pad(m)}-${pad(dag === 'sista' ? dagarIManad(y, m) : Math.min(Number(dag), dagarIManad(y, m)))}`;
}
async function sparaUtgift(f, v) {
  const belopp = parseBelopp(v.belopp), kommande = !!v.kommande;
  const valda = [...f.querySelectorAll('input[name=till]:checked')].map(x => x.value);
  const notisTill = arDelat(R) ? (valda.length ? valda : [Store.dev]) : null;
  const upp = f.dataset.bara ? '1' : kommande ? '1' : (v.upprepa || '1');
  const notisPa = !!v.notis;
  const gammalTx = f.dataset.tx ? Store.get(f.dataset.tx) : null, gammalSerie = f.dataset.serie ? Store.get(f.dataset.serie) : null;
  if (upp === '1') {
    if (!v.datum) throw new Error('Välj datum');
    const id = (gammalTx && (!gammalSerie || f.dataset.bara)) ? gammalTx.id : P() + 'tx:' + uuid();
    const notis = notisPa ? [v.n1, v.n2].filter(Boolean).map(tid => ({ tid })) : [];
    await Store.spara('tx', id, { datum: v.datum, belopp, kat: v.kat, text: v.text.trim(), fast: (gammalTx && id === gammalTx.id) ? gammalTx.fast || null : null,
      kommande, betald: kommande ? !!(gammalTx && gammalTx.betald) : false, notis, notisDev: Store.dev, notisTill, agare: (gammalTx && gammalTx.agare) || Store.dev });
    if (gammalSerie && !f.dataset.bara) { const { id: _, ...sd } = gammalSerie; await Store.spara('fast', gammalSerie.id, { ...sd, aktiv: false, klar: true }); }
    return { upp, kommande, datum: v.datum };
  }
  if (!v.manad) throw new Error('Välj första dragning');
  const dag = v.dag === 'sista' ? 'sista' : Number(v.dag || 1);
  const forsta = forstaDragning(String(dag), v.manad);
  const intervall = upp === 'kvartal' ? 'kvartal' : upp === 'ar' ? 'ar' : 'manad', antal = /^\d+$/.test(upp) ? Number(upp) : null;
  const id = gammalSerie ? gammalSerie.id : P() + 'fast:' + uuid();
  const fran = periodIntervall(periodFor(forsta))[0];
  const notis = notisPa ? [{ dag: v.n1dag || 'fore', klock: v.t1 || '18:00' }, { dag: v.n2dag || 'drag', klock: v.t2 || '09:00' }] : [];
  const d = { namn: v.text.trim() || katNamn(v.kat), belopp, dragdag: dag, intervall, startmanad: Number(v.manad.slice(5)), kat: v.kat,
    aktiv: gammalSerie ? gammalSerie.aktiv : true, fran, antal, notis, notisDev: Store.dev, notisTill, agare: (gammalSerie && gammalSerie.agare) || Store.dev, klar: false };
  await Store.spara('fast', id, d);
  if (gammalSerie) {   // redan bokförda dragningar denna och kommande månader får de nya uppgifterna
    const nu = aktuellPeriod(), serie = { id, ...d }, upd = [];
    for (const t of Store.alla('tx').filter(t => t.fast === id)) {
      const per = t.id.split(':').pop(); if (!/^\d{4}-\d{2}$/.test(per) || per < nu) continue;
      const rec = Store.recs.get(t.id);
      upd.push(serieGaller(serie, per, R) ? { ...rec, d: { ...rec.d, datum: dragdatum(serie, per, R), belopp, kat: v.kat, text: d.namn }, v: Store.nyV(), dirty: 1 }
        : { ...rec, d: {}, v: Store.nyV(), del: 1, dirty: 1 });
    }
    if (upd.length) await Store.putMany(upd);
  }
  if (gammalTx && !gammalSerie) await Store.tabort(gammalTx.id);        // engångspost gjord återkommande
  if (f.dataset.forlanger) { const o = Store.get(f.dataset.forlanger); if (o) { const { id: _, ...od } = o; od.klar = true; await Store.spara('fast', o.id, od); } }
  await bokforAlla(periodFor(forsta));
  return { upp, kommande, datum: forsta };
}

document.addEventListener('submit', async e => {
  e.preventDefault();
  const f = e.target, v = Object.fromEntries(new FormData(f));
  try {
    if (f.classList.contains('namnbyte')) {
      const r = f.dataset.rumnamn, namn = v.namn.trim(); if (!namn) return;
      await Store.spara('inst', (r === 'g' ? '' : P(r)) + 'inst:kontonamn', { varde: namn });
      if (r !== 'g') { const x = Store.get('p:rum:' + r); if (x) { const { id: _, ...d } = x; await Store.spara('rum', 'p:rum:' + r, { ...d, namn }); } }
      ritaRumval(); toast('Namnet är sparat'); return rendera(true);
    }
    switch (f.id) {
      case 'namnform': {
        await Store.spara('inst', 'p:inst:namn', { varde: v.namn.trim() });
        $('#namnruta').remove(); document.body.classList.remove('ark-oppet');
        await registreraMedlem(); toast('Välkommen ' + v.namn.trim() + '!'); break;
      }
      case 'nyttrumform': {
        let rid; do { rid = Array.from(crypto.getRandomValues(new Uint8Array(6)), b => 'abcdefghijklmnopqrstuvwxyz0123456789'[b % 36]).join(''); } while (allaRum().includes(rid));
        const delad = !!v.delad, namn = v.namn.trim();
        await Store.spara('rum', 'p:rum:' + rid, { namn, delad, skapad: Date.now() });
        await Store.standard();
        await Store.spara('inst', P(rid) + 'inst:kontonamn', { varde: namn });
        ritaRumval(); vaxlaRum(rid, false);
        if (delad && serverUrl()) {
          try { await Synk.anslut(rid, { id: b64u.enc(crypto.getRandomValues(new Uint8Array(16))), nyckel: b64u.enc(crypto.getRandomValues(new Uint8Array(32))), url: serverUrl() }); }
          catch (err) { toast('Kontot skapades men delningen kunde inte startas: ' + err.message); }
          location.hash = '#/hushall';
        } else location.hash = '#/oversikt';
        toast(`Kontot "${namn}" är skapat`); return;
      }
      case 'utgiftform': {
        const { upp, kommande, datum } = await sparaUtgift(f, v);
        stangArk(); if (upp === '1') vyPeriod[R] = periodFor(datum);
        toast(kommande ? 'Sparad som manuell betalning' : upp !== '1' ? 'Återkommande post sparad' : R === 'p' && arLank(v.kat) ? 'Sparad – skickad till ' + rumNamn(rumAv(v.kat)) : 'Sparad');
        break;
      }
      case 'katform': {
        const id = f.dataset.id || P() + 'kat:' + uuid();
        await Store.spara('kat', id, { namn: v.namn.trim(), typ: v.typ, budget: v.budget ? parseBelopp(v.budget) : 0, lankad: arDelat(R) && v.typ === 'insattning' && !!v.lankad });
        stangArk(); break;
      }
      case 'planform':
        if (R !== 'p') { const m = medlemmar(R).find(x => x.dev === v.vem);
          await Store.spara('plan', `${P()}plan:${v.vem}:${v.kat}`, { belopp: parseBelopp(v.belopp), vem: v.vem, namn: m ? m.namn : '', kat: v.kat }); }
        else await Store.spara('plan', 'p:plan:' + uuid(), { belopp: parseBelopp(v.belopp), fran: v.fran });
        toast('Sparad'); break;
      case 'avvikform':
        if (!String(v.belopp).trim()) { await Store.tabort('p:avvik:' + v.period); toast('Beräknad lön används'); }
        else { await Store.spara('avvik', 'p:avvik:' + v.period, { period: v.period, belopp: parseBelopp(v.belopp), kommentar: v.kommentar.trim() }); toast('Aktuell lön sparad'); }
        if (f.dataset.sheet) stangArk(); break;
      case 'regelform': await Store.spara('regel', P() + 'regel:' + uuid(), { nyckelord: v.nyckelord.trim(), kat: v.kat }); break;
      case 'profilform': await Store.spara('inst', 'p:inst:namn', { varde: v.namn.trim() }); await registreraMedlem(); toast('Sparat'); break;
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
  if (e.target.id === 'txkat') {
    const f = $('#utgiftform'), opt = e.target.selectedOptions[0];
    if (f && f.upprepa && !f.upprepa.dataset.rord) f.upprepa.value = opt && opt.dataset.typ === 'fast' ? 'tv' : '1';
    uppdateraFormular();
  }
  if (e.target.id === 'upprepa') { e.target.dataset.rord = '1'; uppdateraFormular(); }
  const uf = $('#utgiftform');
  if (uf && e.target.form === uf && (e.target.name === 'n1' || e.target.name === 'n2')) e.target.dataset.rord = '1';
  if (uf && e.target.form === uf && e.target.name === 'datum' && e.target.value) {   // flytta notisernas förval med datumet
    const x = parseDatum(e.target.value); x.setDate(x.getDate() - 1);
    if (!uf.n1.dataset.rord) uf.n1.value = iso(x) + 'T18:00';
    if (!uf.n2.dataset.rord) uf.n2.value = e.target.value + 'T09:00';
  }
  if (['kommande', 'notisval'].includes(e.target.id)) {
    uppdateraFormular();
    if (e.target.id === 'notisval' && e.target.checked && !Notiser.paslagen() && Notiser.kanSlasPa())
      Notiser.aktivera().then(() => { toast('Notiser är påslagna'); const n = $('#notisfalt .notis.varning'); if (n) n.remove(); }).catch(err => toast('Notiser: ' + err.message));
  }
  if (e.target.id === 'kattyp') {
    const l = $('#lankval'); if (l) l.hidden = e.target.value !== 'insattning';
    const p = $('#pottinfo'); if (p) p.hidden = e.target.value !== 'pott';
  }
});
document.addEventListener('input', e => {
  if (e.target.id === 'antal') { antalManader = Number(e.target.value); $('#antal-text').innerHTML = antalText(valdPeriod()); $('#summerat-inner').innerHTML = summeratInnehall(valdPeriod()); }
});
let aktuellVy = 'oversikt';
$('#fab').addEventListener('click', () => oppnaArk(utgiftFormular({ lage: aktuellVy === 'inkomster' ? 'inkomst' : 'utgift' })));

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
    tillampaTema();
    await Store.open();
    // Det gemensamma kontot finns bara kvar för de som redan använder det – nya användare börjar med bara Privat.
    if (!Store.recs.has('p:rum:g') && (Store.meta.hushall || [...Store.recs.values()].some(x => rumAv(x.id) === 'g' && x.v !== V0 && !x.del && x.t !== 'medlem')))
      await Store.spara('rum', 'p:rum:g', { namn: 'Gemensamt', delad: true, skapad: 0 });
    tillampaTema();
    ritaRumval();
    vaxlaRum(Store.meta.rum || 'p', false);
    // bokför fasta poster ett år bakåt i alla konton, så att länkade överföringar alltid finns i gemensamt
    for (const r of allaRum()) { const nu = aktuellPeriod(r); for (let i = 12; i >= 0; i--) await bokforFasta(flytta(nu, -i), r); }
    await rendera();
    if (!Store.get('p:inst:namn')) visaNamnRuta();
    await Synk.init();
    initUppdateringar();
    await registreraMedlem();
    await Notiser.fornya();
    Notiser.snart();
  } catch (e) {
    $('#vy').innerHTML = `<div class="notis varning">Appen kunde inte starta: ${esc(e.message)}</div>`;
    console.error(e);
  }
})();
