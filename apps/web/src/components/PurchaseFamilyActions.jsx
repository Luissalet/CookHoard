import React, { useState } from 'react';
import { call } from '../api.js';
import { useApp } from '../App.jsx';
import { FamilySourceLink, familyReferenceHref } from '../family.js';
import { ErrorNote, Field, Modal } from './ui.jsx';

const blankRef = { uri: '', revision: '' };

function ReferenceFields({ title, value, onChange, t }) {
  return <fieldset className="form">
    <legend>{title}</legend>
    <div className="two">
      <Field label={t('purchase.uri')}><input required value={value.uri} onChange={(event) => onChange({ ...value, uri: event.target.value })} /></Field>
      <Field label={t('purchase.revision')}><input required value={value.revision} onChange={(event) => onChange({ ...value, revision: event.target.value })} /></Field>
    </div>
  </fieldset>;
}

export default function PurchaseFamilyActions({ order, onUpdate }) {
  const { t } = useApp();
  const [dialog, setDialog] = useState(false);
  const [project, setProject] = useState(blankRef);
  const [currency, setCurrency] = useState('EUR');
  const [reference, setReference] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  async function send(tool, args) {
    setBusy(true);
    setError(null);
    try {
      const { purchase } = await call(tool, { purchase_id: order.id, ...args });
      onUpdate(purchase);
      setDialog(false);
    } catch (problem) {
      setError(problem);
    } finally {
      setBusy(false);
    }
  }

  return <section className="card">
    <h2>{t('purchase.family')}</h2>
    <div className="actions">
      <button className="btn" onClick={() => { setError(null); setDialog(true); }} disabled={busy}>{t('purchase.track')}</button>
    </div>
    {!dialog && <ErrorNote error={error} t={t} />}
    {order.handoffs.length > 0 && <ul className="rows">
      {order.handoffs.map((action) => <li key={action.request_id}>
        <span>{t('purchase.track')} · {t(`purchase.action.${action.status}`)}</span>
        {action.result && <FamilySourceLink uri={familyReferenceHref(action.result)}>{t('purchase.openShipment')}</FamilySourceLink>}
        {(action.status === 'pending' || action.retryable) && <button className="btn btn-small" disabled={busy}
          onClick={() => send('menu_purchase_retry', { request_id: action.request_id })}>{t('retry')}</button>}
      </li>)}
    </ul>}
    {dialog && <Modal title={t('purchase.track')} onClose={() => setDialog(false)} closeLabel={t('close')}>
      <form className="form" onSubmit={(event) => {
        event.preventDefault();
        send('menu_purchase_track', { project, currency, order_ref: reference });
      }}>
        <ReferenceFields title={t('purchase.project')} value={project} onChange={setProject} t={t} />
        <div className="two">
          <Field label={t('purchase.orderRef')}><input required value={reference} onChange={(event) => setReference(event.target.value)} /></Field>
          <Field label={t('purchase.currency')}><input required value={currency} onChange={(event) => setCurrency(event.target.value)} /></Field>
        </div>
        <ErrorNote error={error} t={t} />
        <div className="actions end"><button className="btn btn-primary" disabled={busy}>{busy ? t('loading') : t('purchase.send')}</button></div>
      </form>
    </Modal>}
  </section>;
}
