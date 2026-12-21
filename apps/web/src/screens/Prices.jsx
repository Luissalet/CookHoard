import React, { useState } from 'react';
import { call } from '../api.js';
import { useApp } from '../App.jsx';
import { useAsync, useLiveRefresh } from '../hooks.js';
import { Block, Datum, Empty, ErrorNote, Page, Spinner, Tools, moveRows } from '../components/ui.jsx';
import { fmtDate, fmtMoney, fmtPrice, fmtQty } from '../format.js';
import { FamilySourceLink, useFamilyArrival } from '../family.js';
import { useCopilotContext } from '../copilot-hooks.js';
import AddPrice from '../components/AddPrice.jsx';
import PriceWatch from '../components/PriceWatch.jsx';
import { thing } from '../gestures.js';

function Spark({ history, label }) {
  const points = history.slice().reverse();
  if (points.length < 2) return null;
  const values = points.map((p) => p.unit_price);
  const lo = Math.min(...values); const hi = Math.max(...values);
  const w = 220; const h = 48;
  const path = points.map((p, i) => `${i ? 'L' : 'M'}${(i / (points.length - 1)) * w},${h - 4 - ((p.unit_price - lo) / (hi - lo || 1)) * (h - 8)}`).join(' ');
  return <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" className="spark" role="img" aria-label={label}><path d={path} fill="none" stroke="currentColor" strokeWidth="1.5" vectorEffect="non-scaling-stroke" strokeLinejoin="round" /></svg>;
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
  const book = useAsync(() => call('price_book', { query }), [query]);
  const spending = useAsync(() => call('food_spending', {}), []);
  const tickets = useAsync(() => call('tickets_list', { limit: 20 }), []);
  const rows = book.data?.items ?? [];
  const open = rows.find((row) => row.ingredientId === priceId);
  useLiveRefresh(() => { book.reload(); spending.reload(); tickets.reload(); });
  useCopilotContext(() => ({ view: { ...(query ? { query } : {}), ...(open ? { price_open: open.ingredientId } : {}) } }));

  return (
    <Page title={t('prices')} count={book.data ? rows.length : ''} below detail={Boolean(open)} onCloseDetail={() => go('prices')}
      search={<input type="search" className="h-campo" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('search')} aria-label={t('search')} />}
      tools={<Tools label={t('more')} items={[{ icon: 'receipt', label: t('ticket.go'), onClick: () => go('import', 'ticket') }, { primary: true, icon: 'plus', label: t('prices.add'), onClick: () => setAdding(true) }]} />}
      inspector={open ? <PriceHistory key={priceId} entry={open} onClose={() => go('prices')} /> : <><SpendingBlock spending={spending} /><Tickets data={tickets.data} /><PriceWatch /></>}>
      <ErrorNote error={book.error} onRetry={book.reload} t={t} />
      {!book.data && book.loading ? <Spinner label={t('loading')} /> : null}
      {priceId && book.data && !book.loading && !open && !book.error ? <Empty title={t('family.missing')}><button className="h-btn" onClick={() => go('prices')}>{t('family.back')}</button></Empty> : null}
      {book.data && rows.length === 0 ? <Empty>{query ? t('prices.noMatch') : t('prices.empty')}</Empty> : null}
      {rows.length ? <table className="h-tabla" onKeyDown={moveRows}>
        <thead className="wide-only"><tr><th>{t('prices.product')}</th><th className="num">{t('prices.last')}</th><th>{t('prices.store')}</th><th className="num">{t('prices.median')}</th><th className="num">{t('prices.cheapest')}</th><th>{t('prices.store')}</th><th className="num">{t('prices.count')}</th></tr></thead>
        <tbody>{rows.map((x) => (
          <tr key={x.ingredientId} data-row tabIndex={0} aria-selected={x.ingredientId === priceId} onClick={() => go('prices', x.ingredientId)} onKeyDown={(e) => { if (e.key === 'Enter') go('prices', x.ingredientId); }}>
            <td className="wide-cell"><b>{x.name}</b><span className="sub-line">{x.last.store}, {fmtDate(x.last.date, lang)}</span></td>
            <td className="num">{fmtPrice(x.last.unit_price, x.price_unit, lang)}</td>
            <td className="wide-only" title={fmtDate(x.last.date, lang)}>{x.last.store}</td>
            <td className="num wide-only">{x.median90 !== null ? fmtPrice(x.median90, x.price_unit, lang) : ''}</td>
            <td className="num wide-only">{x.cheapest ? fmtPrice(x.cheapest.unit_price, x.price_unit, lang) : ''}</td>
            <td className="wide-only">{x.cheapest?.store}</td>
            <td className="num wide-only">{x.count}</td>
          </tr>
        ))}</tbody>
      </table> : null}
      {adding ? <AddPrice onClose={() => setAdding(false)} onSaved={() => { setAdding(false); book.reload(); toast(t('settings.saved')); }} /> : null}
    </Page>
  );
}

