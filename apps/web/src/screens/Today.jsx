import React, { useState } from 'react';
import { call } from '../api.js';
import { useApp } from '../App.jsx';
import { useAsync, useLiveRefresh } from '../hooks.js';
import { Block, Empty, ErrorNote, Icon, Page, Spinner, moveRows } from '../components/ui.jsx';
import { CostLine, ExpiryBadge } from '../components/shared.jsx';
import { fmtDate, fmtMinutes, fmtMoney, fmtQty } from '../format.js';
import { thing } from '../gestures.js';

const LIMIT = 10;

export default function Today() {
  const { t, lang, go, toast, refreshCounts } = useApp();
  const overview = useAsync(() => call('today_overview', { dinners: LIMIT }), []);
  const spending = useAsync(() => call('food_spending', {}), []);
  const week = useAsync(() => call('kitchen_state', { week: 'current' }), []);
  const [minutes, setMinutes] = useState('');
  const [servings, setServings] = useState('');
  const [onlyHave, setOnlyHave] = useState(false);
  const [consuming, setConsuming] = useState(false);
  const [consumeError, setConsumeError] = useState(null);
  const filtered = Boolean(minutes || servings || onlyHave);
  const suggestions = useAsync(() => (filtered ? call('what_to_cook', {
    ...(minutes ? { max_minutes: Number(minutes) } : {}), ...(servings ? { servings: Number(servings) } : {}), only_have: onlyHave, limit: LIMIT,
  }) : null), [minutes, servings, onlyHave]);
  useLiveRefresh(() => { overview.reload(); spending.reload(); week.reload(); if (filtered) suggestions.reload(); });
  const v = overview.data;
  const planned = v?.menu_today;
  const dinner = filtered ? (!suggestions.loading && !suggestions.error ? suggestions.data : null) : v?.dinner;
  const days = week.data?.menu?.days ?? [];
  const today = (new Date().getDay() + 6) % 7;

  async function eatLeftovers(ingredientId, amount) {
    setConsuming(true); setConsumeError(null);
    try {
      const { remaining } = await call('pantry_consume_leftovers', { ingredient_id: ingredientId, servings: amount });
      toast(remaining ? t('today.leftovers.remaining', { n: fmtQty(remaining, lang) }) : t('today.leftovers.finished'));
      await overview.reload();
      refreshCounts();
    } catch (problem) { setConsumeError(problem); } finally { setConsuming(false); }
  }
  const missing = (o) => (o.missing.length === 0 && o.stock_sufficient === null ? t('today.checkAmounts') : o.missing.length === 0 ? t('today.have') : `${t('today.missing')} ${o.missing.slice(0, 4).join(', ')}`);

  return (
    <Page title={t('today')} count={v ? fmtDate(v.date, lang, { weekday: 'long', day: 'numeric', month: 'long' }) : ''} below
      inspector={v ? <><Expiring items={v.expiring} /><Pending v={v} /><Spending data={spending.data} /></> : null}>
      <ErrorNote error={overview.error} onRetry={overview.reload} t={t} />
      {!v && overview.loading ? <Spinner label={t('loading')} /> : null}
      {v ? <>
        <section tabIndex={0} className="now" {...(planned ? thing('recipe', planned.recipe_id, planned.title) : {})}>
          {planned ? <>
            <div><span className="muted">{t('today.menu')}</span><b>{planned.title}</b>{planned.servings ? <span className="muted">{t('stock.forServings', { n: planned.servings })}</span> : null}</div>
            <button className="h-btn h-btn-1" onClick={() => go('recipes', planned.recipe_id, 'cook', ...(planned.servings ? [planned.servings] : []))}><Icon name="cook" />{t('recipe.cook')}</button>
            <button className="h-btn" onClick={() => go('recipes', planned.recipe_id)}>{t('today.openRecipe')}</button>
            <button className="h-btn" onClick={() => go('menu', planned.day)}>{t('today.menu.openDay')}</button>
          </> : <><div>{t('today.menu.none')}</div><button className="h-btn h-btn-1" onClick={() => go('menu')}><Icon name="menu" />{t('today.plan')}</button></>}
        </section>
        {days.length ? <div className="week-strip" aria-label={t('menu')}>
          {days.map((d, i) => <button key={i} aria-current={i === today ? 'date' : undefined} data-past={i < today ? '' : undefined} onClick={() => go('menu', i + 1)}><small>{t(`day.${i + 1}`)}</small><span>{d.title}</span></button>)}
        </div> : null}
        <ErrorNote error={consumeError} t={t} />
        {v.dinner.leftovers.length ? <>
          <div className="bar-head"><h2>{t('today.leftovers')}</h2></div>
          {v.dinner.leftovers.map((l) => (
            <div key={l.ingredient_id} className="thing leftover" {...thing('pantry-item', l.ingredient_id, l.title)} onClick={() => go('recipes', l.recipe_id)} onKeyDown={(e) => { if (e.key === 'Enter' && e.target === e.currentTarget) go('recipes', l.recipe_id); }} tabIndex={0}>
              <span className="h-crece">{l.title.replace(/^Sobras: /, '')}</span><small>{t('unit.servings', { n: fmtQty(l.leftover_servings, lang) })}</small>
              <ExpiryBadge days={l.days_left} kind={l.expiry_kind} date={l.expires} />
              {l.leftover_servings > 1 && <button className="h-btn h-btn-s" disabled={consuming} onClick={(e) => { e.stopPropagation(); eatLeftovers(l.ingredient_id, 1); }}>{t('today.leftovers.eatOne')}</button>}
              <button className="h-btn h-btn-s" disabled={consuming} onClick={(e) => { e.stopPropagation(); eatLeftovers(l.ingredient_id); }}>{t(l.leftover_servings > 1 ? 'today.leftovers.eatAll' : 'today.leftovers.eatLast')}</button>
            </div>
          ))}
        </> : null}
        <div className="bar-head">
          <h2>{t('today.dinner')}</h2>
          <select className="h-campo" value={minutes} onChange={(e) => setMinutes(e.target.value)} aria-label={t('today.maxTime')}>
            <option value="">{t('today.anyTime')}</option>
            {[15, 30, 45, 60].map((value) => <option key={value} value={value}>{t('today.upTo', { time: fmtMinutes(value) })}</option>)}
          </select>
          <select className="h-campo" value={servings} onChange={(e) => setServings(e.target.value)} aria-label={t('recipe.servings')}>
            <option value="">{t('today.anyServings')}</option>
            {[1, 2, 3, 4, 5, 6].map((value) => <option key={value} value={value}>{t('unit.servings', { n: value })}</option>)}
          </select>
          <label className="check"><input type="checkbox" checked={onlyHave} onChange={(e) => setOnlyHave(e.target.checked)} />{t('today.onlyHave')}</label>
        </div>
        {filtered && <ErrorNote error={suggestions.error} onRetry={suggestions.reload} t={t} />}
        {filtered && suggestions.loading && <Spinner label={t('loading')} />}
        {dinner && (dinner.options.length === 0 ? <Empty>{filtered ? t('today.noMatch') : t('today.dinner.empty')}</Empty> : (
          <table className="h-tabla" onKeyDown={moveRows}>
            <thead className="wide-only"><tr><th>{t('today.dish')}</th><th>{t('today.stock')}</th><th>{t('today.uses')}</th><th className="num">{t('recipes.time')}</th><th className="num">{t('today.perServing')}</th></tr></thead>
            <tbody>{dinner.options.map((o) => (
              <tr key={o.recipe_id} data-row tabIndex={0} {...thing('recipe', o.recipe_id, o.title)} title={o.reasons.join(' ')} onClick={() => go('recipes', o.recipe_id)} onKeyDown={(e) => { if (e.key === 'Enter') go('recipes', o.recipe_id); }}>
                <td><b>{o.title}</b><span className="sub-line">{missing(o)}</span>{o.uses_expiring.length ? <span className="sub-line">{t('today.uses')} {o.uses_expiring.join(', ')}</span> : null}</td>
                <td className="wide-only wide-cell">{missing(o)}</td>
                <td className="wide-only">{o.uses_expiring.join(', ')}</td>
                <td className="num">{fmtMinutes(o.minutes)}</td>
                <td className="num wide-only"><CostLine cost={o.cost} t={t} lang={lang} /></td>
              </tr>
            ))}</tbody>
          </table>
        ))}
      </> : null}
    </Page>
  );
}

