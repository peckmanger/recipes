import { TYPES, SEASONS, isHeading } from './format.js';

export const newId = () => crypto.randomUUID();
export const newStep = (fields = {}) => ({
  id: newId(), title: '', text: '', kind: 'work', minutes: null, newDay: false, startsAt: null, ingredients: [], ...fields,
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
    .filter(i => i.text.replace(/:$/, '').trim());
  const known = new Set(ingredients.filter(i => !isHeading(i)).map(i => i.id));
  const now = new Date().toISOString();
  return {
    id: id(r.id),
    title: str(r.title, 300).trim(),
    type: TYPES.some(t => t[0] === r.type) ? r.type : 'main',
    seasons: SEASONS.map(s => s[0]).filter(s => list(r.seasons).includes(s)),
    serves: str(r.serves, 100).trim(),
    sections: list(r.sections).map(s => ({ id: id(s?.id), title: str(s?.title, 300).trim(), text: str(s?.text).trim() })).filter(s => s.text),
    source: webAddress(r.source),
    notes: str(r.notes).trim(),
    ingredients,
    steps: list(r.steps).map(s => ({
      id: id(s?.id),
      title: str(s?.title, 300).trim(),
      text: str(s?.text).trim(),
      kind: ['wait', 'quick'].includes(s?.kind) ? s.kind : 'work',
      minutes: s?.minutes > 0 ? Math.min(Math.round(s.minutes), 60 * 24 * 60) || null : null,
      newDay: s?.newDay === true,
      startsAt: /^([01]\d|2[0-3]):[0-5]\d$/.test(s?.startsAt) ? s.startsAt : null,
      ingredients: list(s?.ingredients).filter(i => known.has(i)),
    })).filter(s => s.title || s.text || s.minutes || s.ingredients.length),
    showTimes: r.showTimes !== false,
    planBy: r.planBy === 'start' ? 'start' : 'meal',
    startAt: time(r.startAt),
    mealAt: time(r.mealAt),
    createdAt: time(r.createdAt) || now,
    updatedAt: time(r.updatedAt) || now,
  };
}

/**
 * Puts text with line breaks into the ingredient list at `index`, one ingredient per line.
 * The ingredient that was there keeps its id, so steps stay linked. Returns the last index written.
 */
export function splitIngredient(list, index, text) {
  const lines = text.split('\n').map(l => l.trim());
  // Enter at the very start makes room above; pasted blank lines are dropped.
  const kept = lines.filter((l, i) => l || (lines.length === 2 && i < 2));
  if (!kept.length) kept.push('');
  const owner = Math.max(0, kept.findIndex(Boolean));
  const { id: own } = list[index];
  list.splice(index, 1, ...kept.map((line, i) => ({ id: i === owner ? own : newId(), text: line })));
  return index + kept.length - 1;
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
  return JSON.stringify({ app: 'recipe-book', version: 2, exportedAt: new Date().toISOString(), recipes }, null, 1);
}

export function readBackup(text) {
  let data;
  try { data = JSON.parse(text); } catch { throw new Error('This file is not a recipe backup.'); }
  if (data?.app !== 'recipe-book' || !Array.isArray(data.recipes)) throw new Error('This file is not a recipe backup.');
  if (data.version > 2) throw new Error('This backup was made by a newer version of the app. Close and reopen the app to update it, then try again.');
  const byId = new Map(data.recipes.map(normalise).filter(r => r.title).map(r => [r.id, r]));
  return [...byId.values()];
}
