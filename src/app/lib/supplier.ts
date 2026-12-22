// Ta'minotchidan ijaraga olingan mahsulotlar: olish, egasiga qaytarish, ta'minotchiga to'lov.
// Olingan miqdor omborning "jami" siga qo'shiladi (mijozlarga odatdagidek beriladi),
// egasiga qaytarilganda jamidan ayiriladi. Hammasi atomar tranzaksiyada, audit bilan.
import { noDemo } from './demo';
import { collection, doc, getDocs, query, where, runTransaction, writeBatch, DocumentReference } from 'firebase/firestore';
import { db } from './firebase';
import { nowIso } from './util';
import { DuplicateOp } from './db';
import { applyReturn, remainingFor, assertPosInt, todayStr, RentItem } from '../core/calc';
import type { Product, InRental, UserDoc, Supplier, StoredReturn } from '../core/types';

type Who = Pick<UserDoc, 'id' | 'name'>;
const clean = <T,>(o: T): T => JSON.parse(JSON.stringify(o));
async function guard(tx: any, opId: string) { const a = await tx.get(doc(db, 'audit', opId)); if (a.exists()) throw new DuplicateOp(); }
function audit(tx: any, opId: string, who: Who, action: string, summary: string, data?: any) {
  tx.set(doc(db, 'audit', opId), { action, summary, by: who.id, byName: who.name, at: nowIso(), ...(data ? { data } : {}) });
}
function move(productId: string, name: string, type: string, qty: number, totalAfter: number, rentedAfter: number, ref: string, who: Who) {
  return { productId, name, type, qty, totalAfter, rentedAfter, ref, note: '', date: todayStr(), at: nowIso(), by: who.id, byName: who.name };
}

export async function saveSupplier(opId: string, id: string | null, s: Omit<Supplier, 'id' | 'createdAt'>, who: Who) {
  noDemo();
  if (!s.name.trim()) throw new Error('Ta’minotchi nomini kiriting');
  const b = writeBatch(db);
  const ref = id ? doc(db, 'suppliers', id) : doc(collection(db, 'suppliers'));
  b.set(ref, { ...s, name: s.name.trim(), ...(id ? {} : { createdAt: nowIso() }), updatedAt: nowIso() }, { merge: true });
  b.set(doc(db, 'audit', opId), { action: id ? 'taminotchi.tahrir' : 'taminotchi.yangi', summary: s.name, by: who.id, byName: who.name, at: nowIso(), data: { supplierId: ref.id } });
  await b.commit();
  return ref.id;
}

