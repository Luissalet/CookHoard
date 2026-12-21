import React, { useEffect, useState } from 'react';
import { call } from '../api.js';
import { useApp } from '../App.jsx';
import ShoppingComparison from '../components/ShoppingComparison.jsx';
import PriceWatch from '../components/PriceWatch.jsx';
import ShoppingArchiveImport from '../components/ShoppingArchiveImport.jsx';
import MenuPurchases from './MenuPurchases.jsx';
import { FamilySourceLink, familyReferenceHref, useFamilyArrival } from '../family.js';
import { useAsync, useLiveRefresh } from '../hooks.js';
import { Block, Empty, ErrorNote, Field, Icon, Modal, MoreMenu, Page, Spinner, Tools, useNarrow } from '../components/ui.jsx';
import { fmtMoney, fmtQty } from '../format.js';
import { useCopilotContext } from '../copilot-hooks.js';
import { Now, Proposed, leaves, thingUri, useProposed, withNew } from '../proposals.jsx';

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
  const [orders, setOrders] = useState(null);
  useEffect(() => { call('menu_purchase_list', { status: 'open' }).then((x) => setOrders(x.purchases)).catch(() => setOrders([])); }, []);
  const data = list.data;
  const itemIds = data?.sections.flatMap((section) => section.items.map((item) => item.ingredient_id)) ?? [];
  const selectedIds = itemIds.filter((id) => picked.has(id));
  const arrival = useFamilyArrival(route.fromFamily, data ? t('shopping.title') : null, (title) => toast(t('family.arrived', { title })));
  useLiveRefresh(() => { list.reload(); });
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

  const narrow = useNarrow();
  const uri = thingUri('shopping', 'current');
  const waiting = useProposed(uri);
  const loose = withNew([], () => null, waiting, uri, 'items');
  const total = data?.count ? (data.estimate.unpriced >= data.count ? '—' : fmtMoney(data.estimate.total, lang)) : null;
  return (
    <Page title={t('shopping')} count={data ? data.count : ''} below arrivalRef={route.fromFamily ? arrival : undefined}
      tools={<Tools label={t('more')} items={[
        selectedIds.length > 0 && !narrow && { primary: true, icon: 'check', label: t('shopping.markBoughtN', { n: selectedIds.length }), onClick: markBought, disabled: busy },
        { icon: 'text', label: t('shopping.paste'), onClick: () => { setImportError(null); setPaste(''); } },
        { label: t('purchase.orders'), onClick: () => go('shopping', 'orders') },
        { label: t('shopping.copyText'), onClick: () => copy(data.text), disabled: !data?.count, menu: true },
        { label: t('shopping.copyMd'), onClick: () => copy(data.markdown), disabled: !data?.count, menu: true },
        { label: t('shopping.print'), onClick: () => window.print(), disabled: !data?.count, menu: true },
        { label: archiving ? t('loading') : t('shopping.archive'), onClick: archiveList, disabled: !data?.count || archiving, menu: true },
        { label: t('shopping.archiveImport'), onClick: () => setArchiveImport(true), menu: true },
      ]} />}
      inspector={data ? <>
        {total ? <Block title={t('shopping.estimate')} extra={<span>{total}</span>}>
          {data.estimate.unpriced ? <p className="muted">{t('shopping.unpriced', { n: data.estimate.unpriced })}</p> : null}
          <ShoppingComparison list={data} onSelect={(ids) => setPicked(new Set(ids))} onOrder={prepareOrder} busy={busy} />
        </Block> : null}
        {itemIds.length > 0 ? <Block title={t('shopping.selection')} extra={<span className="muted">{selectedIds.length || ''}</span>}>
          <div className="buttons">
            <button type="button" className="h-btn h-btn-s" disabled={busy || selectedIds.length === itemIds.length} onClick={() => setPicked(new Set(itemIds))}>{t('shopping.selectAll')}</button>
            <button type="button" className="h-btn h-btn-s" disabled={busy || !selectedIds.length} onClick={() => setPicked(new Set())}>{t('shopping.clearSelected')}</button>
            <button type="button" className="h-btn h-btn-s" disabled={busy || !selectedIds.length} onClick={() => prepareOrder(selectedIds)}>{t('purchase.prepare')}</button>
          </div>
        </Block> : null}
        <Block title={t('purchase.filter.open')} extra={<button className="link" onClick={() => go('shopping', 'orders')}>{t('purchase.orders')}</button>}>
          {orders?.length ? <ul className="lines">{orders.slice(0, 6).map((order) => <li key={order.id}><button className="h-fila" onClick={() => go('shopping', 'orders', order.id)}><span className="h-crece">{order.merchant?.name || t('purchase.listOrder')}</span><small>{t(`purchase.orderStatus.${order.status}`)}</small></button></li>)}</ul>
            : <p className="muted">{t('purchase.empty.open')}</p>}
        </Block>
      </> : null}>
      <Proposed uri={uri} lang={lang} onChange={list.reload} />
      <form className="add-line no-print" onSubmit={(event) => add(event)}>
        <input className="h-campo" value={entry} onChange={(e) => setEntry(e.target.value)} placeholder={t('shopping.placeholder')} aria-label={t('shopping.add')} enterKeyHint="done" />
        <button className="h-btn" disabled={adding || !entry.trim()}><Icon name="plus" />{t('add')}</button>
      </form>
      {archive?.uri && <p className="pad no-print" role="status"><FamilySourceLink key={archive.uri} uri={archive.uri}>{t('shopping.archiveOpen')}</FamilySourceLink></p>}
      {paste === null && <ErrorNote error={importError} t={t} />}
      <ErrorNote error={error || list.error} onRetry={list.reload} t={t} />
      {!data && list.loading ? <Spinner label={t('loading')} /> : null}
      {data && data.count === 0 ? <Empty>{t('shopping.empty')}</Empty> : null}
      <div className="print-title">{t('shopping.title')}</div>
      {loose.length ? <ul>{loose.map(({ added, id }) => <NewLine key={id} change={added} />)}</ul> : null}
      {data?.sections.map((section) => (
        <section key={section.id} className="aisle">
          <h2>{section.label}</h2>
          <ul>
            {withNew(section.items, (item) => item.ingredient_id, waiting, uri, 'items').map(({ row: item, added, id }) => (added ? <NewLine key={id} change={added} /> : (
              <li key={item.ingredient_id} id={`shop-${item.ingredient_id}`} aria-current={focusedItem === item.ingredient_id ? 'true' : undefined} data-proposal-path={`items/${encodeURIComponent(item.ingredient_id)}`}
                ref={focusedItem === item.ingredient_id ? (node) => node?.scrollIntoView?.({ block: 'center' }) : undefined}
                className={['buy', picked.has(item.ingredient_id) ? 'picked' : '', focusedItem === item.ingredient_id ? 'focused' : ''].filter(Boolean).join(' ')}>
                <label><input type="checkbox" checked={picked.has(item.ingredient_id)} disabled={busy} onChange={() => toggle(item.ingredient_id)} /><span className="shop-name">{leaves(waiting, uri, `items/${encodeURIComponent(item.ingredient_id)}`) ? <del>{item.name}</del> : item.name}</span></label>
                {item.sources?.length ? <span className="from no-print">{item.sources.map((source) => (
                  <FamilySourceLink key={`${source.uri}#${source.locator ?? ''}`} uri={familyReferenceHref(source)}>{source.title || t('shopping.source')}</FamilySourceLink>
                ))}</span> : null}
                <span className="amount" data-proposal-path={`items/${encodeURIComponent(item.ingredient_id)}/amount`}><Now list={waiting} uri={uri} path={`items/${encodeURIComponent(item.ingredient_id)}/amount`}>{item.qty ? `${fmtQty(item.qty, lang)} ${item.unit ?? ''}` : ''}</Now></span>
                <span className="price" title={item.estimate ? `${item.estimate.basis}${item.estimate.store ? `, ${item.estimate.store}` : ''}` : undefined}>{item.estimate ? `${item.estimate.approx ? '≈ ' : ''}${fmtMoney(item.estimate.amount, lang)}` : ''}</span>
                <span className="row-tools no-print"><MoreMenu small label={t('shopping.itemActions', { name: item.name })} items={[{ label: t('shopping.watchPrice'), onClick: () => setWatchItem(item) }, { label: t('shopping.remove'), onClick: () => remove(item.ingredient_id), danger: true }]} /></span>
              </li>
            )))}
          </ul>
        </section>
      ))}
      {narrow && selectedIds.length > 0 ? <div className="foot-bar no-print"><button className="h-btn h-btn-1" onClick={markBought} disabled={busy}><Icon name="check" />{t('shopping.markBoughtN', { n: selectedIds.length })}</button></div> : null}
      {archiveImport && <Modal title={t('shopping.archiveImport')} wide onClose={() => setArchiveImport(false)} closeLabel={t('close')}><ShoppingArchiveImport onAdded={async () => { await list.reload(); refreshCounts(); }} /></Modal>}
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
    </Page>
  );
}

/** A line an agent wants on the list. */
function NewLine({ change }) {
  return <li className="buy" data-proposal-path={change.path}><label><span className="shop-name"><ins>{change.after.name}</ins></span></label>{change.after.amount ? <span className="amount"><ins>{change.after.amount}</ins></span> : null}</li>;
}
