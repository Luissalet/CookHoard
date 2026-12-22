import test from 'node:test';
import assert from 'node:assert/strict';
import { callTool } from '../tools/index.mjs';
import { createApp } from '../app.mjs';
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
  assert.deepEqual(preview.meals.map(({ recipe_id, servings }) => [recipe_id, servings]), [[rice.recipe.id, 4]]);
  assert.equal(preview.rows.length, 1);
  assert.deepEqual([preview.rows[0].required, preview.rows[0].missing, preview.rows[0].unit], [400, 300, 'g']);
  assert.match(preview.text, /300 g/);
  assert.equal((await callTool('shopping_list')).count, 0);
  assert.equal((await callTool('pantry_list')).items[0].qty, 0.1);
});

test('a pasted shopping checklist preserves stock and can be added twice without duplicates', async (t) => {
  const fixture = scratch();
  t.after(() => fixture.done());
  fixedClock();
  fakeHub();
  await callTool('pantry_set', { ingredient: 'arroz', qty: 0.1, unit: 'kg' });
  await callTool('pantry_set', { ingredient: 'leche', qty: 2, unit: 'L' });
  const text = '### Despensa\n- [ ] Arroz · 300 g\n- [ ] leche\n- [x] cebolla\n- [ ] 2 kg de patata';
  const first = await callTool('shopping_import_text', { text });
  assert.equal(first.added.length, 3);
  assert.deepEqual(await callTool('shopping_import_text', { text }), first);
  const rows = (await callTool('shopping_list')).sections.flatMap((section) => section.items);
  assert.deepEqual(rows.find(({ name }) => name === 'Arroz').qty, 300);
  assert.equal(rows.find(({ name }) => name === 'Leche').qty, null);
  assert.equal(rows.find(({ name }) => name === 'Patata').qty, 2);
  assert.equal((await callTool('pantry_list')).items.find(({ name }) => name === 'Arroz').qty, 0.1);
  await callTool('shopping_mark_bought', { items: [{ ingredient: 'leche' }] });
  assert.equal((await callTool('pantry_list')).items.find(({ name }) => name === 'Leche').qty, 3);
  assert.equal((await callTool('shopping_list')).count, 2);
});

test('planned quantities can be added, removed and bought without clearing existing stock', async (t) => {
  const fixture = scratch();
  t.after(() => fixture.done());
  fixedClock();
  fakeHub();
  const { recipe } = await callTool('save_recipe', { title: 'Test rice restock', servings: 2, steps: ['Cook'],
    ingredients: [{ name: 'arroz', quantity: 400, unit: 'g' }, { name: 'cebolla', quantity: 2, unit: 'ud' }] });
  await callTool('pantry_set', { ingredient: 'arroz', qty: 0.1, unit: 'kg' });
  await callTool('plan_week');
  await callTool('set_menu_day', { day: 1, recipe_id: recipe.id });

  const shoppingRows = async () => (await callTool('shopping_list')).sections.flatMap((section) => section.items);
  const riceStock = async () => (await callTool('pantry_list')).items.find((item) => item.id === rice.ingredient_id);
  const first = await callTool('menu_shopping_add', { days: [1] });
  assert.equal(first.added.length, 2);
  assert.deepEqual(await callTool('menu_shopping_add', { days: [1] }), first);
  const rows = await shoppingRows();
  const rice = rows.find((item) => item.restock);
  assert.deepEqual([rice.qty, rice.unit], [300, 'g']);
  assert.equal((await riceStock()).qty, 0.1);
  await callTool('shopping_remove', { ingredient_id: rice.ingredient_id });
  assert.equal((await shoppingRows()).length, 1);
  assert.equal((await riceStock()).qty, 0.1);

  await callTool('menu_shopping_add', { days: [1] });
  await callTool('shopping_mark_bought', { items: [{ ingredient: rice.ingredient_id, qty: 100, unit: 'g' }] });
  assert.equal((await shoppingRows()).find((item) => item.restock).qty, 200);
  assert.equal((await riceStock()).qty, 0.2);
  await callTool('shopping_mark_bought', { items: [{ ingredient: rice.ingredient_id }] });
  assert.equal((await shoppingRows()).some((item) => item.restock), false);
  assert.equal((await riceStock()).qty, 0.4);
});

