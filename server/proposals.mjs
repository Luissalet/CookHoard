// An agent's changes to the kitchen, kept apart until the person keeps or discards each one (hoard-commons/fam-proposals.js).
// The kitchen is one JSON file, so a tool is rehearsed on a draft that is thrown away (store.mjs rehearse). The documents say
// things as a person reads them: a meal by its title, an amount as «300 g».
import crypto from 'node:crypto';
import { DEFAULT_STAPLES, PLACES, addDays, fold, getSettings, menuWeekKey, planWeek, pantryView, reconcilePantry, setPantryItem, useUp } from '@cookhoard/core';
import { now, nowIso, today } from './clock.mjs';
import { createProposals, installProposals, MISSING } from './hoard-commons/fam-proposals.js';
import { readKitchen, rehearse, updateKitchen, watchKitchen } from './store.mjs';
import { fail, freshWeek, ingredientRef, menuWeek, nameOf, pantryIds, recipesOf, saveMenuWeek } from './tools/common.mjs';
import { shoppingView } from './tools/pantry.mjs';

const REHEARSED = ['save_recipe', 'update_recipe', 'delete_recipe', 'plan_week', 'change_menu_day', 'set_menu_day', 'swap_menu_days', 'set_menu_day_servings', 'set_menu_day_pinned',
  'copy_menu_week', 'add_kitchen_item', 'set_kitchen_item', 'remove_kitchen_item', 'add_menu_missing', 'menu_shopping_add', 'recipe_shopping_add', 'shopping_import_text', 'shopping_remove', 'pantry_set',
  'kitchen_state', 'find_recipes', 'get_recipe', 'recipe_check', 'menu_ingredients', 'menu_shopping_preview', 'shopping_list', 'pantry_list', 'what_to_cook', 'menu_cost', 'recipe_cost', 'today_overview'];
const PLACE_NAMES = { nevera: 'Nevera', despensa: 'Despensa', congelador: 'Congelador' };
const UNITS = { ud: 'ud', uds: 'ud', l: 'L', kg: 'kg', g: 'g', ml: 'ml', 'ración': 'ración', raciones: 'ración' };
const uriOf = (kind, id) => `hoard://cookhoard/${kind}/${encodeURIComponent(id)}`;
const isEmpty = (value) => value === null || value === undefined || value === '';

const amountText = (qty, unit) => (qty ? [String(Math.round(qty * 1000) / 1000).replace('.', ','), unit].filter(Boolean).join(' ') : null);
function readAmount(text) {
  if (isEmpty(text)) return {};
  const m = /^\s*(\d+(?:[.,]\d+)?)\s*(.*?)\s*$/.exec(String(text)) ?? fail(`No entiendo la cantidad «${text}».`);
  return { qty: Number(m[1].replace(',', '.')), unit: m[2] || undefined };
}

/** A copy of a document with a value put at the place of `ref` (names, `<list>/<id>`, `<list>/<id>/@after`). */
function edit(from, ref, value) {
  const doc = structuredClone(from);
  const parts = [...ref.parts];
  const key = parts.pop();
  let at = doc;
  let index = -1;
  const step = (node, name) => (Array.isArray(node) ? node.find((item) => item.id === name) : node?.[name]) ?? fail('Eso ya no existe.', { code: 'not_found' });
  if (key === '@after') {
    const id = parts.pop();
    for (const name of parts) at = step(at, name);
    const [item] = at.splice(at.findIndex((row) => row.id === id), 1);
    at.splice(isEmpty(value) ? 0 : at.findIndex((row) => row.id === value) + 1, 0, item);
    return doc;
  }
  for (const name of parts) at = step(at, name);
  if (!Array.isArray(at)) {
    if (value === MISSING) delete at[key]; else at[key] = value;
    return doc;
  }
  index = at.findIndex((item) => item.id === key);
  if (value === MISSING) at.splice(index, 1);
  else if (index >= 0) at[index] = { ...value, id: key };
  else at.splice(isEmpty(ref.after) ? 0 : at.findIndex((item) => item.id === ref.after) + 1, 0, { ...value, id: key });
  return doc;
}

