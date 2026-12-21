import { test } from 'node:test';
import assert from 'node:assert/strict';
import { heldGroups, freeGroups, allocReturn, makeItem, checkFree, groupText } from '../src/logic';

const P = (id: string, name: string, o: any = {}) => ({ id, name, unit: name === 'Lesa' ? 'komplekt' : 'dona', setSize: name === 'Lesa' ? 24 : 1, total: 1000, rented: 0, price: 30000, basis: 'komplekt', archived: false, order: 0, ...o });
const products: any[] = [P('l', 'Lesa'), P('t', 'Taxta', { price: 2000 }), P('ls', 'Lesa', { source: 'taminotchi', supplierId: 's1', total: 20, rented: 8 }), P('k', 'Kashak', { total: 10, rented: 10 })];
const sups: any[] = [{ id: 's1', name: 'Sherbek' }];
const it = (productId: string, qty: number, o: any = {}) => ({ productId, name: 'x', unit: 'dona', setSize: productId.startsWith('l') ? 24 : 1, qty, basis: 'komplekt', method: 'kunlik', price: 100, ...o });
const rental: any = {
  items: [it('l', 240), it('t', 15), it('ls', 192), it('l', 48, { from: '2026-12-20' }), it('l', 10, { name: 'Lesa (donalik)', basis: 'dona' })],
  returns: [{ idx: 0, qty: 24, date: '2026-12-21' }, { idx: 1, qty: 5, date: '2026-12-21', voided: true }],
};

test("mijozdagi narsalar egalari bo'yicha; bekor qilingan qaytarish hisobga olinmaydi", () => {
  const g = heldGroups(rental, products, sups);
  assert.deepEqual(g.map(x => x.name), ["O'zim", 'Sherbek']);
  const lesa = g[0].products.find(p => p.productId === 'l')!;
  assert.equal(lesa.total, 216 + 48 + 10);
  assert.equal(g[0].products.find(p => p.productId === 't')!.total, 15);
  assert.equal(g[1].products[0].total, 192);
  assert.match(groupText(g[0]), /Lesa — 11 komplekt 10 dona/);
});

test('qaytarish eski qatordan boshlab taqsimlanadi; ortiqcha — xato', () => {
  const g = heldGroups(rental, products, sups)[0];
  assert.deepEqual(allocReturn(g, new Map([['l', 230]])).lines, [{ idx: 0, qty: 216 }, { idx: 3, qty: 14 }]);
  assert.ok(allocReturn(g, new Map([['l', 9999]])).error);
  assert.deepEqual(allocReturn(g, 'all').lines.reduce((s, l) => s + l.qty, 0), 274 + 15);
});

test("bo'sh qoldiq va yangi qator narxi", () => {
  const f = freeGroups(products, sups);
  assert.equal(f[1].products[0].total, 12);
  assert.ok(!f[0].products.some(p => p.productId === 'k')); // hammasi ijarada
  assert.ok(checkFree(f[1], new Map([['ls', 13]])));
  assert.equal(checkFree(f[1], new Map([['ls', 12]])), null);
  const prev: any = it('t', 1, { price: 2500, basis: 'dona', method: 'oylik' });
  assert.equal(makeItem(products[1], 5, prev).price, 2500);
  assert.equal(makeItem(products[1], 5).price, 2000);
  assert.equal(makeItem(P('kk', 'Kashak katta', { price: 500 }), 3).price, 0);
});
