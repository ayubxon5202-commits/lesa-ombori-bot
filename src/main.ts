// LESA OMBORI — Telegram bot. Shartnomalar: ko'rish, qaytdi, qo'shimcha, yangi shartnoma. Pul — faqat ilovada.
process.env.TZ = process.env.TZ || 'Asia/Tashkent'; // sana O'zbekiston vaqti bilan (ilovadagidek)
import http from 'node:http';
import { createHash } from 'node:crypto';
import { adb, aauth, asUser } from './fb';
import { issueRental, addToRental, returnItems } from './app/lib/db';
import { borrowIn, returnToSupplierFifo } from './app/lib/supplier';
import { remainingFor } from './app/core/calc';
import { newOpId, errText, fmtDate } from './app/lib/util';
import { todayStr, type RentItem } from './app/core/calc';
import { OWNER_EMAIL } from './app/config';
import type { Product, Rental, Supplier, Client, Site, Settings, InRental } from './app/core/types';
import { parseItems, splitOwners, qtyText } from './parse';
import { heldGroups, freeGroups, allocReturn, makeItem, checkFree, groupText, optsOf, esc, supplierHeld, lastPrices, priceText, borrowLine, type OGroup } from './logic';

const TOKEN = process.env.TG_TOKEN || '';
if (!TOKEN) throw new Error('TG_TOKEN o‘rnatilmagan');
const SECRET = createHash('sha256').update('lesa:' + TOKEN).digest('hex').slice(0, 32);
const PORT = Number(process.env.PORT || 10000);
const PUBLIC = (process.env.RENDER_EXTERNAL_URL || process.env.PUBLIC_URL || '').replace(/\/$/, '');

