import test from 'node:test';
import assert from 'node:assert/strict';
import { callTool } from '../tools/index.mjs';
import { createApp } from '../app.mjs';
import { fakeHub, fixedClock, scratch } from './helpers.mjs';

async function prepareOrder(ingredients = [{ name: 'manzana', quantity: 1.5, unit: 'ud' }]) {
  const { recipe } = await callTool('save_recipe', { title: 'Test dish', servings: 2, steps: ['Cook.'],
    ingredients });
  await callTool('set_menu_day', { day: 4, recipe_id: recipe.id, servings: 4, plan_if_missing: true });
  return (await callTool('menu_purchase_prepare', { days: [4] })).purchase;
}

test('an order estimate uses the supplier price, only open quantities for the remaining total, and flags missing prices', async (t) => {
  const fixture = scratch();
  t.after(() => fixture.done());
  fixedClock();
  fakeHub();
  const order = await prepareOrder([{ name: 'manzana', quantity: 1.5, unit: 'ud' }, { name: 'arroz', quantity: 150, unit: 'g' }]);
  const input = { purchase_id: order.id };
  const apple = order.lines.find(({ name }) => name === 'Manzana');
  await callTool('price_add', { ingredient: 'manzana', unit_price: 1.4, price_unit: 'ud', store: 'Fixture Produce' });
  await callTool('price_add', { ingredient: 'manzana', unit_price: 2.5, price_unit: 'ud', store: 'Fixture Market' });
  await callTool('menu_purchase_set_merchant', { ...input, merchant_name: 'Fixture Produce', order_ref: 'FIRST' });
  await callTool('menu_purchase_receive', { ...input, line_id: apple.line_id, quantity: 2 });
  const result = await callTool('menu_purchase_estimate', input);
  assert.deepEqual(result.ordered, { subtotal: 4.2, missing: 1 });
  assert.deepEqual(result.pending, { subtotal: 1.4, missing: 1 });
  assert.equal(result.lines.find(({ line_id }) => line_id === apple.line_id).price.basis, 'store_last');
  await callTool('menu_purchase_set_line_closed', { ...input, line_id: apple.line_id, closed: true });
  assert.deepEqual((await callTool('menu_purchase_estimate', input)).pending, { subtotal: null, missing: 1 });
});

test('a selected store estimate keeps unpriced lines separate and preserves the order supplier', async (t) => {
  const fixture = scratch();
  t.after(() => fixture.done());
  fixedClock();
  fakeHub();
  const order = await prepareOrder([{ name: 'manzana', quantity: 1.5, unit: 'ud' }, { name: 'arroz', quantity: 150, unit: 'g' }]);
  const purchase_id = order.id;
  await callTool('menu_purchase_set_merchant', { purchase_id, merchant_name: 'Fixture Produce' });
  await callTool('price_add', { ingredient: 'manzana', unit_price: 1.4, price_unit: 'ud', store: 'Fixture Produce' });
  await callTool('price_add', { ingredient: 'arroz', unit_price: 2, price_unit: 'kg', store: 'Fixture Produce' });
  await callTool('price_add', { ingredient: 'manzana', unit_price: 2.5, price_unit: 'ud', store: 'Fixture Market' });
  const result = await callTool('menu_purchase_estimate', { purchase_id, store: 'Fixture Market' });
  assert.deepEqual(result.stores, ['Fixture Market', 'Fixture Produce']);
  assert.deepEqual(result.ordered, { subtotal: 7.5, missing: 1 });
  assert.equal(result.lines.find(({ name }) => name === 'Arroz').price, null);
  const own = await callTool('menu_purchase_estimate', { purchase_id });
  assert.deepEqual(own.ordered, { subtotal: 4.8, missing: 0 });
  assert.equal((await callTool('menu_purchase_get', { purchase_id })).purchase.merchant.name, 'Fixture Produce');
});

test('a scaled menu order distinguishes the requested, received and missing units', async (t) => {
  const fixture = scratch();
  t.after(() => fixture.done());
  fixedClock();
  fakeHub();
  const order = await prepareOrder();
  const [line] = order.lines;
  assert.deepEqual([line.quantity, line.received, line.missing], [3, 0, 3]);
  const preview = async () => (await callTool('menu_shopping_preview', { days: [4] })).purchase;
  assert.deepEqual(await preview(), { id: order.id, status: 'pending' });
  assert.equal((await callTool('menu_shopping_preview', { days: [5] })).purchase, null);
  assert.equal((await callTool('menu_purchase_prepare', { days: [4] })).purchase.id, order.id);
  const entry = { purchase_id: order.id, line_id: line.line_id };
  const partial = await callTool('menu_purchase_receive', { ...entry, quantity: 2 });
  assert.deepEqual([partial.purchase.lines[0].received, partial.purchase.lines[0].missing], [2, 1]);
  assert.deepEqual(await preview(), { id: order.id, status: 'partial' });
  await callTool('menu_purchase_receive', { ...entry, quantity: 1 });
  const complete = await callTool('menu_purchase_get', { purchase_id: order.id });
  assert.deepEqual([complete.purchase.lines[0].received, complete.purchase.lines[0].missing], [3, 0]);
  assert.deepEqual(await preview(), { id: order.id, status: 'received' });
  assert.equal((await callTool('pantry_list')).items[0].qty, 3);
});

test('repeating an order uses only received quantities and reopens its active repeat', async (t) => {
  const fixture = scratch();
  t.after(() => fixture.done());
  fixedClock();
  fakeHub();
  const original = await prepareOrder();
  const { line_id } = original.lines[0];
  const input = { purchase_id: original.id };
  assert.equal((await callTool('menu_purchase_repeat_received', input)).purchase, null);
  await callTool('menu_purchase_set_merchant', { ...input, merchant_name: 'Fixture Produce', order_ref: 'FIRST' });
  await callTool('menu_purchase_receive', { ...input, line_id, quantity: 2 });
  await callTool('menu_purchase_set_line_closed', { ...input, line_id, closed: true });
  const { purchase } = await callTool('menu_purchase_repeat_received', input);
  assert.notEqual(purchase.id, original.id);
  assert.equal(purchase.source.uri, original.uri);
  assert.deepEqual(purchase.merchant, { name: 'Fixture Produce', reference: '' });
  assert.deepEqual(purchase.lines.map(({ quantity, received }) => [quantity, received]), [[2, 0]]);
  assert.equal((await callTool('menu_purchase_repeat_received', input)).purchase.id, purchase.id);
  assert.equal((await callTool('pantry_list')).items[0].qty, 2);
});

