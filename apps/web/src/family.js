// The family pieces of the recipe page, both served by this app's own server:
//   - «Related across the family»: the shared <hoard-related> element, fed with the recipe's URI only. The server builds
//     the question itself (server/related.mjs: the title and the main ingredient names), so the page sends no text.
//   - «Family links»: hoard://app/type/id written in a description or a cooking note becomes a link to that item.
// Plain React.createElement (no JSX) so the Node tests can render it without a build.
import { createElement, useEffect, useRef, useState } from 'react';
import { ErrorNote, Icon, Spinner } from './components/ui.jsx';

export const RELATED_SCRIPT = '/api/family/related.js';
export const LINKS_SCRIPT = '/api/family/uri-links.js';
export const RELATED_TAG = 'hoard-related';

/** The URI of a recipe in the family (the same text server/related.mjs builds). */
export const recipeUri = (id) => 'hoard://cookhoard/recipe/'
  + encodeURIComponent(String(id)).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

/** The element's attributes: the URI, the interface language and how many entries; nothing about the recipe. */
const relatedUriAttributes = (uri, lang = 'es') => ({ uri, lang: lang === 'en' ? 'en' : 'es', limit: '6' });
export const relatedAttributes = (recipeId, lang) => relatedUriAttributes(recipeUri(recipeId), lang);

/** Loads the element's script once. */
export function loadRelatedElement(doc = globalThis.document) {
  if (!doc || globalThis.customElements?.get(RELATED_TAG)) return false;
  if (doc.querySelector(`script[src="${RELATED_SCRIPT}"]`)) return false;
  const script = doc.createElement('script');
  script.type = 'module';
  script.src = RELATED_SCRIPT;
  doc.head.append(script);
  return true;
}

let links = null;
/** The family-links module ({ enhance }), loaded once; null when this server does not serve it. The address is built at run time so the bundler leaves it alone. */
export function loadFamilyLinks() {
  if (!links) links = import(/* @vite-ignore */ LINKS_SCRIPT.slice(0)).catch(() => { links = null; return null; });
  return links;
}

export function familyRecipeSource(uri, locator) {
  if (uri.startsWith('hoard://links/link/')) return { tool: 'import_recipe_family_link', uri };
  if (uri.startsWith('hoard://kafka/document/')) {
    const fragment = locator && !uri.includes('#') ? `#${encodeURIComponent(locator)}` : '';
    return { tool: 'import_recipe_family_document', uri: uri + fragment };
  }
  return null;
}

export function FamilyRelated({ recipeId, uri, lang, t, onCount, onImport }) {
  const panel = useRef(null);
  const text = useRef(t);
  text.current = t;
  const canImport = Boolean(onImport);
  const [sources, setSources] = useState([]);
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState(null);

  useEffect(() => {
    const node = panel.current;
    let timer;
    function update() {
      clearTimeout(timer);
      const items = node.state === 'ready' ? node.data?.items ?? [] : [];
      onCount?.(items.length);
      if (canImport) {
        setSources(items.flatMap(({ uri, locator, title }) => {
          const source = familyRecipeSource(uri, locator);
          return source ? [{ ...source, title }] : [];
        }));
      }
      if (node.state === 'loading') {
        timer = setTimeout(() => {
          const message = node.shadowRoot?.querySelector('.live');
          if (message && text.current) message.textContent = text.current('family.slow');
        }, 1600);
      } else if (node.state === 'unavailable') {
        const message = node.shadowRoot?.querySelector('.note');
        const key = node.data?.reason === 'memory_unavailable' ? 'family.unavailable' : 'family.error';
        if (message && text.current) message.textContent = text.current(key);
      }
    }

    async function openRelated(event) {
      const { item, url } = event.detail;
      event.preventDefault();
      try {
        const response = await fetch('/api/family/open', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ uri: item.uri, locator: item.locator, start: true, mode: window.hoardGestures?.openMode?.() }),
        });
        const result = await response.json();
        if (response.ok && result.ok && result.opened) return;
        // A phone, or a computer that is not the Hub's, has no window to bring: the page goes there itself (hoardGestures.arrive).
        if (response.ok && result.ok && result.url && window.hoardGestures?.arrive) { window.hoardGestures.arrive(result); return; }
      } catch {
        // The resolver already supplied the corresponding browser address.
      }
      window.open(url, '_blank', 'noopener');
    }

    node.addEventListener('hoard-related-state', update);
    node.addEventListener('hoard-related-open', openRelated);
    update();
    loadRelatedElement();
    return () => {
      clearTimeout(timer);
      node.removeEventListener('hoard-related-state', update);
      node.removeEventListener('hoard-related-open', openRelated);
    };
  }, [onCount, canImport]);

  async function importSource(source) {
    setImporting(true);
    setImportError(null);
    try {
      await onImport(source);
    } catch (problem) {
      const key = `import.error.${problem.code}`;
      const message = t(key);
      setImportError(message === key ? problem : new Error(message));
    } finally {
      setImporting(false);
    }
  }

  return createElement('section', { id: 'family-related', tabIndex: -1, className: 'family-related', 'data-testid': 'family-related' },
    createElement(RELATED_TAG, { ...relatedUriAttributes(uri ?? recipeUri(recipeId), lang), ref: panel }),
    sources.length ? createElement('div', { className: 'actions family-import-actions' },
      sources.map((source) => createElement('button', {
        key: source.uri, type: 'button', className: 'btn', disabled: importing, onClick: () => importSource(source),
      }, createElement(Icon, { name: 'import', size: 16 }), createElement('span', null, t('family.importRecipe', { title: source.title }))))
    ) : null,
    importing ? createElement(Spinner, { label: t('import.link.working') }) : null,
    createElement(ErrorNote, { error: importError, t }));
}

/** Wraps static text; every family URI written in it turns into a link. `as` picks the tag. */
export function FamilyLinks({ as = 'div', children, ...rest }) {
  const ref = useRef(null);
  useEffect(() => {
    let alive = true;
    let handle;
    loadFamilyLinks().then((module) => { if (alive && module?.enhance && ref.current) handle = module.enhance(ref.current); });
    return () => { alive = false; handle?.disconnect(); };
  }, []);
  return createElement(as, { ...rest, ref, 'data-family-links': '' }, children);
}

/** Show a family address with a label and the app's normal family opening behaviour. */
export function FamilySourceLink({ uri, children }) {
  return createElement(FamilyLinks, { as: 'span' }, createElement('a', { href: uri }, children));
}

export const familyReferenceHref = ({ uri, locator }) => locator ? `${uri}#${encodeURIComponent(locator)}` : uri;

export function parseRoute({ hash, search }, screens) {
  const [name, ...raw] = hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  const screen = screens.includes(name) ? name : 'today';
  const fromFamily = new URLSearchParams(search).get('family') === '1';
  try {
    return { screen, params: raw.map(decodeURIComponent), fromFamily };
  } catch {
    return { screen, params: [], fromFamily, invalid: true };
  }
}

/** Focus and announce the exact element once it has loaded. */
export function useFamilyArrival(enabled, title, announce) {
  const ref = useRef(null);
  const latest = useRef(announce);
  latest.current = announce;
  useEffect(() => {
    const node = ref.current;
    if (!enabled || !title || !node) return;
    node.dataset.hoardArrived = '';
    node.focus({ preventScroll: true });
    node.scrollIntoView({ block: 'center', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
    latest.current(title);
    const clear = () => { delete node.dataset.hoardArrived; };
    const timer = setTimeout(clear, 4000);
    return () => { clearTimeout(timer); clear(); };
  }, [enabled, title]);
  return ref;
}