/** Bitta olingan qator. productId bo'lmasa — shu ta'minotchi uchun alohida mahsulot ochiladi (o'z omborga aralashmaydi). */
export interface BorrowLine {
  productId?: string; name: string; setSize: number; qty: number;
  basis: 'komplekt' | 'dona'; method: RentItem['method']; price: number; termDays?: number;
  /** Mijozga beriladigan narx (mahsulotning standart ijara narxi ham shu bo'ladi) */
  clientPrice?: number;
  /** Qism bo'lsa: asosiy mahsulot id si yoki shu ro'yxatdagi qator raqami (Kashak → Lesa) */
  parentId?: string; parentLine?: number;
}
export interface BorrowInput { supplierId: string; supplierName: string; date: string; lines: BorrowLine[]; note: string; includeReturnDay: boolean }
export async function borrowIn(opId: string, inp: BorrowInput, who: Who): Promise<InRental> {
  noDemo();
  if (!inp.supplierId) throw new Error('Ta’minotchini tanlang');
  if (!inp.lines.length) throw new Error('Kamida bitta narsa qo‘shing');
  if (inp.date > todayStr()) throw new Error('Sana kelajakda bo‘lishi mumkin emas');
  const keys = inp.lines.map(l => l.productId || 'new:' + l.name.trim().toLowerCase());
  if (new Set(keys).size !== keys.length) throw new Error('Bir narsa ikki marta yozilgan — sonini birlashtiring');
  inp.lines.forEach(l => {
    if (!l.name.trim()) throw new Error('Nomini yozing');
    assertPosInt(l.setSize, l.name + ': komplektdagi dona soni');
    assertPosInt(l.qty, l.name + ' soni');
    if (!(l.price >= 0)) throw new Error(l.name + ': egasining narxi noto‘g‘ri');
  });
  return runTransaction(db, async tx => {
    await guard(tx, opId);
    const cref = doc(db, 'meta', 'counters'); const cs = await tx.get(cref);
    const prods = new Map<string, { ref: DocumentReference; p: Product }>();
    for (const l of inp.lines) if (l.productId) {
      const ref = doc(db, 'products', l.productId); const s = await tx.get(ref);
      if (!s.exists()) throw new Error('Mahsulot topilmadi');
      const p = s.data() as Product;
      // v1.0.24: olingan narsa O'Z omboridagi mahsulotga qo'shiladi (umumiy ombor). Eski ta'minotchi mahsuloti — faqat o'z egasiniki.
      if (p.source === 'taminotchi' && p.supplierId !== inp.supplierId) throw new Error(`${p.name}: bu ta’minotchining mahsuloti emas`);
      prods.set(l.productId, { ref, p });
    }
    const no = ((cs.exists() ? cs.data().inRental : 0) || 0) + 1;
    tx.set(cref, { ...(cs.exists() ? cs.data() : {}), inRental: no });
    // Yangi qatorlar uchun id lar oldindan (qismlar asosiy mahsulotga bog'lanishi uchun)
    const ids = inp.lines.map(l => l.productId || doc(collection(db, 'products')).id);
    const items: RentItem[] = [];
    inp.lines.forEach((l, k) => {
      const pid = ids[k];
      let pname = l.name.trim(), total: number, rented = 0;
      if (l.productId) {
        const { ref: pref, p } = prods.get(pid)!;
        if (p.setSize !== l.setSize) throw new Error(`${p.name}: 1 komplekt = ${p.setSize} dona, siz ${l.setSize} yozdingiz`);
        pname = p.name; total = p.total + l.qty; rented = p.rented;
        tx.update(pref, { total, borrowed: (p.borrowed || 0) + l.qty, archived: false, lastOp: opId, updatedAt: nowIso() });
      } else {
        total = l.qty;
        const parentId = l.parentId || (l.parentLine != null && l.parentLine !== k ? ids[l.parentLine] : undefined);
        tx.set(doc(db, 'products', pid), {
          name: pname, unit: l.setSize > 1 ? 'komplekt' : 'dona', setSize: l.setSize, basis: l.setSize > 1 ? l.basis : 'dona',
          price: l.clientPrice ?? l.price, total: l.qty, rented: 0, borrowed: l.qty, archived: false, order: 1000 + no * 10 + k,
          ...(parentId ? { parentId } : {}), // v1.0.24: yangi nom ham o'z omboriga (umumiy) qo'shiladi
          lastOp: opId, updatedAt: nowIso(),
        });
      }
      items.push(clean({ productId: pid, name: pname, unit: l.setSize > 1 ? 'komplekt' : 'dona', setSize: l.setSize, qty: l.qty,
        basis: l.setSize > 1 ? l.basis : 'dona', method: l.method, price: l.price, termDays: l.method === 'muddat' ? l.termDays : undefined }));
      tx.set(doc(collection(db, 'moves')), move(pid, pname, 'olindi', l.qty, total, rented, `${inp.supplierName}dan olindi №${no}`, who));
    });
    const ref = doc(collection(db, 'inRentals'));
    const r = clean({
      no, supplierId: inp.supplierId, supplierName: inp.supplierName, date: inp.date, createdAt: nowIso(), items, returns: [],
      includeReturnDay: inp.includeReturnDay, status: 'open', note: inp.note, by: who.id, byName: who.name, opId,
    });
    tx.set(ref, r);
    audit(tx, opId, who, 'taminotchi.olindi', `№${no} ${inp.supplierName}: ` + items.map(i => `${i.name} ${i.qty}`).join(', '), { inRentalId: ref.id });
    return { id: ref.id, ...(r as any) } as InRental;
  });
}

