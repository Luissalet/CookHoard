// Friendly (approximate) nutrition estimate per serving. Not medical advice: a ballpark from a small table of raw foods, per 100 g.
import type { Recipe } from './types';

export interface Nutrition { kcal: number; protein: number; carbs: number; fat: number; }
/** `missing`: ingredients the table does not know, so the figures leave them out. */
export interface RecipeNutrition extends Nutrition { missing: string[]; }

// id: kcal, protein, carbohydrates, fat
const PER_100G: Record<string, [number, number, number, number]> = {
  tomato: [18, 0.9, 3.9, 0.2], cucumber: [15, 0.7, 3.6, 0.1], green_pepper: [20, 0.9, 4.6, 0.2], onion: [40, 1.1, 9.3, 0.1], garlic: [149, 6.4, 33, 0.5], carrot: [41, 0.9, 10, 0.2], pumpkin: [26, 1, 6.5, 0.1], potato: [77, 2, 17, 0.1],
  brocoli: [34, 2.8, 6.6, 0.4], espinacas: [23, 2.9, 3.6, 0.4], calabacin: [17, 1.2, 3.1, 0.3], berenjena: [25, 1, 5.9, 0.2], puerro: [61, 1.5, 14, 0.3], coliflor: [25, 1.9, 5, 0.3], lechuga: [15, 1.4, 2.9, 0.2], champinones: [22, 3.1, 3.3, 0.3], setas: [22, 3.1, 3.3, 0.3],
  pimiento_rojo: [31, 1, 6, 0.3], judias_verdes: [31, 1.8, 7, 0.2], guisantes: [81, 5.4, 14, 0.4], maiz: [86, 3.3, 19, 1.4], repollo: [25, 1.3, 5.8, 0.1], apio: [16, 0.7, 3, 0.2], aguacate: [160, 2, 8.5, 15], boniato: [86, 1.6, 20, 0.1], esparragos: [20, 2.2, 3.9, 0.1], alcachofas: [47, 3.3, 11, 0.2],
  tomate_triturado: [32, 1.6, 7, 0.3], tomate_frito: [75, 1.4, 9, 3.6], aceitunas: [145, 1, 3.8, 15],
  lemon: [29, 1.1, 9.3, 0.3], apple: [52, 0.3, 14, 0.2], banana: [89, 1.1, 23, 0.3], orange: [47, 0.9, 12, 0.1], fresas: [32, 0.7, 7.7, 0.3], pera: [57, 0.4, 15, 0.1], uvas: [69, 0.7, 18, 0.2], pasas: [299, 3.1, 79, 0.5],
  bread: [265, 9, 49, 3.2], pasta: [350, 12, 71, 1.5], arroz: [360, 7, 79, 0.7], harina: [364, 10, 76, 1], avena: [379, 13, 68, 6.5], cuscus: [376, 13, 77, 0.6], quinoa: [368, 14, 64, 6], pan_rallado: [395, 13, 72, 5.3],
  lentil: [352, 25, 63, 1.1], garbanzos: [364, 19, 61, 6], alubias: [333, 23, 60, 0.8],
  egg: [143, 13, 1.1, 9.5], leche: [61, 3.2, 4.8, 3.3], yogur: [61, 3.5, 4.7, 3.3], mantequilla: [717, 0.9, 0.1, 81], nata: [292, 2.2, 3.4, 30], queso: [350, 25, 2, 27], queso_fresco: [174, 12, 3, 13], mozzarella: [280, 22, 2.2, 17], parmesan: [431, 38, 4.1, 29],
  chicken: [165, 25, 0, 7], ternera: [200, 26, 0, 10], cerdo: [242, 24, 0, 16], carne_picada: [230, 19, 0, 17], chorizo: [455, 24, 1.9, 38], jamon: [240, 30, 0.5, 13], jamon_serrano: [240, 30, 0.5, 13], bacon: [417, 13, 1.4, 40], pavo: [135, 24, 0, 4],
  salmon: [208, 20, 0, 13], merluza: [78, 17, 0, 1], bacalao: [82, 18, 0, 0.7], atun: [130, 28, 0, 1], anchoas: [210, 29, 0, 10], sardinas: [185, 21, 0, 11], gambas: [85, 20, 0, 0.5], calamares: [92, 16, 3, 1.4], mejillones: [86, 12, 3.7, 2.2],
  basil: [23, 3.2, 2.7, 0.6], pine_nuts: [673, 14, 13, 68], almendras: [579, 21, 22, 50], nueces: [654, 15, 14, 65], olive_oil: [884, 0, 0, 100], sugar: [387, 0, 100, 0], miel: [304, 0.3, 82, 0], chocolate: [546, 4.9, 61, 31], tofu: [76, 8, 1.9, 4.8],
  salt: [0, 0, 0, 0], black_pepper: [0, 0, 0, 0], water: [0, 0, 0, 0], vinegar: [18, 0, 0, 0],
};

