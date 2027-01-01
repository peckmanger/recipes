import * as store from './store.js';
import { h, icon, iconButton, button, toast, hideToast, ask, giveFile, giveText, copy, pickFile } from './ui.js';
import { TYPES, SEASONS, duration, clock, weekday, isoDate, isHeading, headingName } from './format.js';
import { planFor, showsTimes, axisLength } from './schedule.js';
import { newId, normalise, compareBackup, makeBackup, readBackup } from './recipe.js';
import { readPaste, fromLines } from './import.js';
import { recipeText, bookHtml } from './export.js';
import { recipes, drafts, go, goInstead, show, failed, percent, track, timeSummary, chip, header, planner } from './parts.js';
import { editor } from './editor.js';

const app = document.getElementById('app');
let season = 'all';
let search = null; // null while the search field is closed
let openIngredients = null; // recipe id whose ingredient list is open
let leaveEditor = null; // stores the open draft at once
const recent = new Date(0);
let lastBackup = null;

/* ---------- Access code ---------- */

const lockMark = () => h('div', { class: 'track', 'aria-hidden': 'true' },
  [['work', 8], ['wait', 52], ['work', 12], ['wait', 20], ['work', 8]].map(([c, w]) => h('span', { class: c, style: { width: `${w}%` } })));

const codeInput = (id, autocomplete) => h('input', { id, type: 'password', autocomplete, autocapitalize: 'off', required: true });

const isIos = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isInstalled = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;

// Not being able to remember the code must not keep anyone out.
const remember = () => store.remember().catch(console.error);

function setupScreen() {
  const code = codeInput('code', 'new-password');
  const again = codeInput('again', 'new-password');
  const error = h('p', { class: 'error', role: 'alert' });
  const submit = button('Start', null, 'primary', { type: 'submit' });
  show(h('form', {
    class: 'lock setup',
    onsubmit: async event => {
      event.preventDefault();
      if (code.value.length < 4) { error.textContent = 'Use at least 4 characters.'; return; }
      if (code.value !== again.value) { error.textContent = 'The two codes are different.'; return; }
      submit.disabled = true;
      try { await store.setUp(code.value); await remember(); await enter(); } catch (e) { submit.disabled = false; failed(e); }
    },
  }, lockMark(), h('h1', {}, 'Recipes'),
  isIos && !isInstalled && h('div', { class: 'notice field' }, h('span', {},
    'First add this page to your Home Screen: tap Share, then Add to Home Screen, and open it from there. Recipes you add in Safari do not carry over.')),
  h('p', {}, 'Choose an access code. It locks and encrypts the recipes on this device.'),
  h('p', {}, 'Nobody can reset it. If you forget it, only a backup file brings your recipes back.'),
  h('div', { class: 'field' }, h('label', { for: 'code' }, 'Access code'), code),
  h('div', { class: 'field' }, h('label', { for: 'again' }, 'The same code again'), again),
  error, submit));
}

function lockScreen() {
  const code = codeInput('code', 'current-password');
  const error = h('p', { class: 'error', role: 'alert' });
  const submit = button('Open', null, 'primary', { type: 'submit' });
  show(h('form', {
    class: 'lock',
    onsubmit: async event => {
      event.preventDefault();
      submit.disabled = true;
      error.textContent = '';
      try {
        if (await store.unlock(code.value)) { await remember(); await enter(); return; }
        error.textContent = 'That is not the right code.';
        code.select();
      } catch (e) { failed(e); }
      submit.disabled = false;
    },
  }, lockMark(), h('h1', {}, 'Recipes'),
  h('div', { class: 'field' }, h('label', { for: 'code' }, 'Access code'), code), error, submit,
  h('button', { type: 'button', class: 'link muted spaced', onclick: forgotCode }, 'Forgot the code?')));
  code.focus();
}

async function forgotCode() {
  const answer = await ask('Forgot the code?',
    'The recipes on this device cannot be opened without it. You can erase them, choose a new code, and then restore your last backup file.',
    [['Erase the recipes on this device', 'erase', 'danger']]);
  if (!answer) return;
  const sure = await ask('Erase everything?', 'Without a backup file the recipes are gone for good.', [['Erase', 'yes', 'danger']]);
  if (!sure) return;
  await store.eraseEverything();
  setupScreen();
}

