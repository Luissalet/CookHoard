import React, { useState } from 'react';
import { addQuantities } from '@cookhoard/core';
import { call } from '../api.js';
import { useApp } from '../App.jsx';
import { FamilySourceLink, familyReferenceHref } from '../family.js';
import { ErrorNote, Field, Modal } from './ui.jsx';
import { fmtDate, fmtMoney } from '../format.js';
import PurchasePackageFields, { draftPackage } from './PurchasePackageFields.jsx';

const blankRef = { uri: '', revision: '' };
const defaultCurrency = 'EUR';
const currencyFormat = (currency, lang) => new Intl.NumberFormat(lang, { style: 'currency', currency });
const powerOfCurrency = (currency) => 10 ** currencyFormat(currency, 'en').resolvedOptions().maximumFractionDigits;

function MovementPicker({ initialQuery, currency, selected, onSelect, lang, t }) {
  const [query, setQuery] = useState(initialQuery);
  const [movements, setMovements] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  async function search() {
    setLoading(true);
    setError(null);
    setMovements(null);
    try {
      const result = await call('menu_purchase_movement_candidates', { query, currency });
      setMovements(result.movements);
    } catch (problem) {
      setError(problem.code === 'purchase_movements_unavailable' ? new Error(t('purchase.movementError')) : problem);
    } finally {
      setLoading(false);
    }
  }

  return <div className="form">
    <Field label={t('purchase.movementQuery')}>
      <input type="search" value={query} disabled={loading} onChange={(event) => {
        setQuery(event.target.value);
        setMovements(null);
        setError(null);
      }} onKeyDown={(event) => {
        if (event.key !== 'Enter') return;
        event.preventDefault();
        if (!loading) search();
      }} />
    </Field>
    <div className="actions">
      <button type="button" className="btn btn-small" onClick={search} disabled={loading}>
        {t(loading ? 'loading' : 'purchase.findMovement')}
      </button>
    </div>
    <ErrorNote error={error} t={t} />
    {movements && (movements.length ? <Field label={t('purchase.movementResults')}>
      <select value={movements.some(({ reference }) => reference.uri === selected) ? selected : ''}
        onChange={(event) => onSelect(movements.find(({ reference }) => reference.uri === event.target.value))}>
        <option value="">{t('purchase.chooseMovement')}</option>
        {movements.map(({ reference, date, label, account, amount_minor }) => <option key={reference.uri} value={reference.uri}>
          {[label, fmtDate(date, lang), currencyFormat(currency, lang).format(amount_minor / powerOfCurrency(currency)),
            account !== label ? account : null].filter(Boolean).join(' · ')}
        </option>)}
      </select>
    </Field> : <p className="small muted" role="status">{t('purchase.movementEmpty', { currency })}</p>)}
    {selected && <FamilySourceLink uri={selected}>{t('purchase.openMovement')}</FamilySourceLink>}
  </div>;
}

function ReferenceFields({ title, value, onChange, t, optional = false }) {
  return <fieldset className="form">
    <legend>{title}</legend>
    <div className="two">
      <Field label={t('purchase.uri')}><input required={!optional || Boolean(value.revision)} value={value.uri} onChange={(event) => onChange({ ...value, uri: event.target.value })} /></Field>
      <Field label={t('purchase.revision')}><input required={!optional || Boolean(value.uri)} value={value.revision} onChange={(event) => onChange({ ...value, revision: event.target.value })} /></Field>
    </div>
  </fieldset>;
}

function ProjectPicker({ value, onChange, t }) {
  const [query, setQuery] = useState('');
  const [projects, setProjects] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  async function search() {
    setLoading(true);
    setError(null);
    setProjects(null);
    try {
      const result = await call('menu_purchase_project_candidates', { query });
      setProjects(result.projects);
    } catch (problem) {
      setError(problem.code === 'purchase_projects_unavailable' ? new Error(t('purchase.projectError')) : problem);
    } finally {
      setLoading(false);
    }
  }

  return <div className="form">
    <Field label={t('purchase.projectQuery')}>
      <input type="search" value={query} disabled={loading} onChange={(event) => {
        setQuery(event.target.value);
        setProjects(null);
        setError(null);
      }} onKeyDown={(event) => {
        if (event.key !== 'Enter') return;
        event.preventDefault();
        if (!loading) search();
      }} />
    </Field>
    <div className="actions">
      <button type="button" className="btn btn-small" onClick={search} disabled={loading}>
        {t(loading ? 'loading' : 'purchase.findProject')}
      </button>
    </div>
    <ErrorNote error={error} t={t} />
    {projects && (projects.length ? <Field label={t('purchase.projectResults')}>
      <select value={projects.some(({ reference }) => reference.uri === value.uri) ? value.uri : ''}
        onChange={(event) => {
          const picked = projects.find(({ reference }) => reference.uri === event.target.value);
          onChange(picked ? { ...picked.reference, scope: picked.scope } : blankRef);
        }}>
        <option value="">{t('purchase.chooseProject')}</option>
        {projects.map(({ name, reference }) => <option key={reference.uri} value={reference.uri}>{name}</option>)}
      </select>
    </Field> : <p className="small muted" role="status">{t('purchase.projectEmpty')}</p>)}
    <ReferenceFields title={t('purchase.project')} value={value}
      onChange={({ uri, revision }) => onChange({ uri, revision, scope: uri.trim() === value.uri.trim() ? value.scope : undefined })} t={t} />
  </div>;
}

