import React, { useEffect, useMemo, useState } from 'react';
import { call } from '../api.js';
import { useApp } from '../App.jsx';
import { useAsync, useLiveRefresh } from '../hooks.js';
import { Block, Datum, Empty, ErrorNote, Field, Icon, Modal, Page, Segmented, SideGroup, SideRow, Spinner, Stars, Stepper, Tools, moveRows, useNarrow } from '../components/ui.jsx';
import { ExpiryBadge, Meta, RecipeThumb } from '../components/shared.jsx';
import CookingMode from '../components/CookingMode.jsx';
import RecipeMemory from '../components/RecipeMemory.jsx';
import RecipeMenuPlan from '../components/RecipeMenuPlan.jsx';
import RecipeStockCheck from '../components/RecipeStockCheck.jsx';
import { useCopilotContext } from '../copilot-hooks.js';
import { fmtDate, fmtMinutes, fmtMoney, fmtQty } from '../format.js';
import { clipFields } from '../copilot-context.js';
import { FamilyLinks, FamilyRelated, FamilySourceLink, useFamilyArrival } from '../family.js';
import { thing } from '../gestures.js';
import { Now, Proposed, leaves, thingUri, useProposed, withNew } from '../proposals.jsx';

export default function Recipes() {
  const { route } = useApp();
  const [id, mode, requestedServings] = route.params;
  if (id === 'history' && !mode) return <CookingHistory />;
  if (id && mode === 'cook') return <CookingScreen key={id} id={id} requestedServings={requestedServings} />;
  if (id) return <RecipeDetail key={id} id={id} />;
  return <RecipeList />;
}

// ───────────────────────────── list ─────────────────────────────

const DIETS = ['vegetariano', 'vegano', 'sin_gluten', 'sin_lactosa'];
const SOURCES = ['all', 'own', 'video', 'url', 'text', 'seed'];

// What the list shows survives opening a recipe and coming back.
const kept = { query: '', minutes: 0, diets: [], source: 'all', saved: false, chosen: null };
function useKept(key) {
  const [value, setValue] = useState(kept[key]);
  return [value, (next) => { kept[key] = next; setValue(next); }];
}

