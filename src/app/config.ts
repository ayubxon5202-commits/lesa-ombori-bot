// Asosiy sozlamalar. OWNER_EMAIL ni firestore.rules bilan bir xil saqlang
// (0-EGASI-EMAIL.bat ikkalasini birdaniga o'zgartiradi).
export const OWNER_EMAIL = 'sobithanovtolibboy75@gmail.com';
export const OWNER_NAME = 'Tolibboy Sobithanov';

// Login nomi (masalan "ali") ichkarida shu domen bilan email ko'rinishiga keltiriladi.
// Bu manzilga xat bormaydi; bunday xodimning parolini admin yangilaydi.
export const LOGIN_DOMAIN = 'lesa-ombori.app';

export const APP_ID = 'uz.lesaombori.app';
declare const __APP_VERSION__: string;
// Versiya package.json dan olinadi (YANGILASH.bat uni o'zi oshiradi)
export const APP_VERSION: string = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '0.0.0';

const env = (import.meta as any).env || {};
export const firebaseConfig = {
  apiKey: env.VITE_FIREBASE_API_KEY,
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: env.VITE_FIREBASE_APP_ID,
};
// Yangilanishlar shu GitHub repo'sidan olinadi (YANGILASH.bat .env ga yozadi)
export const UPDATE_REPO: string = env.VITE_UPDATE_REPO || '';
export const firebaseConfigured = !!(firebaseConfig.apiKey && firebaseConfig.projectId);

export const DEFAULT_PRODUCTS = [
  { name: 'Lesa', unit: 'komplekt', setSize: 24, basis: 'komplekt', price: 30000 },
  { name: 'Padon', unit: 'dona', setSize: 1, basis: 'dona', price: 0 },
  { name: 'Taxta', unit: 'dona', setSize: 1, basis: 'dona', price: 0 },
  { name: 'Bayok', unit: 'dona', setSize: 1, basis: 'dona', price: 0 },
  { name: 'Badya', unit: 'dona', setSize: 1, basis: 'dona', price: 0 },
  { name: 'Mishalka', unit: 'dona', setSize: 1, basis: 'dona', price: 50000 },
  { name: 'Arava katta', unit: 'dona', setSize: 1, basis: 'dona', price: 10000 },
  { name: 'Arava kichik', unit: 'dona', setSize: 1, basis: 'dona', price: 10000 },
] as const;

export const DEFAULT_TERMS =
  '1. Mijoz olingan jihozlarning butligi va saqlanishi uchun javobgar.\n' +
  '2. Ijara haqi har kuni uchun hisoblanadi; jihozlar istalgan vaqtda qisman qaytarilishi mumkin.\n' +
  '3. Yo\'qolgan yoki shikastlangan jihoz uchun mijoz bozor narxida tovon to\'laydi.\n' +
  '4. To\'lov naqd yoki bank orqali amalga oshiriladi.';
