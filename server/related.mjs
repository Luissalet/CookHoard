// «Related across the family» queries use the stored recipe or purchase selected by the page.
// Recipes use their title and main ingredients. Purchases use their reference and ingredients.
// The server queries all spheres with the current shared client.
import * as famRelated from './hoard-commons/fam-related.js';
import { installKnown } from './hoard-commons/fam-known.js';
import { readKitchen } from './store.mjs';
import { parse as parseFamilyUri } from './hoard-commons/fam-open.js';
import { findPurchase, purchaseRelatedQuery } from './tools/purchases.mjs';
import { recipesOf, nameOf } from './tools/common.mjs';

const { related, openTarget, relatedScript, RELATED_PATH, OPEN_SUFFIX, SCRIPT_PATH, DEFAULT_LIMIT, MAX_LIMIT } = famRelated;
export { RELATED_PATH, OPEN_SUFFIX, SCRIPT_PATH };
export const RELATED_SCOPE = famRelated.ALL_SCOPE ?? Object.freeze({ sphere: 'personal' });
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
  return { uri: recipeUri(recipe.id), title: String(recipe.title || '').trim(), text: names.join(', ') || null, scope: RELATED_SCOPE };
}

/** The recipe a request is about: `uri` (hoard://cookhoard/recipe/<id>) or `recipe` (<id>); null when it names none. */
export function recipeOfRequest(query = {}, state = readKitchen()) {
  const uri = String(one(query.uri) || '').trim();
  const id = uri ? recipeIdOf(uri) : String(one(query.recipe) || '').trim() || null;
  return id ? recipesOf(state).find((r) => r.id === id) || null : null;
}

/**
 * GET /api/family/related, /api/family/related/open and /api/family/related.js, and the known routes and script that
 * the related element loads next to it. Call it before installSpa.
 * `ask` / `open` default to the shared package's related() / openTarget() (tests pass fakes only when they must).
 */
export function installRecipeRelated(app, { ask = related, open = openTarget, timeoutS = 4 } = {}) {
  app.get(RELATED_PATH, async (req, res, next) => {
    try {
      res.set('Cache-Control', 'no-store');
      const state = readKitchen();
      const address = parseFamilyUri(one(req.query.uri));
      const isPurchase = address?.app === 'cookhoard' && address.kind === 'menu-purchase';
      const order = isPurchase ? findPurchase(state, address.id) : null;
      const recipe = isPurchase ? null : recipeOfRequest(req.query || {}, state);
      const query = order ? purchaseRelatedQuery(order) : recipe ? relatedQuery(recipe, state) : null;
      if (!query) return res.status(404).json({ ...empty(isPurchase ? 'unknown_purchase' : 'unknown_recipe'), ok: false });
      const wanted = Number(one(req.query.limit));
      const limit = Number.isFinite(wanted) && wanted > 0 ? Math.min(MAX_LIMIT, Math.trunc(wanted)) : DEFAULT_LIMIT;
      return res.json(await ask({ ...query, excludeApp: 'cookhoard', limit, timeoutS }));
    } catch (error) { return next(error); }
  });
  app.get(RELATED_PATH + OPEN_SUFFIX, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json(await open(one(req.query.uri), one(req.query.locator) || null, { timeoutS }));
  });
  app.get(SCRIPT_PATH, (req, res) => {
    res.set('Cache-Control', 'no-cache').type('application/javascript').send(relatedScript());
  });
  if (typeof app.post === 'function') installKnown(app);
  return { installed: true, path: RELATED_PATH, script: SCRIPT_PATH };
}
