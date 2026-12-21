import React from 'react';
import { Icon } from './ui.jsx';
import { useApp } from '../App.jsx';
import { fmtDate, fmtMoney, fmtMinutes } from '../format.js';

export function expiryText(t, days) {
  if (days === null || days === undefined) return t('expiry.none');
  if (days < 0) return `${t('expiry.expired')} ${t('expiry.ago', { n: -days })}`;
  if (days === 0) return t('expiry.today');
  if (days === 1) return t('expiry.tomorrow');
  return t('expiry.days', { n: days });
}

/** When something expires. A date worked out from general rules carries «≈»; the hint says where it comes from. */
export function ExpiryBadge({ days, kind, basis, date }) {
  const { t, lang } = useApp();
  if (days === null || days === undefined) return <span className="when">{t('expiry.none')}</span>;
  const estimated = kind === 'estimated';
  const title = estimated ? t('expiry.basis', { basis: basis || '—' }) : t('expiry.exact');
  return <span className={`when ${days < 0 ? 'gone' : days <= 3 ? 'soon' : ''}`} title={`${title}${date ? ` (${fmtDate(date, lang)})` : ''}`}>{estimated ? '≈ ' : ''}{expiryText(t, days)}</span>;
}

/** The photo of a recipe; nothing when it has none. */
export function RecipeThumb({ recipe, className = 'thumb' }) {
  const src = recipe.image || recipe.source?.thumbnail;
  const url = src ? (src.startsWith('http') || src.startsWith('/') ? src : `/${src}`) : null;
  return url ? <img className={className} data-look="content" src={url} alt="" loading="lazy" /> : null;
}

export function CostLine({ cost, t, lang }) {
  if (!cost || (cost.per_serving === null && !cost.total)) return null;
  return <span title={cost.complete ? undefined : t('menu.partial')}>{cost.complete ? '' : '≥ '}{fmtMoney(cost.per_serving ?? cost.total, lang)}</span>;
}

export function Meta({ minutes, servings, children }) {
  const { t } = useApp();
  return <div className="meta">{minutes ? <span><Icon name="clock" size={14} />{fmtMinutes(minutes)}</span> : null}{servings ? <span>{t('unit.servings', { n: servings })}</span> : null}{children}</div>;
}
