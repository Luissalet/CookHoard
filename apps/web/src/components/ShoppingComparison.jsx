import React, { useState } from 'react';
import { call } from '../api.js';
import { useApp } from '../App.jsx';
import { fmtMoney } from '../format.js';
import { useCopilotRefresh } from '../copilot-hooks.js';
import { useAsync } from '../hooks.js';
import { Empty, ErrorNote, Spinner } from '../components/ui.jsx';

export default function ShoppingComparison({ list }) {
  const { t, lang } = useApp();
  const [open, setOpen] = useState(false);
  const comparison = useAsync(() => open ? call('shopping_compare_stores') : null, [open, list]);
  useCopilotRefresh(() => { if (open) comparison.reload(); });
  const result = comparison.data;

  return <section className="card no-print">
    <details onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>{t('shopping.compare')}</summary>
      <p className="muted small">{t('shopping.compareBasis')}</p>
      <ErrorNote error={comparison.error} onRetry={comparison.reload} t={t} />
      {comparison.loading && <Spinner label={t('loading')} />}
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
