import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseItems, splitOwners, qtyText } from '../src/parse.ts';

const O = [
  { key: 'l', name: 'Lesa', setSize: 24 }, { key: 't', name: 'Taxta', setSize: 1 },
  { key: 'k', name: 'Kashak', setSize: 1 }, { key: 'ak', name: 'Arava katta', setSize: 1 }, { key: 'a', name: 'Arava kichik', setSize: 1 },
];
const q = (s: string) => Object.fromEntries(parseItems(s, O).qty);

test("son oldin ham, keyin ham; komplekt + dona", () => {
  assert.deepEqual(q('3 kom 12 dona lesa 23 taxta'), { l: 84, t: 23 });
  assert.deepEqual(q('lesa 3 komplekt 12 dona, taxta 23'), { l: 84, t: 23 });
  assert.deepEqual(q('lesa 20 taxta 15 kashak 4'), { l: 480, t: 15, k: 4 });
  assert.deepEqual(q('3k lesa'), { l: 72 });
  assert.deepEqual(q('lesa 12 ta'), { l: 12 });
  assert.deepEqual(q('Lesani 2 komplekt, taxtalar 10ta'), { l: 48, t: 10 });
  assert.deepEqual(q('arava katta 2 arava kichik 1'), { ak: 2, a: 1 });
});
test('hammasi, 0, xatolar', () => {
  assert.equal(parseItems('hammasi', O).all, true);
  assert.equal(parseItems('0', O).zero, true);
  assert.equal(parseItems("yo'q", O).zero, true);
  assert.ok(parseItems('lesa', O).errors.length);
  assert.ok(parseItems('5 shkaf', O).errors.length);
  assert.ok(parseItems('lesa 5 shkaf 3', O).errors.some(e => e.includes('shkaf')));
});
test("egalar bo'yicha bo'lish", () => {
  const ow = [{ id: 's1', name: 'Sherbek' }, { id: 's2', name: 'Anvar aka' }];
  assert.deepEqual(splitOwners("o'zim lesa 18 padon 10 sherbek lesa 12", ow), [{ id: 'own', text: 'lesa 18 padon 10' }, { id: 's1', text: 'lesa 12' }]);
  assert.deepEqual(splitOwners('lesa 5 anvar aka taxta 2', ow), [{ id: 'own', text: 'lesa 5' }, { id: 's2', text: 'taxta 2' }]);
  assert.deepEqual(splitOwners('Sherbekdan lesa 3', ow), [{ id: 's1', text: 'lesa 3' }]);
});
test('qtyText', () => {
  assert.equal(qtyText(84, 24), '3 komplekt 12 dona');
  assert.equal(qtyText(48, 24), '2 komplekt');
  assert.equal(qtyText(7, 1), '7 dona');
});
