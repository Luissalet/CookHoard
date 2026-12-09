import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../app.mjs';
import { callTool } from '../tools/index.mjs';
import { fakeHub, scratch } from './helpers.mjs';

test('publication and lookup use the same recipe address and only send searchable recipe fields', async (t) => {
  const fixture = scratch();
  t.after(() => fixture.done());
  createApp({ dataDir: fixture.dir, serveStatic: false });
  let published;
  const hub = fakeHub({ calls: {
    'mopple.mopple_remember': ({ item }) => { published = item; return { ok: true, item }; },
    'mopple.mopple_get': ({ uris }) => ({ items: published && uris.includes(published.uri) ? [published] : [] }),
  } });
  const { recipe } = await callTool('save_recipe', { title: 'Test pudding', description: 'Kitchen note',
    steps: ['Stir for five minutes'], ingredients: ['arroz'] });
  const query = { recipe_id: recipe.id };
  assert.equal((await callTool('recipe_memory_status', query)).status, 'missing');

  const result = await callTool('recipe_publish', query);
  assert.deepEqual(result, { uri: `hoard://cookhoard/recipe/${recipe.id}`, status: 'published' });
  assert.deepEqual(published, { kind: 'recipe', scope: { sphere: 'personal' }, text: 'Arroz', title: 'Test pudding', uri: result.uri });
  assert.equal((await callTool('recipe_memory_status', query)).status, 'published');

  await callTool('recipe_publish', query);
  const writes = hub.log.calls.filter(({ tool }) => tool === 'mopple_remember');
  assert.equal(writes.length, 2);
  assert.ok(writes[0].args.idempotency_key);
  assert.equal(writes[0].args.idempotency_key, writes[1].args.idempotency_key);

  await callTool('update_recipe', { ...query, changes: { title: 'Updated pudding' } });
  await callTool('recipe_publish', query);
  await callTool('update_recipe', { ...query, changes: { title: 'Test pudding' } });
  await callTool('recipe_publish', query);
  const last = hub.log.calls.filter(({ tool }) => tool === 'mopple_remember').at(-1);
  assert.equal(last.args.item.title, 'Test pudding');
  assert.notEqual(last.args.idempotency_key, writes[0].args.idempotency_key);
});
