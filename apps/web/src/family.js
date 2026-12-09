// The family pieces of the recipe page, both served by this app's own server:
//   - «Related across the family»: the shared <hoard-related> element, fed with the recipe's URI only. The server builds
//     the question itself (server/related.mjs: the title and the main ingredient names), so the page sends no text.
//   - «Family links»: hoard://app/type/id written in a description or a cooking note becomes a link to that item.
// Plain React.createElement (no JSX) so the Node tests can render it without a build.
import { createElement, useEffect, useRef } from 'react';

export const RELATED_SCRIPT = '/api/family/related.js';
export const LINKS_SCRIPT = '/api/family/uri-links.js';
export const RELATED_TAG = 'hoard-related';

/** The URI of a recipe in the family (the same text server/related.mjs builds). */
export const recipeUri = (id) => 'hoard://cookhoard/recipe/'
  + encodeURIComponent(String(id)).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

/** The element's attributes: the URI, the interface language and how many entries; nothing about the recipe. */
export const relatedAttributes = (recipeId, lang = 'es') => ({ uri: recipeUri(recipeId), lang: lang === 'en' ? 'en' : 'es', limit: '6' });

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

export function FamilyRelated({ recipeId, lang }) {
  useEffect(() => { loadRelatedElement(); }, []);
  return createElement('section', { className: 'family-related', 'data-testid': 'family-related' }, createElement(RELATED_TAG, relatedAttributes(recipeId, lang)));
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