test('a shopping order keeps the selected store and avoids preparing quantities already on the way', async (t) => {
  const fixture = scratch();
  t.after(() => fixture.done());
  fixedClock();
  fakeHub();
  await callTool('pantry_set', { ingredient: 'arroz', qty: 0.5, unit: 'kg' });
  await callTool('shopping_import_text', { text: '1 kg arroz\n2 kg patata' });
  const shopping = await callTool('shopping_list');
  const rice = shopping.sections.flatMap(({ items }) => items).find(({ name }) => name === 'Arroz');
  const selection = { store: 'Fixture shop', ingredient_ids: [rice.ingredient_id] };
  const { purchase } = await callTool('shopping_purchase_prepare', selection);
  assert.deepEqual(purchase.source, { kind: 'shopping', store: 'Fixture shop', date: '2026-09-10' });
  assert.equal(purchase.menu_date, null);
  assert.deepEqual(purchase.lines.map(({ name, quantity }) => [name, quantity]), [['Arroz', 1]]);
  assert.deepEqual(await callTool('shopping_list'), shopping);
  assert.equal((await callTool('shopping_purchase_prepare', selection)).purchase.id, purchase.id);

  await callTool('menu_purchase_receive', { purchase_id: purchase.id, line_id: purchase.lines[0].line_id, quantity: 0.25 });
  const pending = (await callTool('shopping_list')).sections.flatMap(({ items }) => items).find(({ name }) => name === 'Arroz');
  assert.equal(pending.qty, 0.75);
  assert.equal((await callTool('pantry_list')).items[0].qty, 0.75);
  assert.equal((await callTool('shopping_purchase_prepare', selection)).purchase.id, purchase.id);
});

test('an archived checklist prepares its unchecked lines and keeps the original page separate from the shopping list', async (t) => {
  const fixture = scratch();
  t.after(() => fixture.done());
  fixedClock();
  const hub = fakeHub({ calls: {
    'kafka.doc_get': () => ({ document: { title: 'Archived shopping' }, pages: [
      { page: 2, text: 'Archived shopping\n[ ] Arroz · 800 g\n[x] Patata · 2 kg\n[ ] Cebolla' },
    ] }),
  } });
  await callTool('shopping_import_text', { text: '2 kg patata' });
  const shopping = await callTool('shopping_list');
  const input = { uri: 'hoard://kafka/document/sample-shopping#page:2' };
  const { purchase, skipped } = await callTool('shopping_purchase_from_document', input);
  assert.deepEqual(purchase.lines.map(({ name, quantity, unit }) => [name, quantity, unit]), [['Arroz', 800, 'g']]);
  assert.equal(purchase.source.uri, 'hoard://kafka/document/sample-shopping#page%3A2');
  assert.deepEqual(skipped, ['Cebolla']);
  assert.deepEqual(await callTool('shopping_list'), shopping);
  assert.equal((await callTool('shopping_purchase_from_document', input)).purchase.id, purchase.id);
  assert.deepEqual(hub.log.calls.filter(({ tool }) => tool === 'doc_get')[0].args.pages, [2]);
  await callTool('menu_purchase_receive', { purchase_id: purchase.id, line_id: purchase.lines[0].line_id, quantity: 300 });
  const resumed = await callTool('shopping_purchase_from_document', input);
  assert.equal(resumed.purchase.id, purchase.id);
  assert.equal(resumed.purchase.lines[0].pending, 500);
});

test('closing a delivery remainder sends it back to the menu shortage until it is reopened', async (t) => {
  const fixture = scratch();
  t.after(() => fixture.done());
  fixedClock();
  fakeHub();
  const order = await prepareOrder();
  const purchase_id = order.id;
  const entry = { purchase_id, line_id: order.lines[0].line_id };
  await callTool('menu_purchase_receive', { ...entry, quantity: 2 });
  const close = (closed) => callTool('menu_purchase_set_line_closed', { ...entry, closed });
  const { purchase } = await close(true);
  assert.equal(purchase.status, 'closed');
  assert.deepEqual(purchase.lines.map(({ quantity, received, pending, closed }) => [quantity, received, pending, closed]), [[3, 2, 0, 1]]);
  assert.equal((await close(true)).purchase.revision, purchase.revision);
  const remaining = () => callTool('menu_purchase_remainder', { purchase_id });
  assert.equal((await remaining()).rows[0].to_order, 1);
  assert.equal((await callTool('today_overview')).orders_pending.count, 0);
  assert.equal((await close(false)).purchase.status, 'partial');
  assert.equal((await remaining()).rows[0].to_order, 0);
});

test('a larger menu creates an additional order only for what the pantry and existing purchases cannot cover', async (t) => {
  const fixture = scratch();
  t.after(() => fixture.done());
  fixedClock();
  fakeHub();
  const order = await prepareOrder();
  const [line] = order.lines;
  await callTool('menu_purchase_receive', { purchase_id: order.id, line_id: line.line_id, quantity: 2 });
  const { menu } = await callTool('kitchen_state');
  await callTool('set_menu_day', { day: 4, recipe_id: menu.days[3].recipeId, servings: 8 });
  const input = { purchase_id: order.id };
  const { rows } = await callTool('menu_purchase_remainder', input);
  assert.deepEqual(rows.map(({ required, missing, incoming, to_order }) => [required, missing, incoming, to_order]), [[6, 4, 1, 3]]);
  const { purchase } = await callTool('menu_purchase_supplement', input);
  assert.equal(purchase.parent_id, order.id);
  assert.equal(purchase.lines[0].quantity, 3);
  assert.equal((await callTool('menu_purchase_supplement', input)).purchase.id, purchase.id);
  assert.equal((await callTool('menu_purchase_remainder', input)).rows[0].to_order, 0);
  assert.equal((await callTool('menu_purchase_get', input)).purchase.lines[0].quantity, 3);
});