/** Loads the recipes after unlocking. */
async function enter() {
  recipes.clear();
  drafts.clear();
  for (const r of await store.loadRecipes()) recipes.set(r.id, r);
  for (const d of await store.loadDrafts()) drafts.set(d.id, d);
  lastBackup = await store.lastBackup();
  route();
}

/* ---------- Overview ---------- */

const matches = (r, words) => {
  const text = `${r.title} ${r.ingredients.map(i => i.text).join(' ')} ${r.notes} ${(r.sections || []).map(s => `${s.title} ${s.text}`).join(' ')}`.toLocaleLowerCase('de');
  return words.every(w => text.includes(w));
};

function axisLabels(axis) {
  const label = m => (m < 180 && m % 60 ? duration(m) : `${m / 60} h`);
  return h('div', { class: 'axis', 'aria-hidden': 'true' },
    h('span', {}, `${label(axis)} before`),
    h('span', { style: { left: '33.3%' } }, label(axis * 2 / 3)),
    h('span', { style: { left: '66.7%' } }, label(axis / 3)),
    h('span', { class: 'meal' }, 'Meal'));
}

function overview() {
  const list = h('div');
  const fill = () => {
    const words = (search || '').toLocaleLowerCase('de').split(/\s+/).filter(Boolean);
    const shown = [...recipes.values()]
      .filter(r => season === 'all' || !r.seasons.length || r.seasons.includes(season))
      .filter(r => matches(r, words))
      .map(r => ({ r, plan: planFor(r) }));
    const axis = axisLength(shown.map(s => s.plan.total));
    const row = ({ r, plan }) => h('a', { class: 'row', href: `#/recipe/${r.id}` },
      h('span', { class: 'row-head' }, h('span', { class: 'row-title', lang: 'de' }, r.title),
        h('span', { class: 'row-time' }, timeSummary(plan))),
      track(plan, axis));
    const groups = TYPES.map(([type, label]) => {
      const rows = shown.filter(s => s.r.type === type).sort((a, b) => a.r.title.localeCompare(b.r.title, 'de'));
      return rows.length && h('section', { class: 'group' }, h('h2', {}, label), rows.map(row));
    });
    list.replaceChildren(...(shown.length ? [axisLabels(axis), ...groups.filter(Boolean),
      h('div', { class: 'legend' }, h('span', {}, h('i'), 'You work'), h('span', {}, h('i', { class: 'wait' }), 'It rests or cooks'),
        shown.some(s => s.plan.items.some(i => i.kind === 'quick')) && h('span', {}, h('i', { class: 'quick' }), 'Quick'))]
      : [h('p', { class: 'muted' }, words.length ? 'No recipe matches this search.' : 'No recipes for this season yet.')]));
  };

  const field = search !== null && h('input', {
    type: 'search', 'aria-label': 'Search recipes', placeholder: 'Name or ingredient', value: search,
    oninput: event => { search = event.target.value; fill(); },
  });
  show(
    h('div', { class: 'bar' }, h('h1', {}, 'Recipes'), h('div', { class: 'icons' },
      recipes.size > 0 && iconButton('search', search === null ? 'Search' : 'Close search', () => { search = search === null ? '' : null; overview(); app.querySelector('input[type=search]')?.focus(); }),
      iconButton('settings', 'Backup and settings', () => go('/settings')),
      iconButton('add', 'Add recipe', () => go('/add')))),
    field && h('div', { class: 'spaced' }, field),
    recipes.size > 0 && h('div', { class: 'chips filters' }, [['all', 'All'], ...SEASONS].map(([id, label]) =>
      chip(label, season === id, () => { season = id; overview(); }))),
    [...drafts.values()].map(d => h('div', { class: 'notice' }, h('span', {}, `Not saved yet: ${d.title || 'Untitled recipe'}`),
      button('Continue', () => go(`/edit/${d.id}`), 'small'))),
    backupNotice(),
    recipes.size ? list : h('div', { class: 'empty' }, h('h2', {}, 'No recipes yet'),
      h('p', {}, 'Write one down, or bring one in from a website.'),
      h('div', { class: 'stack' }, button('Add the first recipe', () => go('/add'), 'primary'),
        button('Restore a backup', restore))),
  );
  if (recipes.size) fill();
}

