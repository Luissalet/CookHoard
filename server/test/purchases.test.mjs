import test from 'node:test';
import assert from 'node:assert/strict';
import { callTool } from '../tools/index.mjs';
import { fakeHub, fixedClock, scratch } from './helpers.mjs';

async function prepareOrder() {
  const { recipe } = await callTool('save_recipe', { title: 'Test dish', servings: 2, steps: ['Cook.'],
    ingredients: [{ name: 'manzana', quantity: 1.5, unit: 'ud' }] });
  await callTool('set_menu_day', { day: 4, recipe_id: recipe.id, servings: 4, plan_if_missing: true });
  return (await callTool('menu_purchase_prepare', { days: [4] })).purchase;
}

test('a scaled menu order distinguishes the requested, received and missing units', async (t) => {
  const fixture = scratch();
  t.after(() => fixture.done());
  fixedClock();
  fakeHub();
  const order = await prepareOrder();
  const [line] = order.lines;
  assert.deepEqual([line.quantity, line.received, line.missing], [3, 0, 3]);
  assert.equal((await callTool('menu_purchase_prepare', { days: [4] })).purchase.id, order.id);
  const entry = { purchase_id: order.id, line_id: line.line_id };
  const partial = await callTool('menu_purchase_receive', { ...entry, quantity: 2 });
  assert.deepEqual([partial.purchase.lines[0].received, partial.purchase.lines[0].missing], [2, 1]);
  await callTool('menu_purchase_receive', { ...entry, quantity: 1 });
  const complete = await callTool('menu_purchase_get', { purchase_id: order.id });
  assert.deepEqual([complete.purchase.lines[0].received, complete.purchase.lines[0].missing], [3, 0]);
  assert.equal((await callTool('pantry_list')).items[0].qty, 3);
});
