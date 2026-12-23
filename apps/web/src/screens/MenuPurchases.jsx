import React, { useEffect, useRef, useState } from 'react';
import { PLACES } from '@cookhoard/core';
import { call } from '../api.js';
import { useApp } from '../App.jsx';
import { FamilyRelated, FamilySourceLink, familyReferenceHref, useFamilyArrival } from '../family.js';
import { useCopilotRefresh } from '../copilot-hooks.js';
import { fmtDate, fmtQty } from '../format.js';
import { useAsync } from '../hooks.js';
import { Badge, Empty, ErrorNote, Field, Icon, PageHeader, Segmented, Spinner } from '../components/ui.jsx';
import PurchaseFamilyActions from '../components/PurchaseFamilyActions.jsx';
import PurchaseTicketLink from '../components/PurchaseTicketLink.jsx';
import PurchaseTracking from '../components/PurchaseTracking.jsx';
import PurchaseEstimate from '../components/PurchaseEstimate.jsx';
import PurchaseMerchant from '../components/PurchaseMerchant.jsx';
import PurchaseRemainder from '../components/PurchaseRemainder.jsx';
import { thing } from '../marks.js';

export default function MenuPurchases({ id, focusedLine, focusedReceipt, status = 'all', initialQuery = '', startReconciliation = false, focusReceive = false }) {
  const { go, lang, route, t, toast } = useApp();
  const [headerAction, setHeaderAction] = useState(null);
  const [relatedOpen, setRelatedOpen] = useState(false);
  const [headerError, setHeaderError] = useState(null);
  const [search, setSearch] = useState(initialQuery);
  const [query, setQuery] = useState(initialQuery);
  useEffect(() => {
    setSearch(initialQuery);
    setQuery(initialQuery);
  }, [initialQuery]);
  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), 180);
    return () => clearTimeout(timer);
  }, [search]);
  const data = useAsync(async () => {
    if (id) return call('menu_purchase_get', { purchase_id: id });
    const result = await call('menu_purchase_list', { ...(status === 'all' ? {} : { status }), query });
    return { ...result, status, query };
  }, [id, query, status]);
  useCopilotRefresh(data.reload);
  const order = data.data?.purchase;
  const updateOrder = (purchase) => data.setData({ purchase });
  const loadedId = order?.id;
  useEffect(() => {
    if (!loadedId) return undefined;
    let alive = true;
    // Other apps can reconcile this order too: refresh what is paid in the background.
    call('menu_purchase_sync_payments', { purchase_id: loadedId })
      .then(({ synced, purchase }) => { if (alive && synced) data.setData({ purchase }); }).catch(() => {});
    return () => { alive = false; };
  }, [loadedId]);
  const waitingForSearch = search.trim() !== query;
  const orders = !waitingForSearch && data.data?.status === status && data.data.query === query ? data.data.purchases : null;
  const orderPath = (filter, term = '') => {
    if (term) return ['shopping', 'orders', 'filter', filter, 'search', term];
    return filter === 'all' ? ['shopping', 'orders'] : ['shopping', 'orders', 'filter', filter];
  };
  const orderStatus = (entry) => t(`purchase.orderStatus.${entry.status}`);
  const paymentStatus = ({ payment }) => {
    const labels = [];
    if (payment.unassigned_lines) labels.push(t('purchase.paymentUnassigned', { count: payment.unassigned_lines }));
    if (payment.in_progress) labels.push(t('purchase.paymentSent'));
    if (!labels.length && payment.completed) labels.push(t('purchase.paymentSettled'));
    return labels.join(' · ');
  };
  const weekLabel = (week) => t('menu.week', { date: fmtDate(week, lang) });
  const purchaseLabel = (entry, includeType = true) => {
    const name = entry.merchant.name || (entry.source && includeType ? t(entry.source.kind === 'repeat' ? 'purchase.repeatedOrder' : 'purchase.listOrder') : '');
    const date = entry.source ? fmtDate(entry.source.date, lang) : weekLabel(entry.week);
    return [name, date, entry.merchant.reference].filter(Boolean).join(' · ');
  };
  const arrival = useFamilyArrival(route.fromFamily && Boolean(id) && !focusedLine && !focusedReceipt && !focusReceive, order && purchaseLabel(order), (title) => toast(t('family.arrived', { title })));
  const archiveIsCurrent = order?.archive && order.archive.revision === order.revision;

  async function archive() {
    setHeaderAction('archive');
    setHeaderError(null);
    try {
      const result = await call('menu_purchase_archive_document', { purchase_id: id });
      if (result.status !== 'filed') throw new Error(t('purchase.archiveUnavailable'));
      await data.reload();
      toast(t('purchase.archiveSaved'));
    } catch (problem) {
      setHeaderError({ problem, action: 'archive' });
    } finally {
      setHeaderAction(null);
    }
  }

  async function repeatOrder() {
    setHeaderAction('repeat');
    setHeaderError(null);
    try {
      const { purchase } = await call('menu_purchase_repeat_received', { purchase_id: id });
      if (!purchase) throw new Error(t('purchase.repeatEmpty'));
      go(...orderPath(status, initialQuery), purchase.id);
    } catch (problem) {
      setHeaderError({ problem, action: 'repeat' });
    } finally {
      setHeaderAction(null);
    }
  }

  return <>
    <button className="link back" onClick={() => id ? go(...orderPath(status, initialQuery)) : go('shopping')}>
      <Icon name="left" size={16} />{t(id ? 'purchase.orders' : 'shopping')}
    </button>
    <PageHeader title={t(!id ? 'purchase.orders' : order?.source?.kind === 'repeat' ? 'purchase.repeatedOrder' : order?.source ? 'purchase.listOrder' : 'purchase.title')}
      sub={order ? [purchaseLabel(order, false), orderStatus(order), paymentStatus(order)].filter(Boolean).join(' · ') : ''} arrivalRef={arrival}>
      {order?.menu_date && <button className="btn" onClick={() => go('menu', 'date', order.menu_date)}>{t('purchase.openMenu')}</button>}
      {order?.source?.kind === 'shopping' && <button className="btn" onClick={() => go('shopping')}>{t('purchase.openList')}</button>}
      {id && <button className="btn" onClick={data.reload} disabled={data.loading}>{t('purchase.refresh')}</button>}
      {order?.lines.some(({ received }) => received > 0) && <button className="btn" onClick={repeatOrder} disabled={Boolean(headerAction)}>
        {t(headerAction === 'repeat' ? 'loading' : 'purchase.repeatReceived')}
      </button>}
      {order && !archiveIsCurrent && <button className="btn" onClick={archive} disabled={Boolean(headerAction)}>
        <Icon name="receipt" size={16} />{t(headerAction === 'archive' ? 'loading' : order.archive ? 'purchase.archiveUpdate' : 'purchase.archive')}
      </button>}
    </PageHeader>
    {order?.handoffs.some(({ operation, status }) => operation === 'track_purchase_lines' && status === 'done')
      && <PurchaseTracking purchaseId={order.id} onUpdate={updateOrder} />}
    {order && <PurchaseEstimate order={order} />}
    {order && <>
      <div className="actions"><button type="button" className="btn btn-small" aria-expanded={relatedOpen}
        onClick={() => setRelatedOpen(!relatedOpen)}>{t('family.related')}</button></div>
      {relatedOpen && <FamilyRelated uri={order.uri} lang={lang} t={t} />}
    </>}
    {order?.source?.uri && <p className="small">
      <FamilySourceLink key={order.source.uri} uri={order.source.uri}>{t(order.source.kind === 'repeat' ? 'purchase.openSourceOrder' : 'shopping.archiveSource')}</FamilySourceLink>
    </p>}
    {order?.archive && <p className="small">
      <FamilySourceLink key={order.archive.uri} uri={order.archive.uri}>{t('purchase.archiveOpen')}</FamilySourceLink>
      {!archiveIsCurrent && <span className="muted"> · {t('purchase.archiveEarlier')}</span>}
    </p>}
    <ErrorNote error={headerError?.problem} onRetry={headerError?.action === 'repeat' ? repeatOrder : archive} t={t} />
    <ErrorNote error={data.error} onRetry={data.reload} t={t} />
    {!id && <>
      <div className="purchase-search">
        <Field label={t('purchase.search')}>
          <input type="search" value={search} placeholder={t('purchase.searchHint')} onChange={(event) => setSearch(event.target.value)} />
        </Field>
      </div>
      <Segmented label={t('purchase.orders')} value={status} onChange={(filter) => go(...orderPath(filter, search.trim()))}
        options={['all', 'open', 'finished', 'unreconciled'].map((value) => ({ value, label: t(`purchase.filter.${value}`) }))} />
    </>}
    {!(order || orders) && (data.loading || waitingForSearch) && <Spinner label={t('loading')} />}
    {order && <MenuPurchaseDetail key={order.id} order={order} focusedLine={focusedLine} focusedReceipt={focusedReceipt}
      startReconciliation={startReconciliation} focusReceive={focusReceive} onUpdate={updateOrder} />}
    {orders && (orders.length ? <ul className="rows card">
      {orders.map((entry) => <li key={entry.id} {...thing('menu-purchase', entry.id, purchaseLabel(entry))}>
        <div>
          <button className="link" onClick={() => go(...orderPath(status, query), entry.id)}>
            {purchaseLabel(entry)}
            {!entry.source && ` · ${entry.days.map((day) => t(`day.${day}`)).join(', ')}`}
            {entry.parent_id && ` · ${t('purchase.additional')}`}
          </button>
          <div className="muted small">{entry.lines.map((line) => line.name).join(', ')}</div>
          {paymentStatus(entry) && <div className="small">{paymentStatus(entry)}</div>}
        </div>
        <div className="purchase-list-actions">
          <Badge tone={entry.status === 'received' ? 'ok' : entry.status === 'closed' ? 'neutral' : 'info'}>{orderStatus(entry)}</Badge>
          {status === 'open' && <button className="btn btn-small"
            onClick={() => go(...orderPath(status, query), entry.id, 'receive')}>{t('purchase.record')}</button>}
          {status === 'unreconciled' && <button className="btn btn-small"
            onClick={() => go(...orderPath(status, query), entry.id, 'reconcile')}>{t('purchase.reconcile')}</button>}
        </div>
      </li>)}
    </ul> : <Empty icon="shopping">{t(query ? 'purchase.searchEmpty' : status === 'all' ? 'purchase.empty' : `purchase.empty.${status}`)}</Empty>)}
  </>;
}

