import React, { useState } from 'react';
import { call } from '../api.js';
import { useApp } from '../App.jsx';
import { ErrorNote, Field } from './ui.jsx';

export default function PurchaseMerchant({ order, onUpdate }) {
  const { t, toast } = useApp();
  const [draft, setDraft] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const { name, reference } = draft ?? order.merchant;
  const changed = name.trim() !== order.merchant.name || reference.trim() !== order.merchant.reference;

  async function save(event) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const { purchase } = await call('menu_purchase_set_merchant', {
        purchase_id: order.id, merchant_name: name, order_ref: reference,
      });
      onUpdate(purchase);
      setDraft(null);
      toast(t('purchase.merchantSaved'));
    } catch (problem) {
      setError(problem);
    } finally {
      setSaving(false);
    }
  }

  return <details className="card">
    <summary>{t('purchase.merchant')}</summary>
    <form className="form" onSubmit={save}>
      <ErrorNote error={error} t={t} />
      <div className="two">
        <Field label={t('purchase.merchantName')}>
          <input value={name} onChange={(event) => setDraft({ name: event.target.value, reference })} disabled={saving} />
        </Field>
        <Field label={t('purchase.orderRef')}>
          <input value={reference} onChange={(event) => setDraft({ name, reference: event.target.value })} disabled={saving} />
        </Field>
      </div>
      <div className="actions end">
        <button type="submit" className="btn btn-primary" disabled={saving || !changed}>{t(saving ? 'loading' : 'save')}</button>
      </div>
    </form>
  </details>;
}