function RecipeList() {
  const { t, lang, go } = useApp();
  const narrow = useNarrow();
  const [query, setQuery] = useKept('query');
  const [minutes, setMinutes] = useKept('minutes');
  const [diets, setDiets] = useKept('diets');
  const [source, setSource] = useKept('source');
  const [saved, setSaved] = useKept('saved');
  const [chosen, setChosen] = useKept('chosen');
  const [debounced, setDebounced] = useState(query);
  useEffect(() => { const id = setTimeout(() => setDebounced(query), 250); return () => clearTimeout(id); }, [query]);
  const result = useAsync(() => call('find_recipes', {
    query: debounced, limit: 100, ...(minutes ? { max_minutes: minutes } : {}), ...(diets.length ? { diet: diets } : {}), ...(source !== 'all' ? { source } : {}), ...(saved ? { saved_only: true } : {}),
  }), [debounced, minutes, diets.join(','), source, saved]);
  const rows = result.data?.recipes ?? [];
  const active = [minutes, saved, source !== 'all', ...diets].filter(Boolean).length;
  const picked = rows.find((r) => r.id === chosen) ?? rows[0] ?? null;
  const clear = () => { setQuery(''); setMinutes(0); setDiets([]); setSource('all'); setSaved(false); };
  useLiveRefresh(() => { result.reload(); });
  useCopilotContext(() => ({ view: { filters: Object.fromEntries(Object.entries({ query: debounced, max_minutes: minutes, diet: diets.length ? diets : '', source: source === 'all' ? '' : source, saved_only: saved }).filter(([, v]) => v)), selected: picked?.id } }));

  return (
    <Page title={t('recipes')} count={result.data ? result.data.total : ''} sideLabel={active ? t('recipes.filtersOn', { n: active }) : t('recipes.filters')}
      search={<input type="search" className="h-campo" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('recipes.search')} aria-label={t('recipes.search')} />}
      tools={<Tools label={t('more')} items={[{ icon: 'clock', label: t('cookhist.open'), onClick: () => go('recipes', 'history') }, { primary: true, icon: 'plus', label: t('recipes.new'), onClick: () => go('import') }]} />}
      side={<>
        <SideGroup label={t('recipes.time')}>{[20, 40, 60].map((m) => <SideRow key={m} on={minutes === m} onClick={() => setMinutes(minutes === m ? 0 : m)}>{t(`time.${m}`)}</SideRow>)}</SideGroup>
        <SideGroup label={t('recipes.diet')}>{DIETS.map((d) => <SideRow key={d} on={diets.includes(d)} onClick={() => setDiets(diets.includes(d) ? diets.filter((x) => x !== d) : [...diets, d])}>{t(`diet.${d}`)}</SideRow>)}</SideGroup>
        <SideGroup label={t('recipes.source')}>
          <SideRow on={saved} onClick={() => setSaved(!saved)}>{t('recipes.saved')}</SideRow>
          {SOURCES.map((x) => <SideRow key={x} on={source === x} onClick={() => setSource(x)}>{t(`source.${x}`)}</SideRow>)}
        </SideGroup>
      </>}
      inspector={!narrow && rows.length ? <RecipePeek key={picked?.id} id={picked?.id} /> : null}>
      <ErrorNote error={result.error} onRetry={result.reload} t={t} />
      {!result.data && result.loading ? <Spinner label={t('loading')} /> : null}
      {result.data && rows.length === 0 ? <Empty title={t('recipes.none')}>{active || query ? <button className="h-btn" onClick={clear}>{t('recipes.clear')}</button> : null}</Empty> : null}
      {rows.length ? <table className="h-tabla" onKeyDown={moveRows}>
        <thead className="wide-only"><tr><th>{t('today.dish')}</th><th>{t('recipes.source')}</th><th className="num">{t('recipes.time')}</th><th className="num">{t('recipe.servings')}</th><th className="num">{t('recipes.times')}</th><th className="num">{t('cooked.rating')}</th></tr></thead>
        <tbody>{rows.map((r) => (
          <tr key={r.id} data-row tabIndex={0} aria-selected={!narrow && r.id === picked.id} {...thing('recipe', r.id, r.title)} onFocus={() => setChosen(r.id)}
            onClick={() => { if (narrow) go('recipes', r.id); else setChosen(r.id); }} onDoubleClick={() => go('recipes', r.id)} onKeyDown={(e) => { if (e.key === 'Enter') go('recipes', r.id); }}>
            <td className="wide-cell"><b>{r.title}</b><span className="sub-line">{[fmtMinutes(r.totalMin), r.diet?.map((d) => (DIETS.includes(d) ? t(`diet.${d}`) : d)).join(', ')].filter(Boolean).join(', ')}</span></td>
            <td className="wide-only">{r.source?.kind ? t(`source.${r.source.kind}`) : ''}</td>
            <td className="num wide-only">{fmtMinutes(r.totalMin)}</td>
            <td className="num wide-only">{r.servings ?? ''}</td>
            <td className="num wide-only">{r.cooked_count || ''}</td>
            <td className="num">{r.rating ? String(r.rating).replace('.', lang === 'es' ? ',' : '.') : ''}</td>
          </tr>
        ))}</tbody>
      </table> : null}
    </Page>
  );
}