export async function returnToSupplier(opId: string, id: string, lines: { idx: number; qty: number }[], date: string, who: Who) {
  noDemo();
  const ls = lines.filter(l => l.qty > 0);
  if (!ls.length) throw new Error('Qaytarilayotgan miqdorni kiriting');
  if (date > todayStr()) throw new Error('Sana kelajakda bo‘lishi mumkin emas');
  await runTransaction(db, async tx => {
    await guard(tx, opId);
    const ref = doc(db, 'inRentals', id); const s = await tx.get(ref);
    if (!s.exists()) throw new Error('Topilmadi');
    const r = { id, ...(s.data() as any) } as InRental;
    if (date < r.date) throw new Error('Qaytarish sanasi olingan sanadan oldin bo‘lishi mumkin emas');
    const prods = new Map<string, { ref: DocumentReference; p: Product }>();
    for (const l of ls) {
      const it = r.items[l.idx]; if (!it) throw new Error('Noto‘g‘ri qator');
      if (!prods.has(it.productId)) {
        const pref = doc(db, 'products', it.productId); const ps = await tx.get(pref);
        if (!ps.exists()) throw new Error('Mahsulot topilmadi');
        prods.set(it.productId, { ref: pref, p: ps.data() as Product });
      }
    }
    const raw: StoredReturn[] = r.returns || [];
    const no = Math.max(0, ...raw.map(x => x.no)) + 1;
    const at = nowIso();
    const stored: StoredReturn[] = raw.filter(x => !x.voided); // amaldagi qaytarishlar
    const added: StoredReturn[] = [];
    for (const l of ls) {
      const it = r.items[l.idx];
      try { applyReturn(remainingFor(it, l.idx, stored), l.qty); } catch (e: any) { throw new Error(`${it.name}: ${e.message.replace('mijozdagi', 'olingan')}`); }
      const ne: StoredReturn = { idx: l.idx, qty: l.qty, date, at, no, opId, by: who.id, byName: who.name };
      stored.push(ne); added.push(ne);
      const e = prods.get(it.productId)!;
      const free = e.p.total - e.p.rented;
      if (l.qty > free) throw new Error(`${it.name}: omborda bo‘sh ${free} dona bor, ${l.qty} qaytarib bo‘lmaydi (qolgani mijozlarda)`);
      e.p = { ...e.p, total: e.p.total - l.qty, borrowed: Math.max(0, (e.p.borrowed || 0) - l.qty) };
      tx.set(doc(collection(db, 'moves')), move(it.productId, it.name, 'egasiga', -l.qty, e.p.total, e.p.rented, `${r.supplierName}ga qaytarildi (№${r.no})`, who));
    }
    const open = r.items.some((it, i) => remainingFor(it, i, stored) > 0);
    for (const [, e] of prods) tx.update(e.ref, { total: e.p.total, borrowed: e.p.borrowed, lastOp: opId, updatedAt: at });
    tx.update(ref, { returns: [...raw, ...added], status: open ? 'open' : 'closed', lastOp: opId, updatedAt: at });
    audit(tx, opId, who, 'taminotchi.qaytarildi', `№${r.no} ${r.supplierName}ga: ` + ls.map(l => `${r.items[l.idx].name} ${l.qty}`).join(', '), { inRentalId: id });
  });
}

