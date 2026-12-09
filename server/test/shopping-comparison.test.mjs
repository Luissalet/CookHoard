import test from 'node:test';
import assert from 'node:assert/strict';
import { callTool } from '../tools/index.mjs';
import { scratch, fixedClock } from './helpers.mjs';

test('shopping comparison uses the latest compatible price in each store and reports coverage', async (t) => {
  const fixture = scratch();
  t.after(() => fixture.done());
  fixedClock();
  await callTool('add_kitchen_item', { name: 'arroz', qty: 1, unit: 'kg' });
  await callTool('add_kitchen_item', { name: 'patata', qty: 2, unit: 'kg' });
  await callTool('price_add', { ingredient: 'arroz', unit_price: 4, price_unit: 'kg', store: 'Fixture A', date: '2026-09-01' });
  await callTool('price_add', { ingredient: 'arroz', unit_price: 2, price_unit: 'kg', store: 'fixture a' });
  await callTool('price_add', { ingredient: 'patata', unit_price: 3, price_unit: 'kg', store: 'Fixture A' });
  await callTool('price_add', { ingredient: 'arroz', unit_price: 1, price_unit: 'kg', store: 'Fixture B' });

  const result = await callTool('shopping_compare_stores');
  assert.equal(result.count, 2);
  assert.deepEqual(result.stores.map(({ total, priced, unpriced }) => [total, priced, unpriced]), [
    [8, 2, []], [1, 1, ['Patata']],
  ]);
});

test('the store split keeps the lowest compatible price and separates items without an estimate', async (t) => {
  const fixture = scratch();
  t.after(() => fixture.done());
  fixedClock();
  for (const name of ['arroz', 'patata', 'cebolla']) {
    await callTool('add_kitchen_item', { name, qty: 1, unit: 'kg' });
  }
  for (const [ingredient, unit_price, store] of [
    ['arroz', 2, 'Fixture A'], ['arroz', 4, 'Fixture B'], ['patata', 4, 'Fixture A'], ['patata', 1, 'Fixture B'],
  ]) await callTool('price_add', { ingredient, unit_price, price_unit: 'kg', store });
  const { split } = await callTool('shopping_compare_stores');
  assert.equal(split.total, 3);
  assert.deepEqual(Object.fromEntries(split.groups.map((group) => [group.store, [group.total, group.items[0].name, group.items[0].qty]])), {
    'Fixture A': [2, 'Arroz', 1], 'Fixture B': [1, 'Patata', 1],
  });
  assert.deepEqual(split.unpriced.map(({ name }) => name), ['Cebolla']);
});