/** The recipe chosen in the list: enough to decide. */
function RecipePeek({ id }) {
  const { t, lang, go } = useApp();
  const recipe = useAsync(() => (id ? call('get_recipe', { recipe_id: id }) : null), [id]);
  const pantry = useAsync(() => (id ? call('pantry_list', {}) : null), [id]);
  const r = recipe.data;
  if (!id) return <div className="h-vacio">{t('recipes.pick')}</div>;
  if (recipe.error) return <ErrorNote error={recipe.error} onRetry={recipe.reload} t={t} />;
  if (!r) return <Spinner />;
  const have = new Set((pantry.data?.items ?? []).map((i) => i.id));
  return <>
    <RecipeThumb recipe={r} className="sheet-photo" />
    <Block>
      <p className="block-title">{r.title}</p>
      <Meta minutes={r.totalMin} servings={r.servings} />
      <div className="buttons"><button className="h-btn h-btn-1" onClick={() => go('recipes', id)}>{t('today.openRecipe')}</button><button className="h-btn" onClick={() => go('recipes', id, 'cook')}><Icon name="cook" />{t('recipe.cook')}</button></div>
      {r.description ? <p className="muted" style={{ marginTop: 10, lineHeight: '19px' }}>{r.description}</p> : null}
    </Block>
    <Block title={t('recipe.ingredients')} extra={pantry.data ? <span className="muted">{t('recipe.haveCount', { n: r.ingredients.filter((i) => have.has(i.ingredientId)).length, total: r.ingredients.length })}</span> : null}>
      <ul className="lines">{r.ingredients.map((i, n) => <li key={n}><span className={have.has(i.ingredientId) || !pantry.data ? '' : 'muted'}>{i.name}</span><span className="muted">{have.has(i.ingredientId) || !pantry.data ? `${i.quantity ? fmtQty(i.quantity, lang) : ''} ${i.unit ?? ''}` : t('today.missing')}</span></li>)}</ul>
    </Block>
    {r.cost?.total ? <Block><Datum label={t('recipe.cost')}>{t('recipe.costLine', { total: fmtMoney(r.cost.total, lang), each: fmtMoney(r.cost.per_serving, lang) })}{r.cost.complete ? '' : ' *'}</Datum></Block> : null}
  </>;
}

// ───────────────────────────── cooking history ─────────────────────────────

const HISTORY_LIMITS = [20, 50, 100];
// Local date and time of the record (the moment it was saved), so a late dinner keeps its own day.
const fmtLocal = (iso, lang, options) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? String(iso || '') : (options.hour ? d.toLocaleTimeString : d.toLocaleDateString).call(d, lang === 'es' ? 'es-ES' : 'en-GB', options);
};

