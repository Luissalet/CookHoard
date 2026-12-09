import React, { useState } from 'react';
import { call } from '../api.js';
import { useApp } from '../App.jsx';
import { FamilySourceLink, familyReferenceHref, useFamilyArrival } from '../family.js';
import { useCopilotRefresh } from '../copilot-hooks.js';
import { fmtDate, fmtQty } from '../format.js';
import { useAsync } from '../hooks.js';
import { Empty, ErrorNote, Field, Icon, PageHeader, Spinner } from '../components/ui.jsx';
import PurchaseFamilyActions from '../components/PurchaseFamilyActions.jsx';
import PurchaseTicketLink from '../components/PurchaseTicketLink.jsx';
import PurchaseRemainder from '../components/PurchaseRemainder.jsx';

export default function MenuPurchases({ id, focusedLine }) {
  const { go, lang, route, t, toast } = useApp();
  const [archiving, setArchiving] = useState(false);
  const [archiveError, setArchiveError] = useState(null);
  const data = useAsync(() => id ? call('menu_purchase_get', { purchase_id: id }) : call('menu_purchase_list'), [id]);
  useCopilotRefresh(data.reload);
  const order = data.data?.purchase;
  const orders = data.data?.purchases ?? [];
  const weekLabel = (week) => t('menu.week', { date: fmtDate(week, lang) });
  const arrival = useFamilyArrival(route.fromFamily && Boolean(id) && !focusedLine, order && weekLabel(order.week), (title) => toast(t('family.arrived', { title })));
  const archiveIsCurrent = order?.archive && order.archive.revision === order.revision;

  async function archive() {
    setArchiving(true);
    setArchiveError(null);
    try {
      const result = await call('menu_purchase_archive_document', { purchase_id: id });
      if (result.status !== 'filed') throw new Error(t('purchase.archiveUnavailable'));
      await data.reload();
      toast(t('purchase.archiveSaved'));
    } catch (problem) {
      setArchiveError(problem);
    } finally {
      setArchiving(false);
    }
  }

  return <>
    <button className="link back" onClick={() => id ? go('shopping', 'orders') : go('shopping')}>
      <Icon name="left" size={16} />{t(id ? 'purchase.orders' : 'shopping')}
    </button>
    <PageHeader title={t(id ? 'purchase.title' : 'purchase.orders')} sub={order ? weekLabel(order.week) : ''} arrivalRef={arrival}>
      {order && <button className="btn" onClick={() => go('menu', 'date', order.menu_date)}>{t('purchase.openMenu')}</button>}
      {id && <button className="btn" onClick={data.reload} disabled={data.loading}>{t('purchase.refresh')}</button>}
      {order && !archiveIsCurrent && <button className="btn" onClick={archive} disabled={archiving}>
        <Icon name="receipt" size={16} />{t(archiving ? 'loading' : order.archive ? 'purchase.archiveUpdate' : 'purchase.archive')}
      </button>}
    </PageHeader>
    {order?.archive && <p className="small">
      <FamilySourceLink key={order.archive.uri} uri={order.archive.uri}>{t('purchase.archiveOpen')}</FamilySourceLink>
      {!archiveIsCurrent && <span className="muted"> · {t('purchase.archiveEarlier')}</span>}
    </p>}
    <ErrorNote error={archiveError} onRetry={archive} t={t} />
    <ErrorNote error={data.error} onRetry={data.reload} t={t} />
    {!data.data && data.loading && <Spinner label={t('loading')} />}
    {order && <MenuPurchaseDetail key={order.id} order={order} focusedLine={focusedLine} onUpdate={(purchase) => data.setData({ purchase })} />}
    {!id && data.data && (orders.length ? <ul className="rows card">
      {orders.map((order) => <li key={order.id}>
        <button className="link" onClick={() => go('shopping', 'orders', order.id)}>
          {weekLabel(order.week)} · {order.days.map((day) => t(`day.${day}`)).join(', ')}
        </button>
        <span className="muted small">{order.lines.map((line) => line.name).join(', ')}</span>
      </li>)}
    </ul> : <Empty icon="shopping">{t('purchase.empty')}</Empty>)}
  </>;
}

function MenuPurchaseDetail({ order, onUpdate, focusedLine }) {
  const { lang, t, toast, refreshCounts } = useApp();
  const [lineId, setLineId] = useState('');
  const [quantity, setQuantity] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const shown = (amount, unit) => amount === null ? t('menu.status.check_stock') : `${fmtQty(amount, lang)} ${unit}`;
  const line = order.lines.find((entry) => entry.line_id === lineId) ?? order.lines.find((entry) => entry.pending > 0) ?? order.lines[0];
  const arrivalLine = order.lines.find((entry) => entry.line_id === focusedLine);
  const arrival = useFamilyArrival(Boolean(arrivalLine), arrivalLine?.name, (title) => toast(t('family.arrived', { title })));

  async function receive(event) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { purchase } = await call('menu_purchase_receive', { purchase_id: order.id, line_id: line.line_id, quantity: Number(quantity) });
      onUpdate(purchase);
      setQuantity('');
      refreshCounts();
      toast(t('purchase.receivedOk'));
    } catch (problem) {
      setError(problem.code === 'purchase_unit' ? new Error(t('purchase.unitError')) : problem);
    } finally {
      setBusy(false);
    }
  }

  async function setLineClosed(entry) {
    setBusy(true);
    setError(null);
    try {
      const { purchase } = await call('menu_purchase_set_line_closed', {
        purchase_id: order.id, line_id: entry.line_id, closed: entry.closed === 0,
      });
      onUpdate(purchase);
      refreshCounts();
    } catch (problem) {
      setError(problem);
    } finally {
      setBusy(false);
    }
  }

  return <div className="stack">
    <section className="card">
    <ErrorNote error={error} t={t} />
    <div className="table-wrap">
      <table className="table purchase-lines">
        <thead><tr><th>{t('pantry.name')}</th><th>{t('purchase.ordered')}</th><th>{t('purchase.received')}</th><th>{t('purchase.originalMissing')}</th></tr></thead>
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
    <PurchaseRemainder order={order} />
    <PurchaseTicketLink order={order} onUpdate={onUpdate} />
    {order.deliveries.length > 0 && <div>
      <h2>{t('purchase.deliveries')}</h2>
      <ul className="rows">
        {order.deliveries.map((delivery) => <li key={delivery.request_id}>
          <span>{fmtDate(delivery.received_at, lang)}</span>
          <FamilySourceLink uri={familyReferenceHref(delivery.shipment)}>{t('purchase.openShipment')}</FamilySourceLink>
          <FamilySourceLink uri={familyReferenceHref(delivery.result)}>{t('purchase.openReceipt')}</FamilySourceLink>
        </li>)}
      </ul>
    </div>}
    <form className="form" onSubmit={receive}>
      <div className="two">
        <Field label={t('pantry.name')}>
          <select value={line?.line_id ?? ''} onChange={(event) => { setLineId(event.target.value); setQuantity(''); }}>
            {order.lines.map((entry) => <option key={entry.line_id} value={entry.line_id}>{entry.name}</option>)}
          </select>
        </Field>
        <Field label={`${t('purchase.quantity')} (${line?.unit ?? ''})`}>
          <input type="number" step="any" value={quantity} onChange={(event) => setQuantity(event.target.value)} />
        </Field>
      </div>
      <div className="actions"><button type="submit" className="btn btn-primary" disabled={busy || !line || !quantity}>
        {busy ? t('loading') : t('purchase.record')}
      </button></div>
    </form>
    </section>
    <PurchaseFamilyActions order={order} onUpdate={onUpdate} />
  </div>;
}
