// BOT UCHUN (ilovadagi firebase.ts o'rniga). db — hozir qaysi xodim nomidan ishlanayotgan bo'lsa, o'sha ulanish.
import type { Firestore } from 'firebase/firestore';
export let db: Firestore;
export function setDb(x: Firestore) { db = x; }
