import test from 'node:test';
import assert from 'node:assert/strict';
import { provider } from '../hoard-commons/milestones.js';
import { kitchenMilestones } from '../milestones.mjs';

test('what was cooked, each dish once a month, and money only when asked', async () => {
  const recipe = (id, title, createdAt) => ({ id, title, createdAt, ingredients: [], steps: [] });
  const make = (id, recipeId, createdAt, more = {}) => ({ id, recipeId, authorId: 'local', createdAt, ...more });
  const state = { recipes: [recipe('pan', 'Pan de masa madre', '2025-12-30T10:00:00Z'), recipe('flan', 'Flan', '2026-05-02T10:00:00Z')],
    makes: [make('1', 'pan', '2026-01-11T12:00:00Z', { notes: 'Salió plano' }), make('2', 'pan', '2026-01-18T12:00:00Z'), make('3', 'pan', '2026-02-01T12:00:00Z'), make('4', 'borrada', '2026-02-01T12:00:00Z')],
    tickets: [{ id: 't', store: 'Mercado', date: '2026-01-10', lines: [] }] };
  const kitchen = provider({ app: 'cookhoard', milestones: (q) => kitchenMilestones(q, state) });
  const [status, body] = await kitchen.answer({ from: '2026-01-01', to: '2026-12-31' });
  assert.equal(status, 200);
  assert.deepEqual(body.milestones.map((m) => [m.what, m.title, m.at.slice(0, 10), m.first, m.note?.es ?? null]),
    [['made', 'Pan de masa madre', '2026-01-11', true, 'Salió plano'], ['made', 'Pan de masa madre', '2026-02-01', false, null], ['arrived', 'Flan', '2026-05-02', false, null]]);
  const [, asked] = await kitchen.answer({ from: '2026-01-01', to: '2026-12-31', about: 'money' });
  assert.equal(asked.milestones.some((m) => m.title === 'Mercado' && m.about === 'money'), true);
});
