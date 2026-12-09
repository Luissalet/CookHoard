import React, { useState } from 'react';
import { call } from '../api.js';
import { useApp } from '../App.jsx';
import { useAsync } from '../hooks.js';
import { ErrorNote, Field, Icon } from './ui.jsx';

export default function RecipeMenuPlan({ recipeId, servings, base }) {
  const { t, go, toast } = useApp();
  const [open, setOpen] = useState(false);
  const [week, setWeek] = useState('current');
  const [day, setDay] = useState((new Date().getDay() + 6) % 7 + 1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const preview = useAsync(async () => open ? { selection: week, ...await call('kitchen_state', { week }) } : null, [open, week]);
  const current = preview.data?.selection === week ? preview.data : null;

  async function save(event) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await call('set_menu_day', { day, week, recipe_id: recipeId, plan_if_missing: true, ...(base && servings ? { servings } : {}) });
      toast(t('menu.recipePlanned', { day: t(`day.${day}`) }));
      if (week === 'next') go('menu', 'next', day);
      else go('menu', day);
    } catch (problem) {
      setError(problem);
    } finally {
      setBusy(false);
    }
  }

  return <div>
    <div className="actions">
      <button type="button" className="btn" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name="menu" size={16} />{t('menu.recipePlan')}
      </button>
    </div>
    {open && <form className="form" onSubmit={save}>
      <Field label={t('menu.selectWeek')}>
        <select value={week} onChange={(event) => setWeek(event.target.value)}>
          <option value="current">{t('menu.week.current')}</option>
          <option value="next">{t('menu.week.next')}</option>
        </select>
      </Field>
      <Field label={t('menu.recipeDay')}>
        <select value={day} onChange={(event) => setDay(Number(event.target.value))}>
          {Array.from({ length: 7 }, (_, index) => index + 1).map((value) => (
            <option key={value} value={value}>{t(`day.${value}`)}</option>
          ))}
        </select>
      </Field>
      {current && !current.menu && <p className="muted small">{t('menu.recipeCreateWeek')}</p>}
      {current?.menu?.days[day - 1] && <p className="muted small">
        {t('menu.recipeCurrent', { title: current.menu.days[day - 1].title })}
      </p>}
      {base && servings ? <p className="muted small">{t('stock.forServings', { n: servings })}</p> : null}
      <ErrorNote error={error} t={t} />
      <div className="actions"><button type="submit" className="btn btn-primary" disabled={busy}>{t('save')}</button></div>
    </form>}
  </div>;
}
