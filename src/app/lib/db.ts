// Firestore operatsiyalari. Ombor, ijara, qaytarish va to'lovlar ATOMAR tranzaksiyada bajariladi.
// Har bir operatsiyaning opId si bor: shu id bilan audit/{opId} yaratiladi. Takroriy bosish yoki
// internet uzilib qayta yuborishda ikkinchi marta bajarilmaydi.
import { noDemo, DEMO } from './demo';
import { demoRows, demoDoc } from './demoData';
import {
  collection, doc, onSnapshot, runTransaction, writeBatch, query, orderBy, limit, setDoc,
  DocumentReference, Transaction,
} from 'firebase/firestore';
import { db } from './firebase';
import { nowIso } from './util';
import { checkIssue, checkTotalChange, applyReturn, remainingFor, RentItem, todayStr, itemDailyNow, assertPosInt, parseDay, dayToStr, priceAt } from '../core/calc';
import type { Product, Rental, Settings, UserDoc, Payment, Client, Site, StoredReturn } from '../core/types';
import { DEFAULT_PRODUCTS, DEFAULT_TERMS } from '../config';
import { depositDoc, DepositInput } from './deposit';

/** Internet bo'lmasa yozuv telefonda navbatga qo'yiladi (IndexedDB) va aloqa tiklanganda yuboriladi. */
async function commitOrQueue(b: ReturnType<typeof writeBatch>): Promise<void> {
  const p = b.commit();
  const r = await Promise.race([p.then(() => 'ok'), new Promise<string>(res => setTimeout(() => res('queued'), 5000))]);
  if (r === 'queued') p.catch(e => console.error('Navbatdagi yozuv rad etildi', e));
}

export class DuplicateOp extends Error { constructor() { super('Bu operatsiya allaqachon saqlangan.'); } }

type Who = Pick<UserDoc, 'id' | 'name'>;
function audit(tx: Transaction, opId: string, who: Who, action: string, summary: string, data?: any) {
  tx.set(doc(db, 'audit', opId), { action, summary, by: who.id, byName: who.name, at: nowIso(), ...(data ? { data } : {}) });
}
async function guardOp(tx: Transaction, opId: string) {
  const a = await tx.get(doc(db, 'audit', opId));
  if (a.exists()) throw new DuplicateOp();
}
const clean = <T,>(o: T): T => JSON.parse(JSON.stringify(o)); // undefined maydonlarni olib tashlaydi

// ===================== Obunalar (real vaqt sinxronlash) =====================
export function sub<T>(path: string, cb: (rows: T[]) => void, onErr: (e: any) => void, order?: string, lim?: number) {
  if (DEMO) { const t = setTimeout(() => cb(demoRows(path) as T[]), 0); return () => clearTimeout(t); } // 🎬 namuna: bazadan o'qilmaydi
  const base = collection(db, path);
  const q = order ? (lim ? query(base, orderBy(order, 'desc'), limit(lim)) : query(base, orderBy(order, 'desc'))) : base;
  return onSnapshot(q, s => cb(s.docs.map(d => ({ id: d.id, ...(d.data() as any) }))), onErr);
}
export function subDoc<T>(path: string, id: string, cb: (d: T | null) => void, onErr: (e: any) => void) {
  if (DEMO) { const t = setTimeout(() => cb(demoDoc(path, id) as T | null), 0); return () => clearTimeout(t); }
  return onSnapshot(doc(db, path, id), s => cb(s.exists() ? (s.data() as T) : null), onErr);
}

// ===================== Boshlang'ich katalog =====================
export async function seedIfNeeded(who: Who, force = false) {
  noDemo();
  await runTransaction(db, async tx => {
    const sref = doc(db, 'meta', 'settings');
    const s = await tx.get(sref);
    if (!force && s.exists() && s.data().seeded) return;
    const opId = force ? 'seed-' + who.id + '-' + Date.now().toString(36) : 'seed-' + who.id;
    const a = await tx.get(doc(db, 'audit', opId));
    if (a.exists()) return;
    DEFAULT_PRODUCTS.forEach((p, i) => {
      tx.set(doc(collection(db, 'products')), {
        name: p.name, unit: p.unit, setSize: p.setSize, basis: p.basis, price: p.price,
        total: 0, rented: 0, archived: false, order: i, lastOp: opId, updatedAt: nowIso(),
      });
    });
    const base: Settings = { companyName: 'LESA OMBORI', phone: '', address: '', logo: '', terms: DEFAULT_TERMS, includeReturnDay: true, seeded: true };
    tx.set(sref, { ...base, ...(s.exists() ? s.data() : {}), seeded: true });
    audit(tx, opId, who, 'katalog.boshlang‘ich', '8 ta boshlang‘ich mahsulot kiritildi');
  });
}

