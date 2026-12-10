import React, { useState } from 'react';
import { call } from '../api.js';
import { useApp } from '../App.jsx';
import { FamilySourceLink } from '../family.js';
import { fmtDate } from '../format.js';
import { useAsync } from '../hooks.js';
import { ErrorNote, Field, Spinner } from './ui.jsx';

export default function ShoppingArchiveImport({ onAdded }) {
  const { t, lang, go, toast } = useApp();
  const [text, setText] = useState('');
  const [query, setQuery] = useState('');
  const [importing, setImporting] = useState('');
  const [error, setError] = useState(null);
  const [result, setResult] = useState(null);
  const search = useAsync(() => call('shopping_archive_search', { query }), [query]);
  const documents = search.data?.documents ?? [];

  async function useDocument(document, order = false) {
    setImporting(document.uri);
    setError(null);
    setResult(null);
    try {
      const imported = await call(order ? 'shopping_purchase_from_document' : 'shopping_import_document', { uri: document.uri });
      if (imported.status === 'unavailable') throw new Error(t('shopping.archiveReadError'));
      if (order) {
        if (imported.skipped.length) toast(t('shopping.orderSkipped', { names: imported.skipped.join(', ') }), 'warn');
        if (imported.purchase) go('shopping', 'orders', imported.purchase.id);
        else if (!imported.skipped.length) toast(t(imported.covered ? 'shopping.orderCovered' : 'purchase.none'));
      } else {
        setResult(imported);
        if (imported.added.length) await onAdded();
      }
    } catch (problem) {
      setError(problem);
    } finally {
      setImporting('');
    }
  }

  return <section className="card no-print">
    <form className="add-row" onSubmit={(event) => {
      event.preventDefault();
      const next = text.trim();
      if (next === query) search.reload();
      else setQuery(next);
    }}>
      <Field label={t('shopping.archiveSearch')}><input type="search" value={text} onChange={(event) => setText(event.target.value)} /></Field>
      <button className="btn" type="submit">{t('search')}</button>
    </form>
    {(search.loading || importing) && <Spinner label={t('loading')} />}
    <ErrorNote error={search.error ?? (search.data?.status === 'unavailable' ? new Error(t('shopping.archiveReadError')) : null)} onRetry={search.reload} t={t} />
    <ErrorNote error={error} t={t} />
    {!search.loading && search.data?.status === 'ok' && !documents.length && <p className="muted small">{t('shopping.archiveEmpty')}</p>}
    {result && <p role="status">{t(result.added.length ? 'shopping.pasteAdded' : 'shopping.pasteEmpty', { n: result.added.length })} · <FamilySourceLink uri={result.source_uri}>{t('shopping.archiveSource')}</FamilySourceLink></p>}
    {result?.skipped.length > 0 && <p className="muted">{t('shopping.pasteUnits', { items: result.skipped.join(', ') })}</p>}
    {!search.loading && documents.length > 0 && <ul className="rows">
      {documents.map((document) => {
        const title = document.title || t('shopping.archiveUntitled');
        return <li key={document.uri}>
          <div>{title}{document.date && <small className="muted"> · {fmtDate(document.date, lang)}</small>}</div>
          <button type="button" className="btn btn-small" aria-label={t('shopping.archiveAdd', { title })}
            disabled={Boolean(importing)} onClick={() => useDocument(document)}>{t('add')}</button>
          <button type="button" className="btn btn-small" aria-label={t('shopping.archiveOrder', { title })}
            disabled={Boolean(importing)} onClick={() => useDocument(document, true)}>{t('purchase.prepare')}</button>
        </li>;
      })}
    </ul>}
  </section>;
}
