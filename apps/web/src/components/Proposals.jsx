// What an agent proposes for a recipe, the week, the list or the pantry, to keep or discard on the page it is about
// (server/proposals.mjs keeps it). The list of changes is the shared script's element, in the colours of the page.
import React, { useEffect, useRef, useState } from 'react';
import { useApp } from '../App.jsx';

const SCRIPT = '/api/family/proposals.js';
export const thingUri = (kind, id) => `hoard://cookhoard/${kind}/${encodeURIComponent(id)}`;

/** Nothing while there is nothing waiting. `turn` changes when something has just been proposed from this page. */
export default function Proposals({ uri, onApplied, turn = 0 }) {
  const { t, lang } = useApp();
  const [seen, setSeen] = useState(false);
  const latest = useRef(onApplied);
  latest.current = onApplied;
  useEffect(() => { setSeen(false); }, [uri]);
  useEffect(() => {
    let live = true;
    const read = () => fetch(`/api/family/proposals?uri=${encodeURIComponent(uri)}`).then((r) => r.json())
      .then(({ proposals = [] }) => { if (live && proposals.some((p) => p.counts?.pending)) { import(/* @vite-ignore */ SCRIPT.slice(0)).catch(() => {}); setSeen(true); } }).catch(() => {});
    read();
    const timer = setInterval(() => { if (!document.hidden) read(); }, 20000);
    const applied = () => latest.current?.();
    document.addEventListener('hoard-proposal-applied', applied);
    return () => { live = false; clearInterval(timer); document.removeEventListener('hoard-proposal-applied', applied); };
  }, [uri, turn]);
  // once shown it stays, so that the last decision can still be undone
  if (!seen) return null;
  return <section className="card" data-testid="proposals"><h2>{t('proposals')}</h2><hoard-proposal key={turn} uri={uri} lang={lang} /></section>;
}