const unsaved = () => [...recipes.values()].filter(r => Date.parse(r.updatedAt) > (lastBackup ? Date.parse(lastBackup) : recent)).length;

function backupNotice() {
  const count = unsaved();
  const days = lastBackup ? (Date.now() - Date.parse(lastBackup)) / 864e5 : Infinity;
  if (count < 3 || (days < 14 && count < 10)) return null;
  return h('div', { class: 'notice' }, h('span', {}, `${count} recipes are not in a backup yet.`), button('Back up', backup, 'small'));
}

/* ---------- Recipe ---------- */

function timelineLabels(plan) {
  const at = date => (date - plan.start) / (plan.end - plan.start);
  const labels = [];
  const marks = [];
  const free = (x, width) => labels.every(l => Math.abs(l.x - x) >= width);
  labels.push({ x: 0, text: clock(plan.start), style: { left: '0' } }, { x: 1, text: clock(plan.end), style: { right: '0' } });
  for (let n = 1; n < plan.days; n++) {
    const x = at(new Date(plan.start.getFullYear(), plan.start.getMonth(), plan.start.getDate() + n));
    marks.push(h('span', { class: 'midnight', style: { left: percent(x, 1) } }));
    if (free(x, 0.13)) labels.push({ x, text: `Day ${n + 1}`, style: { left: percent(x, 1), 'padding-left': '5px' } });
  }
  // The end of the longest rest is the time to be back in the kitchen.
  const rest = plan.items.filter(i => i.kind === 'wait').sort((a, b) => b.minutes - a.minutes)[0];
  if (rest && free(at(rest.end), 0.17)) labels.push({ x: at(rest.end), text: clock(rest.end), style: { right: percent(1 - at(rest.end), 1), 'padding-right': '5px' } });
  return [h('div', { class: 'timeline-labels' }, labels.map(l => h('span', { style: l.style }, l.text))), marks];
}

function stepBlock(item, recipe, number) {
  const { step, minutes } = item;
  if (item.lead) return null;
  const timed = showsTimes(recipe);
  const uses = step ? recipe.ingredients.filter(i => step.ingredients.includes(i.id)) : [];
  const usesList = uses.length > 0 && h('ul', { class: 'uses' }, uses.map(i => h('li', {}, i.text)));
  const late = timed && item.late && h('p', { class: 'missed' }, recipe.planBy === 'start'
    ? `Set for ${step.startsAt}, but the steps before end at ${clock(item.start)}.`
    : `Set for ${step.startsAt}, but it has to start at ${clock(item.start)} to eat on time.`);
  const side = timed ? h('time', {}, clock(item.start)) : h('span', { class: 'number' }, number || '');
  if (item.kind === 'quick') {
    return h('div', { class: 'slot' }, side, h('div', { class: 'block quick' },
      h('div', { class: 'block-head' }, h('h3', {}, step.title || 'Quick task'), h('span', {}, minutes ? `${duration(minutes)} before` : 'in between')),
      step.text && h('p', {}, step.text), usesList));
  }
  if (item.kind === 'wait') {
    const height = Math.min(150, Math.round(70 + 22 * Math.log2(1 + minutes / 60)));
    const overnight = item.start.toDateString() !== item.end.toDateString();
    return h('div', { class: 'slot' }, side, h('div', { class: 'block wait', style: { 'min-height': `${height}px` } }, h('div', {},
      h('div', { class: 'block-head' }, h('h3', {}, step ? step.title || 'Rest' : overnight ? 'Until the next day' : 'Time in between'),
        h('span', { class: minutes ? 'num' : 'none' }, minutes ? duration(minutes) : 'no time set')),
      step?.text && h('p', {}, step.text), late, usesList)));
  }
  const length = h('span', {}, minutes ? duration(minutes) : 'no time set');
  return h('div', { class: 'slot' }, side, h('div', { class: 'block work' },
    h('div', { class: 'block-head' }, h('h3', {}, step.title || `Step ${number}`), length),
    step.text && h('p', {}, step.text), late, usesList));
}

