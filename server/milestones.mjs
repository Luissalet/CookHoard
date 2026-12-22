// What the person cooked between two dates, for the Hub's yearbook (hoard-commons/milestones.js): the dishes they marked as made,
// each once a month, with their own words; and the recipes they kept. Receipts are money: only when asked.
import fs from 'node:fs';
import path from 'node:path';
import { dayOf, installMilestones, milestone } from './hoard-commons/milestones.js';
import { dataDir, readKitchen } from './store.mjs';
import { recipesOf } from './tools/common.mjs';

const TIMES = [null, null, ['dos veces este mes', 'twice this month'], ['tres veces este mes', 'three times this month'], ['cuatro veces este mes', 'four times this month']];
const photo = (src) => { const file = src && !/^https?:/.test(src) ? path.join(dataDir(), 'media', path.basename(src)) : ''; return file && fs.existsSync(file) ? file : null; };

export function kitchenMilestones(q, state = readKitchen()) {
  const recipes = new Map(recipesOf(state).map((r) => [r.id, r]));
  const makes = [...state.makes].filter((m) => recipes.has(m.recipeId) && dayOf(m.createdAt)).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const out = [], first = makes[0], monthly = Map.groupBy(makes, (m) => `${m.recipeId} ${dayOf(m.createdAt).slice(0, 7)}`);
  for (const group of monthly.values()) {
    const best = group.reduce((a, b) => ((b.rating ?? 0) > (a.rating ?? 0) || (!!b.notes && !a.notes) ? b : a)), recipe = recipes.get(best.recipeId), words = best.notes?.trim();
    out.push(milestone('made', 'recipe', recipe.id, recipe.title, { at: best.createdAt, first: group.includes(first), rank: group.includes(first) ? 4 : best.rating >= 5 || words ? 3 : 2,
      note: words && words.length <= 90 ? words : TIMES[group.length] ?? null, picture: photo(best.images?.[0]) ?? photo(recipe.image) }));
  }
  const cooked = new Set(makes.map((m) => m.recipeId));
  for (const recipe of state.recipes) if (!cooked.has(recipe.id)) out.push(milestone('arrived', 'recipe', recipe.id, recipe.title, { at: recipe.createdAt, rank: 1, picture: photo(recipe.image) }));
  for (const ticket of state.tickets ?? []) if (ticket.date) out.push(milestone('made', 'ticket', ticket.id, ticket.store || 'Ticket', { at: ticket.date, rank: 1, about: 'money' }));
  return out;
}

export const installKitchenMilestones = (app) => installMilestones(app, { app: 'cookhoard', milestones: (q) => kitchenMilestones(q) });