export async function addSupplierPayment(opId: string, p: { supplierId: string; amount: number; method: 'naqd' | 'bank' | 'chegirma'; date: string; note: string }, who: Who) {
  noDemo();
  if (!p.supplierId) throw new Error('Ta’minotchini tanlang');
  if (!(p.amount > 0) || !Number.isFinite(p.amount)) throw new Error('Summani to‘g‘ri kiriting');
  if (p.date > todayStr()) throw new Error('Sana kelajakda bo‘lishi mumkin emas');
  await runTransaction(db, async tx => {
    await guard(tx, opId);
    tx.set(doc(db, 'supplierPayments', opId), { ...p, amount: Math.round(p.amount), opId, at: nowIso(), by: who.id, byName: who.name, voided: false });
    audit(tx, opId, who, 'taminotchi.tolov', `Ta’minotchiga to‘lov ${Math.round(p.amount)} so‘m (${p.method})`, { supplierId: p.supplierId });
  });
}
export async function voidSupplierPayment(opId: string, id: string, reason: string, who: Who) {
  noDemo();
  if (!reason.trim()) throw new Error('Sababni yozing');
  await runTransaction(db, async tx => {
    await guard(tx, opId);
    const ref = doc(db, 'supplierPayments', id); const s = await tx.get(ref);
    if (!s.exists() || s.data().voided) throw new Error('To‘lov topilmadi yoki bekor qilingan');
    tx.update(ref, { voided: true, voidReason: reason, voidedBy: who.name, voidedAt: nowIso(), lastOp: opId });
    audit(tx, opId, who, 'taminotchi.tolov_bekor', `Ta’minotchi to‘lovi ${s.data().amount} bekor: ${reason}`, { paymentId: id });
  });
}

/** Egasiga qaytarishni bekor qilish (admin): mahsulot yana "olingan" hisoblanadi, egasining puli qayta yuradi */
export async function voidSupplierReturn(opId: string, id: string, retNo: number, reason: string, who: Who) {
  noDemo();
  if (!reason.trim()) throw new Error('Sababni yozing');
  await runTransaction(db, async tx => {
    await guard(tx, opId);
    const ref = doc(db, 'inRentals', id); const s = await tx.get(ref);
    if (!s.exists()) throw new Error('Topilmadi');
    const r = { id, ...(s.data() as any) } as InRental;
    const raw: StoredReturn[] = r.returns || [];
    const mine = raw.filter(x => x.no === retNo && !x.voided);
    if (!mine.length) throw new Error('Qaytarish topilmadi yoki allaqachon bekor qilingan');
    const sums = new Map<string, number>();
    for (const x of mine) { const pid = r.items[x.idx].productId; sums.set(pid, (sums.get(pid) || 0) + x.qty); }
    const at = nowIso();
    for (const [pid, q] of sums) {
      const pref = doc(db, 'products', pid); const ps = await tx.get(pref);
      if (!ps.exists()) throw new Error('Mahsulot topilmadi');
      const p = ps.data() as Product;
      tx.update(pref, { total: p.total + q, borrowed: (p.borrowed || 0) + q, archived: false, lastOp: opId, updatedAt: at });
      tx.set(doc(collection(db, 'moves')), move(pid, p.name, 'olindi', q, p.total + q, p.rented, `Egasiga qaytarish №${retNo} bekor (№${r.no})`, who));
    }
    tx.update(ref, { returns: raw.map(x => (x.no === retNo && !x.voided ? { ...x, voided: true, voidReason: reason, voidedBy: who.name, voidedAt: at } : x)), status: 'open', lastOp: opId, updatedAt: at });
    audit(tx, opId, who, 'taminotchi.qaytarish_bekor', `№${r.no} ${r.supplierName}: egasiga qaytarish №${retNo} bekor — ${reason}`, { inRentalId: id });
  });
}