function CookingHistory() {
  const { t, lang, go } = useApp();
  const [limit, setLimit] = useState(20);
  const history = useAsync(() => call('cooking_history', { limit }), [limit]);
  const rows = history.data?.cooking ?? [];
  const total = history.data?.total ?? rows.length;
  useLiveRefresh(() => { history.reload(); });
  useCopilotContext(() => ({ view: { cooking_history: { limit, shown: rows.length, total } } }));
  const fmtNum = (n) => String(n).replace('.', lang === 'es' ? ',' : '.');

  return (
    <Page title={t('cookhist.title')} count={history.data ? (total > rows.length ? t('cookhist.latest', { n: rows.length, total }) : t('cookhist.all', { total })) : ''} back={{ go: () => go('recipes'), label: t('recipes') }}
      tools={<><Segmented label={t('cookhist.limit')} value={limit} onChange={setLimit} options={HISTORY_LIMITS.map((n) => ({ value: n, label: String(n) }))} />
        <Tools label={t('more')} items={[{ label: t('cookhist.refresh'), onClick: history.reload, disabled: history.loading, menu: true }]} /></>}>
      <ErrorNote error={history.error} onRetry={history.reload} t={t} />
      {!history.data && history.loading ? <Spinner label={t('loading')} /> : null}
      {history.data && rows.length === 0 ? <Empty>{t('cookhist.none')}</Empty> : null}
      {rows.length ? (
        <table className="h-tabla cook-history" onKeyDown={moveRows}>
          <thead className="wide-only"><tr><th>{t('cookhist.when')}</th><th>{t('today.dish')}</th><th>{t('cooked.notes')}</th><th className="num">{t('recipe.servings')}</th><th className="num">{t('recipes.time')}</th><th>{t('cooked.rating')}</th></tr></thead>
          <tbody>{rows.map((m) => {
            const gone = m.recipe_title === null || m.recipe_title === undefined;
            const made = m.servingsMade !== undefined && m.servingsMade !== null ? `${fmtNum(m.servingsMade)}${m.servingsEaten !== undefined && m.servingsEaten !== null ? ` (${t('cookhist.eaten', { n: fmtNum(m.servingsEaten) })})` : ''}` : '';
            const repeat = m.wouldRepeat === true ? t('cookhist.repeatYes') : m.wouldRepeat === false ? t('cookhist.repeatNo') : '';
            return (
              <tr key={m.id} data-make-id={m.id} data-row tabIndex={0} {...(gone ? {} : thing('recipe', m.recipeId, m.recipe_title))} onClick={() => { if (!gone) go('recipes', m.recipeId); }} onKeyDown={(e) => { if (e.key === 'Enter' && !gone) go('recipes', m.recipeId); }}>
                <td title={fmtLocal(m.createdAt, lang, { hour: '2-digit', minute: '2-digit' })}>{fmtLocal(m.createdAt, lang, { day: 'numeric', month: 'short', year: 'numeric' })}</td>
                <td>{gone ? <span title={`${t('cookhist.unavailableHint')} ${m.recipeId}`}>{t('cookhist.unavailable')}</span> : <b title={t('cookhist.currentTitle')}>{m.recipe_title}</b>}<span className="sub-line">{[m.notes, repeat].filter(Boolean).join('. ')}</span></td>
                <td className="wide-only wide-cell" title={m.notes || undefined}>{[m.notes || '', repeat].filter(Boolean).join('. ') || <span className="muted">{t('cookhist.noNotes')}</span>}</td>
                <td className="num wide-only">{made}</td>
                <td className="num wide-only">{m.timeTakenMin !== undefined && m.timeTakenMin !== null ? t('cookhist.minutes', { n: m.timeTakenMin }) : ''}</td>
                <td>{m.rating ? <Stars value={m.rating} /> : <span className="muted wide-only">{t('cookhist.unrated')}</span>}</td>
              </tr>
            );
          })}</tbody>
        </table>
      ) : null}
    </Page>
  );
}

// ───────────────────────────── detail ─────────────────────────────

