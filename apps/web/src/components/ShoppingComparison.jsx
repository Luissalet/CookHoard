import React, { useState } from 'react';
import { call } from '../api.js';
import { useApp } from '../App.jsx';
import { fmtMoney, fmtQty } from '../format.js';
import { useCopilotRefresh } from '../copilot-hooks.js';
import { useAsync } from '../hooks.js';
import { Empty, ErrorNote, Spinner } from '../components/ui.jsx';

export default function ShoppingComparison({ list, onSelect, onOrder, busy }) {
  const { t, lang } = useApp();
  const [open, setOpen] = useState(false);
  const comparison = useAsync(() => open ? call('shopping_compare_stores') : null, [open, list]);
  useCopilotRefresh(() => { if (open) comparison.reload(); });
  const result = comparison.data;
  const split = result?.split;
  const itemLabel = (item) => item.qty ? `${item.name} · ${fmtQty(item.qty, lang)} ${item.unit ?? ''}`.trim() : item.name;

  return <section className="card no-print">
    <details onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>{t('shopping.compare')}</summary>
      <p className="muted small">{t('shopping.compareBasis')}</p>
      <ErrorNote error={comparison.error} onRetry={comparison.reload} t={t} />
      {comparison.loading && <Spinner label={t('loading')} />}
      {!comparison.loading && !comparison.error && split?.groups.length > 0 && <section className="shopping-split">
        <h3>{t('shopping.split')}</h3>
        <p className="small muted">{t('shopping.splitBasis', { total: fmtMoney(split.total, lang) })}</p>
        <ul className="rows">
          {split.groups.map((group) => <li key={group.store}>
            <div>
              <b>{group.store} · {group.approx ? '≈ ' : ''}{fmtMoney(group.total, lang)}</b>
              <p className="small muted">{group.items.map(itemLabel).join(', ')}</p>
            </div>
            <div className="actions end">
              <button type="button" className="btn btn-small" aria-label={t('shopping.selectStore', { store: group.store })} disabled={busy}
                onClick={() => onSelect(group.items.map((item) => item.ingredient_id))}>{t('shopping.selectGroup')}</button>
              <button type="button" className="btn btn-small" aria-label={t('shopping.orderStore', { store: group.store })} disabled={busy}
                onClick={() => onOrder(group.items.map((item) => item.ingredient_id), group.store)}>{t('purchase.prepare')}</button>
            </div>
          </li>)}
        </ul>
        {split.unpriced.length > 0 && <p className="small">{t('shopping.compareMissing', { names: split.unpriced.map(itemLabel).join(', ') })}</p>}
      </section>}
      {!comparison.loading && !comparison.error && result && (result.stores.length ? (
        <ul className="rows">
          {result.stores.map((store) => <li key={store.store}>
            <div>
              <b>{store.store}</b>
              <p className="muted small">{t('shopping.compareCoverage', { n: store.priced, total: result.count })}</p>
              {store.unpriced.length > 0 && <p className="small">{t('shopping.compareMissing', { names: store.unpriced.join(', ') })}</p>}
            </div>
            <b>{store.approx ? '≈ ' : ''}{fmtMoney(store.total, lang)}</b>
          </li>)}
        </ul>
      ) : <Empty>{t('shopping.compareEmpty')}</Empty>)}
    </details>
  </section>;
}
