import test from 'node:test';
import assert from 'node:assert/strict';
import { callTool } from '../tools/index.mjs';
import { fakeHub, scratch } from './helpers.mjs';

test('a saved family link opens as an editable draft with the original web source', async (t) => {
  const fixture = scratch();
  t.after(() => fixture.done());
  const hub = fakeHub({ calls: {
    'links.read_link': ({ offset }) => offset === 0
      ? { title: 'Test rice', url: 'https://example.test/recipe', text: 'Ingredientes:\n- 200 g de arroz\n', has_more: true }
      : { text: 'Preparación:\n1. Cuece el arroz en una olla grande.', has_more: false },
  } });
  const result = await callTool('import_recipe_family_link', { uri: 'hoard://links/link/sample', use_model: false });
  assert.equal(result.status, 'draft');
  assert.equal(result.draft.url, 'https://example.test/recipe');
  assert.equal(result.draft.ingredients[0].quantity, 200);
  assert.match(result.draft.steps[0].text, /Cuece/);
  assert.deepEqual(hub.log.calls.filter(({ tool }) => tool === 'read_link').map(({ args }) => [args.id, args.offset]), [['sample', 0], ['sample', 20_000]]);
  assert.equal((await callTool('find_recipes', { query: 'Test rice' })).total, 0);
});

test('export sends a recipe to the document archive and returns the stored document address', async (t) => {
  const fixture = scratch();
  t.after(() => fixture.done());
  const hub = fakeHub({ calls: {
    'kafka.doc_add_text': () => ({ created: 0, documents: [], duplicate_of: 'sample-document' }),
  } });
  const { recipe } = await callTool('save_recipe', { title: 'Test soup', steps: ['Bring to a simmer.'],
    ingredients: [{ name: 'arroz', quantity: 200, unit: 'g' }] });
  const result = await callTool('recipe_export_document', { recipe_id: recipe.id });
  assert.deepEqual(result, { status: 'filed', uri: 'hoard://kafka/document/sample-document' });
  const request = hub.log.calls.find(({ tool }) => tool === 'doc_add_text').args;
  assert.equal(request.title, 'Test soup');
  assert.equal(request.kind, 'other');
  assert.ok(request.text.includes(`hoard://cookhoard/recipe/${recipe.id}`));
  assert.match(request.text, /200 g Arroz/);
  assert.match(request.text, /Bring to a simmer/);
});

test('importing an archive page keeps its address on the draft and the saved recipe', async (t) => {
  const fixture = scratch();
  t.after(() => fixture.done());
  const hub = fakeHub({ calls: {
    'kafka.doc_get': () => ({ document: { title: 'Test recipe page' }, pages: [
      { page: 2, text: 'Ingredientes:\n- 300 g de patata\nPreparación:\n1. Cuece la patata en agua caliente.' },
    ] }),
  } });
  const source = 'hoard://kafka/document/sample#page:2';
  const imported = await callTool('import_recipe_family_document', { uri: source, use_model: false });
  assert.equal(imported.status, 'draft');
  assert.equal(imported.uri, `hoard://cookhoard/recipe-draft/${imported.draft.id}`);
  assert.equal(imported.draft.url, source);
  assert.equal(imported.draft.ingredients[0].quantity, 300);
  const request = hub.log.calls.find(({ tool }) => tool === 'doc_get');
  assert.deepEqual(request.args, { doc: 'sample', include_text: true, pages: [2] });
  const accepted = await callTool('recipe_draft_accept', { draft_id: imported.draft.id });
  assert.equal((await callTool('get_recipe', { recipe_id: accepted.recipe.id })).source.url, source);
});

test('archiving shopping sends the requested quantities and a link back to the current list', async (t) => {
  const fixture = scratch();
  t.after(() => fixture.done());
  const hub = fakeHub({ calls: {
    'kafka.doc_add_text': () => ({ created: 1, documents: [{ id: 'shopping-fixture' }] }),
  } });
  await callTool('add_kitchen_item', { name: 'arroz', qty: 1, unit: 'kg' });
  const result = await callTool('shopping_archive_document');
  assert.deepEqual(result, { status: 'filed', uri: 'hoard://kafka/document/shopping-fixture', source_uri: 'hoard://cookhoard/shopping/current' });
  const { args } = hub.log.calls.find(({ tool }) => tool === 'doc_add_text');
  assert.match(args.text, /arroz[^\n]*1 kg/i);
  assert.match(args.text, /hoard:\/\/cookhoard\/shopping\/current/);
  assert.equal((await callTool('shopping_list')).count, 1);
});

test('a saved checklist can be found and added from its exact archive page without changing stock', async (t) => {
  const fixture = scratch();
  t.after(() => fixture.done());
  const hub = fakeHub({ calls: {
    'kafka.docs_list': () => ({ documents: [{ id: 'list-fixture', title: 'Test shopping list' }] }),
    'kafka.doc_get': () => ({ document: { title: 'Test shopping list' }, pages: [
      { page: 2, text: 'Test shopping list\n\n- [ ] Arroz · 300 g\n- [x] Patata' },
    ] }),
  } });
  const { documents } = await callTool('shopping_archive_search', { query: 'shopping' });
  assert.equal(documents[0].uri, 'hoard://kafka/document/list-fixture');
  await callTool('pantry_set', { ingredient: 'arroz', qty: 100, unit: 'g' });
  const args = { uri: `${documents[0].uri}#page:2` };
  const imported = await callTool('shopping_import_document', args);
  assert.equal(imported.source_uri, 'hoard://kafka/document/list-fixture#page%3A2');
  assert.deepEqual(hub.log.calls.find(({ tool }) => tool === 'doc_get').args.pages, [2]);
  assert.deepEqual(await callTool('shopping_import_document', args), imported);
  const list = await callTool('shopping_list');
  assert.equal(list.count, 1);
  assert.equal(list.sections[0].items[0].qty, 300);
  assert.equal((await callTool('pantry_list')).items[0].qty, 100);
});