/** Ta'minotchidan olingan sanani tuzatish (admin) */
export async function changeInRentalDate(opId: string, id: string, date: string, who: Who) {
  noDemo();
  if (!date) throw new Error('Sanani tanlang');
  if (date > todayStr()) throw new Error('Kelajak sanani qo‘yib bo‘lmaydi');
  await runTransaction(db, async tx => {
    const a = await tx.get(doc(db, 'audit', opId)); if (a.exists()) throw new DuplicateOp();
    const ref = doc(db, 'inRentals', id); const s = await tx.get(ref);
    if (!s.exists()) throw new Error('Topilmadi');
    const r = s.data() as InRental;
    const firstRet = (r.returns || []).reduce((m: string, x: any) => (!m || x.date < m ? x.date : m), '');
    if (firstRet && date > firstRet) throw new Error('Egasiga birinchi qaytarishdan keyin bo‘lolmaydi');
    tx.update(ref, { date, updatedAt: nowIso(), lastOp: opId });
    tx.set(doc(db, 'audit', opId), { action: 'taminotchi.sana', summary: `Olish №${r.no}: sana ${r.date} → ${date}`, by: who.id, byName: who.name, at: nowIso(), data: { id, from: r.date, to: date } });
  });
}

/**
 * v1.0.24: Ta'minotchiga qaytarish — ta'minotchi bo'yicha (alohida olishni tanlamasdan).
 * Eng oldin olingan ochiq olishdan boshlab yopiladi (FIFO), shuning uchun egasining ijarasi to'g'ri hisoblanadi.
 * Ombordagi bo'sh miqdordan ko'p qaytarib bo'lmaydi (qolgani mijozlarda).
 */
export async function returnToSupplierFifo(opId: string, supplierId: string, lines: { productId: string; qty: number }[], date: string, who: Who) {
  noDemo();
  const ls = lines.filter(l => l.qty > 0);
  if (!ls.length) throw new Error('Qaytarilayotgan miqdorni kiriting');
  if (date > todayStr()) throw new Error('Sana kelajakda bo‘lishi mumkin emas');
  const snap = await getDocs(query(collection(db, 'inRentals'), where('supplierId', '==', supplierId)));
  const ids = snap.docs.map(x => ({ id: x.id, ...(x.data() as any) }) as InRental).filter(r => r.status === 'open')
    .sort((a, b) => a.date.localeCompare(b.date) || a.no - b.no).map(r => r.id);
  if (!ids.length) throw new Error('Bu ta’minotchidan olingan, qaytmagan narsa yo‘q');
  await runTransaction(db, async tx => {
    await guard(tx, opId);
    const rs: { ref: DocumentReference; r: InRental }[] = [];
    for (const id of ids) { const ref = doc(db, 'inRentals', id); const s = await tx.get(ref); if (s.exists()) rs.push({ ref, r: { id, ...(s.data() as any) } as InRental }); }
    const prods = new Map<string, { ref: DocumentReference; p: Product }>();
    for (const l of ls) {
      const pref = doc(db, 'products', l.productId); const ps = await tx.get(pref);
      if (!ps.exists()) throw new Error('Mahsulot topilmadi');
      prods.set(l.productId, { ref: pref, p: ps.data() as Product });
    }
    const at = nowIso(); const touched = new Map<string, { ref: DocumentReference; r: InRental; raw: StoredReturn[]; add: StoredReturn[]; no: number }>();
    const parts: string[] = [];
    for (const l of ls) {
      const e = prods.get(l.productId)!;
      const free = e.p.total - e.p.rented;
      if (l.qty > free) throw new Error(`${e.p.name}: omborda bo‘sh ${free} dona bor, ${l.qty} qaytarib bo‘lmaydi (qolgani mijozlarda)`);
      let need = l.qty;
      for (const { ref, r } of rs) {
        if (need <= 0) break;
        if (date < r.date) continue;
        const t = touched.get(r.id) || { ref, r, raw: r.returns || [], add: [], no: Math.max(0, ...(r.returns || []).map(x => x.no)) + 1 };
        const active = [...t.raw.filter(x => !x.voided), ...t.add];
        r.items.forEach((it, i) => {
          if (need <= 0 || it.productId !== l.productId) return;
          const left = remainingFor(it, i, active); if (left <= 0) return;
          const q = Math.min(left, need); need -= q;
          const ne: StoredReturn = { idx: i, qty: q, date, at, no: t.no, opId, by: who.id, byName: who.name };
          t.add.push(ne); active.push(ne);
        });
        if (t.add.length) touched.set(r.id, t);
      }
      if (need > 0) throw new Error(`${e.p.name}: bu ta’minotchidan ${l.qty - need} dona olingan (shu sanagacha) — ${l.qty} qaytarib bo‘lmaydi`);
      e.p = { ...e.p, total: e.p.total - l.qty, borrowed: Math.max(0, (e.p.borrowed || 0) - l.qty) };
      tx.set(doc(collection(db, 'moves')), move(l.productId, e.p.name, 'egasiga', -l.qty, e.p.total, e.p.rented, `${rs[0].r.supplierName}ga qaytarildi`, who));
      parts.push(`${e.p.name} ${l.qty}`);
    }
    for (const [, e] of prods) tx.update(e.ref, { total: e.p.total, borrowed: e.p.borrowed, lastOp: opId, updatedAt: at });
    for (const [, t] of touched) {
      const all = [...t.raw, ...t.add]; const act = all.filter(x => !x.voided);
      const open = t.r.items.some((it, i) => remainingFor(it, i, act) > 0);
      tx.update(t.ref, { returns: all, status: open ? 'open' : 'closed', lastOp: opId, updatedAt: at });
    }
    audit(tx, opId, who, 'taminotchi.qaytarildi', `${rs[0].r.supplierName}ga: ${parts.join(', ')} (${date})`, { supplierId });
  });
}