function RecipeDetail({ id }) {
  const { t, lang, go, toast, route, refreshCounts } = useApp();
  const recipe = useAsync(() => call('get_recipe', { recipe_id: id }), [id]);
  const pantry = useAsync(() => call('pantry_list', {}), []);
  const r = recipe.data;
  const arrival = useFamilyArrival(route.fromFamily, r?.title, (title) => toast(t('family.arrived', { title })));
  const base = r?.servings ?? null;
  const [servings, setServings] = useState(null);
  const [cooked, setCooked] = useState(false);
  const [shoppingBusy, setShoppingBusy] = useState(false);
  const [shoppingError, setShoppingError] = useState(null);
  const [shoppingUpdated, setShoppingUpdated] = useState(false);
  useEffect(() => { if (r) setServings(r.servings ?? null); }, [r?.id]); // eslint-disable-line
  const factor = base && servings ? servings / base : 1;
  const cost = useAsync(() => (r && servings && base && servings !== base ? call('recipe_cost', { recipe_id: id, servings }) : Promise.resolve(null)), [id, servings, r?.id]);
  const uri = thingUri('recipe', id);
  const waiting = useProposed(uri);
  const pantryById = useMemo(() => new Map((pantry.data?.items ?? []).map((i) => [i.id, i])), [pantry.data]);
  useLiveRefresh(() => { recipe.reload(); pantry.reload(); });
  useCopilotContext(() => ({ view: { ...(base && servings && servings !== base ? { servings: { shown: servings, base } } : {}) } }));

  const back = { go: () => go('recipes'), label: t('recipes') };
  if (!r) return (
    <Page title={t('recipes')} back={back}>
      {recipe.error?.status === 404 ? <Empty title={t('family.missing')}><button className="h-btn" onClick={() => go('recipes')}>{t('family.back')}</button></Empty>
        : recipe.error ? <ErrorNote error={recipe.error} onRetry={recipe.reload} t={t} /> : <Spinner label={t('loading')} />}
    </Page>
  );
  const shownCost = cost.data ?? r.cost;
  const own = r.own;
  const source = r.source?.url || r.sourceUrl;

  const addMissing = async () => {
    setShoppingBusy(true);
    setShoppingError(null);
    try {
      const result = await call('recipe_shopping_add', { recipe_id: id, ...(base && servings ? { servings } : {}) });
      if (result.added.length) {
        setShoppingUpdated(true);
        refreshCounts();
        toast(t('recipe.added', { n: result.added.length }));
      } else if (!result.needs_check.length) {
        toast(t('stock.shoppingNothing'));
      }
      if (result.needs_check.length) toast(t('cooked.pantryCheck', { names: result.needs_check.join(', ') }), 'warn');
    } catch (error) {
      setShoppingError(error);
    } finally {
      setShoppingBusy(false);
    }
  };
  const toggleSaved = async () => { await call('set_recipe_saved', { recipe_id: id, saved: !r.saved }); recipe.reload(); };
  async function importRelated({ tool, uri }) {
    const { draft } = await call(tool, { uri });
    refreshCounts();
    go('import', 'drafts', draft.id);
  }
  const remove = async () => { if (window.confirm(t('recipe.delete.confirm'))) { await call('delete_recipe', { recipe_id: id }); go('recipes'); } };

  const seen = new Map();
  const lines = withNew(r.ingredients.map((i) => { const n = (seen.get(i.ingredientId) ?? 0) + 1; seen.set(i.ingredientId, n); return { ...i, line: n > 1 ? `${i.ingredientId}~${n}` : i.ingredientId }; }), (i) => i.line, waiting, uri, 'ingredients');
  const steps = withNew(r.steps.map((x, i) => ({ ...x, id: x.id ?? `s${i + 1}` })), (x) => x.id, waiting, uri, 'steps');
  const at = (path) => waiting.find((c) => c.uri === uri && c.path === path);
  const history = r.cooking_history.slice().reverse();
  const nutrition = Object.entries(r.nutrition_per_serving ?? {}).filter(([, v]) => typeof v === 'number').map(([k, v]) => [t(`nutri.${k}`) === `nutri.${k}` ? k : t(`nutri.${k}`), Math.round(v)]);

  return (
    <Page title={r.title} back={back} arrivalRef={arrival} below
      tools={<Tools label={t('more')} items={[
        { primary: true, icon: 'cook', label: t('recipe.cook'), onClick: () => go('recipes', id, 'cook', ...(base && servings ? [servings] : [])) },
        { icon: 'check', label: t('recipe.markCooked'), onClick: () => setCooked(true) },
        { icon: 'star', label: r.saved ? t('recipe.unsave') : t('recipe.save'), onClick: toggleSaved, menu: true },
        { icon: 'print', label: t('recipe.print'), onClick: () => window.print(), menu: true },
        own && null, own && { icon: 'trash', label: t('delete'), onClick: remove, danger: true, menu: true },
      ]} />}
      inspector={<>
        <Block title={t('recipe.shopping')}>
          <button type="button" className="h-btn" onClick={addMissing} disabled={shoppingBusy}><Icon name="shopping" />{t('recipe.addMissing')}</button>
          {shoppingUpdated && <p style={{ marginTop: 6 }}><button type="button" className="link" onClick={() => go('shopping')}>{t('stock.shoppingOpen')}</button></p>}
          <ErrorNote error={shoppingError} onRetry={addMissing} t={t} />
          <div className="buttons"><RecipeStockCheck key={id} recipeId={id} servings={servings} base={base} /></div>
        </Block>
        <Block><RecipeMenuPlan recipeId={id} servings={servings} base={base} /></Block>
        <Block title={t('recipe.details')}>
          <Datum label={t('recipe.cost')}>{shownCost && (shownCost.total || shownCost.per_serving) ? <>{t('recipe.costLine', { total: fmtMoney(shownCost.total, lang), each: fmtMoney(shownCost.per_serving, lang) })}{shownCost.complete ? '' : ' *'}</> : <span className="muted">{t('recipe.costNone')}</span>}
            {shownCost?.missing_prices?.length ? <p className="muted small">{t('recipe.costMissing', { list: shownCost.missing_prices.join(', ') })}</p> : null}</Datum>
          <Datum label={t('recipe.source')}>{r.source?.kind ? <>{t(`source.${r.source.kind}`)}{r.source.platform ? `, ${r.source.platform}` : ''}{r.source.uploader ? ` ${t('recipe.sourceBy', { name: r.source.uploader })}` : ''}</> : null}
            {source ? <div>{source.startsWith('hoard://') ? <FamilySourceLink uri={source}>{t('recipe.open')}</FamilySourceLink> : <a href={source} target="_blank" rel="noreferrer noopener">{t('recipe.open')}</a>}</div> : null}
            {r.source?.evidence?.length ? <p className="muted small">{t('recipe.evidence', { sources: r.source.evidence.join(', ') })}</p> : null}</Datum>
          <Datum label={t('recipes.diet')}>{r.diet?.map((d) => (DIETS.includes(d) ? t(`diet.${d}`) : d)).join(', ')}</Datum>
          <Datum label={t('recipe.allergens')}>{r.allergens_detected?.join(', ')}</Datum>
          <Datum label={t('cooked.rating')}>{r.rating ? String(r.rating).replace('.', lang === 'es' ? ',' : '.') : null}</Datum>
        </Block>
        {nutrition.length ? <Block title={t('recipe.nutrition')}>{nutrition.map(([k, v]) => <Datum key={k} label={k}>{v}</Datum>)}{r.nutrition_per_serving.not_counted ? <p className="muted small">{t('recipe.notCounted', { list: r.nutrition_per_serving.not_counted.join(', ') })}</p> : null}</Block> : null}
        <Block title={t('recipe.history')} extra={r.cooked_count ? <span className="muted">{r.cooked_count === 1 ? t('recipe.cooked1') : t('recipe.cooked', { n: r.cooked_count })}</span> : null}>
          {history.length === 0 ? <p className="muted">{t('recipe.history.none')}</p> : <ul className="lines">{history.slice(0, 6).map((m) => (
            <li key={m.id}><span>{fmtDate(m.createdAt, lang, { day: 'numeric', month: 'short', year: 'numeric' })}{m.notes ? <FamilyLinks as="p" className="muted small" key={m.notes}>{m.notes}</FamilyLinks> : null}</span>{m.rating ? <Stars value={m.rating} /> : null}</li>
          ))}</ul>}
        </Block>
        <Block><RecipeMemory key={id} id={id} own={own} /></Block>
        <FamilyRelated key={r.id} recipeId={r.id} lang={lang} t={t} onImport={importRelated} />
      </>}>
      <Proposed uri={uri} lang={lang} onChange={recipe.reload} />
      <div className="desk">
        <article className="sheet" data-look="content" {...thing('recipe', id, r.title)} data-hoard-drag="off">
          <RecipeThumb recipe={r} className="sheet-photo" />
          <h2 data-proposal-path="title"><Now list={waiting} uri={uri} path="title" text>{r.title}</Now></h2>
          {r.description && !at('description') ? <FamilyLinks as="p" className="lead" key={r.description} data-proposal-path="description">{r.description}</FamilyLinks> : null}{at('description') ? <p className="lead" data-proposal-path="description"><Now list={waiting} uri={uri} path="description" text>{r.description}</Now></p> : null}
          <Meta minutes={r.totalMin}>{r.temperatureC ? <span>{t('recipe.temp', { n: r.temperatureC })}</span> : null}</Meta>
          <div className="sheet-cols">
            <section>
              <div className="ing-head"><h3>{t('recipe.ingredients')}</h3>
                {base ? <span data-proposal-path="servings"><Stepper value={servings ?? base} onChange={setServings} label={t('recipe.servings')} unit={t('recipe.servings').toLowerCase()} /><Now list={waiting} uri={uri} path="servings">{null}</Now></span> : null}</div>
              {!base ? <p className="muted small">{t('recipe.baseUnknown')}</p> : servings && servings !== base ? <p className="muted small">{t('recipe.scaled', { n: servings })}</p> : null}
              <ul className="ingredients" data-proposal-list="ingredients">
                {lines.map(({ row: i, added, id: line }) => {
                  if (added) return <li key={line} data-proposal-path={`ingredients/${encodeURIComponent(line)}`}><span className="qty"><ins>{added.after.amount}</ins></span><span><ins>{added.after.name}</ins></span></li>;
                  const p = pantryById.get(i.ingredientId);
                  const path = `ingredients/${encodeURIComponent(i.line)}`;
                  const name = <>{i.name}{i.optional ? <small> ({t('recipe.optional')})</small> : null}</>;
                  return (
                    <li key={i.line} data-proposal-path={path}>
                      <span className="qty" data-proposal-path={`${path}/amount`}><Now list={waiting} uri={uri} path={`${path}/amount`}>{i.quantity ? fmtQty(i.quantity * factor, lang) : ''} {i.unit ?? ''}</Now></span>
                      <span>{leaves(waiting, uri, path) ? <del>{name}</del> : name}</span>
                      {!pantry.data ? null : p ? <ExpiryBadge days={p.days_left} kind={p.expiry_kind} basis={p.expiry_basis} /> : <small>{t('today.missing')}</small>}
                    </li>
                  );
                })}
              </ul>
            </section>
            <section>
              <div className="ing-head"><h3>{t('recipe.steps')}</h3></div>
              <ol className="steps" data-proposal-list="steps">
                {steps.map(({ row: x, added, id: step }) => {
                  if (added) return <li key={step} data-proposal-path={`steps/${encodeURIComponent(step)}`}><div><p><ins>{added.after.text}</ins></p></div></li>;
                  const path = `steps/${encodeURIComponent(x.id)}`;
                  const changes = waiting.some((c) => c.uri === uri && c.path === `${path}/text`);
                  return (
                    <li key={x.id} data-proposal-path={path}><div>
                      {changes ? <p><Now list={waiting} uri={uri} path={`${path}/text`} text>{x.text}</Now></p> : leaves(waiting, uri, path) ? <p><del>{x.text}</del></p> : <FamilyLinks as="p" key={x.text}>{x.text}</FamilyLinks>}
                      {x.timerSec || x.temperatureC ? <small>
                        {x.timerSec ? <Now list={waiting} uri={uri} path={`${path}/minutes`} show={fmtMinutes}>{fmtMinutes(Math.round(x.timerSec / 60)) || `${x.timerSec} s`}</Now> : null}{x.timerSec && x.temperatureC ? ', ' : ''}
                        {x.temperatureC ? <Now list={waiting} uri={uri} path={`${path}/temperature`} show={(n) => t('recipe.temp', { n })}>{t('recipe.temp', { n: x.temperatureC })}</Now> : null}
                      </small> : null}
                    </div></li>
                  );
                })}
              </ol>
            </section>
          </div>
        </article>
      </div>
      {cooked ? <CookedModal recipe={r} initialServings={servings} onClose={() => setCooked(false)} onDone={() => { setCooked(false); recipe.reload(); pantry.reload(); }} /> : null}
    </Page>
  );
}

