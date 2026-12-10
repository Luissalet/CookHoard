import React, { useState } from 'react';
import { PLACES } from '@cookhoard/core';
import { call } from '../api.js';
import { useApp } from '../App.jsx';
import { FamilySourceLink, familyReferenceHref } from '../family.js';
import { fmtQty } from '../format.js';
import { useAsync } from '../hooks.js';
import { ErrorNote, Field, Spinner } from './ui.jsx';

export default function PurchaseTracking({ purchaseId, onUpdate }) {
  const { lang, t, refreshCounts } = useApp();
  const [expanded, setExpanded] = useState(false);
  const [place, setPlace] = useState('');
  const [receiving, setReceiving] = useState(false);
  const [receiveError, setReceiveError] = useState(null);
  const [result, setResult] = useState(null);
  const data = useAsync(() => expanded ? call('menu_purchase_tracking_packages', { purchase_id: purchaseId }) : null,
    [expanded, purchaseId]);
  const packages = data.data?.packages ?? [];
  const error = data.error?.code === 'purchase_packages_unavailable' ? new Error(t('purchase.packageError')) : data.error;

  async function importReceipts(packageUri) {
    setReceiving(true);
    setResult(null);
    setReceiveError(null);
    try {
      const { purchase, counts, items } = await call('menu_purchase_import_tracked_receipts', {
        purchase_id: purchaseId, place, package_uri: packageUri,
      });
      setResult({ counts, items });
      onUpdate(purchase);
      refreshCounts();
    } catch (problem) {
      setReceiveError(problem.code === 'purchase_receipt_import_unavailable' ? new Error(t('purchase.importReceiptError')) : problem);
    } finally {
      setReceiving(false);
    }
  }

  const receipts = result?.items.flatMap((item) => item.status === 'done' ? item.details?.receipts ?? [] : []) ?? [];
  return <section className="form" aria-label={t('purchase.packageTracking')}>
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
      {!data.loading && !error && data.data && <>
        <Field label={t('purchase.deliveryPlace')}>
          <select value={place} disabled={receiving} onChange={(event) => {
            setPlace(event.target.value);
            setResult(null);
            setReceiveError(null);
          }}>
            <option value="">{t('purchase.importPlace')}</option>
            {PLACES.map((location) => <option key={location} value={location}>{t(`pantry.${location}`)}</option>)}
          </select>
        </Field>
        <div className="actions">
          <button type="button" className="btn btn-small" disabled={receiving || !place} onClick={() => importReceipts()}>
            {t(receiving ? 'loading' : 'purchase.importReceipts')}
          </button>
        </div>
        <ErrorNote error={receiveError} t={t} />
        {result && <div role="status" className="small">
          <p>{t(result.items.length ? 'purchase.importReceiptCounts' : 'purchase.importReceiptEmpty', result.counts)}</p>
          <div className="meta">
            {receipts.map((receipt, index) => <FamilySourceLink key={familyReferenceHref(receipt)} uri={familyReferenceHref(receipt)}>
              {t('purchase.openTrackedReceipt', { n: index + 1 })}
            </FamilySourceLink>)}
          </div>
        </div>}
        {packages.length ? <ul className="rows">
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
            {parcel.lines.some(({ received }) => received > 0) && <button type="button" className="btn btn-small"
              disabled={receiving || !place} onClick={() => importReceipts(parcel.uri)}>{t('purchase.importPackage')}</button>}
          </li>)}
        </ul> : <p className="small muted" role="status">{t('purchase.packageEmpty')}</p>}
      </>}
    </>}
  </section>;
}
