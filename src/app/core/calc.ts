// LESA OMBORI — hisob-kitob yadrosi.
// Bu faylda hech qanday Firebase yoki UI kodi yo'q: barcha formulalar shu yerda,
// shuning uchun ular tests/core.test.ts orqali alohida tekshiriladi.
// Barcha miqdorlar ichkarida DONA (butun son) sifatida saqlanadi.

export type PriceBasis = 'komplekt' | 'dona';
export type RentMethod = 'kunlik' | 'oylik' | 'muddat' | 'maxsus';

export interface RentItem {
  productId: string;
  name: string;
  unit: string;          // o'lchov birligi (dona, komplekt ...)
  setSize: number;       // 1 komplektdagi dona soni (Lesa = 24, boshqalar = 1)
  qty: number;           // berilgan miqdor, DONA
  basis: PriceBasis;     // narx komplekt uchunmi yoki dona uchunmi
  method: RentMethod;
  price: number;         // kunlik: 1 birlik/kun; oylik: 1 birlik/oy; muddat: 1 birlik/kun; maxsus: jami kelishilgan summa
  /** Qo'shimcha berilgan qator: shu sanadan hisoblanadi (bo'lmasa — shartnoma sanasidan) */
  from?: string;
  /** Narx shu sanadan o'zgargan qator (eskisi shu kundan oldin yopilgan) */
  repriced?: boolean;
  /** Narx o'zgarishlari: shu sanadan boshlab yangi narx (o'sish tartibida) */
  prices?: { from: string; price: number }[];
  /** Boshqa obyektga ko'chirilgan qator: shu obyektda turadi (bo'lmasa — shartnoma obyekti) */
  siteId?: string;
  termDays?: number;     // faqat 'muddat' uchun: kamida necha kun hisoblanadi
}

export interface ReturnEntry {
  idx: number;           // rental.items ichidagi indeks
  qty: number;           // qaytarilgan dona
  date: string;          // YYYY-MM-DD
}

export const METHOD_LABEL: Record<RentMethod, string> = {
  kunlik: 'Kunlik',
  oylik: 'Oylik',
  muddat: 'Belgilangan muddat',
  maxsus: 'Maxsus kelishilgan narx',
};

// ---------- Sana yordamchilari (faqat kalendar sanalar, soat mintaqasi xatosiz) ----------
export function parseDay(d: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d);
  if (!m) throw new Error('Noto\'g\'ri sana: ' + d);
  return Math.round(Date.UTC(+m[1], +m[2] - 1, +m[3]) / 86400000);
}
export function dayToStr(n: number): string {
  const dt = new Date(n * 86400000);
  return dt.toISOString().slice(0, 10);
}
export function todayStr(now: Date = new Date()): string {
  const y = now.getFullYear(), m = now.getMonth() + 1, d = now.getDate();
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}
export function addDays(d: string, n: number): string { return dayToStr(parseDay(d) + n); }
export function daysBetween(a: string, b: string): number { return parseDay(b) - parseDay(a); }

// ---------- Komplekt / dona ----------
export function setsToPieces(sets: number, setSize: number, extraPieces = 0): number {
  assertNonNegInt(sets, 'Komplekt'); assertNonNegInt(extraPieces, 'Dona');
  assertPosInt(setSize, 'Komplekt hajmi');
  return sets * setSize + extraPieces;
}
export function splitSets(pieces: number, setSize: number): { sets: number; rest: number } {
  if (setSize <= 1) return { sets: 0, rest: pieces };
  return { sets: Math.floor(pieces / setSize), rest: pieces % setSize };
}
/** "30 komplekt (720 dona)" / "20 komplekt + 17 dona (497 dona)" / "79 dona" */
export function formatQty(pieces: number, setSize: number, unit = 'dona'): string {
  if (setSize <= 1) return `${fmtNum(pieces)} ${unit}`;
  const { sets, rest } = splitSets(pieces, setSize);
  const head = rest ? `${fmtNum(sets)} komplekt + ${fmtNum(rest)} dona` : `${fmtNum(sets)} komplekt`;
  return `${head} (${fmtNum(pieces)} dona)`;
}
/** narx hisoblanadigan birliklar soni (komplekt narxida qoldiq dona ulush sifatida hisoblanadi) */
export function billingUnits(pieces: number, item: Pick<RentItem, 'basis' | 'setSize'>): number {
  return item.basis === 'komplekt' && item.setSize > 1 ? pieces / item.setSize : pieces;
}

// ---------- Ombor ----------
export function freeStock(total: number, rented: number): number { return total - rented; }
export function checkIssue(total: number, rented: number, qty: number): void {
  assertPosInt(qty, 'Miqdor');
  const free = freeStock(total, rented);
  if (qty > free) throw new Error(`Omborda yetarli emas: bo'sh ${free}, so'ralgan ${qty}`);
}
export function checkTotalChange(newTotal: number, rented: number): void {
  assertNonNegInt(newTotal, 'Jami miqdor');
  if (newTotal < rented) throw new Error(`Jami miqdor ijaradagidan (${rented}) kam bo'lishi mumkin emas`);
}