test('shopping from one recipe scales the deficit and keeps unknown quantities visible', async (t) => {
  const fixture = scratch();
  t.after(() => fixture.done());
  fixedClock();
  fakeHub();
  const { recipe } = await callTool('save_recipe', { title: 'Test family dinner', servings: 2, steps: ['Cook'],
    ingredients: [{ name: 'arroz', quantity: 200, unit: 'g' }, { name: 'cebolla' },
      { name: 'manzana', quantity: 1, unit: 'ud', optional: true }] });
  await callTool('pantry_set', { ingredient: 'arroz', qty: 0.1, unit: 'kg' });

  const args = { recipe_id: recipe.id, servings: 4 };
  const result = await callTool('recipe_shopping_add', args);
  assert.equal(result.added.length, 2);
  assert.deepEqual(result.needs_check, ['Cebolla']);
  await callTool('recipe_shopping_add', args);
  const items = (await callTool('shopping_list')).sections.flatMap((section) => section.items);
  assert.equal(items.length, 2);
  const rice = items.find((item) => item.restock);
  assert.deepEqual([rice.qty, rice.unit, rice.from_recipes], [300, 'g', 1]);
  assert.equal(items.find(({ name }) => name === 'Cebolla').qty, null);
  assert.equal((await callTool('pantry_list')).items[0].qty, 0.1);
});

test('placing a recipe from its detail creates an empty week and preserves the other planned days', async (t) => {
  const fixture = scratch();
  t.after(() => fixture.done());
  fixedClock();
  fakeHub();
  const { recipe } = await callTool('save_recipe', { title: 'Test dish from detail', servings: 2, steps: ['Cook'],
    ingredients: [{ name: 'arroz', quantity: 200, unit: 'g' }] });
  await callTool('pantry_set', { ingredient: 'arroz', qty: 1, unit: 'kg' });
  const result = await callTool('set_menu_day', { day: 4, recipe_id: recipe.id, servings: 4, plan_if_missing: true });
  assert.equal(result.menu.days.length, 7);
  assert.equal(result.menu.days[3].recipeId, recipe.id);
  assert.equal(result.menu.days[3].servings, 4);
  assert.equal(result.menu.days.filter(({ recipeId }) => recipeId === recipe.id).length, 1);
  const again = await callTool('set_menu_day', { day: 4, recipe_id: recipe.id, servings: 3, plan_if_missing: true });
  assert.deepEqual(again.menu.days.filter((_, index) => index !== 3), result.menu.days.filter((_, index) => index !== 3));
  assert.equal(again.menu.days[3].servings, 3);
});

test('copying a menu keeps servings and the meals already pinned in the destination week', async (t) => {
  const fixture = scratch();
  t.after(() => fixture.done());
  fixedClock();
  fakeHub();
  const { recipe } = await callTool('save_recipe', { title: 'Repeatable stew', servings: 2, ingredients: ['arroz'], steps: ['Cook.'] });
  const source = await callTool('set_menu_day', { day: 4, recipe_id: recipe.id, servings: 4, plan_if_missing: true });
  const target = await callTool('plan_week', { week: 'next' });
  await callTool('set_menu_day_pinned', { week: 'next', day: 5, pinned: true });

  const args = { source_date: '2026-09-10' };
  const copied = await callTool('copy_menu_week', args);
  assert.equal(copied.week, '2026-09-14');
  assert.deepEqual(copied.copied_days, [1, 2, 3, 4, 6, 7]);
  assert.deepEqual(copied.menu.days[3], source.menu.days[3]);
  assert.deepEqual(copied.menu.days[4], { ...target.menu.days[4], pinned: true });
  assert.equal(copied.menu.source_uri, 'hoard://cookhoard/menu-day/2026-09-07');
  assert.deepEqual(await callTool('copy_menu_week', args), copied);
});

test('replanning keeps pinned recipes and their servings only in the selected week', async (t) => {
  const fixture = scratch();
  t.after(() => fixture.done());
  fixedClock();
  fakeHub();
  const { recipe } = await callTool('save_recipe', { title: 'Pinned stew', servings: 2, ingredients: ['arroz'], steps: ['Cook.'] });
  const entry = { week: 'next', day: 4 };
  const initial = await callTool('set_menu_day', { ...entry, recipe_id: recipe.id, servings: 4, plan_if_missing: true });
  await callTool('set_menu_day_pinned', { ...entry, pinned: true });
  await callTool('plan_week');
  const replanned = await callTool('plan_week', { week: 'next' });
  assert.deepEqual(replanned.menu.days[3], { ...initial.menu.days[3], pinned: true });
  assert.equal(replanned.menu.days.filter(({ recipeId }) => recipeId === recipe.id).length, 1);
  assert.ok(!(await callTool('kitchen_state')).menu.days.some(({ pinned }) => pinned));
  await callTool('set_menu_day_pinned', { ...entry, pinned: false });
  assert.equal((await callTool('plan_week', { week: 'next' })).menu.days[3].servings, undefined);
});

