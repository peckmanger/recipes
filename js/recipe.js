import { TYPES, SEASONS } from './format.js';

export const newId = () => crypto.randomUUID();
export const newStep = (fields = {}) => ({
  id: newId(), title: '', text: '', kind: 'work', minutes: null, newDay: false, ingredients: [], ...fields,
});

const str = (v, max = 20000) => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '').slice(0, max);
const list = v => (Array.isArray(v) ? v : []);
const id = v => (typeof v === 'string' && /^[\w-]{1,64}$/.test(v) ? v : newId());
const time = v => (typeof v === 'string' && !isNaN(Date.parse(v)) ? v : null);

export function webAddress(v) {
  try {
    const url = new URL(str(v).trim());
    return /^https?:$/.test(url.protocol) ? url.href : '';
  } catch { return ''; }
}

/** Turns anything recipe-shaped (a draft, a backup entry) into a well-formed recipe. */
export function normalise(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const ingredients = list(r.ingredients)
    .map(i => ({ id: id(i?.id), text: str(i?.text, 500).trim() }))
    .filter(i => i.text);
  const known = new Set(ingredients.map(i => i.id));
  const now = new Date().toISOString();
  return {
    id: id(r.id),
    title: str(r.title, 300).trim(),
    type: TYPES.some(t => t[0] === r.type) ? r.type : 'main',
    seasons: SEASONS.map(s => s[0]).filter(s => list(r.seasons).includes(s)),
    serves: str(r.serves, 100).trim(),
    source: webAddress(r.source),
    notes: str(r.notes).trim(),
    ingredients,
    steps: list(r.steps).map(s => ({
      id: id(s?.id),
      title: str(s?.title, 300).trim(),
      text: str(s?.text).trim(),
      kind: s?.kind === 'wait' ? 'wait' : 'work',
      minutes: s?.minutes > 0 ? Math.min(Math.round(s.minutes), 60 * 24 * 60) || null : null,
      newDay: s?.newDay === true,
      ingredients: list(s?.ingredients).filter(i => known.has(i)),
    })).filter(s => s.title || s.text || s.minutes),
    mealAt: time(r.mealAt),
    createdAt: time(r.createdAt) || now,
    updatedAt: time(r.updatedAt) || now,
  };
}

/** Applies edited text (one ingredient per line), keeping ids so that steps stay linked. */
export function updateIngredients(old, text) {
  const lines = text.split('\n');
  const max = Math.min(old.length, lines.length);
  let head = 0;
  while (head < max && old[head].text === lines[head]) head++;
  let tail = 0;
  while (tail < max - head && old[old.length - 1 - tail].text === lines[lines.length - 1 - tail]) tail++;
  return lines.map((line, i) => {
    let match;
    if (i < head) match = old[i];
    else if (i >= lines.length - tail) match = old[old.length - (lines.length - i)];
    else if (i < old.length - tail) match = old[i];
    return { id: match ? match.id : newId(), text: line };
  });
}

/** Compares a backup with the recipes already here. Newer versions win; nothing is removed. */
export function compareBackup(current, incoming) {
  const mine = new Map(current.map(r => [r.id, r]));
  const added = [], newer = [], kept = [];
  for (const r of incoming) {
    const own = mine.get(r.id);
    if (!own) added.push(r);
    else if (Date.parse(r.updatedAt) > Date.parse(own.updatedAt)) newer.push(r);
    else kept.push(r);
  }
  return { added, newer, kept };
}

export function makeBackup(recipes) {
  return JSON.stringify({ app: 'recipe-book', version: 1, exportedAt: new Date().toISOString(), recipes }, null, 1);
}

export function readBackup(text) {
  let data;
  try { data = JSON.parse(text); } catch { throw new Error('This file is not a recipe backup.'); }
  if (data?.app !== 'recipe-book' || !Array.isArray(data.recipes)) throw new Error('This file is not a recipe backup.');
  if (data.version > 1) throw new Error('This backup was made by a newer version of the app. Close and reopen the app to update it, then try again.');
  const byId = new Map(data.recipes.map(normalise).filter(r => r.title).map(r => [r.id, r]));
  return [...byId.values()];
}