// ---------- Qaytarish ----------
export function returnedFor(idx: number, returns: ReturnEntry[]): number {
  return returns.filter(r => r.idx === idx).reduce((s, r) => s + r.qty, 0);
}
export function remainingFor(item: RentItem, idx: number, returns: ReturnEntry[]): number {
  return item.qty - returnedFor(idx, returns);
}
/** Qaytarishni tekshiradi va qaytarishdan keyingi qoldiqni beradi. */
export function applyReturn(remaining: number, qty: number): number {
  assertPosInt(qty, 'Qaytarilgan miqdor');
  if (qty > remaining) throw new Error(`Qaytarilayotgan miqdor (${qty}) mijozdagi qoldiqdan (${remaining}) ko'p`);
  return remaining - qty;
}

// ---------- Ijara hisobi ----------
/** Bir birlikning 1 kunlik narxi */
export function dailyUnitPrice(item: Pick<RentItem, 'method' | 'price'>): number {
  switch (item.method) {
    case 'kunlik': case 'muddat': return item.price;
    case 'oylik': return item.price / 30;
    case 'maxsus': return 0;
  }
}

interface Portion { qty: number; start: number; end: number; ret?: ReturnEntry } // kunlar (inclusive)

/** Bitta ijara qatorini qismlarga bo'ladi: har bir qaytarish — alohida qism, qolgani — davom etayotgan qism. */
function portions(item: RentItem, idx: number, issueDate: string, returns: ReturnEntry[], asOf: string, includeReturnDay: boolean): Portion[] {
  const s = parseDay(item.from || issueDate);
  const res: Portion[] = [];
  let left = item.qty;
  const a0 = parseDay(asOf);
  if (a0 < s) return []; // hisob sanasida hali berilmagan
  // Hisob sanasidan keyin bo'lgan qaytarishlar hali bo'lmagan deb olinadi (o'tgan sanaga hisob)
  const mine = returns.filter(r => r.idx === idx && parseDay(r.date) <= a0).sort((a, b) => a.date.localeCompare(b.date));
  for (const r of mine) {
    let end = parseDay(r.date) - (includeReturnDay ? 0 : 1);
    if (end < s) end = s; // berilgan kun har doim hisoblanadi (kamida 1 kun)
    res.push({ qty: r.qty, start: s, end, ret: r });
    left -= r.qty;
  }
  if (left > 0) {
    const a = parseDay(asOf);
    if (a >= s) res.push({ qty: left, start: s, end: a });
  }
  if (item.method === 'muddat' && item.termDays && item.termDays > 0) {
    const minEnd = s + item.termDays - 1;
    for (const p of res) if (p.end < minEnd) p.end = minEnd;
  }
  return res;
}

/**
 * [from, to] oralig'ida hisoblangan ijara (so'm, yaxlitlanmagan).
 * from/to bo'sh bo'lsa — cheklovsiz. asOf — bugungi kun (ochiq qism shu kungacha hisoblanadi).
 */
export type OffFn = (day: number) => boolean;
export function accrualInRange(item: RentItem, idx: number, issueDate: string, returns: ReturnEntry[], asOf: string,
  includeReturnDay: boolean, from?: string, to?: string, off?: OffFn): number {
  issueDate = item.from || issueDate;
  const f = from ? parseDay(from) : -Infinity;
  const t = to ? parseDay(to) : Infinity;
  if (item.method === 'maxsus') {
    const d = parseDay(issueDate);
    return d >= f && d <= t && d <= parseDay(asOf) ? item.price : 0; // maxsus: kelishilgan summa, dam kuni ta'sir qilmaydi
  }
  // Narx davrlari: [boshlanish kuni, kunlik narx]; o'zgarish bo'lmasa — bitta davr
  const segs: { s: number; rate: number }[] = [{ s: -Infinity, rate: dailyUnitPrice(item) }];
  for (const pc of [...(item.prices || [])].sort((x, y) => x.from.localeCompare(y.from))) segs.push({ s: parseDay(pc.from), rate: dailyUnitPrice({ method: item.method, price: pc.price }) });
  let sum = 0;
  for (const p of portions(item, idx, issueDate, returns, asOf, includeReturnDay)) {
    const a = Math.max(p.start, f), b = Math.min(p.end, t);
    if (b < a) continue;
    for (let k = 0; k < segs.length; k++) {
      const sa = Math.max(a, segs[k].s), sb = Math.min(b, k + 1 < segs.length ? segs[k + 1].s - 1 : Infinity);
      if (sb < sa) continue;
      // Dam kunlari (yomg'ir, qor, bayram...) hisoblanmaydi
      let days = sb - sa + 1;
      if (off) for (let d = sa; d <= sb; d++) if (off(d)) days--;
      sum += billingUnits(p.qty, item) * segs[k].rate * days;
    }
  }
  return sum;
}

