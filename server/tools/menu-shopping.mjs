import { DEFAULT_STAPLES, SHOP_UNITS, addQuantities, getSettings, manualShoppingItem, unitInfo } from '@cookhoard/core';
import { now } from '../clock.mjs';
import { addStockCoverage, menuIngredients } from '../menu-ingredients.mjs';
import { recipeCheck } from '../recipe-check.mjs';
import { readKitchen, updateKitchen } from '../store.mjs';
import { SHOPPING_LIST_URI } from './pantry.mjs';
import { fail, freshWeek, menuPurchaseOpen, menuPurchaseStatus, menuWeek, menuWeekArg, nameOf, pantryIds, recipesOf, tool, z } from './common.mjs';

const schema = z.object({ week: menuWeekArg, days: z.array(z.number().int().min(1).max(7)).optional() });

function purchaseSummary(state, week, days) {
  const key = days.join(',');
  const orders = (state.menuPurchases ?? []).filter((order) => !order.source && order.week === week && order.days.join(',') === key);
  const order = orders.findLast((entry) => menuPurchaseOpen(menuPurchaseStatus(entry))) ?? orders.at(-1);
  if (!order) return null;
  return { id: order.id, status: menuPurchaseStatus(order) };
}

export function menuPreview(state, days, week) {
  const menu = freshWeek(state, week) || fail('No hay un menú guardado para esta semana.');
  const coverage = menuIngredients(menu, recipesOf(state), pantryIds(state), days);
  addStockCoverage(coverage, state.shopping, DEFAULT_STAPLES);
  const rows = coverage.required.map((group) => ({
    ingredient_id: group.ingredient_id,
    name: nameOf(state, group.ingredient_id),
    unit: group.unit,
    required: group.quantity,
    missing: group.to_buy_quantity,
    status: group.stock_status,
  }));
  const lang = getSettings(state).lang;
  const quantity = new Intl.NumberFormat(lang, { maximumSignificantDigits: 12 });
  const buy = rows.filter((row) => row.missing > 0);
  const check = rows.filter((row) => row.status === 'check_stock' || row.status === 'unknown_required_quantity');
  const lines = buy.map(({ name, missing, unit }) => `[ ] ${name} · ${[quantity.format(missing), unit].filter(Boolean).join(' ')}`);
  if (check.length) lines.push('', lang === 'es' ? 'Comprobar cantidades' : 'Check quantities', ...check.map(({ name }) => `[ ] ${name}`));
  const selected = coverage.days.map((row) => row.day);
  return { days: selected, meals: coverage.days, rows, text: lines.join('\n').trim(), purchase: purchaseSummary(state, week, selected) };
}

function addMeasuredShortages(current, rows) {
  const demands = new Map();
  const skipped = new Map();
  for (const { ingredient_id: id, name, missing, unit } of rows) {
    if (!(missing > 0) || skipped.has(id)) continue;
    const before = demands.get(id);
    const total = before ? addQuantities(before, { quantity: missing, unit }) : { quantity: missing, unit };
    if (!total || !SHOP_UNITS.includes(total.unit) || total.unit === 'ración') {
      demands.delete(id);
      skipped.set(id, name);
    } else {
      demands.set(id, total);
    }
  }

  const added = [];
  for (const [ingredientId, demand] of demands) {
    let item = current.shopping.find((entry) => entry.ingredientId === ingredientId);
    if (!item) {
      item = manualShoppingItem(ingredientId);
      current.shopping.push(item);
    }
    const before = item.toBuy ?? (item.checked ? null : item);
    if (before?.qty && before.unit) {
      const currentUnit = unitInfo(before.unit);
      const requestedUnit = unitInfo(demand.unit);
      if (currentUnit?.key !== requestedUnit?.key) {
        skipped.set(ingredientId, nameOf(current, ingredientId));
        continue;
      }
      const existing = before.qty * currentUnit.factor / requestedUnit.factor;
      demand.quantity = Math.max(demand.quantity, existing);
    }
    item.toBuy = { qty: demand.quantity, unit: demand.unit };
    added.push(ingredientId);
  }
  return { added, skipped: [...skipped.values()] };
}

export const PLANNED_SHOPPING_TOOLS = [
  tool({
    name: 'menu_shopping_preview',
    readOnly: true,
    schema,
    description: 'Build a shopping preview for selected menu days. Compra para los días elegidos.\nDays run Monday=1 to Sunday=7. Returns the meals and servings, known deficits, a copyable list and the matching order status. It does not change stock.\nSinónimos: compra del menú, comprar para unos días, cantidades que faltan',
    run: ({ days, week }) => menuPreview(readKitchen(), days, menuWeek(now(), week)),
  }),
  tool({
    name: 'menu_shopping_add',
    idempotent: true,
    schema,
    description: 'Add measured menu deficits for selected days to the shopping list. Comprar el déficit del menú.\nDays run Monday=1 to Sunday=7. Keeps pantry quantities and the higher of existing and requested shopping amounts. Incompatible shopping units are reported.\nSinónimos: añadir al carro, comprar lo que falta, reponer para el menú',
    run: ({ days, week: selection }) => {
      const week = menuWeek(now(), selection);
      let result;
      updateKitchen((current) => {
        result = { ...addMeasuredShortages(current, menuPreview(current, days, week).rows), list: { uri: SHOPPING_LIST_URI } };
        return current;
      });
      return result;
    },
  }),
  tool({
    name: 'recipe_shopping_add',
    idempotent: true,
    schema: z.object({ recipe_id: z.string().min(1), servings: z.number().int().positive().optional() }),
    description: 'Add a recipe’s shortages to shopping at the chosen servings. Compra de una receta.\nAdds measured deficits and lists any absent ingredients that need a quantity check. Preserves pantry stock.\nSinónimos: compra de una receta, añadir lo que falta, reponer ingredientes',
    run: ({ recipe_id, servings }) => {
      let result;
      updateKitchen((current) => {
        const recipe = recipesOf(current).find(({ id }) => id === recipe_id) || fail('Receta no encontrada.', { status: 404 });
        const coverage = recipeCheck(current, recipe, servings);
        const rows = coverage.required.map((group) => ({ ...group, missing: group.to_buy_quantity }));
        const { added, skipped } = addMeasuredShortages(current, rows);
        const existing = new Map(current.shopping.map((item) => [item.ingredientId, item]));
        const needsCheck = new Set([...skipped, ...coverage.needs_check.map(({ name }) => name)]);
        for (const { ingredient_id: id } of coverage.required) {
          if (existing.has(id)) continue;
          const item = manualShoppingItem(id);
          current.shopping.push(item);
          existing.set(id, item);
          added.push(id);
        }
        for (const id of added) {
          const item = existing.get(id);
          if (!item.fromRecipes.includes(recipe_id)) item.fromRecipes.push(recipe_id);
        }
        result = { added, needs_check: [...needsCheck], list: { uri: SHOPPING_LIST_URI } };
        return current;
      });
      return result;
    },
  }),
];
