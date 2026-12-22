// PDF yaratish — sof funksiyalar (ilova va Telegram bot ikkalasi ishlatadi; Capacitor'siz).
import { payLabel } from '../core/types';
import { jsPDF } from 'jspdf';
import * as AT from 'jspdf-autotable';
// Brauzerda (Vite) default — funksiya; Node'da (bot, tsx) CommonJS bo'lgani uchun ichma-ich keladi
const autoTable: typeof import('jspdf-autotable').default =
  [(AT as any).default, (AT as any).default?.default, (AT as any).autoTable, (AT as any).default?.autoTable].find(f => typeof f === 'function');
import type { Rental, ReturnDoc, Settings, Client, Site, Payment, Deposit, InRental, Supplier, SupplierPayment } from '../core/types';
import { DEPOSIT_LABEL } from '../core/types';
import { remainingFor, rentalTotal, itemLabel, itemBreakdown } from '../core/calc';
import { clientTotals, rentalAccrued, rentalSkipped, offForRental, offForSupplier } from '../core/aggregate';
import { formatQty, fmtNum, itemDailyAtIssue, METHOD_LABEL, todayStr } from '../core/calc';
import type { Report } from '../core/aggregate';
import { fmtDate, fmtDateTime } from './util';

// jsPDF standart shriftida o' g' belgilari to'g'ri chiqishi uchun
export const t = (s: any) => String(s ?? '').replace(/[‘’ʻʼ`]/g, "'").replace(/−/g, '-');
const money = (n: number) => t(fmtNum(Math.round(n))) + " so'm";

function header(pdf: jsPDF, s: Settings, title: string, sub: string): number {
  let y = 14;
  if (s.logo) {
    try { pdf.addImage(s.logo, s.logo.includes('image/png') ? 'PNG' : 'JPEG', 14, 10, 22, 22); } catch { /* rasm xato bo'lsa logotipsiz */ }
  }
  const x = s.logo ? 40 : 14;
  pdf.setFont('helvetica', 'bold'); pdf.setFontSize(15); pdf.text(t(s.companyName || 'LESA OMBORI'), x, y + 2);
  pdf.setFont('helvetica', 'normal'); pdf.setFontSize(9);
  if (s.address) pdf.text(t(s.address), x, y + 8);
  if (s.phone) pdf.text('Tel: ' + t(s.phone), x, y + 13);
  y = 38;
  pdf.setDrawColor(30, 58, 110); pdf.setLineWidth(0.6); pdf.line(14, y - 3, 196, y - 3);
  pdf.setFont('helvetica', 'bold'); pdf.setFontSize(13); pdf.text(t(title), 105, y + 4, { align: 'center' });
  pdf.setFont('helvetica', 'normal'); pdf.setFontSize(10); pdf.text(t(sub), 105, y + 10, { align: 'center' });
  return y + 16;
}
function partyBlock(pdf: jsPDF, y: number, c: Client | undefined, st: Site | undefined, lines: string[]): number {
  pdf.setFontSize(10);
  const rows = [
    ['Mijoz:', c?.name || '-'], ['Telefon:', c?.phone || '-'], ['Manzil:', c?.address || '-'],
    ['Qurilish obyekti:', (st?.name || '-') + (st?.address ? ', ' + st.address : '')], ...lines.map(l => l.split('|') as [string, string]),
  ];
  for (const [a, b] of rows) {
    pdf.setFont('helvetica', 'bold'); pdf.text(t(a), 14, y);
    pdf.setFont('helvetica', 'normal'); pdf.text(t(b), 52, y); y += 5.5;
  }
  return y + 2;
}
function signatures(pdf: jsPDF, y: number) {
  if (y > 250) { pdf.addPage(); y = 20; }
  pdf.setFontSize(10); pdf.setFont('helvetica', 'bold');
  pdf.text('Topshiruvchi:', 14, y + 10); pdf.text('Qabul qiluvchi:', 110, y + 10);
  pdf.setFont('helvetica', 'normal');
  pdf.text('_______________________', 14, y + 22); pdf.text('_______________________', 110, y + 22);
  pdf.setFontSize(8); pdf.text('(F.I.Sh., imzo)', 14, y + 27); pdf.text('(F.I.Sh., imzo)', 110, y + 27);
}

/** Shartnomaning hozirgi holati: qaytarishlar, qoldiq va "YAKUNLANDI" belgisi */
function statusBlock(pdf: jsPDF, y: number, r: Rental, c: Client | undefined, siteName: (id: string) => string = () => ''): number {
  const closed = r.status === 'closed';
  const done = c?.status === 'yakunlangan';
  if (closed || done) {
    // O'ng yuqori burchakda muhr
    const label = done ? 'YAKUNLANDI' : 'QAYTARILDI';
    pdf.setDrawColor(22, 128, 70); pdf.setTextColor(22, 128, 70); pdf.setLineWidth(1);
    pdf.roundedRect(140, 12, 56, 16, 3, 3);
    pdf.setFont('helvetica', 'bold'); pdf.setFontSize(16); pdf.text(label, 168, 22.5, { align: 'center' });
    pdf.setTextColor(0, 0, 0); pdf.setLineWidth(0.2);
  }
  // Boshqa obyektga ko'chirishlar
  const moves = r.returns.filter(x => x.moved && !x.repriced);
  if (moves.length) {
    const mg = [...new Set(moves.map(x => x.no))].sort((a, b) => a - b);
    autoTable(pdf, {
      startY: y, head: [['Ko\'chirish', 'Nima', 'Qayerdan -> qayerga']],
      body: mg.map(no => { const xs = moves.filter(x => x.no === no); return [fmtDate(xs[0].date),
        t(xs.map(x => `${itemLabel(r.items[x.idx])}: ${formatQty(x.qty, r.items[x.idx].setSize)}`).join('\n')),
        t(`${siteName(r.items[xs[0].idx].siteId || r.siteId)} -> ${siteName(xs[0].toSite || '')}`)]; }),
      styles: { fontSize: 9, cellPadding: 2 }, headStyles: { fillColor: [186, 117, 23] },
    });
    y = (pdf as any).lastAutoTable.finalY + 6;
  }
  const rets = r.returns.filter(x => !x.moved);
  if (rets.length) {
    const groups = [...new Set(rets.map(x => x.no))].sort((a, b) => a - b);
    autoTable(pdf, {
      startY: y, head: [['Qaytarish No', 'Sana', 'Qaytarildi', 'Qabul qildi']],
      body: groups.map(no => { const xs = rets.filter(x => x.no === no); return [no, fmtDate(xs[0].date),
        t(xs.map(x => `${itemLabel(r.items[x.idx])}${moves.length ? ' (' + siteName(r.items[x.idx].siteId || r.siteId) + ')' : ''}: ${formatQty(x.qty, r.items[x.idx].setSize)}`).join('\n')), t(xs[0].byName || '')]; }),
      styles: { fontSize: 9, cellPadding: 2 }, headStyles: { fillColor: [22, 128, 70] },
    });
    y = (pdf as any).lastAutoTable.finalY + 6;
  }
  pdf.setFontSize(10); pdf.setFont('helvetica', 'bold');
  if (closed) {
    const last = rets.reduce((m, x) => (x.date > m ? x.date : m), r.date);
    pdf.setTextColor(22, 128, 70);
    pdf.text(t(`Holati: hamma mahsulot qaytarildi (${fmtDate(last)}).`), 14, y); y += 6;
  } else {
    pdf.setTextColor(30, 58, 110);
    const left = r.items.map((it, i) => ({ it, rem: remainingFor(it, i, r.returns) })).filter(x => x.rem > 0);
    pdf.text(t('Holati: ochiq. Mijozda qoldi: ' + left.map(x => `${x.it.name} ${formatQty(x.rem, x.it.setSize)}`).join(', ')), 14, y, { maxWidth: 182 }); y += 6 * Math.ceil(left.length / 2 || 1);
  }
  if (done) { pdf.text(t(`Mijoz hisob-kitobi yakunlangan: ${fmtDateTime(c!.closedAt || '')}${c!.closedByName ? ', ' + c!.closedByName : ''}.`), 14, y); y += 6; }
  pdf.setTextColor(0, 0, 0); pdf.setFont('helvetica', 'normal');
  return y + 4;
}

export function issueActPdf(r: Rental, c: Client | undefined, st: Site | undefined, s: Settings,
  extra?: { sites?: Site[]; accrued?: { site: string; amount: number }[]; paid?: number; debt?: number; skipped?: { amount: number; days: number } }): Blob {
  const siteName = (id: string) => extra?.sites?.find(x => x.id === id)?.name || '';
  const moved = r.items.some(it => it.siteId);
  const pdf = new jsPDF({ unit: 'mm', format: 'a4' });
  let y = header(pdf, s, `IJARA DALOLATNOMASI No ${r.no}`, `Berilgan sana: ${fmtDate(r.date)}`);
  y = partyBlock(pdf, y, c, st, [`Rasmiylashtirdi:|${r.byName}`]);
  const body = r.items.map((it, i) => [
    i + 1, t(itemLabel(it) + (moved ? ' [' + siteName(it.siteId || r.siteId) + ']' : '')), t(formatQty(it.qty, it.setSize, it.unit)),
    t(METHOD_LABEL[it.method]) + (it.method === 'muddat' && it.termDays ? ` (${it.termDays} kun)` : ''),
    it.method === 'maxsus' ? 'jami ' + money(it.price) : money(it.price) + ' / ' + (it.basis === 'komplekt' ? 'komplekt' : 'dona') + (it.method === 'oylik' ? ' / oy' : ' / kun') + (it.prices?.length ? '\n' + it.prices.map(x => fmtDate(x.from) + ' dan: ' + money(x.price)).join('\n') : ''),
    it.method === 'maxsus' ? '-' : money(itemDailyAtIssue(it)),
  ]);
  const daily = r.items.reduce((a, it) => a + (it.method === 'maxsus' ? 0 : itemDailyAtIssue(it)), 0);
  autoTable(pdf, {
    startY: y, head: [['No', 'Mahsulot', 'Miqdor (komplekt / dona)', 'Hisob usuli', 'Narx', '1 kunlik summa']], body,
    foot: [['', '', '', '', 'Jami 1 kunlik ijara haqi:', money(daily)]],
    styles: { fontSize: 9, cellPadding: 2 }, headStyles: { fillColor: [30, 58, 110] }, footStyles: { fillColor: [230, 236, 245], textColor: 20, fontStyle: 'bold' },
  });
  y = (pdf as any).lastAutoTable.finalY + 8;
  y = statusBlock(pdf, y, r, c, siteName);
  y = breakdownSection(pdf, y + 2, [r], todayStr(), id => siteName(id) || '-');
  // Hisob-kitob: obyektlar bo'yicha va jami
  if (extra?.accrued?.length) {
    const tot = extra.accrued.reduce((a, x) => a + x.amount, 0);
    const body: string[][] = extra.accrued.length > 1 ? extra.accrued.map(x => [t(x.site + ' ijarasi'), money(x.amount)]) : [];
    body.push(['Jami ijara (shu shartnoma)', money(tot)]);
    if (extra.skipped && extra.skipped.amount > 0) body.push([t(`Dam kunlari (${extra.skipped.days} kun) - hisoblanmadi`), money(extra.skipped.amount)]);
    if (extra.paid !== undefined) body.push([t('Mijoz bo\'yicha to\'langan'), money(extra.paid)]);
    if (extra.debt !== undefined) body.push([t('Mijozning qarzi'), money(extra.debt)]);
    autoTable(pdf, { startY: y, head: [['Hisob-kitob', 'Summa']], body, styles: { fontSize: 9, cellPadding: 2 }, headStyles: { fillColor: [80, 90, 110] }, columnStyles: { 1: { halign: 'right' } } });
    y = (pdf as any).lastAutoTable.finalY + 6;
  }
  pdf.setFont('helvetica', 'bold'); pdf.setFontSize(10); pdf.text('Ijara shartlari:', 14, y); y += 5;
  pdf.setFont('helvetica', 'normal'); pdf.setFontSize(9);
  const W = ['dushanba', 'seshanba', 'chorshanba', 'payshanba', 'juma', 'shanba', 'yakshanba'];
  const retRule = (r.includeReturnDay ? 'Qaytarilgan kun ijara hisobiga kiradi.' : 'Qaytarilgan kun ijara hisobiga kirmaydi.')
    + (r.weekOff?.length ? ` Dam kuni (ijara yozilmaydi): har ${r.weekOff.map(k => W[k]).join(', ')}.` : '');
  const lines = pdf.splitTextToSize(t((r.terms || '') + '\n' + retRule + (r.note ? '\nIzoh: ' + r.note : '')), 182);
  pdf.text(lines, 14, y); y += lines.length * 4.5 + 4;
  signatures(pdf, y);
  return pdf.output('blob');
}

export function returnActPdf(rd: ReturnDoc, r: Rental, c: Client | undefined, st: Site | undefined, s: Settings): Blob {
  const pdf = new jsPDF({ unit: 'mm', format: 'a4' });
  let y = header(pdf, s, `QAYTARISH DALOLATNOMASI No ${rd.no}`, `Sana: ${fmtDate(rd.date)}  (shartnoma No ${r.no}, ${fmtDate(r.date)})`);
  y = partyBlock(pdf, y, c, st, [`Qabul qildi:|${rd.byName}`, `Vaqt:|${fmtDateTime(rd.at)}`]);
  autoTable(pdf, {
    startY: y, head: [['No', 'Mahsulot', 'Qaytarildi', 'Mijozda qoldi']],
    body: rd.lines.map((l, i) => [i + 1, t(l.name), t(formatQty(l.qty, l.setSize, l.unit)), t(formatQty(l.remainingAfter, l.setSize, l.unit))]),
    styles: { fontSize: 9, cellPadding: 2 }, headStyles: { fillColor: [22, 128, 70] },
  });
  y = (pdf as any).lastAutoTable.finalY + 6;
  pdf.setFontSize(10);
  pdf.text(t(`Qaytarilgan mahsulot uchun ijara ${r.includeReturnDay ? 'qaytarilgan kun bilan' : 'qaytarilgan kundan oldingi kun bilan'} to'xtatildi.`), 14, y);
  pdf.setFont('helvetica', 'bold');
  pdf.text(t('Shartnoma bo\'yicha qolgan 1 kunlik ijara haqi: ' + money(rd.dailyAfter)), 14, y + 6);
  // Mijozda qolgan barcha mahsulotlar
  y += 12;
  const left = r.items.map((it, i) => {
    const after = it.qty - r.returns.filter(x => x.idx === i && x.no <= rd.no).reduce((a, x) => a + x.qty, 0);
    return [t(it.name), t(formatQty(it.qty, it.setSize, it.unit)), t(formatQty(after, it.setSize, it.unit))];
  });
  autoTable(pdf, { startY: y, head: [['Mahsulot', 'Berilgan', 'Mijozda qoldi (jami)']], body: left, styles: { fontSize: 9 }, headStyles: { fillColor: [80, 90, 110] } });
  signatures(pdf, (pdf as any).lastAutoTable.finalY + 4);
  return pdf.output('blob');
}

export function reportPdf(rep: Report, period: string, s: Settings): Blob {
  const pdf = new jsPDF({ unit: 'mm', format: 'a4', orientation: rep.columns.length > 5 ? 'landscape' : 'portrait' });
  pdf.setFont('helvetica', 'bold'); pdf.setFontSize(14); pdf.text(t(s.companyName || 'LESA OMBORI'), 14, 14);
  pdf.setFontSize(12); pdf.text(t(rep.title), 14, 22);
  pdf.setFont('helvetica', 'normal'); pdf.setFontSize(9); pdf.text(t(period + '   |   Tuzildi: ' + fmtDateTime(new Date().toISOString())), 14, 28);
  const fmt = (v: any) => (typeof v === 'number' ? t(fmtNum(v)) : t(v));
  autoTable(pdf, {
    startY: 32, head: [rep.columns.map(t)], body: rep.rows.map(r => r.map(fmt)), foot: rep.total ? [rep.total.map(fmt)] : undefined,
    styles: { fontSize: 8, cellPadding: 1.6 }, headStyles: { fillColor: [30, 58, 110] }, footStyles: { fillColor: [230, 236, 245], textColor: 20, fontStyle: 'bold' },
  });
  return pdf.output('blob');
}

/** MIJOZ KARTASI: bitta mijozning barcha ma'lumoti bitta PDF faylda. */
/**
 * HISOB TAFSILOTI — mijoz o'qib tushunadigan jadval: har bir berish guruh bo'lib,
 * ichida "qaytardi" / "ko'chirildi" / "hali mijozda" qatorlari: Soni × Kun × Narx = Summa. Kashak — pulsiz.
 */
function breakdownSection(pdf: jsPDF, y: number, rentals: Rental[], asOf: string, siteName: (id: string) => string): number {
  const isFree = (it: Rental['items'][number]) => /kashak/i.test(it.name) || (it.price === 0 && !(it.prices || []).length && it.method !== 'maxsus');
  const left = new Map<string, { qty: number; ss: number }>();
  let anyIncl = false, anyExcl = false;
  for (const r of rentals) {
    if (r.date > asOf) continue;
    if (r.includeReturnDay) anyIncl = true; else anyExcl = true;
    const off = offForRental(r);
    const body: any[] = [];
    const head = (txt: string, free: boolean) => body.push([{ content: t(txt), colSpan: 6, styles: { fontStyle: 'bold', fillColor: free ? [232, 245, 236] : [228, 235, 248], textColor: free ? [30, 100, 50] : [20, 40, 90] } }]);
    r.items.forEach((it, i) => {
      const start = it.from || r.date; if (start > asOf) return;
      const free = isFree(it);
      const bigQ = (q: number) => formatQty(q, it.setSize);
      const where = it.siteId && it.siteId !== r.siteId ? ` (${siteName(it.siteId)})` : '';
      head(`${it.name}${where}: ${fmtDate(start)} da ${bigQ(it.qty)} berildi${free ? ' - PULSIZ' : ''}${it.method === 'maxsus' ? ' - kelishilgan summa' : ''}`, free);
      if (it.method === 'maxsus') { body.push([t('Kelishilgan jami summa'), '', '', '', '', money(it.price)]); return; }
      const rows = itemBreakdown(it, i, r.date, r.returns, asOf, r.includeReturnDay, free ? undefined : off);
      for (const b of rows) {
        const ret = b.ret as any;
        const status = ret
          ? (ret.moved ? `${bigQ(b.qty)} ${fmtDate(ret.date)} da ${siteName(ret.toSite || '')} obyektiga ko'chirildi` : `${bigQ(b.qty)} ${fmtDate(ret.date)} da qaytardi`)
          : `${bigQ(b.qty)} hali mijozda`;
        const period = ret ? `${fmtDate(b.start)} dan ${fmtDate(b.end)} gacha` : `${fmtDate(b.start)} dan bugungacha (${fmtDate(b.end)})`;
        const col = ret ? (ret.moved ? [180, 110, 20] : [20, 120, 60]) : [190, 90, 0];
        body.push([
          { content: t(status + '\n' + period), styles: { textColor: col } },
          t(bigQ(b.qty)),
          free ? '-' : t(String(b.days) + (b.offDays ? ` (-${b.offDays} dam)` : '')),
          free ? '-' : t(fmtNum(b.price)),
          free ? '-' : t(fmtNum(Math.round(b.perDay))),
          free ? { content: 'pulsiz', styles: { textColor: [30, 120, 60] } } : t(fmtNum(Math.round(b.sum))),
        ]);
      }
      const rem = remainingFor(it, i, r.returns);
      if (rem > 0) { const k = it.name; const cur = left.get(k) || { qty: 0, ss: it.setSize }; cur.qty += rem; left.set(k, cur); }
    });
    if (!body.length) continue;
    if (y > 250) { pdf.addPage(); y = 18; }
    pdf.setFont('helvetica', 'bold'); pdf.setFontSize(12);
    pdf.text(t(`Hisob tafsiloti - shartnoma No${r.no} (${fmtDate(asOf)} holatiga)`), 14, y); y += 3;
    autoTable(pdf, {
      startY: y, head: [[t('Holati'), 'Soni', 'Kun', t('Narx (1 kun)'), 'Kunlik', 'Summa']], body,
      styles: { fontSize: 8, cellPadding: 1.6 }, headStyles: { fillColor: [40, 60, 110] },
      columnStyles: { 0: { cellWidth: 78 }, 5: { halign: 'right' } },
    });
    y = (pdf as any).lastAutoTable.finalY + 5;
  }
  if (left.size) {
    pdf.setFont('helvetica', 'bold'); pdf.setFontSize(9);
    const line = pdf.splitTextToSize(t('Hozir mijozda: ' + [...left.entries()].map(([n, v]) => `${n} ${formatQty(v.qty, v.ss)}`).join(' · ')), 182);
    pdf.text(line, 14, y); y += line.length * 4.5 + 1;
  }
  pdf.setFont('helvetica', 'normal'); pdf.setFontSize(8.5); pdf.setTextColor(70, 70, 70);
  const notes = [
    anyExcl && !anyIncl ? '- Berilgan kun ijaraga kiradi, qaytarilgan kun kirmaydi.' : anyExcl ? "- Berilgan kun ijaraga kiradi; qaytarilgan kun shartnoma shartiga ko'ra." : '- Berilgan kun ham, qaytarilgan kun ham ijaraga kiradi.',
    "- Qaytgan qismi faqat qaytgan kunigacha, qolgani bugungacha hisoblanadi.",
    "- Kashaklar uchun pul olinmaydi - faqat soni hisobda turadi.",
    '- Summa = Soni x Kun x Narx (komplektda bo\'lsa - komplekt soni x kun x 1 komplekt narxi).',
  ];
  for (const n of notes) { pdf.text(t(n), 14, y); y += 4.2; }
  pdf.setTextColor(0, 0, 0);
  return y + 3;
}

export function clientPdf(o: {
  c: Client; sites: Site[]; rentals: Rental[]; payments: Payment[] | null; deposits: Deposit[];
  images: Record<string, string>; s: Settings; today: string;
}): Blob {
  const { c, s } = o;
  const pdf = new jsPDF({ unit: 'mm', format: 'a4' });
  let y = header(pdf, s, 'MIJOZ KARTASI', `${t(c.name)} · ${fmtDate(o.today)} holatiga`);
  const tot = clientTotals(c.id, o.rentals, o.payments || [], o.today);
  const open = o.rentals.filter(r => r.status === 'open').length;
  const rows: [string, string][] = [
    ['Mijoz:', c.name], ['Telefon:', c.phone || '-'], ['Manzil:', c.address || '-'],
    ['Obyektlar:', o.sites.map(x => x.name).join(', ') || '-'],
    ['Holati:', c.status === 'yakunlangan' ? `YAKUNLANGAN (${fmtDateTime(c.closedAt || '')}${c.closedByName ? ', ' + c.closedByName : ''})` : 'Faol'],
    ['Shartnomalar:', `${o.rentals.length} ta (ochiq: ${open})`],
    ['Hisoblangan ijara:', money(tot.accrued)],
    ...(() => { const sk = o.rentals.reduce((x, r) => x + rentalSkipped(r, o.today).amount, 0); return sk > 0 ? [['Dam kunlari - hisoblanmadi:', money(sk)]] as [string, string][] : []; })(),
    ...(o.payments ? [['To\'langan (pul):', money(tot.cash ?? tot.paid)], ...(tot.disc ? [['Dam kunlari chegirmasi:', money(tot.disc)]] : []), ['Qolgan qarz:', money(tot.debt)]] as [string, string][] : []),
    ['Hozirgi kunlik:', money(tot.daily)],
  ];
  if (c.note) rows.push(['Izoh:', c.note]);
  pdf.setFontSize(10);
  for (const [a, b] of rows) { pdf.setFont('helvetica', 'bold'); pdf.text(t(a), 14, y); pdf.setFont('helvetica', 'normal'); pdf.text(t(b), 64, y); y += 5.5; }
  y += 3;
  const next = () => (pdf as any).lastAutoTable.finalY + 8;
  const title = (txt: string) => { if (y > 265) { pdf.addPage(); y = 18; } pdf.setFont('helvetica', 'bold'); pdf.setFontSize(12); pdf.text(t(txt), 14, y); y += 3; };

  // Garov hujjatlar
  if (o.deposits.length) {
    title('Garov hujjatlar');
    autoTable(pdf, {
      startY: y, head: [['Hujjat', 'Raqami', 'Egasi', 'Olindi', 'Holati']],
      body: o.deposits.map(x => [t(DEPOSIT_LABEL[x.type]), t(x.number || '-'), t(x.holder || '-'),
        t(fmtDateTime(x.takenAt) + (x.rentalNo ? ` (No ${x.rentalNo})` : '')),
        x.status === 'olingan' ? 'Omborda' : t('Qaytarildi ' + fmtDateTime(x.returnedAt || ''))]),
      styles: { fontSize: 9, cellPadding: 2 }, headStyles: { fillColor: [150, 40, 40] },
    });
    y = next();
    // Rasmlar: har qatorda 2 ta
    const imgs = o.deposits.flatMap(x => (x.imgIds || []).map(id => ({ src: o.images[id], cap: `${DEPOSIT_LABEL[x.type]} ${x.number}` }))).filter(x => x.src);
    for (let i = 0; i < imgs.length; i += 2) {
      const pair = imgs.slice(i, i + 2).map(im => {
        let h = 60;
        try { const pr = pdf.getImageProperties(im.src); h = Math.min(110, (88 * pr.height) / pr.width); } catch { /* */ }
        return { ...im, h };
      });
      const rowH = Math.max(...pair.map(x => x.h)) + 8;
      if (y + rowH > 287) { pdf.addPage(); y = 18; }
      pair.forEach((im, k) => {
        const x = k === 0 ? 14 : 108;
        try { pdf.addImage(im.src, 'JPEG', x, y, 88, im.h); } catch { /* buzilgan rasm */ }
        pdf.setFontSize(8); pdf.setFont('helvetica', 'normal'); pdf.text(t(im.cap), x, y + im.h + 4);
      });
      y += rowH;
    }
    y += 2;
  }

  // Shartnomalar
  title('Shartnomalar');
  autoTable(pdf, {
    startY: y, head: [['No', 'Sana', 'Obyekt', 'Olib ketgan', 'Mahsulot: berildi / qoldi', 'Holat', 'Hisoblangan']],
    body: o.rentals.slice().sort((a, b) => a.no - b.no).map(r => [
      r.no, fmtDate(r.date), t(o.sites.find(x => x.id === r.siteId)?.name || '-'),
      t([r.receiverName, r.receiverPhone].filter(Boolean).join(' ') || '-'),
      t(r.items.map((it, i) => `${itemLabel(it)}: ${formatQty(it.qty, it.setSize)} / ${formatQty(remainingFor(it, i, r.returns), it.setSize)}`).join('\n')),
      r.status === 'open' ? 'Ochiq' : 'Yopilgan', money(rentalAccrued(r, o.today)),
    ]),
    styles: { fontSize: 8, cellPadding: 1.8 }, headStyles: { fillColor: [30, 58, 110] }, columnStyles: { 4: { cellWidth: 55 } },
  });
  y = next();
  y = breakdownSection(pdf, y, o.rentals, o.today, id => o.sites.find(x => x.id === id)?.name || '-');
  // Yakuniy hisob
  {
    const tt = clientTotals(o.c.id, o.rentals, o.payments || [], o.today);
    const rows: string[][] = [[t('Jami ijara'), money(tt.accrued)]];
    if (o.payments) {
      if (tt.disc) rows.push([t('Dam kunlari chegirmasi'), '- ' + money(tt.disc)]);
      for (const p of o.payments.filter(x => !(x as any).voided && x.method !== 'chegirma')) rows.push([t(`To'langan: ${fmtDate(p.date)} ${payLabel(p.method)}`), '- ' + money(p.amount)]);
      rows.push([t(`QOLGAN QARZ (${fmtDate(o.today)})`), money(tt.debt)]);
    }
    autoTable(pdf, { startY: y, body: rows, theme: 'plain', styles: { fontSize: 10, cellPadding: 1.4 }, columnStyles: { 0: { fontStyle: 'bold', cellWidth: 120 }, 1: { halign: 'right', fontStyle: 'bold' } },
      didParseCell: (h: any) => { if (h.row.index === rows.length - 1 && o.payments) h.cell.styles.textColor = [190, 30, 30]; } });
    y = next();
  }

  // Qaytarishlar
  const rets = o.rentals.flatMap(r => [...new Set(r.returns.filter(x => !x.moved).map(x => x.no))].map(no => {
    const xs = r.returns.filter(x => x.no === no && !x.moved);
    return { no, rno: r.no, date: xs[0].date, by: xs[0].byName || '', text: xs.map(x => `${r.items[x.idx] ? itemLabel(r.items[x.idx]) : '?'}: ${formatQty(x.qty, r.items[x.idx]?.setSize || 1)}`).join('\n') };
  })).sort((a, b) => a.date.localeCompare(b.date) || a.no - b.no);
  if (rets.length) {
    title('Qaytarishlar');
    autoTable(pdf, {
      startY: y, head: [['Qaytarish No', 'Sana', 'Shartnoma', 'Qaytarilgan', 'Qabul qildi']],
      body: rets.map(x => [x.no, fmtDate(x.date), 'No ' + x.rno, t(x.text), t(x.by)]),
      styles: { fontSize: 8, cellPadding: 1.8 }, headStyles: { fillColor: [22, 128, 70] },
    });
    y = next();
  }

  // To'lovlar
  if (o.payments) {
    const pays = o.payments.slice().sort((a, b) => a.date.localeCompare(b.date));
    title('To\'lovlar');
    autoTable(pdf, {
      startY: y, head: [['Sana', 'Usul', 'Obyekt', 'Summa', 'Izoh']],
      body: pays.length ? pays.map(x => [fmtDate(x.date), payLabel(x.method), t(x.siteId ? o.sites.find(z => z.id === x.siteId)?.name || '-' : 'umumiy'),
        money(x.amount) + (x.voided ? ' (bekor)' : ''), t(x.voided ? 'Bekor: ' + (x.voidReason || '') : x.note || '')]) : [['-', '', '', '', "To'lov yo'q"]],
      foot: [['', '', 'Qolgan qarz:', money(tot.debt), '']],
      styles: { fontSize: 8, cellPadding: 1.8 }, headStyles: { fillColor: [80, 90, 110] }, footStyles: { fillColor: [230, 236, 245], textColor: 20, fontStyle: 'bold' },
    });
  }
  return pdf.output('blob');
}

/** Ta'minotchidan ijaraga olish dalolatnomasi (egasi bilan imzolanadi) */
export function inRentalActPdf(r: InRental, sup: Supplier | undefined, s: Settings, asOf: string): Blob {
  const pdf = new jsPDF({ unit: 'mm', format: 'a4' });
  let y = header(pdf, s, `IJARAGA OLISH DALOLATNOMASI No ${r.no}`, `Olingan sana: ${fmtDate(r.date)}`);
  pdf.setFontSize(10);
  for (const [a, b] of [['Ijaraga beruvchi:', r.supplierName], ['Telefon:', sup?.phone || '-'], ['Ijaraga oluvchi:', s.companyName || 'LESA OMBORI'], ['Rasmiylashtirdi:', r.byName]]) {
    pdf.setFont('helvetica', 'bold'); pdf.text(t(a), 14, y); pdf.setFont('helvetica', 'normal'); pdf.text(t(b), 52, y); y += 5.5;
  }
  autoTable(pdf, {
    startY: y + 2, head: [['No', 'Nomi', 'Soni', 'Narx', 'Qaytarildi', 'Qoldi']],
    body: r.items.map((it, i) => {
      const rem = remainingFor(it, i, r.returns);
      return [i + 1, t(it.name), t(formatQty(it.qty, it.setSize)),
        it.method === 'maxsus' ? 'jami ' + money(it.price) : money(it.price) + ' / ' + (it.basis === 'komplekt' ? 'komplekt' : 'dona') + (it.method === 'oylik' ? ' / oy' : ' / kun'),
        t(formatQty(it.qty - rem, it.setSize)), t(formatQty(rem, it.setSize))];
    }),
    styles: { fontSize: 9, cellPadding: 2 }, headStyles: { fillColor: [120, 80, 20] },
  });
  y = (pdf as any).lastAutoTable.finalY + 6;
  const groups = [...new Set(r.returns.map(x => x.no))];
  if (groups.length) {
    autoTable(pdf, { startY: y, head: [['Qaytarish', 'Sana', 'Nomi va soni']],
      body: groups.map(no => { const xs = r.returns.filter(x => x.no === no); return [no, fmtDate(xs[0].date), t(xs.map(x => `${itemLabel(r.items[x.idx])}: ${formatQty(x.qty, r.items[x.idx].setSize)}`).join('\n'))]; }),
      styles: { fontSize: 9 }, headStyles: { fillColor: [80, 90, 110] } });
    y = (pdf as any).lastAutoTable.finalY + 6;
  }
  pdf.setFont('helvetica', 'bold'); pdf.setFontSize(10);
  pdf.text(t(`${fmtDate(asOf)} gacha hisoblangan ijara: ` + money(rentalTotal(r.items, r.date, r.returns, asOf, r.includeReturnDay))), 14, y);
  if (r.note) { pdf.setFont('helvetica', 'normal'); pdf.text(t('Izoh: ' + r.note), 14, y + 6); y += 6; }
  signatures(pdf, y + 2);
  return pdf.output('blob');
}

/** "Ijaraga olingan" bo'limining hisoboti: faqat olingan narsalar, egasining puli va mening foydam. */
export function borrowedPdf(o: {
  ins: InRental[]; suppliers: Supplier[]; pays: SupplierPayment[]; profit: Map<string, { revenue: number; cost: number; profit: number }>;
  s: Settings; asOf: string; title: string;
}): Blob {
  const pdf = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'landscape' });
  let y = header(pdf, o.s, o.title, `${fmtDate(o.asOf)} holatiga`);
  const rows = o.ins.slice().sort((a, b) => a.no - b.no).flatMap(r => r.items.map((it, i) => {
    const rem = remainingFor(it, i, r.returns);
    return [i === 0 ? r.no : '', i === 0 ? fmtDate(r.date) : '', i === 0 ? t(r.supplierName) : '', t(it.name), t(formatQty(it.qty, it.setSize)),
      it.method === 'maxsus' ? 'jami ' + money(it.price) : money(it.price) + (it.method === 'oylik' ? '/oy' : '/kun'),
      t(formatQty(it.qty - rem, it.setSize)), t(formatQty(rem, it.setSize)),
      i === 0 ? money(o.profit.get(r.id)?.cost || 0) : '', i === 0 ? money(o.profit.get(r.id)?.revenue || 0) : '', i === 0 ? money(o.profit.get(r.id)?.profit || 0) : ''];
  }));
  const sum = (k: 'cost' | 'revenue' | 'profit') => o.ins.reduce((a, r) => a + (o.profit.get(r.id)?.[k] || 0), 0);
  autoTable(pdf, {
    startY: y, head: [['No', 'Sana', 'Kimdan', 'Nomi', 'Soni', 'Egasiga narx', 'Qaytarildi', 'Qoldi', 'Egasining puli', 'Mijozlardan', 'Mening foydam']],
    body: rows.length ? rows : [['', '', '', "Yozuv yo'q", '', '', '', '', '', '', '']],
    foot: [['', '', '', '', '', '', '', 'Jami:', money(sum('cost')), money(sum('revenue')), money(sum('profit'))]],
    styles: { fontSize: 8, cellPadding: 1.8 }, headStyles: { fillColor: [120, 80, 20] }, footStyles: { fillColor: [245, 236, 220], textColor: 20, fontStyle: 'bold' },
  });
  y = (pdf as any).lastAutoTable.finalY + 8;
  const supIds = [...new Set(o.ins.map(r => r.supplierId))];
  autoTable(pdf, {
    startY: y, head: [['Ta\'minotchi', 'Telefon', 'Egasiga hisoblangan', 'To\'langan', 'Qarzim']],
    body: supIds.map(id => {
      const sp = o.suppliers.find(x => x.id === id);
      const acc = o.ins.filter(r => r.supplierId === id).reduce((a, r) => a + rentalTotal(r.items, r.date, r.returns, o.asOf, r.includeReturnDay), 0);
      const paid = o.pays.filter(p => p.supplierId === id && !p.voided).reduce((a, p) => a + p.amount, 0);
      return [t(sp?.name || o.ins.find(r => r.supplierId === id)?.supplierName || '-'), t(sp?.phone || '-'), money(acc), money(paid), money(acc - paid)];
    }),
    styles: { fontSize: 9, cellPadding: 2 }, headStyles: { fillColor: [80, 90, 110] },
  });
  y = (pdf as any).lastAutoTable.finalY + 8;
  const pays = o.pays.filter(p => supIds.includes(p.supplierId)).sort((a, b) => a.date.localeCompare(b.date));
  if (pays.length) autoTable(pdf, {
    startY: y, head: [['Sana', 'Kimga', 'Usul', 'Summa', 'Izoh']],
    body: pays.map(p => [fmtDate(p.date), t(o.suppliers.find(x => x.id === p.supplierId)?.name || '-'), payLabel(p.method),
      money(p.amount) + (p.voided ? ' (bekor)' : ''), t(p.voided ? 'Bekor: ' + (p.voidReason || '') : p.note || '')]),
    styles: { fontSize: 9, cellPadding: 2 }, headStyles: { fillColor: [22, 128, 70] },
  });
  return pdf.output('blob');
}