function recipeScreen(id) {
  const recipe = recipes.get(id);
  if (!recipe) { go('/'); return; }
  const body = h('div');

  const update = () => {
    const plan = planFor(recipe);
    const timed = showsTimes(recipe);
    const [labels, marks] = plan.total && timed ? timelineLabels(plan) : [];
    const days = [];
    for (const item of plan.items) (days[item.day] ||= []).push(item);
    const numbers = new Map(recipe.steps.filter(s => s.kind !== 'quick').map((s, n) => [s, n + 1]));
    body.replaceChildren(...[
      plan.untimed > 0 && h('p', { class: 'hint' }, plan.untimed === 1 ? 'One step has no time yet, so allow more time.' : `${plan.untimed} steps have no time yet, so allow more time.`),
      !timed && plan.total > 0 && h('p', { class: 'sum' }, timeSummary(plan)),
      plan.total > 0 && h('div', { class: `timeline${timed ? '' : ' plain'}`, 'aria-hidden': 'true' }, labels, h('div', { class: 'timeline-bar' }, track(plan, plan.total, true), marks)),
      ingredientList(),
      ...days.map((items, day) => h('section', { class: 'day' },
        (timed || plan.days > 1) && h('h2', {}, plan.days > 1 ? [`Day ${day} `, timed && h('small', {}, weekday(items[0].start))] : weekday(items[0].start)),
        items.map(item => stepBlock(item, recipe, numbers.get(item.step))))).filter(Boolean),
    ].filter(Boolean));
  };
  const ingredientList = () => {
    if (!recipe.ingredients.length) return null;
    const count = recipe.ingredients.filter(i => !isHeading(i)).length;
    return h('details', { class: 'ingredients', open: openIngredients === id, ontoggle: event => { openIngredients = event.target.open ? id : null; } },
      h('summary', {}, `${count} ingredient${count === 1 ? '' : 's'}`, icon('open')),
      h('ul', {}, recipe.ingredients.map(i => h('li', { class: isHeading(i) && 'heading' }, isHeading(i) ? headingName(i) : i.text))));
  };
  const plans = planner(recipe, () => { store.saveRecipes([recipe]).catch(failed); update(); });

  const facts = [recipe.serves, ...SEASONS.filter(s => recipe.seasons.includes(s[0])).map(s => s[1])].filter(Boolean).join(', ');
  update();
  show(
    h('div', { class: 'bar flush' }, iconButton('back', 'Back to recipes', () => go('/')), h('div', { class: 'bar' },
      iconButton('share', 'Share recipe', () => giveText(recipe.title, recipeText(recipe))),
      iconButton('edit', 'Edit recipe', () => go(`/edit/${id}`)))),
    h('h1', { class: 'recipe-title', lang: 'de' }, recipe.title),
    facts && h('p', { class: 'facts' }, facts),
    recipe.steps.length > 0 && plans.box,
    body,
    recipe.notes && h('section', { class: 'after' }, h('h2', {}, 'Notes'), h('p', {}, recipe.notes)),
    recipe.sections?.length > 0 && h('div', { class: 'after extras' }, recipe.sections.map(s => h('details', { class: 'ingredients' },
      h('summary', {}, s.title || 'More', icon('open')), h('p', {}, s.text)))),
    recipe.source && h('p', { class: 'after muted' }, 'From ', h('a', { href: recipe.source, target: '_blank', rel: 'noopener noreferrer' }, new URL(recipe.source).hostname.replace(/^www\./, ''))),
  );
}

/** Opens a new recipe in the editor. It is kept as a draft from the start. */
async function startDraft(recipe) {
  drafts.set(recipe.id, recipe);
  await store.saveDraft(recipe).catch(failed);
  goInstead(`/edit/${recipe.id}`);
}

/* ---------- Add and import ---------- */

const SHORTCUT = 'Copy recipe';

