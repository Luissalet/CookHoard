import React, { useEffect, useRef, useState } from 'react';
import { call } from '../api.js';
import { useApp } from '../App.jsx';
import { useAsync, useLiveRefresh } from '../hooks.js';
import { Block, Empty, ErrorNote, Field, Icon, Modal, Page, Segmented, Spinner, Tools, moveRows, useNarrow } from '../components/ui.jsx';
import { ExpiryBadge } from '../components/shared.jsx';
import { fmtAmount, fmtDate } from '../format.js';
import { useCopilotContext } from '../copilot-hooks.js';
import { useFamilyArrival } from '../family.js';
import { changedFields, rebaseForm, clipFields } from '../copilot-context.js';
import { dropZone, thing } from '../gestures.js';
import { Now, Proposed, leaves, thingUri, useProposed } from '../proposals.jsx';

const PLACES = ['nevera', 'despensa', 'congelador'];
const UNITS = ['', 'ud', 'kg', 'g', 'L', 'ml', 'ración'];
const soonest = (a, b) => (a.days_left ?? 1e6) - (b.days_left ?? 1e6) || a.name.localeCompare(b.name);
const plain = (value) => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

export default function Pantry() {
  const { t, lang, toast, refreshCounts, route, go } = useApp();
  const [first, routePlace] = route.params;
  const itemId = first === 'place' ? null : first;
  const narrow = useNarrow();
  const [selectedPlace, setPlace] = useState('all');
  const fromPlace = first === 'place' && PLACES.includes(routePlace);
  const place = fromPlace ? routePlace : selectedPlace;
  const [query, setQuery] = useState('');
  const [adding, setAdding] = useState(false);
  const [actionError, setActionError] = useState(null);
  const list = useAsync(() => call('pantry_list', {}), []);
  const items = (list.data?.items ?? []).filter((i) => (place === 'all' || i.location === place) && plain(i.name).includes(plain(query)));
  const target = list.data?.items.find((item) => item.id === itemId);
  const arrival = useFamilyArrival(Boolean(itemId) && route.fromFamily, target?.name, (title) => toast(t('family.arrived', { title })));
  const placeArrival = useFamilyArrival(fromPlace && route.fromFamily, list.data && t(`pantry.${place}`), (title) => toast(t('family.arrived', { title })));
  const counts = list.data?.counts ?? {};
  const shelvesUri = thingUri('pantry-place', 'all');
  const waiting = useProposed(shelvesUri);
  useLiveRefresh(() => { list.reload(); });
  useCopilotContext(() => ({ view: { place } }));
  const open = (item) => go('pantry', ...(item ? [item.id] : []));

  async function usedUp(item) {
    setActionError(null);
    try {
      if (item.leftover) await call('pantry_consume_leftovers', { ingredient_id: item.id });
      else await call('set_kitchen_item', { ingredient_id: item.id, checked: false });
      toast(item.leftover ? t('today.leftovers.finished') : t('pantry.gone', { name: item.name }), 'ok', item.leftover ? null : { label: t('undo'), run: () => putBack(item) });
      if (item.id === itemId) open(null);
      list.reload();
      refreshCounts();
    } catch (problem) { setActionError(problem); }
  }
  async function putBack(item) {
    try {
      await call('pantry_set', { ingredient: item.id, place: item.location, ...(item.qty ? { qty: item.qty, ...(item.unit ? { unit: item.unit } : {}) } : {}), ...(item.expiry_kind === 'exact' && item.expiresAt ? { expires_at: item.expiresAt } : {}) });
      list.reload();
      refreshCounts();
    } catch (problem) { setActionError(problem); }
  }
  async function moveTo(next, things) {
    const moved = things.filter((x) => x.kind === 'pantry-item' && list.data.items.find((i) => i.id === x.id)?.location !== next);
    if (!moved.length) return;
    try {
      for (const x of moved) await call('pantry_set', { ingredient: x.id, place: next });
      toast(t('pantry.moved', { name: moved.map((x) => x.title).join(', '), place: t(`pantry.${next}`) }));
      list.reload();
    } catch (problem) { setActionError(problem); }
  }

  const PLACE_OF = { Nevera: 'nevera', Despensa: 'despensa', Congelador: 'congelador' };
  const added = waiting.filter((c) => c.op === 'insert' && !c.path && c.uri.includes('/pantry-item/'));
  const shelves = (place === 'all' ? PLACES : [place]).map((p) => ({ place: p, items: items.filter((i) => i.location === p).sort(soonest) })).filter((g) => !narrow || g.items.length);
  return (
    <Page title={t('pantry')} count={list.data ? t('pantry.items', { n: items.length }) : ''} arrivalRef={fromPlace ? placeArrival : undefined}
      search={<input type="search" className="h-campo" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('pantry.search')} aria-label={t('pantry.search')} />}
      tools={<><Segmented value={place} onChange={(next) => { if (first) go('pantry'); setPlace(next); }} label={t('pantry')} options={[{ value: 'all', label: t('pantry.all') }, ...PLACES.map((p) => ({ value: p, label: t(`pantry.${p}`), count: counts[p] }))]} />
        <Tools label={t('more')} items={[{ primary: true, icon: 'plus', label: t('add'), onClick: () => setAdding(true) }]} /></>}
      detail={Boolean(target)} onCloseDetail={() => open(null)}
      inspector={target ? <ItemPanel key={target.id} item={target} onSaved={() => { list.reload(); }} onUsedUp={() => usedUp(target)} /> : null}>
      <Proposed uri={shelvesUri} lang={lang} onChange={list.reload} />
      <ErrorNote error={list.error} onRetry={list.reload} t={t} />
      <ErrorNote error={actionError} t={t} />
      {!list.data && list.loading ? <Spinner label={t('loading')} /> : null}
      {itemId && list.data && !target && !list.error ? <Empty title={t('family.missing')}><button className="h-btn" onClick={() => go('pantry')}>{t('family.back')}</button></Empty> : null}
      {list.data && items.length === 0 ? <Empty>{query ? t('pantry.noMatch') : t('pantry.empty')}</Empty> : null}
      {items.length ? <div className="shelves">
        {shelves.map((g) => (
          <section key={g.place} className="shelf" aria-label={t(`pantry.${g.place}`)} {...dropZone((things) => moveTo(g.place, things))}>
            <h2>{t(`pantry.${g.place}`)} <small>{g.items.length}</small></h2>
            <div onKeyDown={moveRows} role="listbox" aria-label={t(`pantry.${g.place}`)}>
              {added.filter((c) => PLACE_OF[c.after.place] === g.place).map((c) => <div key={c.id} className="thing" role="option" aria-selected="false" data-proposal-uri={c.uri} data-proposal-path="*"><span className="h-crece"><ins>{c.after.name}</ins></span>{c.after.amount ? <small><ins>{c.after.amount}</ins></small> : null}</div>)}
              {g.items.map((item) => (
                <div key={item.id} className="thing" data-row role="option" tabIndex={0} aria-selected={item.id === itemId} ref={item.id === itemId ? arrival : null} {...thing('pantry-item', item.id, item.name)}
                  data-proposal-uri={thingUri('pantry-item', item.id)} data-proposal-path="*"
                  onClick={() => open(item)} onKeyDown={(e) => { if (e.target !== e.currentTarget) return; if (e.key === 'Enter') open(item); if (e.key === 'Delete') usedUp(item); }}>
                  <span className="h-crece">{leaves(waiting, thingUri('pantry-item', item.id), '') ? <del>{item.name}</del> : item.name}{waiting.filter((c) => c.path === 'place' && c.uri === thingUri('pantry-item', item.id)).map((c) => <React.Fragment key={c.id}> <ins>{c.after}</ins></React.Fragment>)}</span>
                  <small><Now list={waiting} uri={thingUri('pantry-item', item.id)} path="amount">{fmtAmount(item.qty, item.unit, lang)}</Now></small>
                  <ExpiryBadge days={item.days_left} kind={item.expiry_kind} basis={item.expiry_basis} date={item.expiresAt} />
                </div>
              ))}
            </div>
          </section>
        ))}
      </div> : null}
      {adding ? <Modal title={t('pantry.add')} onClose={() => setAdding(false)} closeLabel={t('close')}><ItemForm onClose={() => setAdding(false)} onSaved={() => { setAdding(false); list.reload(); refreshCounts(); }} /></Modal> : null}
    </Page>
  );
}

