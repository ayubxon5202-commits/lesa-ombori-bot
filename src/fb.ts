// Firebase: Admin (bot o'zi o'qishi va Telegram ulanishlari uchun) va xodim nomidan yozish (ilova qoidalari bilan).
import { initializeApp as adminInit, cert } from 'firebase-admin/app';
import { getAuth as adminAuthOf } from 'firebase-admin/auth';
import { getFirestore as adminFsOf } from 'firebase-admin/firestore';
import { initializeApp } from 'firebase/app';
import { getAuth, signInWithCustomToken, signOut } from 'firebase/auth';
import { initializeFirestore } from 'firebase/firestore';
import { setDb } from './app/lib/firebase';

const sa = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT || '{}');
if (!sa.project_id) throw new Error('FIREBASE_SERVICE_ACCOUNT o‘rnatilmagan');
const apiKey = process.env.FIREBASE_WEB_API_KEY || '';
if (!apiKey) throw new Error('FIREBASE_WEB_API_KEY o‘rnatilmagan');

const admin = adminInit({ credential: cert(sa) });
export const adb = adminFsOf(admin);
export const aauth = adminAuthOf(admin);

const client = initializeApp({ apiKey, projectId: sa.project_id, authDomain: `${sa.project_id}.firebaseapp.com` }, 'bot-client');
const cauth = getAuth(client);
const cdb = initializeFirestore(client, {});
setDb(cdb);

// Bir vaqtda faqat bitta xodim nomidan yoziladi (navbat) — ilova qoidalari (rollar, audit) to'liq ishlaydi.
let chain: Promise<unknown> = Promise.resolve();
export function asUser<T>(uid: string, fn: () => Promise<T>): Promise<T> {
  const run = async () => {
    if (cauth.currentUser?.uid !== uid) {
      if (cauth.currentUser) await signOut(cauth);
      await signInWithCustomToken(cauth, await aauth.createCustomToken(uid));
    }
    return fn();
  };
  const p = chain.then(run, run);
  chain = p.catch(() => undefined);
  return p;
}
