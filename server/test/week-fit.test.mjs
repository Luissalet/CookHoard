import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createApp } from '../app.mjs';
import { callTool } from '../tools/index.mjs';
import { busyEvenings } from '../week-fit.mjs';
import { fixedClock, scratch } from './helpers.mjs';
import { today } from '../clock.mjs';
import { addDays, menuWeekKey } from '@cookhoard/core';

test('an evening with something on leaves its longest free stretch, less the time to eat', () => {
  const at = (from, to, extra = {}) => ({ title: 'Reunión', start: `2026-07-01T${from}`, ...(to ? { end: `2026-07-01T${to}` } : {}), ...extra });
  const minutes = (...items) => busyEvenings(items, ['2026-07-01'])[0]?.minutes;
  assert.equal(minutes(at('19:00', '20:30')), 30);
  assert.equal(minutes(at('17:00', '19:00')), 120);
  assert.equal(minutes(at('18:00', '22:00')), 10);
  assert.equal(minutes(at('10:00', '11:00')), undefined);
  assert.equal(minutes(at('20:00', null, { kind: 'deadline' })), undefined, 'a deadline does not take the evening');
  assert.equal(minutes(at('20:00', '21:00', { app: 'cookhoard' })), undefined, 'nor does the menu itself');
});

test('fitting the week proposes the fewest changes: what expires in time and quick dishes on busy evenings', async (t) => {
  const fixture = scratch();
  fixedClock();
  const monday = menuWeekKey(new Date(`${today()}T12:00:00`));
  const from = Math.round((Date.parse(today()) - Date.parse(monday)) / 86_400_000);
  const busy = addDays(monday, 6);
  const asked = [];
  const hub = await new Promise((resolve) => { const s = http.createServer((req, res) => {
    if (req.url.startsWith('/api/today')) asked.push([req.url, req.headers.authorization]);
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify(req.url.startsWith('/api/today/agenda') ? { ok: true, items: [{ id: 'a', app: 'vitruvius', title: 'Ensayo del coro', start: `${busy}T19:00`, end: `${busy}T20:30`, kind: 'event' }] } : {}));
  }).listen(0, '127.0.0.1', () => resolve(s)); });
  const kept = process.env.HOARD_HUB_URL;
  process.env.HOARD_HUB_URL = `http://127.0.0.1:${hub.address().port}`;
  const { app, token, proposals } = createApp({ dataDir: fixture.dir, serveStatic: false });
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  t.after(() => { if (kept === undefined) delete process.env.HOARD_HUB_URL; else process.env.HOARD_HUB_URL = kept; proposals.close(); server.close(); hub.close(); fixture.done(); });

  const save = (title, minutes, names) => callTool('save_recipe', { title, servings: 2, cookMin: minutes, ingredients: names.map((name) => ({ name, quantity: 200, unit: 'g' })), steps: ['Hazlo.'] }).then((x) => x.recipe.id);
  const slow = await save('Guiso largo', 120, ['ternera']);
  const quick = await save('Revuelto rápido', 15, ['calabacín']);
  await save('Brócoli salteado', 40, ['brócoli']);
  await callTool('pantry_set', { ingredient: 'brócoli', place: 'nevera', qty: 200, unit: 'g', expires_at: addDays(today(), 1) });
  await callTool('pantry_set', { ingredient: 'calabacín', place: 'nevera', qty: 200, unit: 'g' });
  await callTool('pantry_set', { ingredient: 'ternera', place: 'congelador', qty: 200, unit: 'g' });
  await callTool('plan_week');
  await callTool('set_menu_day', { day: 7, recipe_id: slow });
  const before = (await callTool('kitchen_state')).menu.days.map((d) => d.title);

  const out = await callTool('menu_fit_week', {});
  assert.deepEqual([asked[0][0], asked[0][1]], [`/api/today/agenda?from=${monday}&to=${busy}`, `Bearer ${token}`]);
  assert.equal(out.agenda_read, true);
  assert.equal(out.busy_evenings[0].minutes, 30);
  const sunday = out.changes.find((c) => c.day === 7);
  assert.match(sunday.reason, /Ensayo del coro: se hace en \d+ min/);
  const broccoli = out.changes.find((c) => c.after === 'Brócoli salteado');
  assert.ok(broccoli && broccoli.date >= today() && broccoli.date <= addDays(today(), 1), 'the broccoli is cooked before it expires');
  assert.match(broccoli.reason, /Gasta brócoli \(caduca el/);
  assert.ok(out.changes.every((c) => c.day > from), 'the days gone by stay');
  assert.ok(out.changes.length <= 3, `few changes (${out.changes.map((c) => c.after)})`);
  assert.deepEqual([out.wasted_before.includes('Brócoli'), out.wasted_after], [true, []]);
  assert.deepEqual((await callTool('kitchen_state')).menu.days.map((d) => d.title), before, 'the menu waits for the person');

  const again = await callTool('menu_fit_week', {});
  assert.deepEqual((await proposals.list({ uri: again.proposal.uri })).proposals.map((p) => p.id), [again.proposal.id], 'a second fit takes the place of the first');
  const change = (await proposals.get(again.proposal.id)).changes.find((c) => c.path.startsWith(`days/${sunday.date}`));
  await proposals.decide(again.proposal.id, { keep: [change.id] });
  assert.equal((await callTool('kitchen_state')).menu.days[6].title, sunday.after);
  assert.ok(quick);
});
