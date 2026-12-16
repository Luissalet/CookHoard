import { createHash, randomUUID } from 'node:crypto';
import { PLACES, SHOP_UNITS, addDays, addQuantities, canonicalUnit, fold, isoDay, isShoppingPending, knownId, ingredientInfo, lineCost, priceFor, round2, purchaseAmounts, resolveName, setPantryItem } from '@cookhoard/core';
import { now, nowIso, today } from '../clock.mjs';
import { callApp } from '../hub.mjs';
import { readKitchen, updateKitchen } from '../store.mjs';
import { parse as parseFamilyUri } from '../hoard-commons/fam-open.js';
import * as famRelated from '../hoard-commons/fam-related.js';
import { amountLeft, cleanAmount, fail, freshWeek, lexOf, menuPurchaseLinePending, menuPurchaseOpen, menuPurchaseStatus, menuWeek, menuWeekArg, nameOf, purchaseMerchant, tool, z } from './common.mjs';
import { menuPreview } from './menu-shopping.mjs';
import { shoppingEntries } from './pantry.mjs';

const compatibleAmount = (quantity, from, to) => addQuantities({ quantity: 0, unit: to }, { quantity, unit: from })?.quantity ?? null;
const findStock = (state, id) => state.shopping.find(({ ingredientId }) => ingredientId === id);
export const findPurchase = (state, id) => state.menuPurchases?.find((order) => order.id === id);
export const purchaseUri = (id) => `hoard://cookhoard/menu-purchase/${encodeURIComponent(id)}`;
export function purchaseRelatedQuery(order) {
  const names = [...new Set(order.lines.map(({ name }) => name).filter(Boolean))].slice(0, 6);
  return { uri: purchaseUri(order.id), title: purchaseMerchant(order).reference || null, text: names.join(', ') || null,
    scope: famRelated.ALL_SCOPE ?? order.handoffs?.at(-1)?.request.scope ?? { sphere: 'personal' } };
}

const pantryItemUri = (id) => `hoard://cookhoard/pantry-item/${encodeURIComponent(id)}`;
const pantryPlaceUri = (place) => `hoard://cookhoard/pantry-place/${place}`;
const ticketUri = (id) => `hoard://cookhoard/ticket/${encodeURIComponent(id)}`;
const digest = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const ticketRef = (ticket) => ({ uri: ticketUri(ticket.id), revision: digest([ticket.hash, ticket.lines]) });
const familyRef = z.object({ uri: z.string(), locator: z.string().optional(), revision: z.string() });
const familyScope = z.object({ sphere: z.string(), project: z.string().optional(), world: z.string().optional() });
const envelope = { v: z.literal(1), request_id: z.string(), flow_id: z.string(), origin: familyRef, scope: familyScope, project: familyRef };
const currency = z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/);
const outbound = { purchase_id: z.string(), project: familyRef, scope: familyScope.default({ sphere: 'personal' }), currency };
const manualDeliveryLine = z.object({ line_id: z.string(), quantity: z.number().positive() });
const deliveryDay = z.iso.date().optional();
const quantityLine = z.object({ line_id: z.string(), item: familyRef, quantity: z.number().positive(), unit: z.string() });
const shipmentPackage = z.object({
  tracking_number: z.string().trim(),
  label: z.string().trim().optional(),
  carrier: z.string().trim().optional(),
  lines: z.array(z.object({ line_id: z.string(), quantity: z.number().positive() })),
});
const paymentLine = z.object({ line_id: z.string(), received: z.number().positive(), paid_minor: z.number().int().positive() });
const failed = (request_id, code, retryable = false) => ({ status: 'failed', request_id, code, retryable });
const findDelivery = (state, id) => state.familyDeliveries?.find((delivery) => delivery.request_id === id);
const purchaseRef = (order, locator) => ({ uri: purchaseUri(order.id), ...(locator ? { locator } : {}), revision: String(order.revision) });
const purchaseItemRef = (order, line) => purchaseRef(order, `line:${line.line_id}`);
const purchaseReceiptRef = (id, kind, requestId, revision) => ({
  uri: purchaseUri(id), locator: `receipt:${kind}:${requestId}`, revision,
});
const destinations = { track_purchase_lines: 'hermes', reconcile_purchase: 'ledger' };
const deliveryResponse = z.discriminatedUnion('status', [
  z.object({ status: z.literal('done'), request_id: z.string(), result: familyRef, outputs: z.array(familyRef), details: z.record(z.string(), z.unknown()) }),
  z.object({ status: z.literal('pending'), request_id: z.string(), job_id: z.string() }),
  z.object({ status: z.literal('failed'), request_id: z.string(), code: z.string(), retryable: z.boolean() }),
]);

function estimatedSubtotal(costs) {
  const priced = costs.filter(Number.isFinite);
  return {
    subtotal: costs.length && !priced.length ? null : round2(priced.reduce((total, cost) => total + cost, 0)),
    missing: costs.length - priced.length,
  };
}

function receivedLines(order, lines, revision) {
  return lines.flatMap(({ line_id, quantity, unit }) => {
    const line = order.lines.find((entry) => entry.line_id === line_id);
    return line ? [{ line_id, name: line.name, quantity, unit: unit ?? line.unit,
      item: { uri: pantryItemUri(line.ingredient_id), revision } }] : [];
  });
}

export function purchaseReceipts(state, order) {
  const deliveries = (state.familyDeliveries ?? []).filter((entry) => entry.purchase_ids.includes(order.id))
    .map(({ request_id, shipment, received_at, response }) => ({ request_id, shipment, received_at, result: response.result,
      reference: purchaseReceiptRef(order.id, 'family', request_id, response.result.revision),
      lines: receivedLines(order, response.details.applied, response.result.revision) }));
  const receipts = (order.receipts ?? []).map(({ request_id, received_at, received_on, revision, place, lines }) => ({
    request_id, received_at, ...(received_on ? { received_on } : {}), place, result: place ? { uri: pantryPlaceUri(place), revision } : null,
    reference: purchaseReceiptRef(order.id, 'manual', request_id, revision),
    lines: receivedLines(order, lines, revision),
  }));
  const withArchive = (receipt) => {
    const archive_uri = order.receipt_archives?.[receipt.reference.locator];
    return archive_uri ? { ...receipt, archive_uri } : receipt;
  };
  return { deliveries: deliveries.map(withArchive), receipts: receipts.map(withArchive) };
}

