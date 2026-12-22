import React, { useState } from 'react';
import { call } from '../api.js';
import { useApp } from '../App.jsx';
import { FamilySourceLink } from '../family.js';
import { fmtDate, fmtMoney } from '../format.js';
import { useAsync } from '../hooks.js';
import { ErrorNote, Field, Spinner } from './ui.jsx';

export default function PurchaseTicketLink({ order, onUpdate }) {
  const { t, lang, toast } = useApp();
  const [open, setOpen] = useState(false);
  const [ticketId, setTicketId] = useState('');
  const [alreadyReceived, setAlreadyReceived] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const candidates = useAsync(() => open ? call('menu_purchase_ticket_candidates', { purchase_id: order.id }) : null, [open, order.id]);
  const tickets = candidates.data?.tickets ?? [];
  const ticket = tickets.find((entry) => entry.id === ticketId) ?? tickets[0];
  const label = (entry) => [entry.store, fmtDate(entry.date, lang), fmtMoney(entry.total, lang)].filter(Boolean).join(' · ');

  async function link(event) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { purchase, linked_lines } = await call('menu_purchase_link_ticket', {
        purchase_id: order.id, ticket_id: ticket.id, already_received: alreadyReceived,
      });
      onUpdate(purchase);
      setOpen(false);
      setTicketId('');
      setAlreadyReceived(false);
      toast(t(linked_lines ? 'purchase.ticketLinked' : 'purchase.ticketNoNew'));
    } catch (problem) {
      setError(problem);
    } finally {
      setBusy(false);
    }
  }

  return <section>
    <h2>{t('purchase.tickets')}</h2>
    {order.tickets.length > 0 && <ul className="rows">
      {order.tickets.map((entry) => <li key={entry.ticket_id}>
        <span>{label(entry)}</span>
        <FamilySourceLink uri={entry.uri}>{t('purchase.openTicket')}</FamilySourceLink>
      </li>)}
    </ul>}
    <button className="btn btn-small" onClick={() => { setOpen(!open); setError(null); }}
      aria-expanded={open}>
      {t('purchase.linkTicket')}
    </button>
    {open && <form className="form" onSubmit={link}>
      {candidates.loading && <Spinner label={t('loading')} />}
      <ErrorNote error={candidates.error} onRetry={candidates.reload} t={t} />
      <ErrorNote error={error} t={t} />
      {!candidates.loading && !candidates.error && (tickets.length ? <>
        <Field label={t('purchase.chooseTicket')}>
          <select value={ticket?.id ?? ''} onChange={(event) => setTicketId(event.target.value)}>
            {tickets.map((entry) => <option key={entry.id} value={entry.id}>{label(entry)}</option>)}
          </select>
        </Field>
        {order.lines.some((line) => line.received > 0) && <label className="check">
          <input type="checkbox" checked={alreadyReceived} onChange={(event) => setAlreadyReceived(event.target.checked)} />
          {t('purchase.ticketAlreadyReceived')}
        </label>}
        <div className="actions"><button type="submit" className="btn btn-primary" disabled={busy || !ticket}>{t('purchase.applyTicket')}</button></div>
      </> : <p className="small muted">{t('purchase.ticketEmpty')}</p>)}
    </form>}
  </section>;
}
