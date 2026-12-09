import { DEFAULT_STAPLES, getSettings, menuWeekKey } from '@cookhoard/core';
import { now } from '../clock.mjs';
import { addStockCoverage, menuIngredients } from '../menu-ingredients.mjs';
import { readKitchen } from '../store.mjs';
import { fail, freshWeek, nameOf, pantryIds, recipesOf, tool, z } from './common.mjs';

export const MENU_SHOPPING_TOOL = tool({
  name: 'menu_shopping_preview',
  readOnly: true,
  schema: z.object({ days: z.array(z.number().int().min(1).max(7)).optional() }),
  description: 'Build a shopping preview for selected menu days. Compra para los días elegidos.\nDays run Monday=1 to Sunday=7. Returns known deficits, stock to check and a copyable list. It does not change the pantry or the shopping list.\nSinónimos: compra del menú, comprar para unos días, cantidades que faltan',
  run: ({ days }) => {
    const state = readKitchen();
    const menu = freshWeek(state, menuWeekKey(now())) || fail('No hay un menú guardado para esta semana.');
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
    return { days: coverage.days.map((row) => row.day), rows, text: lines.join('\n').trim() };
  },
});