function purchaseView(state, order) {
  const { deliveries, receipts } = purchaseReceipts(state, order);
  const handoffs = (order.handoffs ?? []).map(({ operation, request, response }) => ({
    operation, request_id: request.request_id, status: response?.status ?? 'pending', currency: request.payload.currency,
    ...(request.payload.document ? { document: request.payload.document } : {}),
    ...(request.payload.packages ? { packages: request.payload.packages } : {}),
    ...(response?.status === 'done' ? { result: response.result, details: response.details } : {}),
    ...(response?.status === 'failed' ? { code: response.code, retryable: response.retryable, ...(response.detail ? { detail: response.detail } : {}) } : {}),
  }));
  const lastRequest = order.handoffs?.at(-1)?.request;
  const tickets = (order.tickets ?? []).map(({ ticket_id, lines }) => {
    const ticket = state.tickets.find((entry) => entry.id === ticket_id);
    return { ticket_id, uri: ticketUri(ticket_id), store: ticket?.store ?? null, date: ticket?.date ?? null,
      lines: lines.length, total: ticket?.total ?? null, ...(ticket ? { reference: ticketRef(ticket) } : {}) };
  });
  const menu_date = order.source ? null : addDays(order.week, order.days[0] - 1);
  const rootId = order.parent_id ?? order.id;
  const related_orders = (state.menuPurchases ?? []).filter((entry) => entry.id !== order.id && (entry.id === rootId || entry.parent_id === rootId))
    .map((entry) => ({ id: entry.id, original: entry.id === rootId, status: menuPurchaseStatus(entry) }));
  const lines = order.lines.map((line) => {
    const stock = findStock(state, line.ingredient_id);
    const available = !stock?.checked ? 0 : stock.qty == null ? null : compatibleAmount(stock.qty, stock.unit, line.unit);
    const outstanding = unpaidQuantity(order, line);
    return { ...line, pending: menuPurchaseLinePending(line), closed: line.closed_pending ? amountLeft(line.quantity, line.received) : 0,
      outstanding_payment_qty: outstanding, ticket_payment: ticketPayment(order, line, outstanding),
      missing: order.source ? menuPurchaseLinePending(line) : available === null ? null : amountLeft(line.required, available) };
  });
  const payments = handoffs.filter(({ operation }) => operation === 'reconcile_purchase');
  const outside_payments = outsidePayments(order);
  const payment = {
    unassigned_lines: lines.filter(({ outstanding_payment_qty }) => outstanding_payment_qty > 0).length,
    in_progress: payments.some(({ status, retryable }) => status === 'pending' || status === 'failed' && retryable),
    completed: outside_payments.length > 0 || payments.some(({ status }) => status === 'done'),
  };
  const uri = purchaseUri(order.id);
  return { ...order, payments: undefined, outside_payments, uri, receiving_uri: `${uri}#receive`, status: menuPurchaseStatus(order), merchant: purchaseMerchant(order), menu_date,
    deliveries, receipts, handoffs, tickets, related_orders, lines, payment,
    project: lastRequest?.project, project_scope: lastRequest?.scope };
}

function ticketPayment(order, line, outstanding) {
  if (!outstanding || outstanding !== line.received) return null;
  const priced = (order.tickets ?? []).flatMap((ticket) => ticket.lines.filter((entry) => entry.line_id === line.line_id && entry.paid_minor > 0));
  if (!priced.length) return null;
  const quantity = cleanAmount(priced.reduce((sum, entry) => sum + entry.quantity, 0));
  if (quantity > outstanding) return null;
  return { quantity, paid_minor: priced.reduce((sum, entry) => sum + entry.paid_minor, 0), currency: 'EUR' };
}

function usedTicketLines(state) {
  const used = new Map();
  for (const order of state.menuPurchases ?? []) {
    for (const ticket of order.tickets ?? []) {
      if (!used.has(ticket.ticket_id)) used.set(ticket.ticket_id, new Set());
      for (const line of ticket.lines) used.get(ticket.ticket_id).add(line.ticket_line_id);
    }
  }
  return used;
}

function matchTicketLines(order, ticket, used) {
  const lines = new Map(order.lines.map((line) => [line.ingredient_id, line]));
  return ticket.lines.flatMap((entry) => {
    const line = lines.get(entry.ingredientId);
    if (!line || entry.status !== 'applied' || used?.has(entry.id)) return [];
    const stock = purchaseAmounts(entry);
    const quantity = compatibleAmount(stock.qty, stock.unit, line.unit);
    if (!(quantity > 0)) return [];
    return [{ ticket_line_id: entry.id, line_id: line.line_id, quantity: cleanAmount(quantity),
      paid_minor: Number.isFinite(entry.total) ? Math.round(entry.total * 100) : null }];
  });
}

function unpaidQuantity(order, line) {
  // Payments read from the accounts app count whichever app sent them; our own requests fill in what it has not confirmed yet.
  const confirmed = order.payments?.lines[line.line_id] ?? [];
  const known = new Set(confirmed.map(({ request_id }) => request_id));
  let assigned = confirmed.reduce((total, { received, unit }) => total + (compatibleAmount(received, unit, line.unit) ?? 0), 0);
  for (const { operation, request, response } of order.handoffs ?? []) {
    if (operation !== 'reconcile_purchase' || known.has(request.request_id) || (response?.status === 'failed' && !response.retryable)) continue;
    for (const item of request.payload.lines) {
      if (item.line_id === line.line_id) assigned += item.received;
    }
  }
  return Math.max(0, cleanAmount(line.received - assigned));
}

/** Payments of this order that another app sent to the accounts, one row per request. */
function outsidePayments(order) {
  const own = new Set((order.handoffs ?? []).map(({ request }) => request.request_id));
  const rows = new Map();
  for (const payments of Object.values(order.payments?.lines ?? {})) {
    for (const { request_id, movement, origin, currency, paid_minor, created_at } of payments) {
      if (own.has(request_id)) continue;
      const row = rows.get(request_id) ?? { request_id, movement, origin, currency, paid_minor: 0, created_at };
      row.paid_minor += paid_minor;
      rows.set(request_id, row);
    }
  }
  return [...rows.values()];
}

/** Ask the accounts app what is already paid for these lines. Leaves the order as it was when there is no answer. */
async function syncPayments(purchaseId) {
  const order = findPurchase(readKitchen(), purchaseId);
  if (!order) fail('No se encuentra el pedido.', { status: 404 });
  const answer = await callApp('ledger', 'purchase_line_payments', { line_ids: order.lines.map(({ line_id }) => line_id) }, { timeoutMs: 4000 });
  if (!answer.ok || !Array.isArray(answer.result?.lines)) return false;
  const lines = Object.fromEntries(answer.result.lines.filter(({ payments }) => payments?.length).map(({ line_id, payments }) => [line_id, payments]));
  updateKitchen((state) => {
    const current = findPurchase(state, purchaseId);
    if (!current || JSON.stringify(current.payments?.lines ?? {}) === JSON.stringify(lines)) return null;
    current.payments = { checked_at: nowIso(), lines };
    return state;
  });
  return true;
}

function plannedLines(rows, purchaseId) {
  const grouped = new Map();
  for (const { ingredient_id, name, unit, required, missing } of rows) {
    if (grouped.get(ingredient_id) === null) continue;
    const before = grouped.get(ingredient_id);
    const needed = before && required != null ? compatibleAmount(required, unit, before.unit) : required;
    const deficit = before && missing != null ? compatibleAmount(missing, unit, before.unit) : missing;
    if (needed == null || deficit == null || !SHOP_UNITS.includes(unit)) {
      grouped.set(ingredient_id, null);
      continue;
    }
    if (before) {
      before.required = cleanAmount(before.required + needed);
      before.quantity = cleanAmount(before.quantity + deficit);
    } else {
      grouped.set(ingredient_id, { line_id: `${purchaseId}:${ingredient_id}`, ingredient_id, name, unit, required, quantity: missing, received: 0 });
    }
  }
  return [...grouped.values()].filter((line) => line && line.quantity > 0);
}