// ===================== Mahsulotlar (admin) =====================
export interface ProductInput { name: string; unit: string; setSize: number; price: number; basis: 'komplekt' | 'dona'; total: number; parentId?: string }
export async function createProduct(opId: string, p: ProductInput, order: number, who: Who) {
  noDemo();
  checkTotalChange(p.total, 0); assertPosInt(p.setSize, 'Komplekt hajmi');
  await runTransaction(db, async tx => {
    await guardOp(tx, opId);
    const ref = doc(collection(db, 'products'));
    tx.set(ref, { ...clean(p), name: p.name.trim(), rented: 0, archived: false, order, lastOp: opId, updatedAt: nowIso() });
    if (p.total > 0) tx.set(doc(collection(db, 'moves')), moveDoc(ref.id, p.name, 'kirim', p.total, p.total, 0, 'yangi mahsulot', who));
    audit(tx, opId, who, 'mahsulot.yaratildi', `${p.name}: jami ${p.total}, narx ${p.price}`);
  });
}
export async function updateProduct(opId: string, id: string, patch: Partial<Pick<Product, 'name' | 'unit' | 'setSize' | 'price' | 'basis' | 'archived' | 'parentId'>>, who: Who) {
  noDemo();
  await runTransaction(db, async tx => {
    await guardOp(tx, opId);
    const ref = doc(db, 'products', id);
    const s = await tx.get(ref); if (!s.exists()) throw new Error('Mahsulot topilmadi');
    const cur = s.data() as Product;
    if (patch.setSize !== undefined && patch.setSize !== cur.setSize && cur.rented > 0)
      throw new Error('Mahsulot ijarada turganda komplekt hajmini o‘zgartirib bo‘lmaydi');
    if (patch.archived && cur.rented > 0) throw new Error('Ijaradagi mahsulotni arxivlab bo‘lmaydi');
    tx.update(ref, { ...clean(patch), lastOp: opId, updatedAt: nowIso() });
    const ch = Object.entries(patch).map(([k, v]) => `${k}: ${(cur as any)[k]} → ${v}`).join(', ');
    audit(tx, opId, who, 'mahsulot.o‘zgartirildi', `${cur.name}: ${ch}`, { before: clean(cur), patch: clean(patch) });
  });
}
/** Omborga kirim (+) yoki tuzatish (jami miqdorni yangi qiymatga o'rnatish) */
export async function changeStock(opId: string, id: string, mode: 'kirim' | 'tuzatish', value: number, note: string, who: Who) {
  noDemo();
  await runTransaction(db, async tx => {
    await guardOp(tx, opId);
    const ref = doc(db, 'products', id);
    const s = await tx.get(ref); if (!s.exists()) throw new Error('Mahsulot topilmadi');
    const p = s.data() as Product;
    const newTotal = mode === 'kirim' ? p.total + value : value;
    if (mode === 'kirim') assertPosInt(value, 'Kirim miqdori');
    checkTotalChange(newTotal, p.rented);
    tx.update(ref, { total: newTotal, lastOp: opId, updatedAt: nowIso() });
    tx.set(doc(collection(db, 'moves')), moveDoc(id, p.name, mode, newTotal - p.total, newTotal, p.rented, note, who));
    audit(tx, opId, who, 'ombor.' + mode, `${p.name}: ${p.total} → ${newTotal}${note ? ' (' + note + ')' : ''}`);
  });
}
function moveDoc(productId: string, name: string, type: string, qty: number, totalAfter: number, rentedAfter: number, ref: string, who: Who, note = '') {
  return { productId, name, type, qty, totalAfter, rentedAfter, ref, note, date: todayStr(), at: nowIso(), by: who.id, byName: who.name };
}

