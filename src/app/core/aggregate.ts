// Ijara, to'lov va qarzlarni yig'ish (sof funksiyalar — testlanadi).
import { payLabel } from './types';
import { rentalTotal, remainingFor, itemDailyNow, accrualInRange, parseDay, dayToStr, formatQty, fmtNum, heldOnDay } from './calc';
import type { Rental, Payment, Product, Client, Site, InRental, SupplierPayment, Supplier, DayOff } from './types';
import type { OffFn } from './calc';

// ---------- Dam kunlari (yomg'ir, qor, bayram): shu kunlarda ijara hisoblanmaydi ----------
let DAYOFFS: DayOff[] = [];
export function setDayOffs(list: DayOff[]) { DAYOFFS = list.filter(o => !o.voided); }
const inOff = (o: DayOff, d: number) => d >= parseDay(o.from) && d <= parseDay(o.to);
/** Mijoz shartnomasi uchun dam kunlari */
export function offForClient(clientId: string): OffFn | undefined {
  const os = DAYOFFS.filter(o => o.clients === 'all' || (Array.isArray(o.clients) && o.clients.includes(clientId)));
  return os.length ? (d => os.some(o => inOff(o, d))) : undefined;
}
export const WEEK = ['Du', 'Se', 'Ch', 'Pa', 'Ju', 'Sh', 'Ya'];
/** 0=Du ... 6=Ya (kun raqami 1970-01-01 = payshanba dan) */
export const weekdayOf = (n: number) => (((n + 3) % 7) + 7) % 7;
/** Shartnoma uchun: mijozning dam kunlari + shartnomaning haftalik dam kunlari */
export function offForRental(r: { clientId: string; weekOff?: number[] }): OffFn | undefined {
  const base = offForClient(r.clientId);
  const w = r.weekOff && r.weekOff.length ? new Set(r.weekOff) : null;
  if (!w) return base;
  return d => w.has(weekdayOf(d)) || (base ? base(d) : false);
}
/** Dam kunlari sababli hisoblanmagan ijara (faqat ma'lumot uchun) */
export function rentalSkipped(r: Rental, asOf: string): { amount: number; days: number } {
  const off = offForRental(r);
  if (!off || r.date > asOf) return { amount: 0, days: 0 };
  const full = rentalTotal(r.items, r.date, r.returns, asOf, r.includeReturnDay);
  const net = rentalTotal(r.items, r.date, r.returns, asOf, r.includeReturnDay, undefined, undefined, off);
  let days = 0; for (let d = parseDay(r.date), e = parseDay(asOf); d <= e; d++) if (off(d)) days++;
  return { amount: Math.round(full - net), days };
}
/** v1.0.30: ta'minotchilarning haftalik dam kunlari (ilova/bot ro'yxat kelganda o'rnatadi) */
let SUPWEEK = new Map<string, Set<number>>();
export function setSupplierWeekOff(list: { id: string; weekOff?: number[] }[]) {
  SUPWEEK = new Map(list.filter(s => s.weekOff && s.weekOff.length).map(s => [s.id, new Set(s.weekOff)]));
}
/** Ta'minotchi olishi uchun dam kunlari: sanalar (yomg'ir, bayram) + haftalik dam kuni */
export function offForSupplier(supplierId: string): OffFn | undefined {
  const os = DAYOFFS.filter(o => o.suppliers === 'all' || (Array.isArray(o.suppliers) && o.suppliers.includes(supplierId)));
  const w = SUPWEEK.get(supplierId);
  if (!os.length && !w) return undefined;
  return d => (w ? w.has(weekdayOf(d)) : false) || os.some(o => inOff(o, d));
}
/** Ta'minotchi bo'yicha dam kunlari sababli yozilmagan ijara (ma'lumot uchun) */
export function supplierSkipped(ins: InRental[], asOf: string): { amount: number; days: number } {
  if (!ins.length) return { amount: 0, days: 0 };
  const off = offForSupplier(ins[0].supplierId);
  if (!off) return { amount: 0, days: 0 };
  let amount = 0; const days = new Set<number>();
  for (const r of ins) {
    if (r.date > asOf) continue;
    amount += rentalTotal(r.items, r.date, r.returns, asOf, r.includeReturnDay) - rentalTotal(r.items, r.date, r.returns, asOf, r.includeReturnDay, undefined, undefined, off);
    const end = r.status === 'open' ? asOf : ((r.returns || []).map(x => x.date).sort().pop() || asOf);
    for (let d = parseDay(r.date), e = parseDay(end); d <= e; d++) if (off(d)) days.add(d);
  }
  return { amount: Math.round(amount), days: days.size };
}
/** Qator qaysi obyektda (ko'chirilgan bo'lsa — yangi obyekt) */
export const itemSite = (r: Rental, i: number) => r.items[i]?.siteId || r.siteId;

