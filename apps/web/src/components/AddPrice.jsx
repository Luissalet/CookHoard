import React, { useState } from 'react';
import { call } from '../api.js';
import { useApp } from '../App.jsx';
import { useCopilotContext } from '../copilot-hooks.js';
import { ErrorNote, Field, Modal } from './ui.jsx';

const defaults = { ingredient: '', unit_price: '', price_unit: 'kg', store: '' };

export default function AddPrice({ initial = {}, onClose, onSaved }) {
  const { t } = useApp();
  const [form, setForm] = useState(() => ({ ...defaults, ...initial }));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const dirty = Object.keys(defaults).some((key) => form[key] !== (initial[key] ?? defaults[key]));
  useCopilotContext(() => ({ editors: [{ kind: 'price-new', object_id: null, dirty, fields: form }] }));

  async function submit(event) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await call('price_add', { ...form, unit_price: Number(String(form.unit_price).replace(',', '.')) });
      onSaved();
    } catch (problem) {
      setError(problem);
    } finally {
      setSaving(false);
    }
  }

  return <Modal title={t('prices.add')} onClose={onClose} closeLabel={t('close')}>
    <form className="form" onSubmit={submit}>
      <Field label={t('pantry.name')}><input required value={form.ingredient}
        onChange={(event) => setForm({ ...form, ingredient: event.target.value })} /></Field>
      <div className="two">
        <Field label={t('prices.price')}><input required inputMode="decimal" value={form.unit_price}
          onChange={(event) => setForm({ ...form, unit_price: event.target.value })} /></Field>
        <Field label={t('prices.per')}>
          <select value={form.price_unit} onChange={(event) => setForm({ ...form, price_unit: event.target.value })}>
            <option value="kg">€/kg</option>
            <option value="L">€/L</option>
            <option value="ud">€/ud</option>
          </select>
        </Field>
      </div>
      <Field label={t('prices.store')}><input required value={form.store}
        onChange={(event) => setForm({ ...form, store: event.target.value })} /></Field>
      <ErrorNote error={error} t={t} />
      <div className="actions end">
        <button type="button" className="btn" onClick={onClose}>{t('cancel')}</button>
        <button className="btn btn-primary" disabled={saving}>{t(saving ? 'loading' : 'save')}</button>
      </div>
    </form>
  </Modal>;
}
