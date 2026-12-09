import { getSettings } from '@cookhoard/core';
import { today } from '../clock.mjs';
import { callApp } from '../hub.mjs';
import { parse as parseFamilyUri } from '../hoard-commons/fam-open.js';
import { recipeUri } from '../related.mjs';
import { readKitchen } from '../store.mjs';
import { fail, nameOf, recipesOf, tool, z } from './common.mjs';
import { importShoppingText, shoppingView } from './pantry.mjs';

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
