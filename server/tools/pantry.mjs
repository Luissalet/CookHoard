// Pantry places and expiry, the shopping list by supermarket section, and the user's ingredient dictionary.
import {
  PLACES, getSettings, pantryView, setPantryItem, sectionLabel, categoryOf, CATEGORIES, allIngredients, makeUserIngredient, resolveName, aliasKey,
  priceFor, lineCost, ingredientInfo, applyPurchase, reconcilePantry, round2, fold, isShoppingPending, unitInfo, manualShoppingItem,
  consumeLeftovers,
} from '@cookhoard/core';
import { randomUUID } from 'node:crypto';
import { readKitchen, updateKitchen } from '../store.mjs';
import { today } from '../clock.mjs';
import { z, fail, tool, lexOf, nameOf, ingredientRef } from './common.mjs';

// What «used up» took away, kept while the app runs so it can be put back exactly as it was.
const usedUp = new Map();
const rowsOf = (state, id) => ({ index: state.shopping.findIndex((row) => row.ingredientId === id),
  row: state.shopping.find((row) => row.ingredientId === id) ?? null, record: state.pantry[id] ?? null });
const snapshot = (state, id) => structuredClone(rowsOf(state, id));
const sameAs = (a, b) => JSON.stringify([a.row, a.record]) === JSON.stringify([b.row, b.record]);

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Usa AAAA-MM-DD.');
const placeEnum = z.enum(PLACES);
const unitEnum = z.enum(['ud', 'L', 'kg', 'g', 'ml', 'ración']);

const checkbox = /^(?:[-*+]\s+)?\[([ x])\]\s+/i;
const amount = '(\\d+(?:[.,]\\d+)?)';
const unit = '(kg|g|ml|l|ud|uds|unidades?|raci[oó]n(?:es)?|servings?)';
const amountLast = new RegExp(`^(.+?)[,;·]\\s*${amount}\\s*${unit}?$`, 'i');
const amountEnd = new RegExp(`^(.+?)\\s+${amount}\\s*${unit}$`, 'i');
const amountFirst = new RegExp(`^${amount}\\s*${unit}?\\s+(?:de\\s+)?(.+)$`, 'i');

export function shoppingEntries(text, { includeChecked = false } = {}) {
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const checklist = !includeChecked && lines.some((line) => checkbox.test(line));
  return lines.flatMap((line) => {
    const box = checkbox.exec(line);
    if ((!includeChecked && box?.[1].toLowerCase() === 'x') || (checklist && !box) || /^#{1,6}\s|^hoard:\/\//.test(line)) return [];
    const item = line.slice(box?.[0].length ?? 0).replace(/^(?:[-*+•]|\d+[.)])\s+/, '').trim();
    if (!item) return [];
    const last = amountLast.exec(item) ?? amountEnd.exec(item);
    const first = last ? null : amountFirst.exec(item);
    if (!last && !first) return [{ name: item }];
    const [name, raw, symbol] = last ? last.slice(1) : [first[3], first[1], first[2]];
    const qty = Number(raw.replace(',', '.'));
    if (!(qty > 0) || !Number.isFinite(qty)) return [{ name: item }];
    const typed = symbol?.toLowerCase();
    return [{ name: name.trim(), qty, unit: typed === 'l' ? 'L' : /^(g|kg|ml)$/.test(typed ?? '') ? typed
      : /^(raci|serv)/.test(typed ?? '') ? 'ración' : 'ud' }];
  });
}

const HOUSEHOLD = 'limpieza';
const lineId = (name) => 'line_' + (fold(name).replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60) || 'item');

/** The dictionary keeps one entry for everything that is not food, so baking paper and bin bags get a line of their own with the name typed. */
function householdLine(state, name) {
  const { id } = resolveName(name, lexOf(state));
  return id && id !== name && ingredientInfo(id, lexOf(state)).category === HOUSEHOLD ? lineId(name) : null;
}

