import React, { useState } from 'react';
import { addDays } from '@cookhoard/core';
import { call } from '../api.js';
import { useApp } from '../App.jsx';
import { useAsync } from '../hooks.js';
import { Badge, Empty, ErrorNote, Field, Icon, Modal, PageHeader, Segmented, Spinner } from '../components/ui.jsx';
import { FamilySourceLink, useFamilyArrival } from '../family.js';
import { fmtDate, fmtMoney } from '../format.js';
import { useCopilotContext, useCopilotRefresh } from '../copilot-hooks.js';

import MenuShopping from './MenuShopping.jsx';
import MenuArchivePicker from '../components/MenuArchivePicker.jsx';
import Proposals, { thingUri } from '../components/Proposals.jsx';
import { thing } from '../marks.js';

export default function Menu() {
  const { route } = useApp();
  const [first, nextDay, view] = route.params;
  if (first === 'date' && nextDay) return <MenuWeek key={`${nextDay}/${view ?? ''}`} date={nextDay} shopping={view === 'shopping'} />;
  const week = first === 'next' ? 'next' : 'current';
  return <MenuWeek key={week} week={week} day={Number(week === 'next' ? nextDay : first)} />;
}

function MenuWeek({ week: requestedWeek, day: requestedDay, date, shopping }) {
  const { t, lang, go, route, toast, refreshCounts } = useApp();
  const state = useAsync(() => call('kitchen_state', date ? { day_date: date } : { week: requestedWeek }), [requestedWeek, date]);
  const week = date ? state.data?.menu_selection : requestedWeek;
  const day = date ? state.data?.menu_day : requestedDay;
  const cost = useAsync(() => week && !shopping ? call('menu_cost', { week }).catch(() => null) : null, [week, shopping, state.data?.menu?.days?.map((d) => `${d.recipeId}${d.servings ?? ''}`).join(',')]);
  const [picking, setPicking] = useState(null);
  const [moving, setMoving] = useState(null);
  const [archivePicker, setArchivePicker] = useState(false);
  const [servingEdit, setServingEdit] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [agendaPending, setAgendaPending] = useState(null);
  const [pinPending, setPinPending] = useState(null);
  const [proposed, setProposed] = useState(0);
  const menu = state.data?.menu;
  const archive = state.data?.menu_archive;
  const arrival = useFamilyArrival(Boolean(day) && !shopping, menu?.days[day - 1]?.title, (title) => {
    if (route.fromFamily) toast(t('family.arrived', { title }));
  });
  useCopilotRefresh(() => { state.reload(); cost.reload(); });
  useCopilotContext(() => ({ view: { ...(picking ? { picking_day: picking.day } : {}) } }));

  const act = async (fn, ok) => {
    setBusy(true); setError(null);
    try { await fn(); if (ok) toast(ok); await state.reload(); refreshCounts(); } catch (err) { setError(err); }
    setBusy(false);
  };
  const plan = () => act(() => call('plan_week', { week }));
  // The week against the agenda and what expires: the answer is a proposal, to keep or discard day by day.
  const fit = () => act(async () => {
    const out = await call('menu_fit_week', { week });
    if (out.changes.length) setProposed((n) => n + 1);
    else toast(t(out.agenda_read ? 'menu.fitNothing' : 'menu.fitNoAgenda'));
  });
  const change = (day) => act(() => call('change_menu_day', { day, week }));
  const addMissing = () => act(() => call('add_menu_missing', { week }), t('menu.added'));
  const archiveMenu = () => act(async () => {
    const result = await call('menu_archive_document', { week });
    if (result.status !== 'filed') throw new Error(t('menu.archiveUnavailable'));
  }, t('menu.archiveSaved'));
  async function copyToNextWeek() {
    setBusy(true);
    setError(null);
    try {
      const result = await call('copy_menu_week', { source_date: state.data.week });
      toast(t(result.copied_days.length ? 'menu.copiedDays' : 'menu.copyUnchanged', { count: result.copied_days.length }));
      go('menu', 'next');
    } catch (problem) {
      setError(problem);
    } finally {
      setBusy(false);
    }
  }

  async function moveMeal(toDay) {
    setBusy(true);
    setError(null);
    try {
      const result = await call('swap_menu_days', { from_day: moving, to_day: toDay, week });
      go('menu', 'date', result.day_date);
      setMoving(null);
    } catch (problem) {
      setError(problem);
    } finally {
      setBusy(false);
    }
  }

  async function togglePin(day, pinned) {
    setPinPending({ day, pinned });
    await act(() => call('set_menu_day_pinned', { day, week, pinned }));
    setPinPending(null);
  }

  async function toggleAgenda(agendaMenu) {
    setAgendaPending(agendaMenu);
    await act(() => call('settings_set', { settings: { agendaMenu } }), t(agendaMenu ? 'menu.agendaOn' : 'menu.agendaOff'));
    setAgendaPending(null);
  }

  if (shopping) return <>
    <button className="link back" type="button" onClick={() => go('menu', 'date', date)}>
      <Icon name="left" size={16} />{t('menu.backToWeek')}
    </button>
    <ErrorNote error={state.error} onRetry={state.reload} t={t} />
    {!state.data && state.loading && <Spinner label={t('loading')} />}
    {state.data && (week && day && menu
      ? <MenuShopping menu={menu} week={week} weekDate={state.data.week} focusedDay={day} />
      : <Empty icon="menu">{t('menu.dateUnavailable')}</Empty>)}
  </>;

  return (
    <>
      <PageHeader title={t('menu')} sub={state.data ? t('menu.week', { date: fmtDate(state.data.week, lang, { day: 'numeric', month: 'long' }) }) : ''}>
        {week && <button className="btn btn-primary" onClick={plan} disabled={busy}><Icon name="menu" size={16} />{menu ? t('menu.replan') : t('menu.plan')}</button>}
        {week && menu && <button className="btn" onClick={fit} disabled={busy}><Icon name="timer" size={16} />{t('menu.fit')}</button>}
        {week && menu && <button className="btn" onClick={addMissing} disabled={busy}><Icon name="shopping" size={16} />{t('menu.addMissing')}</button>}
        {menu && week !== 'next' && <button className="btn" onClick={copyToNextWeek} disabled={busy}>
          <Icon name="copy" size={16} />{t('menu.copyNextWeek')}
        </button>}
        {week && menu && !archive?.current && <button className="btn" onClick={archiveMenu} disabled={busy}>
          <Icon name="receipt" size={16} />{t(archive ? 'menu.archiveUpdate' : 'menu.archive')}
        </button>}
      </PageHeader>
      <Segmented label={t('menu.selectWeek')} value={week}
        options={['current', 'next'].map((value) => ({ value, label: t(`menu.week.${value}`) }))}
        onChange={(value) => value === 'next' ? go('menu', 'next') : go('menu')} />
      {menu?.source_uri && <p className="small">
        {menu.source_uri.startsWith('hoard://cookhoard/menu-day/')
          ? <button className="link" onClick={() => go('menu', 'date', menu.source_uri.split('/').at(-1))}>{t('menu.copySource')}</button>
          : <FamilySourceLink key={menu.source_uri} uri={menu.source_uri}>{t('menu.importSource')}</FamilySourceLink>}
      </p>}
      {archive && <p className="small">
        <FamilySourceLink key={archive.uri} uri={archive.uri}>{t('menu.archiveOpen')}</FamilySourceLink>
        {week && !archive.current && <span className="muted"> · {t('purchase.archiveEarlier')}</span>}
      </p>}
      {state.data && week && <div className="actions">
        <button className="btn" onClick={() => setArchivePicker(true)} disabled={busy}>
          <Icon name="import" size={16} />{t('menu.archiveImport')}
        </button>
        <label className="check"><input type="checkbox" checked={agendaPending ?? state.data.agenda_menu} disabled={busy}
          onChange={(event) => toggleAgenda(event.target.checked)} />{t('menu.agenda')}</label>
      </div>}
      {week && state.data?.week && <Proposals uri={thingUri('menu-day', state.data.week)} turn={proposed} onApplied={() => { state.reload(); cost.reload(); refreshCounts(); }} />}
      <ErrorNote error={(!moving && error) || state.error} onRetry={state.reload} t={t} />
      {!state.data && state.loading ? <Spinner label={t('loading')} /> : null}
      {state.data && !menu ? <Empty icon="menu">{t(date ? 'menu.dateUnavailable' : week === 'next' ? 'menu.nextNone' : 'menu.none')}</Empty> : null}
      {menu ? (
        <>
          <div className="week">
            {menu.days.map((d, i) => {
              const estimate = cost.data?.days?.[i];
              const dayCost = estimate?.cost;
              const pinned = pinPending?.day === i + 1 ? pinPending.pinned : Boolean(d.pinned);
              const portions = d.servings ?? (estimate?.recipe_id === d.recipeId ? estimate.servings : null);
              return (
                <article key={i} className="day card" {...(week && state.data.week ? thing('menu-day', addDays(state.data.week, i), d.title) : {})} ref={day === i + 1 ? arrival : null} tabIndex={day === i + 1 ? -1 : undefined}>
                  <h3>{t(`day.${i + 1}`)}</h3>
                  <button className="link day-title" onClick={() => go('recipes', d.recipeId)}>{d.title}</button>
                  <div className="meta">
                    {portions && (week ? <button className="link" aria-label={t('menu.editServings', { servings: portions })}
                      disabled={busy} onClick={() => setServingEdit({ day: i + 1, title: d.title, portions })}>
                      {portions} p. <Icon name="edit" size={13} />
                    </button> : <span>{portions} p.</span>)}
                    {dayCost && (dayCost.total > 0 || dayCost.complete)
                      ? <span>{fmtMoney(dayCost.total, lang)}{dayCost.complete ? '' : ' *'}</span>
                      : dayCost ? <span className="muted">{t('menu.noPrices')}</span> : null}
                  </div>
                  <div className="actions">
                    <button className="btn btn-small" onClick={() => go('recipes', d.recipeId, 'cook', ...(d.servings ? [d.servings] : []))}>{t('recipe.cook')}</button>
                    {week && <>
                      <button className="link small" onClick={() => go('menu', 'date', addDays(state.data.week, i), 'shopping')}>
                        {t('menu.dayShopping')}
                      </button>
                      <button className="btn btn-small" onClick={() => change(i + 1)} disabled={busy}>{t('menu.change')}</button>
                      <button className="btn btn-small" onClick={() => setPicking({ day: i + 1, current: d })}>{t('menu.choose')}</button>
                      <button className="btn btn-small" disabled={busy}
                        onClick={() => { setError(null); setMoving(i + 1); }}>{t('menu.moveMeal')}</button>
                      <label className="check small"><input type="checkbox" checked={pinned} disabled={busy}
                        onChange={(event) => togglePin(i + 1, event.target.checked)} />
                        {t('menu.pin')}
                      </label>
                    </>}
                  </div>
                </article>
              );
            })}
          </div>
          {cost.data ? (
            <section className="card">
              <h2><Icon name="prices" /> {t('menu.cost')}</h2>
              <p><b>{fmtMoney(cost.data.total, lang)}</b>{cost.data.complete ? '' : <> · <span className="muted">{t('menu.partial')}</span></>}</p>
              {cost.data.budget ? <p><Badge tone={cost.data.vs_budget?.over ? 'danger' : 'ok'}>{cost.data.vs_budget?.over ? t('menu.over') : t('menu.within')}</Badge> <span className="muted">{t('menu.budget')}: {fmtMoney(cost.data.budget, lang)}</span></p> : null}
            </section>
          ) : null}
          {week && <MenuShopping key={state.data.week} menu={menu} week={week} weekDate={state.data.week} />}
        </>
      ) : null}
      {moving && menu && <Modal title={t('menu.moveMeal')} closeLabel={t('close')} onClose={() => { setMoving(null); setError(null); }}>
        <p className="small muted">{t('menu.swapMealHint')}</p>
        <ErrorNote error={error} t={t} />
        <ul className="pick">
          {menu.days.map((meal, index) => index + 1 === moving ? null : <li key={index}>
            <button type="button" disabled={busy} onClick={() => moveMeal(index + 1)}>
              <b>{t(`day.${index + 1}`)}</b><small className="muted">{meal.title}</small>
            </button>
          </li>)}
        </ul>
      </Modal>}
      {archivePicker && <MenuArchivePicker week={week} onClose={() => setArchivePicker(false)}
        onImported={() => { setArchivePicker(false); state.reload(); }} />}
      {servingEdit && <ServingsModal meal={servingEdit} week={week} onClose={() => setServingEdit(null)}
        onSaved={() => { setServingEdit(null); state.reload(); refreshCounts(); }} />}
      {picking ? <PickModal picking={picking} onClose={() => setPicking(null)} onPick={(recipe, servings) => { setPicking(null); act(() => call('set_menu_day', { day: picking.day, week, recipe_id: recipe.id, ...(servings ? { servings: Number(servings) } : {}) })); }} /> : null}
    </>
  );
}

