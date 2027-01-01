// Turns what was copied from a website into a recipe draft.

import { MARK } from './grabber.js';
import { newId, newStep, normalise, webAddress } from './recipe.js';

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', shy: '', ndash: '–', mdash: '—', deg: '°',
  frac12: '½', frac14: '¼', frac34: '¾', auml: 'ä', ouml: 'ö', uuml: 'ü', Auml: 'Ä', Ouml: 'Ö', Uuml: 'Ü', szlig: 'ß',
  eacute: 'é', egrave: 'è', agrave: 'à', hellip: '…', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', bdquo: '„', times: '×' };

function plain(value) {
  let text = String(value ?? '').replace(/<(br|\/p|\/li|\/div|\/h\d)\b[^>]*>/gi, '\n').replace(/<[^>]*>/g, '');
  for (let i = 0; i < 2; i++) { // some sites escape twice
    text = text.replace(/&(#x?[\da-f]+|\w+);/gi, (all, name) => {
      if (name[0] === '#') {
        const code = /^#x/i.test(name) ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
        return code > 0 && code < 0x110000 ? String.fromCodePoint(code) : '';
      }
      return ENTITIES[name] ?? all;
    });
  }
  return text.replace(/\u00ad/g, '').replace(/[ \t\u00a0\u202f]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{2,}/g, '\n').trim();
}
const oneLine = value => plain(value).replace(/\n/g, ' ');
const array = v => (Array.isArray(v) ? v : v == null ? [] : [v]);

function parseJson(text) {
  const source = text.trim().replace(/^<!--|-->$/g, '').replace(/;$/, '');
  try { return JSON.parse(source); } catch { /* raw line breaks inside strings are a common mistake */ }
  try { return JSON.parse(source.replace(/[\u0000-\u001f]+/g, ' ')); } catch { return null; }
}

function findRecipe(node, depth = 0) {
  if (!node || typeof node !== 'object' || depth > 6) return null;
  if (!Array.isArray(node) && array(node['@type']).some(t => /(^|\/)Recipe$/.test(t))) return node;
  for (const child of Array.isArray(node) ? node : Object.values(node)) {
    const found = findRecipe(child, depth + 1);
    if (found) return found;
  }
  return null;
}

function instructions(value) {
  if (typeof value === 'string') {
    return plain(value).split('\n').map(t => t.replace(/^\s*(?:(?:Schritt|Step)\s*)?\d{1,2}\s*[.):]\s+/i, '').trim())
      .filter(t => t && !/^(?:Schritt|Step)?\s*\d+[.:]?$/i.test(t)).map(text => ({ title: '', text }));
  }
  if (Array.isArray(value)) return value.flatMap(instructions);
  if (!value || typeof value !== 'object') return [];
  if (value.itemListElement) return instructions(value.itemListElement);
  if (value.item) return instructions(value.item);
  const text = plain(value.text ?? value.description ?? '');
  let title = oneLine(value.name);
  if (!text) return title ? [{ title: '', text: title }] : [];
  // Many sites repeat the start of the text as the name, or just number the steps.
  if (/^(?:Schritt|Step)?\s*\d+[.:]?$/i.test(title) || text.startsWith(title.replace(/(\.\.\.|…)$/, ''))) title = '';
  return [{ title: title.length > 80 ? '' : title, text }];
}

export function isoMinutes(value) {
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+(?:\.\d+)?)H)?(?:(\d+)M)?(?:\d+S)?)?$/.exec(String(value ?? ''));
  return m ? Math.round((m[1] || 0) * 1440 + (m[2] || 0) * 60 + Number(m[3] || 0)) : 0;
}

/* ---------- Suggestions: durations, rests, new days, ingredients per step ---------- */

const FRACTIONS = { '½': 0.5, '¼': 0.25, '¾': 0.75 };
const NUMBER = '(?:\\d+(?:[.,]\\d+)?\\s?[½¼¾]?|[½¼¾]|einer? halben?|eineinhalb|anderthalb|half an|eine[rn]?|zwei|drei|vier|one|two|three|an)';
const WORDS = { eineinhalb: 1.5, anderthalb: 1.5, zwei: 2, drei: 3, vier: 4, two: 2, three: 3, 'half an': 0.5 };
const DURATION = new RegExp(`(?<![\\d\\p{L}])(?:${NUMBER}\\s*(?:-|–|bis(?: zu)?|to|oder|or)\\s*)?(${NUMBER})[\\s-]*(Minuten?|Min\\b\\.?|minutes?|mins?\\b|Stunden?|Std\\b\\.?|hours?|hrs?\\b|h\\b|Tagen?|Tage?|days?)(?!\\p{L})`, 'giu');