function CookedModal({ recipe, initialServings, onClose, onDone }) {
  const { t, lang, toast, refreshCounts } = useApp();
  const [made, setMade] = useState(initialServings ?? recipe.servings ?? 2);
  const [eaten, setEaten] = useState(initialServings ?? recipe.servings ?? 2);
  const [rating, setRating] = useState(0);
  const [minutes, setMinutes] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const base = initialServings ?? recipe.servings ?? 2;
  useCopilotContext(() => ({ editors: [{ kind: 'cooked-record', object_id: recipe.id, dirty: !!(rating || minutes || notes) || Number(made) !== base || Number(eaten) !== base, fields: clipFields({ servings_made: Number(made), servings_eaten: Number(eaten), rating, time_taken_min: minutes, notes }) }] }));
  const submit = async (e) => {
    e.preventDefault(); setBusy(true); setError(null);
    try {
      const usePantry = e.nativeEvent.submitter?.value === 'pantry';
      const result = await call('record_cooking', { recipe_id: recipe.id, servings_made: Number(made), servings_eaten: Number(eaten),
        ...(rating ? { rating } : {}), ...(minutes ? { time_taken_min: Number(minutes) } : {}), ...(notes ? { notes } : {}),
        ...(usePantry ? { use_pantry: true } : {}) });
      toast(result.leftovers ? t('cooked.leftovers', { n: result.leftovers.servings, date: fmtDate(result.leftovers.expiresAt, lang) }) : t('cooked.saved'));
      if (result.pantry) {
        toast(t('cooked.pantryResult', { n: result.pantry.deducted.length }));
        if (result.pantry.needs_check.length) toast(t('cooked.pantryCheck', { names: result.pantry.needs_check.join(', ') }), 'warn');
      }
      refreshCounts();
      onDone();
    } catch (err) { setError(err); setBusy(false); }
  };
  return (
    <Modal title={t('cooked.title')} onClose={onClose} closeLabel={t('close')}>
      <form onSubmit={submit} className="form">
        <div>
          <Field label={t('cooked.made')}><input type="number" min="1" value={made} onChange={(e) => setMade(e.target.value)} /></Field>
          <Field label={t('cooked.eaten')}><input type="number" min="0" max={made} step="0.5" value={eaten} onChange={(e) => setEaten(e.target.value)} /></Field>
        </div>
        <Field label={t('cooked.rating')}><Stars value={rating} onChange={setRating} /></Field>
        <Field label={t('cooked.time')}><input type="number" min="0" value={minutes} onChange={(e) => setMinutes(e.target.value)} /></Field>
        <Field label={t('cooked.notes')}><textarea rows="2" value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
        <ErrorNote error={error} t={t} />
        <div className="actions end"><button type="button" className="btn" onClick={onClose}>{t('cancel')}</button><button className="btn" type="submit" disabled={busy}>{t('save')}</button><button className="btn btn-primary" type="submit" value="pantry" disabled={busy}>{t('cooked.saveWithPantry')}</button></div>
      </form>
    </Modal>
  );
}

function CookingScreen({ id, requestedServings }) {
  const { t, go } = useApp();
  const recipe = useAsync(() => call('get_recipe', { recipe_id: id }), [id]);
  const [recording, setRecording] = useState(false);
  useLiveRefresh(() => { recipe.reload(); });
  if (recipe.error) return <ErrorNote error={recipe.error} onRetry={recipe.reload} t={t} />;
  if (!recipe.data) return <Spinner label={t('loading')} />;
  const amount = Number(requestedServings);
  const servings = recipe.data.servings > 0 && Number.isSafeInteger(amount) && amount > 0 ? amount : recipe.data.servings;
  const exit = () => go('recipes', id);
  return <>
    <CookingMode recipe={recipe.data} servings={servings} onExit={exit} onFinish={() => setRecording(true)} keyboardEnabled={!recording} />
    {recording && <CookedModal recipe={recipe.data} initialServings={servings} onClose={() => setRecording(false)} onDone={exit} />}
  </>;
}