function enteredRef(value) {
  const [uri, locator] = value.uri.trim().split('#', 2);
  return { uri, revision: value.revision.trim(), ...(locator ? { locator: decodeURIComponent(locator) } : {}) };
}

function suggestedPayments(lines, currency) {
  return Object.fromEntries(lines.flatMap((line) => {
    const hint = line.ticket_payment;
    return hint && hint.currency === currency
      ? [[line.line_id, { received: hint.quantity, amount: String(hint.paid_minor / powerOfCurrency(hint.currency)) }]] : [];
  }));
}

function receiptPayments(receipt, payable) {
  const suggested = {};
  for (const delivered of receipt.lines) {
    const line = payable.find(({ line_id }) => line_id === delivered.line_id);
    if (!line) continue;
    const before = suggested[line.line_id]?.received ?? 0;
    const quantity = addQuantities({ quantity: before, unit: line.unit }, delivered)?.quantity;
    if (quantity != null) suggested[line.line_id] = { received: Math.min(quantity, line.outstanding_payment_qty) };
  }
  return suggested;
}

export default function PurchaseFamilyActions({ order, onUpdate, startReconciliation, receiptEvidence, onCloseReceiptPayment }) {
  const { lang, t } = useApp();
  const payable = order.lines.filter((line) => line.outstanding_payment_qty > 0);
  const linkedTickets = order.tickets.filter((ticket) => ticket.reference);
  const openOnArrival = (startReconciliation || receiptEvidence) && payable.length > 0;
  const [dialog, setDialog] = useState(openOnArrival ? 'reconcile' : null);
  const [project, setProject] = useState(order.project
    ? { uri: familyReferenceHref(order.project), revision: order.project.revision, scope: order.project_scope }
    : blankRef);
  const [currency, setCurrency] = useState(defaultCurrency);
  const [reference, setReference] = useState(null);
  const [packages, setPackages] = useState(() => (order.handoffs.findLast(({ operation }) => operation === 'track_purchase_lines')?.packages ?? []).map(draftPackage));
  const trackingReference = reference ?? order.merchant.reference;
  const [movement, setMovement] = useState(blankRef);
  const [document, setDocument] = useState(receiptEvidence
    ? { uri: familyReferenceHref(receiptEvidence.reference), revision: receiptEvidence.reference.revision }
    : blankRef);
  const [ticketId, setTicketId] = useState(openOnArrival && !receiptEvidence && linkedTickets.length === 1 ? linkedTickets[0].ticket_id : '');
  const [payments, setPayments] = useState(() => {
    if (!openOnArrival) return {};
    return receiptEvidence ? receiptPayments(receiptEvidence, payable) : suggestedPayments(payable, defaultCurrency);
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const selectedTicket = linkedTickets.find((ticket) => ticket.ticket_id === ticketId);
  const tracking = dialog === 'track';
  const currencyCode = currency.trim().toUpperCase();
  const heading = t(tracking ? 'purchase.track' : 'purchase.reconcile');
  const scale = /^[A-Z]{3}$/.test(currencyCode) ? powerOfCurrency(currencyCode) : null;
  const lines = dialog === 'reconcile' && scale ? payable.flatMap((line) => {
    const payment = payments[line.line_id];
    if (!payment?.amount?.trim()) return [];
    return [{ line_id: line.line_id, received: Number(payment.received ?? line.outstanding_payment_qty),
      paid_minor: Math.round(Number(payment.amount) * scale) }];
  }) : [];
  const validPayments = lines.every(({ paid_minor, received }) => paid_minor > 0 && received > 0);
  const totalMinor = lines.reduce((total, { paid_minor }) => total + paid_minor, 0);
  const difference = movement.amount_minor == null ? null : movement.amount_minor - totalMinor;
  const draftMoney = (minor) => currencyFormat(currencyCode, lang).format(minor / scale);

  function refusal({ code, detail }) {
    const key = `purchase.refused.${code}`;
    const text = t(key);
    return text === key ? detail || t('purchase.refused') : text;
  }

  function closeDialog() {
    setDialog(null);
    if (receiptEvidence) onCloseReceiptPayment();
  }

  async function send(tool, args) {
    setBusy(true);
    setError(null);
    try {
      const { purchase, delivery } = await call(tool, { purchase_id: order.id, ...args });
      onUpdate(purchase);
      if (delivery?.status === 'failed' && !delivery.retryable) {
        setError(new Error(refusal(delivery)));
        return;
      }
      if (tool === 'menu_purchase_track') setReference(null);
      closeDialog();
    } catch (problem) {
      setError(problem.code === 'purchase_paid_quantity' ? new Error(t('purchase.paidQuantityError')) : problem);
    } finally {
      setBusy(false);
    }
  }

  function submit(event) {
    event.preventDefault();
    try {
      const input = { project: enteredRef(project), scope: project.scope, currency: currencyCode };
      if (tracking) {
        const allocations = packages.filter(({ tracking_number }) => tracking_number.trim()).map((parcel) => ({
          tracking_number: parcel.tracking_number,
          label: parcel.label || undefined,
          carrier: parcel.carrier || undefined,
          lines: order.lines.flatMap(({ line_id }) => {
            const quantity = Number(parcel.quantities[line_id]);
            return quantity > 0 ? [{ line_id, quantity }] : [];
          }),
        }));
        send('menu_purchase_track', { ...input, order_ref: trackingReference, packages: allocations.length ? allocations : undefined });
        return;
      }
      if (!scale) {
        setError(new Error(t('purchase.checkReferences')));
        return;
      }
      if (!lines.length || !validPayments) {
        setError(new Error(t('purchase.paymentRequired')));
        return;
      }
      send('menu_purchase_reconcile', { ...input, movement: enteredRef(movement), lines,
        ...(document.uri.trim() ? { document: enteredRef(document) } : selectedTicket ? { ticket_id: selectedTicket.ticket_id } : {}) });
    } catch {
      setError(new Error(t('purchase.checkReferences')));
    }
  }

  function open(mode) {
    setError(null);
    setPayments(mode === 'reconcile' ? suggestedPayments(payable, currencyCode) : {});
    if (mode === 'reconcile') setTicketId(linkedTickets.length === 1 && !document.uri.trim() ? linkedTickets[0].ticket_id : '');
    setDialog(mode);
  }

  function updatePayment(lineId, field, value) {
    setPayments((current) => ({ ...current, [lineId]: { ...current[lineId], [field]: value } }));
  }

  return <section className="card">
    <h2>{t('purchase.family')}</h2>
    <div className="actions">
      <button className="btn" onClick={() => open('track')} disabled={busy}>{t('purchase.track')}</button>
      <button className="btn" onClick={() => open('reconcile')} disabled={busy || !payable.length}>{t('purchase.reconcile')}</button>
    </div>
    {!payable.length && !order.handoffs.some(({ operation }) => operation === 'reconcile_purchase') && <p className="small muted">{t('purchase.paymentEmpty')}</p>}
    {order.project?.uri.startsWith('hoard://') && <p className="small">
      <FamilySourceLink uri={familyReferenceHref(order.project)}>{t('purchase.openProject')}</FamilySourceLink>
    </p>}
    {!dialog && <ErrorNote error={error} t={t} />}
    {order.handoffs.length > 0 && <ul className="rows">
      {order.handoffs.map((action) => {
        const payment = action.operation === 'reconcile_purchase';
        const matched = action.details?.matched_minor;
        const remaining = action.details?.remaining_minor;
        const money = (minor) => currencyFormat(action.currency, lang).format(minor / powerOfCurrency(action.currency));
        return <li key={action.request_id}>
          <div>
            <span>{t(payment ? 'purchase.reconcile' : 'purchase.track')} · {t(`purchase.action.${action.status}`)}</span>
            {action.document && <p className="small">
              <FamilySourceLink uri={familyReferenceHref(action.document)}>{t('purchase.sentReceipt')}</FamilySourceLink>
            </p>}
            {payment && Number.isFinite(matched) && Number.isFinite(remaining) && <p className="small muted">
              {t('purchase.paymentTotals', { matched: money(matched), remaining: money(remaining) })}
            </p>}
            {action.status === 'failed' && <p className="small muted">{action.retryable ? action.detail || t('purchase.noAnswer') : refusal(action)}</p>}
          </div>
          {action.result && <FamilySourceLink uri={familyReferenceHref(action.result)}>{t(payment ? 'purchase.openMovement' : 'purchase.openShipment')}</FamilySourceLink>}
          {(action.status === 'pending' || action.retryable) && <button className="btn btn-small" disabled={busy}
            onClick={() => send('menu_purchase_retry', { request_id: action.request_id })}>{t('retry')}</button>}
        </li>;
      })}
    </ul>}
    {order.outside_payments?.length > 0 && <ul className="rows" aria-label={t('purchase.paidElsewhere')}>
      {order.outside_payments.map((row) => <li key={row.request_id}>
        <div>
          <span>{t('purchase.paidElsewhere')} · {currencyFormat(row.currency, lang).format(row.paid_minor / powerOfCurrency(row.currency))}</span>
          <p className="small"><FamilySourceLink uri={familyReferenceHref(row.origin)}>{t('purchase.paidOrigin')}</FamilySourceLink></p>
        </div>
        <FamilySourceLink uri={row.movement}>{t('purchase.openMovement')}</FamilySourceLink>
      </li>)}
    </ul>}
    {dialog && <Modal title={heading} onClose={closeDialog} closeLabel={t('close')}>
      <form className="form" onSubmit={submit}>
        <div className="two">
          {tracking && <Field label={t('purchase.orderRef')}><input required value={trackingReference} onChange={(event) => setReference(event.target.value)} /></Field>}
          <Field label={t('purchase.currency')}><input required value={currency} onChange={(event) => {
            setCurrency(event.target.value);
            if (event.target.value.trim().toUpperCase() !== currencyCode) {
              if (!tracking) setPayments({});
              if (movement.amount_minor != null) setMovement(blankRef);
            }
          }} /></Field>
        </div>
        {tracking && <PurchasePackageFields orderLines={order.lines} packages={packages} onChange={setPackages} />}
        {!tracking && <>
          <MovementPicker key={currencyCode} initialQuery={order.merchant.name} currency={currencyCode}
            selected={movement.amount_minor != null ? movement.uri : ''}
            onSelect={(candidate) => setMovement(candidate ? {
              uri: familyReferenceHref(candidate.reference), revision: candidate.reference.revision, amount_minor: candidate.amount_minor,
            } : blankRef)} lang={lang} t={t} />
          <ReferenceFields title={t('purchase.movement')} value={movement}
            onChange={({ uri, revision }) => setMovement({ uri, revision })} t={t} />
        </>}
        {!tracking && payable.map((line) => <fieldset className="form" key={line.line_id}>
          <legend>{line.name}</legend>
          <div className="two">
            <Field label={`${t('purchase.paidQuantity')} (${line.unit})`}><input type="number" step="any"
              value={payments[line.line_id]?.received ?? line.outstanding_payment_qty}
              onChange={(event) => updatePayment(line.line_id, 'received', event.target.value)} /></Field>
            <Field label={t('purchase.paidAmount')}><input type="number" step="any"
              value={payments[line.line_id]?.amount ?? ''} onChange={(event) => updatePayment(line.line_id, 'amount', event.target.value)} /></Field>
          </div>
        </fieldset>)}
        <ProjectPicker value={project} onChange={setProject} t={t} />
        {!tracking && linkedTickets.length > 0 && <Field label={t('purchase.linkedReceipt')}>
          <select value={ticketId} onChange={(event) => {
            const id = event.target.value;
            setTicketId(id);
            if (id) setDocument(blankRef);
          }}>
            <option value="">{t('purchase.noLinkedReceipt')}</option>
            {linkedTickets.map((ticket) => <option key={ticket.ticket_id} value={ticket.ticket_id}>
              {[ticket.store, fmtDate(ticket.date, lang), fmtMoney(ticket.total, lang)].filter(Boolean).join(' · ') || t('purchase.openTicket')}
            </option>)}
          </select>
        </Field>}
        {!tracking && <details open={document.uri ? true : undefined}>
          <summary>{t('purchase.document')}</summary>
          <ReferenceFields title={t('purchase.document')} value={document} onChange={(value) => {
            setDocument(value);
            if (value.uri.trim()) setTicketId('');
          }} t={t} optional />
        </details>}
        {!tracking && scale && validPayments && <div className="note" role="status">
          <div>
            <b>{t('purchase.draftTotal', { amount: draftMoney(totalMinor) })}</b>
            {difference != null && <div className="small muted">
              {t(difference === 0 ? 'purchase.draftMatch' : difference < 0 ? 'purchase.draftAbove' : 'purchase.draftBelow',
                { amount: draftMoney(Math.abs(difference)) })}
            </div>}
          </div>
        </div>}
        <ErrorNote error={error} t={t} />
        <div className="actions end"><button className="btn btn-primary" disabled={busy}>{busy ? t('loading') : t('purchase.send')}</button></div>
      </form>
    </Modal>}
  </section>;
}