function amount(text) {
  const t = text.toLowerCase().trim();
  if (WORDS[t]) return WORDS[t];
  if (/halbe/.test(t)) return 0.5;
  const fraction = FRACTIONS[t.at(-1)] || 0;
  const digits = parseFloat(t.replace(',', '.'));
  return isNaN(digits) ? fraction || 1 : digits + fraction;
}

/** Adds up the lengths of time a text mentions. In a range such as "3 bis 3,5 Stunden" the longer one counts. */
export function findMinutes(text) {
  let total = 0;
  for (const m of text.matchAll(DURATION)) {
    const before = text.slice(Math.max(0, m.index - 14), m.index);
    const after = text.slice(m.index + m[0].length, m.index + m[0].length + 14);
    // "alle 45 Minuten", "nach 20 Minuten", "1 Stunde vor der Zubereitung" say when, not how long.
    if (/\b(alle|every|nach|after|jede|innerhalb|within)\s+(?:ca\. |etwa |about )?$/i.test(before) || /^\s*(vor(her)?|before)\b/i.test(after)) continue;
    const unit = m[2].toLowerCase();
    total += amount(m[1]) * (/^m/.test(unit) ? 1 : /^(t|d)/.test(unit) ? 1440 : 60);
  }
  return Math.round(total) || null;
}

const OVERNIGHT = /über Nacht|overnight/i;
const NEXT_DAY = /(am|nächsten) (nächsten|folgenden) (Tag|Morgen)|Am Folgetag|next (day|morning)/i;
const DAY_BEFORE = /am Vortag|am Vorabend|am Tag (vorher|zuvor|davor)|(the )?(day|night|evening) before/i;
const WAITS = [
  [/schmoren|braise/i, 'Schmoren'],
  [/\bbacken\b|\bbake\b/i, 'Backen'],
  [/gehen lassen|gehen\b.*\blassen|aufgehen|\bgehen\b(?=[.,]|$)|\bprove\b|\brise\b/i, 'Gehen lassen'],
  [/ruhen|\brest\b/i, 'Ruhen lassen'],
  [/ziehen|marinieren|einlegen|marinate|steep/i, 'Ziehen lassen'],
  [/quellen|einweichen|soak/i, 'Quellen lassen'],
  [/k(ü|u)hl(en|schrank| stellen)|kalt ?stellen|abkühlen|auskühlen|gefrier|chill|refrigerat|freez|cool/i, 'Kühlen'],
  [/köcheln|simmer/i, 'Köcheln'],
  [/\bgaren\b|\bkochen\b|\bboil\b|\bcook\b|\broast\b/i, 'Garen'],
];
const PREHEAT = /vorheizen|vorgeheizt\w* werden|preheat/i;
const OVEN = ['Backen', 'Schmoren', 'Garen'];
const wait = text => WAITS.find(([pattern]) => pattern.test(text));

