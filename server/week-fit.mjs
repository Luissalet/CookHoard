// «Fit the week»: the menu against the family agenda and what expires. The agenda is read through the Hub; the result is a proposal
// on the week, so each day is kept or discarded in the menu itself.
import fs from 'node:fs';
import { DEFAULT_STAPLES, addDays, fitWeek, getSettings, pantryView } from '@cookhoard/core';
import { now, today } from './clock.mjs';
import { status } from './hoard-link.js';
import { readKitchen } from './store.mjs';
import { fail, freshWeek, lexOf, menuWeek, recipesOf } from './tools/common.mjs';

let proposals = null;
export const useProposals = (value) => { proposals = value; };

const OPEN_AT = 18.5;       // the evening, in hours: when dinner can start being made…
const CLOSE_AT = 21.5;      // …and when it should be over
const TO_EAT = 30;
const READY = new Set(['lacteos', 'panaderia', 'charcuteria', 'desayuno_dulces', 'bebidas']);
const COUNTS = new Set(['', 'event', 'meeting', 'appointment', 'class', 'trip']);

/** What the family has on between two days: { ok, items }. Without the Hub the week is fitted to the pantry alone. */
export async function familyAgenda(from, to, timeoutMs = 8000) {
  const { hub, tokenFile } = status();
  try {
    const token = fs.readFileSync(tokenFile, 'utf8').trim();
    const response = await fetch(`${hub}/api/today/agenda?from=${from}&to=${to}`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(timeoutMs) });
    if (!response.ok) return { ok: false, items: [] };
    const body = await response.json();
    return { ok: Array.isArray(body.items), items: body.items ?? [] };
  } catch {
    return { ok: false, items: [] };
  }
}

const hours = (date, day) => (date - new Date(`${day}T00:00:00`)) / 3_600_000;
/** Minutes left to cook on the evenings that have something on: the longest free stretch, less the time to eat. */
export function busyEvenings(items, days) {
  return days.flatMap((date) => {
    const on = items.filter((item) => item.app !== 'cookhoard' && !item.all_day && /T\d/.test(String(item.start)) && (item.end || COUNTS.has(String(item.kind ?? '')))).map((item) => {
      const from = hours(new Date(item.start), date);
      return { title: item.title, from, to: item.end && /T\d/.test(String(item.end)) ? hours(new Date(item.end), date) : from + 1 };
    }).filter((item) => item.to > OPEN_AT && item.from < CLOSE_AT).sort((a, b) => a.from - b.from);
    if (!on.length) return [];
    let at = OPEN_AT;
    let free = 0;
    for (const item of on) { free = Math.max(free, item.from - at); at = Math.max(at, item.to); }
    free = Math.max(free, CLOSE_AT - at);
    return [{ date, minutes: Math.max(10, Math.round(free * 60) - TO_EAT), title: on.map((item) => item.title).join(', ') }];
  });
}

