// Turns what was copied from a website into a recipe draft.

import { newId, newStep, normalise, webAddress } from './recipe.js';

/** Starts what the first version of the Shortcut copied. Phones that still have it keep working. */
export const MARK = 'RECIPE-BOOK:1:';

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
  for (const { title: name, text } of raw) {
    const title = name.replace(/\s*\((?:ca\. ?)?\d[^)]*(?:min|std|stunde|hour)[^)]*\)$/i, '');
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
    const timed = pieces.filter(p => p.kind !== 'quick');
    if (timed.length && !timed.some(p => p.minutes)) timed[0].minutes = findMinutes(name); // "Anbraten (5 Min.)"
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

const INGREDIENTS_HEADING = /^(?:(?:die|das|alle)\s+)?(?:zutaten(?:liste)?|ingredients)(?![\p{L}-]).{0,40}$|^(?:das brauchst du|du brauchst|das brauchen wir|einkaufsliste)(?!\p{L}).{0,20}$/iu;
const STEPS_HEADING = /^(?:(?:die|und|zur)\s+)?(?:(?:schritt[ -]für[ -]schritt|step[ -]by[ -]step)(?:[ -]\p{L}+)?|zubereitung|anleitung|so geht['’]?s|so wird['’]?s gemacht|arbeitsschritte|zubereitungsschritte|schritte|instructions|method|directions|preparation|how to make)(?![\p{L}-]).{0,40}$/iu;
// What follows the recipe on a page.
const END_HEADING = /^(?:(?:unsere?|mein|weitere|extra|jäger-?|profi-?|koch-?|back-?|küchen)\s*)?(?:tipps?|variationen|varianten|notizen|notes?)\b.{0,50}$|^(?:häufige fragen|faq|fragen und antworten|nährwert|nutrition|kommentar|comments?\b|bewertung|reviews?\b|weitere|ähnliche|passende|verwandte|beliebte|neueste|mehr\b|das könnte|dazu passt|auch lecker|related|you (?:may|might)|more\b|newsletter|quellen?\b|fazit|guten appetit|aufbewahrung|haltbarkeit|video\b|rezept (?:drucken|bewerten|teilen|von)|hat dir|schreibe? |leave a|teilen\b|share\b|zurück|datenschutz|impressum|©|anzeige$|schlagw|tags?\b|kategorien?\b)/i;
// Buttons, and facts about the recipe that are neither an ingredient nor a step.
const NOISE = /^(?:für|for|portion(?:en)?|personen|servings?|stück|menge|anzahl|[-+–−]|\d{1,2}|drucken|speichern|merken|teilen|kopieren|print|save|share|pin|anzeige|werbung|advertisement|umrechnen|(?:us|metric|metrisch)|\d+x)$|einkaufsliste|einkaufszettel|warenkorb|zum (?:produkt|rezept)\b|jump to|kochmodus|cook mode|\bcookies?\b.{0,20}(?:akzept|einstell|accept)|^(?:arbeits|gesamt|koch|back|gar|ruhe|zubereitungs|vorbereitungs|koch-?\/back)zeit\b.{0,40}$|^(?:schwierigkeit|niveau|kalorien|kcal|brennwert|pro portion|prep time|cook time|total time|difficulty)\b.{0,40}$|^(?:foto|bild|photo|©|credit)\b/i;
const AMOUNT = /^(?:(?:ca\.?|etwa|about)\s*)?(?:\d|[½¼¾⅓⅔⅛])/i;
const LOOKS_LIKE_INGREDIENT = new RegExp(`${AMOUNT.source}|^(?:etwas|eine? (?:prise|bund|handvoll|schuss)|prise|salz|pfeffer|zucker|öl|butter|mehl|a pinch|salt|pepper)(?!\\p{L})`, 'iu');
const ONLY_AMOUNT = /^[\d½¼¾⅓⅔⅛.,/\s–-]+\s*(?:g|kg|ml|cl|l|EL|TL|Pck\.?|Pkt\.?|Prisen?|Stück|Stk\.?|Bund|Zehen?|Dosen?|cups?|tbsp|tsp|oz)?\.?$/i;
const NUMBERED = /^(?:(?:schritt|step)\s*(\d{1,2})|(\d{1,2})\s*[.)])(?:\s*[:.)–-])?(?:\s+|$)/i;
const isSentence = line => line.length > 60 || (line.length > 20 && /[.!]$/.test(line));
const stepNumber = line => { const m = NUMBERED.exec(line); return m ? Number(m[1] || m[2]) : 0; };

