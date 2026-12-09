import React, { useState } from 'react';
import { call } from '../api.js';
import { useApp } from '../App.jsx';
import ShoppingComparison from '../components/ShoppingComparison.jsx';
import PriceWatch from '../components/PriceWatch.jsx';
import { FamilySourceLink, useFamilyArrival } from '../family.js';
import { useAsync } from '../hooks.js';
import { Empty, ErrorNote, Icon, Modal, PageHeader, Spinner } from '../components/ui.jsx';
import { fmtMoney, fmtQty } from '../format.js';
import { useCopilotContext, useCopilotRefresh } from '../copilot-hooks.js';

/** "leche, 2 L" / "2 kg tomate" / "pan" → { name, qty, unit } */
function parseEntry(text) {
  const clean = text.trim();
  const m = clean.match(/^(.*?)[,;]\s*(\d+(?:[.,]\d+)?)\s*(kg|g|ml|l|ud|uds|unidades?|raciones?)?$/i) || clean.match(/^(\d+(?:[.,]\d+)?)\s*(kg|g|ml|l|ud|uds|unidades?|raciones?)?\s+(?:de\s+)?(.+)$/i);
  const norm = (u) => (!u ? undefined : /^l$/i.test(u) ? 'L' : /^(ud|uds|unidad|unidades)$/i.test(u) ? 'ud' : /^raci/i.test(u) ? 'ración' : u.toLowerCase());
  if (!m) return { name: clean };
  if (/^\d/.test(clean)) return { name: m[3].trim(), qty: Number(m[1].replace(',', '.')), unit: norm(m[2]) };
  return { name: m[1].trim(), qty: Number(m[2].replace(',', '.')), unit: norm(m[3]) };
}