const list = (words, and) => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} ${and} ${words.at(-1)}`);
function why(change, en) {
  const day = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString(en ? 'en-GB' : 'es-ES', { weekday: 'long', day: 'numeric' });
  const out = [];
  if (change.uses.length) out.push(en ? `Uses ${list(change.uses.map((x) => `${x.name.toLowerCase()} (expires ${day(x.expires)})`), 'and')}` : `Gasta ${list(change.uses.map((x) => `${x.name.toLowerCase()} (caduca el ${day(x.expires)})`), 'y')}`);
  if (change.evening && change.minutes !== null && change.minutes <= change.evening.minutes) out.push(en ? `${change.evening.title}: ready in ${change.minutes} min` : `${change.evening.title}: se hace en ${change.minutes} min`);
  if (!out.length) out.push(change.missing.length ? (en ? 'Fits better with the other days' : 'Encaja mejor con los otros días') : en ? 'You have everything' : 'Tienes todo');
  if (change.missing.length) out.push(en ? `To buy: ${change.missing.join(', ').toLowerCase()}` : `Hay que comprar ${list(change.missing, 'y').toLowerCase()}`);
  if (change.swapped) out.push(en ? `Swapped with ${day(change.swapped)}` : `Se cambia por el del ${day(change.swapped)}`);
  return `${out.join('. ')}.`;
}

export async function fitMenu({ week: selection = 'current', diet = [] } = {}) {
  const state = readKitchen();
  const monday = menuWeek(now(), selection);
  const plan = freshWeek(state, monday);
  if (!plan) fail('Esa semana no tiene menú todavía: planifícala primero.', { code: 'no_menu', status: 404 });
  const en = getSettings(state).lang === 'en';
  const days = plan.days.map((day, i) => ({ date: addDays(monday, i), recipeId: day.recipeId, title: day.title, ...(day.servings ? { servings: day.servings } : {}), ...(day.pinned ? { pinned: true } : {}) }));
  const agenda = await familyAgenda(days[0].date, days.at(-1).date);
  const evenings = busyEvenings(agenda.items, days.map((day) => day.date).filter((date) => date >= today()));
  const cooked = {};
  for (const make of state.makes) { const date = make.createdAt.slice(0, 10); if (!(cooked[make.recipeId] > date)) cooked[make.recipeId] = date; }
  const pantry = pantryView(state, today());
  const stock = pantry.filter((item) => !item.leftover).map(({ ingredientId, name, qty, unit, expiresAt, section }) => ({ ingredientId, name, qty, unit, expiresAt, ready: READY.has(section) }));
  const fitted = fitWeek({ days, recipes: recipesOf(state), stock, today: today(), staples: DEFAULT_STAPLES, lex: lexOf(state), evenings, cooked, diet, servings: getSettings(state).defaultServings });
  const changes = fitted.changes.map((change) => ({ date: change.date, day: change.index + 1, before: change.before.title, recipe_id: change.after.recipeId, after: change.after.title, reason: why(change, en) }));
  const leftovers = pantry.filter((item) => item.leftover).map((item) => ({ name: item.name, servings: item.qty, expires: item.expiresAt }));
  const base = { week: monday, changes, agenda_read: agenda.ok, busy_evenings: evenings, leftovers, wasted_before: fitted.wasted_before, wasted_after: fitted.wasted_after };
  if (!changes.length || !proposals) return { ...base, proposal: null };
  const uri = `hoard://cookhoard/menu-day/${monday}`;
  for (const old of (await proposals.list({ uri })).proposals) if (old.agent === 'cook' && old.uri === uri) await proposals.withdraw(old.id);
  const twin = (title, id) => (state.recipes.some((r) => r.title === title) && !state.recipes.some((r) => r.id === id) ? `${title} (de ejemplo)` : title);
  const opened = await proposals.open(uri, en ? 'Fit the week' : 'Ajustar la semana', { agent: 'cook', bind: false,
    // Of two dishes that swap days, the second hangs from the first: they are kept or dropped together.
    changes: changes.map((change, i) => { const pair = fitted.changes[i].swapped; return { ref: change.date, path: `days/${change.date}/meal`, after: twin(change.after, change.recipe_id), reason: change.reason, ...(pair && pair < change.date ? { depends_on: [pair] } : {}) }; }) });
  const saved = fitted.wasted_before.filter((name) => !fitted.wasted_after.includes(name));
  await proposals.ready(opened.id, [saved.length ? (en ? `Uses up ${list(saved, 'and').toLowerCase()}` : `Aprovecha ${list(saved, 'y').toLowerCase()}`) : '',
    evenings.length ? (en ? `Busy evenings: ${evenings.length}` : `Tardes ocupadas: ${evenings.length}`) : agenda.ok ? '' : en ? 'The family agenda did not answer' : 'La agenda de la familia no ha contestado'].filter(Boolean).join('. '));
  return { ...base, proposal: { id: opened.id, uri, url: `/#/menu/${selection === 'next' ? 'next' : ''}` } };
}