test('archiving a menu order keeps its exact address and reuses the saved document for its revision', async (t) => {
  const fixture = scratch();
  t.after(() => fixture.done());
  fixedClock();
  let archived = 0;
  const hub = fakeHub({ calls: {
    'kafka.doc_add_text': () => ({ created: 1, documents: [{ id: `order-snapshot-${++archived}` }] }),
  } });
  const order = await prepareOrder();
  const input = { purchase_id: order.id };
  const first = await callTool('menu_purchase_archive_document', input);
  assert.equal(first.source_uri, order.uri);
  assert.deepEqual(await callTool('menu_purchase_archive_document', input), first);
  assert.equal(archived, 1);
  await callTool('menu_purchase_receive', { ...input, line_id: order.lines[0].line_id, quantity: 2 });
  const second = await callTool('menu_purchase_archive_document', input);
  assert.equal(second.revision, first.revision + 1);
  assert.equal((await callTool('menu_purchase_get', input)).purchase.archive.uri, second.uri);
  const { args } = hub.log.calls.filter(({ tool }) => tool === 'doc_add_text').at(-1);
  assert.ok(args.text.includes(order.uri));
  assert.match(args.text, /Pedido: 3 ud.*Recibido: 2 ud/);
});

test('archiving a family receipt saves the exact source and retains the document on retry', async (t) => {
  const fixture = scratch();
  t.after(() => fixture.done());
  fixedClock();
  const hub = fakeHub({ calls: {
    'kafka.doc_add_text': () => ({ created: 1, documents: [{ id: 'fixture-delivery' }] }),
  } });
  const order = await prepareOrder();
  const [line] = order.lines;
  const shipment = { uri: 'hoard://hermes/shipment/sample', locator: 'receipt:sample-parcel', revision: 'r2' };
  const entry = await callTool('receive_delivery_lines', {
    v: 1, request_id: 'sample-archive', flow_id: order.id, origin: shipment, scope: { sphere: 'personal' },
    project: { uri: 'hoard://atlas/project/sample', revision: 'r1' },
    payload: { shipment, place: { uri: 'hoard://cookhoard/pantry-place/nevera', revision: 'r1' },
      received_at: '2026-09-10T09:00:00+02:00',
      lines: [{ line_id: line.line_id, quantity: 2, unit: line.unit,
        item: { uri: 'hoard://cookhoard/pantry-item/' + line.ingredient_id, revision: 'r1' } }],
    },
  });
  assert.equal(entry.status, 'done');
  const { locator } = entry.details.receipts[0];
  const input = { purchase_id: order.id, receipt_locator: locator };
  const result = await callTool('menu_purchase_archive_receipt', input);
  assert.deepEqual(result, { status: 'filed', source_uri: order.uri + '#' + encodeURIComponent(locator), uri: 'hoard://kafka/document/fixture-delivery' });
  assert.deepEqual(await callTool('menu_purchase_archive_receipt', input), result);
  const documents = hub.log.calls.filter(({ tool }) => tool === 'doc_add_text');
  assert.equal(documents.length, 1);
  assert.ok(documents[0].args.text.includes(result.source_uri));
  assert.ok(documents[0].args.text.includes(shipment.uri + '#receipt%3Asample-parcel'));
  assert.match(documents[0].args.text, /Manzana · 2 ud/);
  const { purchase } = await callTool('menu_purchase_get', { purchase_id: order.id });
  assert.equal(purchase.deliveries[0].archive_uri, result.uri);
});

test('Today links to open orders from both weeks and removes them after receipt', async (t) => {
  const fixture = scratch();
  t.after(() => fixture.done());
  fixedClock();
  fakeHub();
  const order = await prepareOrder();
  await callTool('menu_purchase_receive', { purchase_id: order.id, line_id: order.lines[0].line_id, quantity: 2 });
  const { menu } = await callTool('kitchen_state');
  await callTool('set_menu_day', { week: 'next', day: 4, recipe_id: menu.days[3].recipeId, servings: 4, plan_if_missing: true });
  const { purchase: next } = await callTool('menu_purchase_prepare', { week: 'next', days: [4] });
  const summary = async () => (await callTool('today_overview')).orders_pending;
  assert.deepEqual((await summary()).orders.map(({ id, date, status }) => [id, date, status]),
    [[order.id, '2026-09-10', 'partial'], [next.id, '2026-09-17', 'pending']]);
  await callTool('menu_purchase_receive', { purchase_id: next.id, line_id: next.lines[0].line_id, quantity: 1 });
  assert.deepEqual((await summary()).orders.map(({ id }) => id), [order.id]);
});

test('an expected delivery appears in Today after its menu week and can be cleared', async (t) => {
  const fixture = scratch();
  t.after(() => fixture.done());
  fixedClock();
  fakeHub();
  const order = await prepareOrder();
  const input = { purchase_id: order.id, expected_on: '2026-10-02' };
  const changed = await callTool('menu_purchase_set_expected_delivery', input);
  assert.equal(changed.purchase.expected_on, input.expected_on);
  assert.equal((await callTool('menu_purchase_set_expected_delivery', input)).purchase.revision, changed.purchase.revision);
  assert.equal((await callTool('today_overview')).orders_pending.count, 0);

  fixedClock('2026-10-03T10:00:00');
  const [delivery] = (await callTool('today_overview')).orders_pending.orders;
  assert.deepEqual([delivery.id, delivery.date, delivery.overdue], [order.id, input.expected_on, true]);
  await callTool('menu_purchase_set_expected_delivery', { ...input, expected_on: null });
  assert.equal((await callTool('today_overview')).orders_pending.count, 0);
});

test('an open order exposes one family calendar entry that follows its date and disappears after receipt', async (t) => {
  const fixture = scratch();
  t.after(() => fixture.done());
  fixedClock();
  fakeHub();
  await callTool('settings_set', { settings: { lang: 'es', agendaMenu: false } });
  const order = await prepareOrder();
  const purchase_id = order.id;
  await callTool('menu_purchase_set_merchant', { purchase_id, merchant_name: 'Fixture grove', order_ref: 'TEST-42' });
  await callTool('menu_purchase_set_expected_delivery', { purchase_id, expected_on: '2026-09-11' });

  const server = createApp({ serveStatic: false }).app.listen(0, 'localhost');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  if (!server.listening) await new Promise((resolve) => server.once('listening', resolve));
  const agenda = `http://localhost:${server.address().port}/api/family/agenda?from=2026-09-10&to=2026-09-17`;
  const events = async () => (await (await fetch(agenda)).json()).items;
  const [delivery] = await events();
  assert.deepEqual([delivery.title, delivery.start, delivery.url, delivery.detail],
    ['Entrega de Fixture grove', '2026-09-11', order.uri, 'TEST-42']);
  await callTool('menu_purchase_set_expected_delivery', { purchase_id, expected_on: '2026-09-12' });
  const [rescheduled] = await events();
  assert.deepEqual([rescheduled.id, rescheduled.start], [delivery.id, '2026-09-12']);
  await callTool('menu_purchase_receive', { purchase_id, line_id: order.lines[0].line_id, quantity: 3 });
  assert.deepEqual(await events(), []);
});

