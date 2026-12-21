// Matndan narsa va sonlarni ajratish: "3 kom 12 dona lesa 23 taxta", "lesa 3 komplekt 12 dona, taxta 23",
// "o'zim lesa 5 sherbek lesa 8", "hammasi", "0". Firebase'siz — testlanadi (tests/parse.test.ts).

export function norm(s: string): string {
  return s.toLowerCase()
    .replace(/[‘’ʻʼ`´]/g, "'")
    .replace(/(\d)([a-z'])/g, '$1 $2').replace(/([a-z'])(\d)/g, '$1 $2')
    .replace(/[^0-9a-zа-яёўқғҳ' ]+/g, ' ')
    .replace(/\s+/g, ' ').trim();
}
const words = (s: string) => norm(s).split(' ').filter(Boolean);

const SET_U = new Set(['k', 'kom', 'komp', 'kompl', 'komplek', 'komplekt', 'komplektni', 'komplekti', 'kompilekt', 'kamplekt', 'kmp']);
const PCS_U = new Set(['dona', 'ta', 'tasi', 'donasi', 'donani', 'dn']);
const ALL_W = new Set(['hammasi', 'hammasini', 'hamma', 'barchasi', 'hammasi qaytdi']);
const ZERO_W = new Set(["yo'q", 'yoq', 'hech', 'hechnarsa', 'hech narsa']);
const FILL = new Set(['va', 'qaytdi', 'qaytardi', 'berildi', 'berdim', 'qoshimcha', "qo'shimcha", 'ham', 'yana', 'oldi', 'keldi', 'qaytgan', 'jami']);

export interface Opt { key: string; name: string; setSize: number }
export interface Parsed { qty: Map<string, number>; all: boolean; zero: boolean; errors: string[] }

function wordMatch(t: string, w: string): boolean {
  if (t === w) return true;
  return w.length >= 3 && t.startsWith(w) && t.length - w.length <= 4; // lesani, taxtalar, padondan
}
/** i-pozitsiyada qaysi nom boshlanadi (eng uzun nom birinchi). */
function nameAt(ws: string[], i: number, opts: Opt[]): { opt: Opt; len: number } | null {
  let best: { opt: Opt; len: number } | null = null;
  for (const o of opts) {
    const nw = words(o.name);
    if (!nw.length || i + nw.length > ws.length) continue;
    if (nw.every((w, j) => wordMatch(ws[i + j], w)) && (!best || nw.length > best.len)) best = { opt: o, len: nw.length };
  }
  return best;
}

/** Bitta egasining ro'yxatiga nisbatan matnni o'qiydi. Natija — dona hisobida. */
export function parseItems(text: string, opts: Opt[]): Parsed {
  const ws = words(text);
  const res: Parsed = { qty: new Map(), all: false, zero: false, errors: [] };
  const joined = ws.join(' ');
  if (!ws.length) { res.errors.push('Bo‘sh xabar'); return res; }
  if (ALL_W.has(joined) || ws.every(w => ALL_W.has(w) || FILL.has(w))) { res.all = true; return res; }
  if (joined === '0' || ZERO_W.has(joined)) { res.zero = true; return res; }
  type Tok = { k: 'num'; n: number } | { k: 'set' } | { k: 'pcs' } | { k: 'name'; o: Opt };
  const toks: Tok[] = [];
  for (let i = 0; i < ws.length;) {
    const w = ws[i];
    if (/^\d+$/.test(w)) { toks.push({ k: 'num', n: Number(w) }); i++; continue; }
    const nm = nameAt(ws, i, opts);
    if (nm) { toks.push({ k: 'name', o: nm.opt }); i += nm.len; continue; }
    if (SET_U.has(w)) { toks.push({ k: 'set' }); i++; continue; }
    if (PCS_U.has(w)) { toks.push({ k: 'pcs' }); i++; continue; }
    if (!FILL.has(w)) res.errors.push(`«${w}» — tushunmadim`);
    i++;
  }
  const firstName = toks.findIndex(t => t.k === 'name');
  const firstNum = toks.findIndex(t => t.k === 'num');
  if (firstName < 0) { res.errors.push('Narsa nomi topilmadi'); return res; }
  const prefix = firstNum >= 0 && firstNum < firstName;
  // Sonlar guruhi: [son, birlik?]...
  type Q = { n: number; u: 'set' | 'pcs' | null }[];
  const take = (qs: Q, o: Opt) => {
    if (!qs.length) { res.errors.push(`${o.name}: soni yozilmagan`); return; }
    let pcs = 0;
    for (const q of qs) pcs += q.u === 'pcs' ? q.n : q.u === 'set' ? q.n * o.setSize : (o.setSize > 1 ? q.n * o.setSize : q.n);
    res.qty.set(o.key, (res.qty.get(o.key) || 0) + pcs);
  };
  let cur: Q = []; let pending: Opt | null = null;
  for (const t of toks) {
    if (t.k === 'num') cur.push({ n: t.n, u: null });
    else if (t.k === 'set' || t.k === 'pcs') { const last = cur[cur.length - 1]; if (last && last.u === null) last.u = t.k; else res.errors.push('Birlik oldidan son yo‘q'); }
    else if (prefix) { take(cur, t.o); cur = []; }
    else { if (pending) take(cur, pending); pending = t.o; cur = []; }
  }
  if (prefix) { if (cur.length) res.errors.push('Oxirgi son qaysi narsaga tegishli — yozilmagan'); }
  else if (pending) take(cur, pending);
  return res;
}

export interface Owner { id: string; name: string }
/** "o'zim lesa 5 taxta 2 sherbek lesa 8" → har bir ega uchun matn bo'lagi. Ega yozilmasa — 'own'. */
export function splitOwners(text: string, owners: Owner[]): { id: string; text: string }[] {
  const ws = words(text);
  const all = [{ id: 'own', name: "o'zim" }, { id: 'own', name: 'ozim' }, { id: 'own', name: "o'zimniki" }, { id: 'own', name: 'ozimniki' }, ...owners];
  const out: { id: string; text: string }[] = [];
  let cur = { id: 'own', text: [] as string[] };
  for (let i = 0; i < ws.length;) {
    let hit: { id: string; len: number } | null = null;
    for (const o of all) {
      const nw = words(o.name); if (!nw.length || i + nw.length > ws.length) continue;
      if (nw.every((w, j) => wordMatch(ws[i + j], w)) && (!hit || nw.length > hit.len)) hit = { id: o.id, len: nw.length };
    }
    if (hit) { if (cur.text.length) out.push({ id: cur.id, text: cur.text.join(' ') }); cur = { id: hit.id, text: [] }; i += hit.len; continue; }
    cur.text.push(ws[i]); i++;
  }
  if (cur.text.length) out.push({ id: cur.id, text: cur.text.join(' ') });
  return out;
}

/** "3 komplekt 12 dona" / "15 dona" */
export function qtyText(pieces: number, setSize: number): string {
  if (setSize <= 1) return `${pieces} dona`;
  const s = Math.floor(pieces / setSize), r = pieces % setSize;
  return s && r ? `${s} komplekt ${r} dona` : s ? `${s} komplekt` : `${r} dona`;
}