function queueShoppingEntries(state, entries) {
  const items = new Map(state.shopping.map((item) => [item.ingredientId, item]));
  const added = new Set();
  const skipped = new Set();
  for (const { name, qty, unit } of entries) {
    const household = householdLine(state, name);
    const id = household ?? ingredientRef(state, name, { create: true });
    let item = items.get(id);
    if (!item) {
      item = manualShoppingItem(id, household ? { name, category: HOUSEHOLD } : {});
      state.shopping.push(item);
      items.set(id, item);
    }
    if (qty === undefined) {
      if (item.checked) item.toBuy ??= {};
    } else {
      const previous = item.toBuy ?? (item.checked ? null : item);
      const previousUnit = previous?.qty && unitInfo(previous.unit ?? 'ud');
      const requestedUnit = unitInfo(unit);
      if (previousUnit && previousUnit.key !== requestedUnit.key) {
        skipped.add(nameOf(state, id));
        continue;
      }
      const existing = previousUnit ? previous.qty * previousUnit.factor / requestedUnit.factor : 0;
      item.toBuy = { qty: Math.max(qty, existing), unit };
    }
    added.add(id);
  }
  return { added: [...added], skipped: [...skipped] };
}

export function importShoppingText(text) {
  const entries = shoppingEntries(text);
  const list = { uri: SHOPPING_LIST_URI };
  if (!entries.length) return { added: [], skipped: [], list };
  let result;
  updateKitchen((state) => {
    result = queueShoppingEntries(state, entries);
    return state;
  });
  return { ...result, list };
}

export const SHOPPING_LIST_URI = 'hoard://cookhoard/shopping/current';
const LINE_UNITS = { ud: 'ud', unit: 'ud', units: 'ud', unidad: 'ud', unidades: 'ud', kg: 'kg', g: 'g', l: 'L', ml: 'ml', 'ración': 'ración', racion: 'ración' };

/** A known ingredient keeps its id; anything else becomes a free-text line, so other apps never add words to the dictionary. */
function lineIngredient(state, name) {
  const found = resolveName(name, lexOf(state));
  const household = householdLine(state, name);
  if (found.id && found.via !== 'fuzzy' && !household) return found.id;
  const slug = household ?? lineId(name);
  if (!state.shopping.some((item) => item.ingredientId === slug)) state.shopping.push(manualShoppingItem(slug, { name, ...(household ? { category: HOUSEHOLD } : {}) }));
  return slug;
}

/** Add lines sent by another app and return the address of each line. Repeating the same request keeps the higher amount, so a retry never duplicates. */
export function addShoppingLines(items) {
  const lines = [];
  updateKitchen((state) => {
    for (const entry of items) {
      const unit = entry.qty ? LINE_UNITS[String(entry.unit ?? 'ud').toLowerCase()] : undefined;
      const id = lineIngredient(state, entry.name);
      const { added, skipped } = queueShoppingEntries(state, [{ name: id, ...(unit ? { qty: entry.qty, unit } : {}) }]);
      const item = state.shopping.find((row) => row.ingredientId === id);
      if (item && entry.source?.uri) {
        const source = { uri: entry.source.uri, ...(entry.source.locator ? { locator: entry.source.locator } : {}), ...(entry.source.title ? { title: entry.source.title } : {}) };
        item.sources = [...(item.sources ?? []).filter((row) => row.uri !== source.uri || row.locator !== source.locator), source].slice(-10);
      }
      const demand = item?.toBuy ?? item;
      lines.push({ name: entry.name, ingredient_id: id ?? null, status: added.length ? 'added' : 'skipped',
        ...(skipped.length ? { reason: 'unit_mismatch' } : !unit && entry.qty ? { reason: 'unit_not_supported' } : {}),
        qty: demand?.qty ?? null, unit: demand?.unit ?? null,
        ...(id ? { ref: { uri: SHOPPING_LIST_URI, locator: `item:${id}` } } : {}),
        ...(entry.source?.uri ? { source: entry.source } : {}) });
    }
    return state;
  });
  return { list: { uri: SHOPPING_LIST_URI }, lines };
}

