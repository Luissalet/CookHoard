import React, { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

const PATHS = {
  today: 'M3 11l9-8 9 8M5 10v10h5v-6h4v6h5V10',
  recipes: 'M5 4h11a3 3 0 013 3v13H8a3 3 0 01-3-3V4zM5 17a3 3 0 013-3h11',
  import: 'M12 3v12m0 0l-4-4m4 4l4-4M4 17v3h16v-3',
  pantry: 'M6 3h12v18H6V3zM6 10h12M9 6v1.5M9 13v3',
  menu: 'M4 6h16v14H4V6zM4 10h16M8 3v4M16 3v4',
  shopping: 'M3 4h2l2.4 11h10.2L20 7H6.2M9 20a1 1 0 100-2 1 1 0 000 2zm8 0a1 1 0 100-2 1 1 0 000 2z',
  prices: 'M3 12l9-9h8v8l-9 9-8-8zM16 8h.01',
  settings: 'M4 7h10M18 7h2M4 17h2M10 17h10M14 5v4M8 15v4',
  more: 'M5 12h.01M12 12h.01M19 12h.01', bars: 'M4 7h16M4 12h16M4 17h16', theme: 'M12 4a8 8 0 100 16 8 8 0 000-16zM12 4v16',
  plus: 'M12 5v14M5 12h14', check: 'M5 12l5 5 9-10', x: 'M6 6l12 12M18 6L6 18', clock: 'M12 7v5l3 2M12 21a9 9 0 100-18 9 9 0 000 18z',
  left: 'M15 5l-7 7 7 7', right: 'M9 5l7 7-7 7', search: 'M11 4a7 7 0 100 14 7 7 0 000-14zm9 16l-4-4',
  copy: 'M8 8h11v12H8V8zM5 16V4h11', print: 'M7 9V3h10v6M7 17H5v-6h14v6h-2M7 14h10v7H7v-7z', trash: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13', edit: 'M4 20h4L19 9l-4-4L4 16v4z', link: 'M10 14a4 4 0 005 0l3-3a4 4 0 00-5-5l-1 1M14 10a4 4 0 00-5 0l-3 3a4 4 0 005 5l1-1',
  star: 'M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9L12 3z', timer: 'M9 3h6M12 8v5l3 2M12 21a8 8 0 100-16 8 8 0 000 16z', up: 'M6 15l6-6 6 6', down: 'M6 9l6 6 6-6',
  warn: 'M12 4l9 16H3L12 4zM12 10v4M12 17h.01', info: 'M12 21a9 9 0 100-18 9 9 0 000 18zM12 11v5M12 8h.01', play: 'M7 5l12 7-12 7V5z', pause: 'M8 5v14M16 5v14', cook: 'M4 12h16v2a6 6 0 01-6 6h-4a6 6 0 01-6-6v-2zM8 8c0-1.5 1-1.5 1-3M12 8c0-1.5 1-1.5 1-3M16 8c0-1.5 1-1.5 1-3',
  video: 'M4 6h11v12H4V6zM15 10l5-3v10l-5-3', receipt: 'M6 3h12v18l-3-2-3 2-3-2-3 2V3zM9 8h6M9 12h6', text: 'M5 6h14M5 11h14M5 16h9', pin: 'M9 4h6l-1 6 3 3H7l3-3-1-6zM12 13v7', camera: 'M4 8h4l2-3h4l2 3h4v11H4V8zM12 10a3.5 3.5 0 100 7 3.5 3.5 0 000-7z',
};

export function Icon({ name, size = 16, className = '' }) {
  return (
    <svg className={`icon ${className}`} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={name === 'more' ? 2.8 : 1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={PATHS[name] ?? PATHS.info} />
    </svg>
  );
}

// ───────────────────────────── the frame ─────────────────────────────

/** What a screen needs from the frame: where its filters go (the side panel) and which panel a phone shows. */
export const Frame = createContext({ side: null, view: '', setView: () => {}, openSide: () => {} });

export function useNarrow() {
  const query = '(max-width: 760px)';
  const [narrow, setNarrow] = useState(() => window.matchMedia(query).matches);
  useEffect(() => { const media = window.matchMedia(query); const on = () => setNarrow(media.matches); media.addEventListener('change', on); return () => media.removeEventListener('change', on); }, []);
  return narrow;
}

/**
 * One screen of the app: the tool bar with its name, the content that scrolls and, when it has them, filters in the side panel,
 * a detail panel and a line of facts at the foot. On a phone the detail takes the whole screen while `detail` is set, and with `below`
 * it goes under the content otherwise.
 */
export function Page({ title, count, back, tools, search, side, sideLabel, inspector, below, detail, onCloseDetail, status, children, arrivalRef, className = '' }) {
  const { side: holder, setView, openSide } = useContext(Frame);
  const narrow = useNarrow();
  const under = narrow && below && !detail;
  useLayoutEffect(() => { setView(detail ? 'inspector' : ''); return () => setView(''); }, [detail, setView]);
  return (
    <>
      {side && holder ? createPortal(side, holder) : null}
      <main className={`h-centro ${className}`} id="main">
        <div className="h-herr" ref={arrivalRef} tabIndex={arrivalRef ? -1 : undefined}>
          {back ? <button className="h-btn h-btn-0 h-btn-i" onClick={back.go} aria-label={back.label} title={back.label}><Icon name="left" /></button> : null}
          <h1 className="page-title">{title}{count !== undefined && count !== null ? <small>{count}</small> : null}</h1>
          {search}
          <span className="h-crece" />
          {side && sideLabel ? <button className="h-btn only-narrow" onClick={openSide}>{sideLabel}</button> : null}
          {tools}
        </div>
        <div className="h-rueda">{children}{under ? <div className="under">{inspector}</div> : null}</div>
      </main>
      {inspector && !under ? <aside className="h-inspector h-panel">{onCloseDetail ? <button className="h-btn h-btn-0 only-narrow detail-back" onClick={onCloseDetail}><Icon name="left" />{title}</button> : null}{inspector}</aside> : null}
      {status ? <footer className="h-estado h-barra h-abajo">{status}</footer> : null}
    </>
  );
}

/** A group of the side panel: a label and rows that filter or open something. */
export function SideGroup({ label, children }) {
  return <section className="side-group" aria-label={label}><h2>{label}</h2>{children}</section>;
}
export function SideRow({ on, onClick, count, icon, children }) {
  return <button className="h-fila" aria-pressed={!!on} onClick={onClick}>{icon ? <Icon name={icon} /> : null}<span className="h-crece">{children}</span>{count !== undefined && count !== null ? <small>{count}</small> : null}</button>;
}

/** A block of the detail panel. */
export function Block({ title, extra, children, className = '' }) {
  return <section className={`block ${className}`}>{title ? <header><h2>{title}</h2>{extra}</header> : null}{children}</section>;
}
export function Datum({ label, children }) {
  return children === null || children === undefined || children === '' || children === false ? null : <div className="datum"><span>{label}</span><div>{children}</div></div>;
}

// ───────────────────────────── menus and tools ─────────────────────────────

/** A «…» button with a menu. items: { label, icon, onClick, danger, disabled, hint } or null for a line. */
export function MoreMenu({ items, label, small }) {
  const [at, setAt] = useState(null);
  const button = useRef(null);
  const menu = useRef(null);
  const rows = items.filter((item) => item !== undefined && item !== false);
  useEffect(() => {
    if (!at) return;
    const node = menu.current;
    const box = node.getBoundingClientRect();
    node.style.left = `${Math.max(8, Math.min(at.right - box.width, innerWidth - box.width - 8))}px`;
    node.style.top = `${at.bottom + 4 + box.height > innerHeight ? Math.max(8, at.top - box.height - 4) : at.bottom + 4}px`;
    node.querySelector('button:not(:disabled)')?.focus();
    const away = (event) => { if (!node.contains(event.target) && !button.current?.contains(event.target)) setAt(null); };
    document.addEventListener('pointerdown', away, true);
    return () => document.removeEventListener('pointerdown', away, true);
  }, [at]);
  if (!rows.some(Boolean)) return null;
  const close = () => { setAt(null); button.current?.focus(); };
  const onKey = (event) => {
    const all = [...menu.current.querySelectorAll('button:not(:disabled)')];
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (step) { event.preventDefault(); all[(all.indexOf(document.activeElement) + step + all.length) % all.length]?.focus(); }
    if (event.key === 'Escape' || event.key === 'Tab') { event.preventDefault(); event.stopPropagation(); close(); }
  };
  return (
    <>
      <button ref={button} type="button" className={`h-btn h-btn-0 h-btn-i ${small ? 'h-btn-s' : ''}`} aria-haspopup="menu" aria-expanded={!!at} aria-label={label} title={label}
        onClick={(event) => { event.stopPropagation(); setAt(at ? null : event.currentTarget.getBoundingClientRect()); }}><Icon name="more" /></button>
      {at ? createPortal(
        <div ref={menu} className="h-menu h-suelto" role="menu" aria-label={label} onKeyDown={onKey} onClick={(event) => event.stopPropagation()}>
          {rows.map((item, i) => (item === null ? <hr key={i} /> : (
            <button key={item.label} type="button" className={`h-fila ${item.danger ? 'h-btn-x' : ''}`} role="menuitem" disabled={item.disabled} onClick={() => { close(); item.onClick(); }}>
              <span className="h-crece">{item.label}</span>{item.hint ? <small>{item.hint}</small> : null}
            </button>
          )))}
        </div>, document.body) : null}
    </>
  );
}

/** The buttons of a tool bar: those with `menu` live under «…», and on a phone everything but the main one does. */
export function Tools({ items, label }) {
  const narrow = useNarrow();
  const all = items.filter(Boolean);
  const shown = all.filter((item) => item.primary || (!narrow && !item.menu));
  return (
    <>
      {shown.map((item) => (
        <button key={item.label} type="button" className={`h-btn ${item.primary ? 'h-btn-1' : ''}`} onClick={item.onClick} disabled={item.disabled} aria-expanded={item.expanded}>
          {item.icon ? <Icon name={item.icon} /> : null}{item.label}
        </button>
      ))}
      <MoreMenu label={label} items={all.filter((item) => !shown.includes(item))} />
    </>
  );
}

/** Rows moved with the arrows: put it on the list; each row has data-row and takes the focus. */
export function moveRows(event) {
  const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
  const row = event.target.closest?.('[data-row]');
  if (!step || !row || /^(INPUT|SELECT|TEXTAREA)$/.test(event.target.tagName) && event.target.type !== 'checkbox') return;
  const rows = [...event.currentTarget.querySelectorAll('[data-row]')];
  const next = rows[rows.indexOf(row) + step];
  if (next) { event.preventDefault(); next.focus(); next.scrollIntoView({ block: 'nearest' }); }
}

// ───────────────────────────── small pieces ─────────────────────────────

export function Spinner({ label }) {
  return <div className="spinner-row" role="status"><div className="h-esq" style={{ width: 160 }} /><div className="h-esq" style={{ width: 110 }} />{label ? <span className="muted">{label}</span> : null}</div>;
}

const TONES = { neutral: '', ok: 'h-ins-ok', warn: 'h-ins-on', danger: 'h-ins-x', info: '' };
export function Badge({ tone = 'neutral', children, title }) {
  return <span className={`h-ins ${TONES[tone] ?? ''}`} title={title}>{children}</span>;
}

export function Empty({ children, title }) {
  return <div className="h-vacio">{title ? <b>{title}</b> : null}<div>{children}</div></div>;
}

export function ErrorNote({ error, onRetry, t }) {
  if (!error) return null;
  const message = error.code === 'offline' || error.message === 'offline' ? t('err.offline') : error.message;
  return (
    <div className="h-aviso aviso-x" role="alert">
      <span className="h-crece">{message}</span>
      {onRetry ? <button type="button" className="h-btn h-btn-s" onClick={onRetry}>{t('retry')}</button> : null}
    </div>
  );
}

export function Note({ tone = 'info', children }) {
  return <div className={`h-aviso ${tone === 'danger' ? 'aviso-x' : tone === 'warn' ? '' : 'aviso-n'}`}><div className="h-crece">{children}</div></div>;
}

export function Segmented({ value, onChange, options, label }) {
  return (
    <div className="h-seg" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={value === o.value} onClick={() => onChange(o.value)}>{o.label}{o.count ? <small>{o.count}</small> : null}</button>
      ))}
    </div>
  );
}

