import test from 'node:test';
import assert from 'node:assert/strict';
import { callTool } from '../tools/index.mjs';
import { scratch, fixedClock } from './helpers.mjs';

test('lines sent by another app return their address, keep the source and never duplicate', async (t) => {
  const fixture = scratch();
  t.after(() => fixture.done());
  fixedClock();
  const source = { uri: 'hoard://homehoard/item/fixture-1', title: 'Fixture tape' };
  const first = await callTool('shopping_add_lines', { items: [{ name: 'Fixture tape', qty: 2, unit: 'unit', source }, { name: 'arroz', qty: 1, unit: 'kg' }] });
  const again = await callTool('shopping_add_lines', { items: [{ name: 'Fixture tape', qty: 1, unit: 'unit', source }] });
  assert.deepEqual(first.lines.map((line) => line.ref.locator), ['item:line_fixture_tape', 'item:arroz']);
  assert.equal(again.lines[0].ref.locator, 'item:line_fixture_tape');
  const list = await callTool('shopping_list');
  const tape = list.sections.flatMap((section) => section.items).find((item) => item.ingredient_id === 'line_fixture_tape');
  assert.equal(list.count, 2);
  assert.deepEqual([tape.name, tape.qty, tape.unit, tape.sources], ['Fixture tape', 2, 'ud', [source]]);
  assert.equal((await callTool('ingredients_search', { query: 'fixture tape' })).candidates.length, 0);
});
