import { addDays, getSettings, isoDay } from '@cookhoard/core';
import { now } from './clock.mjs';
import { AGENDA_PATH, agendaAnswer, agendaAnswerChange, agendaError } from './hoard-link.js';
import { readKitchen } from './store.mjs';
import { freshWeek, menuPurchaseOpen, menuPurchaseStatus, menuWeek, purchaseMerchant } from './tools/common.mjs';
import { purchaseUri } from './tools/purchases.mjs';

const BY_SHOP = { es: 'La fecha la dice la tienda', en: 'The shop says the date' };
const whole = (day) => Date.parse(day + 'T00:00:00Z') / 86400000;

/** A meal taken to another day of its week changes places with the one that was there, as on the menu itself. */
async function changeMenu(c) {
  if (c.kind !== 'menu' || c.action !== 'move') throw agendaError('fixed', 'Eso se cambia en Cook', 'That is changed in Cook');
  const date = now();
  const selection = ['current', 'next'].find((which) => { const at = whole(c.ref) - whole(menuWeek(date, which)); return at >= 0 && at < 7; });
  const meal = selection && freshWeek(readKitchen(), menuWeek(date, selection))?.days[whole(c.ref) - whole(menuWeek(date, selection))];
  if (!meal) throw agendaError('gone', 'Ese plato ya no está en el menú', 'That meal is no longer on the menu');
  const week = menuWeek(date, selection);
  const day = String(c.start).slice(0, 10);
  const to = whole(day) - whole(week);
  if (to < 0 || to > 6) throw agendaError('fixed', 'Un plato solo cambia de día dentro de su semana', 'A meal only changes day within its week');
  const { callTool } = await import('./tools/index.mjs');
  await callTool('swap_menu_days', { from_day: whole(c.ref) - whole(week) + 1, to_day: to + 1, week: selection });
  return { id: `cookhoard:menu:${day}`, undo: { id: `cookhoard:menu:${day}`, action: 'move', start: c.ref } };
}

export function installMenuAgenda(app, token) {
  app.post(`${AGENDA_PATH}/change`, async (req, res) => {
    if (req.get('authorization') !== `Bearer ${token}`) return res.status(401).json({ ok: false, error: 'a family bearer token is required' });
    const { status, body } = await agendaAnswerChange(changeMenu, req.body);
    return res.status(status).json(body);
  });
  app.get(AGENDA_PATH, async (req, res) => {
    const { from, to, sphere } = req.query;
    const date = now();
    const today = isoDay(date);
    const answer = await agendaAnswer((start, end, requestedSphere) => {
      const state = readKitchen();
      const settings = getSettings(state);
      if (requestedSphere && requestedSphere !== 'personal') return [];

      const meals = settings.agendaMenu ? ['current', 'next'].flatMap((selection) => {
        const week = menuWeek(date, selection);
        const menu = freshWeek(state, week);
        return (menu?.days ?? []).flatMap((meal, index) => {
          const day = addDays(week, index);
          if (day < today || day < start || day > end) return [];
          const detail = meal.servings ? (settings.lang === 'es' ? `${meal.servings} raciones` : `${meal.servings} servings`) : '';
          return [{ id: `cookhoard:menu:${day}`, title: meal.title, start: day, all_day: true, kind: 'meal', busy: false, priority: 'low', can: ['move'],
            url: `hoard://cookhoard/menu-day/${day}`, uri: `hoard://cookhoard/menu-day/${day}`, detail, sphere: 'personal' }];
        });
      }) : [];
      const es = settings.lang === 'es';
      const deliveries = (state.menuPurchases ?? []).flatMap((order) => {
        const day = order.expected_on;
        if (!day || day < start || day > end || !menuPurchaseOpen(menuPurchaseStatus(order))) return [];
        const { name, reference } = purchaseMerchant(order);
        const title = name ? `${es ? 'Entrega de' : 'Delivery from'} ${name}` : es ? 'Entrega prevista' : 'Expected delivery';
        return [{ id: `cookhoard:delivery:${order.id}`, title, start: day, all_day: true, kind: 'delivery', priority: 'normal', fixed: BY_SHOP,
          url: purchaseUri(order.id), uri: purchaseUri(order.id), detail: reference, sphere: 'personal' }];
      });
      return [...meals, ...deliveries];
    }, from, to, sphere, date);
    res.json(answer);
  });
}