/** paid — qarzdan ayirilgan hammasi (pul + chegirma); cash — haqiqiy pul; disc — dam kunlari chegirmasi */
export interface Totals { accrued: number; paid: number; debt: number; daily: number; cash?: number; disc?: number }

export function rentalAccrued(r: Rental, asOf: string): number {
  return rentalTotal(r.items, r.date, r.returns, asOf, r.includeReturnDay, undefined, undefined, offForRental(r));
}
/** Shartnomaning bitta obyektga tegishli qismi */
export function rentalAccruedAtSite(r: Rental, siteId: string, asOf: string): number {
  const off = offForRental(r);
  return Math.round(r.items.reduce((s, it, i) => s + (itemSite(r, i) === siteId ? accrualInRange(it, i, r.date, r.returns, asOf, r.includeReturnDay, undefined, undefined, off) : 0), 0));
}
export function rentalDailyNow(r: Rental, asOf: string): number {
  if (r.date > asOf) return 0;
  // O'tgan sanaga: o'sha kunda hali bo'lmagan qaytarishlar va qo'shimchalar hisobga olinmaydi
  const rets = r.returns.filter(x => x.date <= asOf);
  return Math.round(r.items.reduce((s, it, i) => s + (it.from && it.from > asOf ? 0 : itemDailyNow(it, remainingFor(it, i, rets), asOf)), 0));
}
export function rentalRemainingPieces(r: Rental): number[] {
  return r.items.map((it, i) => remainingFor(it, i, r.returns));
}
const live = (p: Payment) => !p.voided;

export function totalsFor(rentals: Rental[], payments: Payment[], asOf: string): Totals {
  const accrued = rentals.reduce((s, r) => s + rentalAccrued(r, asOf), 0);
  const ps = payments.filter(live);
  const paid = ps.reduce((s, p) => s + p.amount, 0);
  const disc = ps.filter(p => p.method === 'chegirma').reduce((s, p) => s + p.amount, 0);
  const daily = rentals.reduce((s, r) => s + rentalDailyNow(r, asOf), 0);
  return { accrued, paid, debt: Math.round(accrued - paid), daily, cash: paid - disc, disc };
}
export function clientTotals(clientId: string, rentals: Rental[], payments: Payment[], asOf: string): Totals {
  return totalsFor(rentals.filter(r => r.clientId === clientId), payments.filter(p => p.clientId === clientId), asOf);
}
export function siteTotals(siteId: string, rentals: Rental[], payments: Payment[], asOf: string): Totals {
  // Ko'chirilgan qatorlar yangi obyektga yoziladi
  const rs = rentals.filter(r => r.items.some((_, i) => itemSite(r, i) === siteId));
  const accrued = rs.reduce((s, r) => s + rentalAccruedAtSite(r, siteId, asOf), 0);
  const paid = payments.filter(p => !p.voided && p.siteId === siteId).reduce((s, p) => s + p.amount, 0);
  const daily = Math.round(rs.reduce((s, r) => s + (r.date > asOf ? 0 : r.items.reduce((a, it, i) => a + (itemSite(r, i) === siteId ? itemDailyNow(it, remainingFor(it, i, r.returns)) : 0), 0)), 0));
  return { accrued, paid, debt: Math.round(accrued - paid), daily };
}
/** Mahsulot bo'yicha jami ijara daromadi (hisoblangan) */
export function productRevenue(productId: string, rentals: Rental[], asOf: string, from?: string, to?: string): number {
  let s = 0;
  for (const r of rentals) r.items.forEach((it, i) => {
    if (it.productId === productId) s += accrualInRange(it, i, r.date, r.returns, asOf, r.includeReturnDay, from, to, offForRental(r));
  });
  return Math.round(s);
}

