import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createApp } from '../app.mjs';
import { callTool } from '../tools/index.mjs';
import { fixedClock, scratch } from './helpers.mjs';

async function kitchen(t) {
  const fixture = scratch();
  fixedClock();
  const { app, token, proposals } = createApp({ dataDir: fixture.dir, serveStatic: false });
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  t.after(() => { proposals.close(); server.close(); fixture.done(); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const http = async (where, body, headers = {}) => (await fetch(base + where, body ? { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) } : {})).json();
  const agent = (name, args = {}) => http('/api/agent/call', { name, arguments: args, reason: 'Aprovechar lo que caduca' }, { authorization: `Bearer ${token}`, 'x-agent-session': 's1', 'x-agent-id': 'faustus' });
  return { http, agent, file: () => fs.readFileSync(path.join(fixture.dir, 'kitchen.json'), 'utf8') };
}
const byPlace = (proposal) => Object.fromEntries(proposal.changes.map((c) => [`${c.uri.split('/')[3]} ${c.path}`, c]));

test('an agent changes a recipe, a week and the shopping list; some changes are kept, some discarded and one taken back', async (t) => {
  const { http, agent, file } = await kitchen(t);
  const { recipe } = await callTool('save_recipe', { title: 'Lentejas de prueba', description: 'De cuchara.', servings: 4, ingredients: [{ name: 'lentejas', quantity: 320, unit: 'g' }, { name: 'cebolla', quantity: 1, unit: 'ud' }], steps: ['Pica la cebolla.', 'Cuece todo 35 minutos.'] });
  await callTool('plan_week');
  const before = file();
  const opened = await agent('proposal_open', { uri: `hoard://cookhoard/recipe/${recipe.id}`, request: 'Hazla para dos y mete zanahoria' });
  const edited = await agent('update_recipe', { recipe_id: recipe.id, changes: { servings: 2, ingredients: [{ name: 'lentejas', quantity: 160, unit: 'g' }, { name: 'cebolla', quantity: 1, unit: 'ud' }, { name: 'zanahoria', quantity: 2, unit: 'ud' }],
    steps: ['Pica la cebolla.', 'Añade la zanahoria.', 'Cuece todo 30 minutos.'] } });
  assert.equal(edited.proposal.applied, false);
  await agent('set_menu_day', { day: 3, recipe_id: recipe.id, servings: 2 });
  await agent('shopping_import_text', { text: 'Zanahoria 500 g\nPapel de horno' });
  assert.equal((await agent('get_recipe', { recipe_id: recipe.id })).servings, 2, 'the agent sees its own changes');
  assert.equal(file(), before, 'nothing is written before the person decides');
  await agent('proposal_ready', { proposal: opened.id, summary: 'Media receta, el miércoles' });

  const places = byPlace(await http(`/api/family/proposals/${opened.id}`));
  assert.equal(places['recipe description'], undefined, 'what the edit does not name stays as it was');
  assert.deepEqual([places['recipe ingredients/lentil/amount'].before, places['recipe ingredients/lentil/amount'].after], ['320 g', '160 g']);
  assert.equal(places['shopping items/line_papel_de_horno'].after.name, 'Papel de horno');
  const meal = Object.values(places).find((c) => c.path.endsWith('/meal'));
  assert.equal(meal.after, 'Lentejas de prueba');
  const steps = Object.values(places).filter((c) => c.path.startsWith('steps/'));
  const keep = [places['recipe servings'], places['recipe ingredients/lentil/amount'], meal, places['shopping items/line_papel_de_horno'], ...steps].map((c) => c.id);
  const done = await http(`/api/family/proposals/${opened.id}/decide`, { keep, discard: [places['recipe ingredients/carrot'].id, places['shopping items/carrot'].id] });
  assert.deepEqual([done.failed, done.stale], [[], []]);
  const now = await callTool('get_recipe', { recipe_id: recipe.id });
  assert.deepEqual([now.servings, now.ingredients.map((i) => [i.ingredientId, i.quantity])], [2, [['lentil', 160], ['onion', 1]]]);
  assert.deepEqual(now.steps.map((s) => s.text), ['Pica la cebolla.', 'Añade la zanahoria.', 'Cuece todo 30 minutos.']);
  assert.equal((await callTool('kitchen_state')).menu.days[2].recipeId, recipe.id);
  assert.deepEqual((await callTool('shopping_list')).sections.flatMap((s) => s.items.map((i) => i.name)), ['Papel de horno']);

  await http(`/api/family/proposals/${opened.id}/undo`, { changes: [meal.id] });
  assert.notEqual((await callTool('kitchen_state')).menu.days[2].recipeId, recipe.id);
  assert.equal((await callTool('get_recipe', { recipe_id: recipe.id })).servings, 2);
});

test('a change of the pantry waits, and one the person made meanwhile is not overwritten', async (t) => {
  const { http, agent } = await kitchen(t);
  await callTool('pantry_set', { ingredient: 'salmón', place: 'nevera', qty: 400, unit: 'g' });
  const { items: [salmon] } = await callTool('pantry_list');
  const { id } = await agent('proposal_open', { uri: `hoard://cookhoard/pantry-item/${salmon.id}`, request: 'Congela el salmón' });
  await agent('pantry_set', { ingredient: salmon.id, place: 'congelador', qty: 380 });
  const places = byPlace(await http(`/api/family/proposals/${id}`));
  await callTool('pantry_set', { ingredient: salmon.id, qty: 200 });
  const done = await http(`/api/family/proposals/${id}/decide`, { keep: Object.values(places).map((c) => c.id) });
  assert.equal(done.stale.length, 1, JSON.stringify(done));
  assert.deepEqual(done.failed, []);
  const { items: [now] } = await callTool('pantry_list');
  assert.deepEqual([now.location, now.qty], ['congelador', 200]);
});

test('an ingredient written as a whole line keeps its amount, in the recipe and in a proposal', async (t) => {
  const { http, agent } = await kitchen(t);
  const { recipe } = await callTool('save_recipe', { title: 'Bizcocho de prueba', servings: 8, ingredients: ['250 g de harina', '3 huevos', 'sal al gusto', 'media cebolla'], steps: ['Mezclar.', 'Hornear 35 minutos.'] });
  assert.deepEqual(recipe.ingredients.map((i) => [i.name, i.quantity ?? null, i.unit ?? null]), [['Harina', 250, 'g'], ['Huevo', 3, null], ['Sal', null, null], ['Cebolla', 0.5, null]]);
  const { id } = await agent('proposal_open', { uri: `hoard://cookhoard/recipe/${recipe.id}`, request: 'Menos harina' });
  await agent('update_recipe', { recipe_id: recipe.id, changes: { ingredients: ['180 g de harina', '4 huevos', 'sal al gusto', 'media cebolla'] } });
  const { changes } = await http(`/api/family/proposals/${id}`);
  assert.deepEqual(changes.map((c) => [c.before, c.after]), [['250 g', '180 g'], ['3', '4']]);
  await http(`/api/family/proposals/${id}/decide`, { keep: 'all' });
  const amounts = async () => (await callTool('get_recipe', { recipe_id: recipe.id })).ingredients.slice(0, 2).map((i) => [i.quantity, i.unit ?? null, i.note]);
  assert.deepEqual(await amounts(), [[180, 'g', 'Harina'], [4, null, 'Huevo']]);
  await http(`/api/family/proposals/${id}/undo`, { changes: 'all' });
  assert.deepEqual(await amounts(), [[250, 'g', 'Harina'], [3, null, 'Huevo']]);
});