// ===================== Ijaraga berish =====================
export interface IssueInput {
  clientId: string; siteId: string; date: string; items: RentItem[]; terms: string; note: string; includeReturnDay: boolean;
  receiverName?: string; receiverPhone?: string; fromInRental?: string; weekOff?: number[];
  /** Garov hujjat (ixtiyoriy). Rasmlar oldindan yuklangan bo'ladi (imgIds). */
  deposit?: { input: DepositInput; imgIds: string[]; clientName: string };
}
export async function issueRental(opId: string, inp: IssueInput, who: Who): Promise<Rental> {
  noDemo();
  if (!inp.clientId) throw new Error('Mijozni tanlang');
  if (!inp.siteId) throw new Error('Obyektni tanlang');
  if (!inp.items.length) throw new Error('Kamida bitta mahsulot qo‘shing');
  if (inp.date > todayStr()) throw new Error('Berish sanasi kelajakda bo‘lishi mumkin emas');
  const ids = [...new Set(inp.items.map(i => i.productId))];
  // Bir mahsulot ko'pi bilan 2 qator: komplekt va donalik (o'z narxi bilan)
  const keys = inp.items.map(i => i.productId + ':' + i.name);
  if (new Set(keys).size !== keys.length || ids.some(id => inp.items.filter(i => i.productId === id).length > 2)) throw new Error('Bir mahsulot ikki marta qo‘shilgan — miqdorini birlashtiring');
  inp.items.forEach(i => { assertPosInt(i.qty, i.name + ' miqdori'); if (!(i.price >= 0)) throw new Error(i.name + ': narx noto‘g‘ri'); });
  const sumOf = (pid: string) => inp.items.filter(i => i.productId === pid).reduce((a, i) => a + i.qty, 0);
  return runTransaction(db, async tx => {
    await guardOp(tx, opId);
    const cref = doc(db, 'meta', 'counters');
    const cs = await tx.get(cref);
    const prods = new Map<string, { ref: DocumentReference; p: Product }>();
    for (const id of ids) {
      const ref = doc(db, 'products', id); const s = await tx.get(ref);
      if (!s.exists()) throw new Error('Mahsulot topilmadi');
      prods.set(id, { ref, p: s.data() as Product });
    }
    for (const id of ids) {
      const { p } = prods.get(id)!;
      if (p.archived) throw new Error(`${p.name} arxivda`);
      try { checkIssue(p.total, p.rented, sumOf(id)); } catch (e: any) { throw new Error(`${p.name}: ${e.message}`); }
    }
    const no = ((cs.exists() ? cs.data().rental : 0) || 0) + 1;
    tx.set(cref, { ...(cs.exists() ? cs.data() : {}), rental: no });
    const rref = doc(collection(db, 'rentals'));
    let depositId: string | undefined;
    if (inp.deposit) {
      const dref = doc(collection(db, 'deposits')); depositId = dref.id;
      tx.set(dref, depositDoc(inp.deposit.input, inp.deposit.imgIds, { id: inp.clientId, name: inp.deposit.clientName }, who, opId, { id: rref.id, no }));
    }
    const rental = clean({
      no, clientId: inp.clientId, siteId: inp.siteId, date: inp.date, createdAt: nowIso(), items: inp.items, returns: [],
      includeReturnDay: inp.includeReturnDay, terms: inp.terms, note: inp.note, status: 'open', by: who.id, byName: who.name, opId,
      receiverName: (inp.receiverName || '').trim() || undefined, receiverPhone: (inp.receiverPhone || '').trim() || undefined, depositId, fromInRental: inp.fromInRental,
      weekOff: inp.weekOff && inp.weekOff.length ? [...inp.weekOff].sort() : undefined,
    });
    tx.set(rref, rental);
    // Yakunlangan mijozga yangi ijara berilsa, u yana faol bo'ladi
    tx.set(doc(db, 'clients', inp.clientId), { status: 'faol', updatedAt: nowIso() }, { merge: true });
    for (const id of ids) {
      const { ref, p } = prods.get(id)!;
      tx.update(ref, { rented: p.rented + sumOf(id), lastOp: opId, updatedAt: nowIso() });
    }
    const run = new Map<string, number>();
    for (const it of inp.items) {
      const { p } = prods.get(it.productId)!;
      const after = (run.get(it.productId) ?? p.rented) + it.qty; run.set(it.productId, after);
      tx.set(doc(collection(db, 'moves')), moveDoc(it.productId, it.name, 'berildi', it.qty, p.total, after, `Shartnoma №${no}`, who));
    }
    audit(tx, opId, who, 'ijara.berildi', `Shartnoma №${no}: ` + inp.items.map(i => `${i.name} ${i.qty}`).join(', '), { rentalId: rref.id });
    return { id: rref.id, ...(rental as any) } as Rental;
  });
}