// ───────────────────────────── a recipe ─────────────────────────────

const recipeDoc = (state, recipe) => {
  const seen = new Map();
  return { title: recipe.title, description: recipe.description || null, servings: recipe.servings ?? null, prepMin: recipe.prepMin ?? null, cookMin: recipe.cookMin ?? null,
    cuisine: recipe.cuisine ?? null, season: recipe.seasonAffinity?.length ? recipe.seasonAffinity.join(', ') : null, difficulty: recipe.difficulty ?? null,
    ingredients: recipe.ingredients.map((line) => {
      const times = (seen.get(line.ingredientId) ?? 0) + 1;
      seen.set(line.ingredientId, times);
      return { id: times > 1 ? `${line.ingredientId}~${times}` : line.ingredientId, name: nameOf(state, line.ingredientId), amount: amountText(line.quantity, line.unit), optional: line.optional ? true : null };
    }),
    steps: recipe.steps.map((step, i) => ({ id: step.id ?? `s${i + 1}`, text: step.text, minutes: step.timerSec ? Math.round((step.timerSec / 60) * 100) / 100 : null, temperature: step.temperatureC ?? null })) };
};

function writeRecipe(state, id, doc) {
  const index = state.recipes.findIndex((recipe) => recipe.id === id);
  const old = state.recipes[index] ?? { id, authorId: 'local', source: { kind: 'manual', importedAt: nowIso() }, createdAt: nowIso() };
  const before = state.recipes[index] ? recipeDoc(state, old).ingredients : [];
  const next = { ...old, title: doc.title, description: doc.description ?? '', servings: doc.servings ?? undefined, prepMin: doc.prepMin ?? undefined, cookMin: doc.cookMin ?? undefined,
    cuisine: doc.cuisine ?? undefined, seasonAffinity: doc.season ? doc.season.split(/,\s*/) : [], difficulty: doc.difficulty ?? undefined,
    ingredients: doc.ingredients.map((line) => {
      const at = before.findIndex((row) => row.id === line.id && row.name === line.name);
      const { qty, unit } = readAmount(line.amount);
      const kept = at >= 0 ? { ...old.ingredients[at] } : { ingredientId: ingredientRef(state, line.name, { create: true }), note: line.name };
      if (at >= 0 && before[at].amount !== line.amount) kept.note = line.name;   // the line as it was written still says the old amount
      return { ...kept, quantity: qty, unit, optional: line.optional || undefined };
    }),
    steps: doc.steps.map((step) => ({ id: step.id, text: step.text, ...(step.minutes ? { timerSec: Math.round(step.minutes * 60) } : {}), ...(step.temperature ? { temperatureC: step.temperature } : {}) })),
    revision: crypto.randomUUID() };
  if (index >= 0) state.recipes[index] = next; else state.recipes.push(next);
}

const recipe = {
  load: (id) => { const state = readKitchen(); const found = state.recipes.find((r) => r.id === id); return found ? recipeDoc(state, found) : null; },
  apply(ref, value) {
    updateKitchen((state) => {
      const found = state.recipes.find((r) => r.id === ref.id);
      if (!ref.parts.length) {
        if (value !== MISSING) writeRecipe(state, ref.id, value);
        else {
          if ([state.menu, state.nextMenu].some((menu) => menu?.plan.days.some((day) => day.recipeId === ref.id))) fail('Esa receta está en el menú.', { code: 'conflict', status: 409 });
          state.recipes = state.recipes.filter((r) => r.id !== ref.id);
          state.savedIds = state.savedIds.filter((id) => id !== ref.id);
        }
        return state;
      }
      if (!found) fail('Esa receta ya no existe.', { code: 'not_found', status: 404 });
      writeRecipe(state, ref.id, edit(recipeDoc(state, found), ref, value));
      return state;
    });
  },
};

// ───────────────────────────── a week ─────────────────────────────