test('swapping menu days moves both servings and pins and changes the selected day shopping', async (t) => {
  const fixture = scratch();
  t.after(() => fixture.done());
  fixedClock();
  fakeHub();
  const rice = await callTool('save_recipe', { title: 'Rice', servings: 2, steps: ['Cook'],
    ingredients: [{ name: 'arroz', quantity: 150, unit: 'g' }] });
  const soup = await callTool('save_recipe', { title: 'Soup', servings: 2, steps: ['Cook'],
    ingredients: [{ name: 'patata', quantity: 200, unit: 'g' }] });
  await callTool('set_menu_day', { day: 4, recipe_id: rice.recipe.id, servings: 4, plan_if_missing: true });
  await callTool('set_menu_day', { day: 5, recipe_id: soup.recipe.id, servings: 6 });
  const before = await callTool('set_menu_day_pinned', { day: 4, pinned: true });

  const moved = await callTool('swap_menu_days', { from_day: 4, to_day: 5 });
  assert.equal(moved.day_date, '2026-09-11');
  assert.deepEqual(moved.menu.days.slice(3, 5), [
    { ...before.menu.days[4], label: 'D4' }, { ...before.menu.days[3], label: 'D5' },
  ]);
  assert.equal((await callTool('menu_shopping_preview', { days: [5] })).rows[0].required, 300);
});

test('editing menu servings keeps the same meal and updates its shopping and cost', async (t) => {
  const fixture = scratch();
  t.after(() => fixture.done());
  fixedClock();
  fakeHub();
  const { recipe } = await callTool('save_recipe', { title: 'Portion test', servings: 2, steps: ['Cook'],
    ingredients: [{ name: 'arroz', quantity: 200, unit: 'g' }] });
  await callTool('price_add', { ingredient: 'arroz', unit_price: 2, price_unit: 'kg', store: 'Fixture shop' });
  const entry = { week: 'next', day: 4 };
  await callTool('set_menu_day', { ...entry, recipe_id: recipe.id, plan_if_missing: true });
  const pinned = await callTool('set_menu_day_pinned', { ...entry, pinned: true });

  const updated = await callTool('set_menu_day_servings', { ...entry, servings: 6 });
  const plans = pinned.menu.days.map((meal, index) => index === 3 ? { ...meal, servings: 6 } : meal);
  assert.deepEqual(updated.menu.days, plans);
  const { rows } = await callTool('menu_shopping_preview', { week: 'next', days: [4] });
  assert.equal(rows[0].required, 600);
  const { days } = await callTool('menu_cost', { week: 'next' });
  assert.equal(days[3].cost.total, 1.2);
});

test('the next weekly menu has its own quantities and becomes current on Monday', async (t) => {
  const fixture = scratch();
  t.after(() => fixture.done());
  fixedClock();
  fakeHub();
  const { recipe } = await callTool('save_recipe', { title: 'Test dish for next week', servings: 2, steps: ['Cook'],
    ingredients: [{ name: 'arroz', quantity: 200, unit: 'g' }] });
  const current = await callTool('set_menu_day', { day: 4, recipe_id: recipe.id, servings: 2, plan_if_missing: true });
  const upcoming = await callTool('set_menu_day', { week: 'next', day: 4, recipe_id: recipe.id, servings: 4, plan_if_missing: true });

  assert.equal((await callTool('kitchen_state')).menu.days[3].servings, current.menu.days[3].servings);
  assert.equal((await callTool('menu_shopping_preview', { week: 'next', days: [4] })).rows[0].required, 400);
  assert.equal((await callTool('menu_cost', { week: 'next' })).week, '2026-09-14');

  fixedClock('2026-09-14T10:00:00');
  await callTool('plan_week', { week: 'next' });
  assert.deepEqual((await callTool('kitchen_state')).menu, upcoming.menu);
});

test('a weekly menu archive keeps exact day links and restores the copied servings after the week passes', async (t) => {
  const fixture = scratch();
  t.after(() => fixture.done());
  fixedClock();
  let archived = 0;
  const hub = fakeHub({ calls: {
    'kafka.doc_add_text': () => ({ created: 1, documents: [{ id: `menu-snapshot-${++archived}` }] }),
  } });
  const { recipe } = await callTool('save_recipe', { title: 'Archived stew', servings: 2, ingredients: ['arroz'], steps: ['Cook.'] });
  const entry = { day: 4, recipe_id: recipe.id, plan_if_missing: true };
  await callTool('set_menu_day', { ...entry, servings: 4 });
  const first = await callTool('menu_archive_document');
  assert.deepEqual(await callTool('menu_archive_document'), first);
  const { args } = hub.log.calls.find(({ tool }) => tool === 'doc_add_text');
  assert.ok(args.text.includes('2026-09-10 · Archived stew · 4 raciones'));
  assert.ok(args.text.includes('hoard://cookhoard/menu-day/2026-09-10'));
  assert.ok(args.text.includes(`hoard://cookhoard/recipe/${recipe.id}`));

  await callTool('set_menu_day', { ...entry, servings: 6 });
  const live = await callTool('kitchen_state', { day_date: '2026-09-10' });
  assert.equal(live.menu_archive.current, false);
  assert.equal(live.menu.days[3].servings, 6);
  fixedClock('2026-09-21T10:00:00');
  const past = await callTool('kitchen_state', { day_date: '2026-09-10' });
  assert.equal(past.menu_selection, null);
  assert.equal(past.menu_day, 4);
  assert.deepEqual(past.menu_archive, { uri: first.uri, current: true });
  assert.equal(past.menu.days[3].servings, 4);
  assert.equal(archived, 1);
});

