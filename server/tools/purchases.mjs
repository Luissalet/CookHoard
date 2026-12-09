import { randomUUID } from 'node:crypto';
import { SHOP_UNITS, addQuantities, canonicalUnit, setPantryItem } from '@cookhoard/core';
import { now, today } from '../clock.mjs';
import { readKitchen, updateKitchen } from '../store.mjs';
import { fail, menuWeek, menuWeekArg, tool, z } from './common.mjs';
import { menuPreview } from './menu-shopping.mjs';

const compatibleAmount = (quantity, from, to) => addQuantities({ quantity: 0, unit: to }, { quantity, unit: from })?.quantity ?? null;
const cleanAmount = (value) => Number(value.toPrecision(12));
const findStock = (state, id) => state.shopping.find(({ ingredientId }) => ingredientId === id);
const findPurchase = (state, id) => state.menuPurchases?.find((order) => order.id === id);
const purchaseUri = (id) => `hoard://cookhoard/menu-purchase/${encodeURIComponent(id)}`;

function purchaseView(state, order) {
  return { ...order, uri: purchaseUri(order.id), lines: order.lines.map((line) => {
    const stock = findStock(state, line.ingredient_id);
    const available = !stock?.checked ? 0 : stock.qty == null ? null : compatibleAmount(stock.qty, stock.unit, line.unit);
    return { ...line, missing: available === null ? null : Math.max(0, cleanAmount(line.required - available)) };
  }) };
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
  line.received = cleanAmount(line.received + amount);
  order.revision += 1;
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
        const active = (current.menuPurchases ?? []).find((item) => item.week === week && item.days.join() === preview.days.join()
          && item.lines.some((line) => line.received < line.quantity));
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
  tool({ name: 'menu_purchase_list', readOnly: true, schema: z.object({}),
    description: 'List orders prepared from the weekly menu. Pedidos del menú.\nReturns their original amounts, received quantities and current kitchen deficits.\nSinónimos: ver pedidos de cocina, compras pedidas, pedidos pendientes',
    run: () => {
      const state = readKitchen();
      return { purchases: (state.menuPurchases ?? []).toReversed().map((order) => purchaseView(state, order)) };
    } }),
  tool({ name: 'menu_purchase_get', readOnly: true, schema: z.object({ purchase_id: z.string() }),
    description: 'Read a menu order with ordered, received and missing quantities. Ver pedido de cocina.\nThe cooking deficit uses current pantry stock, whereas received is the total registered on this order.\nSinónimos: cuánto pedí, cuánto llegó, qué falta para cocinar',
    run: ({ purchase_id }) => {
      const state = readKitchen();
      const order = findPurchase(state, purchase_id);
      if (!order) fail('No se encuentra el pedido.', { status: 404 });
      return { purchase: purchaseView(state, order) };
    } }),
  tool({ name: 'menu_purchase_receive', schema: z.object({ purchase_id: z.string(), line_id: z.string(), quantity: z.number().positive() }),
    description: 'Record a full or partial delivery for one order line. Registrar una entrega del pedido.\nAdds only the received quantity to the pantry in the original unit and updates the order.\nSinónimos: recibir parte del pedido, apuntar entrega, llegaron unidades',
    run: ({ purchase_id, line_id, quantity }) => {
      const state = updateKitchen((current) => {
        const order = findPurchase(current, purchase_id);
        const line = order?.lines.find((entry) => entry.line_id === line_id);
        if (!line) fail('No se encuentra la línea del pedido.', { status: 404 });
        receivePurchaseLine(current, order, line, quantity, line.unit, today());
        return current;
      });
      return { purchase: purchaseView(state, findPurchase(state, purchase_id)) };
    } }),
];
