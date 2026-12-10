import React, { useState } from 'react';
import { call } from '../api.js';
import { useApp } from '../App.jsx';
import { fmtDate, fmtMoney, fmtPrice } from '../format.js';
import { useAsync } from '../hooks.js';
import { ErrorNote, Field, Spinner } from './ui.jsx';

export default function PurchaseEstimate({ order }) {
  const { t, lang } = useApp();
  const [expanded, setExpanded] = useState(false);
  const [store, setStore] = useState('');
  const data = useAsync(() => expanded ? call('menu_purchase_estimate', { purchase_id: order.id, store }) : null,
    [expanded, order, store]);
  const estimate = data.data;

  return <section className="form" aria-label={t('purchase.costEstimate')}>
    <div className="actions">
      <button type="button" className="btn btn-small" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
        {t(expanded ? 'purchase.hideEstimate' : 'purchase.estimate')}
      </button>
    </div>
    {expanded && <>
      {estimate?.stores.length > 0 && <Field label={t('purchase.estimateStore')}>
        <select value={store} onChange={(event) => setStore(event.target.value)}>
          <option value="">{t('purchase.estimateDefaultStore')}</option>
          {estimate.stores.map((name) => <option key={name}>{name}</option>)}
        </select>
      </Field>}
      <ErrorNote error={data.error} onRetry={data.reload} t={t} />
      {data.loading && <Spinner label={t('loading')} />}
      {!data.loading && !data.error && estimate && <>
        <div className="two">
          {['ordered', 'pending'].map((key) => <div key={key}>
            <b>{t(key === 'ordered' ? 'purchase.estimatedOrder' : 'purchase.estimatedPending')} · {fmtMoney(estimate[key].subtotal, lang)}</b>
            {estimate[key].missing > 0 && <div className="small muted">{t('purchase.estimateMissing', { count: estimate[key].missing })}</div>}
          </div>)}
        </div>
        <ul className="rows">
          {estimate.lines.map((line) => <li key={line.line_id}>
            <div>
              <b>{line.name}</b>
              <div className="small muted">{line.price
                ? [fmtPrice(line.price.unit_price, line.price.price_unit, lang), line.price.store, fmtDate(line.price.date, lang)].filter(Boolean).join(' · ')
                : t('purchase.noCompatiblePrice')}</div>
            </div>
            {line.cost != null && <div className="small">
              {line.approximate && '≈ '}{fmtMoney(line.cost, lang)}
              {line.pending > 0 && <div className="muted">{t('purchase.estimatedPending')} · {fmtMoney(line.pending_cost, lang)}</div>}
            </div>}
          </li>)}
        </ul>
      </>}
    </>}
  </section>;
}
