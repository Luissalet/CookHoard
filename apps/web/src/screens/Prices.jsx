import React, { useState } from 'react';
import { call } from '../api.js';
import { useApp } from '../App.jsx';
import { useAsync } from '../hooks.js';
import { Badge, Empty, ErrorNote, Field, Icon, Modal, PageHeader, Spinner } from '../components/ui.jsx';
import { fmtDate, fmtMoney, fmtPrice, fmtQty } from '../format.js';
import { FamilySourceLink, useFamilyArrival } from '../family.js';
import { useCopilotContext, useCopilotRefresh } from '../copilot-hooks.js';
import PriceWatch from '../components/PriceWatch.jsx';

function Spark({ history, label }) {
  const points = history.slice().reverse();
  if (points.length < 2) return null;
  const values = points.map((p) => p.unit_price);
  const lo = Math.min(...values); const hi = Math.max(...values);
  const w = 220; const h = 48;
  const path = points.map((p, i) => `${i ? 'L' : 'M'}${(i / (points.length - 1)) * w},${h - 4 - ((p.unit_price - lo) / (hi - lo || 1)) * (h - 8)}`).join(' ');
  return <svg viewBox={`0 0 ${w} ${h}`} width={w} height={h} className="spark" role="img" aria-label={label}><path d={path} fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" /></svg>;
}

export default function Prices() {
  const { route } = useApp();
  return route.params[0] === 'ticket' && route.params[1] ? <TicketDetail key={route.params[1]} id={route.params[1]} /> : <PriceBook />;
}