function SpendingBlock({ spending }) {
  const { t, lang } = useApp();
  const s = spending.data;
  return (
    <Block title={t('prices.spending')}>
      {!s && spending.loading ? <Spinner label={t('loading')} /> : null}
      <ErrorNote error={spending.error} onRetry={spending.reload} t={t} />
      {s ? <>
        {s.week.budget ? <div className="bar"><i style={{ width: `${Math.min(100, (s.week.spent / s.week.budget) * 100)}%` }} className={s.week.spent > s.week.budget ? 'over' : ''} /></div> : null}
        <Datum label={t('prices.week')}>{fmtMoney(s.week.spent, lang)}{s.week.budget ? <span className="muted"> {t('today.of')} {fmtMoney(s.week.budget, lang)}</span> : null}</Datum>
        <Datum label={t('prices.month')}>{fmtMoney(s.tickets.total, lang)} <span className="muted">{t(s.tickets.count === 1 ? 'prices.inTicket' : 'prices.inTickets', { n: s.tickets.count })}</span></Datum>
        {s.tickets.by_store.map((b) => <Datum key={b.store} label={b.store}>{fmtMoney(b.total, lang)}</Datum>)}
        {s.ledger.available ? <Datum label={t('today.ledger.food')}>{fmtMoney(s.ledger.spent, lang)}</Datum> : <p className="small muted">{t('prices.ledgerOff')}</p>}
      </> : null}
    </Block>
  );
}

function Tickets({ data }) {
  const { t, lang, go } = useApp();
  return (
    <Block title={t('prices.tickets')}>
      {data && data.count === 0 ? <p className="muted">{t('prices.noTickets')}</p> : null}
      <ul className="lines">{(data?.tickets ?? []).map((tk) => <li key={tk.id}><button className="h-fila" {...thing('ticket', tk.id, tk.store ?? t('ticket.result'))} onClick={() => go('prices', 'ticket', tk.id)}><span className="h-crece">{tk.store ?? t('ticket.result')} <span className="muted">{fmtDate(tk.date, lang)}</span></span><span>{fmtMoney(tk.total, lang)}</span></button></li>)}</ul>
    </Block>
  );
}

function TicketDetail({ id }) {
  const { t, lang, go, route, toast } = useApp();
  const data = useAsync(() => call('tickets_list', { ticket_id: id }), [id]);
  const ticket = data.data?.ticket;
  const title = ticket?.store ?? t('ticket.result');
  const arrival = useFamilyArrival(route.fromFamily && Boolean(ticket), title, (name) => toast(t('family.arrived', { title: name })));
  return (
    <Page title={title} count={ticket ? `${fmtDate(ticket.date, lang)}, ${fmtMoney(ticket.total, lang)}` : ''} back={{ go: () => go('prices'), label: t('prices') }} arrivalRef={arrival}>
      <ErrorNote error={data.error} onRetry={data.reload} t={t} />
      {data.loading && !ticket && <Spinner label={t('loading')} />}
      {ticket && <>
        {ticket.doc_id && <p className="pad"><FamilySourceLink uri={`hoard://kafka/document/${encodeURIComponent(ticket.doc_id)}`}>{t('purchase.openTicketDocument')}</FamilySourceLink></p>}
        <table className="h-tabla"><tbody>{ticket.lines.map((line) => <tr key={line.id}>
          <td className="wide-cell"><b>{line.ingredient ?? line.name}</b></td><td className="num">{fmtQty(line.qty, lang)} {line.unit}</td><td className="num">{fmtMoney(line.total, lang)}</td>
        </tr>)}</tbody></table>
      </>}
    </Page>
  );
}

function PriceHistory({ entry: open, onClose }) {
  const { t, lang, route, toast } = useApp();
  const arrival = useFamilyArrival(route.fromFamily, open.name, (title) => toast(t('family.arrived', { title })));
  return <div ref={route.fromFamily ? arrival : undefined} tabIndex={-1}>
    <Block title={open.name} extra={<button className="h-btn h-btn-s wide-only" onClick={onClose}>{t('close')}</button>}><Spark history={open.history} label={t('prices.history')} /></Block>
    <Block title={t('prices.stores')}><ul className="lines">{open.stores.map((st) => <li key={st.store}><span>{st.store}</span><span>{fmtPrice(st.unit_price, open.price_unit, lang)}</span></li>)}</ul></Block>
    <Block title={t('prices.history')}><ul className="lines">{open.history.slice(0, 12).map((h, i) => <li key={i}><span>{h.store} <span className="muted">{fmtDate(h.date, lang)}</span></span><span>{fmtPrice(h.unit_price, open.price_unit, lang)}</span></li>)}</ul></Block>
  </div>;
}