function Expiring({ items }) {
  const { t, go } = useApp();
  return (
    <Block title={t('today.expiring')}>
      {items.length === 0 ? <p className="muted">{t('today.expiring.empty')}</p> : <ul className="lines">{items.map((e) => (
        <li key={e.id}><button className="h-fila" {...thing('pantry-item', e.id, e.name)} onClick={() => go('pantry', e.id)}><span className="h-crece">{e.name}</span><ExpiryBadge days={e.days_left} kind={e.expiry_kind} /></button></li>
      ))}</ul>}
    </Block>
  );
}

function Pending({ v }) {
  const { t, lang, go } = useApp();
  const orders = v.orders_pending?.orders ?? [];
  const rows = [
    ...orders.map((order) => ({ key: order.id, status: order.status, overdue: order.overdue, to: ['shopping', 'orders', order.id],
      text: order.expected_on ? t(order.merchant_name ? 'today.storeDelivery' : 'today.orderDelivery', { store: order.merchant_name, date: fmtDate(order.date, lang) })
        : order.merchant_name ? t('today.storeOrder', { store: order.merchant_name }) : t(order.source ? 'today.shoppingOrder' : order.additional ? 'today.additionalOrder' : 'today.order', { date: fmtDate(order.date, lang) }) })),
    v.orders_pending?.count > orders.length ? { text: t('today.openOrders'), to: ['shopping', 'orders', 'filter', 'open'] } : null,
    v.drafts_pending ? { text: t('today.drafts'), n: v.drafts_pending, to: ['import', 'drafts'] } : null,
    v.review_queue ? { text: t('today.review'), n: v.review_queue, to: ['import', 'ticket'] } : null,
    v.shopping_to_buy ? { text: t('today.shopping'), n: v.shopping_to_buy, to: ['shopping'] } : null,
  ].filter(Boolean);
  return (
    <Block title={t('today.pending')}>
      {rows.length === 0 ? <p className="muted">{t('today.allclear')}</p> : <ul className="lines">{rows.map((item) => (
        <li key={item.key ?? item.text}>
          <button className="h-fila" onClick={() => go(...item.to)}><span className="h-crece">{item.text}</span>{item.overdue ? <span className="when gone">{t('today.overdueDelivery')}</span> : item.status ? <small>{t(`purchase.orderStatus.${item.status}`)}</small> : item.n ? <small>{item.n}</small> : null}</button>
          {item.status ? <button className="h-btn h-btn-s" onClick={() => go(...item.to, 'receive')}>{t('purchase.record')}</button> : null}
        </li>
      ))}</ul>}
    </Block>
  );
}

export function Spending({ data }) {
  const { t, lang } = useApp();
  const week = data?.week;
  return (
    <Block title={t('today.budget')} extra={week?.budget ? <span>{fmtMoney(week.spent, lang)} <span className="muted">{t('today.of')} {fmtMoney(week.budget, lang)}</span></span> : null}>
      {week?.budget ? <div className="bar" role="progressbar" aria-label={t('today.budget')} aria-valuenow={Math.round(week.spent)} aria-valuemax={week.budget}><i style={{ width: `${Math.min(100, (week.spent / week.budget) * 100)}%` }} className={week.spent > week.budget ? 'over' : ''} /></div>
        : <p className="muted">{week ? t('today.budget.none') : t('loading')}</p>}
      {data?.ledger?.available ? <p className="muted">{t('today.ledger.food')}: {fmtMoney(data.ledger.spent, lang)}</p> : null}
    </Block>
  );
}
