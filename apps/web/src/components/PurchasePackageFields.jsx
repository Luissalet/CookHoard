import React from 'react';
import { useApp } from '../App.jsx';
import { fmtQty } from '../format.js';
import { Field } from './ui.jsx';

export function draftPackage({ tracking_number = '', label = '', carrier = '', lines = [] } = {}) {
  return {
    key: Array.from(crypto.getRandomValues(new Uint32Array(2))).join('-'),
    tracking_number, label, carrier,
    quantities: Object.fromEntries(lines.map(({ line_id, quantity }) => [line_id, String(quantity)])),
  };
}

export default function PurchasePackageFields({ orderLines, packages, onChange }) {
  const { lang, t } = useApp();
  const update = (key, changes) => onChange(packages.map((parcel) => parcel.key === key ? { ...parcel, ...changes } : parcel));

  return <div className="form">
    {packages.map((parcel, index) => <fieldset className="form" key={parcel.key}>
      <legend>{t('purchase.packageNumber', { n: index + 1 })}</legend>
      <div className="two">
        <Field label={t('purchase.trackingNumber')}>
          <input value={parcel.tracking_number}
            required={Boolean(parcel.label.trim()) || Object.values(parcel.quantities).some((amount) => Number(amount) > 0)}
            onChange={(event) => update(parcel.key, { tracking_number: event.target.value })} />
        </Field>
        <Field label={t('purchase.packageLabel')}>
          <input value={parcel.label} onChange={(event) => update(parcel.key, { label: event.target.value })} />
        </Field>
      </div>
      <div className="two">
        {orderLines.map(({ line_id, name, unit, quantity }) => <Field key={line_id} label={name + ' (' + unit + ')'}
          hint={t('purchase.packageOrdered', { amount: fmtQty(quantity, lang) + ' ' + unit })}>
          <input type="number" min="0" step="any" value={parcel.quantities[line_id] ?? ''}
            onChange={(event) => update(parcel.key, { quantities: { ...parcel.quantities, [line_id]: event.target.value } })} />
        </Field>)}
      </div>
      <div className="actions">
        <button type="button" className="link" onClick={() => onChange(packages.filter(({ key }) => key !== parcel.key))}>
          {t('purchase.removePackage')}
        </button>
      </div>
    </fieldset>)}
    <div className="actions">
      <button type="button" className="btn btn-small" onClick={() => onChange([...packages, draftPackage()])}>
        {t('purchase.addPackage')}
      </button>
    </div>
  </div>;
}
