// Fits a planned week to the days as they come: what expires is cooked before it does, a busy evening gets a quick dish, and a day
// only changes when it is worth it. No model: every candidate week gets a score and the best single change (another dish, or two
// days swapped) is applied until none helps. The pantry is played forward, so the same broccoli is not counted twice.
import type { Recipe } from './types';
import { recipeTraits } from './diet';
import { ingredientName, type Lexicon } from './ingredients';
import { fold } from './text';
import { fold } from './text';

export interface FitDay { date: string; recipeId: string; title: string; servings?: number; pinned?: boolean; }
export interface FitStock { ingredientId: string; name: string; qty: number | null; unit: string | null; expiresAt: string | null;
  /** Eaten as it is (yoghurt, bread, fruit): not cooking it is not throwing it away. */
  ready?: boolean; }
export interface FitEvening { date: string; minutes: number; title: string; }
export interface FitInput {
  days: FitDay[]; recipes: Recipe[]; stock: FitStock[]; today: string; staples: string[]; lex: Lexicon;
  /** Minutes there are to cook on the evenings with something on the agenda. */
  evenings?: FitEvening[];
  /** Recipes cooked lately: { recipeId: 'YYYY-MM-DD' }. */
  cooked?: Record<string, string>;
  /** Only recipes of these diets. */
  diet?: string[];
  servings?: number;
}
export interface FitChange { date: string; index: number; before: FitDay; after: FitDay; minutes: number | null; uses: { name: string; expires: string }[]; evening: FitEvening | null; missing: string[]; saves: number; swapped: string | null; }
export interface FitResult { changes: FitChange[]; wasted_before: string[]; wasted_after: string[]; }

const UNIT: Record<string, [string, number]> = { kg: ['g', 1000], g: ['g', 1], l: ['ml', 1000], ml: ['ml', 1], cl: ['ml', 10] };
const amount = (qty: number | null | undefined, unit: string | null | undefined): [string, number] | null => {
  if (!qty) return null;
  const [base, factor] = UNIT[(unit ?? '').toLowerCase()] ?? [(unit ?? 'ud').toLowerCase(), 1];
  return [base, qty * factor];
};
const minutesOf = (recipe: Recipe): number | null => (recipe.prepMin ?? 0) + (recipe.cookMin ?? 0) || null;
const gap = (from: string, to: string): number => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000);

interface Played { score: number; perDay: { uses: { id: string; name: string; expires: string }[]; missing: string[] }[]; wasted: string[]; }

