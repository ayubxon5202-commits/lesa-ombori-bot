// v1.0.28: 🎬 Namuna rejimi uchun soxta ma'lumot (reklama). Ismlar, telefonlar, summalar — o'ylab topilgan.
// Sanalar bugungi kunga nisbatan olinadi, shuning uchun hisob doim "jonli" ko'rinadi.
const pad = (n: number) => String(n).padStart(2, '0');
const day = (back: number) => { const d = new Date(); d.setDate(d.getDate() - back); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const at = (back: number, h = 10) => `${day(back)}T${pad(h)}:15:00.000Z`;
const who = { by: 'demo-admin', byName: 'Admin' };
const it = (productId: string, name: string, qty: number, price: number, o: any = {}) => ({
  productId, name, unit: productId === 'p-lesa' ? 'komplekt' : 'dona', setSize: productId === 'p-lesa' ? 24 : 1, qty,
  basis: productId === 'p-lesa' ? 'komplekt' : 'dona', method: 'kunlik', price, ...o,
});
const ret = (idx: number, qty: number, back: number, no: number) => ({ idx, qty, date: day(back), at: at(back, 15), no, opId: `demo-r${no}-${idx}`, ...who });

const clients = [
  ['c1', 'Akmal aka', 'Chilonzor 5-uy'], ['c2', 'Bekzod qurilish', 'Yunusobod maktab'], ['c3', 'Dilshod aka', 'Sergeli hovli'],
  ['c4', 'Farrux usta', 'Olmazor do‘kon'], ['c5', 'Jasur aka', 'Mirobod ofis'],
].map(([id, name], i) => ({ id, name, phone: `+998 90 000 00 0${i + 1}`, address: '', note: '', createdAt: at(60), status: 'faol' }));
const sites = [
  ['s1', 'c1', 'Chilonzor 5-uy'], ['s2', 'c2', 'Yunusobod maktab'], ['s3', 'c3', 'Sergeli hovli'], ['s4', 'c4', 'Olmazor do‘kon'], ['s5', 'c5', 'Mirobod ofis'], ['s6', 'c2', 'Yakkasaroy uy'],
].map(([id, clientId, name]) => ({ id, clientId, name, address: '', note: '', createdAt: at(60) }));

const rentals = [
  { id: 'r1', no: 1, clientId: 'c1', siteId: 's1', date: day(41), items: [it('p-lesa', 'Lesa', 480, 3000), it('p-katta', 'Katta kashak', 120, 0), it('p-taxta', 'Taxta', 150, 500)], returns: [ret(0, 240, 12, 1), ret(2, 50, 12, 1)] },
  { id: 'r2', no: 2, clientId: 'c2', siteId: 's2', date: day(33), items: [it('p-lesa', 'Lesa', 720, 2800), it('p-kichik', 'Kichkina kashak', 200, 0), it('p-domkrat', 'Domkrat', 60, 700)], returns: [], weekOff: [4] },
  { id: 'r3', no: 3, clientId: 'c3', siteId: 's3', date: day(20), items: [it('p-lesa', 'Lesa', 240, 3000), it('p-taxta', 'Taxta', 100, 500)], returns: [ret(1, 40, 5, 2)] },
  { id: 'r4', no: 4, clientId: 'c4', siteId: 's4', date: day(9), items: [it('p-lesa', 'Lesa', 360, 3000), it('p-opalubka', 'Opalubka shiti', 80, 900)], returns: [] },
  { id: 'r5', no: 5, clientId: 'c5', siteId: 's5', date: day(3), items: [it('p-lesa', 'Lesa', 192, 3200), it('p-katta', 'Katta kashak', 48, 0), it('p-domkrat', 'Domkrat', 20, 700)], returns: [] },
  { id: 'r6', no: 6, clientId: 'c2', siteId: 's6', date: day(55), items: [it('p-lesa', 'Lesa', 240, 2800)], returns: [ret(0, 240, 30, 3)], status: 'closed' },
].map(r => ({ status: 'open', createdAt: at(0), includeReturnDay: true, terms: '', opId: 'demo-' + r.id, note: '', receiverName: '', receiverPhone: '', ...who, ...r, createdAtFix: undefined }))
  .map(({ createdAtFix, ...r }) => ({ ...r, createdAt: `${r.date}T09:00:00.000Z` }));

const inRentals = [
  { id: 'i1', no: 1, supplierId: 'sup1', supplierName: 'Sardor lesa', date: day(25), items: [it('p-lesa', 'Lesa', 240, 2000)], returns: [ret(0, 96, 6, 1)] },
  { id: 'i2', no: 2, supplierId: 'sup2', supplierName: 'Nodir aka', date: day(10), items: [it('p-domkrat', 'Domkrat', 30, 400)], returns: [] },
].map(r => ({ status: 'open', createdAt: `${r.date}T08:00:00.000Z`, includeReturnDay: true, note: '', opId: 'demo-' + r.id, ...who, ...r }));

/** Omborda: jami va mijozlardagi (shartnomalardan hisoblanadi) */
function products() {
  const base = [
    ['p-lesa', 'Lesa', 'komplekt', 24, 3000, 'komplekt', 2880], ['p-katta', 'Katta kashak', 'dona', 1, 0, 'dona', 400, 'p-lesa'],
    ['p-kichik', 'Kichkina kashak', 'dona', 1, 0, 'dona', 400, 'p-lesa'], ['p-taxta', 'Taxta', 'dona', 1, 500, 'dona', 600],
    ['p-domkrat', 'Domkrat', 'dona', 1, 700, 'dona', 150], ['p-opalubka', 'Opalubka shiti', 'dona', 1, 900, 'dona', 300],
  ] as const;
  return base.map(([id, name, unit, setSize, price, basis, own, parentId], order) => {
    const rented = rentals.filter(r => r.status === 'open').reduce((s, r) => s + r.items.reduce((a, x, i) => a + (x.productId === id ? x.qty - r.returns.filter(q => q.idx === i).reduce((b, q) => b + q.qty, 0) : 0), 0), 0);
    const borrowed = inRentals.reduce((s, r) => s + r.items.reduce((a, x, i) => a + (x.productId === id ? x.qty - r.returns.filter(q => q.idx === i).reduce((b, q) => b + q.qty, 0) : 0), 0), 0);
    return { id, name, unit, setSize, price, basis, total: own + borrowed, rented, borrowed, archived: false, order, ...(parentId ? { parentId } : {}) };
  });
}
const pay = (id: string, clientId: string, siteId: string, amount: number, back: number, method = 'naqd') => ({ id, opId: 'demo-' + id, clientId, siteId, amount, method, date: day(back), at: at(back, 12), note: '', ...who });

export function demoRows(path: string): any[] {
  switch (path) {
    case 'products': return products();
    case 'clients': return clients;
    case 'sites': return sites;
    case 'rentals': return rentals;
    case 'payments': return [pay('pa1', 'c1', 's1', 2_000_000, 20), pay('pa2', 'c1', 's1', 1_000_000, 6, 'bank'), pay('pa3', 'c2', 's2', 2_000_000, 15), pay('pa4', 'c3', 's3', 1_200_000, 4), pay('pa5', 'c2', 's6', 1_000_000, 30)];
    case 'suppliers': return [{ id: 'sup1', name: 'Sardor lesa', phone: '+998 90 000 00 11', note: '', createdAt: at(40) }, { id: 'sup2', name: 'Nodir aka', phone: '+998 90 000 00 12', note: '', createdAt: at(40) }];
    case 'inRentals': return inRentals;
    case 'supplierPayments': return [{ id: 'sp1', opId: 'demo-sp1', supplierId: 'sup1', amount: 1_500_000, method: 'naqd', date: day(8), at: at(8), note: '', ...who }];
    case 'dayoffs': return [{ id: 'd1', from: day(14), to: day(13), reason: 'Yomg‘ir', clients: 'all', suppliers: 'all', ...who, at: at(13) }];
    case 'users': return [
      { id: 'demo-admin', email: 'admin@namuna.uz', name: 'Admin', role: 'admin', active: true },
      { id: 'demo-u2', email: 'ombor@namuna.uz', name: 'Omborchi Sherzod', role: 'omborchi', active: true },
      { id: 'demo-u3', email: 'hisob@namuna.uz', name: 'Hisobchi Malika', role: 'hisobchi', active: true }];
    case 'deposits': return [{ id: 'dp1', clientId: 'c4', clientName: 'Farrux usta', rentalId: 'r4', rentalNo: 4, type: 'pasport', number: 'AA 0000000', holder: 'Farrux usta', note: '', imgIds: [], status: 'olingan', takenAt: at(9), takenBy: 'demo-admin', takenByName: 'Admin', lastOp: 'demo-dp1' }];
    case 'botLog': return [
      { id: 'b1', kind: 'qaytdi', no: 3, rentalId: 'r3', title: 'Dilshod aka · Sergeli hovli', lines: ['   Taxta — 40 dona'], owners: [], by: 'demo-u2', byName: 'Omborchi Sherzod', at: at(5, 15) },
      { id: 'b2', kind: 'yangi', no: 5, rentalId: 'r5', title: 'Jasur aka · Mirobod ofis', lines: ['   Lesa — 8 komplekt', '   Domkrat — 20 dona'], owners: [], by: 'demo-u2', byName: 'Omborchi Sherzod', at: at(3, 11) }];
    default: return []; // audit, moves va boshqalar — bo'sh
  }
}
export function demoDoc(path: string, id: string): any {
  if (path === 'meta' && id === 'settings') return { companyName: 'Lesa Ombori', phone: '+998 50 758 42 42', address: '', logo: '', terms: '', includeReturnDay: true, seeded: true };
  if (path === 'users') return demoRows('users')[0];
  return null;
}
