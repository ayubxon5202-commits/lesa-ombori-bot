export function newOpId(): string {
  const c: any = (globalThis as any).crypto;
  if (c?.randomUUID) return c.randomUUID().replace(/-/g, '');
  return Date.now().toString(36) + Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
}
export function nowIso(): string { return new Date().toISOString(); }
export function fmtDateTime(iso: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getDate())}.${p(d.getMonth() + 1)}.${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
export function fmtDate(ymd: string): string {
  if (!ymd) return '';
  const [y, m, d] = ymd.split('-');
  return `${d}.${m}.${y}`;
}
export function errText(e: any): string {
  const code = String(e?.code || '');
  if (code === 'permission-denied') return 'Ruxsat yo‘q (server rad etdi). Huquqlaringizni admin bilan tekshiring.';
  if (code === 'unavailable' || code === 'failed-precondition' && /offline/i.test(e?.message))
    return 'Internet aloqasi yo‘q. Operatsiya bajarilmadi, ma’lumotlar formada saqlanib turibdi — internet qaytgach yana bosing.';
  if (code === 'aborted') return 'Boshqa xodim bir vaqtda o‘zgartirdi. Qayta urinib ko‘ring.';
  return e?.message || String(e);
}