export default function Shopping() {
  const { t, lang, toast, refreshCounts, route } = useApp();
  const list = useAsync(() => call('shopping_list', {}), []);
  const [picked, setPicked] = useState(new Set());
  const [entry, setEntry] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [archive, setArchive] = useState(null);
  const [watchItem, setWatchItem] = useState(null);
  const data = list.data;
  const arrival = useFamilyArrival(route.fromFamily, data ? t('shopping.title') : null, (title) => toast(t('family.arrived', { title })));
  useCopilotRefresh(() => { list.reload(); });
  useCopilotContext(() => ({ view: { picked: [...picked] }, editors: entry.trim() ? [{ kind: 'shopping-entry', object_id: null, dirty: true, fields: { text: entry } }] : [] }));

  const copy = async (text) => { try { await navigator.clipboard.writeText(text); toast(t('copied')); } catch { toast(text, 'warn'); } };
  async function archiveList() {
    setArchiving(true);
    setArchive(null);
    setError(null);
    try {
      const result = await call('shopping_archive_document', {});
      setArchive(result);
      if (result.status !== 'filed') toast(t(result.status === 'empty' ? 'shopping.empty' : 'shopping.archiveUnavailable'), 'warn');
    } catch (error) {
      setError(error);
    } finally {
      setArchiving(false);
    }
  }

  const toggle = (id) => setPicked((set) => { const next = new Set(set); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  const add = async (e) => {
    e.preventDefault(); if (!entry.trim()) return;
    setError(null);
    try { const p = parseEntry(entry); await call('add_kitchen_item', { name: p.name, checked: false, ...(p.qty ? { qty: p.qty } : {}), ...(p.unit ? { unit: p.unit } : {}) }); setEntry(''); await list.reload(); refreshCounts(); } catch (err) { setError(err); }
  };
  const markBought = async () => {
    setBusy(true); setError(null);
    try {
      const out = await call('shopping_mark_bought', { items: [...picked].map((ingredient) => ({ ingredient })) });
      toast(t('shopping.bought', { n: out.bought.length })); setPicked(new Set()); await list.reload(); refreshCounts();
    } catch (err) { setError(err); }
    setBusy(false);
  };
  const remove = async (id) => {
    setError(null);
    try {
      await call('shopping_remove', { ingredient_id: id });
      setPicked((current) => new Set([...current].filter((value) => value !== id)));
      await list.reload();
      refreshCounts();
    } catch (err) {
      setError(err);
    }
  };

  return (
    <>
      <PageHeader title={t('shopping')} sub={data ? `${data.count}` : ''} arrivalRef={route.fromFamily ? arrival : undefined}>
        <button className="btn" onClick={() => copy(data.text)} disabled={!data?.count}><Icon name="copy" size={16} />{t('shopping.copyText')}</button>
        <button className="btn" onClick={() => copy(data.markdown)} disabled={!data?.count}><Icon name="copy" size={16} />{t('shopping.copyMd')}</button>
        <button className="btn" onClick={() => window.print()} disabled={!data?.count}><Icon name="print" size={16} />{t('shopping.print')}</button>
        <button type="button" className="btn no-print" onClick={archiveList} disabled={!data?.count || archiving}>
          <Icon name="receipt" size={16} />{archiving ? t('loading') : t('shopping.archive')}
        </button>
      </PageHeader>
      {archive?.uri && <p className="small no-print" role="status">
        <FamilySourceLink key={archive.uri} uri={archive.uri}>{t('shopping.archiveOpen')}</FamilySourceLink>
      </p>}
      <form className="add-row" onSubmit={add}>
        <input value={entry} onChange={(e) => setEntry(e.target.value)} placeholder={t('shopping.placeholder')} aria-label={t('shopping.add')} />
        <button className="btn btn-primary" disabled={!entry.trim()}><Icon name="plus" size={16} />{t('add')}</button>
      </form>
      <ErrorNote error={error || list.error} onRetry={list.reload} t={t} />
      {!data && list.loading ? <Spinner label={t('loading')} /> : null}
      {data && data.count === 0 ? <Empty icon="shopping">{t('shopping.empty')}</Empty> : null}
      {data?.count ? <ShoppingComparison list={data} /> : null}
      <div className="print-title">{t('shopping.title')}</div>
      {data?.sections.map((section) => (
        <section key={section.id} className="card shop-section">
          <h2>{section.label}</h2>
          <ul className="shop-list">
            {section.items.map((item) => (
              <li key={item.ingredient_id} className={picked.has(item.ingredient_id) ? 'picked' : ''}>
                <label className="check big"><input type="checkbox" checked={picked.has(item.ingredient_id)} onChange={() => toggle(item.ingredient_id)} /><span className="shop-name">{item.name}</span></label>
                <span className="muted small">{item.qty ? `${fmtQty(item.qty, lang)} ${item.unit ?? ''}` : ''}</span>
                {item.estimate ? <span className="small price" title={`${item.estimate.basis}${item.estimate.store ? ` · ${item.estimate.store}` : ''}`}>{item.estimate.approx ? '≈ ' : ''}{fmtMoney(item.estimate.amount, lang)}</span> : <span />}
                <div className="shop-line-actions no-print">
                  <button type="button" className="icon-btn" onClick={() => setWatchItem(item)} aria-label={t('prices.watch.item', { name: item.name })} title={t('prices.watch.item', { name: item.name })}><Icon name="prices" size={16} /></button>
                  <button type="button" className="icon-btn" onClick={() => remove(item.ingredient_id)} aria-label={t('shopping.remove')}><Icon name="trash" size={15} /></button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {data?.count ? (
        <p className="shop-total">{t('shopping.estimate')}: <b>{data.estimate.unpriced >= data.count ? '—' : fmtMoney(data.estimate.total, lang)}</b>{data.estimate.unpriced ? <span className="muted"> · {t('shopping.unpriced', { n: data.estimate.unpriced })}</span> : null}</p>
      ) : null}
      {picked.size ? (
        <div className="floating-bar no-print"><span>{t('shopping.selected', { n: picked.size })}</span><button className="btn btn-primary" onClick={markBought} disabled={busy}><Icon name="check" size={16} />{t('shopping.markBought')}</button></div>
      ) : null}
      {watchItem && <Modal title={t('prices.watch.item', { name: watchItem.name })} onClose={() => setWatchItem(null)} closeLabel={t('close')}>
        <PriceWatch item={watchItem} />
      </Modal>}
    </>
  );
}