/** Titles as the week shows them; a sample recipe with the title of an own one says so, the second own one with a title carries
 *  its number, and the title finds its recipe again. */
export const mealTitle = (state, day) => {
  const own = state.recipes.filter((r) => r.title === day.title);
  const at = own.findIndex((r) => r.id === day.recipeId);
  return at > 0 ? `${day.title} (${at + 1})` : at < 0 && own.length && !state.recipes.some((r) => r.id === day.recipeId) ? `${day.title} (de ejemplo)` : day.title;
};
function recipeByTitle(state, title) {
  const numbered = /^(.*) \((\d+)\)$/s.exec(String(title));
  const twin = numbered && !recipesOf(state).some((r) => r.title === title) && state.recipes.filter((r) => r.title === numbered[1])[numbered[2] - 1];
  if (twin) return twin;
  const plain = String(title).replace(/ \(de ejemplo\)$/, '');
  const pool = plain === title ? recipesOf(state) : recipesOf(state).filter((r) => !state.recipes.includes(r));
  return pool.find((r) => r.title === plain) ?? pool.find((r) => fold(r.title) === fold(plain)) ?? fail(`No está la receta «${plain}».`, { code: 'not_found', status: 404 });
}
const mondayOf = (id) => (/^\d{4}-\d\d-\d\d$/.test(id) ? menuWeekKey(new Date(`${id}T12:00:00`)) : null);
const weekDoc = (state, week) => {
  const plan = week && freshWeek(state, week);
  return plan ? { days: plan.days.map((day, i) => ({ id: addDays(week, i), meal: mealTitle(state, day), servings: day.servings ?? null, pinned: !!day.pinned })) } : null;
};
const week = {
  load: (id) => weekDoc(readKitchen(), mondayOf(id)),
  apply(ref, value) {
    const monday = mondayOf(ref.id);
    if (monday !== menuWeek(now(), 'current') && monday !== menuWeek(now(), 'next')) fail('Solo se cambia el menú de esta semana y el de la próxima.', { code: 'conflict', status: 409 });
    updateKitchen((state) => {
      if (!ref.parts.length && value === MISSING) {
        if (state.menu?.week === monday) state.menu = null; else delete state.nextMenu;
        return state;
      }
      const doc = ref.parts.length ? edit(weekDoc(state, monday) ?? fail('No hay menú para esa semana.', { code: 'not_found', status: 404 }), ref, value) : value;
      const old = freshWeek(state, monday);
      const base = old ?? planWeek(recipesOf(state), { month: Number(monday.slice(5, 7)), pantry: pantryIds(state), staples: DEFAULT_STAPLES });
      const days = doc.days.map((day, i) => {
        const was = old?.days[i];
        const found = was && mealTitle(state, was) === day.meal ? { id: was.recipeId, title: was.title } : recipeByTitle(state, day.meal);
        return { label: base.days[i]?.label ?? `D${i + 1}`, recipeId: found.id, title: found.title, ...(day.servings ? { servings: day.servings } : {}), ...(day.pinned ? { pinned: true } : {}) };
      });
      saveMenuWeek(state, now(), monday, { ...base, days });
      return state;
    });
  },
};

// ───────────────────────────── the shopping list and the pantry ─────────────────────────────

