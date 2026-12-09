import React, { useState } from 'react';
import { call } from '../api.js';
import { useApp } from '../App.jsx';
import { useFamilyArrival } from '../family.js';
import { useCopilotRefresh } from '../copilot-hooks.js';
import { useAsync, useLocal } from '../hooks.js';
import { Badge, Empty, ErrorNote, Icon, Spinner } from '../components/ui.jsx';
import './menu-shopping.css';

const labels = {
  es: { days: 'Días para la compra', all: 'Todos', none: 'Elige al menos un día.', copy: 'Copiar compra del menú', add: 'Añadir cantidades a la compra', added: 'Cantidades añadidas: {n}', skipped: 'Revisa estas unidades: {names}', list: 'Ir a la lista de la compra', empty: 'Estos días no tienen ingredientes obligatorios.', unknown: 'Sin cantidad' },
  en: { days: 'Shopping days', all: 'All', none: 'Choose at least one day.', copy: 'Copy menu shopping', add: 'Add quantities to shopping', added: 'Quantities added: {n}', skipped: 'Check the units for: {names}', list: 'Go to the shopping list', empty: 'These days have no required ingredients.', unknown: 'No quantity' },
};

export default function MenuShopping({ menu, week, weekDate, focusedDay }) {
  const { t, lang, go, toast, refreshCounts } = useApp();
  const copy = labels[lang] ?? labels.es;
  const [excluded, setExcluded] = useLocal(`cookhoard-menu-days-${weekDate}`, []);
  const [adding, setAdding] = useState(false);
  const [addError, setAddError] = useState(null);
  const [skipped, setSkipped] = useState([]);
  const days = menu.days.map((_, index) => index + 1);
  const selected = focusedDay ? [focusedDay] : days.filter((day) => !excluded.includes(day));
  const title = focusedDay ? t('menu.dayShoppingTitle', { day: t(`day.${focusedDay}`) }) : t('menu.totals');
  const Heading = focusedDay ? 'h1' : 'h2';
  const arrival = useFamilyArrival(Boolean(focusedDay), title, () => {});
  const signature = JSON.stringify(menu.days.map(({ recipeId, servings }) => [recipeId, servings]));
  const preview = useAsync(() => selected.length ? call('menu_shopping_preview', { days: selected, week }) : null, [week, signature, selected.join(',')]);
  useCopilotRefresh(preview.reload);
  const data = preview.data?.days.join(',') === selected.join(',') ? preview.data : null;
  const meal = focusedDay && data?.meals?.[0];
  const number = new Intl.NumberFormat(lang, { maximumSignificantDigits: 12 });
  const quantity = (amount, unit) => amount == null ? '—' : [number.format(amount), unit].filter(Boolean).join(' ');
  const status = { to_buy: 'to_buy', check_stock: 'check_stock', unknown_required_quantity: 'check_stock', covered: 'in_stock', assumed_staple: 'assumed_staple' };
  const toggle = (day) => setExcluded(excluded.includes(day) ? excluded.filter((value) => value !== day) : [...excluded, day]);

  async function addQuantities() {
    setAdding(true);
    setAddError(null);
    setSkipped([]);
    try {
      const result = await call('menu_shopping_add', { days: selected, week });
      setSkipped(result.skipped);
      if (result.added.length) toast(copy.added.replace('{n}', result.added.length));
      refreshCounts();
    } catch (error) {
      setAddError(error);
    } finally {
      setAdding(false);
    }
  }

  async function copyPreview() {
    try {
      await navigator.clipboard.writeText(data.text);
      toast(t('copied'));
    } catch {
      toast(data.text, 'warn');
    }
  }

  async function preparePurchase() {
    setAdding(true);
    setAddError(null);
    try {
      const { purchase } = await call('menu_purchase_prepare', { days: selected, week });
      if (purchase) go('shopping', 'orders', purchase.id);
      else toast(t('purchase.none'), 'warn');
    } catch (error) {
      setAddError(error);
    } finally {
      setAdding(false);
    }
  }

  return <section className="card menu-shopping" ref={arrival} tabIndex={focusedDay ? -1 : undefined}>
    <Heading>{title}</Heading>
    {meal && <p className="small muted">{meal.title}{meal.servings ? ` · ${meal.servings} p.` : ''}</p>}
    {week === 'next' && <p className="muted small">{t('menu.nextStock')}</p>}
    {!focusedDay && <fieldset className="menu-shopping__days">
      <legend>{copy.days}</legend>
      {days.map((day) => (
        <label className="check menu-shopping__day" key={day}>
          <input type="checkbox" checked={selected.includes(day)} onChange={() => toggle(day)} />{t(`day.${day}`)}
        </label>
      ))}
      {excluded.length > 0 && <button className="btn btn-small" onClick={() => setExcluded([])}>{copy.all}</button>}
    </fieldset>}
    <ErrorNote error={addError} onRetry={addQuantities} t={t} />
    {skipped.length > 0 && <p className="muted small" role="status">{copy.skipped.replace('{names}', skipped.join(', '))}</p>}
    {selected.length === 0 ? <Empty>{copy.none}</Empty> : <>
      <ErrorNote error={preview.error} onRetry={preview.reload} t={t} />
      {preview.loading && <Spinner label={t('loading')} />}
      {!preview.loading && !preview.error && data && (data.rows.length ? (
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>{t('recipe.ingredients')}</th><th>{t('menu.required')}</th><th>{t('menu.status.to_buy')}</th></tr></thead>
            <tbody>{data.rows.map((row) => (
              <tr key={JSON.stringify([row.ingredient_id, row.unit])}>
                <th scope="row">{row.name}</th>
                <td>{row.required == null ? copy.unknown : quantity(row.required, row.unit)}</td>
                <td>
                  {row.missing > 0 ? quantity(row.missing, row.unit) : <Badge tone={row.status === 'covered' ? 'ok' : 'neutral'}>{t(`menu.status.${status[row.status]}`)}</Badge>}
                </td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      ) : <Empty>{copy.empty}</Empty>)}
      <div className="actions" aria-busy={adding}>
        <button className="btn btn-primary" onClick={addQuantities} disabled={adding || preview.loading || !!preview.error || !data?.rows.some((row) => row.missing > 0)}>
          <Icon name="shopping" size={16} />{copy.add}
        </button>
        <button className="btn" onClick={copyPreview} disabled={!data?.text || preview.loading || !!preview.error}>
          <Icon name="copy" size={16} />{copy.copy}
        </button>
        {data?.purchase && <button className="btn" onClick={() => go('shopping', 'orders', data.purchase.id)}>
          {t('purchase.openOrder')}
          <Badge tone={data.purchase.status === 'received' ? 'ok' : 'info'}>{t(`purchase.orderStatus.${data.purchase.status}`)}</Badge>
        </button>}
        {(!data?.purchase || ['received', 'closed'].includes(data.purchase.status)) && <button className="btn" onClick={preparePurchase}
          disabled={adding || preview.loading || !!preview.error || !data?.rows.some((row) => row.missing > 0)}>
          {t('purchase.prepare')}
        </button>}
        <button className="btn" onClick={() => go('shopping')}>{copy.list}</button>
      </div>
    </>}
  </section>;
}