export interface Dashboard { total: number; rented: number; free: number; todayIncome: number; debt: number; clients: number }
export function dashboard(products: Product[], rentals: Rental[], payments: Payment[] | null, clients: Client[], asOf: string): Dashboard {
  const act = products.filter(p => !p.archived && !p.parentId && p.source !== 'taminotchi'); // qismlar va ta'minotchi mollari asosiy sonlarga qo'shilmaydi
  const t = totalsFor(rentals, payments || [], asOf);
  return {
    total: act.reduce((s, p) => s + p.total, 0),
    rented: act.reduce((s, p) => s + p.rented, 0),
    free: act.reduce((s, p) => s + (p.total - p.rented), 0),
    todayIncome: t.daily,
    debt: payments ? t.debt : NaN,
    clients: clients.length,
  };
}

// ===================== IJARAGA OLINGAN (ta'minotchi) =====================
export const inRentalAccrued = (r: InRental, asOf: string) => rentalTotal(r.items, r.date, r.returns, asOf, r.includeReturnDay, undefined, undefined, offForSupplier(r.supplierId));
export const inRentalDailyNow = (r: InRental, asOf: string) =>
  r.date > asOf ? 0 : Math.round(r.items.reduce((s, it, i) => s + itemDailyNow(it, remainingFor(it, i, r.returns)), 0));
export function supplierTotals(supplierId: string | null, ins: InRental[], pays: SupplierPayment[], asOf: string): Totals {
  const rs = ins.filter(r => !supplierId || r.supplierId === supplierId);
  const accrued = rs.reduce((s, r) => s + inRentalAccrued(r, asOf), 0);
  const ps = pays.filter(p => !p.voided && (!supplierId || p.supplierId === supplierId));
  const paid = ps.reduce((s, p) => s + p.amount, 0);
  const disc = ps.filter(p => p.method === 'chegirma').reduce((s, p) => s + p.amount, 0);
  return { accrued, paid, debt: Math.round(accrued - paid), daily: rs.reduce((s, r) => s + inRentalDailyNow(r, asOf), 0), cash: paid - disc, disc };
}

/**
 * Olingan mahsulotdan foyda. Qoida: har kuni olingan mahsulot mijozlarga BIRINCHI bo'lib berilgan deb hisoblanadi.
 * Shu kuni mahsulotning mijozlardagi ijara daromadidan min(olingan, ijarada)/ijarada ulushi olingan mahsulotga yoziladi,
 * bir nechta ta'minotchi bo'lsa — ulardagi miqdorga mutanosib. Egasiga to'lov — o'z shartnomasi bo'yicha.
 */