// ===================== Qo'shimcha berish (mavjud shartnomaga) =====================
/** Shartnomaga yangi qatorlar qo'shadi: har biri o'z sanasidan hisoblanadi (kashak — pulsiz). Eski qatorlar o'zgarmaydi. */
export async function addToRental(opId: string, rentalId: string, items: RentItem[], date: string, who: Who): Promise<Rental> {
  noDemo();
  if (!items.length) throw new Error('Kamida bitta mahsulot sonini yozing');
  if (date > todayStr()) throw new Error('Sana kelajakda bo‘lishi mumkin emas');
  items.forEach(i => { assertPosInt(i.qty, i.name + ' miqdori'); if (!(i.price >= 0)) throw new Error(i.name + ': narx noto‘g‘ri'); });
  const ids = [...new Set(items.map(i => i.productId))];
  const sumOf = (pid: string) => items.filter(i => i.productId === pid).reduce((a, i) => a + i.qty, 0);
  return runTransaction(db, async tx => {
    await guardOp(tx, opId);
    const rref = doc(db, 'rentals', rentalId); const rs = await tx.get(rref);
    if (!rs.exists()) throw new Error('Shartnoma topilmadi');
    const r = { id: rentalId, ...(rs.data() as any) } as Rental;
    if (date < r.date) throw new Error('Qo‘shimcha sanasi shartnoma sanasidan oldin bo‘lishi mumkin emas');
    const prods = new Map<string, { ref: DocumentReference; p: Product }>();
    for (const id of ids) {
      const ref = doc(db, 'products', id); const s = await tx.get(ref);
      if (!s.exists()) throw new Error('Mahsulot topilmadi');
      const p = s.data() as Product;
      if (p.archived) throw new Error(`${p.name} arxivda`);
      try { checkIssue(p.total, p.rented, sumOf(id)); } catch (e: any) { throw new Error(`${p.name}: ${e.message}`); }
      prods.set(id, { ref, p });
    }
    const added = items.map(i => clean({ ...i, from: date }));
    const all = [...r.items, ...added];
    for (const id of ids) {
      const { ref, p } = prods.get(id)!;
      tx.update(ref, { rented: p.rented + sumOf(id), lastOp: opId, updatedAt: nowIso() });
      tx.set(doc(collection(db, 'moves')), moveDoc(id, p.name, 'berildi', sumOf(id), p.total, p.rented + sumOf(id), `Shartnoma №${r.no} (qo‘shimcha)`, who));
    }
    tx.update(rref, { items: all, status: 'open', lastOp: opId, updatedAt: nowIso() });
    tx.set(doc(db, 'clients', r.clientId), { status: 'faol', updatedAt: nowIso() }, { merge: true });
    audit(tx, opId, who, 'ijara.qoshimcha', `Shartnoma №${r.no} ga qo‘shildi (${date}): ` + added.map(i => `${i.name} ${i.qty}`).join(', '), { rentalId });
    return { ...r, items: all, status: 'open' } as Rental;
  });
}

// ===================== Boshqa obyektga ko'chirish (shu shartnoma ichida) =====================
/** Mahsulot mijozda qoladi: eski qator shu kuni yopiladi, yangi obyektda yangi qator ochiladi (ombor o'zgarmaydi). */
export async function transferItems(opId: string, rentalId: string, lines: ReturnLine[], toSiteId: string, date: string, who: Who) {
  noDemo();
  const ls = lines.filter(l => l.qty > 0);
  if (!ls.length) throw new Error('Ko‘chiriladigan miqdorni kiriting');
  if (!toSiteId) throw new Error('Yangi obyektni tanlang');
  if (date > todayStr()) throw new Error('Sana kelajakda bo‘lishi mumkin emas');
  return runTransaction(db, async tx => {
    await guardOp(tx, opId);
    const rref = doc(db, 'rentals', rentalId); const rs = await tx.get(rref);
    if (!rs.exists()) throw new Error('Shartnoma topilmadi');
    const r = { id: rentalId, ...(rs.data() as any) } as Rental;
    if (date < r.date) throw new Error('Sana shartnoma sanasidan oldin bo‘lishi mumkin emas');
    const raw: StoredReturn[] = r.returns || [];
    const act = raw.filter(x => !x.voided);
    const cref = doc(db, 'meta', 'counters'); const cs = await tx.get(cref);
    const no = ((cs.exists() ? cs.data().ret : 0) || 0) + 1;
    tx.set(cref, { ...(cs.exists() ? cs.data() : {}), ret: no });
    const at = nowIso();
    // Qaytarilgan kun hisobga kirsa — yangi obyekt ertasidan, bo'lmasa shu kundan (bir kun ikki marta hisoblanmasin)
    const newFrom = r.includeReturnDay ? dayToStr(parseDay(date) + 1) : date;
    const added: StoredReturn[] = []; const newItems: RentItem[] = [];
    for (const l of ls) {
      const it = r.items[l.idx]; if (!it) throw new Error('Noto‘g‘ri qator');
      if ((it.siteId || r.siteId) === toSiteId) throw new Error(`${it.name}: allaqachon shu obyektda`);
      if (it.from && date < it.from) throw new Error(`${it.name}: sana qator sanasidan (${it.from}) oldin`);
      const rem = remainingFor(it, l.idx, [...act, ...added]);
      try { applyReturn(rem, l.qty); } catch (e: any) { throw new Error(`${it.name}: ${e.message}`); }
      added.push({ idx: l.idx, qty: l.qty, date, at, no, opId, by: who.id, byName: who.name, moved: true, toSite: toSiteId });
      // maxsus (kelishilgan jami summa) qayta hisoblanmaydi
      newItems.push(clean({ ...it, qty: l.qty, from: newFrom, siteId: toSiteId, ...(it.method === 'maxsus' ? { price: 0 } : {}) }));
    }
    tx.update(rref, { items: [...r.items, ...newItems], returns: [...raw, ...added], status: 'open', updatedAt: at, lastOp: opId });
    audit(tx, opId, who, 'ijara.kochirildi', `Shartnoma №${r.no}: ko‘chirildi (${date}) → obyekt ${toSiteId}: ` + newItems.map(i => `${i.name} ${i.qty}`).join(', '), { rentalId, toSiteId });
    return { no, date, newFrom };
  });
}