const shoppingDoc = (state) => ({ items: shoppingView(state).sections.flatMap((section) => section.items.map((item) => ({ id: item.ingredient_id, name: item.name, amount: amountText(item.qty, item.unit) }))) });
const shopping = {
  load: (id) => (id === 'current' ? shoppingDoc(readKitchen()) : null),
  apply(ref, value) {
    if (ref.parts[0] !== 'items' || ref.parts.length < 2) fail('De la lista solo se proponen sus líneas.');
    let path;
    updateKitchen((state) => {
      const [, id, field] = ref.parts;
      const item = state.shopping.find((row) => row.ingredientId === id);
      const setAmount = (row, text) => {
        const { qty, unit } = readAmount(text);
        const clean = qty ? { qty, unit: UNITS[String(unit ?? 'ud').toLowerCase()] ?? fail(`No compro en «${unit}».`) } : {};
        if (row.checked) row.toBuy = clean; else Object.assign(row, { qty: undefined, unit: undefined, toBuy: undefined }, clean);
      };
      if (field === '@after') return null;                     // the list is ordered by the aisles of the shop
      if (value === MISSING && !field) {
        if (item?.checked) delete item.toBuy; else state.shopping = state.shopping.filter((row) => row !== item);
      } else if (field) {
        if (!item) fail('Esa línea ya no está en la lista.', { code: 'not_found', status: 404 });
        if (field === 'amount') setAmount(item, value); else item.name = value;
      } else {
        let row = item;
        if (!row) {
          const known = id.startsWith('line_') ? id : ingredientRef(state, value.name, { create: true });
          row = state.shopping.find((r) => r.ingredientId === known);
          if (!row) { row = { ingredientId: known, fromRecipes: [], checked: false, ...(known.startsWith('line_') ? { name: value.name } : {}) }; state.shopping.push(row); }
          if (known !== id) path = `items/${encodeURIComponent(known)}`;
        }
        setAmount(row, value.amount);
      }
      return state;
    });
    return path;
  },
};

const pantryDoc = (state, id) => {
  const item = pantryView(state, today()).find((row) => row.ingredientId === id);
  return item ? { name: item.name, place: PLACE_NAMES[item.location], amount: amountText(item.qty, item.unit), expires: item.expiry_kind === 'exact' ? item.expiresAt : null, opened: item.openedAt ?? null, note: item.note ?? null } : null;
};
const pantryItem = {
  load: (id) => pantryDoc(readKitchen(), id),
  apply(ref, value) {
    updateKitchen((state) => {
      const old = pantryDoc(state, ref.id);
      if (value === MISSING && !ref.parts.length) { useUp(state, ref.id); reconcilePantry(state); return state; }
      const doc = ref.parts.length ? edit(old ?? fail('Eso ya no está en la despensa.', { code: 'not_found', status: 404 }), ref, value) : value;
      const id = old || state.shopping.some((row) => row.ingredientId === ref.id) ? ref.id : ingredientRef(state, doc.name, { create: true });
      const { qty, unit } = readAmount(doc.amount);
      const changed = (key) => !old || old[key] !== doc[key];
      setPantryItem(state, { ingredientId: id, ...(changed('place') ? { location: PLACES.find((p) => PLACE_NAMES[p] === doc.place) ?? 'nevera' } : {}),
        ...(changed('amount') ? { qty: qty ?? null, unit: UNITS[String(unit ?? 'ud').toLowerCase()] ?? 'ud' } : {}),
        ...(changed('expires') ? (doc.expires ? { expiresAt: doc.expires } : { estimateExpiry: true }) : {}), ...(changed('opened') && doc.opened ? { openedAt: doc.opened } : {}), ...(doc.note ? { note: doc.note } : {}) }, today());
      reconcilePantry(state);
      return state;
    });
  },
};

// A ticket whole: what was read of it and the prices it taught. What it put on the shelves goes back with each shelf.
const ticketDoc = (state, id) => {
  const found = state.tickets.find((entry) => entry.id === id);
  return found ? structuredClone({ ...found, prices: state.priceBook.filter((price) => price.ticketId === id) }) : null;
};
const ticket = {
  load: (id) => ticketDoc(readKitchen(), id),
  apply(ref, value) {
    updateKitchen((state) => {
      const at = state.tickets.findIndex((entry) => entry.id === ref.id);
      const gone = value === MISSING && !ref.parts.length;
      if (gone && (state.menuPurchases ?? []).some((order) => order.tickets?.some((entry) => entry.ticket_id === ref.id))) {
        fail('Ese ticket está unido a una compra del menú.', { code: 'conflict', status: 409 });
      }
      const others = state.priceBook.filter((price) => price.ticketId !== ref.id);
      if (gone) { if (at >= 0) state.tickets.splice(at, 1); state.priceBook = others; return state; }
      const { prices, ...saved } = ref.parts.length ? edit(ticketDoc(state, ref.id) ?? fail('Ese ticket ya no está.', { code: 'not_found', status: 404 }), ref, value) : value;
      if (at >= 0) state.tickets[at] = saved; else state.tickets.unshift(saved);
      state.priceBook = [...others, ...(prices ?? [])];
      return state;
    });
  },
};