function PriceBook() {
  const { t, lang, toast, route, go } = useApp();
  const [priceId] = route.params;
  const [query, setQuery] = useState('');
  const [adding, setAdding] = useState(false);
  const book = useAsync(() => call('price_book', { query: priceId ? '' : query }), [query, priceId]);
  const spending = useAsync(() => call('food_spending', {}), []);
  const tickets = useAsync(() => call('tickets_list', { limit: 20 }), []);
  const rows = book.data?.items ?? [];
  const open = rows.find((row) => row.ingredientId === priceId);
  const s = spending.data;
  useCopilotRefresh(() => { book.reload(); spending.reload(); tickets.reload(); });
  useCopilotContext(() => ({ view: { ...(query ? { query } : {}), ...(open ? { price_open: open.ingredientId } : {}) } }));

  return (
    <>
      <PageHeader title={t('prices')}>
        <button className="btn btn-primary" onClick={() => setAdding(true)}><Icon name="plus" size={16} />{t('prices.add')}</button>
      </PageHeader>

      <section className="card">
        <h2><Icon name="prices" /> {t('prices.spending')}</h2>
        {!s && spending.loading ? <Spinner label={t('loading')} /> : null}
        <ErrorNote error={spending.error} onRetry={spending.reload} t={t} />
        {s ? (
          <div className="stats">
            <div><small className="muted">{t('prices.week')}</small><b>{fmtMoney(s.week.spent, lang)}</b>{s.week.budget ? <small className="muted">{t('today.of')} {fmtMoney(s.week.budget, lang)}</small> : null}</div>
            <div><small className="muted">{t('prices.month')}</small><b>{fmtMoney(s.tickets.total, lang)}</b><small className="muted">{s.tickets.count} {t('prices.tickets').toLowerCase()}</small></div>
            {s.ledger.available ? <div><small className="muted">{t('today.ledger.food')}</small><b>{fmtMoney(s.ledger.spent, lang)}</b></div> : null}
          </div>
        ) : null}
        {s && s.week.budget ? <div className="bar"><i style={{ width: `${Math.min(100, (s.week.spent / s.week.budget) * 100)}%` }} className={s.week.spent > s.week.budget ? 'over' : ''} /></div> : null}
        {s && !s.ledger.available ? <p className="small muted">{t('prices.ledgerOff')}</p> : null}
        {s?.tickets.by_store.length ? <div className="chips">{s.tickets.by_store.map((b) => <Badge key={b.store} tone="neutral">{b.store}: {fmtMoney(b.total, lang)}</Badge>)}</div> : null}
      </section>

      <section className="card">
        <div className="section-head"><h2>{t('prices.book')}</h2><div className="search"><Icon name="search" size={18} /><input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('search')} aria-label={t('search')} /></div></div>
        <ErrorNote error={book.error} onRetry={book.reload} t={t} />
        {book.data && rows.length === 0 ? <Empty icon="prices">{t('prices.empty')}</Empty> : null}
        {rows.length ? (
          <div className="table-wrap">
            <table className="table prices">
              <thead><tr><th>{t('recipe.ingredients')}</th><th>{t('prices.last')}</th><th>{t('prices.median')}</th><th>{t('prices.cheapest')}</th><th>{t('prices.count')}</th></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.ingredientId} onClick={() => go('prices', r.ingredientId)} tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter') go('prices', r.ingredientId); }}>
                    <td><b>{r.name}</b></td>
                    <td>{fmtPrice(r.last.unit_price, r.price_unit, lang)}<small className="muted"> {r.last.store} · {fmtDate(r.last.date, lang)}</small></td>
                    <td>{r.median90 !== null ? fmtPrice(r.median90, r.price_unit, lang) : '—'}</td>
                    <td>{r.cheapest ? <>{fmtPrice(r.cheapest.unit_price, r.price_unit, lang)}<small className="muted"> {r.cheapest.store}</small></> : '—'}</td>
                    <td>{r.count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </section>

      <section className="card">
        <h2><Icon name="receipt" /> {t('prices.tickets')}</h2>
        {tickets.data && tickets.data.count === 0 ? <p className="muted">{t('prices.noTickets')}</p> : null}
        <ul className="rows">
          {(tickets.data?.tickets ?? []).map((tk) => <li key={tk.id}><span><button className="link" onClick={() => go('prices', 'ticket', tk.id)}>{tk.store ?? t('ticket.result')}</button> <small className="muted">{fmtDate(tk.date, lang)}</small></span><span>{fmtMoney(tk.total, lang)}</span></li>)}
        </ul>
      </section>

      <PriceWatch />
      {priceId && book.data && !book.loading && !open && !book.error ? <Empty>{t('family.missing')} <button className="link" onClick={() => go('prices')}>{t('family.back')}</button></Empty> : null}
      {open ? <PriceHistory key={priceId} entry={open} onClose={() => go('prices')} /> : null}
      {adding ? <AddPrice onClose={() => setAdding(false)} onSaved={() => { setAdding(false); book.reload(); toast(t('settings.saved')); }} /> : null}
    </>
  );
}

function TicketDetail({ id }) {
  const { t, lang, go, route, toast } = useApp();
  const data = useAsync(() => call('tickets_list', { ticket_id: id }), [id]);
  const ticket = data.data?.ticket;
  const title = ticket?.store ?? t('ticket.result');
  const arrival = useFamilyArrival(route.fromFamily && Boolean(ticket), title, (name) => toast(t('family.arrived', { title: name })));
  return <>
    <button className="link back" onClick={() => go('prices')}><Icon name="left" size={16} />{t('prices')}</button>
    <PageHeader title={title} sub={ticket ? `${fmtDate(ticket.date, lang)} · ${fmtMoney(ticket.total, lang)}` : ''} arrivalRef={arrival} />
    <ErrorNote error={data.error} onRetry={data.reload} t={t} />
    {data.loading && !ticket && <Spinner label={t('loading')} />}
    {ticket && <section className="card">
      <ul className="rows">
        {ticket.lines.map((line) => <li key={line.id}>
          <span>{line.ingredient ?? line.name} <small className="muted">{fmtQty(line.qty, lang)} {line.unit}</small></span>
          <span>{fmtMoney(line.total, lang)}</span>
        </li>)}
      </ul>
      {ticket.doc_id && <FamilySourceLink uri={`hoard://kafka/document/${encodeURIComponent(ticket.doc_id)}`}>{t('purchase.openTicketDocument')}</FamilySourceLink>}
    </section>}
  </>;
}

function PriceHistory({ entry: open, onClose }) {
  const { t, lang, route, toast } = useApp();
  const arrival = useFamilyArrival(route.fromFamily, open.name, (title) => toast(t('family.arrived', { title })));
  return (
        <Modal title={open.name} onClose={onClose} closeLabel={t('close')} arrivalRef={route.fromFamily ? arrival : undefined}>
          <Spark history={open.history} label={t('prices.history')} />
          <h3>{t('prices.history')}</h3>
          <ul className="rows">{open.history.slice(0, 12).map((h, i) => <li key={i}><span>{fmtDate(h.date, lang)} · {h.store}</span><b>{fmtPrice(h.unit_price, open.price_unit, lang)}</b></li>)}</ul>
          <h3>{t('prices.store')}</h3>
          <ul className="rows">{open.stores.map((st) => <li key={st.store}><span>{st.store}</span><b>{fmtPrice(st.unit_price, open.price_unit, lang)}</b></li>)}</ul>
        </Modal>
  );
}

function AddPrice({ onClose, onSaved }) {
  const { t } = useApp();
  const [f, setF] = useState({ ingredient: '', unit_price: '', price_unit: 'kg', store: '' });
  const [error, setError] = useState(null);
  useCopilotContext(() => ({ editors: [{ kind: 'price-new', object_id: null, dirty: !!(f.ingredient || f.unit_price || f.store), fields: f }] }));
  const submit = async (e) => { e.preventDefault(); setError(null); try { await call('price_add', { ...f, unit_price: Number(String(f.unit_price).replace(',', '.')) }); onSaved(); } catch (err) { setError(err); } };
  return (
    <Modal title={t('prices.add')} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <Field label={t('pantry.name')}><input required value={f.ingredient} onChange={(e) => setF({ ...f, ingredient: e.target.value })} /></Field>
        <div className="two">
          <Field label={t('prices.price')}><input required inputMode="decimal" value={f.unit_price} onChange={(e) => setF({ ...f, unit_price: e.target.value })} /></Field>
          <Field label={t('prices.per')}><select value={f.price_unit} onChange={(e) => setF({ ...f, price_unit: e.target.value })}><option value="kg">€/kg</option><option value="L">€/L</option><option value="ud">€/ud</option></select></Field>
        </div>
        <Field label={t('prices.store')}><input required value={f.store} onChange={(e) => setF({ ...f, store: e.target.value })} /></Field>
        <ErrorNote error={error} t={t} />
        <div className="actions end"><button type="button" className="btn" onClick={onClose}>{t('cancel')}</button><button className="btn btn-primary">{t('save')}</button></div>
      </form>
    </Modal>
  );
}
