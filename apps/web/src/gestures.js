// What this kitchen can do with its things in the family's shared menu (/api/family/gestures.js), and taking from the pantry with a way back.
import { useEffect } from 'react';
import { call } from './api.js';
import { NAV } from './App.jsx';

const ROUTES = { recipe: (id) => ['recipes', id], 'recipe-draft': (id) => ['import', 'drafts', id], 'menu-day': (id) => ['menu', 'date', id], shopping: () => ['shopping'],
  'pantry-item': (id) => ['pantry', id], 'pantry-place': (id) => ['pantry', 'place', id], 'menu-purchase': (id) => ['shopping', 'orders', id] };
const both = (es, en) => ({ es, en });
/** Tells the screens that something changed outside of them. */
export const changed = () => document.dispatchEvent(new CustomEvent('cook-changed'));

/** Finish these pantry items, leftovers included, and offer to put them back. */
export async function takeOut(ids, { message, toast, refresh }) {
  const tokens = [];
  const done = () => { refresh(); changed(); };
  const undo = async () => {
    try {
      for (const token of [...tokens].reverse()) await call('pantry_undo_use_up', { undo: token });
    } catch (error) { toast(error.message, 'danger'); }
    done();
  };
  try {
    for (const id of ids) tokens.push((await call('pantry_use_up', { ingredient_id: id })).undo);
  } finally {
    if (tokens.length) {
      if (window.hoardGestures?.toast) window.hoardGestures.toast(message, { actions: [{ title: both('Deshacer', 'Undo'), run: undo }], ms: 15000 });
      else toast(message);
      done();
    }
  }
}

export function useGestures({ t, go, toast, refreshCounts }) {
  useEffect(() => {
    const does = (work, done) => async (things) => {
      try { const out = await work(things); if (done) toast(done(out)); refreshCounts(); changed(); } catch (error) { toast(error.message, 'danger'); }
    };
    const all = (kind) => (things) => things.length > 0 && things.every((x) => x.kind === kind);
    const one = (kind) => (things) => things.length === 1 && things[0].kind === kind;
    const none = (things) => !things.length;
    const idOf = (x) => decodeURIComponent(x.id);
    const actions = [
      { id: 'cook', title: both('Cocinar', 'Cook'), icon: 'play', when: one('recipe'), run: ([x]) => go('recipes', idOf(x), 'cook') },
      { id: 'missing', title: both('Añadir lo que falta a la compra', 'Add what is missing to the shopping list'), icon: 'plus', when: all('recipe'),
        run: does((things) => Promise.all(things.map((x) => call('recipe_shopping_add', { recipe_id: idOf(x) }))), (out) => t('recipe.added', { n: out.reduce((n, x) => n + x.added.length, 0) })) },
      { id: 'save', title: both('Guardar en mi recetario', 'Save to my recipes'), icon: 'save', when: all('recipe'),
        run: does((things) => Promise.all(things.map((x) => call('set_recipe_saved', { recipe_id: idOf(x), saved: true }))), () => t('settings.saved')) },
      { id: 'used', title: both('Se ha acabado', 'Used up'), icon: 'ok', when: all('pantry-item'),
        run: (things) => takeOut(things.map(idOf), { message: t('pantry.usedUp'), toast, refresh: refreshCounts }).catch((error) => toast(error.message, 'danger')) },
      ...NAV.map(({ id }) => ({ id: `go-${id}`, title: t(`nav.${id}`), icon: 'go', when: none, run: () => go(id) })),
      { id: 'new-recipe', title: both('Traer una receta', 'Bring a recipe in'), icon: 'plus', when: none, run: () => go('import') },
      { id: 'cooked', title: both('Historial de cocina', 'Cooking history'), icon: 'go', when: none, run: () => go('recipes', 'history') },
      { id: 'orders', title: both('Pedidos', 'Orders'), icon: 'go', when: none, run: () => go('shopping', 'orders') },
    ];
    window.hoardGestures = Object.assign(window.hoardGestures || {}, {
      actions, ctrlK: true,
      open: (x) => { const route = ROUTES[x.kind]?.(decodeURIComponent(x.id)); if (!route) return false; go(...route); return true; },
    });
    const provide = () => {
      window.hoardGestures.provide?.('recipes', async (text) => {
        if (!text || text.trim().length < 2) return [];
        const { recipes } = await call('find_recipes', { query: text, limit: 6 });
        return recipes.map((r) => ({ group: t('nav.recipes'), title: r.title, detail: r.totalMin ? `${r.totalMin} min` : '', icon: 'recipe', always: true, run: () => go('recipes', r.id) }));
      });
      window.hoardGestures.provide?.('pantry', async (text) => {
        if (!text || text.trim().length < 2) return [];
        const plain = (value) => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
        const { items } = await call('pantry_list', {});
        return items.filter((x) => plain(x.name).includes(plain(text.trim()))).slice(0, 5).map((x) => ({ group: t('nav.pantry'), title: x.name, detail: t(`pantry.${x.location}`), icon: 'ok', always: true, run: () => go('pantry', x.id) }));
      });
    };
    if (window.hoardGestures.provide) provide();
    document.addEventListener('hoard-gestures', provide);
    return () => document.removeEventListener('hoard-gestures', provide);
  }, [t, go, toast, refreshCounts]);
}