test('importing a family menu restores the portions from a document and keeps its source address', async (t) => {
  const fixture = scratch();
  t.after(() => fixture.done());
  fixedClock();
  let archived;
  const hub = fakeHub({ calls: {
    'kafka.doc_add_text': (args) => { archived = args; return { created: 1, documents: [{ id: 'menu-snapshot' }] }; },
    'kafka.docs_list': () => ({ documents: [{ id: 'menu-snapshot', title: archived.title }] }),
    'kafka.doc_get': () => ({ document: { title: archived.title }, pages: [{ page: 2, text: archived.text }] }),
  } });
  const { recipe } = await callTool('save_recipe', { title: 'Family archive stew', servings: 2, ingredients: ['arroz'], steps: ['Cook.'] });
  const chosen = { day: 4, recipe_id: recipe.id, plan_if_missing: true };
  await callTool('set_menu_day', { ...chosen, servings: 4 });
  const document = await callTool('menu_archive_document');
  await callTool('set_menu_day', { ...chosen, servings: 6 });

  const search = await callTool('menu_archive_search');
  assert.deepEqual(search.documents.map(({ uri }) => uri), [document.uri]);
  const input = { week: 'next', uri: `${document.uri}#page:2` };
  const imported = await callTool('menu_archive_import_document', input);
  assert.equal(imported.menu.days[3].recipeId, recipe.id);
  assert.equal(imported.menu.days[3].servings, 4);
  assert.equal(imported.menu.source_uri, `${document.uri}#page%3A2`);
  assert.deepEqual(await callTool('menu_archive_import_document', input), imported);
  assert.deepEqual(hub.log.calls.filter(({ tool }) => tool === 'doc_get').at(-1).args.pages, [2]);
});

test('upcoming meals appear in the family calendar and resolve by date when the week changes', async (t) => {
  const fixture = scratch();
  t.after(() => fixture.done());
  fixedClock();
  fakeHub();
  const { recipe } = await callTool('save_recipe', { title: 'Calendar stew', servings: 2, ingredients: ['arroz'], steps: ['Cook.'] });
  await callTool('set_menu_day', { week: 'next', day: 4, recipe_id: recipe.id, servings: 4, plan_if_missing: true });
  const made = createApp({ serveStatic: false });
  const server = made.app.listen(0, 'localhost');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  if (!server.listening) await new Promise((resolve) => server.once('listening', resolve));
  const agenda = `http://localhost:${server.address().port}/api/family/agenda?from=2026-09-17&to=2026-09-17`;
  const response = async () => (await fetch(agenda)).json();
  assert.deepEqual((await response()).items, []);

  await callTool('settings_set', { settings: { agendaMenu: true } });
  const [event] = (await response()).items;
  assert.deepEqual([event.title, event.start, event.all_day, event.url],
    [recipe.title, '2026-09-17', true, 'hoard://cookhoard/menu-day/2026-09-17']);
  const change = async (body, headers = { Authorization: `Bearer ${made.token}` }) => {
    const reply = await fetch(agenda.replace(/\?.*/, '/change'), { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
    return { status: reply.status, ...(await reply.json()) };
  };
  assert.deepEqual([event.kind, event.can, event.busy], ['meal', ['move'], false]);
  assert.equal((await change({ id: event.id, action: 'move', start: '2026-09-15' }, {})).status, 401);
  const moved = await change({ id: event.id, action: 'move', start: '2026-09-15' });
  assert.equal(moved.id, 'cookhoard:menu:2026-09-15');
  assert.equal((await callTool('kitchen_state', { day_date: '2026-09-15' })).menu.days[1].title, recipe.title);
  assert.equal((await change({ id: moved.id, action: 'move', start: '2026-09-30' })).code, 'fixed');
  await change(moved.undo);
  assert.equal((await response()).items[0].title, recipe.title);
  const date = '2026-09-17';
  assert.equal((await callTool('kitchen_state', { day_date: date })).menu_selection, 'next');
  fixedClock('2026-09-14T10:00:00');
  const view = await callTool('kitchen_state', { day_date: date });
  assert.equal(view.menu_selection, 'current');
  assert.equal(view.menu.days[view.menu_day - 1].servings, 4);
  await callTool('settings_set', { settings: { agendaMenu: false } });
  assert.deepEqual((await response()).items, []);
});