export interface BorrowLine { revenue: number; cost: number; profit: number }
export function borrowedProfit(ins: InRental[], rentals: Rental[], asOf: string, from?: string, to?: string) {
  const per = new Map<string, BorrowLine>();
  ins.forEach(r => per.set(r.id, { revenue: 0, cost: 0, profit: 0 }));
  if (!ins.length) return { per, revenue: 0, cost: 0, profit: 0 };
  const start = Math.max(Math.min(...ins.map(r => parseDay(r.date))), from ? parseDay(from) : -Infinity);
  const end = Math.min(parseDay(asOf), to ? parseDay(to) : Infinity);
  const products = [...new Set(ins.flatMap(r => r.items.map(it => it.productId)))];
  // To'g'ridan-to'g'ri juftlik: "egasidan olib, shu mijozga berdim" — daromad shu olingan yozuvga yoziladi
  const inIds = new Set(ins.map(r => r.id));
  const linked = rentals.filter(r => r.fromInRental && inIds.has(r.fromInRental));
  const linkedIns = new Set(linked.map(r => r.fromInRental!));
  const pool = rentals.filter(r => !(r.fromInRental && inIds.has(r.fromInRental)));
  for (let d = start; d <= end; d++) {
    const ds = dayToStr(d);
    for (const pid of products) {
      const lines: { id: string; held: number; cost: number }[] = [];
      for (const r of ins) r.items.forEach((it, i) => {
        if (it.productId !== pid) return;
        const cost = accrualInRange(it, i, r.date, r.returns, asOf, r.includeReturnDay, ds, ds, offForSupplier(r.supplierId));
        const held = heldOnDay(it, i, r.date, r.returns, asOf, r.includeReturnDay, d);
        if (!(cost || held)) return;
        if (linkedIns.has(r.id)) { per.get(r.id)!.cost += cost; return; }
        lines.push({ id: r.id, held, cost });
      });
      for (const r of linked) r.items.forEach((it, i) => {
        if (it.productId === pid) per.get(r.fromInRental!)!.revenue += accrualInRange(it, i, r.date, r.returns, asOf, r.includeReturnDay, ds, ds, offForRental(r));
      });
      if (!lines.length) continue;
      let rev = 0, rented = 0;
      for (const r of pool) r.items.forEach((it, i) => {
        if (it.productId !== pid) return;
        rev += accrualInRange(it, i, r.date, r.returns, asOf, r.includeReturnDay, ds, ds, offForRental(r));
        rented += heldOnDay(it, i, r.date, r.returns, asOf, r.includeReturnDay, d);
      });
      const borrowed = lines.reduce((s, l) => s + l.held, 0);
      const attributed = rented > 0 && borrowed > 0 ? rev * Math.min(borrowed, rented) / rented : 0;
      for (const l of lines) {
        const e = per.get(l.id)!;
        e.revenue += borrowed > 0 ? attributed * l.held / borrowed : 0;
        e.cost += l.cost;
      }
    }
  }
  let revenue = 0, cost = 0;
  for (const e of per.values()) { e.revenue = Math.round(e.revenue); e.cost = Math.round(e.cost); e.profit = e.revenue - e.cost; revenue += e.revenue; cost += e.cost; }
  return { per, revenue, cost, profit: revenue - cost };
}
/** Hozir omborda bo'sh turgan, lekin egasiga qaytarilmagan olingan mahsulot (dona) */
export function idleBorrowed(products: Product[]): { p: Product; idle: number }[] {
  return products.map(p => ({ p, idle: Math.min(p.borrowed || 0, p.total - p.rented) })).filter(x => x.idle > 0);
}

// ===================== HISOBOTLAR =====================
export interface Report { title: string; columns: string[]; rows: (string | number)[][]; total?: (string | number)[]; money?: number[] }
export interface RCtx {
  products: Product[]; rentals: Rental[]; payments: Payment[]; clients: Client[]; sites: Site[];
  from: string; to: string; asOf: string;
  inRentals?: InRental[]; supplierPayments?: SupplierPayment[]; suppliers?: Supplier[];
}
const cName = (c: RCtx, id: string) => c.clients.find(x => x.id === id)?.name || '—';
const sName = (c: RCtx, id: string) => c.sites.find(x => x.id === id)?.name || '—';
const capTo = (c: RCtx) => (c.to > c.asOf ? c.asOf : c.to);