// ───────────────────────────── what a rehearsed tool touched ─────────────────────────────

let real = null;       // the kitchen on disk while a rehearsal runs
const text = (value) => JSON.stringify(value);

function touched(name, args, result) {
  if (!real || result === null || result === undefined) return args.recipe_id && String(args.recipe_id).startsWith('local-') && /^(update|delete)_recipe$/.test(name) ? [uriOf('recipe', args.recipe_id)] : [];
  return between(real, readKitchen());
}

/** The addresses of what is not the same in two kitchens. */
function between(real, draft) {
  const out = [];
  const known = new Map(real.recipes.map((r) => [r.id, r]));
  for (const r of draft.recipes) if (text(known.get(r.id)) !== text(r)) out.push(uriOf('recipe', r.id));
  for (const r of real.recipes) if (!draft.recipes.some((d) => d.id === r.id)) out.push(uriOf('recipe', r.id));
  for (const selection of ['current', 'next']) {
    const monday = menuWeek(now(), selection);
    if (text(weekDoc(real, monday)) !== text(weekDoc(draft, monday))) out.push(uriOf('menu-day', monday));
  }
  if (text(shoppingDoc(real)) !== text(shoppingDoc(draft))) out.push(uriOf('shopping', 'current'));
  for (const id of new Set([...Object.keys(real.pantry), ...Object.keys(draft.pantry)])) if (text(pantryDoc(real, id)) !== text(pantryDoc(draft, id))) out.push(uriOf('pantry-item', id));
  for (const id of new Set([...real.tickets, ...draft.tickets].map((entry) => entry.id))) if (text(ticketDoc(real, id)) !== text(ticketDoc(draft, id))) out.push(uriOf('ticket', id));
  return out;
}

/** A thing of the kitchen as it was in `state`; null when it was not there. */
function was(state, uri) {
  const [kind, id] = uri.split('/').slice(3).map(decodeURIComponent);
  if (kind === 'recipe') { const found = state.recipes.find((r) => r.id === id); return found ? recipeDoc(state, found) : null; }
  return kind === 'menu-day' ? weekDoc(state, id) : kind === 'shopping' ? shoppingDoc(state) : kind === 'ticket' ? ticketDoc(state, id) : pantryDoc(state, id);
}

// ───────────────────────────── labels ─────────────────────────────

const FIELDS = { title: ['Título', 'Title'], description: ['Descripción', 'Description'], servings: ['Raciones', 'Servings'], prepMin: ['Minutos de preparación', 'Preparation minutes'], cookMin: ['Minutos de cocción', 'Cooking minutes'],
  cuisine: ['Cocina', 'Cuisine'], season: ['Temporada', 'Season'], difficulty: ['Dificultad', 'Difficulty'], name: ['Nombre', 'Name'], amount: ['Cantidad', 'Amount'], optional: ['Opcional', 'Optional'], text: ['Texto', 'Text'], minutes: ['Minutos', 'Minutes'],
  temperature: ['Temperatura', 'Temperature'], meal: ['Plato', 'Meal'], pinned: ['Fijado', 'Pinned'], place: ['Sitio', 'Place'], expires: ['Caduca', 'Expires'], opened: ['Abierto', 'Opened'], note: ['Nota', 'Note'],
  lines: ['Líneas', 'Lines'], prices: ['Precios', 'Prices'], total: ['Total', 'Total'], store: ['Tienda', 'Store'], date: ['Fecha', 'Date'], status: ['Estado', 'Status'], ingredientId: ['Ingrediente', 'Ingredient'] };
