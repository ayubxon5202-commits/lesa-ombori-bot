import type { RentItem, ReturnEntry, PriceBasis } from './calc';

export type Role = 'admin' | 'omborchi' | 'hisobchi' | 'pending' | 'disabled';
export const ROLE_LABEL: Record<Role, string> = {
  admin: 'Admin', omborchi: 'Omborchi', hisobchi: 'Hisobchi', pending: 'Tasdiq kutilmoqda', disabled: 'O‘chirilgan',
};

export interface UserDoc {
  id: string; email: string; login?: string; name: string; role: Role; active: boolean;
  createdAt?: string; replacedBy?: string;
}
export interface Product {
  id: string; name: string; unit: string; setSize: number; total: number; rented: number;
  price: number; basis: PriceBasis; archived: boolean; order: number; updatedAt?: string;
  /** Shundan ta'minotchidan ijaraga olingani (dona). Jami miqdor ichiga kiradi. */
  borrowed?: number;
  /** Qism bo'lsa — asosiy mahsulot id si (masalan Kashak → Lesa). Ro'yxatlarda faqat asosiy mahsulot ichida ko'rinadi. */
  parentId?: string;
  /** 'taminotchi' — ta'minotchidan olingan, o'z omboriga aralashmaydi; Ta'minotchi bo'limida yuritiladi */
  source?: 'taminotchi'; supplierId?: string;
}
export interface Client {
  id: string; name: string; phone: string; address: string; note: string; createdAt: string;
  /** 'yakunlangan': hamma mahsulot qaytgan va to'lov qabul qilingan. Yangi ijara berilsa yana 'faol' bo'ladi. */
  status?: 'faol' | 'yakunlangan'; closedAt?: string; closedByName?: string;
}
export interface Site { id: string; clientId: string; name: string; address: string; note: string; createdAt: string; }

/** Dam kuni: shu kunlarda ijara hisoblanmaydi (yomg'ir, qor, bayram...) */
export interface DayOff {
  id: string; from: string; to: string; reason: string;
  /** 'all' — barcha mijozlar; yoki mijoz id lari */
  clients: 'all' | string[];
  /** 'none' | 'all' | ta'minotchi id lari */
  suppliers: 'none' | 'all' | string[];
  by: string; byName: string; at: string; voided?: boolean; voidReason?: string; lastOp?: string;
}
export interface StoredReturn extends ReturnEntry {
  at: string; no: number; opId: string; by: string; byName?: string;
  /** Qaytarish emas, boshqa obyektga ko'chirish (mahsulot mijozda qoladi) */
  moved?: boolean; toSite?: string; repriced?: boolean;
  /** Bekor qilingan qaytarish (admin) — hisobga olinmaydi, tarixda qoladi */
  voided?: boolean; voidReason?: string; voidedBy?: string; voidedAt?: string;
}
export interface Rental {
  id: string; no: number; clientId: string; siteId: string; date: string; createdAt: string;
  items: RentItem[]; returns: StoredReturn[]; includeReturnDay: boolean; terms: string;
  /** Haftalik dam kunlari: 0=Du ... 6=Ya (shu kunlari ijara yozilmaydi) */
  weekOff?: number[];
  /** Xato kiritilgan — bekor qilingan (hisobga kirmaydi, tarixda qoladi) */
  voided?: boolean; voidReason?: string; voidedBy?: string; voidedAt?: string;
  status: 'open' | 'closed'; by: string; byName: string; opId: string; note?: string;
  /** Mahsulotni olib ketgan shaxs (mijozning o'zi yoki ishchisi) */
  receiverName?: string; receiverPhone?: string; depositId?: string;
  /** Ta'minotchidan olib to'g'ridan-to'g'ri berilgan bo'lsa — o'sha "olingan" yozuv id si */
  fromInRental?: string;
  /** Barcha qaytarishlar, bekor qilinganlari bilan (tarix uchun). `returns` — faqat amaldagilari */
  allReturns?: StoredReturn[];
}
export interface ReturnDoc {
  id: string; no: number; rentalId: string; rentalNo: number; clientId: string; siteId: string; date: string; at: string;
  lines: { idx: number; productId: string; name: string; unit: string; setSize: number; qty: number; remainingAfter: number }[];
  dailyAfter: number; by: string; byName: string; opId: string;
}
export interface Payment {
  id: string; opId: string; clientId: string; siteId: string; amount: number; method: PayMethod;
  date: string; at: string; note: string; by: string; byName: string; voided?: boolean; voidReason?: string;
}
export interface Move {
  id: string; productId: string; name: string; type: 'kirim' | 'tuzatish' | 'berildi' | 'qaytdi' | 'olindi' | 'egasiga';
  qty: number; totalAfter: number; rentedAfter: number; ref: string; date: string; at: string; by: string; byName: string; note?: string;
}
export interface AuditDoc { id: string; action: string; summary: string; by: string; byName: string; at: string; data?: any; }
export interface Settings {
  companyName: string; phone: string; address: string; logo: string; terms: string;
  includeReturnDay: boolean; seeded?: boolean;
}

