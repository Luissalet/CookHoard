import { addDays, getSettings } from '@cookhoard/core';
import { now, today } from '../clock.mjs';
import { callApp } from '../hub.mjs';
import { parse as parseFamilyUri } from '../hoard-commons/fam-open.js';
import { recipeUri } from '../related.mjs';
import { readKitchen, updateKitchen } from '../store.mjs';
import { amountLeft, archiveMenuRevision, archiveMenuSnapshot, fail, freshWeek, menuWeek, menuWeekArg, nameOf, recipesOf, tool, z } from './common.mjs';
import { importShoppingText, shoppingView } from './pantry.mjs';
import { findPurchase, purchaseUri } from './purchases.mjs';

const SHOPPING_URI = 'hoard://cookhoard/shopping/current';

async function fileText(title, text) {
  const answer = await callApp('kafka', 'doc_add_text', { title, text, kind: 'other' }, { timeoutMs: 20_000 });
  const id = answer.result?.documents?.[0]?.id ?? answer.result?.duplicate_of;
  return answer.ok && typeof id === 'string' && id
    ? { status: 'filed', uri: `hoard://kafka/document/${encodeURIComponent(id)}` }
    : { status: 'unavailable' };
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
      const title = `${es ? 'Pedido del menú' : 'Menu order'} · ${order.week}`;
      const dates = order.days.map((day) => addDays(order.week, day - 1)).join(', ');
      const labels = es ? ['Días', 'Pedido original', 'Pedido', 'Recibido'] : ['Days', 'Original order', 'Ordered', 'Received'];
      const rows = order.lines.map((line) => {
        const amount = (quantity) => `${fmt.format(quantity)} ${line.unit}`;
        const closed = line.closed_pending ? amountLeft(line.quantity, line.received) : 0;
        return `- ${line.name} · ${labels[2]}: ${amount(line.quantity)} · ${labels[3]}: ${amount(line.received)}` +
          (closed ? ` · ${es ? 'No llegará' : 'Not coming'}: ${amount(closed)}` : '');
      });
      const text = [title, `${labels[0]}: ${dates}`, rows.join('\n'), `${labels[1]}\n${source_uri}`].join('\n\n');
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
    name: 'shopping_archive_search',
    readOnly: true,
    openWorld: true,
    schema: z.object({ query: z.string().trim().default('') }),
    description: 'Find archived shopping lists by title or search terms. Buscar listas en el archivo.\nWith no query, searches for shopping list titles in Spanish and English. Returns each original family address.\nSinónimos: buscar lista guardada, traer compra archivada, listas del archivo',
    async run({ query }) {
      const terms = query ? [query] : ['Lista de la compra', 'Shopping list'];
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
    },
  }),
  tool({
    name: 'shopping_import_document',
    idempotent: true,
    openWorld: true,
    schema: z.object({ uri: z.string().trim() }),
    description: 'Bring an archived checklist into the shopping list. Traer una lista de la compra del archivo.\nReads a family document or page with extracted text and adds its pending quantities without changing pantry stock.\nSinónimos: importar lista archivada, traer lista al carrito, añadir lista de documento',
    async run({ uri }) {
      const target = parseFamilyUri(uri);
      if (target?.app !== 'kafka' || target.kind !== 'document' || !target.id) {
        fail('Indica la dirección de un documento de familia.', { code: 'invalid_family_document' });
      }
      const page = /^page:(\d+)$/i.exec(target.locator ?? '');
      const reply = await callApp('kafka', 'doc_get', { doc: target.id, include_text: true,
        ...(page ? { pages: [Number(page[1])] } : {}) }, { timeoutMs: 12000 });
      if (!reply.ok) return { status: 'unavailable', added: [], skipped: [] };
      const title = reply.result?.document?.title?.trim();
      const text = (reply.result?.pages ?? []).flatMap((entry) => (entry.text ?? '').split(/\r?\n/))
        .filter((line) => !title || line.trim() !== title).join('\n');
      const imported = importShoppingText(text);
      const source_uri = target.locator ? `${target.uri}#${encodeURIComponent(target.locator)}` : target.uri;
      return { status: imported.added.length || imported.skipped.length ? 'imported' : 'empty', source_uri, ...imported };
    },
  }),
];