const say = (pair) => pair?.[getSettings(readKitchen()).lang === 'en' ? 1 : 0];
const field = (key) => say(FIELDS[key]) ?? key;
const parts = (path) => path.split('/').filter(Boolean).map(decodeURIComponent);
function label(doc, path) {
  const [list, id, key] = parts(path);
  if (!list) return doc?.title ?? doc?.name ?? '';
  if (!id) return [doc?.name, field(list)].filter(Boolean).join(', ');
  const row = doc?.[list]?.find((item) => item.id === id);
  if (list === 'days') return [new Date(`${id}T12:00:00`).toLocaleDateString(say(['es-ES', 'en-GB']), { weekday: 'long', day: 'numeric' }), key && key !== 'meal' ? field(key).toLowerCase() : ''].filter(Boolean).join(', ');
  if (list === 'steps') return `${say(['Paso', 'Step'])} ${(doc?.steps?.findIndex((step) => step.id === id) ?? 0) + 1}${key && key !== 'text' && key !== '@after' ? `, ${field(key).toLowerCase()}` : ''}`;
  return [row?.name ?? say(['Línea', 'Line']), key && key !== '@after' ? field(key).toLowerCase() : ''].filter(Boolean).join(', ');
}

export function kitchenProposals({ dataDir, tools, call }) {
  const proposals = createProposals({ app: 'cookhoard', dataDir, sandbox: (work) => { real = readKitchen(); try { return rehearse(work); } finally { real = null; } } });
  const titled = (kind) => (id) => kind.load(id)?.title ?? kind.load(id)?.name ?? '';
  proposals.kind('recipe', { ...recipe, whole: true, label, title: titled(recipe), url: (id) => `/#/recipes/${encodeURIComponent(id)}` });
  proposals.kind('menu-day', { ...week, whole: true, label, title: (id) => { const day = new Date(`${mondayOf(id)}T12:00:00`); return `${say(['Menú del', 'Menu for the week of'])} ${day.toLocaleDateString(say(['es-ES', 'en-GB']), { day: 'numeric', month: 'long' })}`; }, url: (id) => `/#/menu/date/${id}` });
  proposals.kind('shopping', { ...shopping, label, title: () => say(['Lista de la compra', 'Shopping list']), url: () => '/#/shopping' });
  proposals.kind('pantry-item', { ...pantryItem, whole: true, label, title: titled(pantryItem), url: (id) => `/#/pantry/${encodeURIComponent(id)}` });
  proposals.kind('ticket', { ...ticket, whole: true, label, title: (id) => { const found = ticket.load(id); return found ? [found.store || say(['Ticket de compra', 'Receipt']), found.date].filter(Boolean).join(', ') : ''; }, url: () => '/#/pantry' });
  // The pantry shows its shelves together: the proposals of a place are those that touch what is kept.
  const list = proposals.list.bind(proposals);
  const ofShelves = async (options) => {
    const all = await list({ ...options, uri: '', check: false });
    const rows = all.proposals.filter((p) => proposals.changesOf(p.id).some((c) => c.uri.startsWith('hoard://cookhoard/pantry-item/')));
    return { ...all, proposals: rows, counts: { proposals: rows.length, pending: rows.reduce((n, p) => n + p.counts.pending, 0) } };
  };
  proposals.list = (options = {}) => (String(options.uri ?? '').startsWith('hoard://cookhoard/pantry-place/') ? ofShelves(options) : list(options));
  // Fitting the week only opens a proposal of its own: it runs as always, also when the agent has been asked to propose.
  const plan = proposals.plan.bind(proposals);
  proposals.plan = (name, args, options) => plan(name, args, name === 'menu_fit_week' ? { ...options, write: false } : options);
  proposals.tools(tools, { call, rehearse: REHEARSED, things: touched });
  // What a call changes is known when it writes: a recipe that arrives, a week that is planned, a list that is pasted.
  watchKitchen((before, after) => { try { for (const uri of between(before, after)) proposals.changes.was(uri, was(before, uri)); } catch { /* the write is done; its line will say there is no record */ } });
  return proposals;
}

export { installProposals };