export function Modal({ title, onClose, children, wide, arrivalRef, closeLabel = '×' }) {
  const ownRef = useRef(null);
  const ref = arrivalRef ?? ownRef;
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const node = ref.current;
    const previous = document.activeElement;
    const controls = () => [...node.querySelectorAll('button, input, select, textarea, a[href], [tabindex]')]
      .filter((element) => element.tabIndex >= 0 && !element.matches(':disabled') && element.getClientRects().length);
    if (!arrivalRef) {
      const items = controls();
      (items.find((item) => item.hasAttribute('data-initial-focus')) ?? items.find((item) => /^(INPUT|SELECT|TEXTAREA)$/.test(item.tagName)) ?? items[0])?.focus();
    }
    function onKey(event) {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        close.current();
      } else if (event.key === 'Tab') {
        const items = controls();
        const first = items[0], last = items.at(-1);
        const current = document.activeElement;
        if (!items.includes(current) || (event.shiftKey ? current === first : current === last)) {
          event.preventDefault();
          (event.shiftKey ? last : first)?.focus();
        }
      }
    }
    node.addEventListener('keydown', onKey);
    return () => {
      node.removeEventListener('keydown', onKey);
      if (previous?.isConnected) previous.focus({ preventScroll: true });
    };
  }, [ref, arrivalRef]);
  return createPortal(
    <>
      <div className="h-velo" onMouseDown={onClose} />
      <div className={`h-dialogo h-suelto ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true" aria-label={title} ref={ref} tabIndex={-1}>
        <header><h2>{title}</h2><button type="button" className="h-btn h-btn-0 h-btn-i h-btn-s" onClick={onClose} aria-label={closeLabel}><Icon name="x" /></button></header>
        <div className="dialog-body">{children}</div>
      </div>
    </>, document.body);
}

export function Field({ label, hint, children }) {
  return <label className="field"><span className="field-label">{label}</span><span className="field-body">{children}{hint ? <span className="field-hint">{hint}</span> : null}</span></label>;
}

export function Stars({ value = 0, onChange }) {
  return (
    <span className="stars" role={onChange ? 'radiogroup' : 'img'} aria-label={onChange ? undefined : `${value}/5`}>
      {[1, 2, 3, 4, 5].map((n) => (onChange
        ? <button key={n} type="button" className={n <= value ? 'on' : ''} onClick={() => onChange(n === value ? 0 : n)} aria-label={`${n}`}><Icon name="star" size={16} /></button>
        : <span key={n} className={n <= value ? 'on' : ''}><Icon name="star" size={12} /></span>))}
    </span>
  );
}

/** The amount of something with − and +: thumb-sized on a phone. */
export function Stepper({ value, onChange, min = 1, label, unit }) {
  return (
    <span className="stepper" role="group" aria-label={label}>
      <button type="button" onClick={() => onChange(Math.max(min, value - 1))} disabled={value <= min} aria-label="−">−</button>
      <output>{value}{unit ? <small>{unit}</small> : null}</output>
      <button type="button" onClick={() => onChange(value + 1)} aria-label="+">+</button>
    </span>
  );
}

/** Header of the screens that are a form or a document inside the content. */
export function PageHeader({ title, children, sub, arrivalRef }) {
  return <header className="page-header" ref={arrivalRef} tabIndex={arrivalRef ? -1 : undefined}><div><h2>{title}</h2>{sub ? <p className="muted">{sub}</p> : null}</div><div className="page-actions">{children}</div></header>;
}
