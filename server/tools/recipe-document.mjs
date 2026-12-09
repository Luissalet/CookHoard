import { callApp } from '../hub.mjs';
import { recipeUri } from '../related.mjs';
import { readKitchen } from '../store.mjs';
import { fail, nameOf, recipesOf, tool, z } from './common.mjs';

export const RECIPE_DOCUMENT_TOOL = tool({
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
    const answer = await callApp('kafka', 'doc_add_text', { title: recipe.title, text, kind: 'other' }, { timeoutMs: 20_000 });
    const id = answer.result?.documents?.[0]?.id ?? answer.result?.duplicate_of;
    return answer.ok && typeof id === 'string' && id
      ? { status: 'filed', uri: `hoard://kafka/document/${encodeURIComponent(id)}` }
      : { status: 'unavailable' };
  },
});