async function takePaste(text) {
  const result = readPaste(text);
  if (result.recipe) return startDraft({ ...result.recipe, imported: true });
  if (result.lines) return sortScreen(result.lines, result.page);
  if (result.problem === 'link') {
    const answer = await ask('This is only a link', 'The Copy recipe shortcut can fetch the page. When it says the recipe is copied, come back here and tap Paste again.',
      [['Fetch it', 'run', 'primary'], ['I don’t have the shortcut yet', 'setup']]);
    if (answer === 'run') location.href = `shortcuts://run-shortcut?name=${encodeURIComponent(SHORTCUT)}&input=text&text=${encodeURIComponent(text.trim())}`;
    if (answer === 'setup') go('/shortcut');
    return;
  }
  toast(result.problem === 'page'
    ? 'This website did not hand over the recipe. Select and copy the text of the page instead.'
    : 'There is no recipe in what was copied.');
}

function addScreen() {
  const field = h('textarea', { id: 'paste', rows: 4, 'aria-label': 'Copied recipe', placeholder: 'Or paste the text of a recipe here' });
  const paste = async () => {
    let text;
    try { text = await navigator.clipboard.readText(); } catch { toast('Paste into the field below instead.'); field.focus(); return; }
    takePaste(text);
  };
  show(
    header('Add a recipe', '/'),
    h('div', { class: 'stack spaced' }, button('Write it down', () => startDraft(normalise({ id: newId() })), 'primary')),
    h('section', { class: 'section' }, h('h2', {}, 'From a website'),
      h('ol', { class: 'howto' },
        h('li', {}, 'In Safari, tap Share, then Copy recipe. Without the shortcut, select all the text of the page and copy it.'),
        h('li', {}, 'Come back here and paste. Menus, adverts and comments are left out.')),
      button('Paste recipe', paste),
      h('div', { class: 'spaced' }, field),
      h('div', { class: 'spaced' }, button('Use this text', () => takePaste(field.value)))),
    h('section', { class: 'section' }, h('h2', {}, 'Set up Copy recipe'),
      h('p', {}, 'A shortcut you make once per iPhone. It reads recipes more exactly than copied text.'),
      h('div', { class: 'stack' }, button('Show me how', () => go('/shortcut')))),
  );
}

function shortcutScreen() {
  const action = (name, ...rest) => h('li', {}, 'Add the action ', h('b', {}, name), ...rest);
  show(
    header('Set up Copy recipe', '/add'),
    h('p', { class: 'spaced' }, 'If you made the earlier version with a script, delete it first. This one needs no script and no change in Settings.'),
    h('ol', { class: 'howto' },
      h('li', {}, 'In the Shortcuts app, tap + and name the new shortcut ', h('b', {}, SHORTCUT), '.'),
      h('li', {}, 'Open its details (the i button) and turn on ', h('b', {}, 'Show in Share Sheet'), '. A Receive block appears at the top.'),
      h('li', {}, 'In that block, leave only URLs and Safari webpages switched on. Set If there’s no input to ', h('b', {}, 'Get Clipboard'), '.'),
      action('Get Contents of URL', '. Its address must be Shortcut Input.'),
      action('Base64 Encode', '. It must say Encode, and use Contents of URL.'),
      action('Copy to Clipboard', ', with Base64 Encoded.'),
      action('Show Notification', ' and write: Recipe copied.'),
      h('li', {}, 'Tap Done.')),
    h('p', {}, 'To use it, open a recipe in Safari and tap Share, then Copy recipe. Or copy the link of a recipe and run the shortcut. The first time on each website, iOS asks whether it may connect. Allow it.'),
    h('p', { class: 'muted spaced' }, 'You should see “Recipe copied” each time. If you don’t, the shortcut stopped at one of its actions.'),
    h('div', { class: 'stack' }, button('Copy the name', () => copy(SHORTCUT, 'Name copied'))),
  );
}

const USES = { ingredient: 'Ingredient', step: 'Step', skip: 'Leave out' };