function committedFor(order, { ingredient_id, unit }, includeReceived) {
  const match = order.lines.find((line) => line.ingredient_id === ingredient_id);
  if (!match) return 0;
  const quantity = menuPurchaseLinePending(match) + (includeReceived ? match.received : 0);
  return compatibleAmount(quantity, match.unit, unit) ?? 0;
}

export function prepareShoppingPurchase(source, rowsOf) {
  const date = now();
  const id = randomUUID();
  const skipped = new Set();
  let order;
  let covered = false;
  const state = updateKitchen((current) => {
    const rows = rowsOf(current, skipped);
    const requested = plannedLines(rows, id);
    const included = new Set(requested.map((line) => line.ingredient_id));
    for (const row of rows) {
      if (!included.has(row.ingredient_id)) skipped.add(row.name);
    }
    if (!requested.length) return null;
    const active = (current.menuPurchases ?? []).filter((entry) => entry.source?.kind === source.kind
      && entry.source.uri === source.uri && menuPurchaseOpen(menuPurchaseStatus(entry)));
    // The live list already subtracts receipts. Archived quantities remain fixed.
    const includeReceived = source.kind === 'document';
    const lines = requested.flatMap((line) => {
      const coveredAmount = active.reduce((total, entry) => total + committedFor(entry, line, includeReceived), 0);
      const quantity = amountLeft(line.quantity, coveredAmount);
      return quantity ? [{ ...line, quantity }] : [];
    });
    if (!lines.length) {
      covered = true;
      order = active.findLast((entry) => requested.every((line) => !amountLeft(line.quantity, committedFor(entry, line, includeReceived))));
      return null;
    }
    order = { id, revision: 1, week: menuWeek(date), days: [], source: { ...source, date: isoDay(date) }, lines };
    (current.menuPurchases ??= []).push(order);
    return current;
  });
  return { purchase: order ? purchaseView(state, order) : null, skipped: [...skipped], covered };
}

function purchaseRemainder(state, order) {
  const date = now();
  const selectable = ['current', 'next'].some((week) => menuWeek(date, week) === order.week);
  if (order.source || !selectable || !freshWeek(state, order.week)) return { status: 'unavailable', rows: [], check: [] };
  const preview = menuPreview(state, order.days, order.week);
  const deficits = plannedLines(preview.rows, order.id);
  const measuredIds = new Set(deficits.map(({ ingredient_id }) => ingredient_id));
  const check = [...new Set(preview.rows.filter(({ ingredient_id, status, missing }) =>
    status === 'check_stock' || status === 'unknown_required_quantity' || (missing > 0 && !measuredIds.has(ingredient_id)),
  ).map(({ name }) => name))];
  const pending = new Map();
  for (const purchase of state.menuPurchases ?? []) {
    if (purchase.week !== order.week || purchase.days.join(',') !== order.days.join(',')) continue;
    for (const line of purchase.lines) {
      const quantity = menuPurchaseLinePending(line);
      if (!quantity) continue;
      if (!pending.has(line.ingredient_id)) pending.set(line.ingredient_id, []);
      pending.get(line.ingredient_id).push({ quantity, unit: line.unit });
    }
  }
  const rows = deficits.map(({ ingredient_id, name, unit, required, quantity }) => {
    const incoming = cleanAmount((pending.get(ingredient_id) ?? []).reduce((sum, line) =>
      sum + (compatibleAmount(line.quantity, line.unit, unit) ?? 0), 0));
    return { ingredient_id, name, unit, required, missing: quantity, incoming, to_order: amountLeft(quantity, incoming) };
  });
  return { status: 'ok', rows, check };
}

function receiveStock(state, id, quantity, unit, date, place) {
  const receivedUnit = canonicalUnit(unit);
  if (!SHOP_UNITS.includes(receivedUnit)) fail('Indica una unidad de despensa compatible.', { code: 'purchase_unit' });
  const current = findStock(state, id);
  const pending = current?.toBuy ?? (current && !current.checked ? { qty: current.qty, unit: current.unit } : null);
  const stockUnit = current?.checked && current.qty != null ? current.unit ?? receivedUnit : receivedUnit;
  const received = compatibleAmount(quantity, receivedUnit, stockUnit);
  if (received === null) fail('La unidad recibida no coincide con la de la despensa.', { code: 'purchase_unit' });
  const { item } = setPantryItem(state, { ingredientId: id, qty: cleanAmount((current?.checked ? current.qty ?? 0 : 0) + received), unit: stockUnit,
    ...(place ? { location: place } : {}) }, date);
  if (pending?.qty && pending.unit) {
    const amount = compatibleAmount(quantity, receivedUnit, pending.unit);
    const remaining = amount === null ? pending.qty : cleanAmount(pending.qty - amount);
    if (remaining > 0) item.toBuy = { qty: remaining, unit: pending.unit };
    else delete item.toBuy;
  } else delete item.toBuy;
}

function receivePurchaseLine(state, order, line, quantity, unit, date, place) {
  const amount = compatibleAmount(quantity, unit, line.unit);
  if (amount === null) fail('La unidad recibida no coincide con la del pedido.', { code: 'purchase_unit' });
  receiveStock(state, line.ingredient_id, quantity, unit, date, place);
  const stock = findStock(state, line.ingredient_id);
  if (!stock.name && !knownId(line.ingredient_id, lexOf(state))) stock.name = line.name;
  line.received = cleanAmount(line.received + amount);
  order.revision += 1;
}

function recordManualDelivery({ purchase_id, request_id = randomUUID(), lines, place, received_on }) {
  const state = updateKitchen((current) => {
    const order = findPurchase(current, purchase_id);
    if (!order) fail('No se encuentra el pedido.', { status: 404 });
    if (order.receipts?.some((receipt) => receipt.request_id === request_id)) return null;
    const date = received_on ?? today();
    for (const { line_id, quantity } of lines) {
      const line = order.lines.find((entry) => entry.line_id === line_id);
      if (!line) fail('No se encuentra la línea del pedido.', { status: 404 });
      receivePurchaseLine(current, order, line, quantity, line.unit, date, place);
    }
    const revision = String(order.revision);
    (order.receipts ??= []).push({ request_id, received_at: nowIso(), received_on, revision, place, lines });
    return current;
  });
  const purchase = purchaseView(state, findPurchase(state, purchase_id));
  return { purchase, receipt: purchase.receipts.find((receipt) => receipt.request_id === request_id) };
}

