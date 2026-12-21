import React, { useState } from 'react';
import { addDays } from '@cookhoard/core';
import { call } from '../api.js';
import { useApp } from '../App.jsx';
import { useAsync, useLiveRefresh } from '../hooks.js';
import { Block, Datum, Empty, ErrorNote, Field, Icon, Modal, MoreMenu, Page, Segmented, Spinner, Tools, moveRows, useNarrow } from '../components/ui.jsx';
import { FamilySourceLink, useFamilyArrival } from '../family.js';
import { fmtDate, fmtMinutes, fmtMoney } from '../format.js';
import { useCopilotContext } from '../copilot-hooks.js';
import { dropZone, thing } from '../gestures.js';
import { Now, Proposed, thingUri, useProposed } from '../proposals.jsx';

import MenuShopping from './MenuShopping.jsx';
import MenuArchivePicker from '../components/MenuArchivePicker.jsx';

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
  const weekUri = state.data?.week ? thingUri('menu-day', state.data.week) : null;
  const waiting = useProposed(weekUri);
  const [archivePicker, setArchivePicker] = useState(false);
  const [servingEdit, setServingEdit] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [agendaPending, setAgendaPending] = useState(null);
  const [pinPending, setPinPending] = useState(null);
  const narrow = useNarrow();
  const [picked, setPicked] = useState(null);
  const menu = state.data?.menu;
  const archive = state.data?.menu_archive;
  const arrival = useFamilyArrival(Boolean(day) && !shopping, menu?.days[day - 1]?.title, (title) => {
    if (route.fromFamily) toast(t('family.arrived', { title }));
  });
  useLiveRefresh(() => { state.reload(); cost.reload(); });
  useCopilotContext(() => ({ view: { ...(picking ? { picking_day: picking.day } : {}) } }));

  const act = async (fn, ok) => {
    setBusy(true); setError(null);
    try { await fn(); if (ok) toast(ok); await state.reload(); refreshCounts(); } catch (err) { setError(err); }
    setBusy(false);
  };
  const plan = () => act(() => call('plan_week', { week }));
  const change = (day) => act(() => call('change_menu_day', { day, week }));
  const addMissing = () => act(() => call('add_menu_missing', { week }), t('menu.added'));
  /** The week against the agenda and what expires: the answer comes as a proposal, shown on the days themselves. */
  const fit = () => act(async () => {
    const out = await call('menu_fit_week', { week });
    document.dispatchEvent(new CustomEvent('cook-proposed'));
    if (!out.changes.length) toast(out.agenda_read ? t('menu.fitNothing') : t('menu.fitNoAgenda'));
  });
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

  async function moveMeal(toDay, from = moving) {
    setBusy(true);
    setError(null);
    try {
      const result = await call('swap_menu_days', { from_day: from, to_day: toDay, week });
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

  const back = { go: () => go('menu', 'date', date), label: t('menu.backToWeek') };
  if (shopping) return (
    <Page title={t('menu.dayShopping')} back={back}>
      <ErrorNote error={state.error} onRetry={state.reload} t={t} />
      {!state.data && state.loading && <Spinner label={t('loading')} />}
      {state.data && (week && day && menu ? <MenuShopping menu={menu} week={week} weekDate={state.data.week} focusedDay={day} /> : <Empty>{t('menu.dateUnavailable')}</Empty>)}
    </Page>
  );

  const monday = state.data?.week;
  const now = new Date();
  const todayIndex = monday && week === 'current' ? (now.getDay() + 6) % 7 + 1 : null;
  const chosen = menu ? picked ?? (day >= 1 && day <= 7 ? day : narrow ? null : todayIndex ?? 1) : null;
  /** A dish of the week or a recipe left on a day. */
  const take = (to) => ([x]) => {
    if (!week || !x) return;
    if (x.kind === 'recipe') act(() => call('set_menu_day', { day: to, week, recipe_id: x.id }), t('menu.recipePlanned', { day: t(`day.${to}`) }));
    const from = x.kind === 'menu-day' ? menu.days.findIndex((_, i) => addDays(monday, i) === x.id) + 1 : 0;
    if (from && from !== to) act(() => call('swap_menu_days', { from_day: from, to_day: to, week }), t('menu.swapped', { a: t(`day.${from}`), b: t(`day.${to}`) }));
  };
  const mealOf = (i) => {
    const d = menu.days[i - 1];
    const estimate = cost.data?.days?.[i - 1];
    return { ...d, day: i, portions: d.servings ?? (estimate?.recipe_id === d.recipeId ? estimate.servings : null), cost: estimate?.cost, pinned: pinPending?.day === i ? pinPending.pinned : Boolean(d.pinned) };
  };
  const actionsOf = (meal) => [
    { label: t('today.openRecipe'), onClick: () => go('recipes', meal.recipeId) },
    ...(week ? [
      { label: t('menu.choose'), onClick: () => setPicking({ day: meal.day, current: meal }) },
      { label: t('menu.changeOther'), onClick: () => change(meal.day), disabled: busy },
      { label: t('menu.moveMeal'), onClick: () => { setError(null); setMoving(meal.day); }, disabled: busy },
      { label: t('menu.editAmount'), onClick: () => setServingEdit({ day: meal.day, title: meal.title, portions: meal.portions ?? 2 }), disabled: busy },
      { label: t(meal.pinned ? 'menu.unpin' : 'menu.pin'), onClick: () => togglePin(meal.day, !meal.pinned), disabled: busy },
      null, { label: t('menu.dayShopping'), onClick: () => go('menu', 'date', addDays(monday, meal.day - 1), 'shopping') },
    ] : []),
  ];

  return (
    <Page title={t('menu')} count={state.data ? t('menu.week', { date: fmtDate(monday, lang, { day: 'numeric', month: 'long' }) }) : ''} below
      search={<Segmented label={t('menu.selectWeek')} value={week} options={['current', 'next'].map((value) => ({ value, label: t(`menu.week.${value}`) }))} onChange={(value) => (value === 'next' ? go('menu', 'next') : go('menu'))} />}
      tools={<Tools label={t('more')} items={[
        week && { primary: true, icon: 'menu', label: menu ? t('menu.replan') : t('menu.plan'), onClick: plan, disabled: busy },
        week && menu && { icon: 'clock', label: t('menu.fit'), onClick: fit, disabled: busy },
        week && menu && { icon: 'shopping', label: t('menu.addMissing'), onClick: addMissing, disabled: busy },
        menu && week !== 'next' && { label: t('menu.copyNextWeek'), onClick: copyToNextWeek, disabled: busy, menu: true },
        week && menu && !archive?.current && { label: t(archive ? 'menu.archiveUpdate' : 'menu.archive'), onClick: archiveMenu, disabled: busy, menu: true },
        week && state.data && { label: t('menu.archiveImport'), onClick: () => setArchivePicker(true), disabled: busy, menu: true },
      ]} />}
      inspector={state.data ? <>
        {chosen ? <Day key={chosen} meal={mealOf(chosen)} actions={actionsOf(mealOf(chosen))} week={week} busy={busy} onPin={togglePin} onServings={setServingEdit} /> : null}
        {cost.data ? <Block title={t('menu.cost')} extra={<span>{fmtMoney(cost.data.total, lang)}</span>}>
          {cost.data.budget ? <><div className="bar"><i className={cost.data.vs_budget?.over ? 'over' : ''} style={{ width: `${Math.min(100, (cost.data.total / cost.data.budget) * 100)}%` }} /></div>
            <p className={cost.data.vs_budget?.over ? 'danger' : 'muted'}>{cost.data.vs_budget?.over ? t('menu.over') : t('menu.within')} ({fmtMoney(cost.data.budget, lang)})</p></> : null}
          {cost.data.complete ? null : <p className="muted">{t('menu.partial')}</p>}
        </Block> : null}
        {week ? <Block>
          <label className="check"><input type="checkbox" checked={agendaPending ?? state.data.agenda_menu} disabled={busy} onChange={(event) => toggleAgenda(event.target.checked)} />{t('menu.agenda')}</label>
          {menu?.source_uri ? <p>{menu.source_uri.startsWith('hoard://cookhoard/menu-day/') ? <button className="link" onClick={() => go('menu', 'date', menu.source_uri.split('/').at(-1))}>{t('menu.copySource')}</button>
            : <FamilySourceLink key={menu.source_uri} uri={menu.source_uri}>{t('menu.importSource')}</FamilySourceLink>}</p> : null}
          {archive ? <p><FamilySourceLink key={archive.uri} uri={archive.uri}>{t('menu.archiveOpen')}</FamilySourceLink>{!archive.current && <span className="muted"> ({t('purchase.archiveEarlier').toLowerCase()})</span>}</p> : null}
        </Block> : null}
      </> : null}>
      {weekUri ? <Proposed uri={weekUri} lang={lang} onChange={state.reload} /> : null}
      <ErrorNote error={(!moving && error) || state.error} onRetry={state.reload} t={t} />
      {!state.data && state.loading ? <Spinner label={t('loading')} /> : null}
      {state.data && !menu ? <Empty title={t(date ? 'menu.dateUnavailable' : week === 'next' ? 'menu.nextNone' : 'menu.none')}>{week ? <button className="h-btn" onClick={plan} disabled={busy}>{t('menu.plan')}</button> : null}</Empty> : null}
      {menu ? <>
        <table className="h-tabla week" onKeyDown={moveRows}>
          <thead className="wide-only"><tr><th>{t('menu.recipeDay')}</th><th>{t('today.dish')}</th><th className="num">{t('recipe.servings')}</th><th className="num">{t('recipe.cost')}</th><th>{t('menu.fixed')}</th><th /></tr></thead>
          <tbody>{menu.days.map((_, n) => {
            const meal = mealOf(n + 1);
            const iso = addDays(monday, n);
            const price = meal.cost && (meal.cost.total > 0 || meal.cost.complete) ? `${meal.cost.complete ? '' : '≥ '}${fmtMoney(meal.cost.total, lang)}` : '';
            return (
              <tr key={n} data-row tabIndex={0} data-today={todayIndex === n + 1 ? '' : undefined} aria-selected={!narrow && chosen === n + 1} ref={day === n + 1 ? arrival : null}
                {...thing('menu-day', iso, meal.title)} {...(week ? dropZone(take(n + 1)) : {})}
                onClick={() => { if (narrow) go('recipes', meal.recipeId); else setPicked(n + 1); }} onFocus={() => { if (!narrow) setPicked(n + 1); }} onDoubleClick={() => go('recipes', meal.recipeId)} onKeyDown={(e) => { if (e.key === 'Enter' && e.target === e.currentTarget) go('recipes', meal.recipeId); }}>
                <td>{t(`day.${n + 1}`)} <span className="muted">{Number(iso.slice(8))}</span></td>
                <td className="wide-cell"><b data-proposal-path={`days/${iso}/meal`}><Now list={waiting} uri={weekUri} path={`days/${iso}/meal`}>{meal.title}</Now></b><span className="sub-line">{[meal.portions ? t('unit.servings', { n: meal.portions }) : '', price, meal.pinned ? t('menu.fixed').toLowerCase() : ''].filter(Boolean).join(', ')}</span></td>
                <td className="num wide-only"><span data-proposal-path={`days/${iso}/servings`}><Now list={waiting} uri={weekUri} path={`days/${iso}/servings`}>{meal.portions}</Now></span></td>
                <td className="num wide-only">{price || <span className="muted">{t('menu.noPrices')}</span>}</td>
                <td className="wide-only">{meal.pinned ? <Icon name="pin" size={14} /> : null}</td>
                <td className="num" onClick={(e) => e.stopPropagation()}><MoreMenu small label={t('menu.dayActions', { day: t(`day.${n + 1}`) })} items={actionsOf(meal)} /></td>
              </tr>
            );
          })}</tbody>
        </table>
        {week && <MenuShopping key={monday} menu={menu} week={week} weekDate={monday} />}
      </> : null}
      {moving && menu && <Modal title={t('menu.moveMeal')} closeLabel={t('close')} onClose={() => { setMoving(null); setError(null); }}>
        <p className="small muted">{t('menu.swapMealHint')}</p>
        <ErrorNote error={error} t={t} />
        <ul className="pick">
          {menu.days.map((meal, index) => index + 1 === moving ? null : <li key={index}>
            <button type="button" className="h-fila" disabled={busy} onClick={() => moveMeal(index + 1)}>
              <span className="h-crece">{t(`day.${index + 1}`)}</span><small>{meal.title}</small>
            </button>
          </li>)}
        </ul>
      </Modal>}
      {archivePicker && <MenuArchivePicker week={week} onClose={() => setArchivePicker(false)}
        onImported={() => { setArchivePicker(false); state.reload(); }} />}
      {servingEdit && <ServingsModal meal={servingEdit} week={week} onClose={() => setServingEdit(null)}
        onSaved={() => { setServingEdit(null); state.reload(); refreshCounts(); }} />}
      {picking ? <PickModal picking={picking} onClose={() => setPicking(null)} onPick={(recipe, servings) => { setPicking(null); act(() => call('set_menu_day', { day: picking.day, week, recipe_id: recipe.id, ...(servings ? { servings: Number(servings) } : {}) })); }} /> : null}
    </Page>
  );
}

function Day({ meal, week, busy, onPin, onServings, actions }) {
  const { t, lang, go } = useApp();
  return (
    <Block>
      <p className="muted">{t(`day.${meal.day}`)}</p>
      <p className="block-title">{meal.title}</p>
      <div className="buttons">
        <button className="h-btn" onClick={() => go('recipes', meal.recipeId, 'cook', ...(meal.servings ? [meal.servings] : []))}><Icon name="cook" />{t('recipe.cook')}</button>
        {actions.slice(0, 2).map((x) => <button key={x.label} className="h-btn" disabled={x.disabled} onClick={x.onClick}>{x.label}</button>)}
        <MoreMenu label={t('more')} items={actions.slice(2)} />
      </div>
      <div style={{ marginTop: 10 }}>
        <Datum label={t('recipe.servings')}>{meal.portions ? (week ? <button className="link" aria-label={t('menu.editServings', { servings: meal.portions })} disabled={busy} onClick={() => onServings({ day: meal.day, title: meal.title, portions: meal.portions })}>{meal.portions}</button> : meal.portions) : null}</Datum>
        <Datum label={t('recipe.cost')}>{meal.cost && (meal.cost.total > 0 || meal.cost.complete) ? `${meal.cost.complete ? '' : '≥ '}${fmtMoney(meal.cost.total, lang)}` : meal.cost ? t('menu.noPrices') : null}</Datum>
        {week ? <label className="check"><input type="checkbox" checked={meal.pinned} disabled={busy} onChange={(event) => onPin(meal.day, event.target.checked)} />{t('menu.pinHint')}</label> : null}
      </div>
    </Block>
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
    <Modal title={`${t('menu.choose')}, ${t(`day.${picking.day}`).toLowerCase()}`} onClose={onClose} closeLabel={t('close')}>
      <div className="form">
        <Field label={t('recipes.search')}><input type="search" value={query} onChange={(e) => setQuery(e.target.value)} /></Field>
        <Field label={t('menu.servings')}><input type="number" min="1" value={servings} onChange={(e) => setServings(e.target.value)} /></Field>
        <ul className="pick">
          {(result.data?.recipes ?? []).map((r) => <li key={r.id}><button className="h-fila" onClick={() => onPick(r, servings)}><span className="h-crece">{r.title}</span><small>{fmtMinutes(r.totalMin)}</small></button></li>)}
        </ul>
      </div>
    </Modal>
  );
}
