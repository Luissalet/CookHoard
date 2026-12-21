// The family's gestures (Space, Ctrl K, drag, tray: /api/family/gestures.js) with what this kitchen can do with its things.
import { useEffect } from 'react';
import { call } from './api.js';
import { NAV } from './App.jsx';
import { thingUri } from './proposals.jsx';
import { applyTheme } from './theme.js';

/** The attributes that turn a row into one of the family's things. */
export const thing = (kind, id, title) => ({ 'data-hoard-thing': thingUri(kind, id), 'data-hoard-title': title });

const ROUTES = { recipe: (id) => ['recipes', id], 'recipe-draft': (id) => ['import', 'drafts', id], 'menu-day': (id) => ['menu', 'date', id], shopping: () => ['shopping'], 'pantry-item': (id) => ['pantry', id],
  'pantry-place': (id) => ['pantry', 'place', id], ticket: (id) => ['prices', 'ticket', id], 'menu-purchase': (id) => ['shopping', 'orders', id] };
const both = (es, en) => ({ es, en });
/** Tells the screens that something changed outside of them; they listen as they listen to the assistant. */
export const changed = () => document.dispatchEvent(new CustomEvent('cook-changed'));

export function useGestures({ t, lang, go, toast, refreshCounts }) {
  useEffect(() => {
    const does = (work, done) => async (things) => {
      try { const out = await work(things); if (done) toast(done(out, things)); refreshCounts(); changed(); } catch (error) { toast(error.message, 'danger'); }
    };
    const all = (kind) => (things) => things.length > 0 && things.every((x) => x.kind === kind);
    const one = (kind) => (things) => things.length === 1 && things[0].kind === kind;
    const actions = [
      { id: 'cook', title: both('Cocinar', 'Cook'), icon: 'play', when: one('recipe'), run: ([x]) => go('recipes', x.id, 'cook') },
      { id: 'missing', title: both('Añadir lo que falta a la compra', 'Add what is missing to the shopping list'), icon: 'plus', when: all('recipe'),
        run: does((things) => Promise.all(things.map((x) => call('recipe_shopping_add', { recipe_id: x.id }))), (out) => t('recipe.added', { n: out.reduce((n, x) => n + x.added.length, 0) })) },
      { id: 'save', title: both('Guardar en mi recetario', 'Save to my recipes'), icon: 'save', when: all('recipe'), run: does((things) => Promise.all(things.map((x) => call('set_recipe_saved', { recipe_id: x.id, saved: true }))), () => t('settings.saved')) },
      { id: 'used', title: both('Se ha acabado', 'Used up'), icon: 'ok', when: all('pantry-item'), run: does((things) => Promise.all(things.map((x) => call('set_kitchen_item', { ingredient_id: x.id, checked: false }))), () => t('pantry.usedUp')) },
      ...NAV.map((id) => ({ id: `go-${id}`, title: both(null, null), icon: 'go', when: (things) => !things.length, run: () => go(id) })).map((a, i) => ({ ...a, title: t(`nav.${NAV[i]}`) })),
      { id: 'new-recipe', title: both('Traer una receta', 'Bring a recipe in'), icon: 'plus', when: (things) => !things.length, run: () => go('import') },
      { id: 'cooked', title: both('Historial de cocina', 'Cooking history'), icon: 'go', when: (things) => !things.length, run: () => go('recipes', 'history') },
      { id: 'orders', title: both('Pedidos', 'Orders'), icon: 'go', when: (things) => !things.length, run: () => go('shopping', 'orders') },
      { id: 'theme', title: both('Cambiar entre claro y oscuro', 'Switch between light and dark'), icon: 'moon', when: (things) => !things.length, run: () => applyTheme(document.documentElement.dataset.theme === 'light' ? 'dark' : 'light') },
    ];
    window.hoardGestures = Object.assign(window.hoardGestures || {}, {
      actions, ctrlK: true,
      open: (x) => { const route = ROUTES[x.kind]?.(x.id); if (!route) return false; go(...route); return true; },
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
    // «Next» of a proposal reached a change of another page: go there.
    const reach = (event) => {
      const uri = event.detail?.change?.uri;
      const [, , app, kind, id] = String(uri ?? '').split('/');
      if (app !== 'cookhoard' || !ROUTES[kind]) return;
      if ([...document.querySelectorAll('[data-proposal-mark]')].some((el) => el.getAttribute('aria-current') === 'true' || el.dataset.proposalUri === uri)) return;
      const hash = `#/${ROUTES[kind](decodeURIComponent(id)).map(encodeURIComponent).join('/')}`;
      if (!location.hash.startsWith(hash)) location.hash = hash;
    };
    document.addEventListener('hoard-proposal-select', reach);
    if (window.hoardGestures.provide) provide();
    document.addEventListener('hoard-gestures', provide);
    document.addEventListener('hoard-converted', changed);
    return () => { document.removeEventListener('hoard-proposal-select', reach); document.removeEventListener('hoard-gestures', provide); document.removeEventListener('hoard-converted', changed); };
  }, [t, lang, go, toast, refreshCounts]);
}

/** A place that takes things of the family: `take(things)` gets [{uri, kind, id, title}] and says whether it kept them. */
export function dropZone(take) {
  const mine = (event) => [...event.dataTransfer.types].includes('application/x-hoard-thing');
  return {
    'data-hoard-own-drop': '',
    onDragOver: (event) => { if (!mine(event)) return; event.preventDefault(); event.currentTarget.dataset.over = ''; },
    onDragLeave: (event) => { if (!event.currentTarget.contains(event.relatedTarget)) delete event.currentTarget.dataset.over; },
    onDrop: (event) => {
      delete event.currentTarget.dataset.over;
      if (!mine(event)) return;
      event.preventDefault();
      event.stopPropagation();
      const things = window.hoardGestures?.dragData?.(event) ?? [];
      take(things.map((x) => { const [, , app, kind, id] = x.uri.split('/'); return { ...x, app, kind, id: decodeURIComponent(id ?? '') }; }).filter((x) => x.app === 'cookhoard'));
    },
  };
}
