import React, { useState } from 'react';
import { call } from '../api.js';
import { useApp } from '../App.jsx';
import ShoppingComparison from '../components/ShoppingComparison.jsx';
import PriceWatch from '../components/PriceWatch.jsx';
import ShoppingArchiveImport from '../components/ShoppingArchiveImport.jsx';
import MenuPurchases from './MenuPurchases.jsx';
import { FamilySourceLink, familyReferenceHref, useFamilyArrival } from '../family.js';
import { useAsync } from '../hooks.js';
import { Empty, ErrorNote, Field, Icon, Modal, PageHeader, Spinner } from '../components/ui.jsx';
import { fmtMoney, fmtQty } from '../format.js';
import { useCopilotContext, useCopilotRefresh } from '../copilot-hooks.js';
import Proposals, { thingUri } from '../components/Proposals.jsx';

export default function Shopping() {
  const { route } = useApp();
  if (route.params[0] === 'orders') {
    const [, id, locator, target, query, matchedId, action] = route.params;
    if (id === 'filter') {
      const status = ['open', 'finished', 'unreconciled'].includes(locator) ? locator : 'all';
      const searching = target === 'search';
      const filteredId = searching ? matchedId : target;
      const orderAction = searching ? action : query;
      const startReconciliation = orderAction === 'reconcile';
      return <MenuPurchases key={startReconciliation ? filteredId + ':reconcile' : filteredId ?? ''} id={filteredId}
        status={status} initialQuery={searching ? query : undefined} startReconciliation={startReconciliation}
        focusReceive={orderAction === 'receive'} />;
    }
    return <MenuPurchases key={id ?? ''} id={id}
      focusedLine={locator === 'receipt' || locator === 'receive' ? undefined : locator}
      focusedReceipt={locator === 'receipt' ? target : undefined} focusReceive={locator === 'receive'} />;
  }
  return <ShoppingList focusedItem={route.params[0] === 'item' ? route.params[1] : undefined} />;
}