function sentences(text) {
  const parts = [];
  for (const piece of text.split(/([.!?]\s+|\n)/)) {
    if (/^([.!?]\s+|\n)$/.test(piece) && parts.length) parts[parts.length - 1] += piece;
    else if (piece) {
      const last = parts.at(-1);
      const open = last && /(^|[\s(])(ca|z|B|Min|Std|evtl|bzw|ggf|usw|inkl|min|max|d|h|u|a|\d+)\. *$/.test(last);
      if (open) parts[parts.length - 1] += piece;
      else parts.push(piece);
    }
  }
  return parts;
}

/** Splits long rests and oven times off from the work around them, and suggests times. */
export function suggestSteps(raw) {
  const steps = [];
  let nextIsNewDay = false;
  for (const { title, text } of raw) {
    const pieces = [];
    for (const sentence of sentences(text)) {
      const minutes = findMinutes(sentence) || (OVERNIGHT.test(sentence) ? 720 : null);
      const type = wait(sentence) || (OVERNIGHT.test(sentence) ? [null, 'Über Nacht'] : null);
      const last = pieces.at(-1);
      if (type && minutes >= 20) pieces.push({ kind: 'wait', text: sentence, minutes, title: type[1] });
      else if (PREHEAT.test(sentence)) pieces.push({ kind: 'quick', text: sentence, minutes: minutes || 15, title: 'Ofen vorheizen' });
      else if (last && last.kind !== 'quick' && (last.kind === 'work' || !minutes)) {
        last.text += sentence;
        if (last.kind === 'work') last.minutes = (last.minutes || 0) + (minutes || 0) || null;
      } else pieces.push({ kind: 'work', text: sentence, minutes, title: '' });
    }
    if (title && pieces.length) {
      const owner = pieces.find(p => p.kind === 'wait' && wait(title)?.[1] === p.title) || pieces.find(p => p.kind !== 'quick') || pieces[0];
      owner.title = title;
    }
    pieces.forEach((piece, i) => {
      steps.push(newStep({
        ...piece, text: piece.text.trim(),
        newDay: steps.length > 0 && ((i === 0 && nextIsNewDay) || NEXT_DAY.test(piece.text)),
      }));
    });
    nextIsNewDay = DAY_BEFORE.test(text);
  }
  // Recipes often mention the oven first. It only has to be hot when something goes in.
  for (const quick of steps.filter(s => s.kind === 'quick')) {
    const from = steps.indexOf(quick);
    const oven = steps.findIndex((s, i) => i > from && s.kind === 'wait' && OVEN.includes(wait(s.text)?.[1]));
    if (oven > from + 1) { steps.splice(from, 1); steps.splice(oven - 1, 0, quick); }
  }
  return steps;
}

const UNITS = /^(g|kg|ml|l|cl|dl|el|tl|esslöffel|teelöffel|prise|prisen|pck|päckchen|packung|bund|stangen?|zweige?|blätter|scheiben?|zehen?|dosen?|gläser|glas|stück|cup|cups|tbsp|tsp|oz|lb|cloves?|frisch\w*|gemahlen\w*|große?r?|kleine?r?|kräftig\w*|weiche?|kalte?|zimmerwarme?|etwas|oder|und|and|or|zum|für|the|of|fresh|large|small)$/i;
const stem = word => word.toLowerCase().replace(/(en|er|es|n|e|s)$/, '');
const words = text => text.match(/\p{L}{3,}/gu) || [];

/** Links each ingredient to the first step that mentions it. */
export function linkIngredients(ingredients, steps) {
  const stepWords = steps.map(s => words(`${s.title} ${s.text}`).map(stem));
  for (const ingredient of ingredients) {
    if (/:\s*$/.test(ingredient.text)) continue;
    const names = words(ingredient.text.replace(/\([^)]*\)/g, '')).filter(w => !UNITS.test(w)).map(stem).filter(w => w.length > 1);
    const index = stepWords.findIndex(inStep => names.some(name => inStep.some(word =>
      word === name || (word.length > 4 && name.endsWith(word)) || (name.length > 4 && word.endsWith(name)))));
    if (index >= 0) steps[index].ingredients.push(ingredient.id);
  }
}

const TYPE_WORDS = [
  ['dessert', /dessert|nachspeise|nachtisch|süßspeise|eis\b/i],
  ['baking', /kuchen|gebäck|backen|torte|brot|plätzchen|keks|brötchen|teilchen|muffin|baking|bread|cake|cookie|pastr/i],
  ['drink', /getränk|drink|cocktail|beverage/i],
  ['basic', /sauce|soße|dip\b|marinade|grundrezept|condiment/i],
  ['starter', /vorspeise|beilage|salat|suppe|snack|starter|appetizer|side|salad|soup/i],
  ['main', /haupt|main|dinner|abendessen|mittag/i],
];
function guessType(category, title) {
  const match = text => TYPE_WORDS.find(([, pattern]) => pattern.test(text))?.[0];
  return match(category) || match(title) || 'main';
}

function build({ title, category = '', keywords = '', serves = '', source, ingredients, steps }) {
  const recipe = normalise({
    title, serves, source,
    type: guessType(category, title),
    seasons: [/frühling|frühjahr|\bspring\b(?! roll| onion)/i.test(keywords) && 'spring', /sommer|summer|grillen/i.test(keywords) && 'summer', /herbst|autumn/i.test(keywords) && 'autumn',
      /winter|weihnacht|advent|christmas/i.test(keywords) && 'winter'].filter(Boolean),
    ingredients: ingredients.map(text => ({ id: newId(), text })),
    steps: suggestSteps(steps),
  });
  linkIngredients(recipe.ingredients, recipe.steps);
  return recipe;
}