export const REPORTS: { key: string; title: string; build: (c: RCtx) => Report }[] = [
  { key: 'daily', title: 'Kunlik ijara', build: c => {
    const rows: (string | number)[][] = []; let tot = 0;
    for (let d = parseDay(c.from); d <= parseDay(capTo(c)); d++) {
      const ds = dayToStr(d);
      const v = Math.round(c.rentals.reduce((s, r) => s + r.items.reduce((a, it, i) =>
        a + accrualInRange(it, i, r.date, r.returns, c.asOf, r.includeReturnDay, ds, ds, offForRental(r)), 0), 0));
      rows.push([ds, v]); tot += v;
    }
    return { title: 'Kunlik ijara', columns: ['Sana', 'Ijara haqi'], rows, total: ['Jami', tot], money: [1] };
  } },
  { key: 'monthly', title: 'Oylik ijara', build: c => {
    const months = new Map<string, number>();
    for (let d = parseDay(c.from); d <= parseDay(capTo(c)); d++) {
      const ds = dayToStr(d);
      const v = c.rentals.reduce((s, r) => s + r.items.reduce((a, it, i) =>
        a + accrualInRange(it, i, r.date, r.returns, c.asOf, r.includeReturnDay, ds, ds, offForRental(r)), 0), 0);
      months.set(ds.slice(0, 7), (months.get(ds.slice(0, 7)) || 0) + v);
    }
    const rows = [...months].map(([m, v]) => [m, Math.round(v)]);
    return { title: 'Oylik ijara', columns: ['Oy', 'Ijara haqi'], rows, total: ['Jami', rows.reduce((s, r) => s + (r[1] as number), 0)], money: [1] };
  } },
  { key: 'debts', title: 'Mijozlar bo‘yicha qarzdorlik', build: c => {
    const rows = c.clients.map(cl => {
      const t = clientTotals(cl.id, c.rentals, c.payments, c.asOf);
      return [cl.name, cl.phone, Math.round(t.accrued), Math.round(t.paid), t.debt];
    }).sort((a, b) => (b[4] as number) - (a[4] as number));
    const sum = (k: number) => rows.reduce((s, r) => s + (r[k] as number), 0);
    return { title: 'Mijozlar bo‘yicha qarzdorlik', columns: ['Mijoz', 'Telefon', 'Hisoblangan', 'To‘langan', 'Qarz'],
      rows, total: ['Jami', '', sum(2), sum(3), sum(4)], money: [2, 3, 4] };
  } },
  { key: 'sites', title: 'Obyektlar bo‘yicha hisob', build: c => {
    const rows = c.sites.map(st => {
      const t = siteTotals(st.id, c.rentals, c.payments, c.asOf);
      return [cName(c, st.clientId), st.name, Math.round(t.accrued), Math.round(t.paid), t.debt, Math.round(t.daily)];
    });
    return { title: 'Obyektlar bo‘yicha hisob', columns: ['Mijoz', 'Obyekt', 'Hisoblangan', 'To‘langan', 'Qarz', 'Kunlik'], rows, money: [2, 3, 4, 5] };
  } },
  { key: 'stock', title: 'Ombordagi qoldiq', build: c => ({
    title: 'Ombordagi qoldiq', columns: ['Mahsulot', 'Jami', 'Ijarada', 'Bo‘sh'],
    rows: c.products.filter(p => !p.archived).map(p => [(p.source === 'taminotchi' ? '[Ta’minotchi] ' : '') + (p.parentId ? (c.products.find(x => x.id === p.parentId)?.name || '') + ' › ' : '') + p.name, formatQty(p.total, p.setSize), formatQty(p.rented, p.setSize), formatQty(p.total - p.rented, p.setSize)]),
  }) },
  { key: 'rented', title: 'Ijaradagi mahsulotlar', build: c => {
    const rows: (string | number)[][] = [];
    for (const r of c.rentals) r.items.forEach((it, i) => {
      const rem = remainingFor(it, i, r.returns);
      if (rem > 0) rows.push([`№${r.no}`, r.date, cName(c, r.clientId), sName(c, r.siteId), it.name, formatQty(rem, it.setSize), Math.round(itemDailyNow(it, rem))]);
    });
    return { title: 'Ijaradagi mahsulotlar', columns: ['Shartnoma', 'Sana', 'Mijoz', 'Obyekt', 'Mahsulot', 'Qoldiq', 'Kunlik'], rows,
      total: ['Jami', '', '', '', '', '', rows.reduce((s, r) => s + (r[6] as number), 0)], money: [6] };
  } },
  { key: 'returns', title: 'Qaytarilgan mahsulotlar', build: c => {
    const rows: (string | number)[][] = [];
    for (const r of c.rentals) for (const x of r.returns) {
      if (x.moved || x.date < c.from || x.date > c.to) continue;
      const it = r.items[x.idx];
      rows.push([x.date, `№${r.no}`, cName(c, r.clientId), sName(c, r.siteId), it.name, formatQty(x.qty, it.setSize)]);
    }
    rows.sort((a, b) => String(a[0]).localeCompare(String(b[0])));
    return { title: 'Qaytarilgan mahsulotlar', columns: ['Sana', 'Shartnoma', 'Mijoz', 'Obyekt', 'Mahsulot', 'Miqdor'], rows };
  } },
  { key: 'payments', title: 'To‘lovlar tarixi', build: c => {
    const ps = c.payments.filter(p => !p.voided && p.date >= c.from && p.date <= c.to).sort((a, b) => a.at.localeCompare(b.at));
    const rows = ps.map(p => [p.date, cName(c, p.clientId), p.siteId ? sName(c, p.siteId) : '—', payLabel(p.method), p.byName, p.amount]);
    return { title: 'To‘lovlar tarixi', columns: ['Sana', 'Mijoz', 'Obyekt', 'Turi', 'Qabul qildi', 'Summa'], rows,
      total: ['Jami', '', '', '', '', ps.reduce((s, p) => s + p.amount, 0)], money: [5] };
  } },
  { key: 'revenue', title: 'Mahsulotlar bo‘yicha daromad', build: c => {
    const rows = c.products.map(p => [p.name, productRevenue(p.id, c.rentals, c.asOf, c.from, c.to)]);
    return { title: 'Mahsulotlar bo‘yicha daromad', columns: ['Mahsulot', 'Daromad'], rows,
      total: ['Jami', rows.reduce((s, r) => s + (r[1] as number), 0)], money: [1] };
  } },
  { key: 'borrowed', title: 'Ijaraga olinganlar (ta’minotchilar)', build: c => {
    const ins = c.inRentals || [];
    const bp = borrowedProfit(ins, c.rentals, c.asOf, c.from, c.to);
    const rows = ins.slice().sort((a, b) => a.no - b.no).map(r => {
      const e = bp.per.get(r.id)!;
      return [`№${r.no}`, r.date, r.supplierName,
        r.items.map((it, i) => `${it.name}: ${formatQty(it.qty, it.setSize)} / qoldi ${formatQty(remainingFor(it, i, r.returns), it.setSize)}`).join('; '),
        e.revenue, e.cost, e.profit];
    });
    return { title: 'Ijaraga olinganlar (ta’minotchilar)', columns: ['№', 'Sana', 'Ta’minotchi', 'Mahsulot: olindi / qoldi', 'Mijozlardan', 'Egasiga', 'Mening foydam'],
      rows, total: ['Jami', '', '', '', bp.revenue, bp.cost, bp.profit], money: [4, 5, 6] };
  } },
  { key: 'profit', title: 'Sof foyda', build: c => {
    const all = Math.round(c.rentals.reduce((s, r) => s + rentalTotal(r.items, r.date, r.returns, c.asOf, r.includeReturnDay, c.from, capTo(c), offForRental(r)), 0));
    const bp = borrowedProfit(c.inRentals || [], c.rentals, c.asOf, c.from, capTo(c));
    const own = all - bp.revenue;
    const rows: (string | number)[][] = [
      ['O‘z mahsulotimdan ijara daromadi', own],
      ['Olingan mahsulotdan mijozlar to‘lovi', bp.revenue],
      ['Olingan mahsulot egalariga ijara', -bp.cost],
      ['Olingan mahsulotdan mening foydam', bp.profit],
    ];
    return { title: 'Sof foyda', columns: ['Ko‘rsatkich', 'Summa'], rows, total: ['SOF FOYDA (o‘zimniki + olingandan)', own + bp.profit], money: [1] };
  } },
];

export function cellText(v: string | number, money: boolean): string {
  return typeof v === 'number' ? (money ? fmtNum(v) : fmtNum(v)) : v;
}