/** Garovga olingan hujjat (pasport, prava...). Rasmlar alohida 'depositImgs' kolleksiyasida. */
export type DepositType = 'pasport' | 'prava' | 'idkarta' | 'texpasport' | 'boshqa';
export const DEPOSIT_LABEL: Record<DepositType, string> = {
  pasport: 'Pasport', prava: 'Haydovchilik guvohnomasi (prava)', idkarta: 'ID-karta', texpasport: 'Texpasport', boshqa: 'Boshqa hujjat',
};
export interface Deposit {
  id: string; clientId: string; clientName: string; rentalId?: string; rentalNo?: number;
  type: DepositType; number: string; holder: string; note: string; imgIds: string[];
  status: 'olingan' | 'qaytarilgan'; takenAt: string; takenBy: string; takenByName: string;
  returnedAt?: string; returnedBy?: string; returnedByName?: string; lastOp: string;
}

// ===== Ijaraga olingan (ta'minotchidan) =====
/** Botdan yozilgan ish (ilovadagi 🔔 ro'yxati uchun; pul yo'q). Faqat bot yozadi. */
export interface BotLog { id: string; kind: 'qaytdi' | 'qoshimcha' | 'yangi' | 'olindi' | 'egasiga'; no: number; rentalId: string; title: string; lines: string[]; owners: string[]; by: string; byName: string; at: string }
export interface Supplier { id: string; name: string; phone: string; note: string; createdAt: string;
  /** v1.0.30: haftalik dam kunlari 0=Du ... 6=Ya (shu kunlari ta'minotchiga ijara yozilmaydi) */
  weekOff?: number[] }
/** Ta'minotchidan ijaraga olingan mahsulotlar. Hisob mijoz shartnomasi bilan bir xil usulda yuritiladi. */
export interface InRental {
  id: string; no: number; supplierId: string; supplierName: string; date: string; createdAt: string;
  items: RentItem[]; returns: StoredReturn[]; includeReturnDay: boolean;
  status: 'open' | 'closed'; note?: string; by: string; byName: string; opId: string;
  allReturns?: StoredReturn[];
}
export interface SupplierPayment {
  id: string; opId: string; supplierId: string; amount: number; method: PayMethod; date: string; at: string;
  note: string; by: string; byName: string; voided?: boolean; voidReason?: string;
}

/** 'chegirma' — dam kunlari uchun hisob-kitobda ayirilgan summa (pul emas) */
export type PayMethod = 'naqd' | 'bank' | 'chegirma';
export const payLabel = (m: PayMethod) => (m === 'naqd' ? 'Naqd' : m === 'bank' ? 'Bank' : 'Dam kunlari (chegirma)');