function fromStructured(r, page) {
  const yields = array(r.recipeYield ?? r.yield).map(oneLine);
  return build({
    title: oneLine(r.name || page.title),
    category: array(r.recipeCategory).join(' '),
    keywords: `${array(r.keywords).map(k => k?.name ?? k).join(' ')} ${oneLine(r.name)}`,
    serves: yields.find(y => /\D/.test(y)) || yields[0] || '',
    source: webAddress(page.url) || webAddress(r.url),
    ingredients: array(r.recipeIngredient ?? r.ingredients).flatMap(i => plain(i).split('\n')),
    steps: instructions(r.recipeInstructions),
  });
}

/* ---------- Plain text ---------- */

const INGREDIENTS_HEADING = /^(die |das brauchst du|du brauchst|einkaufsliste)?\s*(zutaten|ingredients)\b.{0,40}$|^(das brauchst du|du brauchst).{0,20}$/i;
const STEPS_HEADING = /^(die )?(zubereitung|anleitung|so geht'?s|so wird'?s gemacht|arbeitsschritte|schritte|instructions|method|directions|preparation)\b.{0,40}$/i;
const LOOKS_LIKE_AMOUNT = /^(\d|[½¼¾]|etwas\b|eine? (prise|bund)\b|salz\b)/i;

/** Guesses for each line whether it is an ingredient, a step, or neither. */
export function sortLines(text) {
  const lines = plain(text).split('\n').map(t => t.trim()).filter(Boolean).slice(0, 400);
  const headed = lines.some(l => INGREDIENTS_HEADING.test(l)) || lines.some(l => STEPS_HEADING.test(l));
  let section = 'skip';
  return lines.map(line => {
    if (INGREDIENTS_HEADING.test(line)) { section = 'ingredient'; return { text: line, use: 'skip' }; }
    if (STEPS_HEADING.test(line)) { section = 'step'; return { text: line, use: 'skip' }; }
    let use = section;
    if (!headed) use = line.length > 60 ? 'step' : LOOKS_LIKE_AMOUNT.test(line) ? 'ingredient' : 'skip';
    else if (section === 'ingredient' && line.length > 120) use = 'skip';
    else if (section === 'step' && line.length < 12) use = 'skip';
    return { text: line, use };
  });
}

export function fromLines(lines, page) {
  // An amount alone on its line belongs to the name on the next one ("500 g" / "Mehl").
  const ingredients = [];
  let pending = '';
  for (const { text } of lines.filter(l => l.use === 'ingredient')) {
    if (/^[\d½¼¾.,/\s–-]+\s*(g|kg|ml|l|EL|TL|Pck\.?|Prise|Stück|Bund)?\.?$/i.test(text)) { pending += `${text} `; continue; }
    ingredients.push(pending + text);
    pending = '';
  }
  if (pending) ingredients.push(pending.trim());
  return build({
    title: oneLine(page.title || ''), keywords: page.title || '', source: page.url, ingredients,
    steps: instructions(lines.filter(l => l.use === 'step').map(l => l.text)),
  });
}

/**
 * Reads pasted text. Returns one of
 *   { recipe }                  recipe data was found
 *   { lines, page }             plain text for the user to sort
 *   { problem: 'link'|'empty' } nothing usable
 */
export function readPaste(pasted) {
  const text = pasted.trim();
  if (!text) return { problem: 'empty' };
  let page = {};
  let body = text;
  let blocks = [];
  if (text.startsWith(MARK)) {
    page = parseJson(text.slice(MARK.length));
    if (!page) return { problem: 'empty' };
    blocks = array(page.ld);
    body = page.text || '';
  } else if (/^https?:\/\/\S+$/.test(text)) {
    return { problem: 'link' };
  } else if (/ld\+json/i.test(text)) { // page source
    blocks = [...text.matchAll(/<script[^>]*ld\+json[^>]*>([\s\S]*?)<\/script>/gi)].map(m => m[1]);
    page.url = /<link[^>]*rel="?canonical"?[^>]*href="([^"]+)"/i.exec(text)?.[1];
  }
  for (const source of [...blocks.map(parseJson).map(d => findRecipe(d)), page.micro]) {
    if (!source) continue;
    const recipe = fromStructured(source, page);
    if (recipe.ingredients.length && recipe.steps.length) return { recipe };
  }
  const lines = sortLines(body);
  return lines.length ? { lines, page } : { problem: 'empty' };
}
