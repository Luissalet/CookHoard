import { test } from 'node:test';
import assert from 'node:assert/strict';
import { callTool } from '../tools/index.mjs';
import { readKitchen } from '../store.mjs';
import { scratch, fakeHub, fixedClock } from './helpers.mjs';

const setup = (t) => { const s = scratch(); fixedClock(); fakeHub(); t.after(() => s.done()); return s; };

test('global cooking history: current titles, unavailable recipes, zeros and false kept, latest N of total', async (t) => {
  setup(t);
  const keep = (await callTool('save_recipe', { title: 'Lentejas', servings: 4, ingredients: ['lentejas'], steps: ['Cuece.'] })).recipe;
  const gone = (await callTool('save_recipe', { title: 'Tortilla', servings: 2, ingredients: ['huevo'], steps: ['Bate.'] })).recipe;
  const notes = 'Notas largas '.repeat(40).trim();
  await callTool('record_cooking', { recipe_id: keep.id, servings_made: 4, servings_eaten: 4, rating: 4, time_taken_min: 0, would_repeat: false, notes });
  await callTool('record_cooking', { recipe_id: gone.id });
  await callTool('record_cooking', { recipe_id: keep.id, servings_made: 2, servings_eaten: 0 });
  await callTool('delete_recipe', { recipe_id: gone.id });
  await callTool('update_recipe', { recipe_id: keep.id, changes: { title: 'Lentejas de la abuela' } });
  const before = JSON.stringify(readKitchen().makes);

  const all = await callTool('cooking_history', { limit: 20 });
  assert.equal(all.total, 3);
  assert.deepEqual(all.cooking.map((m) => m.recipe_title), ['Lentejas de la abuela', null, 'Lentejas de la abuela'], 'current title, null when the recipe is gone; newest first');
  const [latest, orphan, first] = all.cooking;
  assert.equal(latest.servingsEaten, 0);
  assert.equal(orphan.recipeId, gone.id);
  assert.equal(orphan.rating, undefined);
  assert.equal(first.timeTakenMin, 0);
  assert.equal(first.wouldRepeat, false);
  assert.equal(first.notes, notes);

  const two = await callTool('cooking_history', { limit: 2 });
  assert.equal(two.total, 3);
  assert.deepEqual(two.cooking.map((m) => m.id), all.cooking.slice(0, 2).map((m) => m.id));
  const one = await callTool('cooking_history', { recipe_id: keep.id, limit: 1 });
  assert.equal(one.total, 2);
  assert.equal(one.cooking[0].id, latest.id);
  assert.equal(JSON.stringify(readKitchen().makes), before, 'reading the history changes nothing');
  assert.ok(!('recipe_title' in readKitchen().makes[0]), 'the title is added to the answer, not stored');
});

test('registering a cooked meal can consume scaled required stock and keep the leftovers', async (t) => {
  const fixture = scratch();
  t.after(() => fixture.done());
  fixedClock();
  fakeHub();
  const { recipe } = await callTool('save_recipe', { title: 'Test dish', servings: 2, steps: ['Cook.'],
    ingredients: [{ name: 'arroz', quantity: 200, unit: 'g' },
      { name: 'manzana', quantity: 1, unit: 'ud', optional: true },
      { name: 'queso' }] });
  await callTool('pantry_set', { ingredient: 'arroz', qty: 0.6, unit: 'kg' });
  await callTool('pantry_set', { ingredient: 'manzana', qty: 3, unit: 'ud' });
  await callTool('pantry_set', { ingredient: 'queso', qty: 0.5, unit: 'kg' });

  const previous = await callTool('record_cooking', { recipe_id: recipe.id });
  assert.equal(previous.pantry, undefined);
  const outcome = await callTool('record_cooking', { recipe_id: recipe.id, servings_made: 4, servings_eaten: 3, use_pantry: true });
  assert.equal(outcome.pantry.deducted.length, 1);
  assert.equal(outcome.pantry.deducted[0].quantity, 0.4);
  assert.deepEqual(outcome.pantry.needs_check, ['Queso']);
  assert.equal(outcome.leftovers.servings, 1);
  const items = (await callTool('pantry_list')).items;
  const rice = items.find(({ id }) => id === outcome.pantry.deducted[0].ingredient_id);
  assert.ok(Math.abs(rice.qty - 0.2) < 1e-12);
  assert.equal(items.find(({ name }) => name === 'Manzana').qty, 3);
  assert.equal(items.find(({ name }) => name === 'Queso').qty, 0.5);
});

test('eating leftovers updates today and the pantry without adding a shopping item', async (t) => {
  setup(t);
  const { recipe } = await callTool('save_recipe', { title: 'Test leftover stew', steps: ['Cook.'], ingredients: ['arroz'] });
  const { leftovers } = await callTool('record_cooking', { recipe_id: recipe.id, servings_made: 4, servings_eaten: 1 });
  const ingredient_id = leftovers.ingredient_id;
  assert.deepEqual(await callTool('pantry_consume_leftovers', { ingredient_id, servings: 1 }),
    { ingredient_id, consumed: 1, remaining: 2 });
  const [remaining] = (await callTool('today_overview')).dinner.leftovers;
  assert.deepEqual([remaining.ingredient_id, remaining.leftover_servings, remaining.expires], [ingredient_id, 2, leftovers.expiresAt]);
  assert.deepEqual(await callTool('pantry_consume_leftovers', { ingredient_id }),
    { ingredient_id, consumed: 2, remaining: 0 });
  assert.deepEqual((await callTool('today_overview')).dinner.leftovers, []);
  assert.equal((await callTool('pantry_list')).items.length, 0);
  assert.equal((await callTool('shopping_list')).count, 0);
});

test('using up leftovers or a pantry item can be undone exactly, unless it changed since', async (t) => {
  setup(t);
  const { recipe } = await callTool('save_recipe', { title: 'Test undo stew', steps: ['Cook.'], ingredients: ['arroz'] });
  const { leftovers } = await callTool('record_cooking', { recipe_id: recipe.id, servings_made: 4, servings_eaten: 1 });
  await callTool('pantry_set', { ingredient: 'Queso', qty: 0.5, unit: 'kg', place: 'nevera', expires_at: '2027-02-01' });
  const items = async () => (await callTool('pantry_list')).items;
  const before = await items();
  const kitchen = () => structuredClone([readKitchen().shopping, readKitchen().pantry]);
  for (const ingredient_id of [leftovers.ingredient_id, before.find(({ name }) => name === 'Queso').id]) {
    const was = kitchen();
    const { undo } = await callTool('pantry_use_up', { ingredient_id });
    assert.equal((await items()).some(({ id }) => id === ingredient_id), false);
    assert.deepEqual(await callTool('pantry_undo_use_up', { undo }), { ingredient_id, restored: true });
    assert.deepEqual(kitchen(), was);
    await assert.rejects(callTool('pantry_undo_use_up', { undo }));
  }
  assert.deepEqual(await items(), before);
  const { undo } = await callTool('pantry_use_up', { ingredient_id: leftovers.ingredient_id });
  await callTool('record_cooking', { recipe_id: recipe.id, servings_made: 3, servings_eaten: 1 });
  await assert.rejects(callTool('pantry_undo_use_up', { undo }), /Ha cambiado/);
});
