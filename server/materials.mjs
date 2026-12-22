// What the kitchen holds for the rest of the family: recipes, drafts, menus, the shopping list, the pantry, tickets and orders,
// each with a preview of its content and the formats it exports. The contract is the Hub's docs/commons/materials.md; the kinds and
// formats are declared in faustus-plugin.json (x-family.materials).
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { PLACES, addDays, fold, getSettings, pantryView } from '@cookhoard/core';
import { now, nowIso, today } from './clock.mjs';
import { buildIcs } from './hoard-commons/ics.js';
import { content, data, facts, image, installMaterials, link, table, text, thing } from './hoard-commons/materials.js';
import { writeJsonAtomic } from './hoard-commons/server.js';
import { recipeUri } from './related.mjs';
import { dataDir, readKitchen } from './store.mjs';
import { freshWeek, menuPurchaseLinePending, menuPurchaseStatus, menuWeek, nameOf, purchaseMerchant, recipesOf } from './tools/common.mjs';
import { shoppingView, SHOPPING_LIST_URI } from './tools/pantry.mjs';
import { ticketView } from './tickets.mjs';

const PLACE_NAMES = { nevera: ['Nevera', 'Fridge'], despensa: ['Despensa', 'Cupboard'], congelador: ['Congelador', 'Freezer'] };
const ORDER_STATUS = { pending: ['Pendiente', 'Pending'], partial: ['Recibido en parte', 'Partly received'], received: ['Recibido', 'Received'], closed: ['Cerrado', 'Closed'] };
const digest = (value) => createHash('sha1').update(JSON.stringify(value)).digest('hex').slice(0, 16);
const number = (value, es) => String(Math.round(value * 100) / 100).replace('.', es ? ',' : '.');
const amount = (qty, unit, es) => (qty ? [number(qty, es), unit].filter(Boolean).join(' ') : '');
const money = (value, es) => (value === null || value === undefined ? '' : `${value.toFixed(2).replace('.', es ? ',' : '.')} €`);
const csvCell = (value) => { const s = String(value ?? ''); return /[",\n;]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s; };
const csv = (columns, rows) => `${[columns, ...rows].map((row) => row.map(csvCell).join(',')).join('\n')}\n`;
const html = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const isSpanish = (state) => getSettings(state).lang !== 'en';
const longDate = (iso, es, options = { day: 'numeric', month: 'long' }) => new Date(`${iso}T12:00:00`).toLocaleDateString(es ? 'es-ES' : 'en-GB', options);
const weekday = (iso, es) => { const name = longDate(iso, es, { weekday: 'long' }); return name[0].toUpperCase() + name.slice(1); };

// Menus, lists and pantry shelves carry no date of their own: remember when each one last changed.
let stamps = null;
let stampsFile = '';
function stampOf(key, revision) {
  const file = path.join(dataDir(), 'thing-dates.json');
  if (file !== stampsFile) {
    stampsFile = file;
    try { stamps = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { stamps = {}; }
  }
  if (stamps[key]?.revision !== revision) {
    stamps[key] = { revision, at: nowIso() };
    try { writeJsonAtomic(file, stamps); } catch { /* the date is kept in memory until the folder can be written */ }
  }
  return stamps[key].at;
}

// ───────────────────────────── recipes and drafts ─────────────────────────────

const lineText = (line, es) => [amount(line.quantity, line.unit, es), line.name].filter(Boolean).join(' ') + (line.optional ? (es ? ' (opcional)' : ' (optional)') : '');
const recipeLines = (state, recipe) => recipe.ingredients.map((i) => ({ name: nameOf(state, i.ingredientId), quantity: i.quantity, unit: i.unit, optional: i.optional }));
const draftLines = (draft) => draft.ingredients.map((i) => ({ name: i.name, quantity: i.quantity, unit: i.unit, optional: i.optional }));
const timesText = (r, es) => [r.servings ? `${r.servings} ${es ? 'raciones' : 'servings'}` : '', (r.prepMin ?? 0) + (r.cookMin ?? 0) ? `${(r.prepMin ?? 0) + (r.cookMin ?? 0)} min` : ''].filter(Boolean).join(' · ');

function recipeMarkdown(recipe, lines, es) {
  return [`# ${recipe.title}`, recipe.description, timesText(recipe, es),
    `## ${es ? 'Ingredientes' : 'Ingredients'}`, lines.map((line) => `- ${lineText(line, es)}`).join('\n'),
    `## ${es ? 'Preparación' : 'Method'}`, recipe.steps.map((step, i) => `${i + 1}. ${step.text}`).join('\n'),
    recipe.sourceUrl || recipe.url ? `${es ? 'Fuente' : 'Source'}: ${recipe.sourceUrl || recipe.url}` : ''].filter(Boolean).join('\n\n');
}

function recipeHtml(recipe, lines, es) {
  return `<!doctype html><html lang="${es ? 'es' : 'en'}"><meta charset="utf-8"><title>${html(recipe.title)}</title>
<style>body{font:16px/1.5 Georgia,serif;max-width:44em;margin:2em auto;padding:0 1em}h1{margin:0}ul{columns:2;padding-left:1.2em}li{break-inside:avoid;margin:.3em 0}</style>
<h1>${html(recipe.title)}</h1><p>${html([recipe.description, timesText(recipe, es)].filter(Boolean).join(' · '))}</p>
<h2>${es ? 'Ingredientes' : 'Ingredients'}</h2><ul>${lines.map((line) => `<li>${html(lineText(line, es))}</li>`).join('')}</ul>
<h2>${es ? 'Preparación' : 'Method'}</h2><ol>${recipe.steps.map((step) => `<li>${html(step.text)}</li>`).join('')}</ol></html>\n`;
}

/** schema.org Recipe, the shape import_recipe_jsonld reads back. */
function recipeJson(recipe, lines, es, uri) {
  const minutes = (value) => (value ? `PT${value}M` : undefined);
  return { '@context': 'https://schema.org', '@type': 'Recipe', '@id': uri, name: recipe.title, description: recipe.description || undefined,
    recipeYield: recipe.servings ? String(recipe.servings) : undefined, prepTime: minutes(recipe.prepMin), cookTime: minutes(recipe.cookMin),
    recipeCuisine: recipe.cuisine, url: recipe.sourceUrl || recipe.url, recipeIngredient: lines.map((line) => lineText({ ...line, optional: false }, es)),
    recipeInstructions: recipe.steps.map((step) => ({ '@type': 'HowToStep', text: step.text })) };
}

const imageOf = (recipe) => {
  const src = recipe.image || recipe.source?.thumbnail || recipe.media?.thumbnail;
  if (!src) return null;
  if (/^https?:/.test(src)) return src;
  const file = path.join(dataDir(), 'media', path.basename(src));
  return fs.existsSync(file) ? file : null;
};

function recipeBlocks(recipe, lines, es) {
  const photo = imageOf(recipe);
  return [photo ? image(photo, recipe.title) : null, text(recipeMarkdown(recipe, lines, es), { format: 'markdown' })].filter(Boolean);
}

function recipeThing(state, recipe, cooked) {
  const es = isSpanish(state);
  const mine = cooked.get(recipe.id) ?? [];
  const web = recipe.sourceUrl || recipe.source?.url;
  return thing('recipe', recipe.id, recipe.title, { ...(/^https?:/.test(web ?? '') ? { web } : {}), created: recipe.createdAt, updated: recipe.updatedAt ?? recipe.source?.importedAt ?? recipe.createdAt,
    revision: `r-${recipe.revision ?? digest(recipe)}`,
    summary: [timesText(recipe, es), recipe.ingredients.slice(0, 4).map((i) => nameOf(state, i.ingredientId).toLowerCase()).join(', '),
      mine.length ? (es ? `hecha ${mine.length === 1 ? 'una vez' : `${mine.length} veces`}` : `cooked ${mine.length === 1 ? 'once' : `${mine.length} times`}`) : ''].filter(Boolean).join(' · ') });
}

// ───────────────────────────── the week ─────────────────────────────

function weeksOf(state) {
  const date = now();
  const weeks = new Map();
  for (const selection of ['current', 'next']) {
    const week = menuWeek(date, selection);
    const plan = freshWeek(state, week);
    if (plan) weeks.set(week, plan);
  }
  for (const [week, saved] of Object.entries(state.menuArchives ?? {})) if (!weeks.has(week)) weeks.set(week, saved.plan);
  return weeks;
}
const mondayOf = (iso) => menuWeek(new Date(`${iso}T12:00:00`), 'current');
const weekRows = (state, week, plan) => plan.days.map((day, i) => ({ date: addDays(week, i), title: day.title, recipeId: day.recipeId,
  servings: day.servings ?? recipesOf(state).find((r) => r.id === day.recipeId)?.servings ?? null }));
const weekRevision = (rows) => `r-${digest(rows)}`;
const weekTitle = (week, es) => (es ? `Menú del ${longDate(week, es)}` : `Menu for the week of ${longDate(week, es)}`);
const weekTable = (rows, es) => [es ? ['Día', 'Plato', 'Raciones'] : ['Day', 'Meal', 'Servings'], rows.map((row) => [`${weekday(row.date, es)} ${Number(row.date.slice(8))}`, row.title, row.servings])];

// ───────────────────────────── shopping, pantry, tickets, orders ─────────────────────────────

const shoppingRows = (state) => shoppingView(state).sections.flatMap((section) => section.items.map((item) => ({ ...item, section: section.label })));
const shoppingTable = (rows, es) => [es ? ['Producto', 'Cantidad', 'Unidad', 'Sección', 'Estimado (€)'] : ['Item', 'Quantity', 'Unit', 'Section', 'Estimate (€)'],
  rows.map((row) => [row.name, row.qty, row.unit, row.section, row.estimate?.amount ?? null])];
const shelfRows = (state, place) => pantryView(state, today()).filter((item) => item.location === place);
const shelfTable = (rows, es) => [es ? ['Alimento', 'Cantidad', 'Unidad', 'Caduca', 'Fecha estimada'] : ['Food', 'Quantity', 'Unit', 'Expires', 'Estimated date'],
  rows.map((row) => [row.name, row.qty, row.unit, row.expiresAt, row.expiry_kind === 'estimated' ? (es ? 'sí' : 'yes') : ''])];
const itemRevision = (item) => `r-${digest([item.name, item.location, item.qty, item.unit, item.expiresAt, item.openedAt, item.leftover])}`;
const expiryText = (item, es) => (item.expiresAt ? `${item.expiry_kind === 'estimated' ? '≈ ' : ''}${longDate(item.expiresAt, es)}` : '');
const ticketRows = (ticket) => ticket.lines.filter((line) => line.status !== 'ignored').map((line) => [line.ingredient ?? line.name, line.qty, line.unit, line.total]);
const TICKET_COLUMNS = (es) => (es ? ['Producto', 'Cantidad', 'Unidad', 'Importe (€)'] : ['Item', 'Quantity', 'Unit', 'Amount (€)']);
const ticketTitle = (ticket, es) => [ticket.store || (es ? 'Ticket de compra' : 'Receipt'), ticket.date ? longDate(ticket.date, es) : ''].filter(Boolean).join(', ');
const orderTitle = (order, es) => { const { name } = purchaseMerchant(order); return name ? `${es ? 'Pedido a' : 'Order from'} ${name}` : es ? 'Pedido de comida' : 'Food order'; };
const orderRows = (order) => order.lines.map((line) => [line.name, line.quantity, line.unit, line.received, menuPurchaseLinePending(line)]);
const ORDER_COLUMNS = (es) => (es ? ['Producto', 'Pedido', 'Unidad', 'Recibido', 'Pendiente'] : ['Item', 'Ordered', 'Unit', 'Received', 'Pending']);

export function kitchenThings(q, state = readKitchen()) {
  const es = isSpanish(state);
  const out = [];
  const wanted = (kind, id) => q.wants(kind) && (!q.id || q.id === String(id));
  if (q.wants('recipe')) {
    const cooked = Map.groupBy(state.makes, (make) => make.recipeId);
    const needle = fold(q.text ?? '');
    // The sample recipes answer when asked by address; the list holds the person's own.
    for (const recipe of q.id ? recipesOf(state) : state.recipes) {
      if (!wanted('recipe', recipe.id)) continue;
      out.push({ ...recipeThing(state, recipe, cooked), matched: Boolean(needle) && recipe.ingredients.some((i) => fold(nameOf(state, i.ingredientId)).includes(needle)) });
    }
  }
  for (const draft of state.drafts) {
    if (!wanted('recipe-draft', draft.id)) continue;
    out.push(thing('recipe-draft', draft.id, draft.title, { ...(/^https?:/.test(draft.url ?? '') ? { web: draft.url } : {}), created: draft.createdAt, updated: draft.createdAt, revision: `r-${digest(draft)}`,
      summary: es ? `Por revisar · ${draft.ingredients.length} ingredientes, ${draft.steps.length} pasos` : `To review · ${draft.ingredients.length} ingredients, ${draft.steps.length} steps` }));
  }
  if (q.wants('menu-day')) {
    const week = q.id && /^\d{4}-\d\d-\d\d$/.test(q.id) ? mondayOf(q.id) : null;
    for (const [monday, plan] of weeksOf(state)) {
      if (q.id && monday !== week) continue;
      const rows = weekRows(state, monday, plan);
      const revision = weekRevision(rows);
      out.push(thing('menu-day', q.id ?? monday, weekTitle(monday, es), { updated: stampOf(`menu-day/${monday}`, revision), revision, summary: rows.map((row) => row.title).join(', ') }));
    }
  }
  if (wanted('shopping', 'current')) {
    const rows = shoppingRows(state);
    const revision = `r-${digest(rows.map((r) => [r.ingredient_id, r.name, r.qty, r.unit]))}`;
    if (rows.length || q.id) out.push(thing('shopping', 'current', es ? 'Lista de la compra' : 'Shopping list', { updated: stampOf('shopping/current', revision), revision,
      summary: `${rows.length} ${es ? 'productos' : 'items'}: ${rows.slice(0, 8).map((r) => r.name.toLowerCase()).join(', ')}` }));
  }
  if (q.wants('pantry-place') || q.wants('pantry-item')) {
    const view = pantryView(state, today());
    for (const place of PLACES) {
      const items = view.filter((item) => item.location === place);
      if (!wanted('pantry-place', place) || (!items.length && !q.id)) continue;
      const revision = `r-${digest(items.map(itemRevision))}`;
      const soon = items.filter((item) => item.days_left !== null && item.days_left <= 3).length;
      out.push(thing('pantry-place', place, PLACE_NAMES[place][es ? 0 : 1], { updated: stampOf(`pantry-place/${place}`, revision), revision,
        summary: es ? `${items.length} alimentos${soon ? `, ${soon} por gastar en tres días` : ''}` : `${items.length} foods${soon ? `, ${soon} to use within three days` : ''}` }));
    }
    for (const item of view) {
      if (!wanted('pantry-item', item.ingredientId)) continue;
      const revision = itemRevision(item);
      out.push(thing('pantry-item', item.ingredientId, item.name, { updated: stampOf(`pantry-item/${item.ingredientId}`, revision), revision,
        summary: [PLACE_NAMES[item.location][es ? 0 : 1], amount(item.qty, item.unit, es), item.expiresAt ? `${es ? 'caduca' : 'expires'} ${expiryText(item, es)}` : ''].filter(Boolean).join(' · ') }));
    }
  }
  for (const saved of state.tickets) {
    if (!wanted('ticket', saved.id)) continue;
    out.push(thing('ticket', saved.id, ticketTitle(saved, es), { created: saved.importedAt, updated: saved.importedAt, revision: `r-${digest(saved.lines)}`,
      summary: [money(saved.total, es), `${saved.lines.length} ${es ? 'líneas' : 'lines'}`].filter(Boolean).join(' · ') }));
  }
  for (const order of state.menuPurchases ?? []) {
    if (!wanted('menu-purchase', order.id)) continue;
    const revision = `r-${order.revision}-${digest([order.lines, order.merchant, order.expected_on])}`;
    out.push(thing('menu-purchase', order.id, orderTitle(order, es), { updated: stampOf(`menu-purchase/${order.id}`, revision), revision,
      summary: [ORDER_STATUS[menuPurchaseStatus(order)]?.[es ? 0 : 1], order.lines.map((line) => line.name.toLowerCase()).join(', '), order.expected_on ? `${es ? 'llega' : 'due'} ${longDate(order.expected_on, es)}` : ''].filter(Boolean).join(' · ') }));
  }
  return out;
}

function open(ref, state) {
  if (ref.kind === 'recipe') return recipesOf(state).find((r) => r.id === ref.id);
  if (ref.kind === 'recipe-draft') return state.drafts.find((d) => d.id === ref.id);
  if (ref.kind === 'menu-day') {
    if (!/^\d{4}-\d\d-\d\d$/.test(ref.id)) return null;
    const week = mondayOf(ref.id);
    const plan = weeksOf(state).get(week);
    return plan ? { week, rows: weekRows(state, week, plan) } : null;
  }
  if (ref.kind === 'shopping') return ref.id === 'current' ? shoppingRows(state) : null;
  if (ref.kind === 'pantry-place') return PLACES.includes(ref.id) ? shelfRows(state, ref.id) : null;
  if (ref.kind === 'pantry-item') return pantryView(state, today()).find((item) => item.ingredientId === ref.id);
  if (ref.kind === 'ticket') { const saved = state.tickets.find((t) => t.id === ref.id); return saved && ticketView(saved, state); }
  if (ref.kind === 'menu-purchase') return (state.menuPurchases ?? []).find((order) => order.id === ref.id);
  return null;
}

export function kitchenPreview(ref, state = readKitchen()) {
  const it = open(ref, state);
  if (!it) return null;
  const es = isSpanish(state);
  switch (ref.kind) {
    case 'recipe': return recipeBlocks(it, recipeLines(state, it), es);
    case 'recipe-draft': return [...recipeBlocks(it, draftLines(it), es), it.url && /^https?:/.test(it.url) ? link(it.url, it.title, { site: it.media?.platform }) : null];
    case 'menu-day': return [table(...weekTable(it.rows, es))];
    case 'shopping': return [table(...shoppingTable(it, es))];
    case 'pantry-place': return [table(...shelfTable(it, es))];
    case 'pantry-item': return [facts([[['Dónde', 'Where'], PLACE_NAMES[it.location][es ? 0 : 1]], [['Cantidad', 'Quantity'], amount(it.qty, it.unit, es)], [['Caduca', 'Expires'], expiryText(it, es)],
      [['Abierto', 'Opened'], it.openedAt ? longDate(it.openedAt, es) : ''], [['Guardado', 'Added'], it.addedAt ? longDate(it.addedAt, es) : ''],
      [['Recetas', 'Recipes'], recipesOf(state).filter((r) => r.ingredients.some((i) => i.ingredientId === it.ingredientId)).slice(0, 4).map((r) => r.title).join(', ')]])];
    case 'ticket': return [table(TICKET_COLUMNS(es), ticketRows(it)), facts([[['Total', 'Total'], money(it.total, es)], [['Fecha', 'Date'], it.date ? longDate(it.date, es) : ''], [['Tienda', 'Store'], it.store]])];
    default: return [table(ORDER_COLUMNS(es), orderRows(it)), facts([[['Estado', 'Status'], ORDER_STATUS[menuPurchaseStatus(it)]?.[es ? 0 : 1]], [['Llega', 'Due'], it.expected_on ? longDate(it.expected_on, es) : ''], [['Referencia', 'Reference'], purchaseMerchant(it).reference]])];
  }
}

const markdownTable = (columns, rows) => [columns, columns.map(() => '---'), ...rows].map((row) => `| ${row.map((v) => String(v ?? '').replaceAll('|', '\\|')).join(' | ')} |`).join('\n');

export function kitchenMaterial(ref, type, state = readKitchen()) {
  const it = open(ref, state);
  if (!it) return null;
  const es = isSpanish(state);
  if (ref.kind === 'recipe' || ref.kind === 'recipe-draft') {
    const lines = ref.kind === 'recipe' ? recipeLines(state, it) : draftLines(it);
    if (type === 'recipe/json') return data(recipeJson(it, lines, es, ref.uri));
    return content(type === 'document/html' ? recipeHtml(it, lines, es) : recipeMarkdown(it, lines, es));
  }
  if (ref.kind === 'menu-day') {
    if (type === 'deadline/ics') return content(buildIcs(it.rows.map((row) => ({ uid: `menu-${row.date}@cookhoard`, summary: row.title, start: row.date, all_day: true, url: recipeUri(row.recipeId),
      description: row.servings ? `${row.servings} ${es ? 'raciones' : 'servings'}` : '' })), { name: weekTitle(it.week, es) }));
    const [columns, rows] = weekTable(it.rows, es);
    return content(type === 'table/csv' ? csv(columns, rows) : `# ${weekTitle(it.week, es)}\n\n${markdownTable(columns, rows)}\n`);
  }
  if (ref.kind === 'shopping') return content(type === 'table/csv' ? csv(...shoppingTable(it, es)) : shoppingView(state).markdown);
  if (ref.kind === 'pantry-place') return content(type === 'table/csv' ? csv(...shelfTable(it, es)) : markdownTable(...shelfTable(it, es)));
  if (ref.kind === 'pantry-item') return data({ name: it.name, quantity: it.qty ?? null, unit: it.unit ?? null, place: it.location, expires: it.expiresAt ?? null, expiry: it.expiry_kind ?? null, uri: ref.uri });
  if (ref.kind === 'ticket') {
    if (type === 'table/csv') return content(csv(TICKET_COLUMNS(es), ticketRows(it)));
    return data({ merchant: it.store, date: it.date, amount: it.total, currency: 'EUR', category: es ? 'Alimentación' : 'Groceries', document: it.doc_id ? `hoard://kafka/document/${encodeURIComponent(it.doc_id)}` : null,
      lines: it.lines.map((line) => ({ name: line.ingredient ?? line.name, quantity: line.qty, unit: line.unit, amount: line.total })), uri: ref.uri });
  }
  if (type === 'table/csv') return content(csv(ORDER_COLUMNS(es), orderRows(it)));
  const merchant = purchaseMerchant(it);
  return data({ merchant: merchant.name || null, reference: merchant.reference || null, expected_on: it.expected_on ?? null, status: menuPurchaseStatus(it),
    lines: it.lines.map((line) => ({ line_id: line.line_id, name: line.name, quantity: line.quantity, unit: line.unit, received: line.received })), uri: ref.uri });
}

export function installKitchenMaterials(app) {
  installMaterials(app, { app: 'cookhoard', things: (q) => kitchenThings(q), preview: (ref) => kitchenPreview(ref), material: (ref, type) => kitchenMaterial(ref, type) });
}

export { SHOPPING_LIST_URI };