function receiveDelivery(input) {
  const { request_id, payload, ...context } = input;
  const { place, lines, received_at, shipment } = payload;
  const fingerprint = digest(input);
  let response;
  try {
    updateKitchen((state) => {
      const previous = findDelivery(state, request_id);
      if (previous) {
        response = previous.fingerprint === fingerprint ? previous.response : failed(request_id, 'request_mismatch');
        return null;
      }

      const target = parseFamilyUri(place.uri);
      if (target?.app !== 'cookhoard' || target.kind !== 'pantry-place' || !PLACES.includes(target.id)) {
        fail('Ubicación de despensa desconocida.', { code: 'unknown_place' });
      }
      const date = isoDay(new Date(received_at));
      const purchaseIds = new Set();
      const items = new Set();
      for (const { line_id, item, quantity, unit } of lines) {
        const order = state.menuPurchases?.find((entry) => entry.lines.some((line) => line.line_id === line_id));
        const line = order?.lines.find((entry) => entry.line_id === line_id);
        const address = parseFamilyUri(item.uri);
        const id = line?.ingredient_id ?? (address?.app === 'cookhoard' && address.kind === 'pantry-item' ? address.id : null);
        // Order and shopping lines may be free text: the id is enough to add them to the pantry.
        if (!id || !(line || findStock(state, id) || knownId(id, lexOf(state)))) fail('Ingrediente de la entrega desconocido.', { code: 'unknown_ingredient' });
        if (line) {
          receivePurchaseLine(state, order, line, quantity, unit, date, target.id);
          purchaseIds.add(order.id);
        } else receiveStock(state, id, quantity, unit, date, target.id);
        items.add(id);
      }
      const revision = randomUUID();
      const [first] = items;
      response = { status: 'done', request_id, result: { uri: pantryPlaceUri(target.id), ...(items.size === 1 ? { locator: `item:${first}` } : {}), revision },
        outputs: [...items].map((id) => ({ uri: pantryItemUri(id), revision })),
        details: { applied: lines, receipts: [...purchaseIds].map((id) => purchaseReceiptRef(id, 'family', request_id, revision)) } };
      const { flow_id, origin, project, scope } = context;
      (state.familyDeliveries ??= []).push({ request_id, fingerprint, purchase_ids: [...purchaseIds], shipment, origin, project, flow_id, scope, received_at, response });
      return state;
    });
  } catch (problem) {
    if (problem.code && problem.status === 400) return failed(request_id, problem.code);
    throw problem;
  }
  return response;
}

function trackedShipment(order) {
  return order.handoffs?.findLast(({ operation, response }) =>
    operation === 'track_purchase_lines' && response?.status === 'done')?.response.result;
}

function findHandoff(order, requestId) {
  return order.handoffs?.find((entry) => entry.request.request_id === requestId);
}

function readResponse(answer, requestId) {
  if (!answer.ok) return null;
  const parsed = deliveryResponse.safeParse(answer.result);
  return parsed.success && parsed.data.request_id === requestId ? parsed.data : null;
}

async function dispatchHandoff(purchaseId, handoff, retry) {
  const { operation, request } = handoff;
  const terminal = (response) => response?.status === 'done' || (response?.status === 'failed' && !response.retryable);
  if (terminal(handoff.response)) {
    const state = readKitchen();
    return { delivery: handoff.response, purchase: purchaseView(state, findPurchase(state, purchaseId)) };
  }
  const app = destinations[operation];
  const requestId = request.request_id;
  let response = null;
  if (retry) {
    response = readResponse(await callApp(app, 'family_delivery_get', { request_id: requestId }, { timeoutMs: 3000 }), requestId);
  }
  if (!response || (response.status === 'failed' && response.retryable)) {
    const answer = await callApp(app, operation, request, { timeoutMs: 12000 });
    response = readResponse(answer, requestId)
      ?? { ...failed(requestId, 'destination_unavailable', true), ...(answer.why ? { detail: answer.why } : {}) };
  }
  const state = updateKitchen((current) => {
    const stored = findHandoff(findPurchase(current, purchaseId), requestId);
    if (terminal(stored.response)) {
      response = stored.response;
      return null;
    }
    stored.response = response;
    return current;
  });
  return { delivery: response, purchase: purchaseView(state, findPurchase(state, purchaseId)) };
}

function startHandoff(operation, { purchase_id, project, scope }, key, buildPayload) {
  const requestId = `${purchase_id}:${operation}:${digest({ project, scope, key })}`;
  let handoff;
  let retry = false;
  updateKitchen((current) => {
    const order = findPurchase(current, purchase_id);
    if (!order) fail('No se encuentra el pedido.', { status: 404 });
    handoff = findHandoff(order, requestId);
    const rejected = handoff?.response?.status === 'failed' && !handoff.response.retryable;
    if (handoff && !rejected) {
      retry = true;
      return null;
    }
    // A rejected request changed nothing at the destination, so asking again sends it with the current data.
    if (rejected) order.handoffs = order.handoffs.filter((entry) => entry !== handoff);
    handoff = { operation, request: { v: 1, request_id: requestId, flow_id: purchase_id, origin: purchaseRef(order), scope, project, payload: buildPayload(order, current) } };
    (order.handoffs ??= []).push(handoff);
    return current;
  });
  return dispatchHandoff(purchase_id, handoff, retry);
}

