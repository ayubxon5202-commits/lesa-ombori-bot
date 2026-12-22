// Shartnoma ichidagi narsalarni egalari bo'yicha guruhlash, qaytarishni qatorlarga taqsimlash,
// berish/qo'shimcha uchun qatorlar tuzish. Firebase'siz — testlanadi.
import { remainingFor, freeStock, type RentItem } from './app/core/calc';
import type { Product, Rental, Supplier, StoredReturn, InRental } from './app/core/types';
import { fmtMoney } from './app/core/calc';
import { qtyText, type Opt } from './parse';

export const ownerOf = (p: Pick<Product, 'source' | 'supplierId'> | undefined): string =>
  p && p.source === 'taminotchi' ? (p.supplierId || 'tam') : 'own';
export const ownerName = (id: string, sups: Supplier[]): string =>
  id === 'own' ? "O'zim" : (sups.find(s => s.id === id)?.name || "Ta'minotchi");
const baseName = (n: string) => n.replace(/\s*\(donalik\)\s*$/i, '').trim();

export interface Row { idx: number; remaining: number; item: RentItem }
export interface PGroup { productId: string; name: string; setSize: number; rows: Row[]; total: number }
export interface OGroup { owner: string; name: string; products: PGroup[] }

const activeReturns = (r: Rental): StoredReturn[] => (r.returns || []).filter(x => !x.voided);

/** Mijozda hozir turgan narsalar: ega → mahsulot → qatorlar (eski qator birinchi). */
export function heldGroups(r: Rental, products: Product[], sups: Supplier[]): OGroup[] {
  const ret = activeReturns(r);
  const map = new Map<string, OGroup>();
  r.items.forEach((it, idx) => {
    const rem = remainingFor(it, idx, ret);
    if (rem <= 0) return;
    const p = products.find(x => x.id === it.productId);
    const ow = ownerOf(p);
    if (!map.has(ow)) map.set(ow, { owner: ow, name: ownerName(ow, sups), products: [] });
    const g = map.get(ow)!;
    let pg = g.products.find(x => x.productId === it.productId);
    if (!pg) { pg = { productId: it.productId, name: p?.name || baseName(it.name), setSize: it.setSize || p?.setSize || 1, rows: [], total: 0 }; g.products.push(pg); }
    pg.rows.push({ idx, remaining: rem, item: it });
    pg.total += rem;
  });
  return orderOwners([...map.values()]);
}

/** Omborda bo'sh turganlar: ega → mahsulot. */
export function freeGroups(products: Product[], sups: Supplier[]): OGroup[] {
  const map = new Map<string, OGroup>();
  for (const p of [...products].sort((a, b) => (a.order ?? 0) - (b.order ?? 0))) {
    const free = freeStock(p.total, p.rented);
    if (p.archived || free <= 0) continue;
    const ow = ownerOf(p);
    if (!map.has(ow)) map.set(ow, { owner: ow, name: ownerName(ow, sups), products: [] });
    map.get(ow)!.products.push({ productId: p.id, name: p.name, setSize: p.setSize || 1, rows: [], total: free });
  }
  return orderOwners([...map.values()]);
}
const orderOwners = (gs: OGroup[]) => gs.sort((a, b) => (a.owner === 'own' ? -1 : b.owner === 'own' ? 1 : a.name.localeCompare(b.name)));

export const optsOf = (g: OGroup): Opt[] => g.products.map(p => ({ key: p.productId, name: p.name, setSize: p.setSize }));

export function groupText(g: OGroup, icon = true): string {
  // v1.0.24: umumiy ombor — o'zimnikida sarlavha yo'q, oddiy ro'yxat
  const head = g.owner === 'own' ? '' : `${icon ? '🤝 ' : ''}<b>${esc(g.name)}</b>\n`;
  return head + g.products.map(p => `   ${esc(p.name)} — ${qtyText(p.total, p.setSize)}`).join('\n');
}
export const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Qaytarishni qatorlarga taqsimlaydi (eski qatordan boshlab). Ko'p bo'lsa — xato matni. */
export function allocReturn(g: OGroup, want: Map<string, number> | 'all'): { lines: { idx: number; qty: number }[]; error?: string } {
  const lines: { idx: number; qty: number }[] = [];
  for (const p of g.products) {
    let need = want === 'all' ? p.total : (want.get(p.productId) || 0);
    if (need > p.total) return { lines: [], error: `${p.name}: mijozda ${qtyText(p.total, p.setSize)}, ${qtyText(need, p.setSize)} yozildi` };
    for (const r of p.rows) { if (need <= 0) break; const q = Math.min(need, r.remaining); lines.push({ idx: r.idx, qty: q }); need -= q; }
  }
  if (want !== 'all') for (const k of want.keys()) if (!g.products.some(p => p.productId === k)) return { lines: [], error: 'Bu egada bunday narsa yo‘q' };
  return { lines };
}