function ServingsModal({ meal, week, onClose, onSaved }) {
  const { t } = useApp();
  const [servings, setServings] = useState(meal.portions);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  async function save(event) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await call('set_menu_day_servings', { day: meal.day, week, servings: Number(servings) });
      onSaved();
    } catch (problem) {
      setError(problem);
    } finally {
      setSaving(false);
    }
  }

  return <Modal title={meal.title} onClose={onClose} closeLabel={t('close')}>
    <form className="form" onSubmit={save}>
      <ErrorNote error={error} t={t} />
      <Field label={t('menu.servings')}>
        <input type="number" min="1" step="1" required data-initial-focus value={servings} disabled={saving}
          onChange={(event) => setServings(event.target.value)} />
      </Field>
      <div className="actions end">
        <button type="submit" className="btn btn-primary" disabled={saving}>{t(saving ? 'loading' : 'save')}</button>
      </div>
    </form>
  </Modal>;
}

function PickModal({ picking, onClose, onPick }) {
  const { t } = useApp();
  const [query, setQuery] = useState('');
  const [servings, setServings] = useState(picking.current.servings ?? '');
  const result = useAsync(() => call('find_recipes', { query, limit: 30 }), [query]);
  useCopilotContext(() => ({ editors: [{ kind: 'menu-pick', object_id: null, dirty: !!query || String(servings) !== String(picking.current.servings ?? ''), fields: { day: picking.day, query, servings } }] }));
  return (
    <Modal title={`${t(`day.${picking.day}`)} · ${t('menu.choose')}`} onClose={onClose}>
      <div className="form">
        <Field label={t('recipes.search')}><input type="search" value={query} onChange={(e) => setQuery(e.target.value)} /></Field>
        <Field label={t('menu.servings')}><input type="number" min="1" value={servings} onChange={(e) => setServings(e.target.value)} /></Field>
        <ul className="pick">
          {(result.data?.recipes ?? []).map((r) => <li key={r.id}><button onClick={() => onPick(r, servings)}><b>{r.title}</b><small className="muted">{r.totalMin ? `${r.totalMin} min` : ''}{r.servings ? ` · ${r.servings} p.` : ''}</small></button></li>)}
        </ul>
      </div>
    </Modal>
  );
}
