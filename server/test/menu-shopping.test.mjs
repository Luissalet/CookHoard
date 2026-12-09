import test from 'node:test';
import assert from 'node:assert/strict';
import { callTool } from '../tools/index.mjs';
import { scratch, fakeHub, fixedClock } from './helpers.mjs';

test('a menu shopping preview scales selected meals and subtracts partial stock without saving', async (t) => {
  const fixture = scratch();
  t.after(() => fixture.done());
  fixedClock();
  fakeHub();
  const rice = await callTool('save_recipe', { title: 'Test rice dish', servings: 2, steps: ['Cook'],
    ingredients: [{ name: 'arroz', quantity: 200, unit: 'g' }, { name: 'pimiento', optional: true }] });
  const soup = await callTool('save_recipe', { title: 'Test soup', steps: ['Cook'],
    ingredients: [{ name: 'patata', quantity: 400, unit: 'g' }] });
  await callTool('pantry_set', { ingredient: 'arroz', qty: 0.1, unit: 'kg' });
  await callTool('plan_week');
  await callTool('set_menu_day', { day: 1, recipe_id: rice.recipe.id, servings: 4 });
  await callTool('set_menu_day', { day: 2, recipe_id: soup.recipe.id });

  const preview = await callTool('menu_shopping_preview', { days: [1] });
  assert.deepEqual(preview.days, [1]);
  assert.equal(preview.rows.length, 1);
  assert.deepEqual([preview.rows[0].required, preview.rows[0].missing, preview.rows[0].unit], [400, 300, 'g']);
  assert.match(preview.text, /300 g/);
  assert.equal((await callTool('shopping_list')).count, 0);
  assert.equal((await callTool('pantry_list')).items[0].qty, 0.1);
});
