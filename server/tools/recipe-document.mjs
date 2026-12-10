import { addDays, getSettings } from '@cookhoard/core';
import { isoDay, now, today } from '../clock.mjs';
import { callApp, emit } from '../hub.mjs';
import { parse as parseFamilyUri } from '../hoard-commons/fam-open.js';
import { recipeUri } from '../related.mjs';
import { readKitchen, updateKitchen } from '../store.mjs';
import { amountLeft, archiveMenuRevision, archiveMenuSnapshot, copyMenuDays, fail, freshWeek, ingredientRef, menuWeek, menuWeekArg, nameOf, purchaseMerchant, recipesOf, tool, z } from './common.mjs';
import { importShoppingText, shoppingEntries, shoppingView } from './pantry.mjs';
import { findPurchase, prepareShoppingPurchase, purchaseReceipts, purchaseUri } from './purchases.mjs';

const SHOPPING_URI = 'hoard://cookhoard/shopping/current';
const referenceUri = ({ uri, locator }) => locator ? `${uri}#${encodeURIComponent(locator)}` : uri;

async function fileText(title, text) {
  const answer = await callApp('kafka', 'doc_add_text', { title, text, kind: 'other' }, { timeoutMs: 20_000 });
  const id = answer.result?.documents?.[0]?.id ?? answer.result?.duplicate_of;
  return answer.ok && typeof id === 'string' && id
    ? { status: 'filed', uri: `hoard://kafka/document/${encodeURIComponent(id)}` }
    : { status: 'unavailable' };
}

async function findArchivedDocuments(terms) {
  const replies = await Promise.all(terms.map((text) => callApp('kafka', 'docs_list', { text, limit: 20 }, { timeoutMs: 8000 })));
  const docs = new Map();
  for (const reply of replies) {
    if (!reply.ok) continue;
    for (const doc of reply.result?.documents ?? []) {
      if (!doc.id) continue;
      docs.set(doc.id, { uri: `hoard://kafka/document/${encodeURIComponent(doc.id)}`, title: doc.title ?? '',
        date: doc.issue_date ?? doc.created_at ?? null });
    }
  }
  const documents = [...docs.values()].sort((a, b) => String(b.date ?? '').localeCompare(String(a.date ?? '')));
  return { status: replies.some((reply) => reply.ok) ? 'ok' : 'unavailable', documents };
}

async function readArchivedDocument(uri) {
  const target = parseFamilyUri(uri);
  if (target?.app !== 'kafka' || target.kind !== 'document' || !target.id) {
    fail('Indica la dirección de un documento de familia.', { code: 'invalid_family_document' });
  }
  const page = /^page:(\d+)$/i.exec(target.locator ?? '');
  const reply = await callApp('kafka', 'doc_get', { doc: target.id, include_text: true,
    ...(page ? { pages: [Number(page[1])] } : {}) }, { timeoutMs: 12000 });
  if (!reply.ok) return null;
  const title = reply.result?.document?.title?.trim();
  const text = (reply.result?.pages ?? []).flatMap((entry) => (entry.text ?? '').split(/\r?\n/))
    .filter((line) => !title || line.trim() !== title).join('\n');
  const source_uri = target.locator ? `${target.uri}#${encodeURIComponent(target.locator)}` : target.uri;
  return { text, source_uri };
}

function readArchivedMeals(text) {
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const days = [];
  for (let index = 0; index + 1 < lines.length; index += 1) {
    const day = parseFamilyUri(lines[index]);
    if (day?.app !== 'cookhoard' || day.kind !== 'menu-day' || !z.iso.date().safeParse(day.id).success) continue;
    const recipe = parseFamilyUri(lines[index + 1]);
    if (recipe?.app !== 'cookhoard' || recipe.kind !== 'recipe') continue;
    const weekday = (new Date(`${day.id}T12:00:00`).getDay() + 6) % 7;
    const portions = /·\s*(\d+)\s+(?:raci[oó]n(?:es)?|servings?)$/i.exec(lines[index - 1] ?? '');
    days[weekday] ??= { recipeId: recipe.id, servings: portions ? Number(portions[1]) : undefined };
  }
  return days;
}

