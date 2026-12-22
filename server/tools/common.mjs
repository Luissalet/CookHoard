// Shared pieces of the tool modules: the tool() constructor, state helpers and the checks every tool description must pass.
import { createHash } from 'node:crypto';
import { z } from 'zod';
import {
  DEFAULT_STAPLES, SEED_RECIPES, addDays, menuWeekKey, planWeek, ingredientInfo, ingredientName, resolveName, resolveOrCreate, knownId, parseIngredientLine, parseJsonLdRecipe, recipeTraits, recipeCost, reconcilePantry,
} from '@cookhoard/core';
import { today } from '../clock.mjs';

export { z };
export const fail = (message, extra = {}) => { throw Object.assign(new Error(message), { status: 400, ...extra }); };

/** description: first line ≤110 chars (English + Spanish keywords), details, then "Sinónimos: …". */
export function tool({ name, description, schema, readOnly = false, idempotent, openWorld = false, destructive = false, run }) {
  return { name, description, schema, readOnly, openWorld, destructive, idempotent: idempotent ?? readOnly, run };
}
export const annotationsOf = (t) => ({ readOnlyHint: !!t.readOnly, destructiveHint: !!t.destructive, idempotentHint: !!t.idempotent, openWorldHint: !!t.openWorld });

export const lexOf = (state) => ({ userIngredients: state.userIngredients, learnedAliases: state.learnedAliases });
export const nameOf = (state, id) => ingredientName(id, lexOf(state));
export const recipesOf = (state) => [...state.recipes, ...SEED_RECIPES];
export const pantryIds = (state) => state.shopping.filter((item) => item.checked).map((item) => item.ingredientId);
export const menuWeekArg = z.enum(['current', 'next']).optional();

export const cleanAmount = (value) => Number(value.toPrecision(12));
export const amountLeft = (total, covered) => Math.max(0, cleanAmount(cleanAmount(total) - cleanAmount(covered)));
export const menuPurchaseLinePending = (line) => line.closed_pending ? 0 : amountLeft(line.quantity, line.received);
export const menuPurchaseOpen = (status) => status === 'pending' || status === 'partial';

export function purchaseMerchant(order) {
  if (order.merchant) return order.merchant;
  const previous = order.handoffs?.findLast(({ operation }) => operation === 'track_purchase_lines');
  return { name: order.source?.store ?? '', reference: previous?.request.payload.order_ref ?? '' };
}

export function menuPurchaseStatus(order) {
  if (order.lines.every((line) => !amountLeft(line.quantity, line.received))) return 'received';
  if (!order.lines.some(menuPurchaseLinePending)) return 'closed';
  return order.lines.some((line) => line.received > 0) ? 'partial' : 'pending';
}

export const menuWeek = (date, selection) => {
  const current = menuWeekKey(date);
  return selection === 'next' ? addDays(current, 7) : current;
};

export const freshWeek = (state, week) => (
  state.menu?.week === week ? state.menu.plan : state.nextMenu?.week === week ? state.nextMenu.plan : null
);

export function saveMenuWeek(state, date, week, plan) {
  const current = menuWeekKey(date);
  if (week === current) {
    state.menu = { week, plan };
    if (state.nextMenu?.week === week) delete state.nextMenu;
  } else {
    if (state.nextMenu?.week === current) state.menu = state.nextMenu;
    state.nextMenu = { week, plan };
  }
}

export function copyMenuDays(state, date, week, sourceDays, sourceUri) {
  const existing = freshWeek(state, week);
  const recipes = recipesOf(state);
  const byId = new Map(recipes.map((recipe) => [recipe.id, recipe]));
  const copied = [];
  const skipped = [];
  const pinnedDays = Array.from({ length: 7 }, (_, index) => {
    const current = existing?.days[index];
    const source = sourceDays[index];
    const recipe = source && byId.get(source.recipeId);
    if (!source || current?.pinned) return current;
    if (!recipe) {
      skipped.push(index + 1);
      return current;
    }
    copied.push(index + 1);
    const servings = source.servings && recipe.servings ? { servings: source.servings } : {};
    return { label: `D${index + 1}`, recipeId: recipe.id, title: recipe.title, ...servings };
  });
  const result = { status: copied.length ? 'copied' : 'unchanged', copied_days: copied, skipped_days: skipped, changed: false };
  if (!copied.length) return result;
  const month = Number(week.slice(5, 7));
  const plan = { ...planWeek(recipes, { month, pantry: pantryIds(state), staples: DEFAULT_STAPLES, pinnedDays }), source_uri: sourceUri };
  if (JSON.stringify(plan) === JSON.stringify(existing)) return result;
  saveMenuWeek(state, date, week, plan);
  return { ...result, changed: true };
}

export function archiveMenuSnapshot(state, plan) {
  const baseServings = new Map(recipesOf(state).map(({ id, servings }) => [id, servings]));
  return { season: plan.season, days: plan.days.map(({ label, recipeId, title, servings }) => {
    const portions = servings ?? baseServings.get(recipeId);
    return { label, recipeId, title, ...(portions ? { servings: portions } : {}) };
  }) };
}