/** Berish / qo'shimcha uchun RentItem: narx — shu shartnomadagi oldingi qatordan, bo'lmasa mahsulot narxi (kunlik). */
export function makeItem(p: Product, qty: number, prev?: RentItem): RentItem {
  const item: RentItem = {
    productId: p.id, name: p.name, unit: p.unit, setSize: p.setSize, qty,
    basis: prev ? prev.basis : (p.setSize > 1 ? p.basis : 'dona'),
    method: prev ? prev.method : 'kunlik',
    price: /kashak/i.test(p.name) ? 0 : prev ? prev.price : p.price,
  };
  if (prev?.method === 'muddat' && prev.termDays) item.termDays = prev.termDays;
  return item;
}

/** Bo'sh qoldiqdan ko'p emasligini tekshiradi. */
export function checkFree(g: OGroup, want: Map<string, number>): string | null {
  for (const [k, q] of want) {
    const p = g.products.find(x => x.productId === k);
    if (!p) return 'Bu egada bunday narsa bo‘sh emas';
    if (q > p.total) return `${p.name}: omborda bo‘sh ${qtyText(p.total, p.setSize)}, ${qtyText(q, p.setSize)} yozildi`;
  }
  return null;
}

// ================= Ta'minotchi (v1.0.23) =================

export interface SupHeld { productId: string; name: string; setSize: number; taken: number; back: number; left: number }
/** Ta'minotchidan olingan, hali egasiga qaytmagan narsalar (ochiq shartnomalar bo'yicha, mahsulot kesimida). */
export function supplierHeld(supId: string, ins: InRental[], products: Product[]): SupHeld[] {
  const m = new Map<string, SupHeld>();
  for (const ir of ins) {
    if (ir.supplierId !== supId || ir.status !== 'open') continue;
    const act = (ir.returns || []).filter(x => !x.voided);
    ir.items.forEach((it, i) => {
      const left = remainingFor(it, i, act);
      const p = products.find(x => x.id === it.productId);
      if (!m.has(it.productId)) m.set(it.productId, { productId: it.productId, name: p?.name || baseName(it.name), setSize: it.setSize || p?.setSize || 1, taken: 0, back: 0, left: 0 });
      const h = m.get(it.productId)!; h.taken += it.qty; h.left += left; h.back += it.qty - left;
    });
  }
  return [...m.values()].filter(h => h.left > 0);
}

/** Shu ta'minotchidan oxirgi marta olingan narx (mahsulot bo'yicha). "maxsus" (jami summa) — ko'chirilmaydi. */
export function lastPrices(supId: string, ins: InRental[], products: Product[]): Map<string, RentItem> {
  const m = new Map<string, RentItem>();
  const sorted = ins.filter(x => x.supplierId === supId).sort((a, b) => a.date.localeCompare(b.date) || a.no - b.no);
  for (const ir of sorted) for (const it of ir.items) {
    const p = products.find(x => x.id === it.productId);
    // v1.0.24: olingan narsa o'z omboriga qo'shiladi; eski ta'minotchi mahsuloti faqat o'z egasiniki
    if (!p || p.archived || (p.source === 'taminotchi' && p.supplierId !== supId) || it.method === 'maxsus' || !(it.price > 0)) continue; // 0 narx (xato yozilgan) ko'chirilmaydi
    m.set(it.productId, it);
  }
  return m;
}
const PER: Record<string, string> = { kunlik: 'kuniga', oylik: 'oyiga', muddat: 'kuniga' };
export function priceText(it: Pick<RentItem, 'price' | 'basis' | 'method' | 'setSize' | 'termDays'>): string {
  const unit = it.setSize > 1 && it.basis === 'komplekt' ? '1 komplekt' : '1 dona';
  return `${fmtMoney(it.price)} — ${unit} ${PER[it.method] || ''}${it.method === 'muddat' && it.termDays ? ` (${it.termDays} kun muddat)` : ''}`.trim();
}
/** borrowIn uchun qator (narx oldingi shartnomadan). */
export function borrowLine(prev: RentItem, p: Product, qty: number) {
  return { productId: p.id, name: p.name, setSize: p.setSize || 1, qty, basis: prev.basis, method: prev.method, price: prev.price, ...(prev.method === 'muddat' && prev.termDays ? { termDays: prev.termDays } : {}) };
}