export const DOCUMENT_TOOLS = [
  tool({
    name: 'recipe_export_document',
    idempotent: true,
    openWorld: true,
    schema: z.object({ recipe_id: z.string().min(1) }),
    description: 'File a recipe in the family document archive. Archivar una receta como documento.\nSends the recipe title, ingredients, steps and original family address. Returns the new or existing document address.\nSinónimos: archivar receta, crear documento de receta, enviar al archivo',
    async run({ recipe_id }) {
      const state = readKitchen();
      const recipe = recipesOf(state).find(({ id }) => id === recipe_id) || fail('Receta no encontrada.');
      const ingredients = recipe.ingredients.map(({ ingredientId, quantity, unit, optional }) => {
        const amount = quantity == null ? '' : [quantity, unit].filter(Boolean).join(' ');
        return `- ${[amount, nameOf(state, ingredientId)].filter(Boolean).join(' ')}${optional ? ' (opcional)' : ''}`;
      });
      const steps = recipe.steps.map(({ text }, index) => `${index + 1}. ${text}`);
      const text = [
        recipe.title, '', recipe.description, '', recipeUri(recipe_id), '',
        'Ingredientes', ...ingredients, '', 'Preparación', ...steps,
      ].join('\n');
      return fileText(recipe.title, text);
    },
  }),
  tool({
    name: 'shopping_archive_document',
    idempotent: true,
    openWorld: true,
    schema: z.object({}),
    description: 'Archive the current shopping list as a family document. Archivar la lista de la compra.\nSends sections and quantities and adds a link back to the current list. Returns the archived document address.\nSinónimos: archivar compra, guardar lista, enviar lista al archivo',
    run: async () => {
      const state = readKitchen();
      const list = shoppingView(state);
      if (!list.count) return { status: 'empty' };
      const es = getSettings(state).lang === 'es';
      const title = `${es ? 'Lista de la compra' : 'Shopping list'} · ${today()}`;
      const text = [title, list.text, `${es ? 'Lista actual' : 'Current list'}\n${SHOPPING_URI}`].join('\n\n');
      return { ...(await fileText(title, text)), source_uri: SHOPPING_URI };
    },
  }),
  tool({
    name: 'menu_archive_document',
    idempotent: true,
    openWorld: true,
    schema: z.object({ week: menuWeekArg }),
    description: 'Archive a weekly menu with day and recipe links. Archivar el menú semanal.\nKeeps the latest archived menu available by date. Reuses the document if the meals and servings match.\nSinónimos: guardar menú semanal, archivar planificación, consultar menú pasado',
    async run({ week: selection }) {
      const week = menuWeek(now(), selection);
      const state = readKitchen();
      const menu = freshWeek(state, week);
      if (!menu) fail('No se encuentra el menú de esa semana.', { status: 404 });
      const plan = archiveMenuSnapshot(state, menu);
      const revision = archiveMenuRevision(plan);
      const saved = state.menuArchives?.[week];
      if (saved?.revision === revision) return { status: 'filed', week, revision, uri: saved.uri };

      const es = getSettings(state).lang === 'es';
      const title = `${es ? 'Menú semanal' : 'Weekly menu'} · ${week}`;
      const rows = plan.days.map((day, index) => {
        const date = addDays(week, index);
        const portions = day.servings ? ` · ${day.servings} ${es ? 'raciones' : 'servings'}` : '';
        return `### ${date} · ${day.title}${portions}\nhoard://cookhoard/menu-day/${date}\n${recipeUri(day.recipeId)}`;
      });
      const result = await fileText(title, [title, ...rows].join('\n\n'));
      if (result.status !== 'filed') return result;
      updateKitchen((current) => {
        const latest = current.menuArchives?.[week];
        const live = freshWeek(current, week);
        if (latest?.revision === revision) return null;
        if (latest?.revision !== saved?.revision && (!live || archiveMenuRevision(archiveMenuSnapshot(current, live)) !== revision)) return null;
        (current.menuArchives ??= {})[week] = { uri: result.uri, revision, plan };
        return current;
      });
      return { ...result, week, revision };
    },
  }),
  tool({
    name: 'menu_archive_search',
    readOnly: true,
    openWorld: true,
    schema: z.object({ query: z.string().trim().default('') }),
    description: 'Find weekly menus in the family document archive. Buscar menús semanales archivados.\nSearches the menu titles in Spanish and English by default. Returns the original document addresses.\nSinónimos: buscar menú archivado, ver menús guardados, recuperar menú',
    run: ({ query }) => findArchivedDocuments(query ? [query] : ['Menú semanal', 'Weekly menu']),
  }),
  tool({
    name: 'menu_archive_import_document',
    idempotent: true,
    openWorld: true,
    schema: z.object({ uri: z.string().trim(), week: menuWeekArg }),
    description: 'Bring the meals of an archived menu into an active week. Traer un menú del archivo.\nUses CookHoard recipe links and servings from the document, preserves pinned meals and keeps the source address.\nSinónimos: importar menú semanal, repetir menú archivado, restaurar platos de un documento',
    async run({ uri, week: selection }) {
      const document = await readArchivedDocument(uri);
      if (!document) return { status: 'unavailable' };
      const date = now();
      const week = menuWeek(date, selection);
      const sourceDays = readArchivedMeals(document.text);
      let result;
      const state = updateKitchen((current) => {
        result = copyMenuDays(current, date, week, sourceDays, document.source_uri);
        return result.changed ? current : null;
      });
      const { changed, ...copy } = result;
      if (changed) emit('cookhoard.menu.planned', { week });
      return { ...copy, week, source_uri: document.source_uri, menu: freshWeek(state, week) };
    },
  }),
  tool({
    name: 'menu_purchase_archive_document',
    idempotent: true,
    openWorld: true,
    schema: z.object({ purchase_id: z.string() }),
    description: 'Archive a menu order with its received quantities. Archivar un pedido del menú.\nKeeps a link to the original order in the document and saves the document address for that revision.\nSinónimos: archivar pedido, enviar pedido al archivo, guardar copia del pedido',
    async run({ purchase_id }) {
      const state = readKitchen();
      const order = findPurchase(state, purchase_id);
      if (!order) fail('No se encuentra el pedido.', { status: 404 });
      const source_uri = purchaseUri(order.id);
      if (order.archive?.revision === order.revision) {
        return { status: 'filed', source_uri, ...order.archive };
      }
      const { lang } = getSettings(state);
      const es = lang === 'es';
      const fmt = new Intl.NumberFormat(lang, { maximumSignificantDigits: 12 });
      const orderTitle = order.source ? (es ? 'Pedido de compra' : 'Shopping order') : (es ? 'Pedido del menú' : 'Menu order');
      const title = `${orderTitle} · ${order.source?.date ?? order.week}`;
      const dates = order.source?.date ?? order.days.map((day) => addDays(order.week, day - 1)).join(', ');
      const labels = es ? ['Días', 'Pedido original', 'Pedido', 'Recibido'] : ['Days', 'Original order', 'Ordered', 'Received'];
      const rows = order.lines.map((line) => {
        const amount = (quantity) => `${fmt.format(quantity)} ${line.unit}`;
        const closed = line.closed_pending ? amountLeft(line.quantity, line.received) : 0;
        return `- ${line.name} · ${labels[2]}: ${amount(line.quantity)} · ${labels[3]}: ${amount(line.received)}` +
          (closed ? ` · ${es ? 'No llegará' : 'Not coming'}: ${amount(closed)}` : '');
      });
      const { name: store, reference } = purchaseMerchant(order);
      const origin = order.source?.uri;
      const originLabel = order.source?.kind === 'repeat'
        ? (es ? 'Pedido que se repite' : 'Order repeated from')
        : (es ? 'Lista de origen' : 'Source list');
      const arrival = order.expected_on ? `${es ? 'Llegada prevista' : 'Expected delivery'}: ${order.expected_on}` : null;
      const text = [title, `${labels[0]}: ${dates}`, ...(store ? [store] : []),
        ...(reference ? [`${es ? 'Referencia del pedido' : 'Order reference'}: ${reference}`] : []), ...(arrival ? [arrival] : []), rows.join('\n'),
        ...(origin ? [`${originLabel}\n${origin}`] : []), `${labels[1]}\n${source_uri}`].join('\n\n');
      const result = await fileText(title, text);
      if (result.status !== 'filed') return result;
      const revision = order.revision;
      updateKitchen((current) => {
        const saved = findPurchase(current, purchase_id);
        if (!saved || saved.archive?.revision >= revision) return null;
        saved.archive = { uri: result.uri, revision };
        return current;
      });
      return { ...result, source_uri, revision };
    },
  }),
  tool({
    name: 'menu_purchase_archive_receipt',
    idempotent: true,
    openWorld: true,
    schema: z.object({ purchase_id: z.string(), receipt_locator: z.string() }),
    description: 'Archive one delivery from a purchase order. Archivar una recepción del pedido.\nFiles the received quantities and links to the original delivery, pantry and shipment. Returns the saved archive address on repeat.\nSinónimos: archivar recepción, guardar albarán de compra, guardar entrega',
    async run({ purchase_id, receipt_locator }) {
      const state = readKitchen();
      const order = findPurchase(state, purchase_id);
      if (!order) fail('No se encuentra el pedido.', { status: 404 });
      const { receipts, deliveries } = purchaseReceipts(state, order);
      const receipt = [...receipts, ...deliveries].find(({ reference }) => reference.locator === receipt_locator);
      if (!receipt) fail('No se encuentra la recepción en este pedido.', { status: 404 });
      const source_uri = referenceUri(receipt.reference);
      if (receipt.archive_uri) return { status: 'filed', source_uri, uri: receipt.archive_uri };
      const { lang } = getSettings(state);
      const es = lang === 'es';
      const date = receipt.received_on ?? isoDay(new Date(receipt.received_at));
      const title = `${es ? 'Recepción de pedido' : 'Order delivery'} · ${date}`;
      const fmt = new Intl.NumberFormat(lang, { maximumSignificantDigits: 12 });
      const quantities = receipt.lines.map(({ name, quantity, unit, item }) =>
        `- ${name} · ${fmt.format(quantity)} ${unit}\n${referenceUri(item)}`).join('\n');
      const text = [
        title, quantities, `${es ? 'Recepción original' : 'Original delivery'}\n${source_uri}`,
        receipt.result && `${es ? 'Despensa' : 'Pantry'}\n${referenceUri(receipt.result)}`,
        receipt.shipment && `${es ? 'Envío' : 'Shipment'}\n${referenceUri(receipt.shipment)}`,
      ].filter(Boolean).join('\n\n');
      const result = await fileText(title, text);
      if (result.status !== 'filed') return result;
      const updated = updateKitchen((current) => {
        const saved = findPurchase(current, purchase_id);
        if (!saved || saved.receipt_archives?.[receipt_locator]) return null;
        (saved.receipt_archives ??= {})[receipt_locator] = result.uri;
        return current;
      });
      return { status: 'filed', source_uri, uri: findPurchase(updated, purchase_id)?.receipt_archives?.[receipt_locator] ?? result.uri };
    },
  }),
  tool({
    name: 'shopping_archive_search',
    readOnly: true,
    openWorld: true,
    schema: z.object({ query: z.string().trim().default('') }),
    description: 'Find archived shopping lists by title or search terms. Buscar listas en el archivo.\nWith no query, searches for shopping list titles in Spanish and English. Returns each original family address.\nSinónimos: buscar lista guardada, traer compra archivada, listas del archivo',
    run: ({ query }) => findArchivedDocuments(query ? [query] : ['Lista de la compra', 'Shopping list']),
  }),
  tool({
    name: 'shopping_purchase_from_document',
    idempotent: true,
    openWorld: true,
    schema: z.object({ uri: z.string().trim() }),
    description: 'Prepare an order from an archived shopping list. Preparar pedido de una lista archivada.\nOrders the measured unchecked lines, preserves the current list and stores the original document link.\nSinónimos: pedir compra archivada, preparar pedido de documento, tramitar lista archivada',
    async run({ uri }) {
      const document = await readArchivedDocument(uri);
      if (!document) return { status: 'unavailable' };
      const entries = shoppingEntries(document.text);
      return prepareShoppingPurchase({ kind: 'document', uri: document.source_uri }, (state, skipped) =>
        entries.flatMap(({ name, qty, unit }) => {
          if (!(qty > 0) || !unit) {
            skipped.add(name);
            return [];
          }
          const ingredient_id = ingredientRef(state, name, { create: true });
          return [{ ingredient_id, name: nameOf(state, ingredient_id), unit, required: qty, missing: qty }];
        }));
    },
  }),
  tool({
    name: 'shopping_import_document',
    idempotent: true,
    openWorld: true,
    schema: z.object({ uri: z.string().trim() }),
    description: 'Bring an archived checklist into the shopping list. Traer una lista de la compra del archivo.\nReads a family document or page with extracted text and adds its pending quantities without changing pantry stock.\nSinónimos: importar lista archivada, traer lista al carrito, añadir lista de documento',
    async run({ uri }) {
      const document = await readArchivedDocument(uri);
      if (!document) return { status: 'unavailable', added: [], skipped: [] };
      const imported = importShoppingText(document.text);
      return { status: imported.added.length || imported.skipped.length ? 'imported' : 'empty', source_uri: document.source_uri, ...imported };
    },
  }),
];