function ShoppingList({ focusedItem }) {
  const { t, lang, go, toast, refreshCounts, route } = useApp();
  const list = useAsync(() => call('shopping_list', {}), []);
  const [picked, setPicked] = useState(new Set());
  const [entry, setEntry] = useState('');
  const [paste, setPaste] = useState(null);
  const [adding, setAdding] = useState(false);
  const [importError, setImportError] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [archive, setArchive] = useState(null);
  const [archiveImport, setArchiveImport] = useState(false);
  const [watchItem, setWatchItem] = useState(null);
  const data = list.data;
  const itemIds = data?.sections.flatMap((section) => section.items.map((item) => item.ingredient_id)) ?? [];
  const selectedIds = itemIds.filter((id) => picked.has(id));
  const arrival = useFamilyArrival(route.fromFamily, data ? t('shopping.title') : null, (title) => toast(t('family.arrived', { title })));
  useCopilotRefresh(() => { list.reload(); });
  useCopilotContext(() => ({ view: { picked: selectedIds }, editors: (paste ?? entry).trim() ? [{ kind: 'shopping-entry', object_id: null, dirty: true, fields: { text: paste ?? entry } }] : [] }));

  const copy = async (text) => { try { await navigator.clipboard.writeText(text); toast(t('copied')); } catch { toast(text, 'warn'); } };
  async function archiveList() {
    setArchiving(true);
    setArchive(null);
    setError(null);
    try {
      const result = await call('shopping_archive_document', {});
      setArchive(result);
      if (result.status !== 'filed') toast(t(result.status === 'empty' ? 'shopping.empty' : 'shopping.archiveUnavailable'), 'warn');
    } catch (error) {
      setError(error);
    } finally {
      setArchiving(false);
    }
  }

  const toggle = (id) => setPicked((set) => { const next = new Set(set); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  async function add(event, fromPaste = false) {
    event.preventDefault();
    const text = fromPaste ? paste : entry;
    if (!text.trim()) return;
    setAdding(true);
    setImportError(null);
    try {
      const { added, skipped } = await call('shopping_import_text', { text });
      if (added.length) {
        await list.reload();
        refreshCounts();
        if (fromPaste) toast(t('shopping.pasteAdded', { n: added.length }));
      }
      if (skipped.length) setImportError(new Error(t('shopping.pasteUnits', { items: skipped.join(', ') })));
      else if (!added.length) setImportError(new Error(t('shopping.pasteEmpty')));
      else if (fromPaste) setPaste(null);
      else setEntry('');
    } catch (problem) {
      setImportError(problem);
    } finally {
      setAdding(false);
    }
  }
  async function prepareOrder(ingredientIds, store) {
    setBusy(true);
    setError(null);
    try {
      const result = await call('shopping_purchase_prepare', { ingredient_ids: ingredientIds, ...(store ? { store } : {}) });
      if (result.skipped.length) toast(t('shopping.orderSkipped', { names: result.skipped.join(', ') }), 'warn');
      if (result.purchase) go('shopping', 'orders', result.purchase.id);
      else if (!result.skipped.length) toast(t(result.covered ? 'shopping.orderCovered' : 'purchase.none'));
    } catch (problem) {
      setError(problem);
    } finally {
      setBusy(false);
    }
  }

  const markBought = async () => {
    setBusy(true); setError(null);
    try {
      const out = await call('shopping_mark_bought', { items: selectedIds.map((ingredient) => ({ ingredient })) });
      toast(t('shopping.bought', { n: out.bought.length })); setPicked(new Set()); await list.reload(); refreshCounts();
    } catch (err) { setError(err); }
    setBusy(false);
  };
  const remove = async (id) => {
    setError(null);
    try {
      await call('shopping_remove', { ingredient_id: id });
      setPicked((current) => new Set([...current].filter((value) => value !== id)));
      await list.reload();
      refreshCounts();
    } catch (err) {
      setError(err);
    }
  };

  return (
    <>
      <PageHeader title={t('shopping')} sub={data ? `${data.count} ${t('count.shopping_to_buy')}` : ''} arrivalRef={route.fromFamily ? arrival : undefined}>
        <button type="button" className="btn no-print" onClick={() => go('shopping', 'orders')}><Icon name="shopping" size={16} />{t('purchase.orders')}</button>
        <button className="btn" onClick={() => copy(data.text)} disabled={!data?.count}><Icon name="copy" size={16} />{t('shopping.copyText')}</button>
        <button className="btn" onClick={() => copy(data.markdown)} disabled={!data?.count}><Icon name="copy" size={16} />{t('shopping.copyMd')}</button>
        <button className="btn" onClick={() => window.print()} disabled={!data?.count}><Icon name="print" size={16} />{t('shopping.print')}</button>
        <button type="button" className="btn no-print" onClick={archiveList} disabled={!data?.count || archiving}>
          <Icon name="receipt" size={16} />{archiving ? t('loading') : t('shopping.archive')}
        </button>
      </PageHeader>
      <Proposals uri={thingUri('shopping', 'current')} onApplied={() => { list.reload(); refreshCounts(); }} />
      {archive?.uri && <p className="small no-print" role="status">
        <FamilySourceLink key={archive.uri} uri={archive.uri}>{t('shopping.archiveOpen')}</FamilySourceLink>
      </p>}
      <form className="add-row" onSubmit={(event) => add(event)}>
        <input value={entry} onChange={(e) => setEntry(e.target.value)} placeholder={t('shopping.placeholder')} aria-label={t('shopping.add')} />
        <button className="btn btn-primary" disabled={adding || !entry.trim()}><Icon name="plus" size={16} />{t('add')}</button>
      </form>
      <div className="actions no-print">
        <button type="button" className="btn" onClick={() => { setImportError(null); setPaste(''); }}>
          <Icon name="text" size={16} />{t('shopping.paste')}
        </button>
        <button type="button" className="btn" onClick={() => setArchiveImport(!archiveImport)} aria-expanded={archiveImport}>
          <Icon name="receipt" size={16} />{t('shopping.archiveImport')}
        </button>
      </div>
      {archiveImport && <ShoppingArchiveImport onAdded={async () => { await list.reload(); refreshCounts(); }} />}
      {paste === null && <ErrorNote error={importError} t={t} />}
      <ErrorNote error={error || list.error} onRetry={list.reload} t={t} />
      {!data && list.loading ? <Spinner label={t('loading')} /> : null}
      {data && data.count === 0 ? <Empty icon="shopping">{t('shopping.empty')}</Empty> : null}
      {data?.count ? <ShoppingComparison list={data} onSelect={(ids) => setPicked(new Set(ids))} onOrder={prepareOrder} busy={busy} /> : null}
      {itemIds.length > 0 && <div className="actions no-print">
        {selectedIds.length < itemIds.length && <button type="button" className="btn btn-small" disabled={busy}
          onClick={() => setPicked(new Set(itemIds))}>{t('shopping.selectAll')}</button>}
        {selectedIds.length > 0 && <button type="button" className="btn btn-small" disabled={busy}
          onClick={() => setPicked(new Set())}>{t('shopping.clearSelected')}</button>}
        {selectedIds.length > 0 && <button type="button" className="btn btn-small" disabled={busy}
          onClick={() => prepareOrder(selectedIds)}>{t('purchase.prepare')}</button>}
      </div>}
      <div className="print-title">{t('shopping.title')}</div>
      {data?.sections.map((section) => (
        <section key={section.id} className="card shop-section">
          <h2>{section.label}</h2>
          <ul className="shop-list">
            {section.items.map((item) => (
              <li key={item.ingredient_id} id={`shop-${item.ingredient_id}`} aria-current={focusedItem === item.ingredient_id ? 'true' : undefined}
                ref={focusedItem === item.ingredient_id ? (node) => node?.scrollIntoView?.({ block: 'center' }) : undefined}
                className={[picked.has(item.ingredient_id) ? 'picked' : '', focusedItem === item.ingredient_id ? 'focused' : ''].filter(Boolean).join(' ')}>
                <label className="check big"><input type="checkbox" checked={picked.has(item.ingredient_id)} disabled={busy} onChange={() => toggle(item.ingredient_id)} /><span className="shop-name">{item.name}</span></label>
                <span className="muted small">{item.qty ? `${fmtQty(item.qty, lang)} ${item.unit ?? ''}` : ''}</span>
                {item.sources?.length ? <span className="small no-print">{item.sources.map((source) => (
                  <FamilySourceLink key={`${source.uri}#${source.locator ?? ''}`} uri={familyReferenceHref(source)}>{source.title || t('shopping.source')}</FamilySourceLink>
                ))}</span> : null}
                {item.estimate ? <span className="small price" title={`${item.estimate.basis}${item.estimate.store ? ` · ${item.estimate.store}` : ''}`}>{item.estimate.approx ? '≈ ' : ''}{fmtMoney(item.estimate.amount, lang)}</span> : <span />}
                <div className="shop-line-actions no-print">
                  <button type="button" className="icon-btn" onClick={() => setWatchItem(item)} aria-label={t('prices.watch.item', { name: item.name })} title={t('prices.watch.item', { name: item.name })}><Icon name="prices" size={16} /></button>
                  <button type="button" className="icon-btn" onClick={() => remove(item.ingredient_id)} aria-label={t('shopping.remove')}><Icon name="trash" size={15} /></button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {data?.count ? (
        <p className="shop-total">{t('shopping.estimate')}: <b>{data.estimate.unpriced >= data.count ? '—' : fmtMoney(data.estimate.total, lang)}</b>{data.estimate.unpriced ? <span className="muted"> · {t('shopping.unpriced', { n: data.estimate.unpriced })}</span> : null}</p>
      ) : null}
      {selectedIds.length > 0 ? (
        <div className="floating-bar no-print"><span>{t('shopping.selected', { n: selectedIds.length })}</span><button className="btn btn-primary" onClick={markBought} disabled={busy}><Icon name="check" size={16} />{t('shopping.markBought')}</button></div>
      ) : null}
      {watchItem && <Modal title={t('prices.watch.item', { name: watchItem.name })} onClose={() => setWatchItem(null)} closeLabel={t('close')}>
        <PriceWatch item={watchItem} />
      </Modal>}
      {paste !== null && <Modal title={t('shopping.paste')} onClose={() => { setImportError(null); setPaste(null); }} closeLabel={t('close')}>
        <form className="form" onSubmit={(event) => add(event, true)}>
          <Field label={t('shopping.pasteText')} hint={t('shopping.pasteHint')}>
            <textarea rows="7" value={paste} onChange={(event) => setPaste(event.target.value)} />
          </Field>
          <ErrorNote error={importError} t={t} />
          <div className="actions end"><button className="btn btn-primary" disabled={adding || !paste.trim()}>
            {adding ? t('loading') : t('shopping.pasteAdd')}
          </button></div>
        </form>
      </Modal>}
    </>
  );
}