// ===================== Qaytarishni bekor qilish (admin) =====================
export async function voidReturn(opId: string, rentalId: string, retNo: number, reason: string, who: Who) {
  noDemo();
  if (!reason.trim()) throw new Error('Sababni yozing');
  await runTransaction(db, async tx => {
    await guardOp(tx, opId);
    const rref = doc(db, 'rentals', rentalId); const rs = await tx.get(rref);
    if (!rs.exists()) throw new Error('Shartnoma topilmadi');
    const r = { id: rentalId, ...(rs.data() as any) } as Rental;
    const raw: StoredReturn[] = r.returns || [];
    const mine = raw.filter(x => x.no === retNo && !x.voided);
    if (!mine.length) throw new Error('Qaytarish topilmadi yoki allaqachon bekor qilingan');
    if (mine.some(x => x.moved)) throw new Error('Ko‘chirishni bekor qilib bo‘lmaydi — kerak bo‘lsa, orqaga ko‘chiring');
    const sums = new Map<string, number>();
    for (const x of mine) { const pid = r.items[x.idx].productId; sums.set(pid, (sums.get(pid) || 0) + x.qty); }
    const at = nowIso();
    for (const [pid, q] of sums) {
      const ref = doc(db, 'products', pid); const ps = await tx.get(ref);
      if (!ps.exists()) throw new Error('Mahsulot topilmadi');
      const p = ps.data() as Product;
      if (p.total - p.rented < q) throw new Error(`${p.name}: omborda bo‘sh ${p.total - p.rented}, ${q} ni mijozga qaytarib yozib bo‘lmaydi (boshqaga berilgan)`);
      tx.update(ref, { rented: p.rented + q, lastOp: opId, updatedAt: at });
      tx.set(doc(collection(db, 'moves')), moveDoc(pid, p.name, 'berildi', q, p.total, p.rented + q, `Qaytarish №${retNo} bekor qilindi (shartnoma №${r.no})`, who));
    }
    const upd = raw.map(x => (x.no === retNo && !x.voided ? { ...x, voided: true, voidReason: reason, voidedBy: who.name, voidedAt: at } : x));
    tx.update(rref, { returns: upd, status: 'open', updatedAt: at, lastOp: opId });
    tx.set(doc(db, 'clients', r.clientId), { status: 'faol', updatedAt: at }, { merge: true });
    audit(tx, opId, who, 'ijara.qaytarish_bekor', `Shartnoma №${r.no}: qaytarish №${retNo} bekor qilindi — ${reason}`, { rentalId, retNo });
  });
}

// ===================== Qaytarish =====================
export interface ReturnLine { idx: number; qty: number }
export async function returnItems(opId: string, rentalId: string, lines: ReturnLine[], date: string, who: Who) {
  noDemo();
  const ls = lines.filter(l => l.qty > 0);
  if (!ls.length) throw new Error('Qaytarilayotgan miqdorni kiriting');
  if (date > todayStr()) throw new Error('Qaytarish sanasi kelajakda bo‘lishi mumkin emas');
  return runTransaction(db, async tx => {
    await guardOp(tx, opId);
    const rref = doc(db, 'rentals', rentalId);
    const rs = await tx.get(rref); if (!rs.exists()) throw new Error('Shartnoma topilmadi');
    const r = { id: rentalId, ...(rs.data() as any) } as Rental;
    if (date < r.date) throw new Error('Qaytarish sanasi berilgan sanadan oldin bo‘lishi mumkin emas');
    for (const l of ls) { const it = r.items[l.idx]; if (it?.from && date < it.from) throw new Error(`${it.name}: qaytarish sanasi qo‘shimcha berilgan sanadan (${it.from}) oldin bo‘lishi mumkin emas`); }
    const cref = doc(db, 'meta', 'counters'); const cs = await tx.get(cref);
    const prods = new Map<string, { ref: DocumentReference; p: Product }>();
    for (const l of ls) {
      const it = r.items[l.idx]; if (!it) throw new Error('Noto‘g‘ri qator');
      if (!prods.has(it.productId)) {
        const ref = doc(db, 'products', it.productId); const s = await tx.get(ref);
        if (!s.exists()) throw new Error('Mahsulot topilmadi');
        prods.set(it.productId, { ref, p: s.data() as Product });
      }
    }
    const no = ((cs.exists() ? cs.data().ret : 0) || 0) + 1;
    const at = nowIso();
    // Bekor qilinganlar hisobga olinmaydi, lekin bazada (tarix) saqlanadi
    const raw: StoredReturn[] = r.returns || [];
    const newReturns: StoredReturn[] = raw.filter(x => !x.voided);
    const added: StoredReturn[] = [];
    const docLines = ls.map(l => {
      const it = r.items[l.idx];
      const rem = remainingFor(it, l.idx, newReturns);
      let after: number;
      try { after = applyReturn(rem, l.qty); } catch (e: any) { throw new Error(`${it.name}: ${e.message}`); }
      const e: StoredReturn = { idx: l.idx, qty: l.qty, date, at, no, opId, by: who.id, byName: who.name };
      newReturns.push(e); added.push(e);
      return { idx: l.idx, productId: it.productId, name: it.name, unit: it.unit, setSize: it.setSize, qty: l.qty, remainingAfter: after };
    });
    const allBack = r.items.every((it, i) => remainingFor(it, i, newReturns) === 0);
    tx.set(cref, { ...(cs.exists() ? cs.data() : {}), ret: no });
    tx.update(rref, { returns: [...raw, ...added], status: allBack ? 'closed' : 'open', updatedAt: at, lastOp: opId });
    for (const l of docLines) {
      const e = prods.get(l.productId)!;
      const newRented = e.p.rented - l.qty;
      if (newRented < 0) throw new Error(`${l.name}: ombor hisobi mos emas (ijarada ${e.p.rented})`);
      e.p = { ...e.p, rented: newRented };
      tx.set(doc(collection(db, 'moves')), moveDoc(l.productId, l.name, 'qaytdi', l.qty, e.p.total, newRented, `Qaytarish №${no} (shartnoma №${r.no})`, who));
    }
    for (const [, e] of prods) tx.update(e.ref, { rented: e.p.rented, lastOp: opId, updatedAt: at });
    const dailyAfter = Math.round(r.items.reduce((s, it, i) => s + itemDailyNow(it, remainingFor(it, i, newReturns)), 0));
    const retRef = doc(collection(db, 'returnDocs'));
    const rd = { no, rentalId, rentalNo: r.no, clientId: r.clientId, siteId: r.siteId, date, at, lines: docLines, dailyAfter, by: who.id, byName: who.name, opId };
    tx.set(retRef, rd);
    audit(tx, opId, who, 'ijara.qaytarildi', `Qaytarish №${no} (shartnoma №${r.no}): ` + docLines.map(l => `${l.name} ${l.qty}, qoldi ${l.remainingAfter}`).join('; '));
    return { id: retRef.id, ...rd };
  });
}