/** Where the real section starts: pages often repeat "Zutaten" and "Zubereitung" in menus and jump links. */
function bestHeading(lines, heading, score) {
  let best = -1, most = 0;
  lines.forEach((line, i) => {
    if (!heading.test(line)) return;
    let found = 0;
    for (let j = i + 1; j < lines.length && j <= i + 60; j++) {
      if (INGREDIENTS_HEADING.test(lines[j]) || STEPS_HEADING.test(lines[j])) break;
      if (END_HEADING.test(lines[j]) && found) break;
      found += score(lines[j]);
    }
    if (found > most) { most = found; best = i; }
  });
  return best;
}

/** Where the steps stop and the rest of the page begins. */
function stepsEnd(lines, start) {
  const numbers = [];
  for (let i = start, next = 1; i < lines.length; i++) {
    if (INGREDIENTS_HEADING.test(lines[i]) && numbers.length) break;
    if (stepNumber(lines[i]) === next || (ONLY_NUMBER.test(lines[i]) && parseInt(lines[i], 10) === next)) { numbers.push(i); next++; }
  }
  const last = numbers.length > 1 ? numbers.at(-1) : start;
  let prose = false, shorts = 0;
  for (let i = last; i < lines.length; i++) {
    const line = lines[i];
    if (i > last && (END_HEADING.test(line) || INGREDIENTS_HEADING.test(line))) return i - shorts;
    if (isSentence(line)) { prose = true; shorts = 0; continue; }
    if (!prose || NOISE.test(line) || i === last) continue;
    shorts++;
    // After the last numbered step a short line is a new heading. Otherwise three in a row are a menu.
    if (shorts >= (numbers.length > 1 ? 1 : 3)) return i + 1 - shorts;
  }
  return lines.length;
}
const ONLY_NUMBER = /^\d{1,2}[.)]?$/;

/** Guesses for each line whether it is an ingredient, a step, or neither. */
export function sortLines(text) {
  const lines = plain(text).split('\n').map(t => t.trim()).filter(Boolean).slice(0, 3000);
  const use = lines.map(() => 'skip');
  const ingredientsAt = bestHeading(lines, INGREDIENTS_HEADING, l => (LOOKS_LIKE_INGREDIENT.test(l) && l.length < 120 ? 1 : 0));
  let stepsAt = bestHeading(lines, STEPS_HEADING, l => (isSentence(l) || stepNumber(l) ? 1 : 0.1));
  if (stepsAt < 0) stepsAt = lines.findIndex((l, i) => i > ingredientsAt && stepNumber(l) === 1 && !LOOKS_LIKE_INGREDIENT.test(l.replace(NUMBERED, ''))) - 1;
  if (stepsAt < -1) stepsAt = -1;

  if (ingredientsAt >= 0) {
    let long = 0;
    for (let i = ingredientsAt + 1; i < lines.length && i !== stepsAt; i++) {
      const line = lines[i];
      if (STEPS_HEADING.test(line) || END_HEADING.test(line)) break;
      if (line.length > 120) { if (++long > 1) break; continue; }
      if (!INGREDIENTS_HEADING.test(line) && (!NOISE.test(line) || (ONLY_AMOUNT.test(line) && !NOISE.test(lines[i + 1] || '')))) use[i] = 'ingredient';
    }
  }
  if (stepsAt >= 0 || (stepsAt === -1 && stepNumber(lines[0] || '') === 1)) {
    const end = stepsEnd(lines, stepsAt + 1);
    for (let i = stepsAt + 1; i < end; i++) {
      const line = lines[i];
      if (ONLY_NUMBER.test(line) || stepNumber(line)) use[i] = 'step';
      else if (!NOISE.test(line) && !/\?$/.test(line) && line.length >= 8) use[i] = 'step';
    }
  }
  if (ingredientsAt < 0 && stepsAt < 0) { // only part of a page, without its headings
    lines.forEach((line, i) => {
      if (NOISE.test(line) && !ONLY_AMOUNT.test(line)) return;
      use[i] = stepNumber(line) || isSentence(line) ? 'step' : LOOKS_LIKE_INGREDIENT.test(line) ? 'ingredient' : 'skip';
    });
  }
  return lines.map((line, i) => ({ text: line, use: use[i] }));
}

