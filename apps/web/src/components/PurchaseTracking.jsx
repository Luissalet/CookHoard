import React, { useState } from 'react';
import { call } from '../api.js';
import { useApp } from '../App.jsx';
import { FamilySourceLink } from '../family.js';
import { fmtQty } from '../format.js';
import { useAsync } from '../hooks.js';
import { ErrorNote, Spinner } from './ui.jsx';

export default function PurchaseTracking({ purchaseId }) {
  const { lang, t } = useApp();
  const [expanded, setExpanded] = useState(false);
  const data = useAsync(() => expanded ? call('menu_purchase_tracking_packages', { purchase_id: purchaseId }) : null,
    [expanded, purchaseId]);
  const packages = data.data?.packages ?? [];
  const error = data.error?.code === 'purchase_packages_unavailable' ? new Error(t('purchase.packageError')) : data.error;

  return <div className="form">
    <div className="actions">
      <button className="btn btn-small" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
        {t(expanded ? 'purchase.hidePackages' : 'purchase.checkPackages')}
      </button>
      {expanded && data.data && !error && <button className="btn btn-small" onClick={data.reload} disabled={data.loading}>
        {t('purchase.refreshPackages')}
      </button>}
    </div>
    {expanded && <>
      <ErrorNote error={error} onRetry={data.reload} t={t} />
      {data.loading && <Spinner label={t('loading')} />}
      {!data.loading && !error && data.data && (packages.length ? <ul className="rows">
        {packages.map((parcel) => <li key={parcel.uri}>
          <div>
            <FamilySourceLink uri={parcel.uri}>{parcel.title || t('purchase.openShipment')}</FamilySourceLink>
            {parcel.lines.map(({ line_id, name, unit, quantity, received, remaining }) => {
              const amount = (value) => [fmtQty(value, lang), unit].join(' ');
              return <div key={line_id} className="small">
                <b>{name}</b>
                <div className="muted">{t('purchase.packageAmounts', {
                  expected: amount(quantity), received: amount(received), remaining: amount(remaining),
                })}</div>
              </div>;
            })}
          </div>
        </li>)}
      </ul> : <p className="small muted" role="status">{t('purchase.packageEmpty')}</p>)}
    </>}
  </div>;
}