export function fitWeek(input: FitInput): FitResult {
  const { today, lex } = input;
  const byId = new Map(input.recipes.map((recipe) => [recipe.id, recipe]));
  const staples = new Set(input.staples);
  const evenings = new Map((input.evenings ?? []).map((evening) => [evening.date, evening]));
  const last = input.days[input.days.length - 1]?.date ?? today;
  const free = input.days.map((day) => day.date >= today && !day.pinned);
  const diet = input.diet ?? [];
  const pool = input.recipes.filter((recipe) => !diet.length || diet.every((d) => recipeTraits(recipe, lex).diet.includes(d)));
  const perishable = input.stock.filter((item) => item.expiresAt && item.expiresAt >= today && item.expiresAt <= last && !item.ready);

  function play(ids: string[]): Played {
    const left = new Map(input.stock.map((item) => [item.ingredientId, { item, rest: amount(item.qty, item.unit) }]));
    const used = new Set<string>();
    const seen = new Set<string>();
    const perDay: Played['perDay'] = [];
    let score = 0;
    ids.forEach((id, i) => {
      const day = input.days[i]!;
      const recipe = byId.get(id);
      const out: Played['perDay'][number] = { uses: [], missing: [] };
      perDay.push(out);
      if (!recipe || day.date < today) return;
      const portions = day.servings ?? input.servings ?? recipe.servings ?? 0;
      const factor = recipe.servings && portions ? portions / recipe.servings : 1;
      let needed = 0;
      let covered = 0;
      for (const line of recipe.ingredients) {
        if (line.optional || staples.has(line.ingredientId)) continue;
        needed += 1;
        const have = left.get(line.ingredientId);
        const wants = amount(line.quantity ? line.quantity * factor : null, line.unit);
        const good = have && (!have.item.expiresAt || have.item.expiresAt >= day.date) && !(have.rest && have.rest[1] <= 0);
        if (!good) { out.missing.push(ingredientName(line.ingredientId, lex)); continue; }
        covered += have.rest && wants && have.rest[0] === wants[0] && have.rest[1] < wants[1] ? have.rest[1] / wants[1] : 1;
        if (have.rest && wants && have.rest[0] === wants[0]) have.rest = [have.rest[0], have.rest[1] - wants[1]];
        else if (have.rest && !wants) have.rest = [have.rest[0], 0];
        if (have.item.expiresAt && have.item.expiresAt <= last && !used.has(line.ingredientId)) out.uses.push({ id: line.ingredientId, name: have.item.name, expires: have.item.expiresAt });
        used.add(line.ingredientId);
      }
      score += needed ? (covered / needed) * 1.5 - Math.max(0, out.missing.length - 1) * 0.3 : 0;
      const minutes = minutesOf(recipe);
      const limit = evenings.get(day.date)?.minutes;
      if (limit !== undefined) score -= minutes === null ? 0.6 : minutes > limit ? 1.4 + Math.min(2, (minutes - limit) / 20) : 0;
      const since = input.cooked?.[id];
      if (since && gap(since, day.date) < 4) score -= 1.2;
      const name = fold(recipe.title);          // an example recipe may repeat the title of an own one
      if (seen.has(name)) score -= 6;
      seen.add(name);
    });
    const wasted = perishable.filter((item) => !used.has(item.ingredientId));
    return { score: score - wasted.length * 1.8, perDay, wasted: wasted.map((item) => item.name) };
  }

  const start = input.days.map((day) => day.recipeId);
  const cost = (ids: string[]) => ids.reduce((sum, id, i) => sum + (id === start[i] ? 0 : 1.2), 0);
  const first = play(start);
  let now = [...start];
  let best = first.score;
  for (let round = 0; round < 24; round += 1) {
    let next: string[] | null = null;
    let top = best + 0.05;
    const attempt = (ids: string[]) => { const value = play(ids).score - cost(ids); if (value > top) { top = value; next = ids; } };
    for (let i = 0; i < now.length; i += 1) {
      if (!free[i]) continue;
      for (const recipe of pool) if (recipe.id !== now[i]) attempt(now.map((id, k) => (k === i ? recipe.id : id)));
      for (let j = i + 1; j < now.length; j += 1) if (free[j]) attempt(now.map((id, k) => (k === i ? now[j]! : k === j ? now[i]! : id)));
    }
    if (!next) break;
    now = next;
    best = top;
  }
  const end = play(now);
  const changes = now.flatMap((id, i): FitChange[] => {
    if (id === start[i]) return [];
    const day = input.days[i]!;
    const recipe = byId.get(id)!;
    const old = byId.get(day.recipeId);
    const minutes = minutesOf(recipe);
    const other = now.findIndex((x, k) => k !== i && x === day.recipeId && start[k] === id);
    return [{ date: day.date, index: i, swapped: other >= 0 ? input.days[other]!.date : null, before: day, after: { ...day, recipeId: id, title: recipe.title }, minutes, missing: end.perDay[i]!.missing,
      uses: end.perDay[i]!.uses.map(({ name, expires }) => ({ name, expires })), evening: evenings.get(day.date) ?? null,
      saves: old && minutes !== null ? Math.max(0, (minutesOf(old) ?? minutes) - minutes) : 0 }];
  });
  return { changes, wasted_before: first.wasted, wasted_after: end.wasted };
}