test('listing menu orders separates pending and partial orders from received and closed ones', async (t) => {
  const fixture = scratch();
  t.after(() => fixture.done());
  fixedClock();
  fakeHub();
  const closed = await prepareOrder();
  await callTool('menu_purchase_set_line_closed', { purchase_id: closed.id, line_id: closed.lines[0].line_id, closed: true });
  const received = await prepareOrder();
  await callTool('menu_purchase_receive', { purchase_id: received.id, line_id: received.lines[0].line_id, quantity: 3 });
  const { menu } = await callTool('kitchen_state');
  await callTool('set_menu_day', { day: 4, recipe_id: menu.days[3].recipeId, servings: 8 });
  const { purchase: open } = await callTool('menu_purchase_prepare', { days: [4] });
  await callTool('menu_purchase_receive', { purchase_id: open.id, line_id: open.lines[0].line_id, quantity: 1 });
  await callTool('set_menu_day', { week: 'next', day: 4, recipe_id: menu.days[3].recipeId, servings: 8, plan_if_missing: true });
  const upcoming = (await callTool('menu_purchase_prepare', { week: 'next', days: [4] })).purchase;
  const list = async (status) => (await callTool('menu_purchase_list', { status })).purchases.map(({ id, status: state }) => [id, state]);
  assert.deepEqual(await list('open'), [[upcoming.id, 'pending'], [open.id, 'partial']]);
  assert.deepEqual(await list('finished'), [[received.id, 'received'], [closed.id, 'closed']]);
});

test('order search combines merchant, reference and ingredient without accents and respects status', async (t) => {
  const fixture = scratch();
  t.after(() => fixture.done());
  fixedClock();
  fakeHub();
  await callTool('shopping_import_text', { text: '1 kg arroz\n2 kg patata' });
  const shopping = (await callTool('shopping_list')).sections.flatMap(({ items }) => items);
  const rice = shopping.find(({ name }) => name === 'Arroz');
  const potato = shopping.find(({ name }) => name === 'Patata');
  const { purchase: open } = await callTool('shopping_purchase_prepare', { ingredient_ids: [rice.ingredient_id], store: 'Álamo' });
  const { purchase: closed } = await callTool('shopping_purchase_prepare', { ingredient_ids: [potato.ingredient_id], store: 'Álamo' });
  await callTool('menu_purchase_set_merchant', { purchase_id: open.id, order_ref: 'TEST-42' });
  await callTool('menu_purchase_set_line_closed', { purchase_id: closed.id, line_id: closed.lines[0].line_id, closed: true });

  const search = async (input) => (await callTool('menu_purchase_list', input)).purchases.map(({ id }) => id);
  assert.deepEqual(await search({ query: 'alamo TEST-42 arroz' }), [open.id]);
  assert.deepEqual(await search({ status: 'finished', query: 'alamo' }), [closed.id]);
  assert.deepEqual(await search({ status: 'finished', query: 'arroz' }), []);
});

test('an imported receipt credits its order once, keeps pantry stock and prefills payment', async (t) => {
  const fixture = scratch();
  t.after(() => fixture.done());
  fixedClock();
  fakeHub();
  const order = await prepareOrder();
  const { ticket } = await callTool('ticket_import_text', { text: 'MERCADONA\n10/09/2026\n3 MANZANA 4,25\nTOTAL 4,25', use_model: false });
  const args = { purchase_id: order.id, ticket_id: ticket.id };
  assert.equal((await callTool('menu_purchase_ticket_candidates', args)).tickets[0].id, ticket.id);
  const linked = await callTool('menu_purchase_link_ticket', args);
  assert.deepEqual(linked.purchase.lines.map(({ received, missing, ticket_payment }) => [received, missing, ticket_payment]),
    [[3, 0, { quantity: 3, paid_minor: 425, currency: 'EUR' }]]);
  assert.equal(linked.purchase.tickets[0].uri, `hoard://cookhoard/ticket/${ticket.id}`);
  assert.equal((await callTool('menu_purchase_link_ticket', args)).linked_lines, 0);
  assert.equal((await callTool('menu_purchase_get', args)).purchase.lines[0].received, 3);
  assert.equal((await callTool('pantry_list')).items[0].qty, 3);
});

test('a pasted delivery fills matching order quantities in their units without recording stock', async (t) => {
  const fixture = scratch();
  t.after(() => fixture.done());
  fixedClock();
  fakeHub();
  const order = await prepareOrder([{ name: 'arroz', quantity: 200, unit: 'g' }, { name: 'manzana', quantity: 1.5, unit: 'ud' }]);
  const rice = order.lines.find(({ name }) => name === 'Arroz');
  const apple = order.lines.find(({ name }) => name === 'Manzana');
  const result = await callTool('menu_purchase_preview_delivery_text', {
    purchase_id: order.id, text: '0,2 kg de arroz\n[x] Manzana · 1 ud\n1 manzana\n3 L arroz\n2 ud cebolla',
  });
  assert.deepEqual(result, {
    lines: [{ line_id: rice.line_id, quantity: 200 }, { line_id: apple.line_id, quantity: 2 }],
    skipped: ['arroz', 'cebolla'],
  });
  assert.deepEqual((await callTool('menu_purchase_get', { purchase_id: order.id })).purchase.lines, order.lines);
  assert.equal((await callTool('pantry_list')).total, 0);
});

test('a dated delivery shows the arrival day and dates new pantry stock without changing its recording time', async (t) => {
  const fixture = scratch();
  t.after(() => fixture.done());
  fixedClock();
  fakeHub();
  const order = await prepareOrder();
  const input = {
    purchase_id: order.id, request_id: 'sample-dated-delivery', received_on: '2026-09-07', place: 'nevera',
    lines: [{ line_id: order.lines[0].line_id, quantity: 2 }],
  };
  const { receipt } = await callTool('menu_purchase_receive_batch', input);
  assert.equal(receipt.received_on, input.received_on);
  assert.equal(receipt.received_at.slice(0, 10), '2026-09-10');
  assert.deepEqual((await callTool('menu_purchase_receive_batch', input)).receipt, receipt);
  const [stock] = (await callTool('pantry_list')).items;
  assert.deepEqual([stock.qty, stock.added_at], [2, input.received_on]);
});