const MINOR = /^(?:für|den|das|die|der|dem|und|mit|zum|zur|aus|for|the|and)$/i;
/** "FÜR DEN TEIG" and "Für den Teig" are headings inside the ingredient list. */
function ingredientHeading(text) {
  if (/:$/.test(text)) return text;
  if (LOOKS_LIKE_INGREDIENT.test(text) || text.length > 60) return null;
  const capitals = text === text.toUpperCase() && /\p{Lu}{3}/u.test(text);
  if (!capitals && !/^(?:für (?:den|die|das)|for the)\s/i.test(text)) return null;
  const words = capitals ? text.toLowerCase().replace(/[\p{L}]+/gu, w => (MINOR.test(w) ? w : w[0].toUpperCase() + w.slice(1))) : text;
  return `${words[0].toUpperCase()}${words.slice(1)}:`;
}

/** Joins the paragraphs of one numbered step. Without numbers every paragraph is a step. */
function groupSteps(texts) {
  const numbered = texts.filter(t => stepNumber(t) || ONLY_NUMBER.test(t)).length > 1;
  if (!numbered) return instructions(texts);
  const steps = [];
  for (const text of texts) {
    if (stepNumber(text) || ONLY_NUMBER.test(text)) {
      const rest = ONLY_NUMBER.test(text) ? '' : text.replace(NUMBERED, '').trim();
      steps.push(rest && !isSentence(rest) ? { title: rest, text: '' } : { title: '', text: rest });
    } else if (!steps.length) steps.push({ title: '', text });
    else steps.at(-1).text += `${steps.at(-1).text && '\n'}${text}`;
  }
  return steps.map(s => (s.text ? s : { title: '', text: s.title })).filter(s => s.text);
}

/** The name of the recipe in the text of a page: above the ingredients, and usually repeated. */
function findTitle(lines) {
  const first = lines.findIndex(l => l.use !== 'skip');
  const all = lines.map(l => l.text.toLowerCase());
  const body = all.filter((_, i) => lines[i].use !== 'skip').join(' ');
  let best = '', most = -Infinity;
  lines.slice(0, Math.max(first, 0)).forEach(({ text }, i) => {
    if (text.length < 4 || text.length > 110 || /[.!?:→›»]$|^[\d©]|[|/›»]/.test(text) || NOISE.test(text) || END_HEADING.test(text)
      || INGREDIENTS_HEADING.test(text) || STEPS_HEADING.test(text)) return;
    const names = words(text.toLowerCase()).filter(w => w.length > 3);
    if (!names.length) return;
    const known = Math.min(3, names.filter(w => body.includes(w)).length);
    const repeated = all.some((other, j) => j !== i && other.includes(text.toLowerCase())) ? 1 : 0;
    const score = known + repeated * 2 + Math.min(names.length, 4) * 0.3 - (/\b(home|startseite|menü)\b/i.test(text) ? 3 : 0)
      - (/^(?:alle |unsere )?(?:rezepte|recipes|suche|search|login|anmelden|magazin|themen|shop)$/i.test(text) ? 5 : 0);
    if (score > most) { most = score; best = text; }
  });
  return best;
}

/** What the app can tell about a page from its sorted lines. */
function describe(lines, page) {
  const serves = lines.map(l => /(?:für|ergibt|serves|makes)?\s*((?:ca\. )?\d+(?:\s*(?:-|–|bis|to)\s*\d+)?\s*(?:personen|portionen|stück|servings|people))/i.exec(l.text.length < 60 ? l.text : '')?.[1]).find(Boolean);
  return { ...page, title: oneLine(page.title || '') || findTitle(lines), serves: page.serves || serves || '' };
}