export function pantryList(state, { place, expiring_within_days } = {}) {
  const items = pantryView(state, today()).filter((p) => (!place || p.location === place) && (expiring_within_days === undefined || (p.days_left !== null && p.days_left <= expiring_within_days)));
  const counts = Object.fromEntries(PLACES.map((p) => [p, items.filter((i) => i.location === p).length]));
  return { today: today(), total: items.length, counts, items: items.map((p) => ({ id: p.ingredientId, name: p.name, section: p.section, location: p.location, qty: p.qty, unit: p.unit,
    expiresAt: p.expiresAt, expiry_kind: p.expiry_kind, expiry_basis: p.expiry_basis, days_left: p.days_left, level: p.level, opened_at: p.openedAt, added_at: p.addedAt,
    ...(p.leftover ? { leftover: p.leftover } : {}) })) };
}

/** The shopping list grouped by supermarket section, in the person's section order, with price estimates and copyable text. */
export function shoppingView(state) {
  const settings = getSettings(state);
  const lex = lexOf(state);
  const rows = state.shopping.filter(isShoppingPending).map((item) => {
    const { qty, unit } = item.toBuy ?? item;
    const info = ingredientInfo(item.ingredientId, lex);
    const section = categoryOf(item.category ?? info.category).section;
    const price = priceFor(state, item.ingredientId, today());
    let estimate = null;
    if (price && qty && unit) {
      const cost = lineCost(qty, unit, price, info.unitWeightG);
      if (cost) estimate = { amount: round2(cost.cost), approx: cost.approx, basis: price.basis, store: price.store ?? null };
    } else if (price && !qty && price.price_unit === 'ud') estimate = { amount: round2(price.unit_price), approx: true, basis: price.basis, store: price.store ?? null };
    return { ingredient_id: item.ingredientId, name: item.name || info.name, qty: qty ?? null, unit: unit ?? null, section, section_label: sectionLabel(section, settings.lang),
      restock: !!item.checked, from_recipes: item.fromRecipes.length, ...(item.sources?.length ? { sources: item.sources } : {}), price: price ? { unit_price: price.unit_price, price_unit: price.price_unit, basis: price.basis, date: price.date } : null, estimate };
  });
  const sections = settings.sections.map((id) => ({ id, label: sectionLabel(id, settings.lang), items: rows.filter((row) => row.section === id).sort((a, b) => a.name.localeCompare(b.name, 'es')) })).filter((s) => s.items.length);
  const fmt = (row) => `${row.name}${row.qty ? ` · ${String(row.qty).replace('.', ',')}${row.unit ? ` ${row.unit}` : ''}` : ''}`;
  const text = sections.map((s) => `${s.label}\n${s.items.map((row) => `[ ] ${fmt(row)}`).join('\n')}`).join('\n\n');
  const markdown = sections.map((s) => `### ${s.label}\n${s.items.map((row) => `- [ ] ${fmt(row)}`).join('\n')}`).join('\n\n');
  const priced = rows.filter((row) => row.estimate);
  return { count: rows.length, sections, text, markdown,
    estimate: { total: round2(priced.reduce((sum, row) => sum + row.estimate.amount, 0)), priced: priced.length, unpriced: rows.length - priced.length, approx: priced.some((row) => row.estimate.approx) } };
}