function MenuPurchaseDetail({ order, onUpdate, focusedLine, focusedReceipt, startReconciliation, focusReceive }) {
  const { lang, t, toast, refreshCounts } = useApp();
  const [amounts, setAmounts] = useState({});
  const [pastedDelivery, setPastedDelivery] = useState('');
  const [pasteResult, setPasteResult] = useState(null);
  const [showAllLines, setShowAllLines] = useState(false);
  const [place, setPlace] = useState('');
  const [receivedOn, setReceivedOn] = useState('');
  const requestId = useRef(null);
  const [busy, setBusy] = useState(false);
  const [receiveError, setReceiveError] = useState(null);
  const [archivingReceipt, setArchivingReceipt] = useState(null);
  const [receiptEvidence, setReceiptEvidence] = useState(null);
  const [openPaymentOnArrival, setOpenPaymentOnArrival] = useState(startReconciliation);
  const [archiveReceiptError, setArchiveReceiptError] = useState(null);
  const [lineError, setLineError] = useState(null);
  const [arrivalDraft, setArrivalDraft] = useState(null);
  const [arrivalError, setArrivalError] = useState(null);
  const expectedDate = arrivalDraft ?? order.expected_on ?? '';
  const shown = (amount, unit) => amount === null ? t('menu.status.check_stock') : `${fmtQty(amount, lang)} ${unit}`;
  const quantities = order.lines.flatMap(({ line_id }) => {
    const quantity = Number(amounts[line_id]);
    return quantity > 0 ? [{ line_id, quantity }] : [];
  });
  const hasPending = order.lines.some((line) => line.pending > 0);
  const canFilterLines = hasPending && order.lines.some((line) => !line.pending);
  const visibleLines = canFilterLines && !showAllLines
    ? order.lines.filter((line) => line.pending > 0 || Number(amounts[line.line_id]) > 0)
    : order.lines;
  const deliveryTime = ({ received_on, received_at }) => Date.parse(received_on ? `${received_on}T00:00:00` : received_at);
  const deliveries = [...order.deliveries, ...order.receipts].sort((a, b) => deliveryTime(b) - deliveryTime(a));
  const deliveryDate = new Intl.DateTimeFormat(lang === 'es' ? 'es-ES' : 'en-GB', {
    day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit',
  });

  const deliveryLabel = ({ received_on, received_at }) => received_on
    ? fmtDate(received_on, lang, { day: 'numeric', month: 'short', year: 'numeric' })
    : deliveryDate.format(new Date(received_at));
  const selectedReceipt = deliveries.find(({ reference }) => reference.locator === `receipt:${focusedReceipt}`);
  const receiveArrival = useFamilyArrival(focusReceive, t('purchase.record'), () => {});
  const receiptArrival = useFamilyArrival(Boolean(selectedReceipt),
    selectedReceipt && deliveryLabel(selectedReceipt),
    () => toast(t('purchase.receiptArrived')));

  async function archiveReceipt(receipt) {
    setArchivingReceipt(receipt.reference.locator);
    setArchiveReceiptError(null);
    try {
      const result = await call('menu_purchase_archive_receipt', { purchase_id: order.id, receipt_locator: receipt.reference.locator });
      if (result.status !== 'filed') throw new Error(t('purchase.archiveUnavailable'));
      const { purchase } = await call('menu_purchase_get', { purchase_id: order.id });
      onUpdate(purchase);
      toast(t('purchase.receiptArchived'));
    } catch (problem) {
      setArchiveReceiptError(problem);
    } finally {
      setArchivingReceipt(null);
    }
  }

  async function copyReceipt(receipt) {
    const uri = familyReferenceHref(receipt.reference);
    try {
      await navigator.clipboard.writeText(uri);
      toast(t('copied'));
    } catch {
      toast(uri);
    }
  }

  function changeAmounts(next) {
    requestId.current = null;
    setAmounts(next);
  }
  const arrivalLine = order.lines.find((entry) => entry.line_id === focusedLine);
  const arrival = useFamilyArrival(Boolean(arrivalLine), arrivalLine?.name, (title) => toast(t('family.arrived', { title })));

  async function receive(event) {
    event.preventDefault();
    setBusy(true);
    setReceiveError(null);
    try {
      requestId.current ??= Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-');
      const { purchase } = await call('menu_purchase_receive_batch', {
        purchase_id: order.id, lines: quantities, place: place || undefined,
        received_on: receivedOn || undefined, request_id: requestId.current,
      });
      onUpdate(purchase);
      changeAmounts({});
      setReceivedOn('');
      setPasteResult(null);
      refreshCounts();
      toast(t('purchase.receivedOk'));
    } catch (problem) {
      setReceiveError(problem.code === 'purchase_unit' ? new Error(t('purchase.unitError')) : problem);
    } finally {
      setBusy(false);
    }
  }

  async function fillFromText() {
    setBusy(true);
    setReceiveError(null);
    setPasteResult(null);
    try {
      const result = await call('menu_purchase_preview_delivery_text', { purchase_id: order.id, text: pastedDelivery });
      if (result.lines.length) {
        const filled = Object.fromEntries(result.lines.map(({ line_id, quantity }) => [line_id, quantity]));
        changeAmounts({ ...amounts, ...filled });
      }
      setPasteResult(result);
    } catch (problem) {
      setReceiveError(problem);
    } finally {
      setBusy(false);
    }
  }

  async function saveExpectedDate(date) {
    setBusy(true);
    setArrivalError(null);
    try {
      const { purchase } = await call('menu_purchase_set_expected_delivery', { purchase_id: order.id, expected_on: date || null });
      onUpdate(purchase);
      setArrivalDraft(null);
      refreshCounts();
    } catch (problem) {
      setArrivalError(problem);
    } finally {
      setBusy(false);
    }
  }

  async function setLineClosed(entry) {
    setBusy(true);
    setLineError(null);
    try {
      const { purchase } = await call('menu_purchase_set_line_closed', {
        purchase_id: order.id, line_id: entry.line_id, closed: entry.closed === 0,
      });
      onUpdate(purchase);
      refreshCounts();
    } catch (problem) {
      setLineError(problem);
    } finally {
      setBusy(false);
    }
  }

  return <div className="stack">
    <PurchaseMerchant order={order} onUpdate={onUpdate} />
    <section className="card">
    <ErrorNote error={arrivalError} t={t} />
    <form className="actions" onSubmit={(event) => { event.preventDefault(); saveExpectedDate(expectedDate); }}>
      <Field label={t('purchase.expectedDelivery')}>
        <input type="date" value={expectedDate} disabled={busy} onChange={(event) => setArrivalDraft(event.target.value)} />
      </Field>
      <button type="submit" className="btn btn-small" disabled={busy || expectedDate === (order.expected_on ?? '')}>
        {t('purchase.saveDeliveryDate')}
      </button>
      {order.expected_on && <button type="button" className="link" disabled={busy} onClick={() => saveExpectedDate(null)}>
        {t('purchase.clearDeliveryDate')}
      </button>}
    </form>
    {order.expected_on && ['pending', 'partial'].includes(order.status) && <p className="small muted">
      {t('purchase.deliveryOnAgenda')}
    </p>}
    <ErrorNote error={lineError} t={t} />
    <div className="table-wrap">
      <table className="table purchase-lines">
        <thead><tr><th>{t('pantry.name')}</th><th>{t('purchase.ordered')}</th><th>{t('purchase.received')}</th><th>{t(order.source ? 'purchase.pendingAmount' : 'purchase.originalMissing')}</th></tr></thead>
        <tbody>{order.lines.map((entry) => <tr key={entry.line_id}
          ref={entry === arrivalLine ? arrival : null} tabIndex={entry === arrivalLine ? -1 : undefined}>
          <th scope="row">
            {entry.name}
            {entry.closed > 0 && <div className="muted">{t('purchase.lineClosed', { amount: shown(entry.closed, entry.unit) })}</div>}
            {(entry.pending > 0 || entry.closed > 0) && <div>
              <button type="button" className="link" disabled={busy} onClick={() => setLineClosed(entry)}>
                {t(entry.closed > 0 ? 'purchase.reopenLine' : 'purchase.closeLine')}
              </button>
            </div>}
          </th>
          <td>{shown(entry.quantity, entry.unit)}</td>
          <td>{shown(entry.received, entry.unit)}</td>
          <td>{shown(entry.missing, entry.unit)}</td>
        </tr>)}</tbody>
      </table>
    </div>
    <form className="form" onSubmit={receive} aria-labelledby="order-receive-title"
      ref={focusReceive ? receiveArrival : undefined} tabIndex={focusReceive ? -1 : undefined}>
      <h2 id="order-receive-title">{t('purchase.record')}</h2>
      <ErrorNote error={receiveError} t={t} />
      <details>
        <summary>{t('purchase.pasteDelivery')}</summary>
        <div className="form">
          <Field label={t('purchase.deliveryText')} hint={t('purchase.deliveryTextHint')}>
            <textarea rows="4" value={pastedDelivery} disabled={busy} onChange={(event) => {
              setPastedDelivery(event.target.value);
              setPasteResult(null);
            }} />
          </Field>
          <div className="actions">
            <button type="button" className="btn btn-small" onClick={fillFromText} disabled={busy || !pastedDelivery.trim()}>
              {t('purchase.fillFromText')}
            </button>
          </div>
          {pasteResult && <p className="small" role="status">
            {t(pasteResult.lines.length ? 'purchase.deliveryFilled' : 'purchase.deliveryNoMatches', { count: pasteResult.lines.length })}
            {pasteResult.skipped.length > 0 && ` ${t('purchase.deliverySkipped', { names: pasteResult.skipped.join(', ') })}`}
          </p>}
        </div>
      </details>
      {canFilterLines && <button type="button" className="btn btn-small" disabled={busy}
        onClick={() => setShowAllLines((value) => !value)}>
        {t(showAllLines ? 'purchase.showPendingLines' : 'purchase.showAllLines')}
      </button>}
      <div className="two">
        {visibleLines.map((line) => <Field key={line.line_id} label={`${line.name} (${line.unit})`}>
          <input type="number" min="0" step="any" placeholder="0" disabled={busy}
            value={amounts[line.line_id] ?? ''} onChange={(event) => changeAmounts({ ...amounts, [line.line_id]: event.target.value })} />
        </Field>)}
      </div>
      <Field label={t('purchase.receivedOn')} hint={t('purchase.receivedOnHint')}>
        <input type="date" value={receivedOn} disabled={busy}
          onChange={(event) => { setReceivedOn(event.target.value); requestId.current = null; }} />
      </Field>
      <Field label={t('purchase.deliveryPlace')} hint={place ? t('purchase.deliveryPlaceHint') : null}>
        <select value={place} disabled={busy} onChange={(event) => { setPlace(event.target.value); requestId.current = null; }}>
          <option value="">{t('purchase.usualPlace')}</option>
          {PLACES.map((location) => <option key={location} value={location}>{t(`pantry.${location}`)}</option>)}
        </select>
      </Field>
      <div className="actions">
        {hasPending && <button type="button" className="btn" disabled={busy}
          onClick={() => changeAmounts({ ...amounts, ...Object.fromEntries(order.lines.filter((line) => line.pending > 0).map((line) => [line.line_id, line.pending])) })}>
          {t('purchase.fillPending')}
        </button>}
        <button type="submit" className="btn btn-primary" disabled={busy || quantities.length === 0}>
          {busy ? t('loading') : t('purchase.record')}
        </button>
      </div>
    </form>
    {!order.source && <PurchaseRemainder order={order} />}
    <PurchaseTicketLink order={order} onUpdate={onUpdate} />
    {focusedReceipt && !selectedReceipt && <p className="small muted" role="status">{t('purchase.receiptMissing')}</p>}
    {deliveries.length > 0 && <section>
      <h2>{t('purchase.deliveries')}</h2>
      <ErrorNote error={archiveReceiptError} t={t} />
      <ul className="rows">
        {deliveries.map((delivery) => <li key={delivery.reference.locator}
          ref={delivery === selectedReceipt ? receiptArrival : undefined} tabIndex={delivery === selectedReceipt ? -1 : undefined}>
          <div>
            <b>{deliveryLabel(delivery)}</b>
            <div className="meta">
              {delivery.lines.map((entry, index) => <FamilySourceLink key={`${entry.line_id}:${index}`} uri={familyReferenceHref(entry.item)}>
                {entry.name} · {shown(entry.quantity, entry.unit)}
              </FamilySourceLink>)}
            </div>
            <div className="meta">
              {delivery.shipment && <FamilySourceLink uri={familyReferenceHref(delivery.shipment)}>{t('purchase.openShipment')}</FamilySourceLink>}
              {delivery.result && <FamilySourceLink uri={familyReferenceHref(delivery.result)}>
                {t(delivery.place ? `pantry.${delivery.place}` : 'purchase.openReceipt')}
              </FamilySourceLink>}
              <button type="button" className="link" onClick={() => copyReceipt(delivery)}>{t('purchase.copyReceipt')}</button>
              {order.payment.unassigned_lines > 0 && <button type="button" className="link" onClick={() => {
                setOpenPaymentOnArrival(false);
                setReceiptEvidence(delivery);
              }}>{t('purchase.useReceiptEvidence')}</button>}
              {delivery.archive_uri
                ? <FamilySourceLink uri={delivery.archive_uri}>{t('purchase.openReceiptArchive')}</FamilySourceLink>
                : <button type="button" className="link" onClick={() => archiveReceipt(delivery)} disabled={Boolean(archivingReceipt)}>
                  {t(archivingReceipt === delivery.reference.locator ? 'loading' : 'purchase.archiveReceipt')}
                </button>}
            </div>
          </div>
        </li>)}
      </ul>
    </section>}
    </section>
    <PurchaseFamilyActions key={receiptEvidence?.reference.locator ?? order.id} order={order} onUpdate={onUpdate}
      startReconciliation={openPaymentOnArrival} receiptEvidence={receiptEvidence} onCloseReceiptPayment={() => setReceiptEvidence(null)} />
  </div>;
}