test('receiving several lines updates the pantry once and keeps each ingredient link', async (t) => {
  const fixture = scratch();
  t.after(() => fixture.done());
  fixedClock();
  fakeHub();
  const order = await prepareOrder([{ name: 'manzana', quantity: 1.5, unit: 'ud' }, { name: 'arroz', quantity: 50, unit: 'g' }]);
  const lines = order.lines.map(({ line_id, quantity }) => ({ line_id, quantity }));
  const input = { purchase_id: order.id, lines, place: 'nevera', request_id: 'sample-receipt' };
  const { receipt, purchase } = await callTool('menu_purchase_receive_batch', input);
  assert.equal(purchase.status, 'received');
  assert.equal(receipt.result.uri, 'hoard://cookhoard/pantry-place/nevera');
  assert.deepEqual(receipt.lines.map(({ item }) => item.uri), order.lines.map(({ ingredient_id }) => `hoard://cookhoard/pantry-item/${ingredient_id}`));
  assert.deepEqual((await callTool('menu_purchase_receive_batch', input)).receipt, receipt);
  const items = (await callTool('pantry_list')).items;
  assert.deepEqual(items.map(({ qty, location }) => [qty, location]), lines.map(({ quantity }) => [quantity, 'nevera']));
});

test('family deliveries apply two and one units once and preserve the exact saved pantry reference', async (t) => {
  const fixture = scratch();
  t.after(() => fixture.done());
  fixedClock();
  fakeHub();
  const order = await prepareOrder();
  const [line] = order.lines;
  const shipment = { uri: 'hoard://hermes/shipment/sample', locator: 'parcel:2', revision: 'r2' };
  const input = {
    v: 1, request_id: 'sample-receipt-a', flow_id: 'sample-order', origin: shipment, scope: { sphere: 'personal' },
    project: { uri: 'hoard://atlas/project/sample', revision: 'r1' },
    payload: { shipment, place: { uri: 'hoard://cookhoard/pantry-place/nevera', revision: 'r1' }, received_at: '2026-09-10T09:00:00+02:00',
      lines: [{ line_id: line.line_id, item: { uri: `hoard://cookhoard/pantry-item/${line.ingredient_id}`, revision: 'r1' }, quantity: 2, unit: line.unit }] },
  };
  const first = await callTool('receive_delivery_lines', input);
  assert.equal(first.status, 'done');
  assert.equal(first.result.uri, 'hoard://cookhoard/pantry-place/nevera');
  assert.equal(first.result.locator, `item:${line.ingredient_id}`);
  assert.equal(first.outputs[0].revision, first.result.revision);
  assert.deepEqual(first.details.receipts, [{ uri: order.uri, locator: 'receipt:family:sample-receipt-a', revision: first.result.revision }]);
  assert.deepEqual(await callTool('receive_delivery_lines', input), first);
  assert.deepEqual(await callTool('family_delivery_get', { request_id: input.request_id }), first);

  input.payload.lines[0].quantity = 1;
  assert.equal((await callTool('receive_delivery_lines', input)).code, 'request_mismatch');
  input.request_id = 'sample-receipt-b';
  const second = await callTool('receive_delivery_lines', input);
  assert.notEqual(second.result.revision, first.result.revision);
  assert.equal(second.details.applied[0].quantity, 1);
  const { purchase } = await callTool('menu_purchase_get', { purchase_id: order.id });
  assert.deepEqual([purchase.lines[0].received, purchase.lines[0].missing, purchase.deliveries.length], [3, 0, 2]);
  assert.deepEqual(purchase.deliveries[0].lines.map(({ item }) => item), first.outputs);
  assert.deepEqual(purchase.deliveries[0].reference, first.details.receipts[0]);
  const [stock] = (await callTool('pantry_list')).items;
  assert.deepEqual([stock.location, stock.qty], ['nevera', 3]);
});

test('saving the merchant and reference lets shipment tracking reuse the native order reference', async (t) => {
  const fixture = scratch();
  t.after(() => fixture.done());
  fixedClock();
  const hub = fakeHub({ calls: {
    'hermes.track_purchase_lines': ({ request_id }) => ({ status: 'done', request_id,
      result: { uri: 'hoard://hermes/shipment/sample', revision: 'r1' }, outputs: [], details: {} }),
  } });
  const order = await prepareOrder();
  const saved = await callTool('menu_purchase_set_merchant', { purchase_id: order.id, merchant_name: 'Fixture grove', order_ref: 'TEST-42' });
  assert.deepEqual(saved.purchase.merchant, { name: 'Fixture grove', reference: 'TEST-42' });
  assert.deepEqual((await callTool('menu_purchase_get', { purchase_id: order.id })).purchase.merchant, saved.purchase.merchant);
  const input = { purchase_id: order.id, currency: 'EUR', project: { uri: 'hoard://atlas/project/sample', revision: 'r1' } };
  const tracked = await callTool('menu_purchase_track', input);
  assert.deepEqual((await callTool('menu_purchase_track', input)).delivery, tracked.delivery);
  const calls = hub.log.calls.filter(({ tool }) => tool === 'track_purchase_lines');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].args.payload.order_ref, 'TEST-42');
});

test('tracking sends a split into two packages with the original order line and reuses an identical request', async (t) => {
  const fixture = scratch();
  t.after(() => fixture.done());
  fixedClock();
  const result = { uri: 'hoard://hermes/shipment/sample', locator: 'purchase-lines', revision: 'r2' };
  const hub = fakeHub({ calls: {
    'hermes.track_purchase_lines': ({ request_id }) => ({ status: 'done', request_id, result, outputs: [], details: {} }),
  } });
  const order = await prepareOrder();
  const { line_id } = order.lines[0];
  const packages = [
    { tracking_number: 'FIXTURE-A', label: 'Fixture A', lines: [{ line_id, quantity: 2 }] },
    { tracking_number: 'FIXTURE-B', lines: [{ line_id, quantity: 1 }] },
  ];
  const input = {
    purchase_id: order.id, currency: 'EUR', order_ref: 'FIRST',
    project: { uri: 'hoard://atlas/project/sample', revision: 'r1' }, packages,
  };
  const first = await callTool('menu_purchase_track', input);
  assert.deepEqual((await callTool('menu_purchase_track', input)).delivery, first.delivery);
  const calls = hub.log.calls.filter(({ tool }) => tool === 'track_purchase_lines');
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].args.payload.packages, packages);
  assert.equal(calls[0].args.payload.lines[0].line_id, line_id);
  assert.deepEqual(first.purchase.handoffs[0].packages, packages);
});

