// v1.0.28: 🎬 Namuna rejimi — reklama/ko'rsatish uchun. Yoqilganda ilova soxta (namuna) ma'lumotni ko'rsatadi,
// bazadan o'qimaydi va bazaga HECH NARSA yozmaydi. Faqat shu telefonda (localStorage).
const KEY = 'lesa.demo';
export const DEMO: boolean = (() => { try { return typeof localStorage !== 'undefined' && localStorage.getItem(KEY) === '1'; } catch { return false; } })();
export function setDemo(on: boolean) {
  try { if (on) localStorage.setItem(KEY, '1'); else localStorage.removeItem(KEY); } catch { /* */ }
  location.reload();
}
/** Yozuvchi har bir funksiya boshida: namuna rejimida yozishni to'xtatadi. */
export function noDemo() {
  if (DEMO) throw new Error('🎬 Namuna rejimi yoqilgan — o‘zgarish saqlanmaydi. Sozlamalardan o‘chiring.');
}
