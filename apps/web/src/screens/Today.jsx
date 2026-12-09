import React, { useState } from 'react';
import { call } from '../api.js';
import { useApp } from '../App.jsx';
import { useAsync } from '../hooks.js';
import { Badge, Empty, ErrorNote, Field, Icon, PageHeader, Spinner } from '../components/ui.jsx';
import { ExpiryBadge, RecipeThumb, CostLine } from '../components/shared.jsx';
import { fmtDate, fmtMoney, fmtMinutes } from '../format.js';

import './today.css';

const dinnerLabels = {
  es: { time: 'Tiempo máximo', anyTime: 'Cualquier tiempo', have: 'Con lo que tengo', portions: 'Raciones', anyPortions: 'Según la receta', empty: 'No hay cenas con estos filtros.', unknown: 'Comprueba las cantidades' },
  en: { time: 'Maximum time', anyTime: 'Any duration', have: 'With what I have', portions: 'Servings', anyPortions: 'As written', empty: 'No dinner ideas match these filters.', unknown: 'Check the quantities' },
};

export default function Today() {
  const { t, lang, go } = useApp();
  const overview = useAsync(() => call('today_overview', { dinners: 3 }), []);
  const spending = useAsync(() => call('food_spending', {}), []);
  const v = overview.data;
  const labels = dinnerLabels[lang] ?? dinnerLabels.es;
  const [minutes, setMinutes] = useState('');
  const [servings, setServings] = useState('');
  const [onlyHave, setOnlyHave] = useState(false);
  const filtered = Boolean(minutes || servings || onlyHave);
  const suggestions = useAsync(() => filtered ? call('what_to_cook', {
    ...(minutes ? { max_minutes: Number(minutes) } : {}),
    ...(servings ? { servings: Number(servings) } : {}),
    only_have: onlyHave,
    limit: 3,
  }) : null, [minutes, servings, onlyHave]);
  const dinner = filtered ? (!suggestions.loading && !suggestions.error ? suggestions.data : null) : v?.dinner;
  const week = spending.data?.week;
  const pending = v ? [
    v.drafts_pending ? { text: t('today.drafts', { n: v.drafts_pending }), to: ['import', 'drafts'] } : null,
    v.review_queue ? { text: t('today.review', { n: v.review_queue }), to: ['import', 'ticket'] } : null,
    v.shopping_to_buy ? { text: t('today.shopping', { n: v.shopping_to_buy }), to: ['shopping'] } : null,
  ].filter(Boolean) : [];

  return (
    <>
      <PageHeader title={t('today')} sub={v ? fmtDate(v.date, lang, { weekday: 'long', day: 'numeric', month: 'long' }) : ''} />
      <ErrorNote error={overview.error} onRetry={overview.reload} t={t} />
      {!v && overview.loading ? <Spinner label={t('loading')} /> : null}
      {v ? (
        <div className="grid-today">
          <section className="card span-2">
            <h2><Icon name="flame" /> {t('today.dinner')}</h2>
            <div className="actions dinner-filters">
              <Field label={labels.time}>
                <select value={minutes} onChange={(event) => setMinutes(event.target.value)}>
                  <option value="">{labels.anyTime}</option>
                  {[15, 30, 45, 60].map((value) => <option key={value} value={value}>{fmtMinutes(value)}</option>)}
                </select>
              </Field>
              <Field label={labels.portions}>
                <select value={servings} onChange={(event) => setServings(event.target.value)}>
                  <option value="">{labels.anyPortions}</option>
                  {[1, 2, 3, 4, 5, 6].map((value) => <option key={value} value={value}>{value}</option>)}
                </select>
              </Field>
              <label className="check"><input type="checkbox" checked={onlyHave} onChange={(event) => setOnlyHave(event.target.checked)} />{labels.have}</label>
            </div>
            {filtered && <ErrorNote error={suggestions.error} onRetry={suggestions.reload} t={t} />}
            {filtered && suggestions.loading && <Spinner label={t('loading')} />}
            {dinner?.leftovers.length ? (
              <div className="leftovers">
                {dinner.leftovers.map((l) => (
                  <button key={l.recipe_id} className="chip-row" onClick={() => go('recipes', l.recipe_id)}>
                    <Badge tone="info">{t('today.leftovers')}</Badge> <b>{l.title.replace(/^Sobras: /, '')}</b> <span className="muted">{l.reasons[0]}</span>
                  </button>
                ))}
              </div>
            ) : null}
            {dinner && (dinner.options.length === 0 ? (
              <Empty>{filtered ? labels.empty : t('today.dinner.empty')}</Empty>
            ) : (
              <div className="dinner-list">
                {dinner.options.map((o) => (
                  <article key={o.recipe_id} className="dinner" onClick={() => go('recipes', o.recipe_id)} tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter') go('recipes', o.recipe_id); }}>
                    <RecipeThumb recipe={{ image: o.image }} />
                    <div className="dinner-body">
                      <h3>{o.title}</h3>
                      <div className="meta">{o.minutes ? <span><Icon name="clock" size={14} />{fmtMinutes(o.minutes)}</span> : null}{o.cost ? <CostLine cost={o.cost} t={t} lang={lang} /> : null}</div>
                      <div className="chips">
                        {o.missing.length === 0 && o.stock_sufficient === null ? <Badge tone="info">{labels.unknown}</Badge> : o.missing.length === 0 ? <Badge tone="ok">{t('today.have')}</Badge> : o.missing.slice(0, 4).map((m) => <Badge key={m} tone="warn">{t('today.missing')}: {m}</Badge>)}
                        {o.uses_expiring.map((m) => <Badge key={m} tone="danger">{t('today.uses')}: {m}</Badge>)}
                      </div>
                      <p className="reasons">{o.reasons.filter((r) => !/^Te falta|^Tienes todos/.test(r)).slice(0, 2).join(' ')}</p>
                    </div>
                  </article>
                ))}
              </div>
            ))}
          </section>

          <section className="card">
            <h2><Icon name="clock" /> {t('today.expiring')}</h2>
            {v.expiring.length === 0 ? <Empty icon="check">{t('today.expiring.empty')}</Empty> : (
              <ul className="rows">
                {v.expiring.slice(0, 8).map((e) => (
                  <li key={e.id}><span><button className="link" onClick={() => go('pantry', e.id)}>{e.name}</button>{e.leftover && !/^Sobras/i.test(e.name) ? <small className="muted"> · {t('pantry.leftover')}</small> : null}</span><ExpiryBadge days={e.days_left} kind={e.expiry_kind} /></li>
                ))}
              </ul>
            )}
            {v.expiring.length ? <p className="small muted">{t('pantry.estimated.note')}</p> : null}
          </section>

          <section className="card">
            <h2><Icon name="menu" /> {t('today.menu')}</h2>
            {v.menu_today ? (
              <button className="chip-row" onClick={() => go('recipes', v.menu_today.recipe_id)}><b>{v.menu_today.title}</b>{v.menu_today.servings ? <span className="muted"> · {v.menu_today.servings} p.</span> : null}</button>
            ) : (
              <>
                <p className="muted">{t('today.menu.none')}</p>
                <button className="btn" onClick={() => go('menu')}>{t('today.plan')}</button>
              </>
            )}
          </section>

          <section className="card">
            <h2><Icon name="prices" /> {t('today.budget')}</h2>
            {week && week.budget ? (
              <>
                <div className="bar" role="progressbar" aria-valuenow={Math.round(week.spent)} aria-valuemax={week.budget}><i style={{ width: `${Math.min(100, (week.spent / week.budget) * 100)}%` }} className={week.spent > week.budget ? 'over' : ''} /></div>
                <p><b>{fmtMoney(week.spent, lang)}</b> {t('today.of')} {fmtMoney(week.budget, lang)} <span className="muted">{t('today.spent')}</span></p>
              </>
            ) : <p className="muted">{week ? t('today.budget.none') : t('loading')}</p>}
            {spending.data?.ledger?.available ? <p className="small muted">{t('today.ledger.food')}: {fmtMoney(spending.data.ledger.spent, lang)}</p> : null}
          </section>

          <section className="card">
            <h2><Icon name="info" /> {t('today.pending')}</h2>
            {pending.length === 0 ? <Empty icon="check">{t('today.allclear')}</Empty> : (
              <ul className="rows">{pending.map((p) => <li key={p.text}><button className="link" onClick={() => go(...p.to)}>{p.text}</button><Icon name="right" size={16} /></li>)}</ul>
            )}
          </section>
        </div>
      ) : null}
    </>
  );
}