test('package tracking reads allocations for the confirmed shipment and keeps the pantry untouched', async (t) => {
  const fixture = scratch();
  t.after(() => fixture.done());
  fixedClock();
  const shipment = { uri: 'hoard://hermes/shipment/sample%20order', locator: 'purchase-lines', revision: 'r2' };
  const parcel = { uri: 'hoard://hermes/shipment/sample-parcel', title: 'Fixture parcel' };
  const hub = fakeHub({ calls: {
    'hermes.track_purchase_lines': ({ request_id }) => ({ status: 'done', request_id, result: shipment, outputs: [], details: {} }),
  } });
  const order = await prepareOrder();
  const { line_id } = order.lines[0];
  const input = { purchase_id: order.id };
  assert.deepEqual(await callTool('menu_purchase_tracking_packages', input), { shipment: null, packages: [] });
  await callTool('menu_purchase_track', { ...input, currency: 'EUR', order_ref: 'FIRST',
    project: { uri: 'hoard://atlas/project/sample', revision: 'r1' } });
  const line = { line_id, unit: 'ud', quantity: 3, received: 2, remaining: 1 };
  const detail = fakeHub({ calls: {
    'hermes.shipment_purchase_lines': () => ({ order: { package_plans: [{ package: parcel, lines: [{ ...line, title: line_id }] }] } }),
  } });
  assert.deepEqual(await callTool('menu_purchase_tracking_packages', input), {
    shipment, packages: [{ ...parcel, lines: [{ ...line, name: 'Manzana' }] }],
  });
  assert.equal(detail.log.calls.find(({ tool }) => tool === 'shipment_purchase_lines').args.shipment, 'sample order');
  assert.equal(hub.log.calls.filter(({ tool }) => tool === 'shipment_purchase_lines').length, 0);
  assert.equal((await callTool('pantry_list')).total, 0);
});

test('bringing in a tracked package uses the native delivery and reopens its confirmed receipt on retry', async (t) => {
  const fixture = scratch();
  t.after(() => fixture.done());
  fixedClock();
  const shipment = { uri: 'hoard://hermes/shipment/sample', locator: 'purchase-lines', revision: 'r2' };
  let envelope;
  const hub = fakeHub({ calls: {
    'hermes.track_purchase_lines': ({ request_id }) => ({ status: 'done', request_id, result: shipment, outputs: [], details: {} }),
    'hermes.shipment_send_receipts_inventory': async ({ shipment: shipmentId, package: packageId, place }) => {
      assert.equal(shipmentId, 'sample');
      assert.equal(packageId, 'sample parcel');
      assert.equal(place.uri, 'hoard://cookhoard/pantry-place/nevera');
      assert.ok(place.revision);
      const { args } = hub.log.calls.find(({ tool }) => tool === 'track_purchase_lines');
      const [line] = args.payload.lines;
      envelope ??= { ...args, origin: shipment, request_id: 'sample-parcel-delivered',
        payload: { shipment, place, received_at: '2026-09-10T09:00:00+02:00', lines: [{ ...line, quantity: 2 }] } };
      const response = await callTool('receive_delivery_lines', envelope);
      assert.equal(response.status, 'done');
      return { counts: { done: 1, pending: 0, skipped: 0, failed: 0 }, items: [{ receipt: 'sample-parcel', ...response }] };
    },
  } });
  const order = await prepareOrder();
  const purchase_id = order.id;
  await callTool('menu_purchase_track', { purchase_id, currency: 'EUR', order_ref: 'FIRST',
    project: { uri: 'hoard://atlas/project/sample', revision: 'r1' } });
  const input = { purchase_id, package_uri: 'hoard://hermes/shipment/sample%20parcel', place: 'nevera' };
  const received = await callTool('menu_purchase_import_tracked_receipts', input);
  assert.deepEqual(received.counts, { done: 1, pending: 0, skipped: 0, failed: 0 });
  assert.equal(received.purchase.lines[0].received, 2);
  assert.deepEqual(received.items[0].details.receipts, [received.purchase.deliveries[0].reference]);
  assert.deepEqual((await callTool('menu_purchase_import_tracked_receipts', input)).items, received.items);
  const [stock] = (await callTool('pantry_list')).items;
  assert.deepEqual([stock.qty, stock.location], [2, 'nevera']);
});

test('project candidates keep the reference and scope when tracking an order', async (t) => {
  const fixture = scratch();
  t.after(() => fixture.done());
  fixedClock();
  const project = { id: 'sample-project', name: 'Fixture Kitchen', sphere: 'work', created: 1710000000 };
  const shipment = { uri: 'hoard://hermes/shipment/sample', revision: 'r1' };
  const hub = fakeHub({ calls: {
    'atlas.atlas_projects': () => ({ projects: [project] }),
    'hermes.track_purchase_lines': ({ request_id }) => ({ status: 'done', request_id, result: shipment, outputs: [], details: {} }),
  } });
  const result = await callTool('menu_purchase_project_candidates', { query: 'fixture' });
  assert.deepEqual(result.projects, [{
    name: project.name, reference: { uri: 'hoard://atlas/project/sample-project', revision: '1710000000.0' },
    scope: { sphere: 'work', project: 'sample-project' },
  }]);
  assert.equal(hub.log.calls.find(({ tool }) => tool === 'atlas_projects').args.query, 'fixture');
  const order = await prepareOrder();
  const [picked] = result.projects;
  const { purchase } = await callTool('menu_purchase_track', {
    purchase_id: order.id, currency: 'EUR', order_ref: 'SAMPLE-42', project: picked.reference, scope: picked.scope,
  });
  const { args } = hub.log.calls.find(({ tool }) => tool === 'track_purchase_lines');
  assert.deepEqual([args.project, args.scope], [picked.reference, picked.scope]);
  assert.deepEqual([purchase.project, purchase.project_scope], [picked.reference, picked.scope]);
});

