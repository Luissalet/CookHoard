// The attributes that turn a row into one of the family's things (Space, long press, tray: /api/family/gestures.js).
export const thing = (kind, id, title) => ({ 'data-hoard-thing': `hoard://cookhoard/${kind}/${encodeURIComponent(id)}`, 'data-hoard-title': title });
