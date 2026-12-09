// Weekly menu planner: greedily pick season-fitting recipes with variety (limit repeats of the
// same cuisine / temperature). Optionally nudged by what's already in the pantry.
import type { Recipe, Hemisphere } from './types';
import { recommend } from './recommend';
import { seasonForMonth, dishSeasonFit } from './season';

export interface MenuDay { label: string; recipeId: string; title: string; servings?: number; pinned?: boolean; }
export interface MenuPlan { days: MenuDay[]; season: string; source_uri?: string; }

/** Local Monday of the week, used to keep a saved menu attached to its week. */
export function menuWeekKey(date: Date = new Date()): string {
  const monday = new Date(date);
  monday.setHours(12, 0, 0, 0);
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  return `${monday.getFullYear()}-${String(monday.getMonth() + 1).padStart(2, '0')}-${String(monday.getDate()).padStart(2, '0')}`;
}

/** Change one day's recipe without changing the rest of the menu. */
export function replaceMenuDay(plan: MenuPlan, recipes: Recipe[], index: number): MenuPlan {
  const current = plan.days[index];
  if (!current || recipes.length < 2) return plan;
  const usedElsewhere = new Set(plan.days.filter((_, i) => i !== index).map((d) => d.recipeId));
  const start = recipes.findIndex((r) => r.id === current.recipeId);
  for (let offset = 1; offset <= recipes.length; offset++) {
    const replacement = recipes[(start + offset + recipes.length) % recipes.length];
    if (replacement && replacement.id !== current.recipeId && !usedElsewhere.has(replacement.id)) {
      return { ...plan, days: plan.days.map((d, i) => i === index
        ? { label: d.label, recipeId: replacement.id, title: replacement.title, ...(d.pinned ? { pinned: true } : {}) } : d) };
    }
  }
  return plan;
}

export interface MenuContext {
  month?: number;
  hemisphere?: Hemisphere;
  pantry?: string[];
  staples?: Set<string>;
  days?: number;
  pinnedDays?: (MenuDay | undefined)[];
}

export function planWeek(recipes: Recipe[], ctx: MenuContext = {}): MenuPlan {
  const month = ctx.month ?? new Date().getMonth() + 1;
  const hemi = ctx.hemisphere ?? 'N';
  const season = seasonForMonth(month, hemi);
  const days = ctx.days ?? 7;

  const base = ctx.pantry
    ? recommend(recipes, { pantry: ctx.pantry, month, hemisphere: hemi, staples: ctx.staples })
        .map((s) => ({ recipe: s.recipe, fit: dishSeasonFit(s.recipe, season) + s.coverage }))
    : recipes.map((r) => ({ recipe: r, fit: dishSeasonFit(r, season) }));

  const ranked = base.sort((a, b) => b.fit - a.fit);
  const pinnedDays = ctx.pinnedDays?.slice(0, days) ?? [];
  const pinnedIds = new Set(pinnedDays.flatMap((day) => day ? [day.recipeId] : []));
  const alternatives = ranked.filter(({ recipe }) => !pinnedIds.has(recipe.id));
  const candidates = alternatives.length ? alternatives : ranked;
  let pool = [...candidates];
  const planned: MenuDay[] = [];
  const usedCuisine = new Map<string, number>();
  const usedTemp = new Map<string, number>();
  const countRecipe = (recipe: Recipe) => {
    const cuisine = recipe.cuisine ?? '';
    const temperature = recipe.temperature ?? '';
    usedCuisine.set(cuisine, (usedCuisine.get(cuisine) ?? 0) + 1);
    usedTemp.set(temperature, (usedTemp.get(temperature) ?? 0) + 1);
  };
  const recipesById = new Map(recipes.map((recipe) => [recipe.id, recipe]));
  for (const day of pinnedDays) {
    const recipe = day && recipesById.get(day.recipeId);
    if (recipe) countRecipe(recipe);
  }

  for (let index = 0; index < days; index += 1) {
    const pinned = pinnedDays[index];
    if (pinned) {
      planned.push(pinned);
      continue;
    }
    if (pool.length === 0) pool = [...candidates];
    if (pool.length === 0) break;
    const varied = pool.findIndex(({ recipe }) =>
      (usedCuisine.get(recipe.cuisine ?? '') ?? 0) < 2 && (usedTemp.get(recipe.temperature ?? '') ?? 0) < 3);
    const [{ recipe }] = pool.splice(Math.max(0, varied), 1);
    planned.push({ label: `D${index + 1}`, recipeId: recipe.id, title: recipe.title });
    countRecipe(recipe);
  }

  return { season, days: planned };
}