/**
 * v1.0.24: Olishdagi narxni tuzatish (faqat admin). fromDate bo'lmasa — butun davr uchun;
 * bo'lsa — shu sanadan yangi narx (mijoz shartnomasidagidek, narx davrlari bilan). Miqdor o'zgarmaydi.
 */
export async function changeInRentalPrices(opId: string, id: string, prices: Record<number, number>, who: Who, fromDate?: string) {
  noDemo();
  if (fromDate && fromDate > todayStr()) throw new Error('Kelajak sanani qo‘yib bo‘lmaydi');
  await runTransaction(db, async tx => {
    await guard(tx, opId);
    const ref = doc(db, 'inRentals', id); const s = await tx.get(ref);
    if (!s.exists()) throw new Error('Olish topilmadi');
    const r = s.data() as InRental;
    const items = [...r.items]; const ch: string[] = [];
    for (const [k, np] of Object.entries(prices)) {
      const i = Number(k); const it = r.items[i];
      if (!it) continue;
      if (!(np >= 0) || !Number.isFinite(np)) throw new Error(`${it.name}: narx noto‘g‘ri`);
      const start = it.from || r.date;
      if (!fromDate || fromDate <= start) {
        if (np === it.price && !(it.prices || []).length) continue;
        items[i] = { ...it, price: np, prices: [] as any }; ch.push(`${it.name} ${it.price} → ${np} (butun davr)`); continue;
      }
      const list = (it.prices || []).filter(x => x.from < fromDate);
      items[i] = { ...it, prices: [...list, { from: fromDate, price: np }] };
      ch.push(`${it.name} → ${np} (${fromDate} dan)`);
    }
    if (!ch.length) throw new Error('Narx o‘zgarmadi');
    tx.update(ref, { items: JSON.parse(JSON.stringify(items)), updatedAt: nowIso(), lastOp: opId });
    audit(tx, opId, who, 'taminotchi.narx', `Olish №${r.no} (${r.supplierName}): narx — ${ch.join(', ')}`, { inRentalId: id });
  });
}