// ---------------- Telegram ----------------
async function tg(method: string, body: any): Promise<any> {
  const r = await fetch(`https://api.telegram.org/bot${TOKEN}/${method}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const j: any = await r.json().catch(() => ({}));
  if (!j.ok) console.error('TG', method, j.description);
  return j.result;
}
const MENU = { keyboard: [[{ text: '📋 Shartnomalar' }, { text: '📤 Yangi shartnoma' }], [{ text: '🤝 Ta’minotchilar' }]], resize_keyboard: true, is_persistent: true };
type Btn = { text: string; callback_data: string };
const send = (chat: number, text: string, kb?: Btn[][]) =>
  tg('sendMessage', { chat_id: chat, text, parse_mode: 'HTML', disable_web_page_preview: true, reply_markup: kb ? { inline_keyboard: kb } : MENU });
const okNo = (): Btn[][] => [[{ text: '✅ Tasdiq', callback_data: 'OK' }, { text: '❌ Bekor', callback_data: 'NO' }]];

// ---------------- Ma'lumot (bot o'zi o'qiydi) ----------------
const all = async <T>(col: string): Promise<T[]> => (await adb.collection(col).get()).docs.map(d => ({ id: d.id, ...(d.data() as any) }));
const one = async <T>(col: string, id: string): Promise<T | null> => { const s = await adb.collection(col).doc(id).get(); return s.exists ? ({ id, ...(s.data() as any) } as T) : null; };

interface Staff { uid: string; name: string; role: string }
async function staffOf(uid: string): Promise<Staff | null> {
  const u = await one<any>('users', uid);
  let owner = false;
  try { owner = (await aauth.getUser(uid)).email === OWNER_EMAIL; } catch { /* */ }
  const role = owner ? 'admin' : u?.active ? u.role : 'none';
  if (role !== 'admin' && role !== 'omborchi') return null;
  return { uid, name: u?.name || 'Admin', role };
}
async function linkOf(chat: number): Promise<Staff | null> {
  const l = await one<any>('tgLinks', String(chat));
  return l ? staffOf(l.uid) : null;
}

// ---------------- Holat (har bir chat uchun) ----------------
type Sess =
  | { k: 'idle' }
  | { k: 'search' }
  | { k: 'ret'; rid: string; no: number; groups: OGroup[]; gi: number; lines: { idx: number; qty: number }[]; summary: string[] }
  | { k: 'retOk'; rid: string; no: number; lines: { idx: number; qty: number }[]; summary: string[] }
  | { k: 'give'; rid?: string; no?: number; clientId: string; siteId: string; title: string }
  | { k: 'giveOk'; rid?: string; no?: number; clientId: string; siteId: string; title: string; items: RentItem[]; summary: string[] }
  | { k: 'client' }
  | { k: 'borrow'; supId: string; supName: string }
  | { k: 'supRet'; supId: string; supName: string }
  | { k: 'supRetOk'; supId: string; supName: string; lines: { productId: string; qty: number }[]; plain: string[] }
  | { k: 'borrowOk'; supId: string; supName: string; lines: ReturnType<typeof borrowLine>[]; summary: string[]; plain: string[] };
const sess = new Map<number, Sess>();
const S = (c: number) => sess.get(c) || { k: 'idle' as const };

// ---------------- Shartnomalar ----------------
async function openRentals(): Promise<{ r: Rental; client: string; site: string }[]> {
  const [rs, cs, ss] = await Promise.all([
    adb.collection('rentals').where('status', '==', 'open').get().then(s => s.docs.map(d => ({ id: d.id, ...(d.data() as any) }) as Rental)),
    all<Client>('clients'), all<Site>('sites'),
  ]);
  return rs.filter(r => !r.voided).sort((a, b) => b.no - a.no)
    .map(r => ({ r, client: cs.find(c => c.id === r.clientId)?.name || '—', site: ss.find(s => s.id === r.siteId)?.name || '' }));
}
const PAGE = 10;
async function showList(chat: number, page = 0, q = '') {
  const list = (await openRentals()).filter(x => !q || x.client.toLowerCase().includes(q.toLowerCase()) || String(x.r.no) === q.replace(/\D/g, ''));
  if (!list.length) return send(chat, q ? `«${esc(q)}» bo‘yicha ochiq shartnoma topilmadi.` : 'Ochiq shartnoma yo‘q.');
  const part = list.slice(page * PAGE, page * PAGE + PAGE);
  const kb: Btn[][] = part.map(x => [{ text: `№${x.r.no} · ${x.client}${x.site ? ' · ' + x.site : ''}`.slice(0, 60), callback_data: 'R:' + x.r.id }]);
  const nav: Btn[] = [];
  if (page > 0) nav.push({ text: '◀', callback_data: `L:${page - 1}` });
  if ((page + 1) * PAGE < list.length) nav.push({ text: '▶', callback_data: `L:${page + 1}` });
  if (nav.length && !q) kb.push(nav);
  sess.set(chat, { k: 'search' });
  return send(chat, `📋 Ochiq shartnomalar: <b>${list.length}</b>\n<i>Mijoz ismini yozsangiz — qidiradi.</i>`, kb);
}
async function loadRental(rid: string) {
  const [r, products, sups] = await Promise.all([one<Rental>('rentals', rid), all<Product>('products'), all<Supplier>('suppliers')]);
  if (!r) throw new Error('Shartnoma topilmadi');
  const c = await one<Client>('clients', r.clientId); const s = await one<Site>('sites', r.siteId);
  return { r, products, sups, title: `№${r.no} · ${c?.name || '—'}${s ? ' · ' + s.name : ''}` };
}
async function showRental(chat: number, rid: string) {
  const { r, products, sups, title } = await loadRental(rid);
  const gs = heldGroups(r, products, sups);
  const body = gs.length ? gs.map(g => groupText(g)).join('\n') : '<i>Mijozda narsa qolmagan.</i>';
  const kb: Btn[][] = [[{ text: '📥 Qaytdi', callback_data: 'Q:' + rid }, { text: '➕ Qo‘shimcha', callback_data: 'A:' + rid }]];
  if (gs.length) kb.push([{ text: '✅ Hammasi qaytdi', callback_data: 'H:' + rid }]);
  sess.set(chat, { k: 'idle' });
  return send(chat, `<b>${esc(title)}</b>\n📅 Berilgan: ${fmtDate(r.date)}\n\n${body}`, kb);
}

// ---------------- Qaytarish ----------------
async function startReturn(chat: number, rid: string, everything: boolean) {
  const { r, products, sups, title } = await loadRental(rid);
  const groups = heldGroups(r, products, sups);
  if (!groups.length) return send(chat, 'Mijozda narsa qolmagan.');
  if (everything) {
    const lines = groups.flatMap(g => allocReturn(g, 'all').lines);
    const summary = groups.map(g => groupText(g));
    sess.set(chat, { k: 'retOk', rid, no: r.no, lines, summary });
    return send(chat, `<b>Tekshiring — ${esc(title)}: hammasi qaytdi</b>\n${summary.join('\n')}`, okNo());
  }
  sess.set(chat, { k: 'ret', rid, no: r.no, groups, gi: 0, lines: [], summary: [] });
  return askGroup(chat);
}
function askGroup(chat: number) {
  const s = S(chat); if (s.k !== 'ret') return;
  const g = s.groups[s.gi];
  return send(chat, `${groupText(g)}\n\nNima qaytdi? <i>(masalan: 3 kom 12 dona lesa 23 taxta · qaytmagan bo‘lsa: 0 · hammasi)</i>`, [[{ text: '0 — qaytmadi', callback_data: 'Z' }, { text: 'Hammasi', callback_data: 'ALL' }]]);
}
async function retAnswer(chat: number, text: string) {
  const s = S(chat); if (s.k !== 'ret') return;
  const g = s.groups[s.gi];
  const p = parseItems(text, optsOf(g));
  if (!p.zero) {
    if (p.errors.length) return send(chat, '⚠️ ' + p.errors.join('\n') + '\nQayta yozing.');
    const a = allocReturn(g, p.all ? 'all' : p.qty);
    if (a.error) return send(chat, '⚠️ ' + esc(a.error) + '\nQayta yozing.');
    s.lines.push(...a.lines);
    const got = g.products.map(x => ({ x, q: p.all ? x.total : (p.qty.get(x.productId) || 0) })).filter(y => y.q > 0);
    if (got.length) s.summary.push(`${g.owner === 'own' ? '👤' : '🤝'} <b>${esc(g.name)}</b>\n` + got.map(y => `   ${esc(y.x.name)} — ${qtyText(y.q, y.x.setSize)}`).join('\n'));
  }
  s.gi++;
  if (s.gi < s.groups.length) return askGroup(chat);
  if (!s.lines.length) { sess.set(chat, { k: 'idle' }); return send(chat, 'Hech narsa qaytmadi — yozilmadi.'); }
  sess.set(chat, { k: 'retOk', rid: s.rid, no: s.no, lines: s.lines, summary: s.summary });
  return send(chat, `<b>Tekshiring — №${s.no} qaytdi:</b>\n${s.summary.join('\n')}`, okNo());
}

// ---------------- Berish (yangi / qo'shimcha) ----------------
async function startGive(chat: number, o: { rid?: string; clientId: string; siteId: string; title: string; no?: number }) {
  const [products, sups] = await Promise.all([all<Product>('products'), all<Supplier>('suppliers')]);
  const fg = freeGroups(products, sups);
  if (!fg.length) return send(chat, 'Omborda bo‘sh narsa yo‘q.');
  sess.set(chat, { k: 'give', ...o });
  const many = fg.length > 1;
  return send(chat, `<b>${esc(o.title)}</b>\nBo‘sh turgan narsalar:\n${fg.map(g => groupText(g)).join('\n')}\n\nNima berasiz? <i>(masalan: ${many ? "o'zim lesa 18 padon 10 " + esc(fg[1].name.toLowerCase()) + ' lesa 12' : '3 kom lesa 10 taxta'})</i>`);
}
async function giveAnswer(chat: number, text: string) {
  const s = S(chat); if (s.k !== 'give') return;
  const [products, sups] = await Promise.all([all<Product>('products'), all<Supplier>('suppliers')]);
  const fg = freeGroups(products, sups);
  const parts = splitOwners(text, sups.map(x => ({ id: x.id, name: x.name })));
  const prev = s.rid ? (await one<Rental>('rentals', s.rid))?.items || [] : [];
  const items: RentItem[] = []; const summary: string[] = [];
  for (const part of parts) {
    const g = fg.find(x => x.owner === part.id);
    if (!g) return send(chat, `⚠️ ${part.id === 'own' ? "O'zingizda" : 'Bu ta’minotchida'} bo‘sh narsa yo‘q. Qayta yozing.`);
    const p = parseItems(part.text, optsOf(g));
    if (p.all || p.zero) return send(chat, '⚠️ Har bir narsaning sonini yozing. Qayta yozing.');
    if (p.errors.length) return send(chat, '⚠️ ' + p.errors.join('\n') + '\nQayta yozing.');
    const err = checkFree(g, p.qty); if (err) return send(chat, '⚠️ ' + esc(err) + '\nQayta yozing.');
    const lines: string[] = [];
    for (const [pid, q] of p.qty) {
      const pr = products.find(x => x.id === pid)!;
      const pv = [...prev].reverse().find(x => x.productId === pid && !/\(donalik\)$/.test(x.name));
      const ex = items.find(x => x.productId === pid);
      if (ex) ex.qty += q; else items.push(makeItem(pr, q, pv));
      lines.push(`   ${esc(pr.name)} — ${qtyText(q, pr.setSize)}`);
    }
    summary.push(`${g.owner === 'own' ? '👤' : '🤝'} <b>${esc(g.name)}</b>\n${lines.join('\n')}`);
  }
  if (!items.length) return send(chat, '⚠️ Hech narsa yozilmadi. Qayta yozing.');
  sess.set(chat, { k: 'giveOk', rid: s.rid, no: s.no, clientId: s.clientId, siteId: s.siteId, title: s.title, items, summary });
  return send(chat, `<b>Tekshiring — ${esc(s.title)}${s.rid ? ' (qo‘shimcha)' : ''}:</b>\n${summary.join('\n')}`, okNo());
}
async function pickClient(chat: number, q: string) {
  const cs = (await all<Client>('clients')).filter(c => c.name.toLowerCase().includes(q.toLowerCase())).slice(0, 10);
  if (!cs.length) return send(chat, `«${esc(q)}» topilmadi. Boshqacha yozing yoki yangi mijozni ilovada qo‘shing.`);
  return send(chat, 'Mijozni tanlang:', cs.map(c => [{ text: c.name.slice(0, 60), callback_data: 'C:' + c.id }]));
}
async function chooseClient(chat: number, clientId: string) {
  const c = await one<Client>('clients', clientId); if (!c) return send(chat, 'Mijoz topilmadi');
  const sites = (await adb.collection('sites').where('clientId', '==', clientId).get()).docs.map(d => ({ id: d.id, ...(d.data() as any) }) as Site);
  if (!sites.length) return send(chat, `${esc(c.name)}: obyekt yo‘q. Ilovada obyekt qo‘shing, keyin qayta urining.`);
  if (sites.length === 1) return startGive(chat, { clientId, siteId: sites[0].id, title: `${c.name} · ${sites[0].name}` });
  return send(chat, 'Obyektni tanlang:', sites.slice(0, 20).map(s => [{ text: s.name.slice(0, 60), callback_data: 'S:' + s.id }]));
}

// ---------------- Ta'minotchilar (v1.0.23) ----------------
async function showSuppliers(chat: number) {
  const [sups, ins, products] = await Promise.all([all<Supplier>('suppliers'), all<InRental>('inRentals'), all<Product>('products')]);
  if (!sups.length) return send(chat, 'Ta’minotchi yo‘q. Ilovada qo‘shing.');
  sess.set(chat, { k: 'idle' });
  const kb: Btn[][] = sups.sort((a, b) => a.name.localeCompare(b.name)).slice(0, 30).map(x => {
    const n = supplierHeld(x.id, ins, products).length;
    return [{ text: `🤝 ${x.name}${n ? ` · ${n} xil narsa` : ''}`.slice(0, 60), callback_data: 'T:' + x.id }];
  });
  return send(chat, '🤝 <b>Ta’minotchilar</b> — tanlang:', kb);
}
async function showSupplier(chat: number, st: Staff, supId: string) {
  const [sup, ins, products] = await Promise.all([one<Supplier>('suppliers', supId), all<InRental>('inRentals'), all<Product>('products')]);
  if (!sup) return send(chat, 'Ta’minotchi topilmadi');
  const held = supplierHeld(supId, ins, products);
  const open = ins.filter(x => x.supplierId === supId && x.status === 'open').sort((a, b) => a.date.localeCompare(b.date));
  const body = held.length
    ? held.map(h => `   ${esc(h.name)} — <b>${qtyText(h.left, h.setSize)}</b>${h.back ? ` <i>(olingan ${qtyText(h.taken, h.setSize)}, qaytgan ${qtyText(h.back, h.setSize)})</i>` : ''}`).join('\n')
    : '<i>Hozir undan olingan narsa yo‘q (hammasi qaytarilgan).</i>';
  const dates = open.length ? `\n📅 Ochiq shartnomalar: ${open.map(x => `№${x.no} (${fmtDate(x.date)})`).join(', ')}` : '';
  const kb: Btn[][] = st.role === 'admin' ? [[{ text: '📥 Olindi', callback_data: 'B:' + supId }, ...(held.length ? [{ text: '📤 Qaytarildi', callback_data: 'U:' + supId }] : [])]] : [];
  sess.set(chat, { k: 'idle' });
  return send(chat, `🤝 <b>${esc(sup.name)}</b>\nUndan olingan, egasiga hali qaytmagan:\n${body}${dates}`, kb.length ? kb : undefined);
}
async function startBorrow(chat: number, st: Staff, supId: string) {
  if (st.role !== 'admin') return send(chat, 'Ta’minotchidan olishni faqat admin yozadi.');
  const [sup, ins, products] = await Promise.all([one<Supplier>('suppliers', supId), all<InRental>('inRentals'), all<Product>('products')]);
  if (!sup) return send(chat, 'Ta’minotchi topilmadi');
  const lp = lastPrices(supId, ins, products);
  if (!lp.size) return send(chat, `${esc(sup.name)}dan oldin narsa olinmagan — narxi noma’lum. Birinchi marta ilovada yozing (🤝 Ta’minotchi → Olish).`);
  const list = [...lp.entries()].map(([pid, it]) => { const p = products.find(x => x.id === pid)!; return `   ${esc(p.name)} — ${esc(priceText({ ...it, setSize: p.setSize || 1 }))}`; });
  sess.set(chat, { k: 'borrow', supId, supName: sup.name });
  return send(chat, `📥 <b>${esc(sup.name)}dan olish</b>\nNarx oldingi shartnomadan olinadi:\n${list.join('\n')}\n\nNima olindi? <i>(masalan: 10 kom lesa 100 taxta)</i>\n<i>Yangi turdagi narsa yoki boshqa narx bo‘lsa — ilovada yozing.</i>`);
}
async function borrowAnswer(chat: number, text: string) {
  const s = S(chat); if (s.k !== 'borrow') return;
  const [ins, products] = await Promise.all([all<InRental>('inRentals'), all<Product>('products')]);
  const lp = lastPrices(s.supId, ins, products);
  const opts = [...lp.keys()].map(pid => { const p = products.find(x => x.id === pid)!; return { key: pid, name: p.name, setSize: p.setSize || 1 }; });
  const p = parseItems(text, opts);
  if (p.all || p.zero) return send(chat, '⚠️ Har bir narsaning sonini yozing. Qayta yozing.');
  if (p.errors.length) return send(chat, '⚠️ ' + p.errors.join('\n') + '\nQayta yozing.');
  if (!p.qty.size) return send(chat, '⚠️ Hech narsa yozilmadi. Qayta yozing.');
  const lines: ReturnType<typeof borrowLine>[] = []; const summary: string[] = []; const plain: string[] = [];
  for (const [pid, q] of p.qty) {
    const pr = products.find(x => x.id === pid)!; const prev = lp.get(pid)!;
    lines.push(borrowLine(prev, pr, q));
    summary.push(`   ${esc(pr.name)} — ${qtyText(q, pr.setSize || 1)} · <i>${esc(priceText({ ...prev, setSize: pr.setSize || 1 }))}</i>`);
    plain.push(`   ${esc(pr.name)} — ${qtyText(q, pr.setSize || 1)}`);
  }
  sess.set(chat, { k: 'borrowOk', supId: s.supId, supName: s.supName, lines, summary, plain });
  return send(chat, `<b>Tekshiring — ${esc(s.supName)}dan olindi (bugun):</b>\n${summary.join('\n')}\n\n⚠️ <i>Narx keyin o‘zgarmaydi — to‘g‘riligini tekshiring.</i>`, okNo());
}

// v1.0.24: ta'minotchiga qaytarish (admin). Eng oldin olinganidan boshlab yopiladi (ilovadagidek).
async function startSupReturn(chat: number, st: Staff, supId: string) {
  if (st.role !== 'admin') return send(chat, 'Ta’minotchiga qaytarishni faqat admin yozadi.');
  const [sup, ins, products] = await Promise.all([one<Supplier>('suppliers', supId), all<InRental>('inRentals'), all<Product>('products')]);
  if (!sup) return send(chat, 'Ta’minotchi topilmadi');
  const held = supplierHeld(supId, ins, products);
  if (!held.length) return send(chat, `${esc(sup.name)}dan olingan, qaytmagan narsa yo‘q.`);
  sess.set(chat, { k: 'supRet', supId, supName: sup.name });
  const list = held.map(h => { const p = products.find(x => x.id === h.productId); const free = p ? p.total - p.rented : 0; return `   ${esc(h.name)} — <b>${qtyText(h.left, h.setSize)}</b> <i>(omborda bo‘sh ${qtyText(Math.max(0, free), h.setSize)})</i>`; });
  return send(chat, `📤 <b>${esc(sup.name)}ga qaytarildi (bugun)</b>\nUndan olingan:\n${list.join('\n')}\n\nNima qaytarildi? <i>(masalan: 10 kom lesa 50 taxta · hammasi)</i>`, [[{ text: 'Hammasi (bo‘shi)', callback_data: 'UA' }]]);
}
async function supRetAnswer(chat: number, text: string) {
  const s = S(chat); if (s.k !== 'supRet') return;
  const [ins, products] = await Promise.all([all<InRental>('inRentals'), all<Product>('products')]);
  const held = supplierHeld(s.supId, ins, products);
  const p = parseItems(text, held.map(h => ({ key: h.productId, name: h.name, setSize: h.setSize })));
  if (p.zero) { sess.set(chat, { k: 'idle' }); return send(chat, 'Hech narsa yozilmadi.'); }
  if (p.errors.length) return send(chat, '⚠️ ' + p.errors.join('\n') + '\nQayta yozing.');
  const lines: { productId: string; qty: number }[] = []; const plain: string[] = [];
  for (const h of held) {
    const pr = products.find(x => x.id === h.productId); const free = pr ? Math.max(0, pr.total - pr.rented) : 0;
    const q = p.all ? Math.min(h.left, free) : (p.qty.get(h.productId) || 0);
    if (q <= 0) continue;
    if (q > h.left) return send(chat, `⚠️ ${esc(h.name)}: undan ${qtyText(h.left, h.setSize)} olingan, ${qtyText(q, h.setSize)} yozildi. Qayta yozing.`);
    if (q > free) return send(chat, `⚠️ ${esc(h.name)}: omborda bo‘sh ${qtyText(free, h.setSize)} (qolgani mijozlarda). Qayta yozing.`);
    lines.push({ productId: h.productId, qty: q }); plain.push(`   ${esc(h.name)} — ${qtyText(q, h.setSize)}`);
  }
  if (!lines.length) return send(chat, p.all ? '⚠️ Omborda bo‘sh narsa yo‘q — hammasi mijozlarda.' : '⚠️ Hech narsa yozilmadi. Qayta yozing.');
  sess.set(chat, { k: 'supRetOk', supId: s.supId, supName: s.supName, lines, plain });
  return send(chat, `<b>Tekshiring — ${esc(s.supName)}ga qaytarildi (bugun):</b>\n${plain.join('\n')}`, okNo());
}

// ---------------- Tasdiqlash: ilovaning o'z funksiyalari, xodim nomidan ----------------
async function confirm(chat: number, st: Staff) {
  const s = S(chat);
  const who = { id: st.uid, name: st.name };
  sess.set(chat, { k: 'idle' });
  try {
    if (s.k === 'retOk') {
      const date = todayStr();
      const res: any = await asUser(st.uid, () => returnItems(newOpId(), s.rid, s.lines, date, who));
      await send(chat, `✅ <b>Yozildi.</b> Qaytarish №${res.no} (shartnoma №${s.no}).`);
      // v1.0.24: egasiga qaytarish avtomatik emas — Ta'minotchi bo'limida alohida yoziladi
      const t = await loadRental(s.rid).then(x => x.title.replace(/^№\d+ · /, '')).catch(() => '');
      await botLog(st, 'qaytdi', s.no, s.rid, t, s.summary);
      await notify(st, `📥 <b>${esc(st.name)}</b>: №${s.no} qaytdi\n${s.summary.join('\n')}`);
      return showRental(chat, s.rid);
    }
    if (s.k === 'giveOk') {
      if (s.rid) {
        await asUser(st.uid, () => addToRental(newOpId(), s.rid!, s.items, todayStr(), who));
        await send(chat, `✅ <b>Yozildi.</b> №${s.no} ga qo‘shimcha berildi.`);
        await botLog(st, 'qoshimcha', s.no!, s.rid!, s.title.replace(/^№\d+ · /, ''), s.summary);
        await notify(st, `➕ <b>${esc(st.name)}</b>: №${s.no} ga qo‘shimcha\n${s.summary.join('\n')}`);
        return showRental(chat, s.rid);
      }
      const settings = (await one<Settings>('meta', 'settings')) as Settings | null;
      const c = await one<Client>('clients', s.clientId);
      const r = await asUser(st.uid, () => issueRental(newOpId(), {
        clientId: s.clientId, siteId: s.siteId, date: todayStr(), items: s.items, terms: settings?.terms || '', note: 'Telegram bot orqali',
        includeReturnDay: settings?.includeReturnDay ?? true, receiverName: c?.name || '', receiverPhone: c?.phone || '',
      }, who));
      await send(chat, `✅ <b>Shartnoma №${r.no} yozildi.</b> Narxini ilovada tekshiring.`);
      await botLog(st, 'yangi', r.no, r.id, s.title, s.summary);
      await notify(st, `📤 <b>${esc(st.name)}</b>: yangi shartnoma №${r.no} — ${esc(s.title)}\n${s.summary.join('\n')}`);
      return;
    }
    if (s.k === 'supRetOk') {
      if (st.role !== 'admin') return send(chat, 'Ta’minotchiga qaytarishni faqat admin yozadi.');
      await asUser(st.uid, () => returnToSupplierFifo(newOpId(), s.supId, s.lines, todayStr(), who));
      await send(chat, `✅ <b>Yozildi.</b> ${esc(s.supName)}ga qaytarildi.`);
      await botLog(st, 'egasiga', 0, '', s.supName, s.plain);
      await notify(st, `📤 <b>${esc(st.name)}</b>: ${esc(s.supName)}ga qaytarildi\n${s.plain.join('\n')}`);
      return showSupplier(chat, st, s.supId);
    }
    if (s.k === 'borrowOk') {
      if (st.role !== 'admin') return send(chat, 'Ta’minotchidan olishni faqat admin yozadi.');
      const settings = (await one<Settings>('meta', 'settings')) as Settings | null;
      const r = await asUser(st.uid, () => borrowIn(newOpId(), { supplierId: s.supId, supplierName: s.supName, date: todayStr(), lines: s.lines, note: 'Telegram bot orqali', includeReturnDay: settings?.includeReturnDay ?? true }, who));
      await send(chat, `✅ <b>Yozildi.</b> ${esc(s.supName)}dan olindi — shartnoma №${r.no}.`);
      await botLog(st, 'olindi', r.no, '', s.supName, s.plain);
      await notify(st, `🤝 <b>${esc(st.name)}</b>: ${esc(s.supName)}dan olindi №${r.no}\n${s.plain.join('\n')}`);
      return showSupplier(chat, st, s.supId);
    }
    return send(chat, 'Tasdiqlanadigan narsa yo‘q.');
  } catch (e) {
    return send(chat, '⛔ Yozilmadi: ' + esc(errText(e)));
  }
}

/** Ilovadagi 🔔 «Botdan yozilganlar» uchun yozuv (faqat ko'rsatish; pul yo'q). Xato bo'lsa ham asosiy ish to'xtamaydi. */
const plainText = (h: string) => h.replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
async function botLog(st: Staff, kind: 'qaytdi' | 'qoshimcha' | 'yangi' | 'olindi' | 'egasiga', no: number, rentalId: string, title: string, summary: string[], owners = '') {
  try {
    const lines = summary.flatMap(x => plainText(x).split('\n')).map(x => x.trim()).filter(Boolean).slice(0, 40).map(x => x.slice(0, 120));
    const own = plainText(owners).split('\n').map(x => x.trim()).filter(x => x.startsWith('🤝') || x.startsWith('⛔')).slice(0, 3).map(x => x.slice(0, 160));
    await adb.collection('botLog').add({ kind, no, rentalId, title: title.slice(0, 120), lines, owners: own, by: st.uid, byName: st.name, at: new Date().toISOString() });
  } catch (e) { console.error('botLog', e); }
}

/** Boshqa adminlarga xabar (Telegram ulagan bo'lsa). */
async function notify(actor: Staff, text: string) {
  const links = (await adb.collection('tgLinks').get()).docs.map(d => ({ chat: Number(d.id), uid: String(d.data().uid) }));
  for (const l of links) {
    if (l.uid === actor.uid) continue;
    const st = await staffOf(l.uid);
    if (st?.role === 'admin') await send(l.chat, '🔔 ' + text).catch(() => undefined);
  }
}

// ---------------- Ulash ----------------
async function linkCode(chat: number, code: string, from: any) {
  const ref = adb.collection('tgCodes').doc(code);
  const snap = await ref.get();
  if (!snap.exists) return send(chat, 'Kod topilmadi. Ilovada: Ko‘proq → 📲 Telegram bot → «Ulash kodini olish».');
  const d = snap.data() as any;
  await ref.delete();
  if (Date.now() > Number(d.exp)) return send(chat, 'Kod eskirgan. Ilovadan yangi kod oling.');
  const st = await staffOf(String(d.uid));
  if (!st) return send(chat, 'Botdan faqat admin va omborchi foydalana oladi.');
  await adb.collection('tgLinks').doc(String(chat)).set({ uid: st.uid, name: st.name, tgName: [from?.first_name, from?.last_name].filter(Boolean).join(' ') || from?.username || '', at: new Date().toISOString() });
  return send(chat, `✅ Ulandi: <b>${esc(st.name)}</b>. Pastdagi tugmalardan foydalaning.`);
}

// ---------------- Yangilanishlarni qabul qilish ----------------
async function onMessage(m: any) {
  const chat: number = m.chat.id; const text: string = String(m.text || '').trim();
  if (m.chat.type !== 'private') return;
  const code = /^\/start\s+(\d{6})$/.exec(text)?.[1] || (/^\d{6}$/.test(text) ? text : '');
  const st = await linkOf(chat);
  if (code && !st) return linkCode(chat, code, m.from);
  if (!st) return send(chat, 'Assalomu alaykum! Ulash uchun ilovada: Ko‘proq → 📲 Telegram bot → «Ulash kodini olish», keyin kodni shu yerga yuboring.');
  if (text === '/start' || text === '/menu') { sess.set(chat, { k: 'idle' }); return send(chat, `Assalomu alaykum, ${esc(st.name)}!`); }
  if (text === '📋 Shartnomalar' || text === '/shartnomalar') return showList(chat);
  if (text === '🤝 Ta’minotchilar' || text === "🤝 Ta'minotchilar" || text === '/taminotchi') return showSuppliers(chat);
  if (text === '📤 Yangi shartnoma' || text === '/yangi') { sess.set(chat, { k: 'client' }); return send(chat, 'Mijoz ismini yozing:'); }
  const s = S(chat);
  if (s.k === 'ret') return retAnswer(chat, text);
  if (s.k === 'give') return giveAnswer(chat, text);
  if (s.k === 'client') return pickClient(chat, text);
  if (s.k === 'borrow') return borrowAnswer(chat, text);
  if (s.k === 'supRet') return supRetAnswer(chat, text);
  if (s.k === 'retOk' || s.k === 'giveOk' || s.k === 'borrowOk' || s.k === 'supRetOk') return send(chat, '✅ Tasdiq yoki ❌ Bekor tugmasini bosing.');
  return showList(chat, 0, text); // boshqa matn — shartnoma qidirish
}
async function onCallback(q: any) {
  const chat: number = q.message?.chat?.id; const data: string = q.data || '';
  tg('answerCallbackQuery', { callback_query_id: q.id }).catch(() => undefined);
  if (!chat) return;
  const st = await linkOf(chat);
  if (!st) return send(chat, 'Avval ilovadan kod olib ulang.');
  const [k, v] = [data.split(':')[0], data.slice(data.indexOf(':') + 1)];
  if (k === 'L') return showList(chat, Number(v) || 0);
  if (k === 'R') return showRental(chat, v);
  if (k === 'Q') return startReturn(chat, v, false);
  if (k === 'H') return startReturn(chat, v, true);
  if (k === 'A') { const { r, title } = await loadRental(v); return startGive(chat, { rid: v, no: r.no, clientId: r.clientId, siteId: r.siteId, title }); }
  if (k === 'C') return chooseClient(chat, v);
  if (k === 'T') return showSupplier(chat, st, v);
  if (k === 'B') return startBorrow(chat, st, v);
  if (k === 'U') return startSupReturn(chat, st, v);
  if (k === 'UA') return supRetAnswer(chat, 'hammasi');
  if (k === 'S') { const s = await one<Site>('sites', v); const c = s ? await one<Client>('clients', s.clientId) : null; if (!s || !c) return send(chat, 'Obyekt topilmadi'); return startGive(chat, { clientId: c.id, siteId: s.id, title: `${c.name} · ${s.name}` }); }
  if (k === 'Z') return retAnswer(chat, '0');
  if (k === 'ALL') return retAnswer(chat, 'hammasi');
  if (k === 'OK') return confirm(chat, st);
  if (k === 'NO') { sess.set(chat, { k: 'idle' }); return send(chat, '❌ Bekor qilindi.'); }
}

const server = http.createServer((req, res) => {
  if (req.method === 'POST' && req.url === '/tg/' + SECRET) {
    if (req.headers['x-telegram-bot-api-secret-token'] !== SECRET) { res.writeHead(403).end(); return; }
    let body = '';
    req.on('data', c => { body += c; if (body.length > 1e6) req.destroy(); });
    req.on('end', () => {
      res.writeHead(200).end('ok');
      let u: any; try { u = JSON.parse(body); } catch { return; }
      const job = u.message ? onMessage(u.message) : u.callback_query ? onCallback(u.callback_query) : null;
      job?.catch(e => { console.error(e); const c = u.message?.chat?.id || u.callback_query?.message?.chat?.id; if (c) send(c, '⛔ Xato: ' + esc(errText(e))).catch(() => undefined); });
    });
    return;
  }
  res.writeHead(200, { 'content-type': 'text/plain' }).end('Lesa Ombori bot ishlayapti');
});
server.listen(PORT, async () => {
  console.log('Bot port ' + PORT);
  if (PUBLIC) {
    await tg('setWebhook', { url: `${PUBLIC}/tg/${SECRET}`, secret_token: SECRET, allowed_updates: ['message', 'callback_query'], drop_pending_updates: false });
    await tg('setMyCommands', { commands: [{ command: 'shartnomalar', description: 'Ochiq shartnomalar' }, { command: 'yangi', description: 'Yangi shartnoma' }, { command: 'taminotchi', description: 'Ta’minotchilar' }] });
    console.log('Webhook: ' + PUBLIC);
  } else console.warn('RENDER_EXTERNAL_URL yo‘q — webhook o‘rnatilmadi');
});