// ===================== To'lovlar =====================
export async function addPayment(opId: string, p: { clientId: string; siteId: string; amount: number; method: 'naqd' | 'bank' | 'chegirma'; date: string; note: string }, who: Who) {
  noDemo();
  if (!p.clientId) throw new Error('Mijozni tanlang');
  if (!(p.amount > 0) || !Number.isFinite(p.amount)) throw new Error('Summani to‘g‘ri kiriting');
  if (p.date > todayStr()) throw new Error('Sana kelajakda bo‘lishi mumkin emas');
  await runTransaction(db, async tx => {
    await guardOp(tx, opId);
    tx.set(doc(db, 'payments', opId), { ...p, amount: Math.round(p.amount), opId, at: nowIso(), by: who.id, byName: who.name, voided: false });
    audit(tx, opId, who, 'tolov.qabul', `To‘lov ${Math.round(p.amount)} so‘m (${p.method})`, { clientId: p.clientId, siteId: p.siteId });
  });
}
export async function voidPayment(opId: string, pay: Payment, reason: string, who: Who) {
  noDemo();
  if (!reason.trim()) throw new Error('Sababni yozing');
  await runTransaction(db, async tx => {
    await guardOp(tx, opId);
    const ref = doc(db, 'payments', pay.id); const s = await tx.get(ref);
    if (!s.exists() || s.data().voided) throw new Error('To‘lov topilmadi yoki allaqachon bekor qilingan');
    tx.update(ref, { voided: true, voidReason: reason, voidedBy: who.name, voidedAt: nowIso(), lastOp: opId });
    audit(tx, opId, who, 'tolov.bekor', `To‘lov ${pay.amount} bekor qilindi: ${reason}`, { paymentId: pay.id });
  });
}

// ===================== Mijozni yakunlash =====================
/** Hamma mahsulot qaytgach: (ixtiyoriy) qolgan qarz to'lovi qabul qilinadi va mijoz "yakunlangan" bo'ladi. */
export async function closeClient(opId: string, clientId: string, pay: { amount: number; method: 'naqd' | 'bank'; siteId?: string } | null, who: Who) {
  noDemo();
  if (pay && !(pay.amount > 0 && Number.isFinite(pay.amount))) throw new Error('Summani to‘g‘ri kiriting');
  await runTransaction(db, async tx => {
    await guardOp(tx, opId);
    const cref = doc(db, 'clients', clientId); const cs = await tx.get(cref);
    if (!cs.exists()) throw new Error('Mijoz topilmadi');
    if (pay) tx.set(doc(db, 'payments', opId), {
      clientId, siteId: pay.siteId || '', amount: Math.round(pay.amount), method: pay.method, date: todayStr(), note: 'Yakuniy hisob-kitob',
      opId, at: nowIso(), by: who.id, byName: who.name, voided: false,
    });
    tx.set(cref, { status: 'yakunlangan', closedAt: nowIso(), closedByName: who.name, updatedAt: nowIso() }, { merge: true });
    audit(tx, opId, who, 'mijoz.yakunlandi', `${cs.data().name}: yakunlandi` + (pay ? `, to‘lov ${Math.round(pay.amount)} so‘m (${pay.method})` : ', to‘lov qabul qilindi deb tasdiqlandi'), { clientId });
  });
}
export async function reopenClient(opId: string, clientId: string, who: Who) {
  noDemo();
  await runTransaction(db, async tx => {
    await guardOp(tx, opId);
    tx.set(doc(db, 'clients', clientId), { status: 'faol', updatedAt: nowIso() }, { merge: true });
    audit(tx, opId, who, 'mijoz.qayta_ochildi', 'Mijoz qayta faol qilindi', { clientId });
  });
}