function splitShoppingByStore(items, stores) {
  const priority = [...stores.values()].sort((a, b) => b.estimates.size - a.estimates.size || a.name.localeCompare(b.name));
  const groups = new Map();
  const unpriced = [];
  for (const { ingredient_id, name, qty, unit } of items) {
    const item = { ingredient_id, name, qty, unit };
    let best;
    for (const store of priority) {
      const price = store.estimates.get(ingredient_id);
      if (price && (!best || price.amount < best.price.amount)) best = { store: store.name, price };
    }
    if (!best) {
      unpriced.push(item);
      continue;
    }
    const group = groups.get(best.store) ?? { store: best.store, total: 0, approx: false, items: [] };
    group.total += best.price.amount;
    group.approx ||= best.price.approx;
    group.items.push({ ...item, ...best.price });
    groups.set(best.store, group);
  }
  const split = [...groups.values()].map((group) => ({ ...group, total: round2(group.total) }));
  return { groups: split, unpriced, total: split.length ? round2(split.reduce((sum, group) => sum + group.total, 0)) : null };
}

export function shoppingStoreComparison(state) {
  const lex = lexOf(state);
  const items = shoppingView(state).sections.flatMap((section) => section.items);
  const wanted = new Map(items.map((item) => [item.ingredient_id, item]));
  const stores = new Map();
  for (const point of state.priceBook) {
    const item = wanted.get(point.ingredientId);
    const storeName = point.store?.trim();
    if (!item || !storeName || !(point.unit_price > 0)) continue;
    const key = storeName.toLowerCase();
    const store = stores.get(key) ?? { name: storeName, estimates: new Map() };
    stores.set(key, store);
    if (!item.qty || !item.unit) continue;
    const previous = store.estimates.get(point.ingredientId);
    if (previous?.date > point.date) continue;
    const cost = lineCost(item.qty, item.unit, point, ingredientInfo(point.ingredientId, lex).unitWeightG);
    if (cost) store.estimates.set(point.ingredientId, { amount: round2(cost.cost), approx: cost.approx, date: point.date });
  }

  const results = [...stores.values()].map(({ name, estimates }) => {
    const prices = [...estimates.values()];
    return {
      store: name,
      total: prices.length ? round2(prices.reduce((sum, { amount }) => sum + amount, 0)) : null,
      priced: prices.length,
      unpriced: items.filter((item) => !estimates.has(item.ingredient_id)).map((item) => item.name),
      approx: prices.some(({ approx }) => approx),
    };
  });
  return { count: items.length, split: splitShoppingByStore(items, stores), stores: results.sort((a, b) => b.priced - a.priced
    || (a.priced === items.length ? a.total - b.total : 0) || a.store.localeCompare(b.store)) };
}