/** v1.0.24: Ta'minotchi daftari PDF — olindi / qaytarildi / to'lov, ijara puli qanday hisoblangani, qarz. Mijozlarga bog'liq emas. */
export function supplierLedgerPdf(o: { sup: Supplier; ins: InRental[]; pays: SupplierPayment[]; s: Settings; asOf: string }): Blob {
  const { sup, ins, s, asOf } = o;
  const pays = o.pays.filter(p => !p.voided);
  const pdf = new jsPDF({ unit: 'mm', format: 'a4' });
  let y = header(pdf, s, t(`TA'MINOTCHI: ${sup.name}`), `Hisob-kitob · ${fmtDate(asOf)}`);
  if (sup.phone) { pdf.setFontSize(9); pdf.text(t('Tel: ' + sup.phone), 14, y); y += 6; }
  const off = offForSupplier(sup.id);
  // Sizda turibdi
  const held = new Map<string, { name: string; ss: number; q: number }>();
  for (const r of ins) if (r.status === 'open') r.items.forEach((it, i) => {
    const left = remainingFor(it, i, (r.returns || []).filter(x => !x.voided)); if (left <= 0) return;
    const h = held.get(it.productId) || { name: it.name, ss: it.setSize, q: 0 }; h.q += left; held.set(it.productId, h);
  });
  const accrued = ins.reduce((a, r) => a + rentalTotal(r.items, r.date, r.returns, asOf, r.includeReturnDay, undefined, undefined, off), 0);
  const paid = pays.reduce((a, p) => a + p.amount, 0);
  autoTable(pdf, {
    startY: y, head: [['Sizda turibdi', 'Ijara puli', "To'langan", 'Qarz']],
    body: [[t([...held.values()].map(h => `${h.name} ${formatQty(h.q, h.ss)}`).join(', ') || '-'), money(accrued), money(paid), money(accrued - paid)]],
    styles: { fontSize: 9, cellPadding: 2 }, headStyles: { fillColor: [30, 58, 110] },
  });
  y = (pdf as any).lastAutoTable.finalY + 6;
  // Daftar
  const rows: { d: string; at: string; c: string[] }[] = [];
  for (const r of ins) {
    rows.push({ d: r.date, at: r.createdAt, c: [fmtDate(r.date), t(`Olindi No ${r.no}`), t(r.items.map(it => `+${formatQty(it.qty, it.setSize)} ${it.name}`).join(', ')), t(r.items.filter(it => it.price > 0).map(it => `${it.name}: ${fmtNum(it.price)} / ${it.basis === 'komplekt' ? 'komplekt' : 'dona'} / ${it.method === 'oylik' ? 'oy' : 'kun'}`).join('\n'))] });
    const g = new Map<string, { date: string; at: string; parts: string[] }>();
    for (const x of r.returns || []) {
      if (x.voided) continue; const it = r.items[x.idx]; if (!it) continue;
      const k = x.opId + x.date; const e = g.get(k) || { date: x.date, at: x.at, parts: [] };
      e.parts.push(`-${formatQty(x.qty, it.setSize)} ${it.name}`); g.set(k, e);
    }
    for (const [, e] of g) rows.push({ d: e.date, at: e.at, c: [fmtDate(e.date), 'Qaytarildi', t(e.parts.join(', ')), ''] });
  }
  for (const p of pays) rows.push({ d: p.date, at: p.at, c: [fmtDate(p.date), t("To'lov (" + payLabel(p.method) + ')'), '', money(p.amount)] });
  rows.sort((a, b) => a.d.localeCompare(b.d) || a.at.localeCompare(b.at));
  autoTable(pdf, { startY: y, head: [['Sana', "Nima bo'ldi", 'Soni', "Narx / summa"]], body: rows.map(r => r.c), styles: { fontSize: 9, cellPadding: 2 }, headStyles: { fillColor: [80, 90, 110] } });
  y = (pdf as any).lastAutoTable.finalY + 6;
  // Ijara puli qanday hisoblandi
  const body: string[][] = [];
  for (const r of ins) r.items.forEach((it, i) => {
    if (it.method === 'maxsus') { body.push([t(it.name), t(`No ${r.no}`), t(formatQty(it.qty, it.setSize)), '-', t('kelishilgan'), money(it.price)]); return; }
    if (!(it.price > 0)) return;
    for (const b of itemBreakdown(it, i, r.date, r.returns, asOf, r.includeReturnDay, off)) {
      body.push([t(it.name), t(`${fmtDate(b.start)} - ${b.ret ? fmtDate(b.end) : 'bugun'}`), t(formatQty(b.qty, it.setSize)), String(b.days), t(fmtNum(Math.round(b.perDay)) + ' / kun'), money(b.sum)]);
    }
  });
  autoTable(pdf, {
    startY: y, head: [['Mahsulot', 'Davr', 'Soni', 'Kun', 'Kuniga', 'Summa']], body,
    foot: [['', '', '', '', 'Jami ijara puli:', money(accrued)], ['', '', '', '', "To'langan:", money(paid)], ['', '', '', '', 'Qarz:', money(accrued - paid)]],
    styles: { fontSize: 9, cellPadding: 2 }, headStyles: { fillColor: [80, 90, 110] }, footStyles: { fillColor: [230, 236, 245], textColor: 20, fontStyle: 'bold' },
  });
  y = (pdf as any).lastAutoTable.finalY + 10;
  signatures(pdf, y);
  return pdf.output('blob');
}