/** Shu kuni hisobda turgan dona soni (qaytarish qoidasi bilan bir xil) */
export function heldOnDay(item: RentItem, idx: number, issueDate: string, returns: ReturnEntry[], asOf: string, includeReturnDay: boolean, day: number): number {
  if (item.method === 'maxsus') return 0;
  let n = 0;
  for (const p of portions(item, idx, issueDate, returns, asOf, includeReturnDay)) if (day >= p.start && day <= p.end) n += p.qty;
  return n;
}

export function itemTotal(item: RentItem, idx: number, issueDate: string, returns: ReturnEntry[], asOf: string, includeReturnDay: boolean): number {
  return Math.round(accrualInRange(item, idx, issueDate, returns, asOf, includeReturnDay));
}

/** Butun shartnoma bo'yicha hisoblangan ijara (so'm) */
/** Hisob tafsiloti (mijozga ko'rsatish uchun): har bir davr — soni × kun × narx */
export interface BreakRow { start: string; end: string; qty: number; units: number; days: number; offDays: number; price: number; perDay: number; sum: number; ret?: ReturnEntry & { moved?: boolean; toSite?: string } }
export function itemBreakdown(item: RentItem, idx: number, issueDate: string, returns: ReturnEntry[], asOf: string, includeReturnDay: boolean, off?: OffFn): BreakRow[] {
  issueDate = item.from || issueDate;
  if (item.method === 'maxsus') return [];
  const segs: { s: number; price: number }[] = [{ s: -Infinity, price: item.price }];
  for (const pc of [...(item.prices || [])].sort((x, y) => x.from.localeCompare(y.from))) segs.push({ s: parseDay(pc.from), price: pc.price });
  const out: BreakRow[] = [];
  for (const p of portions(item, idx, issueDate, returns, asOf, includeReturnDay)) {
    for (let k = 0; k < segs.length; k++) {
      const sa = Math.max(p.start, segs[k].s), sb = Math.min(p.end, k + 1 < segs.length ? segs[k + 1].s - 1 : Infinity);
      if (sb < sa) continue;
      let offDays = 0; if (off) for (let d = sa; d <= sb; d++) if (off(d)) offDays++;
      const units = billingUnits(p.qty, item); const rate = dailyUnitPrice({ method: item.method, price: segs[k].price });
      const days = sb - sa + 1 - offDays;
      out.push({ start: dayToStr(sa), end: dayToStr(sb), qty: p.qty, units, days, offDays, price: segs[k].price, perDay: units * rate, sum: units * rate * days, ret: p.ret as any });
    }
  }
  return out;
}

export function rentalTotal(items: RentItem[], issueDate: string, returns: ReturnEntry[], asOf: string, includeReturnDay: boolean, from?: string, to?: string, off?: OffFn): number {
  return Math.round(items.reduce((s, it, i) => s + accrualInRange(it, i, issueDate, returns, asOf, includeReturnDay, from, to, off), 0));
}

/** Hozirgi qoldiq bo'yicha 1 kunlik ijara haqi */
/** Shu kundagi narx (narx o'zgarishlari bilan) */
export function priceAt(item: RentItem, day?: string): number {
  let pr = item.price;
  for (const pc of [...(item.prices || [])].sort((x, y) => x.from.localeCompare(y.from))) if (!day || pc.from <= day) pr = pc.price;
  return pr;
}
export function itemDailyNow(item: RentItem, remaining: number, day?: string): number {
  return billingUnits(remaining, item) * dailyUnitPrice({ method: item.method, price: priceAt(item, day) });
}
/** Berish paytidagi 1 kunlik ijara (PDF dalolatnoma uchun) */
export function itemDailyAtIssue(item: RentItem): number {
  return Math.round(billingUnits(item.qty, item) * dailyUnitPrice(item));
}

// ---------- Qarz ----------
export function debt(accrued: number, paid: number): number { return Math.round(accrued) - Math.round(paid); }

// ---------- Formatlash va tekshiruvlar ----------
export function fmtNum(n: number): string {
  const r = Math.round(n * 100) / 100;
  const [i, d] = String(Math.abs(r)).split('.');
  const s = i.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return (r < 0 ? '−' : '') + s + (d ? ',' + d : '');
}
export function fmtMoney(n: number): string { return fmtNum(Math.round(n)) + ' so‘m'; }

export function assertPosInt(n: number, what: string): void {
  if (!Number.isInteger(n) || n <= 0) throw new Error(`${what} musbat butun son bo'lishi kerak`);
}
export function assertNonNegInt(n: number, what: string): void {
  if (!Number.isInteger(n) || n < 0) throw new Error(`${what} manfiy bo'lmagan butun son bo'lishi kerak`);
}

/** Qator nomi: qo'shimcha berilgan bo'lsa sanasi bilan — "Lesa (qo'shimcha 08.12)" */
export function itemLabel(it: { name: string; from?: string; repriced?: boolean }): string {
  if (!it.from) return it.name;
  const [, m, d] = it.from.split('-');
  return it.repriced ? `${it.name} (yangi narx ${d}.${m} dan)` : `${it.name} (qo‘shimcha ${d}.${m})`;
}