// ===================== Mijozlar va obyektlar =====================
export async function saveClient(opId: string, id: string | null, c: Omit<Client, 'id' | 'createdAt'>, who: Who) {
  noDemo();
  if (!c.name.trim()) throw new Error('Mijoz nomini kiriting');
  const b = writeBatch(db);
  const ref = id ? doc(db, 'clients', id) : doc(collection(db, 'clients'));
  b.set(ref, { ...c, name: c.name.trim(), ...(id ? {} : { createdAt: nowIso() }), updatedAt: nowIso() }, { merge: true });
  b.set(doc(db, 'audit', opId), { action: id ? 'mijoz.tahrir' : 'mijoz.yangi', summary: c.name, by: who.id, byName: who.name, at: nowIso(), data: { clientId: ref.id } });
  await commitOrQueue(b);
  return ref.id;
}
export async function saveSite(opId: string, id: string | null, s: Omit<Site, 'id' | 'createdAt'>, who: Who) {
  noDemo();
  if (!s.name.trim()) throw new Error('Obyekt nomini kiriting');
  const b = writeBatch(db);
  const ref = id ? doc(db, 'sites', id) : doc(collection(db, 'sites'));
  b.set(ref, { ...s, name: s.name.trim(), ...(id ? {} : { createdAt: nowIso() }), updatedAt: nowIso() }, { merge: true });
  b.set(doc(db, 'audit', opId), { action: id ? 'obyekt.tahrir' : 'obyekt.yangi', summary: s.name, by: who.id, byName: who.name, at: nowIso(), data: { siteId: ref.id } });
  await commitOrQueue(b);
  return ref.id;
}

// ===================== Sozlamalar =====================
export async function saveSettings(opId: string, s: Settings, who: Who) {
  noDemo();
  const b = writeBatch(db);
  b.set(doc(db, 'meta', 'settings'), s, { merge: true });
  b.set(doc(db, 'audit', opId), { action: 'sozlama', summary: 'Sozlamalar o‘zgartirildi', by: who.id, byName: who.name, at: nowIso(),
    data: { ...s, logo: s.logo ? '[rasm]' : '' } });
  await commitOrQueue(b);
}
export { setDoc };

/** Berilgan sanani tuzatish (admin). Qaytarishlar va qo'shimchalardan keyin bo'lishi mumkin emas. */
export async function changeRentalDate(opId: string, rentalId: string, date: string, who: Who) {
  noDemo();
  if (!date) throw new Error('Sanani tanlang');
  if (date > todayStr()) throw new Error('Kelajak sanani qo‘yib bo‘lmaydi');
  await runTransaction(db, async tx => {
    await guardOp(tx, opId);
    const rref = doc(db, 'rentals', rentalId); const rs = await tx.get(rref);
    if (!rs.exists()) throw new Error('Shartnoma topilmadi');
    const r = rs.data() as Rental;
    const firstRet = (r.returns || []).reduce((m, x) => (!m || x.date < m ? x.date : m), '');
    if (firstRet && date > firstRet) throw new Error(`Birinchi qaytarish ${firstRet.split('-').reverse().join('.')} — berilgan sana undan keyin bo‘lolmaydi`);
    const firstAdd = r.items.filter(it => it.from).reduce((m, it) => (!m || it.from! < m ? it.from! : m), '');
    if (firstAdd && date > firstAdd) throw new Error('Qo‘shimcha berilgan sanadan keyin bo‘lolmaydi');
    tx.update(rref, { date, updatedAt: nowIso(), lastOp: opId });
    audit(tx, opId, who, 'ijara.sana', `Shartnoma №${r.no}: berilgan sana ${r.date} → ${date}`, { rentalId, from: r.date, to: date });
  });
}

