import { createHash } from 'node:crypto';
import { knowGet, knowRemember } from '../hoard-commons/fam-services.js';
import { recipeUri } from '../related.mjs';
import { readKitchen } from '../store.mjs';
import { fail, nameOf, tool, z } from './common.mjs';

const schema = z.object({ recipe_id: z.string().min(1) });
const PERSONAL = Object.freeze({ sphere: 'personal' });
const address = (recipe_id) => ({ uri: recipeUri(recipe_id), scope: PERSONAL });

export const RECIPE_MEMORY_TOOLS = [
  tool({
    name: 'recipe_publish',
    schema,
    idempotent: true,
    openWorld: true,
    description: 'Publish an owned recipe in central memory. Publicar una receta propia.\nSends its family address, title and ingredient names. Returns published, queued or unavailable. Use the same tool to publish updates.\nSinónimos: publicar receta, memoria central, compartir receta',
    async run({ recipe_id }) {
      const state = readKitchen();
      const recipe = state.recipes.find(({ id }) => id === recipe_id) || fail('Receta propia no encontrada.');
      const item = { uri: recipeUri(recipe_id), scope: PERSONAL, kind: 'recipe', title: recipe.title,
        text: [...new Set(recipe.ingredients.map(({ ingredientId }) => nameOf(state, ingredientId)))].join(', ') };
      const revision = createHash('sha256').update(JSON.stringify([item, recipe.revision ?? null])).digest('hex');
      const answer = await knowRemember(item, { idempotencyKey: `recipe-${revision}`, timeoutS: 5 });
      return { uri: item.uri, status: answer.ok ? 'published' : answer.queued ? 'queued' : 'unavailable' };
    },
  }),
  tool({
    name: 'recipe_memory_status',
    schema,
    readOnly: true,
    openWorld: true,
    description: 'Check whether central memory holds a recipe address. Consultar una receta en la memoria central.\nReports published, missing or unavailable. A cached answer is flagged.\nSinónimos: buscar receta en memoria, estado de publicación',
    async run({ recipe_id }) {
      const { uri, scope } = address(recipe_id);
      const answer = await knowGet(uri, { scope, timeoutS: 4 });
      const items = answer.ok ? answer.result?.items : null;
      const status = !Array.isArray(items) ? 'unavailable' : items.some((item) => item?.uri === uri) ? 'published' : 'missing';
      return { uri, status, cached: Boolean(answer.cached) };
    },
  }),
];
