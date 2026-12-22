// v1.0.25: botda hisob PDF — ilovadagi dalolatnoma funksiyasining o'zi (src/app/lib/pdf.ts), ma'lumot Admin SDK bilan o'qiladi.
import { adb } from './fb';
import { issueActPdf as actPdf, supplierLedgerPdf } from './app/lib/pdf';
import { setDayOffs, setSupplierWeekOff, clientTotals, rentalSkipped, rentalAccruedAtSite, itemSite } from './app/core/aggregate';
import { todayStr } from './app/core/calc';
import type { Rental, Client, Site, Payment, Settings, DayOff, Supplier, InRental, SupplierPayment } from './app/core/types';

const all = async <T>(col: string): Promise<T[]> => (await adb.collection(col).get()).docs.map(d => ({ id: d.id, ...(d.data() as any) }));
/** Ilovadagidek: bekor qilingan qaytarishlar hisobga kirmaydi (allReturns — tarix uchun) */
const norm = <T extends { returns?: any[] }>(r: T): T => ({ ...r, allReturns: r.returns || [], returns: (r.returns || []).filter((x: any) => !x.voided) });
export const safePdfName = (s: string) => s.replace(/[‘’ʻʼ`']/g, '').replace(/[^\w.\- ]+/g, '').replace(/\s+/g, '_') || 'hisob.pdf';

export async function issueActPdf(rid: string): Promise<{ buf: Buffer; name: string; caption: string }> {
  const rs = await adb.collection('rentals').doc(rid).get();
  if (!rs.exists) throw new Error('Shartnoma topilmadi');
  const r = norm({ id: rid, ...(rs.data() as any) }) as Rental;
  const [cs, sites, rentals, pays, offs, ss] = await Promise.all([
    adb.collection('clients').doc(r.clientId).get(), all<Site>('sites'), all<Rental>('rentals'),
    all<Payment>('payments'), all<DayOff>('dayoffs'), adb.collection('meta').doc('settings').get(),
  ]);
  setDayOffs(offs); // dam kunlari — ilovadagidek hisobdan chiqadi
  const c = cs.exists ? ({ id: cs.id, ...(cs.data() as any) } as Client) : undefined;
  const st = sites.find(x => x.id === r.siteId);
  const s = (ss.exists ? ss.data() : {}) as Settings;
  const today = todayStr();
  const mine = rentals.filter(x => x.clientId === r.clientId && !x.voided).map(norm);
  const sids = [...new Set(r.items.map((_, i) => itemSite(r, i)))];
  const accrued = sids.map(sid => ({ site: sites.find(x => x.id === sid)?.name || '', amount: rentalAccruedAtSite(r, sid, today) }));
  const ct = clientTotals(r.clientId, mine, pays.filter(p => p.clientId === r.clientId), today);
  const blob = actPdf(r, c, st, s, { sites, accrued, paid: ct.paid, debt: ct.debt, skipped: rentalSkipped(r, today) });
  const buf = Buffer.from(await blob.arrayBuffer());
  return { buf, name: `Hisob_${r.no}_${c?.name || ''}.pdf`, caption: `Ijara hisobi №${r.no}${c ? ' · ' + c.name : ''}${st ? ' · ' + st.name : ''}` };
}

/** v1.0.29: ta'minotchi hisob PDF — ilovadagi «PDF» bilan bir xil */
export async function supplierPdf(supId: string): Promise<{ buf: Buffer; name: string; caption: string }> {
  const ss = await adb.collection('suppliers').doc(supId).get();
  if (!ss.exists) throw new Error('Ta’minotchi topilmadi');
  const sup = { id: ss.id, ...(ss.data() as any) } as Supplier;
  const [ins, pays, offs, st] = await Promise.all([
    adb.collection('inRentals').where('supplierId', '==', supId).get().then(q => q.docs.map(d => norm({ id: d.id, ...(d.data() as any) }) as InRental)),
    adb.collection('supplierPayments').where('supplierId', '==', supId).get().then(q => q.docs.map(d => ({ id: d.id, ...(d.data() as any) }) as SupplierPayment)),
    all<DayOff>('dayoffs'), adb.collection('meta').doc('settings').get(),
  ]);
  setDayOffs(offs); setSupplierWeekOff([sup]); // v1.0.30: haftalik dam kuni
  const blob = supplierLedgerPdf({ sup, ins, pays, s: (st.exists ? st.data() : {}) as Settings, asOf: todayStr() });
  return { buf: Buffer.from(await blob.arrayBuffer()), name: `Taminotchi_${sup.name}.pdf`, caption: `Ta’minotchi hisobi: ${sup.name}` };
}