export function fromLines(lines, page) {
  // An amount alone on its line belongs to the name on the next one ("500 g" / "Mehl").
  const ingredients = [];
  let pending = '';
  for (const { text } of lines.filter(l => l.use === 'ingredient')) {
    if (ONLY_AMOUNT.test(text)) { pending += `${text} `; continue; }
    ingredients.push(pending ? pending + text : ingredientHeading(text) || text);
    pending = '';
  }
  if (pending) ingredients.push(pending.trim());
  return build({
    title: oneLine(page.title || ''), keywords: page.title || '', serves: page.serves || '', source: page.url, ingredients,
    steps: groupSteps(lines.filter(l => l.use === 'step').map(l => l.text)),
  });
}

/* ---------- Page source ---------- */

/** The Shortcut copies a page as Base64, which keeps the parts that iOS drops when it copies a page as text. */
function decodePage(text) {
  const packed = text.replace(/\s+/g, '');
  if (packed.length < 200 || !/^[\w+/]+={0,2}$/.test(packed)) return null;
  let bytes;
  try { bytes = Uint8Array.from(atob(packed), c => c.charCodeAt(0)); } catch { return null; }
  const html = new TextDecoder().decode(bytes);
  const charset = /<meta[^>]+charset=["']?([\w-]+)/i.exec(html.slice(0, 4000))?.[1];
  if (!charset || /^utf-?8$/i.test(charset)) return html;
  try { return new TextDecoder(charset).decode(bytes); } catch { return html; }
}

const attribute = (tag, name) => plain(new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i').exec(tag || '')?.slice(1).find(Boolean));
function readSource(html) {
  const tags = html.match(/<(?:link|meta)\b[^>]*>/gi) || [];
  return {
    ld: [...html.matchAll(/<script[^>]*ld\+json[^>]*>([\s\S]*?)<\/script>/gi)].map(m => m[1]),
    url: attribute(tags.find(t => /rel=["']?canonical/i.test(t)), 'href') || attribute(tags.find(t => /og:url/i.test(t)), 'content'),
    title: attribute(tags.find(t => /og:title/i.test(t)), 'content') || oneLine(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1]),
    text: html.replace(/<!--[\s\S]*?-->/g, '').replace(/<(script|style|noscript|svg|nav|header|footer|form|head|template)\b[\s\S]*?<\/\1>/gi, '\n')
      .replace(/\s+/g, ' ').replace(/<\/?(?:p|li|ul|ol|div|h\d|tr|section|article|table|dt|dd|br)\b[^>]*>/gi, '\n'),
  };
}

/**
 * Reads pasted text. Returns one of
 *   { recipe }             recipe data was found
 *   { lines, page }        plain text, sorted as well as possible, for the user to check
 *   { problem }            'link', 'empty', or 'page' when a fetched page holds no recipe
 */
export function readPaste(pasted) {
  const text = pasted.trim();
  if (!text) return { problem: 'empty' };
  if (/^https?:\/\/\S+$/.test(text)) return { problem: 'link' };
  let page = {};
  const source = decodePage(text) ?? (/^<(?:!doctype|html)|ld\+json/i.test(text) ? text : null);
  if (text.startsWith(MARK)) {
    page = parseJson(text.slice(MARK.length));
    if (!page) return { problem: 'empty' };
  } else if (source) page = readSource(source);
  for (const data of [...array(page.ld).map(parseJson).map(d => findRecipe(d)), page.micro]) {
    if (!data) continue;
    const recipe = fromStructured(data, page);
    if (recipe.ingredients.length && recipe.steps.length) return { recipe };
  }
  const lines = sortLines(page.text ?? text);
  const found = lines.some(l => l.use !== 'skip');
  if (!lines.length || (source && !found)) return { problem: source ? 'page' : 'empty' };
  return { lines, page: describe(lines, { url: page.url, title: page.title }) };
}