// What one piece weighs, for the ingredients counted by the piece (100 g otherwise).
const PIECE: Record<string, number> = { egg: 55, garlic: 5, lemon: 100, onion: 130, potato: 170, carrot: 70, tomato: 120, puerro: 150, banana: 110, apple: 160, orange: 170, yogur: 125, anchoas: 50, cucumber: 200, calabacin: 200, pan: 60, bread: 60 };
// Oil weighs less than water; the rest of what is measured by volume counts as water.
const DENSITY: Record<string, number> = { olive_oil: 0.92 };
const SPOONS: [RegExp, number][] = [[/^(ml|mililitros?)$/, 1], [/^(cl|centilitros?)$/, 10], [/^(l|litros?)$/, 1000], [/^(cda|cdas|cucharadas?|tbsp|tablespoons?)$/, 15], [/^(cdta|cdtas|cdita|cditas|cucharaditas?|tsp|teaspoons?)$/, 5], [/^(tazas?|cups?)$/, 240], [/^(vasos?|glass(es)?)$/, 200], [/^(chorros?|chorritos?|splash)$/, 10]];

/** Approximate grams for an ingredient line. */
function grams(id: string, unit: string | undefined, qty: number | undefined): number {
  const q = qty ?? 1;
  const u = (unit ?? '').trim().toLowerCase().replace(/\.$/, '');
  if (/^(g|gr|gramos?|grams?)$/.test(u)) return q;
  if (/^(kg|kilos?|kilogramos?)$/.test(u)) return q * 1000;
  if (/^(mg)$/.test(u)) return q / 1000;
  for (const [pattern, ml] of SPOONS) if (pattern.test(u)) return q * ml * (DENSITY[id] ?? 1);
  if (/^(dientes?|cloves?)/.test(u)) return q * 5;
  if (/^(manojos?|bunch(es)?)$/.test(u)) return q * 30;
  if (/^(pizcas?|pinch(es)?)$/.test(u)) return q * 0.5;
  if (/^(rodajas?|lonchas?|rebanadas?|hojas?|slices?|lea(f|ves)|ramas?|ramitas?|sprigs?)$/.test(u)) return q * (/^hoja|^lea/.test(u) ? 1 : /^ram|^sprig/.test(u) ? 5 : 25);
  return q * (PIECE[id] ?? 100);
}

/** Per-serving nutrition estimate, or null if none of the ingredients are known. */
export function estimateRecipeNutrition(recipe: Recipe): RecipeNutrition | null {
  const total = [0, 0, 0, 0];
  const missing: string[] = [];
  let known = 0;
  for (const ri of recipe.ingredients) {
    const row = PER_100G[ri.ingredientId];
    if (!row) { missing.push(ri.ingredientId); continue; }
    known++;
    const g = grams(ri.ingredientId, ri.unit, ri.quantity) / 100;
    row.forEach((value, i) => { total[i] = (total[i] ?? 0) + value * g; });
  }
  if (known === 0) return null;
  const s = recipe.servings && recipe.servings > 0 ? recipe.servings : 1;
  const [kcal = 0, protein = 0, carbs = 0, fat = 0] = total.map((value) => Math.round(value / s));
  return { kcal, protein, carbs, fat, missing };
}