// ================= v1.0.26: Mini ilova — shartnoma va ta'minotchidan olish oynalari =================

const isKashak = (name: string) => /kashak/i.test(name);
/** Ombordagi hamma narsa (arxivdagidan tashqari), qism o'z asosiy mahsuloti ostida. */
export function stockList(products: Product[], sups: Supplier[], only?: (p: Product) => boolean) {
  const list = [...products].filter(p => !p.archived && (!only || only(p))).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const tree = list.filter(x => !x.parentId || !list.some(y => y.id === x.parentId))
    .flatMap(x => [x, ...list.filter(z => z.parentId === x.id)]);
  return tree.map(p => {
    const ow = ownerOf(p);
    return { id: p.id, name: p.name, ss: p.setSize || 1, free: freeStock(p.total, p.rented), sub: !!p.parentId && list.some(y => y.id === p.parentId), tag: ow === 'own' ? '' : ownerName(ow, sups) };
  });
}

/** Mijozning oxirgi shartnomalaridagi narx (mahsulot bo'yicha, eng oxirgisi). Donalik qator va 0 narx olinmaydi. */
export function clientPrev(clientId: string, rentals: Rental[]): Map<string, RentItem> {
  const m = new Map<string, RentItem>();
  const rs = rentals.filter(r => r.clientId === clientId && !r.voided).sort((a, b) => a.date.localeCompare(b.date) || a.no - b.no);
  for (const r of rs) for (const it of r.items) if (!/\(donalik\)$/.test(it.name) && it.method !== 'maxsus' && it.price > 0) m.set(it.productId, it);
  return m;
}

/** Oynada ko'rsatiladigan narx yozuvi. none — narx yo'q (kashak emas va 0). */
export function priceLabel(p: Product, prev?: RentItem): { text: string; none: boolean } {
  const it = makeItem(p, 1, prev);
  if (isKashak(p.name)) return { text: 'kashak — pulsiz', none: false };
  if (!(it.price > 0)) return { text: '⚠ narx yo‘q — admin yozadi', none: true };
  return { text: `narx: ${priceText({ ...it, setSize: p.setSize || 1 })}${prev ? ' (oxirgi shartnomadan)' : ''}`, none: false };
}

/** Oynadan kelgan sonlar → shartnoma qatorlari. Xato bo'lsa — matn. */
export function giveItems(qty: Record<string, unknown>, products: Product[], prev: Map<string, RentItem>):
  { items: RentItem[]; summary: string[]; noPrice: string[] } | { error: string } {
  const items: RentItem[] = []; const summary: string[] = []; const noPrice: string[] = [];
  for (const [pid, v] of Object.entries(qty || {})) {
    const q = Number(v);
    if (!Number.isInteger(q) || q < 0 || q > 1e6) return { error: 'Miqdor noto‘g‘ri' };
    if (!q) continue;
    const p = products.find(x => x.id === pid);
    if (!p || p.archived) return { error: 'Mahsulot topilmadi yoki arxivda' };
    const free = freeStock(p.total, p.rented);
    if (q > free) return { error: `${p.name}: omborda ${qtyText(free, p.setSize || 1)}, ${qtyText(q, p.setSize || 1)} yozildi` };
    const it = makeItem(p, q, prev.get(pid));
    items.push(it);
    summary.push(`   ${esc(p.name)} — ${qtyText(q, p.setSize || 1)}`);
    if (!(it.price > 0) && !isKashak(p.name)) noPrice.push(p.name);
  }
  if (!items.length) return { error: 'Hech narsa yozilmadi' };
  return { items, summary, noPrice };
}

/** Ta'minotchidan olish oynasi: mahsulot uchun narx shartlari (oldingi olishdan, bo'lmasa standart). */
export function borrowTerms(p: Product, prev?: RentItem) {
  const ss = p.setSize || 1;
  const basis = prev ? prev.basis : (ss > 1 ? p.basis : 'dona');
  const method = prev && prev.method !== 'maxsus' ? prev.method : 'kunlik';
  const unit = `${ss > 1 && basis === 'komplekt' ? '1 komplekt' : '1 dona'} ${PER[method] || ''}`.trim();
  return { basis, method, unit, price: prev && prev.price > 0 ? prev.price : null, ...(method === 'muddat' && prev?.termDays ? { termDays: prev.termDays } : {}) };
}
