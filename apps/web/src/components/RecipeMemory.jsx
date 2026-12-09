import React, { useState } from 'react';
import { call } from '../api.js';
import { useApp } from '../App.jsx';
import { FamilyLinks, recipeUri } from '../family.js';
import { Icon } from './ui.jsx';

const text = {
  es: { family: 'En la familia', copy: 'Copiar dirección', copyError: 'No se pudo copiar la dirección.', publish: 'Publicar en la memoria central', file: 'Crear documento', filed: 'Documento creado', fileError: 'El archivo no ha podido guardar la receta.',
    checking: 'Consultando la memoria central…', sending: 'Publicando…', published: 'Publicada en la memoria central.', missing: 'Aún no se ha publicado.',
    queued: 'Publicación pendiente. Puedes reintentarlo cuando vuelva la memoria central.', unavailable: 'La memoria central no ha podido contestar.',
    cached: 'Último estado conocido', retry: 'Consultar de nuevo' },
  en: { family: 'Across the family', copy: 'Copy address', copyError: 'Could not copy the address.', publish: 'Publish in central memory', file: 'Create document', filed: 'Document created', fileError: 'The archive could not save the recipe.',
    checking: 'Checking central memory…', sending: 'Publishing…', published: 'Published in central memory.', missing: 'This recipe has not been published yet.',
    queued: 'Publication is pending. You can retry when central memory is available.', unavailable: 'Central memory could not answer.',
    cached: 'Last known status', retry: 'Check again' },
};

export default function RecipeMemory({ id, own }) {
  const { lang, t, toast } = useApp();
  const labels = text[lang] ?? text.es;
  const [status, setStatus] = useState(null);
  const [busy, setBusy] = useState(null);
  const [cached, setCached] = useState(false);
  const [filing, setFiling] = useState(false);
  const [filed, setFiled] = useState(null);

  async function fileRecipe() {
    setFiling(true);
    try {
      const result = await call('recipe_export_document', { recipe_id: id });
      setFiled(result);
    } catch {
      setFiled({ status: 'unavailable' });
    } finally {
      setFiling(false);
    }
  }

  async function memoryAction(publish = false) {
    setBusy(publish ? 'sending' : 'checking');
    try {
      const result = await call(publish ? 'recipe_publish' : 'recipe_memory_status', { recipe_id: id });
      setStatus(result.status);
      setCached(Boolean(result.cached));
    } catch {
      setStatus('unavailable');
      setCached(false);
    } finally {
      setBusy(null);
    }
  }

  async function copyAddress() {
    try {
      await navigator.clipboard.writeText(recipeUri(id));
      toast(t('copied'));
    } catch {
      toast(labels.copyError, 'warn');
    }
  }

  return <details className="small" onToggle={(event) => {
    if (event.currentTarget.open && own && status === null && !busy) memoryAction();
  }}>
    <summary>{labels.family}</summary>
    <div className="actions">
      <button type="button" className="btn btn-small" onClick={copyAddress}><Icon name="copy" size={16} />{labels.copy}</button>
      <button type="button" className="btn btn-small" disabled={filing} onClick={fileRecipe}>{filing ? t('loading') : labels.file}</button>
      {own && <button type="button" className="btn btn-small" disabled={!!busy} onClick={() => memoryAction(true)}>{labels.publish}</button>}
      {own && status === 'unavailable' && <button type="button" className="btn btn-small" disabled={!!busy} onClick={() => memoryAction()}>{labels.retry}</button>}
    </div>
    {filed?.uri ? <FamilyLinks as="p" key={filed.uri} role="status">{`${labels.filed} · ${filed.uri}`}</FamilyLinks> : filed && <p role="status">{labels.fileError}</p>}
    {own && <p className="muted" role="status">{busy ? labels[busy] : status ? `${cached ? `${labels.cached} · ` : ''}${labels[status]}` : ''}</p>}
  </details>;
}
