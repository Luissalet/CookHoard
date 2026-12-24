import React, { useEffect, useRef, useState } from 'react';
import { call } from '../api.js';
import { useApp } from '../App.jsx';
import { useAsync } from '../hooks.js';
import { Badge, Empty, ErrorNote, Field, Icon, Modal, Note, PageHeader, Segmented, Spinner } from '../components/ui.jsx';
import { ExpiryBadge } from '../components/shared.jsx';
import { fmtDate, fmtQty } from '../format.js';
import { useCopilotContext, useCopilotRefresh } from '../copilot-hooks.js';
import { useFamilyArrival } from '../family.js';
import { changedFields, rebaseForm, clipFields } from '../copilot-context.js';
import { thing } from '../marks.js';
import Proposals, { thingUri } from '../components/Proposals.jsx';
import { takeOut } from '../gestures.js';

const PLACES = ['nevera', 'despensa', 'congelador'];
const UNITS = ['', 'ud', 'kg', 'g', 'L', 'ml', 'ración'];

export default function Pantry() {
  const { t, lang, toast, refreshCounts, route, go } = useApp();
  const [first, routePlace] = route.params;
  const itemId = first === 'place' ? null : first;
  const [selectedPlace, setPlace] = useState('all');
  const fromPlace = first === 'place' && PLACES.includes(routePlace);
  const place = fromPlace ? routePlace : selectedPlace;
  const [editing, setEditing] = useState(null);
  const [adding, setAdding] = useState(false);
  const [query, setQuery] = useState('');
  const [actionError, setActionError] = useState(null);
  const list = useAsync(() => call('pantry_list', {}), []);
  const plain = (text) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const items = (list.data?.items ?? []).filter((i) => itemId || ((place === 'all' || i.location === place) && (!query.trim() || plain(i.name).includes(plain(query.trim())))));
  const target = list.data?.items.find((item) => item.id === itemId);
  const arrival = useFamilyArrival(Boolean(itemId), target?.name, (title) => { if (route.fromFamily) toast(t('family.arrived', { title })); });
  const placeArrival = useFamilyArrival(fromPlace, list.data && t(`pantry.${place}`), (title) => { if (route.fromFamily) toast(t('family.arrived', { title })); });
  const counts = list.data?.counts ?? {};
  useCopilotRefresh(() => { list.reload(); });
  useCopilotContext(() => ({ view: { place, ...(query ? { query } : {}) } }));
  // The item in the open form as the list has it now (the assistant may have changed it since the form opened).
  const current = editing ? (list.data?.items ?? []).find((i) => i.id === editing.id) ?? editing : null;

  // A double press would take the same thing out twice, and the second one has nothing left to take.
  const leaving = useRef(new Set());
  async function usedUp(item) {
    if (leaving.current.has(item.id)) return;
    leaving.current.add(item.id);
    setActionError(null);
    try {
      await takeOut([item.id], { message: item.leftover ? t('today.leftovers.finished') : `${item.name}: ${t('pantry.usedUp').toLowerCase()}`, toast, refresh: refreshCounts });
    } catch (problem) {
      setActionError(problem);
    } finally {
      leaving.current.delete(item.id);
    }
  }
  const grouped = place === 'all' ? PLACES.map((p) => ({ place: p, items: items.filter((i) => i.location === p) })).filter((g) => g.items.length) : [{ place, items }];

  return (
    <>
      <PageHeader title={t('pantry')} sub={list.data ? t(items.length === 1 ? 'pantry.item1' : 'pantry.items', { n: items.length }) : ''} arrivalRef={fromPlace ? placeArrival : undefined}>
        <button className="btn btn-primary" onClick={() => setAdding(true)}><Icon name="plus" size={16} />{t('pantry.add')}</button>
      </PageHeader>
      <Proposals uri={thingUri('pantry-place', 'all')} onApplied={() => { list.reload(); refreshCounts(); }} />
      <Segmented value={place} onChange={(next) => { if (first) go('pantry'); setPlace(next); }} label={t('pantry')} options={[{ value: 'all', label: t('pantry.all'), count: list.data?.total }, ...PLACES.map((p) => ({ value: p, label: t(`pantry.${p}`), count: counts[p] }))]} />
      {!itemId && (list.data?.total > 8 || query) ? <div className="search" style={{ marginBottom: 12 }}><Icon name="search" size={18} /><input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('pantry.search')} aria-label={t('pantry.search')} /></div> : null}
      <ErrorNote error={list.error} onRetry={list.reload} t={t} />
      <ErrorNote error={actionError} t={t} />
      {!list.data && list.loading ? <Spinner label={t('loading')} /> : null}
      {itemId && list.data && !target && !list.error ? <Empty>{t('family.missing')} <button className="link" onClick={() => go('pantry')}>{t('family.back')}</button></Empty> : null}
      {list.data && !itemId && items.length === 0 ? <Empty>{t(query.trim() ? 'pantry.noMatch' : 'pantry.empty')}</Empty> : null}
      {grouped.map((g) => (
        <section key={g.place} className="card pantry-group">
          {place === 'all' ? <h2>{t(`pantry.${g.place}`)} <small className="muted">{g.items.length}</small></h2> : null}
          <ul className="pantry-list">
            {g.items.map((item) => (
              <li key={item.id} ref={item.id === itemId ? arrival : null} {...thing('pantry-item', item.id, item.name)} tabIndex={0} onKeyDown={(e) => {
                // Supr on the focused row does what its tick does, only where the notice can undo it.
                if (e.key !== 'Delete' || e.repeat || e.target !== e.currentTarget || !window.hoardGestures?.toast) return;
                e.preventDefault();
                usedUp(item);
              }}>
                <div className="pantry-main">
                  <b>{item.name}</b>
                  <span className="muted small">{item.qty ? `${fmtQty(item.qty, lang)} ${item.unit ?? ''}` : ''}{item.leftover ? ` · ${t('pantry.leftover')}` : ''}{item.opened_at ? ` · ${t('pantry.opened')} ${fmtDate(item.opened_at, lang)}` : ''}</span>
                </div>
                <ExpiryBadge days={item.days_left} kind={item.expiry_kind} basis={item.expiry_basis} date={item.expiresAt} />
                <div className="pantry-actions">
                  <button className="icon-btn" onClick={() => setEditing(item)} aria-label={t('edit')}><Icon name="edit" size={16} /></button>
                  <button className="icon-btn" onClick={() => usedUp(item)} aria-label={t('pantry.usedUp')} title={t('pantry.usedUp')}><Icon name="check" size={16} /></button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {list.data && list.data.items.some((i) => i.expiry_kind === 'estimated') ? <Note tone="info">{t('pantry.estimated.note')}</Note> : null}
      {editing ? <ItemModal item={current} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); list.reload(); }} /> : null}
      {adding ? <ItemModal onClose={() => setAdding(false)} onSaved={() => { setAdding(false); list.reload(); refreshCounts(); }} /> : null}
    </>
  );
}

const formOf = (item) => ({ place: item?.location ?? 'nevera', qty: item?.qty ?? '', unit: item?.unit ?? '', date: item?.expiry_kind === 'exact' ? item.expiresAt ?? '' : '' });

function ItemModal({ item, onClose, onSaved }) {
  const { t, toast } = useApp();
  const [name, setName] = useState(item?.name ?? '');
  const [form, setForm] = useState(() => formOf(item));
  const { place, qty, unit, date } = form;
  const setPlace = (v) => setForm((f) => ({ ...f, place: v }));
  const setQty = (v) => setForm((f) => ({ ...f, qty: v }));
  const setUnit = (v) => setForm((f) => ({ ...f, unit: v }));
  const setDate = (v) => setForm((f) => ({ ...f, date: v }));
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  // What the list had when the form was last in step with it: a reload (the assistant worked meanwhile) moves the fields the user has
  // not touched to the new values; saving sends only the fields the user changed.
  const base = useRef(formOf(item));
  useEffect(() => {
    const next = formOf(item), prev = base.current;
    if (JSON.stringify(next) === JSON.stringify(prev)) return;
    base.current = next;
    setForm((f) => rebaseForm(prev, next, f));
  }, [item]);
  const changed = changedFields(base.current, form);
  useCopilotContext(() => ({ editors: [{ kind: 'pantry-item', object_id: item?.id ?? null, dirty: item ? Object.keys(changed).length > 0 : !!(name.trim() || qty !== '' || unit || date), ...(item ? { changed: Object.keys(changed) } : {}), fields: clipFields({ ...(item ? {} : { name }), ...form }) }] }));

  const save = async (extra = {}) => {
    setBusy(true); setError(null);
    try {
      const args = item
        ? { ingredient: item.id, ...(changed.place !== undefined ? { place } : {}), ...(changed.qty !== undefined && qty !== '' ? { qty: Number(qty) } : {}), ...(changed.unit !== undefined && unit ? { unit } : {}), ...(changed.date !== undefined && date ? { expires_at: date } : {}), ...extra }
        : { ingredient: name.trim(), place, ...(qty !== '' ? { qty: Number(qty) } : {}), ...(unit ? { unit } : {}), ...(date ? { expires_at: date } : {}), ...extra };
      const out = await call('pantry_set', args);
      toast(`${out.item.name}: ${out.item.expiresAt ? fmtDate(out.item.expiresAt) : t('expiry.none')}`);
      onSaved();
    } catch (err) { setError(err); setBusy(false); }
  };
  return (
    <Modal title={item ? item.name : t('pantry.add')} onClose={onClose}>
      <form className="form" onSubmit={(e) => { e.preventDefault(); save(); }}>
        {!item ? <Field label={t('pantry.name')}><input value={name} onChange={(e) => setName(e.target.value)} required /></Field> : null}
        <Field label={t('pantry.place')}><select value={place} onChange={(e) => setPlace(e.target.value)}>{PLACES.map((p) => <option key={p} value={p}>{t(`pantry.${p}`)}</option>)}</select></Field>
        <div className="two">
          <Field label={t('pantry.qty')}><input type="number" min="0" step="any" value={qty} onChange={(e) => setQty(e.target.value)} /></Field>
          <Field label={t('pantry.unit')}><select value={unit} onChange={(e) => setUnit(e.target.value)}>{UNITS.map((u) => <option key={u} value={u}>{u ? t(`unit.${u}`) : '—'}</option>)}</select></Field>
        </div>
        <Field label={t('pantry.date')} hint={item?.expiry_kind === 'estimated' ? t('expiry.basis', { basis: item.expiry_basis ?? '—' }) : undefined}><input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
        <ErrorNote error={error} t={t} />
        <div className="actions">
          {item ? <button type="button" className="btn btn-small" disabled={busy} onClick={() => save({ opened: true })}>{t('pantry.openedToday')}</button> : null}
          {item ? <button type="button" className="btn btn-small" disabled={busy} onClick={() => { setDate(''); save({ estimate_expiry: true, expires_at: undefined }); }}>{t('pantry.estimate')}</button> : null}
          {item ? <button type="button" className="btn btn-small" disabled={busy} onClick={() => save({ clear_expiry: true, expires_at: undefined })}>{t('pantry.clear')}</button> : null}
        </div>
        <div className="actions end"><button type="button" className="btn" onClick={onClose}>{t('cancel')}</button><button className="btn btn-primary" disabled={busy}>{t('save')}</button></div>
      </form>
    </Modal>
  );
}