function sortScreen(lines, page) {
  const title = h('input', { id: 'name', value: page.title || '', autocomplete: 'off' });
  const count = use => lines.filter(l => l.use === use).length;
  const summary = h('p', { class: 'muted spaced' });
  const sum = () => { summary.textContent = `${count('ingredient')} lines for ingredients, ${count('step')} for steps. Tap a line to change what it is.`; };
  sum();
  const nothing = lines.every(l => l.use === 'skip');
  const rowOf = line => {
    const label = h('span');
    const row = h('button', { type: 'button', onclick: () => {
      const order = Object.keys(USES);
      line.use = order[(order.indexOf(line.use) + 1) % order.length];
      paint();
      sum();
    } }, label, h('span', {}, line.text));
    const paint = () => { label.textContent = USES[line.use]; row.className = line.use === 'step' ? 'step-line' : line.use; };
    paint();
    return h('li', {}, row);
  };
  const list = some => h('ul', { class: 'lines' }, some.map(rowOf));
  const kept = lines.filter(l => l.use !== 'skip');
  const left = lines.filter(l => l.use === 'skip');
  show(
    header('Check the text', '/'),
    nothing && h('p', { class: 'spaced' }, 'The app could not tell which lines are the recipe, so here is everything that was copied.'),
    summary,
    h('div', { class: 'field' }, h('label', { for: 'name' }, 'Name'), title),
    kept.length > 0 && list(kept),
    nothing ? list(left) : left.length > 0 && h('details', { class: 'ingredients left-out' },
      h('summary', {}, `Left out, ${left.length} line${left.length === 1 ? '' : 's'}`, icon('open')), list(left)),
    button('Continue', () => {
      if (!lines.some(l => l.use !== 'skip')) { toast('Mark at least one ingredient or step.'); return; }
      startDraft({ ...fromLines(lines, { ...page, title: title.value }), imported: true });
    }, 'primary'),
  );
  scrollTo(0, 0);
}

/* ---------- Backup and settings ---------- */

async function backup() {
  try {
    const at = new Date();
    const all = [...recipes.values()];
    if (!await giveFile(`recipes-backup-${isoDate(at)}.json`, 'application/json', makeBackup(all))) return;
    lastBackup = at.toISOString();
    await store.setLastBackup(lastBackup);
    toast(`Backup of ${all.length} recipe${all.length === 1 ? '' : 's'} made.`);
    route();
  } catch (error) { failed(error); }
}

async function restore() {
  const file = await pickFile('.json,application/json');
  if (!file) return;
  try {
    const incoming = readBackup(await file.text());
    if (!incoming.length) { toast('This backup has no recipes in it.'); return; }
    const { added, newer, kept } = compareBackup([...recipes.values()], incoming);
    let choice = 'add';
    if (recipes.size) {
      choice = await ask(`${incoming.length} recipe${incoming.length === 1 ? '' : 's'} in this backup`,
        `${added.length} not on this device\n${newer.length} newer than here\n${kept.length} the same or older than here`,
        [added.length + newer.length > 0 && [`Add ${added.length}, update ${newer.length}`, 'add', 'primary'], ['Replace all recipes here', 'replace', 'danger']].filter(Boolean));
      if (!choice) return;
      if (choice === 'replace' && !await ask('Replace all recipes?',
        `The ${recipes.size} recipes on this device are removed and the ${incoming.length} from the backup take their place.`, [['Replace', 'yes', 'danger']])) return;
    }
    const replace = choice === 'replace';
    await store.saveRecipes(replace ? incoming : [...added, ...newer], { replace });
    await enter();
    toast(replace ? `${incoming.length} recipes restored.` : `${added.length} added, ${newer.length} updated.`);
  } catch (error) { failed(error); }
}

async function changeCode() {
  const current = codeInput('current', 'current-password');
  const next = codeInput('next', 'new-password');
  const again = codeInput('again', 'new-password');
  const error = h('p', { class: 'error', role: 'alert' });
  const submit = button('Change the code', null, 'primary', { type: 'submit' });
  show(header('Access code', '/settings'), h('form', {
    onsubmit: async event => {
      event.preventDefault();
      if (next.value.length < 4) { error.textContent = 'Use at least 4 characters.'; return; }
      if (next.value !== again.value) { error.textContent = 'The two new codes are different.'; return; }
      submit.disabled = true;
      try {
        if (await store.changeCode(current.value, next.value)) { goInstead('/settings'); setTimeout(toast, 50, 'Code changed.'); return; }
        error.textContent = 'The current code is not right.';
      } catch (e) { failed(e); }
      submit.disabled = false;
    },
  }, [['current', 'Current code', current], ['next', 'New code', next], ['again', 'The new code again', again]].map(([id, label, input]) =>
    h('div', { class: 'field' }, h('label', { for: id }, label), input)), error, submit));
}

