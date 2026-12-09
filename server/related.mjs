// «Related across the family» on a recipe: what the other apps of the family keep about this dish (saved links, notes).
//
// The question is built here, on the server, from the stored recipe; whatever the page sends besides the recipe's URI is
// ignored. Only the title and the names of its main ingredients leave the app: never the description, the steps, the
// source address or its author, the cooking history and its notes, the pantry, prices or the menu. The scope is imposed:
// always the personal sphere, whatever `scope` the request carries.
import {
  related, openTarget, relatedScript, RELATED_PATH, OPEN_SUFFIX, SCRIPT_PATH, DEFAULT_LIMIT, MAX_LIMIT,
} from './hoard-commons/fam-related.js';
import { readKitchen } from './store.mjs';
import { recipesOf, nameOf } from './tools/common.mjs';

export { RELATED_PATH, OPEN_SUFFIX, SCRIPT_PATH };
export const RELATED_SCOPE = Object.freeze({ sphere: 'personal' });
export const MAX_INGREDIENTS = 6;
const PREFIX = 'hoard://cookhoard/recipe/';

const empty = (reason) => ({ ok: true, items: [], apps: [], terms: [], took_ms: 0, reason });
const one = (v) => (Array.isArray(v) ? v[0] : v);

/** The URI of a recipe in the family: hoard://cookhoard/recipe/<id> (the id percent-encoded as one segment). */
export const recipeUri = (id) => PREFIX + encodeURIComponent(String(id)).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

/** The recipe id of a hoard://cookhoard/recipe/<id> URI, else null. */
export function recipeIdOf(uri) {
  const text = String(uri ?? '').trim();
  if (!text.startsWith(PREFIX)) return null;
  const rest = text.slice(PREFIX.length);
  if (!rest || /[/#?]/.test(rest)) return null;
  try { return decodeURIComponent(rest); } catch { return null; }
}

/** The whole question about `recipe` sent to the family memory: its URI, the title, and the main ingredient names as the only text. */
export function relatedQuery(recipe, state = { userIngredients: [], learnedAliases: [] }) {
  const lines = (recipe.ingredients || []).filter((line) => !line.optional);
  const core = lines.filter((line) => line.isCore);
  const names = [...new Set((core.length ? core : lines).map((line) => String(nameOf(state, line.ingredientId) || '').trim()).filter(Boolean))].slice(0, MAX_INGREDIENTS);
  return { uri: recipeUri(recipe.id), title: String(recipe.title || '').trim(), text: names.join(', ') || null, scope: { ...RELATED_SCOPE } };
}

/** The recipe a request is about: `uri` (hoard://cookhoard/recipe/<id>) or `recipe` (<id>); null when it names none. */
export function recipeOfRequest(query = {}, state = readKitchen()) {
  const uri = String(one(query.uri) || '').trim();
  const id = uri ? recipeIdOf(uri) : String(one(query.recipe) || '').trim() || null;
  return id ? recipesOf(state).find((r) => r.id === id) || null : null;
}

/**
 * GET /api/family/related, /api/family/related/open and /api/family/related.js. Call it before installSpa.
 * `ask` / `open` default to the shared package's related() / openTarget() (tests pass fakes only when they must).
 */
export function installRecipeRelated(app, { ask = related, open = openTarget, timeoutS = 1.5 } = {}) {
  app.get(RELATED_PATH, async (req, res, next) => {
    try {
      res.set('Cache-Control', 'no-store');
      const state = readKitchen();
      const recipe = recipeOfRequest(req.query || {}, state);
      if (!recipe) return res.status(404).json({ ...empty('unknown_recipe'), ok: false });
      const wanted = Number(one(req.query.limit));
      const limit = Number.isFinite(wanted) && wanted > 0 ? Math.min(MAX_LIMIT, Math.trunc(wanted)) : DEFAULT_LIMIT;
      return res.json(await ask({ ...relatedQuery(recipe, state), excludeApp: 'cookhoard', limit, timeoutS }));
    } catch (error) { return next(error); }
  });
  app.get(RELATED_PATH + OPEN_SUFFIX, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json(await open(one(req.query.uri), one(req.query.locator) || null, { timeoutS }));
  });
  app.get(SCRIPT_PATH, (req, res) => {
    res.set('Cache-Control', 'no-cache').type('application/javascript').send(relatedScript());
  });
  return { installed: true, path: RELATED_PATH, script: SCRIPT_PATH };
}
