import React, { useState } from 'react';
import { call } from '../api.js';
import { useApp } from '../App.jsx';
import { useCopilotContext } from '../copilot-hooks.js';
import { FamilySourceLink } from '../family.js';
import { ErrorNote, Field, Note, Spinner } from './ui.jsx';

export default function PriceWatch({ item }) {
  const { t } = useApp();
  const initialLabel = item?.name ?? '';
  const [url, setUrl] = useState('');
  const [label, setLabel] = useState(initialLabel);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  useCopilotContext(() => ({ editors: url || label !== initialLabel ? [{
    kind: 'price-watch', object_id: item?.ingredient_id ?? null, dirty: true, fields: { url, label },
  }] : [] }));

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      setResult(await call('tantalus_watch_add', { url: url.trim(), ...(label.trim() ? { label: label.trim() } : {}) }));
    } catch (problem) {
      setError(problem);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className={item ? 'form' : 'card form'} onSubmit={submit}>
      {!item && <h2>{t('prices.watch')}</h2>}
      <p className="muted small">{t('prices.watch.hint')}</p>
      <div className="two">
        <Field label={t('import.url')}><input type="url" required value={url} onChange={(event) => setUrl(event.target.value)} placeholder="https://" /></Field>
        <Field label={t('prices.watch.name')}><input value={label} onChange={(event) => setLabel(event.target.value)} /></Field>
      </div>
      <ErrorNote error={error} t={t} />
      {busy && <Spinner label={t('prices.watch.working')} />}
      {result && <Note tone={result.status === 'ok' ? 'ok' : 'warn'}>
        <span role="status">{t(result.status === 'ok' ? 'prices.watch.ok' : 'prices.watch.unavailable')}</span>
        {result.uri && <> · <FamilySourceLink key={result.uri} uri={result.uri}>{t('prices.watch.open')}</FamilySourceLink></>}
      </Note>}
      <div className="actions"><button className="btn btn-primary" disabled={busy || !url.trim()}>{t('prices.watch.go')}</button></div>
    </form>
  );
}
