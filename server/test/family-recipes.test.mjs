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
