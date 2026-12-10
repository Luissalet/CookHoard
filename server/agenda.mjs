import { addDays, getSettings, isoDay } from '@cookhoard/core';
import { now } from './clock.mjs';
import { AGENDA_PATH, agendaAnswer } from './hoard-link.js';
import { readKitchen } from './store.mjs';
import { freshWeek, menuPurchaseOpen, menuPurchaseStatus, menuWeek, purchaseMerchant } from './tools/common.mjs';
import { purchaseUri } from './tools/purchases.mjs';

export function installMenuAgenda(app) {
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
          return [{ id: `cookhoard:menu:${day}`, title: meal.title, start: day, all_day: true, kind: 'other', priority: 'low',
            url: `hoard://cookhoard/menu-day/${day}`, detail, sphere: 'personal' }];
        });
      }) : [];
      const es = settings.lang === 'es';
      const deliveries = (state.menuPurchases ?? []).flatMap((order) => {
        const day = order.expected_on;
        if (!day || day < start || day > end || !menuPurchaseOpen(menuPurchaseStatus(order))) return [];
        const { name, reference } = purchaseMerchant(order);
        const title = name ? `${es ? 'Entrega de' : 'Delivery from'} ${name}` : es ? 'Entrega prevista' : 'Expected delivery';
        return [{ id: `cookhoard:delivery:${order.id}`, title, start: day, all_day: true, kind: 'other', priority: 'normal',
          url: purchaseUri(order.id), detail: reference, sphere: 'personal' }];
      });
      return [...meals, ...deliveries];
    }, from, to, sphere, date);
    res.json(answer);
  });
}