async function settings() {
  const asks = await store.asksEveryTime();
  const count = unsaved();
  const none = recipes.size === 0;
  show(
    header('Backup and settings', '/'),
    h('section', { class: 'section' }, h('h2', {}, 'Backup'),
      h('p', {}, 'Your recipes are only on this device. ',
        lastBackup ? `Last backup: ${new Date(lastBackup).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}. ` : 'There is no backup yet. ',
        lastBackup && (count ? `${count} changed since.` : 'Nothing changed since.')),
      h('div', { class: 'stack' }, button('Back up all recipes', backup, 'primary', { disabled: none }), button('Restore a backup', restore)),
      h('p', { class: 'hint' }, 'The backup file is not locked by your code. Keep it somewhere private, such as iCloud Drive.')),
    h('section', { class: 'section' }, h('h2', {}, 'Export'),
      h('p', {}, 'One page with every recipe, to read or print without this app. It cannot be restored from.'),
      button('Export as a web page', () => giveFile(`recipes-${isoDate(new Date())}.html`, 'text/html', bookHtml([...recipes.values()])).catch(failed), '', { disabled: none })),
    h('section', { class: 'section' }, h('h2', {}, 'Access code'),
      h('p', {}, 'The code encrypts the recipes on this device, which remembers it until you lock the app. The app itself is a public web page, but it holds none of your recipes.'),
      h('div', { class: 'stack' }, button('Change the code', () => go('/code')), button('Lock now', async () => { await store.forget(); lockNow(); })),
      h('button', {
        type: 'button', class: 'switch', role: 'switch', 'aria-checked': String(asks),
        onclick: async () => { await store.setAskEveryTime(!asks).catch(failed); settings(); },
      }, 'Ask for the code every time', h('i'))),
  );
}

function lockNow() {
  leaveEditor?.();
  leaveEditor = null;
  // A draft being written still needs the key, so wait for it.
  store.settled().then(() => { store.lock(); recipes.clear(); drafts.clear(); });
  search = null;
  lockScreen();
}

/* ---------- Start ---------- */

function route() {
  if (!store.isUnlocked()) return;
  leaveEditor?.();
  leaveEditor = null;
  document.querySelector('dialog')?.close();
  const [, screen, id, part] = location.hash.replace(/^#/, '').split('/');
  const screens = { recipe: recipeScreen, edit: () => { leaveEditor = editor(id, part); }, add: addScreen, shortcut: shortcutScreen, settings, code: changeCode };
  (Object.hasOwn(screens, screen) ? screens[screen] : overview)(id);
}

const scrolls = new Map(); // where the overview and the editor were scrolled to
const isOverview = hash => /^#?\/?$/.test(hash);
addEventListener('hashchange', event => {
  hideToast();
  const from = new URL(event.oldURL).hash;
  const to = location.hash;
  scrolls.set(isOverview(from) ? '' : from, scrollY);
  route();
  // Coming back from a step leads to the same place in the list of steps.
  scrollTo(0, isOverview(to) ? scrolls.get('') || 0 : from.startsWith(`${to}/`) ? scrolls.get(to) || 0 : 0);
});

// With "Ask for the code every time", also ask again when the app was out of sight for four hours.
let hiddenAt = 0;
document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState === 'hidden') { hiddenAt = Date.now(); leaveEditor?.(); return; }
  if (store.isUnlocked() && hiddenAt && Date.now() - hiddenAt > 4 * 36e5 && await store.asksEveryTime()) lockNow();
});

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').then(worker => worker.update()).catch(console.error);

try {
  if (!globalThis.crypto?.subtle || !globalThis.indexedDB) throw new Error('This browser is too old for the recipe book.');
  if (!await store.isSetUp()) setupScreen();
  else if (await store.resume()) await enter();
  else lockScreen();
} catch (error) {
  show(h('div', { class: 'lock' }, h('h1', {}, 'Recipes'), h('p', {}, `The app could not start. ${error.message}`), button('Try again', () => location.reload())));
}
