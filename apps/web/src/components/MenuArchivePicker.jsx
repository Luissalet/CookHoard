import React, { useState } from 'react';
import { call } from '../api.js';
import { useApp } from '../App.jsx';
import { FamilySourceLink } from '../family.js';
import { useAsync } from '../hooks.js';
import { Empty, ErrorNote, Field, Modal, Spinner } from './ui.jsx';

export default function MenuArchivePicker({ week, onClose, onImported }) {
  const { t, toast } = useApp();
  const [text, setText] = useState('');
  const [query, setQuery] = useState('');
  const [importing, setImporting] = useState(null);
  const [error, setError] = useState(null);
  const search = useAsync(() => call('menu_archive_search', { query }), [query]);
  const documents = search.data?.documents ?? [];
  const searchError = search.error ?? (search.data?.status === 'unavailable' ? new Error(t('menu.archiveSearchError')) : null);

  function find(event) {
    event.preventDefault();
    const next = text.trim();
    if (next === query) search.reload();
    else setQuery(next);
  }

  async function importMenu(document) {
    setImporting(document.uri);
    setError(null);
    try {
      const result = await call('menu_archive_import_document', { uri: document.uri, week });
      if (result.status === 'unavailable') throw new Error(t('menu.archiveImportError'));
      if (!result.copied_days.length) throw new Error(t('menu.archiveNoMeals'));
      const feedback = [t('menu.copiedDays', { count: result.copied_days.length })];
      if (result.skipped_days.length) feedback.push(t('menu.archiveMissingRecipes', { count: result.skipped_days.length }));
      toast(feedback.join(' '));
      onImported();
    } catch (problem) {
      setError(problem);
    } finally {
      setImporting(null);
    }
  }

  return <Modal title={t('menu.archiveImport')} onClose={onClose} closeLabel={t('close')}>
    <form className="add-row" onSubmit={find}>
      <Field label={t('menu.archiveSearch')}>
        <input type="search" data-initial-focus value={text} onChange={(event) => setText(event.target.value)} />
      </Field>
      <button type="submit" className="btn">{t('search')}</button>
    </form>
    {search.loading && <Spinner label={t('loading')} />}
    <ErrorNote error={searchError} onRetry={search.reload} t={t} />
    <ErrorNote error={error} t={t} />
    {!search.loading && !searchError && (!documents.length ? <Empty>{t('menu.archiveNoResults')}</Empty> : <ul className="rows">
      {documents.map((document) => <li key={document.uri}>
        <FamilySourceLink uri={document.uri}>{document.title || t('shopping.archiveUntitled')}</FamilySourceLink>
        <button type="button" className="btn btn-small" disabled={Boolean(importing)} onClick={() => importMenu(document)}>
          {t(importing === document.uri ? 'loading' : 'menu.archiveUse')}
        </button>
      </li>)}
    </ul>)}
  </Modal>;
}