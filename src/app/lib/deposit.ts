// Garov hujjatlari (pasport, prava...) va ularning rasmlari.
// Rasmlar siqilib (JPEG) Firestore'ning alohida 'depositImgs' kolleksiyasida saqlanadi:
// Firebase Storage (pullik Blaze tarif) kerak emas. Ularni faqat admin va omborchi ko'radi.
import { noDemo } from './demo';
import { collection, doc, getDoc, runTransaction, setDoc } from 'firebase/firestore';
import { db } from './firebase';
import { newOpId, nowIso } from './util';
import { DuplicateOp } from './db';
import type { Deposit, DepositType, UserDoc } from '../core/types';

type Who = Pick<UserDoc, 'id' | 'name'>;
export interface DepositInput { type: DepositType; number: string; holder: string; note: string }

/** Kamera/galereya rasmini kichraytirib JPEG (data URL) qiladi: ~150–350 KB. */
export async function compressImage(file: File, maxSide = 1600, maxChars = 600_000): Promise<string> {
  noDemo();
  const src = await new Promise<string>((res, rej) => {
    const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => rej(new Error('Rasmni o‘qib bo‘lmadi')); r.readAsDataURL(file);
  });
  const img = await new Promise<HTMLImageElement>((res, rej) => {
    const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('Rasm formati qo‘llab-quvvatlanmaydi')); i.src = src;
  });
  let side = maxSide;
  for (let attempt = 0; attempt < 6; attempt++) {
    const k = Math.min(1, side / Math.max(img.width, img.height));
    const c = document.createElement('canvas');
    c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    const g = c.getContext('2d')!; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    g.drawImage(img, 0, 0, c.width, c.height);
    for (const q of [0.72, 0.6, 0.5]) {
      const out = c.toDataURL('image/jpeg', q);
      if (out.length <= maxChars) return out;
    }
    side = Math.round(side * 0.75);
  }
  throw new Error('Rasm juda katta, qaytadan suratga oling');
}

function withTimeout<T>(p: Promise<T>, ms: number, msg: string): Promise<T> {
  return Promise.race([p, new Promise<T>((_, rej) => setTimeout(() => rej(Object.assign(new Error(msg), { code: 'unavailable' })), ms))]);
}

/** Rasmlarni bazaga yuklaydi va ularning id larini qaytaradi. */
export async function uploadDepositImages(images: string[], who: Who): Promise<string[]> {
  noDemo();
  const ids: string[] = [];
  for (const data of images) {
    const id = newOpId();
    await withTimeout(setDoc(doc(db, 'depositImgs', id), { data, by: who.id, at: nowIso() }), 45000,
      'Rasm yuklanmadi: internet sekin yoki yo‘q. Qayta urinib ko‘ring.');
    ids.push(id);
  }
  return ids;
}

const imgCache = new Map<string, string>();
export async function loadDepositImage(id: string): Promise<string> {
  noDemo();
  if (imgCache.has(id)) return imgCache.get(id)!;
  const s = await getDoc(doc(db, 'depositImgs', id));
  const v = s.exists() ? String(s.data().data || '') : '';
  if (v) imgCache.set(id, v);
  return v;
}

export function depositDoc(inp: DepositInput, imgIds: string[], client: { id: string; name: string }, who: Who, opId: string, rental?: { id: string; no: number }) {
  return {
    clientId: client.id, clientName: client.name, ...(rental ? { rentalId: rental.id, rentalNo: rental.no } : {}),
    type: inp.type, number: inp.number.trim(), holder: inp.holder.trim(), note: inp.note.trim(), imgIds,
    status: 'olingan', takenAt: nowIso(), takenBy: who.id, takenByName: who.name, lastOp: opId,
  };
}

/** Shartnomasiz alohida hujjat qo'shish (mijoz sahifasidan). */
export async function addDeposit(opId: string, inp: DepositInput, images: string[], client: { id: string; name: string }, who: Who) {
  noDemo();
  if (!images.length && !inp.number.trim()) throw new Error('Hujjat raqamini yozing yoki rasmini oling');
  const imgIds = await uploadDepositImages(images, who);
  await runTransaction(db, async tx => {
    const a = await tx.get(doc(db, 'audit', opId)); if (a.exists()) throw new DuplicateOp();
    const ref = doc(collection(db, 'deposits'));
    tx.set(ref, depositDoc(inp, imgIds, client, who, opId));
    tx.set(doc(db, 'audit', opId), { action: 'garov.olindi', summary: `${client.name}: ${inp.type} ${inp.number}`.trim(), by: who.id, byName: who.name, at: nowIso(), data: { depositId: ref.id } });
  });
}

/** Hujjat egasiga qaytarildi. Tarix saqlanadi (o'chirilmaydi). */
export async function returnDeposit(opId: string, dep: Deposit, who: Who) {
  noDemo();
  await runTransaction(db, async tx => {
    const a = await tx.get(doc(db, 'audit', opId)); if (a.exists()) throw new DuplicateOp();
    const ref = doc(db, 'deposits', dep.id); const s = await tx.get(ref);
    if (!s.exists() || s.data().status !== 'olingan') throw new Error('Hujjat allaqachon qaytarilgan');
    tx.update(ref, { status: 'qaytarilgan', returnedAt: nowIso(), returnedBy: who.id, returnedByName: who.name, lastOp: opId });
    tx.set(doc(db, 'audit', opId), { action: 'garov.qaytarildi', summary: `${dep.clientName}: ${dep.type} ${dep.number}`.trim(), by: who.id, byName: who.name, at: nowIso(), data: { depositId: dep.id } });
  });
}
