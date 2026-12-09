import { addDays, getSettings, isoDay } from '@cookhoard/core';
import { now } from './clock.mjs';
import { AGENDA_PATH, agendaAnswer } from './hoard-link.js';
import { readKitchen } from './store.mjs';
import { freshWeek, menuWeek } from './tools/common.mjs';

export function installMenuAgenda(app) {
  app.get(AGENDA_PATH, async (req, res) => {
    const { from, to, sphere } = req.query;
    const date = now();
    const today = isoDay(date);
    const answer = await agendaAnswer((start, end, requestedSphere) => {
      const state = readKitchen();
      const settings = getSettings(state);
      if (!settings.agendaMenu || (requestedSphere && requestedSphere !== 'personal')) return [];

      return ['current', 'next'].flatMap((selection) => {
        const week = menuWeek(date, selection);
        const menu = freshWeek(state, week);
        return (menu?.days ?? []).flatMap((meal, index) => {
          const day = addDays(week, index);
          if (day < today || day < start || day > end) return [];
          const detail = meal.servings ? (settings.lang === 'es' ? `${meal.servings} raciones` : `${meal.servings} servings`) : '';
          return [{ id: `cookhoard:menu:${day}`, title: meal.title, start: day, all_day: true, kind: 'other', priority: 'low',
            url: `hoard://cookhoard/menu-day/${day}`, detail, sphere: 'personal' }];
        });
      });
    }, from, to, sphere, date);
    res.json(answer);
  });
}
