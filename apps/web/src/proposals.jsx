// What an agent proposes for a recipe, a week, the list or the pantry, shown where it goes (server/proposals.mjs keeps it).
// A screen puts <Proposed uri> once (who, how many, keep or discard all), data-proposal-path on what a change can touch (the note
// with its buttons opens there) and writes the new value beside the old one with <Now> and withNew().
import React, { createElement, useEffect, useRef, useState } from 'react';

const SCRIPT = '/api/family/proposals.js';
let loading = null;
const load = () => (loading ??= import(/* @vite-ignore */ SCRIPT.slice(0)).catch(() => { loading = null; return null; }));
let words = null;

export const thingUri = (kind, id) => `hoard://cookhoard/${kind}/${encodeURIComponent(id)}`;

export function Proposed({ uri, lang, onChange }) {
  const host = useRef(null);
  const [ready, setReady] = useState(false);
  const latest = useRef(onChange);
  latest.current = onChange;
  useEffect(() => {
    let handle;
    let again;
    let alive = true;
    const applied = () => latest.current?.();
    load().then((module) => {
      if (!alive || !module) return;
      setReady(true);
      handle = module.watch(host.current.parentElement, { uri, lang });
      again = () => module.store(uri).refresh();
      document.addEventListener('cook-proposed', again);
    });
    document.addEventListener('hoard-proposal-applied', applied);
    return () => { alive = false; handle?.disconnect(); if (again) document.removeEventListener('cook-proposed', again); document.removeEventListener('hoard-proposal-applied', applied); };
  }, [uri, lang]);
  return createElement('div', { ref: host, className: 'proposed' }, ready ? createElement('hoard-proposal', { uri, lang, brief: '' }) : null);
}

/** The changes that wait on a page's thing (and on the things its proposals also touch). */
export function useProposed(uri) {
  const [list, setList] = useState([]);
  useEffect(() => {
    let off;
    let alive = true;
    setList([]);
    if (uri) load().then((module) => {
      if (!alive || !module) return;
      words = module.words;
      const store = module.store(uri);
      const read = () => setList(store.changes.filter((change) => change.status === 'pending'));
      off = store.subscribe(read);
      read();
    });
    return () => { alive = false; off?.(); };
  }, [uri]);
  return list;
}

const at = (list, path, uri) => list.find((change) => change.path === path && change.uri === uri);

/** A value as it is or, with a change waiting, the old one struck and the new one beside it. `text`: word by word. */
export function Now({ list, uri, path, text, show = (value) => value, children }) {
  const change = at(list, path, uri);
  if (!change || change.op !== 'set') return children;
  if (text && words && change.before && change.after) return words(change.before, change.after).map((p, i) => (p.type === 'same' ? p.text : createElement(p.type, { key: i }, p.text)));
  const empty = change.after === null || change.after === undefined || change.after === '';
  return <><del>{children}</del>{empty ? null : <> <ins>{show(change.after)}</ins></>}</>;
}

/** Is this whole thing going away? */
export const leaves = (list, uri, path) => at(list, path, uri)?.op === 'delete';

/** The rows of a list with the ones a proposal adds, each after the row it follows: [{ row } | { added, id }]. */
export function withNew(rows, idOf, list, uri, prefix) {
  const added = list.filter((change) => change.uri === uri && change.op === 'insert' && change.path.startsWith(`${prefix}/`) && change.path.split('/').length === 2);
  if (!added.length) return rows.map((row) => ({ row }));
  const out = rows.map((row) => ({ row, id: idOf(row) }));
  for (const change of added) {
    const after = change.position?.after;
    const i = out.findIndex((x) => x.id === after);
    if (i < 0 && after) continue;
    out.splice(i + 1, 0, { added: change, id: change.after.id });
  }
  return out;
}
