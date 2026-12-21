import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { makeT } from './i18n.js';
import { call } from './api.js';
import { Frame, Icon } from './components/ui.jsx';
import Today from './screens/Today.jsx';
import Recipes from './screens/Recipes.jsx';
import ImportScreen from './screens/Import.jsx';
import Pantry from './screens/Pantry.jsx';
import Menu from './screens/Menu.jsx';
import Shopping from './screens/Shopping.jsx';
import Prices from './screens/Prices.jsx';
import Settings from './screens/Settings.jsx';
import { applyTheme } from './theme.js';
import { parseRoute } from './family.js';
import { useCopilotRefresh } from './copilot-hooks.js';
import { useGestures } from './gestures.js';

const Ctx = createContext(null);
export const useApp = () => useContext(Ctx);

export const NAV = ['today', 'recipes', 'menu', 'pantry', 'shopping', 'prices', 'import', 'settings'];
const PHONE = ['today', 'recipes', 'pantry', 'shopping'];

const parseHash = () => parseRoute(location, NAV);

export default function App() {
  const [route, setRoute] = useState(parseHash);
  const [lang, setLangState] = useState(() => { try { return localStorage.getItem('cookhoard.lang') || 'es'; } catch { return 'es'; } });
  const [toasts, setToasts] = useState([]);
  const [counts, setCounts] = useState({});
  const [view, setView] = useState('');          // which panel a phone shows over the content
  const [nav, setNav] = useState(false);
  const [side, setSide] = useState(null);
  const t = useMemo(() => makeT(lang), [lang]);

  useEffect(() => { const onHash = () => { setRoute(parseHash()); setNav(false); document.querySelector('.h-rueda')?.scrollTo(0, 0); }; window.addEventListener('hashchange', onHash); return () => window.removeEventListener('hashchange', onHash); }, []);
  useEffect(() => { document.documentElement.lang = lang; }, [lang]);
  useEffect(() => {
    if (!route.fromFamily) return;
    const url = new URL(location.href);
    url.searchParams.delete('family');
    history.replaceState(history.state, '', url);
  }, [route]);
  useEffect(() => { call('settings_get').then((s) => { if (s.lang && s.lang !== lang) { setLangState(s.lang); try { localStorage.setItem('cookhoard.lang', s.lang); } catch { /* ignore */ } } }).catch(() => {}); /* eslint-disable-next-line */ }, []);

  const go = useCallback((screen, ...params) => { location.hash = `#/${[screen, ...params].map(encodeURIComponent).join('/')}`; }, []);
  /** `action`: { label, run } — the way back of what has just been done. */
  const toast = useCallback((message, tone = 'ok', action = null) => {
    const id = Math.random().toString(36).slice(2);
    setToasts((list) => [...list, { id, message, tone, action }]);
    setTimeout(() => setToasts((list) => list.filter((x) => x.id !== id)), action ? 8000 : 5000);
  }, []);
  const setLang = useCallback((next) => { setLangState(next); try { localStorage.setItem('cookhoard.lang', next); } catch { /* ignore */ } call('settings_set', { settings: { lang: next } }).catch(() => {}); }, []);
  const refreshCounts = useCallback(() => {
    call('today_overview', { dinners: 1 }).then((v) => setCounts({ import: v.drafts_pending + v.review_queue, shopping: v.shopping_to_buy, pantry: v.pantry_items, recipes: v.recipe_count })).catch(() => {});
  }, []);
  useEffect(() => { refreshCounts(); }, [route.screen, refreshCounts]);
  useCopilotRefresh(refreshCounts);   // the side counts follow what the assistant did

  const value = useMemo(() => ({ t, lang, setLang, go, route, toast, refreshCounts, counts }), [t, lang, setLang, go, route, toast, refreshCounts, counts]);
  const frame = useMemo(() => ({ side, view, setView, openSide: () => setNav(true) }), [side, view]);
  useGestures({ t, lang, go, toast, refreshCounts });
  const Screen = { today: Today, recipes: Recipes, import: ImportScreen, pantry: Pantry, menu: Menu, shopping: Shopping, prices: Prices, settings: Settings }[route.screen];
  const cooking = route.screen === 'recipes' && route.params[1] === 'cook';
  const dark = () => document.documentElement.dataset.theme !== 'light';
  const link = (id) => (
    <a key={id} href={`#/${id}`} className="h-fila" aria-current={route.screen === id ? 'true' : undefined}>
      <Icon name={id} /><span className="h-crece">{t(`nav.${id}`)}</span>{counts[id] ? <small>{counts[id]}</small> : null}
    </a>
  );

  if (cooking) return <Ctx.Provider value={value}><Screen key="cook" /></Ctx.Provider>;
  return (
    <Ctx.Provider value={value}>
      <Frame.Provider value={frame}>
        <div className="h-app" data-ve={nav ? 'lateral' : view || undefined}>
          <header className="h-barra h-arriba">
            <button className="h-btn h-btn-0 h-btn-i only-narrow" onClick={() => setNav(!nav)} aria-label={t('nav.more')} aria-expanded={nav}><Icon name={nav ? 'x' : 'bars'} size={18} /></button>
            <a className="brand" href="#/today"><i className="h-canal" /><b>Cook</b></a>
            <span className="h-crece" />
            <button className="h-btn find" onClick={() => window.hoardGestures?.palette?.({ things: [] })} aria-label={t('nav.find')}><Icon name="search" /><span>{t('nav.find')}</span><kbd>Ctrl K</kbd></button>
            <button className="h-btn h-btn-0 h-btn-i" onClick={() => applyTheme(dark() ? 'light' : 'dark')} aria-label={t('settings.theme')} title={t('settings.theme')}><Icon name="theme" /></button>
          </header>
          <aside className="h-lateral h-panel" aria-label="Cook">
            <nav>{NAV.map(link)}</nav>
            <div ref={setSide} onClick={(event) => { if (event.target.closest('.h-fila')) setNav(false); }} />
          </aside>
          {route.invalid ? (
            <main className="h-centro" id="main"><div className="h-vacio" role="status"><b>{t('family.missing')}</b><button className="h-btn" onClick={() => go(route.screen)}>{t('family.back')}</button></div></main>
          ) : <Screen key={route.screen} />}
          <nav className="tabbar h-barra h-abajo" aria-label="Cook">
            {PHONE.map((id) => <a key={id} href={`#/${id}`} aria-current={route.screen === id ? 'page' : undefined}><Icon name={id} size={20} /><span>{t(`nav.${id}`)}</span></a>)}
          </nav>
        </div>
        <div className="toasts" aria-live="polite">{toasts.map((x) => (
          <div key={x.id} className={`h-toast h-suelto ${x.tone === 'danger' || x.tone === 'warn' ? 'toast-x' : ''}`} role="status"><span className="h-crece">{x.message}</span>
            {x.action ? <button className="h-btn h-btn-0 h-btn-s" onClick={() => { setToasts((list) => list.filter((y) => y.id !== x.id)); x.action.run(); }}>{x.action.label}</button> : null}</div>
        ))}</div>
      </Frame.Provider>
    </Ctx.Provider>
  );
}
