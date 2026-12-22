// v1.0.25: botda hisob PDF — ilovadagi dalolatnoma funksiyasining o'zi (src/app/lib/pdf.ts), ma'lumot Admin SDK bilan o'qiladi.
import { adb } from './fb';
import { issueActPdf as actPdf } from './app/lib/pdf';
import { setDayOffs, clientTotals, rentalSkipped, rentalAccruedAtSite, itemSite } from './app/core/aggregate';
import { todayStr } from './app/core/calc';
import type { Rental, Client, Site, Payment, Settings, DayOff } from './app/core/types';

const all = async <T>(col: string): Promise<T[]> => (await adb.collection(col).get()).docs.map(d => ({ id: d.id, ...(d.data() as any) }));
export const safePdfName = (s: string) => s.replace(/[‘’ʻʼ`']/g, '').replace(/[^\w.\- ]+/g, '').replace(/\s+/g, '_') || 'hisob.pdf';

export async function issueActPdf(rid: string): Promise<{ buf: Buffer; name: string; caption: string }> {
  const rs = await adb.collection('rentals').doc(rid).get();
  if (!rs.exists) throw new Error('Shartnoma topilmadi');
  const r = { id: rid, ...(rs.data() as any) } as Rental;
  const [cs, sites, rentals, pays, offs, ss] = await Promise.all([
    adb.collection('clients').doc(r.clientId).get(), all<Site>('sites'), all<Rental>('rentals'),
    all<Payment>('payments'), all<DayOff>('dayoffs'), adb.collection('meta').doc('settings').get(),
  ]);
  setDayOffs(offs); // dam kunlari — ilovadagidek hisobdan chiqadi
  const c = cs.exists ? ({ id: cs.id, ...(cs.data() as any) } as Client) : undefined;
  const st = sites.find(x => x.id === r.siteId);
  const s = (ss.exists ? ss.data() : {}) as Settings;
  const today = todayStr();
  const mine = rentals.filter(x => x.clientId === r.clientId);
  const sids = [...new Set(r.items.map((_, i) => itemSite(r, i)))];
  const accrued = sids.map(sid => ({ site: sites.find(x => x.id === sid)?.name || '', amount: rentalAccruedAtSite(r, sid, today) }));
  const ct = clientTotals(r.clientId, mine, pays.filter(p => p.clientId === r.clientId), today);
  const blob = actPdf(r, c, st, s, { sites, accrued, paid: ct.paid, debt: ct.debt, skipped: rentalSkipped(r, today) });
  const buf = Buffer.from(await blob.arrayBuffer());
  return { buf, name: `Hisob_${r.no}_${c?.name || ''}.pdf`, caption: `Ijara hisobi №${r.no}${c ? ' · ' + c.name : ''}${st ? ' · ' + st.name : ''}` };
}
