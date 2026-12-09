import React, { useState } from 'react';
import { call } from '../api.js';
import { useApp } from '../App.jsx';
import { fmtQty } from '../format.js';
import { useAsync } from '../hooks.js';
import { Badge, ErrorNote, Spinner } from './ui.jsx';

export default function PurchaseRemainder({ order }) {
  const { t, lang, go, toast } = useApp();
  const preview = useAsync(() => call('menu_purchase_remainder', { purchase_id: order.id }), [order]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const rows = preview.data?.rows ?? [];
  const show = (quantity, unit) => `${fmtQty(quantity, lang)} ${unit}`;

  async function supplement() {
    setBusy(true);
    setError(null);
    try {
      const { purchase } = await call('menu_purchase_supplement', { purchase_id: order.id });
      if (purchase) go('shopping', 'orders', purchase.id);
      else {
        toast(t('purchase.remainderCovered'));
        await preview.reload();
      }
    } catch (problem) {
      setError(problem);
    } finally {
      setBusy(false);
    }
  }

  return <section className="purchase-remainder">
    <h2>{t('purchase.remainder')}</h2>
    {!preview.data && preview.loading && <Spinner label={t('loading')} />}
    <ErrorNote error={preview.error} onRetry={preview.reload} t={t} />
    <ErrorNote error={error} t={t} />
    {preview.data?.status === 'unavailable' && <p className="muted small">{t('purchase.remainderUnavailable')}</p>}
    {preview.data?.status === 'ok' && <>
      {rows.length ? <ul className="rows">
        {rows.map((row) => <li key={row.ingredient_id}>
          <div>
            <b>{row.name}</b>
            <div className="meta">
              <span>{t('purchase.remainderRequired', { amount: show(row.required, row.unit) })}</span>
              <span>{t('purchase.remainderMissing', { amount: show(row.missing, row.unit) })}</span>
              <span>{t('purchase.remainderIncoming', { amount: show(row.incoming, row.unit) })}</span>
            </div>
          </div>
          <Badge tone={row.to_order > 0 ? 'warn' : 'ok'}>{t('purchase.remainderToOrder', { amount: show(row.to_order, row.unit) })}</Badge>
        </li>)}
      </ul> : !preview.data.check.length && <p className="muted small">{t('purchase.remainderCovered')}</p>}
      {preview.data.check.length > 0 && <p className="muted small">{t('purchase.remainderCheck', { names: preview.data.check.join(', ') })}</p>}
      {rows.some((row) => row.to_order > 0) && <div className="actions">
        <button type="button" className="btn" onClick={supplement} disabled={busy || preview.loading}>
          {busy ? t('loading') : t('purchase.supplement')}
        </button>
      </div>}
    </>}
    {order.related_orders.length > 0 && <ul className="rows">
      {order.related_orders.map((related) => <li key={related.id}>
        <button className="link" onClick={() => go('shopping', 'orders', related.id)}>{t(related.original ? 'purchase.original' : 'purchase.openSupplement')}</button>
        <Badge tone={related.status === 'received' ? 'ok' : 'info'}>{t(`purchase.orderStatus.${related.status}`)}</Badge>
      </li>)}
    </ul>}
  </section>;
}