export const PANTRY_TOOLS = [
  tool({ name: 'pantry_list', readOnly: true, schema: z.object({ place: placeEnum.optional(), expiring_within_days: z.number().int().min(0).max(365).optional() }),
    description: 'List the pantry by place with quantity and expiry (exact or estimated). Qué hay en la nevera.\nEach item says whether its expiry date was typed (exact) or estimated from the shelf-life table and why. Optional place (nevera, despensa, congelador) and expiring_within_days.\nSinónimos: qué tengo, despensa, nevera, congelador, caducidades, qué caduca',
    run: ({ place, expiring_within_days }) => pantryList(readKitchen(), { place, expiring_within_days }) }),

  tool({ name: 'pantry_consume_leftovers', schema: z.object({ ingredient_id: z.string().min(1), servings: z.number().int().positive().optional() }),
    description: 'Record portions eaten from a cooked dish in the pantry. Apuntar raciones de sobras comidas.\nUse the ingredient_id returned by record_cooking or what_to_cook. Omit servings to finish the dish. Any remaining portions keep their expiry.\nSinónimos: he comido sobras, gastar una ración, terminar las sobras',
    run: ({ ingredient_id, servings }) => {
      let portions;
      updateKitchen((state) => {
        portions = consumeLeftovers(state, ingredient_id, servings);
        return state;
      });
      return { ingredient_id, ...portions };
    } }),

  tool({ name: 'pantry_use_up', schema: z.object({ ingredient_id: z.string().min(1) }),
    description: 'Take a finished item or leftovers out of the pantry, with an undo token. Gastar de la despensa.\nThe token works with pantry_undo_use_up while the app keeps running and nothing else has changed that item.\nSinónimos: se ha acabado, gastado, quitar de la nevera',
    run: ({ ingredient_id }) => {
      const before = snapshot(readKitchen(), ingredient_id);
      if (!before.row?.checked) fail('Ese ingrediente no está en la despensa.');
      updateKitchen((state) => {
        if (state.pantry[ingredient_id]?.leftover) consumeLeftovers(state, ingredient_id);
        else {
          state.shopping = state.shopping.map((row) => row.ingredientId === ingredient_id ? { ...row, checked: false } : row);
          delete state.pantry[ingredient_id];
          reconcilePantry(state);
        }
        return state;
      });
      const undo = randomUUID();
      usedUp.set(undo, { ingredient_id, before, after: snapshot(readKitchen(), ingredient_id) });
      if (usedUp.size > 50) usedUp.delete(usedUp.keys().next().value);
      return { ingredient_id, undo };
    } }),

  tool({ name: 'pantry_undo_use_up', schema: z.object({ undo: z.string().min(1) }),
    description: 'Put back what pantry_use_up took out. Deshacer un gasto de la despensa.\nQuantity, place, expiry date and leftover portions come back as they were.\nSinónimos: deshacer, devolver a la nevera, no se había acabado',
    run: ({ undo }) => {
      const kept = usedUp.get(undo) || fail('Ya no se puede deshacer.');
      const { ingredient_id, before, after } = kept;
      if (!sameAs(snapshot(readKitchen(), ingredient_id), after)) fail('Ha cambiado desde entonces: no se puede deshacer.');
      updateKitchen((state) => {
        const at = state.shopping.findIndex((row) => row.ingredientId === ingredient_id);
        if (at >= 0) state.shopping.splice(at, 1);
        state.shopping.splice(before.index, 0, structuredClone(before.row));
        if (before.record) state.pantry[ingredient_id] = structuredClone(before.record);
        else delete state.pantry[ingredient_id];
        return state;
      });
      usedUp.delete(undo);
      return { ingredient_id, restored: true };
    } }),

  tool({ name: 'pantry_set', idempotent: true,
    schema: z.object({ ingredient: z.string().trim().min(1).max(100), place: placeEnum.optional(), qty: z.number().positive().nullable().optional(), unit: unitEnum.optional(),
      expires_at: day.optional(), estimate_expiry: z.boolean().optional(), opened: z.boolean().optional(), clear_expiry: z.boolean().optional(), note: z.string().max(200).optional() }),
    description: 'Put an ingredient in the pantry or change its place, quantity, opened state or expiry. Guardar.\nA date in expires_at is exact; without it an estimate is made from the place (a change of place or opening restarts the clock). opened: true marks the pack as opened today. The result returns the item with its expiry kind and basis.\nSinónimos: guardar en el congelador, he abierto, abierto hoy, mover a la nevera, caduca el, cuánto dura',
    run: ({ ingredient, place, qty, unit, expires_at, estimate_expiry, opened, clear_expiry, note }) => {
      let id;
      const state = updateKitchen((current) => {
        id = ingredientRef(current, ingredient, { create: true });
        setPantryItem(current, { ingredientId: id, location: place, qty, unit, expiresAt: expires_at, estimateExpiry: estimate_expiry, openedAt: opened ? today() : undefined, clearExpiry: clear_expiry, note }, today());
        reconcilePantry(current);
        return current;
      });
      return { item: pantryList(state).items.find((item) => item.id === id) };
    } }),

  tool({ name: 'shopping_list', readOnly: true, schema: z.object({}),
    description: 'The shopping list by supermarket section, with a price estimate and ready-to-copy text. Lista de la compra.\nSections follow the order set in Ajustes. Estimates use the learned price book and say when they are approximate or missing.\nSinónimos: lista de la compra, qué tengo que comprar, copiar la lista, lista por pasillos, cuánto costará la compra',
    run: () => shoppingView(readKitchen()) }),

  tool({ name: 'shopping_import_text', idempotent: true, schema: z.object({ text: z.string().trim() }),
    description: 'Add a pasted list to shopping in one step. Pegar lista de la compra.\nUse one item per line, optionally with a quantity and unit. In a checklist, only unchecked items are added. Keeps pantry stock and the higher of existing and requested amounts. Returns incompatible units for review.\nSinónimos: pegar compra, añadir varios artículos, importar lista, apuntar ingredientes en bloque',
    run: ({ text }) => importShoppingText(text) }),

  tool({ name: 'shopping_add_lines', idempotent: true,
    schema: z.object({ items: z.array(z.object({ name: z.string().trim().min(1).max(100), qty: z.number().positive().optional(), unit: z.string().trim().max(20).optional(),
      source: z.object({ uri: z.string().trim().min(1).max(500), locator: z.string().trim().max(200).optional(), title: z.string().trim().max(200).optional() }).optional() })).min(1).max(100) }),
    description: 'Add lines from another app to shopping and return each line address. Añadir faltantes a la compra.\nEach item has a name, optional qty and unit (ud, kg, g, L, ml; other units are added without amount) and an optional source address that the line keeps and links back to. Repeating the same request keeps the higher amount and never duplicates lines. Each result line carries ref {uri, locator} that opens that line.\nSinónimos: enviar a la lista de la compra, añadir faltantes, apuntar para comprar',
    run: ({ items }) => addShoppingLines(items) }),

  tool({ name: 'shopping_compare_stores', readOnly: true, schema: z.object({}),
    description: 'Compare the current shopping list using recorded store prices. Comparar tiendas.\nShows subtotals by store and a split using the least expensive compatible recorded price for each item. Lists items without a price separately.\nSinónimos: comparar supermercados, cuánto cuesta la compra por tienda, importes por tienda',
    run: () => shoppingStoreComparison(readKitchen()) }),

  tool({ name: 'shopping_remove', idempotent: true, schema: z.object({ ingredient_id: z.string().min(1) }),
    description: 'Remove a shopping line and keep its pantry stock. Quitar de la compra.\nSinónimos: quitar de la lista, eliminar reposición',
    run: ({ ingredient_id }) => {
      const state = updateKitchen((current) => {
        const item = current.shopping.find(({ ingredientId }) => ingredientId === ingredient_id);
        if (item?.checked) delete item.toBuy;
        else current.shopping = current.shopping.filter(({ ingredientId }) => ingredientId !== ingredient_id);
        return current;
      });
      return shoppingView(state);
    } }),

  tool({ name: 'shopping_mark_bought', schema: z.object({ items: z.array(z.object({ ingredient: z.string().trim().min(1).max(100), qty: z.number().positive().optional(), unit: unitEnum.optional(),
    price: z.number().positive().optional(), store: z.string().max(60).optional() })).min(1) }),
    description: 'Mark shopping-list items as bought; they enter the pantry with an estimated expiry. Ya comprado.\nqty and unit replace the list amount; price is the total paid for that line and feeds the price book.\nSinónimos: ya he comprado, marcar como comprado, tachar de la lista, llegué del súper',
    run: ({ items }) => {
      const bought = [];
      const state = updateKitchen((current) => {
        for (const entry of items) {
          const id = ingredientRef(current, entry.ingredient, { create: true });
          const listed = current.shopping.find((item) => item.ingredientId === id);
          const demand = listed?.toBuy ?? listed;
          let qty = entry.qty ?? demand?.qty ?? 1;
          let unit = entry.unit ?? demand?.unit ?? listed?.unit ?? 'ud';
          if (unit === 'g') { qty /= 1000; unit = 'kg'; } else if (unit === 'ml') { qty /= 1000; unit = 'L'; } else if (unit === 'ración') unit = 'ud';
          const pack = unit === 'L' ? { qty, unit: 'L', count: 1 } : null;
          if (pack) { qty = 1; unit = 'ud'; }
          if (listed?.checked && !listed.toBuy) { bought.push({ ingredient_id: id, name: nameOf(current, id), already_in_pantry: true }); continue; }
          if (listed && !listed.checked) { listed.qty = undefined; listed.unit = undefined; }
          const result = applyPurchase(current, { ingredientId: id, qty, unit, pack, total: entry.price ?? null, store: entry.store ?? null, date: today() }, today());
          bought.push({ ingredient_id: id, name: nameOf(current, id), qty: result.added.qty, unit: result.added.unit });
        }
        reconcilePantry(current);
        return current;
      });
      return { bought, shopping: shoppingView(state), pantry: pantryList(state).total };
    } }),

  tool({ name: 'ingredients_search', readOnly: true, schema: z.object({ query: z.string().trim().min(1).max(100), limit: z.number().int().min(1).max(30).default(10) }),
    description: 'Look up an ingredient in the dictionary (including yours) and how a name is understood. Buscar ingrediente.\nReturns candidates with category, place and shelf life, and which one a typed name resolves to.\nSinónimos: buscar ingrediente, qué es, cómo se llama, diccionario de ingredientes',
    run: ({ query, limit }) => {
      const state = readKitchen();
      const lex = lexOf(state);
      const needle = fold(query);
      const found = resolveName(query, lex);
      const matches = allIngredients(lex).filter((info) => fold(info.name).includes(needle) || fold(info.nameEn).includes(needle) || fold(info.id).includes(needle)).slice(0, limit);
      return { resolves_to: found.id ? { id: found.id, name: nameOf(state, found.id), via: found.via } : null,
        candidates: matches.map((info) => ({ id: info.id, name: info.name, category: info.category, place: info.place, builtin: info.builtin })) };
    } }),

  tool({ name: 'ingredient_add', schema: z.object({ name: z.string().trim().min(1).max(100), category: z.enum(CATEGORIES.map((c) => c.id)).optional(), aliases: z.array(z.string().trim().min(1).max(100)).max(20).optional(),
    default_unit: unitEnum.optional(), shelf_days: z.object({ nevera: z.number().int().min(1).max(3650).optional(), despensa: z.number().int().min(1).max(3650).optional(), congelador: z.number().int().min(1).max(3650).optional() }).optional() }),
    description: 'Add an ingredient to your own dictionary with category, aliases and shelf life. Crear ingrediente propio.\nUnknown names in recipes and tickets are created automatically; use this to choose the category or the days it lasts.\nSinónimos: nuevo ingrediente, añadir al diccionario, cuánto dura en la nevera, categoría de ingrediente',
    run: ({ name, category, aliases, default_unit, shelf_days }) => {
      let created;
      const state = updateKitchen((current) => {
        const lex = lexOf(current);
        const existing = resolveName(name, lex);
        if (existing.id && existing.via !== 'fuzzy') fail(`Ya existe: ${nameOf(current, existing.id)} (${existing.id}).`);
        created = makeUserIngredient({ name, category, aliases, defaultUnit: default_unit, shelfLife: shelf_days }, lex, today());
        current.userIngredients.push(created);
        return current;
      });
      return { ingredient: created, user_ingredients: state.userIngredients.length };
    } }),

  tool({ name: 'ingredient_alias_add', idempotent: true, schema: z.object({ alias: z.string().trim().min(2).max(100), ingredient: z.string().trim().min(1).max(100) }),
    description: 'Teach CookHoard that a word or ticket abbreviation means an ingredient. Enseñar un alias.\nFuture recipes and tickets with that text map to the ingredient without asking.\nSinónimos: esto significa, enseñar abreviatura, alias de ingrediente, PECH POLLO es pechuga',
    run: ({ alias, ingredient }) => {
      let id;
      updateKitchen((current) => { id = ingredientRef(current, ingredient, { create: false }); current.learnedAliases[aliasKey(alias)] = id; return current; });
      return { alias: aliasKey(alias), ingredient_id: id, ingredient: nameOf(readKitchen(), id) };
    } }),
];
