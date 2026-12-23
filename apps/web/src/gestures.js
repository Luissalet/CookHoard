// Taking from the pantry with a way back, said in the family's notice (/api/family/gestures.js).
import { call } from './api.js';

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