export const archiveMenuRevision = (plan) => createHash('sha256').update(JSON.stringify(plan.days)).digest('hex');

/** Id for a name or id typed by a person or an assistant. Creates a user ingredient (added to `state`) when asked and nothing matches. */
export function ingredientRef(state, value, { create = false } = {}) {
  const text = String(value ?? '').trim();
  if (!text) fail('Falta el ingrediente.');
  const lex = lexOf(state);
  if (knownId(text, lex) || state.shopping.some((item) => item.ingredientId === text)) return text;
  const found = resolveOrCreate(text, lex, { create, now: today() });
  if (found.created) { state.userIngredients.push(found.created); return found.created.id; }
  if (found.id) return found.id;
  fail(`Ingrediente no reconocido: "${text}". Créalo con ingredient_add o repite con create: true.`, { code: 'unknown_ingredient' });
  return null;
}

/** «250 g de harina» or «sal al gusto» given as a name: amount and name apart, so the line can be scaled, bought and seen when it changes. */
function readLine(state, input) {
  if (input.quantity !== undefined || knownId(input.name, lexOf(state))) return input;
  const read = parseIngredientLine(input.name);
  if (!read || (!read.quantity && !read.note)) return input;
  return { ...input, name: read.name.slice(0, 100), quantity: read.quantity ?? undefined, unit: input.unit ?? read.unit ?? undefined, optional: input.optional ?? (read.optional || undefined), note: input.note || input.name };
}

/** Recipe line input (name, whole line or object) → stored ingredient line; new names become user ingredients. */
export function mapIngredientLine(state, value) {
  const input = readLine(state, typeof value === 'string' ? { name: value } : value);
  const id = ingredientRef(state, input.name, { create: true });
  return { ingredientId: id, quantity: input.quantity, unit: input.unit, optional: input.optional, isCore: input.isCore, note: input.note || input.name };
}

/** A schema.org Recipe as a recipe of this kitchen: the lines go through the same reader and dictionary as any other text. */
export function recipeFromJsonLd(state, raw, id) {
  const recipe = parseJsonLdRecipe(raw, id, 'local');
  if (!recipe) return null;
  recipe.ingredients = recipe.ingredients.map((line) => {
    const read = parseIngredientLine(line.note);
    return read?.name ? mapIngredientLine(state, { name: read.name.slice(0, 100), quantity: read.quantity ?? undefined, unit: read.unit ?? undefined, optional: read.optional || undefined, note: line.note }) : line;
  });
  return recipe;
}

export function recipeSummary(recipe, state) {
  const lex = lexOf(state);
  const traits = recipeTraits(recipe, lex);
  const ratings = state.makes.filter((m) => m.recipeId === recipe.id && m.rating);
  const cooked = state.makes.filter((m) => m.recipeId === recipe.id);
  return {
    id: recipe.id, title: recipe.title, description: recipe.description, cuisine: recipe.cuisine, prepMin: recipe.prepMin, cookMin: recipe.cookMin,
    totalMin: (recipe.prepMin ?? 0) + (recipe.cookMin ?? 0) || null,
    servings: recipe.servings, difficulty: recipe.difficulty, temperature: recipe.temperature, heaviness: recipe.heaviness, seasonAffinity: recipe.seasonAffinity,
    dietFlags: recipe.dietFlags, allergens: recipe.allergens, image: recipe.image, remixOf: recipe.remixOf, sourceUrl: recipe.sourceUrl,
    ...(recipe.source ? { source: recipe.source } : {}),
    diet: traits.diet, allergens_detected: traits.allergens, traits_complete: traits.complete,
    rating: ratings.length ? Math.round((ratings.reduce((s, m) => s + m.rating, 0) / ratings.length) * 100) / 100 : null,
    cooked_count: cooked.length, last_cooked: cooked.map((m) => m.createdAt).sort().at(-1)?.slice(0, 10) ?? null,
    own: !String(recipe.authorId).startsWith('seed') && recipe.authorId !== 'seed',
    ingredients: recipe.ingredients.map((ingredient) => ({ ...ingredient, name: nameOf(state, ingredient.ingredientId) })),
  };
}

/** An import answers with a recipe or with a draft to review: `uri` is the address of whichever it left. */
export const withThingUri = (result) => {
  const [kind, id] = result?.recipe?.id ? ['recipe', result.recipe.id] : result?.draft?.id ? ['recipe-draft', result.draft.id] : [];
  return id ? { ...result, uri: `hoard://cookhoard/${kind}/${encodeURIComponent(id)}` } : result;
};

export function costSummary(state, recipe, options = {}) {
  const cost = recipeCost(state, recipe, today(), options);
  return { per_serving: cost.per_serving, total: cost.total, complete: cost.complete, missing_prices: cost.missing_prices };
}

export { reconcilePantry, ingredientInfo, resolveName, today };
