import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createApp } from '../app.mjs';
import { checkTools, readDeclaration } from '../hoard-commons/materials.js';
import { callTool, toolCatalog } from '../tools/index.mjs';
import { fixedClock, scratch } from './helpers.mjs';

async function kitchen(t) {
  const fixture = scratch();
  fixedClock();
  const { app } = createApp({ dataDir: fixture.dir, serveStatic: false });
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  t.after(() => { server.close(); fixture.done(); });
  const base = `http://127.0.0.1:${server.address().port}`;
  return { dir: fixture.dir, base, get: async (path) => { const res = await fetch(base + path); return { status: res.status, body: await res.json() }; } };
}
const uriPath = (route, uri, extra = '') => `/api/family/${route}?uri=${encodeURIComponent(uri)}${extra}`;

test('the declared materials name real tools and arguments', () => {
  const declaration = readDeclaration(JSON.parse(fs.readFileSync(new URL('../../faustus-plugin.json', import.meta.url), 'utf8')));
  assert.deepEqual(declaration.errors, []);
  assert.deepEqual(checkTools(declaration, toolCatalog()), []);
});

test('a recipe leaves as JSON-LD and comes back as the same recipe', async (t) => {
  const { get } = await kitchen(t);
  const { recipe, uri } = await callTool('save_recipe', { title: 'Arroz de prueba', servings: 4, prepMin: 5, cookMin: 20, ingredients: [{ name: 'arroz', quantity: 300, unit: 'g' }], steps: ['Cuece el arroz.'] });
  assert.equal(uri, `hoard://cookhoard/recipe/${recipe.id}`);
  const { body } = await get(uriPath('material', uri, '&type=recipe/json'));
  const back = await callTool('import_recipe_jsonld', { json_ld: JSON.stringify(body.json) });
  assert.deepEqual([back.recipe.title, back.recipe.servings, back.recipe.prepMin, back.recipe.cookMin], ['Arroz de prueba', 4, 5, 20]);
  assert.deepEqual(back.recipe.ingredients.map(({ ingredientId, quantity, unit }) => [ingredientId, quantity, unit]), [['arroz', 300, 'g']]);
  const preview = await get(uriPath('things/preview', uri));
  assert.match(preview.body.blocks[0].text, /300 g Arroz/);
});

test('a recipe says which page it came from, and one of your own does not', async (t) => {
  const { get } = await kitchen(t);
  const page = 'https://example.org/arroz';
  const { uri } = await callTool('import_recipe_jsonld', { json_ld: JSON.stringify({ '@type': 'Recipe', url: page, name: 'Arroz de la página', recipeIngredient: ['300 g de arroz'], recipeInstructions: ['Cuece el arroz.'] }) });
  const own = await callTool('save_recipe', { title: 'Arroz de casa', servings: 2, ingredients: [{ name: 'arroz', quantity: 100, unit: 'g' }], steps: ['Cuece el arroz.'] });
  const { things } = (await get('/api/family/things?kind=recipe')).body;
  assert.equal(things.find((x) => x.uri === uri).web, page);
  assert.equal(things.find((x) => x.uri === own.uri).web, undefined);
});

test('a menu keeps its revision until a meal changes, and any day of the week opens it', async (t) => {
  const { get } = await kitchen(t);
  await callTool('plan_week');
  const list = async () => (await get('/api/family/things?kind=menu-day')).body.things;
  const [first] = await list();
  assert.equal((await list())[0].revision, first.revision);
  await callTool('change_menu_day', { day: 2 });
  const [second] = await list();
  assert.notEqual(second.revision, first.revision);
  const calendar = await get(uriPath('material', second.uri, '&type=deadline/ics'));
  assert.equal(calendar.body.text.match(/BEGIN:VEVENT/g).length, 7);
});

test('a pasted list keeps quantities written after the name and the names of household items', async (t) => {
  await kitchen(t);
  const { list } = await callTool('shopping_import_text', { text: 'Calabaza 800 g\nPapel de horno\nDetergente 1 ud\nAnchoas' });
  assert.equal(list.uri, 'hoard://cookhoard/shopping/current');
  const rows = (await callTool('shopping_list')).sections.flatMap((s) => s.items.map((i) => [i.name, i.qty, i.unit, s.id]));
  assert.deepEqual(rows.toSorted(), [['Anchoas', null, null, 'despensa'], ['Calabaza', 800, 'g', 'frutas_verduras'], ['Detergente', 1, 'ud', 'limpieza_hogar'], ['Papel de horno', null, null, 'limpieza_hogar']].toSorted());
});

test('an uploaded photo is kept only while it is read', async (t) => {
  const { base, dir } = await kitchen(t);
  const sent = await fetch(`${base}/api/uploads`, { method: 'POST', headers: { 'content-type': 'image/jpeg' }, body: Buffer.from([1, 2, 3]) });
  const { path } = await sent.json();
  assert.equal(fs.readFileSync(path).length, 3);
  assert.ok(path.startsWith(dir));
  const bad = await fetch(`${base}/api/uploads`, { method: 'POST', headers: { 'content-type': 'application/zip' }, body: 'x' });
  assert.equal(bad.status, 415);
});