/** Haftalik dam kunlarini o'zgartirish (admin) */
export async function changeWeekOff(opId: string, rentalId: string, weekOff: number[], who: Who) {
  noDemo();
  await runTransaction(db, async tx => {
    await guardOp(tx, opId);
    const rref = doc(db, 'rentals', rentalId); const rs = await tx.get(rref);
    if (!rs.exists()) throw new Error('Shartnoma topilmadi');
    const r = rs.data() as Rental;
    const W = ['Du', 'Se', 'Ch', 'Pa', 'Ju', 'Sh', 'Ya'];
    const w = [...new Set(weekOff)].filter(x => x >= 0 && x <= 6).sort();
    if (w.length === 7) throw new Error('Hamma kun dam bo‘lishi mumkin emas');
    tx.update(rref, { weekOff: w, updatedAt: nowIso(), lastOp: opId });
    audit(tx, opId, who, 'ijara.haftalik_dam', `Shartnoma №${r.no}: haftalik dam kuni — ${w.length ? w.map(x => W[x]).join(', ') : 'yo‘q'}`, { rentalId });
  });
}

/**
 * Narxni tuzatish (admin).
 * fromDate bo'sh yoki qator boshlangan kun bo'lsa — butun davr uchun yangi narx.
 * Aks holda qator shu kundan bo'linadi: eskisi bir kun oldin yopiladi, qolgan miqdor yangi narx bilan davom etadi.
 */
export async function changeRentalPrices(opId: string, rentalId: string, prices: Record<number, number>, who: Who, fromDate?: string) {
  noDemo();
  if (fromDate && fromDate > todayStr()) throw new Error('Kelajak sanani qo‘yib bo‘lmaydi');
  await runTransaction(db, async tx => {
    await guardOp(tx, opId);
    const rref = doc(db, 'rentals', rentalId); const rs = await tx.get(rref);
    if (!rs.exists()) throw new Error('Shartnoma topilmadi');
    const r = rs.data() as Rental;
    const ch: string[] = [];
    const items = [...r.items];
    const at = nowIso();
    for (const [k, np] of Object.entries(prices)) {
      const i = Number(k); const it = r.items[i];
      if (!it || (np === priceAt(it) && (!fromDate || np === it.price))) continue;
      if (!(np >= 0) || !Number.isFinite(np)) throw new Error(`${it.name}: narx noto‘g‘ri`);
      const start = it.from || r.date;
      if (!fromDate || fromDate <= start) { items[i] = { ...items[i], price: np, prices: [] as any }; ch.push(`${it.name} ${it.price} → ${np} (butun davr)`); continue; }
      // Shu sanadan yangi narx: qaytarishlar qayerda bo'lishidan qat'i nazar, kunlar narx davrlari bo'yicha hisoblanadi
      const list = (it.prices || []).filter(x => x.from < fromDate);
      items[i] = { ...items[i], prices: [...list, { from: fromDate, price: np }] };
      ch.push(`${it.name} → ${np} (${fromDate} dan)`);
    }
    if (!ch.length) throw new Error('Narx o‘zgarmadi');
    tx.update(rref, { items: clean(items), updatedAt: at, lastOp: opId });
    audit(tx, opId, who, 'ijara.narx', `Shartnoma №${r.no}: narx — ${ch.join(', ')}`, { rentalId });
  });
}

/** Xato kiritilgan shartnomani bekor qilish (admin): mijozdagi hamma narsa omborga qaytadi, ijara hisoblanmaydi, tarixda qoladi */
export async function voidRental(opId: string, rentalId: string, reason: string, who: Who) {
  noDemo();
  if (!reason.trim()) throw new Error('Sababni yozing');
  await runTransaction(db, async tx => {
    await guardOp(tx, opId);
    const rref = doc(db, 'rentals', rentalId); const rs = await tx.get(rref);
    if (!rs.exists()) throw new Error('Shartnoma topilmadi');
    const r = rs.data() as Rental;
    if (r.voided) throw new Error('Bu shartnoma allaqachon bekor qilingan');
    const active = (r.returns || []).filter(x => !x.voided);
    const back = new Map<string, number>();
    r.items.forEach((it, i) => { const rem = remainingFor(it, i, active); if (rem > 0) back.set(it.productId, (back.get(it.productId) || 0) + rem); });
    const ids = [...back.keys()];
    const snaps = await Promise.all(ids.map(id => tx.get(doc(db, 'products', id))));
    const at = nowIso();
    snaps.forEach((ps, k) => {
      if (!ps.exists()) return;
      const cur = (ps.data() as any).rented || 0;
      tx.update(doc(db, 'products', ids[k]), { rented: Math.max(0, cur - (back.get(ids[k]) || 0)), lastOp: opId, updatedAt: at });
    });
    tx.update(rref, { voided: true, voidReason: reason.trim(), voidedBy: who.name, voidedAt: at, status: 'closed', updatedAt: at, lastOp: opId });
    audit(tx, opId, who, 'ijara.bekor', `Shartnoma №${r.no} bekor qilindi: ${reason.trim()}`, { rentalId });
  });
}