export const PURCHASE_TOOLS = [
  tool({ name: 'menu_purchase_prepare', idempotent: true, schema: z.object({ week: menuWeekArg, days: z.array(z.number().int()).optional() }),
    description: 'Prepare an order for the measured deficits of chosen menu days. Preparar pedido del menú.\nKeeps the days, scaled amounts and units. Reopens an unfinished order for the same days.\nSinónimos: pedir la compra, pedido del menú, preparar pedido',
    run: ({ week: selection, days }) => {
      const week = menuWeek(now(), selection);
      const id = randomUUID();
      let order;
      const state = updateKitchen((current) => {
        const preview = menuPreview(current, days, week);
        const lines = plannedLines(preview.rows, id);
        const active = preview.purchase && menuPurchaseOpen(preview.purchase.status) ? findPurchase(current, preview.purchase.id) : null;
        if (active) {
          order = active;
          return null;
        }
        if (!lines.length) return null;
        order = { id, revision: 1, week, days: preview.days, lines };
        (current.menuPurchases ??= []).push(order);
        return current;
      });
      return { purchase: order ? purchaseView(state, order) : null };
    } }),
  tool({ name: 'shopping_purchase_prepare', idempotent: true,
    schema: z.object({ ingredient_ids: z.array(z.string()).optional(), store: z.string().trim().optional() }),
    description: 'Prepare an order from selected shopping-list items. Preparar pedido de la lista.\nKeeps shopping and stock unchanged. Subtracts open quantities already ordered from the list and keeps the optional store.\nSinónimos: pedir la lista, preparar pedido de una tienda, comprar por pedido',
    run: ({ ingredient_ids, store }) => prepareShoppingPurchase({ kind: 'shopping', ...(store ? { store } : {}) }, (state, skipped) => {
      const selected = ingredient_ids && new Set(ingredient_ids);
      return state.shopping.filter((item) => isShoppingPending(item) && (!selected || selected.has(item.ingredientId))).flatMap((item) => {
        const { qty, unit } = item.toBuy ?? item;
        const name = item.name || nameOf(state, item.ingredientId);
        if (!(qty > 0) || !unit) {
          skipped.add(name);
          return [];
        }
        return [{ ingredient_id: item.ingredientId, name, unit, required: qty, missing: qty }];
      });
    }) }),

  tool({ name: 'menu_purchase_repeat_received',
    schema: z.object({ purchase_id: z.string() }),
    description: 'Order the quantities that arrived in an earlier order. Repetir lo recibido de un pedido.\nKeeps the supplier and original order link. Opens an existing repeat while it is in progress. Stock changes when the new order is received.\nSinónimos: repetir compra recibida, volver a pedir, repetir pedido',
    run: ({ purchase_id }) => {
      const date = now();
      const id = randomUUID();
      const uri = purchaseUri(purchase_id);
      let order;
      const state = updateKitchen((current) => {
        const original = findPurchase(current, purchase_id);
        if (!original) fail('No se encuentra el pedido.', { status: 404 });
        order = current.menuPurchases.findLast((entry) => entry.source?.kind === 'repeat'
          && entry.source.uri === uri && menuPurchaseOpen(menuPurchaseStatus(entry)));
        if (order) return null;
        const lines = plannedLines(original.lines.map(({ ingredient_id, name, unit, received }) =>
          ({ ingredient_id, name, unit, required: received, missing: received })), id);
        if (!lines.length) return null;
        order = { id, revision: 1, week: menuWeek(date), days: [], lines,
          source: { kind: 'repeat', uri, date: isoDay(date), store: purchaseMerchant(original).name } };
        current.menuPurchases.push(order);
        return current;
      });
      return { purchase: order ? purchaseView(state, order) : null };
    } }),
  tool({ name: 'menu_purchase_list', readOnly: true,
    schema: z.object({ status: z.enum(['open', 'finished', 'unreconciled']).optional(), query: z.string().trim().optional() }),
    description: 'List orders prepared from the menu or shopping list. Consultar pedidos.\nFilter open, finished or unreconciled orders and find them by merchant, reference or ingredient.\nSinónimos: ver pedidos de cocina, buscar compras pedidas, pedidos pendientes',
    run: ({ status, query }) => {
      const state = readKitchen();
      const terms = fold(query).split(' ').filter(Boolean);
      const visible = (state.menuPurchases ?? []).toReversed().filter((order) => {
        if ((status === 'open' || status === 'finished') && menuPurchaseOpen(menuPurchaseStatus(order)) !== (status === 'open')) return false;
        if (!terms.length) return true;
        const { name, reference } = purchaseMerchant(order);
        const searchable = fold([name, reference, order.week, order.source?.date, order.expected_on,
          ...order.lines.map((line) => line.name)].join(' '));
        return terms.every((term) => searchable.includes(term));
      });
      const purchases = visible.map((order) => purchaseView(state, order));
      return { purchases: status === 'unreconciled' ? purchases.filter(({ payment }) => payment.unassigned_lines > 0) : purchases };
    } }),
  tool({ name: 'menu_purchase_get', readOnly: true, schema: z.object({ purchase_id: z.string() }),
    description: 'Read a menu order with ordered, received and missing quantities. Ver pedido de cocina.\nMenu deficits use current pantry stock. Shopping orders show the quantity still to arrive. Use receiving_uri to open the form for recording a delivery.\nSinónimos: cuánto pedí, cuánto llegó, qué falta para cocinar',
    run: ({ purchase_id }) => {
      const state = readKitchen();
      const order = findPurchase(state, purchase_id);
      if (!order) fail('No se encuentra el pedido.', { status: 404 });
      return { purchase: purchaseView(state, order) };
    } }),
  tool({ name: 'menu_purchase_estimate', readOnly: true, schema: z.object({ purchase_id: z.string(), store: z.string().trim().optional() }),
    description: 'Estimate ordered and outstanding purchase costs. Estimar el coste del pedido.\nUses the latest supplier price when available and the latest recorded price otherwise. Pass store to compare using only prices recorded at that store.\nSinónimos: estimar pedido, cuánto costará el pedido, coste pendiente de compra',
    run: ({ purchase_id, store: selectedStore }) => {
      const state = readKitchen();
      const order = findPurchase(state, purchase_id);
      if (!order) fail('No se encuentra el pedido.', { status: 404 });
      const store = selectedStore || purchaseMerchant(order).name;
      const ingredients = new Set(order.lines.map(({ ingredient_id }) => ingredient_id));
      const stores = [...new Set(state.priceBook.filter(({ ingredientId }) => ingredients.has(ingredientId))
        .map((point) => point.store))].sort((a, b) => a.localeCompare(b));
      const day = today();
      const lex = lexOf(state);
      const lines = order.lines.map((line) => {
        const { line_id, ingredient_id, name, quantity, unit } = line;
        const pending = menuPurchaseLinePending(line);
        const price = priceFor(state, ingredient_id, day, { store, mode: 'last' });
        const weight = ingredientInfo(ingredient_id, lex).unitWeightG;
        const quoted = price && (!selectedStore || price.basis === 'store_last') && lineCost(quantity, unit, price, weight);
        const remaining = pending > 0 && quoted ? lineCost(pending, unit, price, weight) : null;
        return { line_id, name, quantity, unit, pending, price: quoted ? price : null,
          cost: quoted ? round2(quoted.cost) : null, pending_cost: remaining ? round2(remaining.cost) : null,
          approximate: quoted?.approx ?? false };
      });
      return { store, stores, currency: 'EUR', lines, ordered: estimatedSubtotal(lines.map(({ cost }) => cost)),
        pending: estimatedSubtotal(lines.filter(({ pending }) => pending > 0).map(({ pending_cost }) => pending_cost)) };
    } }),
  tool({ name: 'menu_purchase_related', readOnly: true, openWorld: true, schema: z.object({ purchase_id: z.string() }),
    description: 'Find family items related to a purchase order. Buscar relacionados con un pedido.\nLooks up the saved order reference and ingredient names in its scope. Returns related family addresses.\nSinónimos: ver relacionados del pedido, buscar documentos de compra, consultar memoria del pedido',
    run: ({ purchase_id }) => {
      const order = findPurchase(readKitchen(), purchase_id);
      if (!order) fail('No se encuentra el pedido.', { status: 404 });
      return famRelated.related({ ...purchaseRelatedQuery(order), excludeApp: 'cookhoard', timeoutS: 4 });
    } }),
  tool({ name: 'menu_purchase_remainder', readOnly: true, schema: z.object({ purchase_id: z.string() }),
    description: 'Compare a saved order with the current menu and pantry. Recalcular lo que falta del menú.\nShows shortages and outstanding compatible amounts in orders for the same dates.\nSinónimos: faltante actualizado, cantidades en camino, revisar raciones del pedido',
    run: ({ purchase_id }) => {
      const state = readKitchen();
      const order = findPurchase(state, purchase_id);
      if (!order) fail('No se encuentra el pedido.', { status: 404 });
      return purchaseRemainder(state, order);
    } }),
  tool({ name: 'menu_purchase_supplement', idempotent: true, schema: z.object({ purchase_id: z.string() }),
    description: 'Prepare an additional order for uncovered menu quantities. Preparar pedido adicional.\nSubtracts stock and open quantities for the same dates. Existing orders keep their lines and references.\nSinónimos: pedido adicional, ampliar compra, pedir lo que aún falta',
    run: ({ purchase_id }) => {
      let prepared = null;
      let status;
      const state = updateKitchen((current) => {
        const order = findPurchase(current, purchase_id);
        if (!order) fail('No se encuentra el pedido.', { status: 404 });
        const remainder = purchaseRemainder(current, order);
        status = remainder.status;
        if (status !== 'ok') return null;
        const parent_id = order.parent_id ?? order.id;
        const id = randomUUID();
        const lines = remainder.rows.filter((row) => row.to_order > 0)
          .map(({ ingredient_id, name, unit, required, to_order }) => ({
            line_id: `${id}:${ingredient_id}`, ingredient_id, name, unit, required, quantity: to_order, received: 0,
          }));
        if (!lines.length) {
          prepared = current.menuPurchases.findLast((entry) => entry.parent_id === parent_id && menuPurchaseOpen(menuPurchaseStatus(entry)));
          return null;
        }
        prepared = { id, parent_id, revision: 1, week: order.week, days: order.days, lines };
        current.menuPurchases.push(prepared);
        return current;
      });
      return { status, purchase: prepared ? purchaseView(state, prepared) : null };
    } }),
  tool({ name: 'menu_purchase_ticket_candidates', readOnly: true, schema: z.object({ purchase_id: z.string() }),
    description: 'Find imported receipts with lines matching a menu order. Buscar tickets para un pedido.\nOnly includes pantry lines that have been applied and have not already been linked to an order.\nSinónimos: tickets del pedido, asociar ticket, buscar comprobante de compra',
    run: ({ purchase_id }) => {
      const state = readKitchen();
      const order = findPurchase(state, purchase_id);
      if (!order) fail('No se encuentra el pedido.', { status: 404 });
      const used = usedTicketLines(state);
      return { tickets: state.tickets.flatMap((ticket) => {
        const lines = matchTicketLines(order, ticket, used.get(ticket.id));
        return lines.length ? [{ id: ticket.id, store: ticket.store, date: ticket.date, total: ticket.total, lines: lines.length }] : [];
      }) };
    } }),
  tool({ name: 'menu_purchase_link_ticket', idempotent: true, schema: z.object({ purchase_id: z.string(), ticket_id: z.string(), already_received: z.boolean().default(false) }),
    description: 'Link an imported receipt to a menu order without adding stock again. Vincular ticket al pedido.\nUses matching applied lines once. Set already_received for a previously recorded delivery. The receipt can prefill payment amounts.\nSinónimos: asociar compra, aplicar ticket al pedido, importar entrega de un ticket',
    run: ({ purchase_id, ticket_id, already_received }) => {
      let linked = [];
      const state = updateKitchen((current) => {
        const order = findPurchase(current, purchase_id);
        const ticket = current.tickets.find((entry) => entry.id === ticket_id);
        if (!order || !ticket) fail('No se encuentra el pedido o el ticket.', { status: 404 });
        linked = matchTicketLines(order, ticket, usedTicketLines(current).get(ticket_id));
        if (!linked.length) return null;
        const tickets = order.tickets ??= [];
        let link = tickets.find((entry) => entry.ticket_id === ticket_id);
        if (!link) {
          link = { ticket_id, lines: [] };
          tickets.push(link);
        }
        link.lines.push(...linked);
        if (!already_received) {
          for (const { line_id, quantity } of linked) {
            const line = order.lines.find((entry) => entry.line_id === line_id);
            line.received = cleanAmount(line.received + quantity);
          }
        }
        order.revision += 1;
        return current;
      });
      return { purchase: purchaseView(state, findPurchase(state, purchase_id)), linked_lines: linked.length };
    } }),
  tool({ name: 'menu_purchase_set_merchant', idempotent: true,
    schema: z.object({ purchase_id: z.string(), merchant_name: z.string().trim().optional(), order_ref: z.string().trim().optional() }),
    description: 'Save the merchant name and order reference. Guardar proveedor y referencia del pedido.\nUse an empty string to clear a field. Tracking can reuse the saved reference.\nSinónimos: editar datos del pedido, tienda del pedido, referencia de proveedor',
    run: ({ purchase_id, merchant_name, order_ref }) => {
      const state = updateKitchen((current) => {
        const order = findPurchase(current, purchase_id);
        if (!order) fail('No se encuentra el pedido.', { status: 404 });
        const previous = purchaseMerchant(order);
        const merchant = { name: merchant_name ?? previous.name, reference: order_ref ?? previous.reference };
        if (merchant.name === previous.name && merchant.reference === previous.reference) return null;
        order.merchant = merchant;
        order.revision += 1;
        return current;
      });
      return { purchase: purchaseView(state, findPurchase(state, purchase_id)) };
    } }),
  tool({ name: 'menu_purchase_set_expected_delivery', idempotent: true,
    schema: z.object({ purchase_id: z.string(), expected_on: z.iso.date().nullable() }),
    description: 'Set or clear the expected delivery date for an order. Indicar la llegada prevista.\nUse null to clear the date. Upcoming and overdue open orders appear in Today.\nSinónimos: cambiar llegada, apuntar fecha de entrega, pedido atrasado',
    run: ({ purchase_id, expected_on }) => {
      const state = updateKitchen((current) => {
        const order = findPurchase(current, purchase_id);
        if (!order) fail('No se encuentra el pedido.', { status: 404 });
        if ((order.expected_on ?? null) === expected_on) return null;
        if (expected_on) order.expected_on = expected_on;
        else delete order.expected_on;
        order.revision += 1;
        return current;
      });
      return { purchase: purchaseView(state, findPurchase(state, purchase_id)) };
    } }),
  tool({ name: 'menu_purchase_set_line_closed', idempotent: true,
    schema: z.object({ purchase_id: z.string(), line_id: z.string(), closed: z.boolean() }),
    description: 'Close or reopen the outstanding part of an order line. Cerrar el resto de una línea.\nKeeps the ordered and received quantities. A closed remainder is no longer counted as incoming.\nSinónimos: dejar de esperar, reabrir línea del pedido, entrega cancelada',
    run: ({ purchase_id, line_id, closed }) => {
      const state = updateKitchen((current) => {
        const order = findPurchase(current, purchase_id);
        const line = order?.lines.find((entry) => entry.line_id === line_id);
        if (!line) fail('No se encuentra la línea del pedido.', { status: 404 });
        if (Boolean(line.closed_pending) === closed || !amountLeft(line.quantity, line.received)) return null;
        line.closed_pending = closed;
        order.revision += 1;
        return current;
      });
      return { purchase: purchaseView(state, findPurchase(state, purchase_id)) };
    } }),
  tool({ name: 'menu_purchase_receive', schema: manualDeliveryLine.extend({ purchase_id: z.string(), received_on: deliveryDay }),
    description: 'Record a full or partial delivery for one order line. Registrar una entrega del pedido.\nAdds the received quantity in the original unit and updates the order. Use received_on to record an earlier delivery date.\nSinónimos: recibir parte del pedido, apuntar entrega, llegaron unidades',
    run: ({ purchase_id, received_on, ...line }) => ({ purchase: recordManualDelivery({ purchase_id, received_on, lines: [line] }).purchase }) }),
  tool({ name: 'menu_purchase_preview_delivery_text', readOnly: true,
    schema: z.object({ purchase_id: z.string(), text: z.string() }),
    description: 'Match pasted delivery quantities to an order. Leer las cantidades de un albarán pegado.\nReturns lines in the order units and names to review. Pass the lines to menu_purchase_receive_batch to record the delivery.\nSinónimos: pegar entrega, leer albarán, rellenar recepción desde texto',
    run: ({ purchase_id, text }) => {
      const state = readKitchen();
      const order = findPurchase(state, purchase_id);
      if (!order) fail('No se encuentra el pedido.', { status: 404 });
      const lex = lexOf(state);
      const byId = new Map(order.lines.map((line) => [line.ingredient_id, line]));
      const byName = new Map(order.lines.map((line) => [fold(line.name), line]));
      const quantities = new Map();
      const skipped = new Set();
      for (const { name, qty, unit } of shoppingEntries(text, { includeChecked: true })) {
        const line = byName.get(fold(name)) ?? byId.get(name) ?? byId.get(resolveName(name, lex).id);
        const quantity = line && qty ? compatibleAmount(qty, unit, line.unit) : null;
        if (!(quantity > 0)) {
          skipped.add(name);
          continue;
        }
        quantities.set(line.line_id, cleanAmount((quantities.get(line.line_id) ?? 0) + quantity));
      }
      return { lines: [...quantities].map(([line_id, quantity]) => ({ line_id, quantity })), skipped: [...skipped] };
    } }),
  tool({ name: 'menu_purchase_receive_batch',
    schema: z.object({ purchase_id: z.string(), lines: z.array(manualDeliveryLine).min(1), place: z.enum(PLACES).optional(), received_on: deliveryDay, request_id: z.string().optional() }),
    description: 'Record several received order lines together. Registrar varias líneas de una entrega.\nUpdates stock and returns the receipt with links. Set received_on to use the delivery date for the inventory and history. Reuse request_id to recover the saved receipt.\nSinónimos: recibir pedido de una vez, recepción de varios artículos, entrada en despensa',
    run: recordManualDelivery }),
  tool({ name: 'receive_delivery_lines', idempotent: true, schema: z.object({
    ...envelope, payload: z.object({ shipment: familyRef, lines: z.array(quantityLine).min(1),
      received_at: z.iso.datetime({ offset: true }), place: familyRef }),
  }),
    description: 'Apply delivered quantities to a pantry location. Recibir líneas de un envío.\nUse the original line_id, item and unit. Returns the pantry result and links to the order receipts in details.receipts. Repeats return the saved result.\nSinónimos: recibir entrega parcial, pasar envío a despensa, recepción de compra',
    run: receiveDelivery }),
  tool({ name: 'family_delivery_get', readOnly: true, schema: z.object({ request_id: z.string() }),
    description: 'Read the saved receipt for a family delivery request. Consultar recepción de familia.\nReturns the original result, outputs and applied lines, or status missing if it was never saved.\nSinónimos: consultar entrega, recuperar resultado de entrega, estado de recepción',
    run: ({ request_id }) => findDelivery(readKitchen(), request_id)?.response ?? { status: 'missing', request_id } }),
  tool({ name: 'menu_purchase_project_candidates', readOnly: true, openWorld: true,
    schema: z.object({ query: z.string().trim().optional() }),
    description: 'Find family projects for an order handoff. Buscar proyectos para enviar un pedido.\nReturns each project reference and scope for tracking or reconciliation. Search by project name or goal.\nSinónimos: elegir proyecto de familia, buscar proyecto de pedido',
    run: async ({ query }) => {
      const answer = await callApp('atlas', 'atlas_projects', { query: query || undefined }, { timeoutMs: 5000 });
      if (!answer.ok || !Array.isArray(answer.result?.projects)) {
        fail('No se han podido consultar los proyectos de familia.', { status: 503, code: 'purchase_projects_unavailable' });
      }
      const projects = answer.result.projects.map(({ id, name, sphere, created }) => {
        // Atlas uses the decimal form of its creation timestamp as the project revision.
        const revision = typeof created === 'number' && Number.isInteger(created) ? created.toFixed(1) : String(created);
        return { name, reference: { uri: 'hoard://atlas/project/' + encodeURIComponent(id), revision }, scope: { sphere, project: id } };
      });
      return { projects };
    } }),
  tool({ name: 'menu_purchase_tracking_packages', readOnly: true, openWorld: true,
    schema: z.object({ purchase_id: z.string() }),
    description: 'Read the package breakdown of a tracked order. Ver paquetes del pedido.\nReturns linked packages and the planned, received and outstanding quantities reported by shipment tracking.\nSinónimos: ver paquetes de compra, consultar entregas del seguimiento, ver reparto por envío',
    run: async ({ purchase_id }) => {
      const order = findPurchase(readKitchen(), purchase_id);
      if (!order) fail('No se encuentra el pedido.', { status: 404 });
      const shipment = trackedShipment(order);
      const target = parseFamilyUri(shipment?.uri);
      if (target?.kind !== 'shipment' || !target.id) return { shipment: null, packages: [] };
      const answer = await callApp('hermes', 'shipment_purchase_lines', { shipment: target.id }, { timeoutMs: 5000 });
      if (!answer.ok || !answer.result || !Object.hasOwn(answer.result, 'order')) {
        fail('No se han podido consultar los paquetes del pedido.', { status: 503, code: 'purchase_packages_unavailable' });
      }
      const names = new Map(order.lines.map(({ line_id, name }) => [line_id, name]));
      const packages = (answer.result.order?.package_plans ?? []).map(({ package: parcel, lines }) => ({
        uri: parcel.uri, title: parcel.title || parcel.tracking_number,
        lines: lines.map(({ line_id, title, quantity, unit, received, remaining }) =>
          ({ line_id, name: names.get(line_id) ?? title, quantity, unit, received, remaining })),
      }));
      return { shipment, packages };
    } }),
  tool({ name: 'menu_purchase_import_tracked_receipts', idempotent: true, openWorld: true,
    schema: z.object({ purchase_id: z.string(), place: z.enum(PLACES), package_uri: z.string().optional() }),
    description: 'Bring tracked delivery receipts into the pantry. Traer recepciones a la despensa.\nAsks shipment tracking to send its recorded receipts to the chosen pantry location. Pass package_uri to send only that package. Returns the order and transfer counts.\nSinónimos: traer entregas del seguimiento, importar paquete recibido, enviar al inventario',
    run: async ({ purchase_id, place, package_uri }) => {
      const state = readKitchen();
      const order = findPurchase(state, purchase_id);
      if (!order) fail('No se encuentra el pedido.', { status: 404 });
      const shipment = parseFamilyUri(trackedShipment(order)?.uri);
      if (shipment?.kind !== 'shipment' || !shipment.id) fail('El pedido aún no tiene seguimiento.', { code: 'purchase_tracking_missing' });
      const parcel = parseFamilyUri(package_uri);
      if (package_uri && (parcel?.kind !== 'shipment' || !parcel.id)) fail('Indica la dirección de un paquete.', { code: 'purchase_package_missing' });
      const stock = state.shopping.flatMap((item) => {
        const record = state.pantry[item.ingredientId];
        return item.checked && record?.location === place ? [[item, record]] : [];
      });
      const result = await callApp('hermes', 'shipment_send_receipts_inventory', {
        shipment: shipment.id, package: parcel?.id,
        place: { uri: pantryPlaceUri(place), revision: digest([place, stock]) },
      });
      if (!result.ok || !result.result?.counts || !Array.isArray(result.result.items)) {
        fail('No se han podido traer las recepciones del seguimiento.', { status: 503, code: 'purchase_receipt_import_unavailable' });
      }
      const updated = readKitchen();
      return { ...result.result, purchase: purchaseView(updated, findPurchase(updated, purchase_id)) };
    } }),
  tool({ name: 'menu_purchase_track', idempotent: true, openWorld: true,
    schema: z.object({ ...outbound, order_ref: z.string().trim().min(1).optional(), packages: z.array(shipmentPackage).optional() }),
    description: 'Send a shopping or menu order to family shipment tracking. Seguir un pedido de la compra.\nUses the saved order reference if order_ref is omitted. Optional packages allocate line quantities by tracking number. Saves the shipment reference returned by the destination.\nSinónimos: seguir pedido, rastrear la compra, enviar líneas de compra',
    run: (input) => {
      let reference = input.order_ref;
      if (!reference) {
        const order = findPurchase(readKitchen(), input.purchase_id);
        if (!order) fail('No se encuentra el pedido.', { status: 404 });
        reference = purchaseMerchant(order).reference;
        if (!reference) fail('Indica la referencia de pedido de la tienda.', { code: 'purchase_order_ref' });
      }
      const packages = input.packages?.length ? input.packages : null;
      const key = packages ? [input.currency, reference, packages] : [input.currency, reference];
      return startHandoff('track_purchase_lines', input, key, (order) => ({
        currency: input.currency, order_ref: reference,
        lines: order.lines.map((line) => ({ line_id: line.line_id, title: line.name, item: purchaseItemRef(order, line), quantity: line.quantity, unit: line.unit })),
        ...(packages ? { packages } : {}),
      }));
    } }),
  tool({ name: 'menu_purchase_movement_candidates', readOnly: true, openWorld: true,
    schema: z.object({ currency, query: z.string().trim().optional() }),
    description: 'Find recent charges to reconcile with an order. Buscar cargos para conciliar un pedido.\nSearch by merchant or description. Returns the current movement references, dates and amounts in the selected currency minor units.\nSinónimos: buscar pago del pedido, elegir cargo, buscar movimiento de cuentas',
    run: async ({ currency, query }) => {
      const [entries, accounts] = await Promise.all([
        callApp('ledger', 'list_entries', { text: query || undefined, limit: 100 }, { timeoutMs: 5000 }),
        callApp('ledger', 'list_accounts', { include_archived: true }, { timeoutMs: 5000 }),
      ]);
      if (!entries.ok || !accounts.ok || !Array.isArray(entries.result?.items) || !Array.isArray(accounts.result?.accounts)) {
        fail('No se han podido consultar los movimientos de cuentas.', { status: 503, code: 'purchase_movements_unavailable' });
      }
      const accountIds = new Set(accounts.result.accounts.filter((account) => account.currency === currency).map(({ id }) => id));
      const minorPerCent = 10 ** new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits / 100;
      const movements = entries.result.items
        .filter((entry) => entry.amount_cents < 0 && !entry.transfer_id && accountIds.has(entry.account_id) && entry.updated_at)
        .slice(0, 15)
        .map((entry) => ({
          reference: { uri: 'hoard://ledger/tx/' + encodeURIComponent(entry.id), revision: entry.updated_at },
          date: entry.date, label: entry.counterparty || entry.note || entry.category_name || entry.account_name,
          account: entry.account_name, currency, amount_minor: Math.round(-entry.amount_cents * minorPerCent),
        }));
      return { movements };
    } }),
  tool({ name: 'menu_purchase_reconcile', idempotent: true, openWorld: true,
    schema: z.object({ ...outbound, movement: familyRef, document: familyRef.optional(), ticket_id: z.string().optional(), lines: z.array(paymentLine).min(1) }),
    description: 'Send paid and received order lines for reconciliation. Conciliar la compra pagada.\nUse integer minor currency units. Set ticket_id to attach a linked receipt, or pass document directly. Saves the movement reference confirmed by the destination.\nSinónimos: conciliar pedido, encajar pago, asociar compra al movimiento',
    run: async (input) => {
      await syncPayments(input.purchase_id);
      const evidence = input.document ?? (input.ticket_id ? { ticket_id: input.ticket_id } : undefined);
      return startHandoff('reconcile_purchase', input, [input.currency, input.movement, evidence, input.lines], (order, state) => {
        let document = input.document;
        if (!document && input.ticket_id) {
          const linked = order.tickets?.some((ticket) => ticket.ticket_id === input.ticket_id);
          const ticket = linked && state.tickets.find((entry) => entry.id === input.ticket_id);
          if (!ticket) fail('No se encuentra el ticket vinculado al pedido.', { status: 404 });
          document = ticketRef(ticket);
        }
        const available = new Map(order.lines.map((line) => [line.line_id, unpaidQuantity(order, line)]));
        const lines = input.lines.map(({ line_id, received, paid_minor }) => {
          const line = order.lines.find((entry) => entry.line_id === line_id);
          const remaining = cleanAmount((available.get(line_id) ?? 0) - received);
          if (!line || remaining < 0) fail('La cantidad pagada supera la recepción pendiente de conciliar.', { code: 'purchase_paid_quantity' });
          available.set(line_id, remaining);
          return { line_id, item: purchaseItemRef(order, line), received, unit: line.unit, paid_minor };
        });
        return { lines, movement: input.movement, currency: input.currency, ...(document ? { document } : {}) };
      });
    } }),
  tool({ name: 'menu_purchase_sync_payments', idempotent: true, openWorld: true,
    schema: z.object({ purchase_id: z.string() }),
    description: 'Update what is already paid for an order. Actualizar lo pagado de un pedido.\nReads the payments of its lines from the accounts app, including the ones shipment tracking or the home inventory sent, so the outstanding quantities match everywhere. synced is false when there was no answer.\nSinónimos: qué falta por pagar del pedido, sincronizar pagos, cuadrar pedido con cuentas',
    run: async ({ purchase_id }) => {
      const synced = await syncPayments(purchase_id);
      const state = readKitchen();
      return { synced, purchase: purchaseView(state, findPurchase(state, purchase_id)) };
    } }),
  tool({ name: 'menu_purchase_retry', idempotent: true, openWorld: true,
    schema: z.object({ purchase_id: z.string(), request_id: z.string() }),
    description: 'Recover a sent menu order action using its original request. Recuperar un envío de compra.\nQueries the destination for a saved result before resending the same request.\nSinónimos: reintentar envío, recuperar seguimiento, estado del pedido enviado',
    run: ({ purchase_id, request_id }) => {
      const state = readKitchen();
      const order = findPurchase(state, purchase_id);
      const handoff = order && findHandoff(order, request_id);
      if (!handoff) fail('No se encuentra el envío del pedido.', { status: 404 });
      return dispatchHandoff(purchase_id, handoff, true);
    } }),
];