test('tracking sends native order lines and recovers a confirmed shipment after a lost response', async (t) => {
  const fixture = scratch();
  t.after(() => fixture.done());
  fixedClock();
  let shipment;
  const hub = fakeHub({ calls: {
    'hermes.track_purchase_lines': (input) => {
      shipment = { status: 'done', request_id: input.request_id, result: { uri: 'hoard://hermes/shipment/sample', locator: 'parcel:2', revision: 'r2' },
        outputs: [], details: {} };
      return { __error: 'Response lost', status: 504 };
    },
    'hermes.family_delivery_get': () => shipment,
  } });
  const order = await prepareOrder();
  const input = { purchase_id: order.id, currency: 'EUR', order_ref: 'sample-order',
    project: { uri: 'hoard://atlas/project/sample', revision: 'r1' } };
  const first = await callTool('menu_purchase_track', input);
  assert.equal(first.delivery.retryable, true);
  const [send] = hub.log.calls.filter(({ tool }) => tool === 'track_purchase_lines');
  const [line] = send.args.payload.lines;
  assert.deepEqual([send.args.v, send.args.origin.uri, send.args.origin.revision], [1, order.uri, '1']);
  assert.deepEqual([line.quantity, line.unit, line.item.locator], [3, 'ud', `line:${line.line_id}`]);
  const recovered = await callTool('menu_purchase_retry', { purchase_id: order.id, request_id: first.delivery.request_id });
  assert.deepEqual(recovered.delivery, shipment);
  assert.deepEqual((await callTool('menu_purchase_get', { purchase_id: order.id })).purchase.handoffs[0].result, shipment.result);
  assert.equal(hub.log.calls.filter(({ tool }) => tool === 'track_purchase_lines').length, 1);
});

test('payment reconciliation attaches the versioned linked receipt and keeps its exact address', async (t) => {
  const fixture = scratch();
  t.after(() => fixture.done());
  fixedClock();
  const movement = { uri: 'hoard://ledger/tx/sample', revision: 'r2' };
  const hub = fakeHub({ calls: {
    'ledger.reconcile_purchase': ({ request_id }) => ({ status: 'done', request_id, result: movement, outputs: [],
      details: { matched_minor: 425, remaining_minor: 0 } }),
  } });
  const order = await prepareOrder();
  const { ticket } = await callTool('ticket_import_text', { text: 'MERCADONA\n10/09/2026\n3 MANZANA 4,25\nTOTAL 4,25', use_model: false });
  const { purchase } = await callTool('menu_purchase_link_ticket', { purchase_id: order.id, ticket_id: ticket.id });
  const [linked] = purchase.tickets;
  const input = {
    purchase_id: order.id, ticket_id: ticket.id, movement, currency: 'EUR',
    project: { uri: 'hoard://atlas/project/sample', revision: 'r1' },
    lines: [{ line_id: order.lines[0].line_id, received: 3, paid_minor: 425 }],
  };
  const first = await callTool('menu_purchase_reconcile', input);
  assert.deepEqual((await callTool('menu_purchase_reconcile', input)).delivery, first.delivery);
  const calls = hub.log.calls.filter(({ tool }) => tool === 'reconcile_purchase');
  assert.equal(calls.length, 1);
  assert.equal(linked.reference.uri, `hoard://cookhoard/ticket/${ticket.id}`);
  assert.ok(linked.reference.revision);
  assert.deepEqual(calls[0].args.payload.document, linked.reference);
  assert.deepEqual(first.purchase.handoffs[0].document, linked.reference);
});

test('movement candidates use the stored reference and the currency of the expense account', async (t) => {
  const fixture = scratch();
  t.after(() => fixture.done());
  const charge = { id: 'charge/sample', date: '2026-09-10', counterparty: 'Fixture Produce',
    account_id: 'sample-eur', account_name: 'Fixture bank', amount_cents: -425, updated_at: '2026-09-10T09:00:00Z' };
  const hub = fakeHub({ calls: {
    'ledger.list_entries': () => ({ items: [charge, { ...charge, id: 'transfer', transfer_id: 'sample-transfer' },
      { ...charge, id: 'income', amount_cents: 425 }, { ...charge, id: 'different-currency', account_id: 'sample-usd' }] }),
    'ledger.list_accounts': () => ({ accounts: [{ id: 'sample-eur', currency: 'EUR' }, { id: 'sample-usd', currency: 'USD' }] }),
  } });
  assert.deepEqual(await callTool('menu_purchase_movement_candidates', { query: 'Fixture Produce', currency: 'EUR' }), {
    movements: [{
      reference: { uri: 'hoard://ledger/tx/charge%2Fsample', revision: '2026-09-10T09:00:00Z' },
      date: '2026-09-10', label: 'Fixture Produce', account: 'Fixture bank', currency: 'EUR', amount_minor: 425,
    }],
  });
  assert.equal(hub.log.calls.find(({ tool }) => tool === 'list_entries').args.text, 'Fixture Produce');
});

test('the reconciliation queue lists unassigned receipts and leaves in-flight payments out', async (t) => {
  const fixture = scratch();
  t.after(() => fixture.done());
  fixedClock();
  const movement = { uri: 'hoard://ledger/tx/sample', revision: 'r2' };
  fakeHub({ calls: {
    'ledger.reconcile_purchase': ({ request_id }) => ({ status: 'pending', request_id, job_id: 'sample-job' }),
    'ledger.family_delivery_get': ({ request_id }) => ({ status: 'done', request_id, result: movement, outputs: [],
      details: { matched_minor: 350, remaining_minor: 0 } }),
  } });
  const order = await prepareOrder();
  const { line_id } = order.lines[0];
  const queue = () => callTool('menu_purchase_list', { status: 'unreconciled', query: 'manzana' });
  assert.deepEqual((await queue()).purchases, []);
  await callTool('menu_purchase_receive', { purchase_id: order.id, line_id, quantity: 2 });
  assert.deepEqual((await queue()).purchases.map(({ id, payment }) => [id, payment]),
    [[order.id, { unassigned_lines: 1, in_progress: false, completed: false }]]);
  const { purchase, delivery } = await callTool('menu_purchase_reconcile', {
    purchase_id: order.id, movement, currency: 'EUR', project: { uri: 'hoard://atlas/project/sample', revision: 'r1' },
    lines: [{ line_id, received: 2, paid_minor: 350 }],
  });
  assert.deepEqual(purchase.payment, { unassigned_lines: 0, in_progress: true, completed: false });
  assert.deepEqual((await queue()).purchases, []);
  const confirmed = await callTool('menu_purchase_retry', { purchase_id: order.id, request_id: delivery.request_id });
  assert.deepEqual(confirmed.purchase.payment, { unassigned_lines: 0, in_progress: false, completed: true });
  await callTool('menu_purchase_receive', { purchase_id: order.id, line_id, quantity: 1 });
  assert.deepEqual((await queue()).purchases[0].payment, { unassigned_lines: 1, in_progress: false, completed: true });
});