function ItemPanel({ item, onSaved, onUsedUp }) {
  const { t, lang } = useApp();
  return <>
    <Block>
      <p className="block-title">{item.name}</p>
      <p className="muted">{[item.leftover ? t('pantry.leftover') : '', item.opened_at ? `${t('pantry.opened')} ${fmtDate(item.opened_at, lang)}` : ''].filter(Boolean).join(', ')}</p>
      <ExpiryBadge days={item.days_left} kind={item.expiry_kind} basis={item.expiry_basis} date={item.expiresAt} />
      <div className="buttons"><button className="h-btn" onClick={onUsedUp}><Icon name="check" />{t('pantry.usedUp')}</button></div>
    </Block>
    <Block><ItemForm item={item} onSaved={onSaved} /></Block>
  </>;
}

const formOf = (item) => ({ place: item?.location ?? 'nevera', qty: item?.qty ?? '', unit: item?.unit ?? '', date: item?.expiry_kind === 'exact' ? item.expiresAt ?? '' : '' });

function ItemForm({ item, onClose, onSaved }) {
  const { t, lang, toast } = useApp();
  const [name, setName] = useState(item?.name ?? '');
  const [form, setForm] = useState(() => formOf(item));
  const { place, qty, unit, date } = form;
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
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
  const dirty = item ? Object.keys(changed).length > 0 : !!(name.trim() || qty !== '' || unit || date);
  useCopilotContext(() => ({ editors: [{ kind: 'pantry-item', object_id: item?.id ?? null, dirty, ...(item ? { changed: Object.keys(changed) } : {}), fields: clipFields({ ...(item ? {} : { name }), ...form }) }] }));

  const save = async (extra = {}) => {
    setBusy(true); setError(null);
    try {
      const args = item
        ? { ingredient: item.id, ...(changed.place !== undefined ? { place } : {}), ...(changed.qty !== undefined && qty !== '' ? { qty: Number(qty) } : {}), ...(changed.unit !== undefined && unit ? { unit } : {}), ...(changed.date !== undefined && date ? { expires_at: date } : {}), ...extra }
        : { ingredient: name.trim(), place, ...(qty !== '' ? { qty: Number(qty) } : {}), ...(unit ? { unit } : {}), ...(date ? { expires_at: date } : {}), ...extra };
      const out = await call('pantry_set', args);
      toast(`${out.item.name}: ${out.item.expiresAt ? fmtDate(out.item.expiresAt, lang) : t('expiry.none')}`);
      setBusy(false);
      onSaved();
    } catch (err) { setError(err); setBusy(false); }
  };
  return (
    <form className="form" onSubmit={(e) => { e.preventDefault(); save(); }}>
      {!item ? <Field label={t('pantry.name')}><input value={name} onChange={(e) => setName(e.target.value)} required /></Field> : null}
      <Field label={t('pantry.place')}><select value={place} onChange={set('place')}>{PLACES.map((p) => <option key={p} value={p}>{t(`pantry.${p}`)}</option>)}</select></Field>
      <Field label={t('pantry.qty')}><input type="number" min="0" step="any" value={qty} onChange={set('qty')} /></Field>
      <Field label={t('pantry.unit')}><select value={unit} onChange={set('unit')}>{UNITS.map((u) => <option key={u} value={u}>{u ? t(`unit.${u}`) : '—'}</option>)}</select></Field>
      <Field label={t('pantry.date')} hint={item?.expiry_kind === 'estimated' ? t('expiry.basis', { basis: item.expiry_basis ?? '—' }) : undefined}><input type="date" value={date} onChange={set('date')} /></Field>
      <ErrorNote error={error} t={t} />
      <div className="buttons">
        {onClose ? <button type="button" className="h-btn" onClick={onClose}>{t('cancel')}</button> : null}
        <button className="h-btn h-btn-1" disabled={busy || !dirty}>{t('save')}</button>
      </div>
      {item ? <div className="buttons">
        <button type="button" className="h-btn h-btn-s" disabled={busy} onClick={() => save({ opened: true })}>{t('pantry.openedToday')}</button>
        <button type="button" className="h-btn h-btn-s" disabled={busy} onClick={() => save({ estimate_expiry: true, expires_at: undefined })}>{t('pantry.estimate')}</button>
        <button type="button" className="h-btn h-btn-s" disabled={busy} onClick={() => save({ clear_expiry: true, expires_at: undefined })}>{t('pantry.clear')}</button>
      </div> : null}
    </form>
  );
}
