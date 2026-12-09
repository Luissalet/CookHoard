// One recipe's demand, using the same scaling and stock allocation as the weekly menu.
import { DEFAULT_STAPLES, addQuantities } from '@cookhoard/core';
import { menuIngredients, addStockCoverage } from './menu-ingredients.mjs';
import { nameOf, pantryIds } from './tools/common.mjs';

export function recipeCheck(state, recipe, servings) {
  const day = { recipeId: recipe.id, ...(servings !== undefined ? { servings } : {}) };
  const result = menuIngredients({ days: [day] }, [recipe], pantryIds(state));
  addStockCoverage(result, state.shopping, DEFAULT_STAPLES);
  for (const group of [...result.required, ...result.optional]) group.name = nameOf(state, group.ingredient_id);
  const shortages = result.required.filter((g) => g.to_buy_quantity > 0);
  const uncertain = result.required.filter((g) => g.stock_status !== 'covered' && !(g.to_buy_quantity > 0));
  const { base_servings, servings: target, factor } = result.days[0];
  return { recipe_id: recipe.id, title: recipe.title, base_servings, servings: target, factor,
    stock_sufficient: shortages.length ? false : uncertain.length ? null : true,
    required: result.required, optional: result.optional,
    missing: shortages.map((g) => ({ ingredient_id: g.ingredient_id, name: g.name, quantity: g.to_buy_quantity, unit: g.unit })),
    needs_check: uncertain.map((g) => ({ ingredient_id: g.ingredient_id, name: g.name, reason: g.stock_status })),
    notes: [...result.notes, 'stock_sufficient solo comprueba cantidades obligatorias: true confirmado, false déficit conocido, null datos insuficientes. Los básicos supuestos no son existencias confirmadas. No comprueba caducidad ni consume existencias.'] };
}

/** Deduct the measured required ingredients while recording a cooked recipe. */
export function deductRecipeStock(state, recipe, servings) {
  const coverage = recipeCheck(state, recipe, recipe.servings > 0 ? servings : undefined);
  const items = new Map(state.shopping.filter((item) => item.checked).map((item) => [item.ingredientId, item]));
  const needsCheck = new Map(coverage.needs_check
    .filter(({ reason }) => reason !== 'assumed_staple')
    .map(({ ingredient_id, name }) => [ingredient_id, name]));
  const amounts = new Map();
  for (const group of coverage.required) {
    const id = group.ingredient_id;
    if (!(group.covered_quantity > 0) || needsCheck.has(id)) continue;
    const item = items.get(id);
    const total = addQuantities({ quantity: amounts.get(id) ?? 0, unit: item.unit },
      { quantity: group.covered_quantity, unit: group.unit });
    if (total) amounts.set(id, total.quantity);
  }

  const deducted = [];
  const exhausted = new Set();
  for (const [ingredientId, amount] of amounts) {
    const item = items.get(ingredientId);
    const quantity = Math.min(item.qty, amount);
    const remaining = item.qty - quantity;
    deducted.push({ ingredient_id: ingredientId, name: nameOf(state, ingredientId), quantity, unit: item.unit });
    if (remaining > Number.EPSILON * 8 * item.qty) {
      item.qty = remaining;
    } else if (item.toBuy) {
      item.checked = false;
      delete item.qty;
      delete item.unit;
      delete state.pantry[ingredientId];
    } else {
      exhausted.add(ingredientId);
      delete state.pantry[ingredientId];
    }
  }
  if (exhausted.size) state.shopping = state.shopping.filter(({ ingredientId }) => !exhausted.has(ingredientId));
  return { deducted, needs_check: [...needsCheck.values()] };
}