test('payment reconciliation sends received quantities and preserves the movement and exact minor amounts', async (t) => {
  const fixture = scratch();
  t.after(() => fixture.done());
  fixedClock();
  const movement = { uri: 'hoard://ledger/tx/sample', locator: 'line:paid', revision: 'r2' };
  const hub = fakeHub({ calls: {
    'ledger.reconcile_purchase': ({ request_id, payload }) => {
      const matched = payload.lines[0].paid_minor;
      return { status: 'done', request_id, result: movement, outputs: [],
        details: { matched_minor: matched, remaining_minor: matched === 350 ? 150 : 0 } };
    },
  } });
  const order = await prepareOrder();
  const { line_id } = order.lines[0];
  const entry = { purchase_id: order.id, line_id };
  const args = { purchase_id: order.id, movement, currency: 'EUR', project: { uri: 'hoard://atlas/project/sample', revision: 'r1' } };
  await callTool('menu_purchase_receive', { ...entry, quantity: 2 });
  const partial = { ...args, lines: [{ line_id, received: 2, paid_minor: 350 }] };
  const first = await callTool('menu_purchase_reconcile', partial);
  assert.deepEqual((await callTool('menu_purchase_reconcile', partial)).delivery, first.delivery);
  assert.deepEqual(first.delivery.details, { matched_minor: 350, remaining_minor: 150 });
  await callTool('menu_purchase_receive', { ...entry, quantity: 1 });
  const final = await callTool('menu_purchase_reconcile', { ...args, lines: [{ line_id, received: 1, paid_minor: 150 }] });
  assert.deepEqual(final.purchase.handoffs.at(-1).result, movement);
  assert.equal(final.purchase.lines[0].outstanding_payment_qty, 0);
  assert.deepEqual(hub.log.calls.filter(({ tool }) => tool === 'reconcile_purchase').map(({ args: { payload } }) => {
    const [line] = payload.lines;
    return [payload.currency, line.received, line.paid_minor, line.unit, line.item.locator];
  }), [['EUR', 2, 350, 'ud', `line:${line_id}`], ['EUR', 1, 150, 'ud', `line:${line_id}`]]);
});

test('a free-text line sent by another app can be ordered and received into the pantry', async (t) => {
  const fixture = scratch();
  t.after(() => fixture.done());
  fixedClock();
  fakeHub();
  await callTool('shopping_add_lines', { items: [{ name: 'Fixture tape', qty: 4, unit: 'ud' }] });
  const { purchase } = await callTool('shopping_purchase_prepare');
  const [line] = purchase.lines;
  const shipment = { uri: 'hoard://hermes/shipment/fixture', locator: 'receipt:one', revision: '1' };
  const delivery = { v: 1, request_id: 'tape-one', flow_id: purchase.id, origin: shipment, scope: { sphere: 'personal' },
    project: { uri: 'hoard://atlas/project/fixture', revision: '1' },
    payload: { shipment, received_at: '2026-12-16T10:00:00+01:00', place: { uri: 'hoard://cookhoard/pantry-place/despensa', revision: '1' },
      lines: [{ line_id: line.line_id, item: { uri: purchase.uri, revision: '1' }, quantity: 3, unit: 'ud' }] } };
  assert.equal((await callTool('receive_delivery_lines', delivery)).status, 'done');
  const current = (await callTool('menu_purchase_get', { purchase_id: purchase.id })).purchase.lines[0];
  assert.deepEqual([current.received, current.pending], [3, 1]);
  const [stock] = (await callTool('pantry_list')).items;
  assert.deepEqual([stock.name, stock.qty, stock.location], ['Fixture tape', 3, 'despensa']);
});

test('a payment refused by the destination is sent again when asked with the same amounts', async (t) => {
  const fixture = scratch();
  t.after(() => fixture.done());
  fixedClock();
  const order = await prepareOrder();
  await callTool('menu_purchase_receive', { purchase_id: order.id, line_id: order.lines[0].line_id, quantity: 2 });
  const movement = { uri: 'hoard://ledger/tx/fixture', revision: '1' };
  const answers = [
    (args) => ({ status: 'failed', request_id: args.request_id, code: 'amount_exceeds_movement', retryable: false }),
    (args) => ({ status: 'done', request_id: args.request_id, result: movement, outputs: [], details: { matched_minor: 300, remaining_minor: 0 } }),
  ];
  fakeHub({ calls: { 'ledger.reconcile_purchase': (args) => answers.shift()(args) } });
  const input = { purchase_id: order.id, currency: 'EUR', movement, project: { uri: 'hoard://atlas/project/fixture', revision: '1' },
    lines: [{ line_id: order.lines[0].line_id, received: 2, paid_minor: 300 }] };
  assert.equal((await callTool('menu_purchase_reconcile', input)).delivery.code, 'amount_exceeds_movement');
  const second = await callTool('menu_purchase_reconcile', input);
  assert.equal(second.delivery.status, 'done');
  assert.equal(second.purchase.handoffs.length, 1);
});

test('payments sent by another app close the same lines here', async (t) => {
  const fixture = scratch();
  t.after(() => fixture.done());
  fixedClock();
  const order = await prepareOrder();
  const [line] = order.lines;
  await callTool('menu_purchase_receive', { purchase_id: order.id, line_id: line.line_id, quantity: 3 });
  const movement = 'hoard://ledger/tx/fixture';
  let online = true;
  fakeHub({ calls: { 'ledger.purchase_line_payments': ({ line_ids }) => (online
    ? { lines: line_ids.map((line_id) => ({ line_id, payments: [{ request_id: 'parcel-one', movement, origin: { uri: 'hoard://hermes/shipment/one', revision: '1' },
      currency: 'EUR', received: 2, unit: 'ud', paid_minor: 400, created_at: '2026-12-16T10:00:00Z' }] })) }
    : { __error: 'down', status: 503 }) } });
  const { synced, purchase } = await callTool('menu_purchase_sync_payments', { purchase_id: order.id });
  assert.equal(synced, true);
  assert.equal(purchase.lines[0].outstanding_payment_qty, 1);
  assert.deepEqual(purchase.outside_payments.map(({ request_id, paid_minor }) => [request_id, paid_minor]), [['parcel-one', 400]]);
  online = false;
  const again = await callTool('menu_purchase_sync_payments', { purchase_id: order.id });
  assert.deepEqual([again.synced, again.purchase.lines[0].outstanding_payment_qty], [false, 1]);
  await assert.rejects(callTool('menu_purchase_reconcile', { purchase_id: order.id, currency: 'EUR', movement: { uri: movement, revision: '1' },
    project: { uri: 'hoard://atlas/project/fixture', revision: '1' }, lines: [{ line_id: line.line_id, received: 2, paid_minor: 400 }] }), { code: 'purchase_paid_quantity' });
});
