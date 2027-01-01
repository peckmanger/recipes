import * as store from './store.js';
import { h, icon, iconButton, button, toast, hideToast, ask, giveFile, giveText, copy, pickFile } from './ui.js';
import { TYPES, SEASONS, duration, clock, weekday, when, localInput, isoDate, isHeading } from './format.js';
import { schedule, mealTime, axisLength } from './schedule.js';
import { newId, newStep, normalise, updateIngredients, compareBackup, makeBackup, readBackup } from './recipe.js';
import { readPaste, fromLines } from './import.js';
import { recipeText, bookHtml } from './export.js';

const app = document.getElementById('app');
const recipes = new Map();
const drafts = new Map();
let season = 'all';
let search = null; // null while the search field is closed
let openIngredients = null; // recipe id whose ingredient list is open
let leaveEditor = null; // stores the open draft at once

const go = path => { location.hash = path; };
// Leaves a finished form out of the history, so that swiping back does not reopen it.
const goInstead = path => { location.replace(`#${path}`); };
const show = (...nodes) => { app.replaceChildren(...nodes.flat().filter(Boolean)); };
const failed = error => { console.error(error); toast(`That did not work: ${error.message || error}`); };
const recent = new Date(0);
let lastBackup = null;

/* ---------- Shared pieces ---------- */

const percent = (part, whole) => `${(part / whole) * 100}%`;

function track(plan, axis, tall = false) {
  return h('div', { class: `track${tall ? ' tall' : ''}${plan.total > axis ? ' long' : ''}`, 'aria-hidden': 'true' },
    plan.items.filter(i => i.minutes).map(i => h('span', { class: i.kind, style: { width: percent(i.minutes, axis) } })));
}

function timeSummary(plan) {
  if (!plan.items.length) return ['no steps yet'];
  if (!plan.total) return ['no times yet'];
  const work = plan.work === plan.total ? ', all work' : `, ${duration(plan.work)} work`;
  return [h('b', {}, duration(plan.total)), plan.untimed ? `, ${plan.untimed} untimed` : work];
}

const chip = (label, pressed, onclick) =>
  h('button', { type: 'button', class: 'chip', 'aria-pressed': String(pressed), onclick }, label);

const header = (title, backTo, ...actions) => h('div', { class: 'bar flush' },
  iconButton('back', 'Back', () => go(backTo)), title && h('h2', {}, title),
  actions.length ? h('div', { class: 'bar' }, actions) : h('span', { class: 'icon' }));

/* ---------- Access code ---------- */

const lockMark = () => h('div', { class: 'track', 'aria-hidden': 'true' },
  [['work', 8], ['wait', 52], ['work', 12], ['wait', 20], ['work', 8]].map(([c, w]) => h('span', { class: c, style: { width: `${w}%` } })));

const codeInput = (id, autocomplete) => h('input', { id, type: 'password', autocomplete, autocapitalize: 'off', required: true });

const isIos = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isInstalled = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;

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
      try { await store.setUp(code.value); await enter(); } catch (e) { submit.disabled = false; failed(e); }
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
        if (await store.unlock(code.value)) { await enter(); return; }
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
  const text = `${r.title} ${r.ingredients.map(i => i.text).join(' ')} ${r.notes}`.toLocaleLowerCase('de');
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
      .map(r => ({ r, plan: schedule(r.steps, mealTime(r)) }));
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
      h('div', { class: 'legend' }, h('span', {}, h('i'), 'You work'), h('span', {}, h('i', { class: 'wait' }), 'It rests or cooks'))]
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

function stepBlock(item, recipe) {
  const { step, minutes } = item;
  const uses = step ? recipe.ingredients.filter(i => step.ingredients.includes(i.id)).map(i => i.text).join(', ') : '';
  const usesLine = uses && h('p', { class: 'uses' }, uses);
  const time = h('time', {}, clock(item.start));
  if (item.kind === 'wait') {
    const height = Math.min(150, Math.round(70 + 22 * Math.log2(1 + minutes / 60)));
    return h('div', { class: 'slot' }, time, h('div', { class: 'block wait', style: { 'min-height': `${height}px` } }, h('div', {},
      h('div', { class: 'block-head' }, h('h3', {}, step ? step.title || 'Rest' : 'Until the next day'),
        h('span', { class: minutes ? 'num' : 'none' }, minutes ? duration(minutes) : 'no time set')),
      step?.text && h('p', {}, step.text), usesLine)));
  }
  const length = h('span', {}, minutes ? duration(minutes) : 'no time set');
  return h('div', { class: 'slot' }, time, h('div', { class: 'block work' },
    h('div', { class: 'block-head' }, h('h3', {}, step.title || `Step ${item.index + 1}`), length),
    step.text && h('p', {}, step.text), usesLine));
}

function recipeScreen(id) {
  const recipe = recipes.get(id);
  if (!recipe) { go('/'); return; }
  const startText = h('b');
  const startLabel = h('small', {}, 'Start');
  const eatText = h('b');
  const body = h('div');
  const input = h('input', { type: 'datetime-local', 'aria-label': 'Meal time' });

  const update = () => {
    const plan = schedule(recipe.steps, mealTime(recipe));
    startText.textContent = when(plan.start);
    startLabel.textContent = plan.start < new Date() ? 'Start, already past' : 'Start';
    eatText.textContent = when(plan.end);
    const [labels, marks] = plan.total ? timelineLabels(plan) : [];
    const days = [];
    for (const item of plan.items) (days[item.day] ||= []).push(item);
    body.replaceChildren(...[
      plan.untimed > 0 && h('p', { class: 'hint' }, plan.untimed === 1 ? 'One step has no time yet, so allow more time.' : `${plan.untimed} steps have no time yet, so allow more time.`),
      plan.total > 0 && h('div', { class: 'timeline', 'aria-hidden': 'true' }, labels, h('div', { class: 'timeline-bar' }, track(plan, plan.total, true), marks)),
      ingredientList(),
      ...days.map((items, day) => h('section', { class: 'day' },
        h('h2', {}, plan.days > 1 ? [`Day ${day} `, h('small', {}, weekday(items[0].start))] : weekday(items[0].start)),
        items.map(item => stepBlock(item, recipe)))).filter(Boolean),
    ].filter(Boolean));
  };
  const ingredientList = () => {
    if (!recipe.ingredients.length) return null;
    const count = recipe.ingredients.filter(i => !isHeading(i)).length;
    return h('details', { class: 'ingredients', open: openIngredients === id, ontoggle: event => { openIngredients = event.target.open ? id : null; } },
      h('summary', {}, `${count} ingredient${count === 1 ? '' : 's'}`, icon('open')),
      h('ul', {}, recipe.ingredients.map(i => h('li', { class: isHeading(i) && 'heading' }, i.text))));
  };

  input.value = localInput(mealTime(recipe));
  input.addEventListener('change', () => {
    recipe.mealAt = input.value || null;
    if (!input.value) input.value = localInput(mealTime(recipe));
    store.saveRecipes([recipe]).catch(failed);
    update();
  });
  if (matchMedia('(pointer: fine)').matches) input.addEventListener('click', () => { try { input.showPicker(); } catch { /* typing still works */ } });

  const facts = [recipe.serves, ...SEASONS.filter(s => recipe.seasons.includes(s[0])).map(s => s[1])].filter(Boolean).join(', ');
  update();
  show(
    h('div', { class: 'bar flush' }, iconButton('back', 'Back to recipes', () => go('/')), h('div', { class: 'bar' },
      iconButton('share', 'Share recipe', () => giveText(recipe.title, recipeText(recipe))),
      iconButton('edit', 'Edit recipe', () => go(`/edit/${id}`)))),
    h('h1', { class: 'recipe-title', lang: 'de' }, recipe.title),
    facts && h('p', { class: 'facts' }, facts),
    recipe.steps.length > 0 && h('div', { class: 'times' },
      h('div', { class: 'time-box' }, startLabel, startText),
      h('div', { class: 'time-box eat' }, h('small', {}, 'Eat, tap to change'), eatText, input)),
    body,
    recipe.notes && h('section', { class: 'after' }, h('h2', {}, 'Notes'), h('p', {}, recipe.notes)),
    recipe.source && h('p', { class: 'after muted' }, 'From ', h('a', { href: recipe.source, target: '_blank', rel: 'noopener noreferrer' }, new URL(recipe.source).hostname.replace(/^www\./, ''))),
  );
}

/* ---------- Editor ---------- */

function editor(id) {
  const saved = recipes.get(id);
  const draft = structuredClone(drafts.get(id) || saved || null);
  if (!draft) { go('/'); return; }
  let changed = drafts.has(id);
  let timer = null;
  let openStep = null;

  const keep = () => {
    if (!timer) return;
    clearTimeout(timer);
    timer = null;
    store.saveDraft(draft).catch(failed);
  };
  const touch = () => {
    changed = true;
    drafts.set(id, draft);
    clearTimeout(timer);
    timer = setTimeout(keep, 500);
  };
  const forget = () => { clearTimeout(timer); timer = null; changed = false; drafts.delete(id); };
  leaveEditor = keep;

  const save = async () => {
    const recipe = normalise(draft);
    if (!recipe.title) { toast('Give the recipe a name first.'); title.focus(); return; }
    recipe.updatedAt = new Date().toISOString();
    clearTimeout(timer);
    timer = null;
    try {
      await store.saveRecipes([recipe]);
      forget();
      recipes.set(id, recipe);
      await store.deleteDraft(id);
      goInstead(`/recipe/${id}`);
    } catch (error) { failed(error); }
  };
  const cancel = async () => {
    if (changed) {
      const answer = await ask(saved ? 'Discard your changes?' : 'Discard this recipe?', '', [['Discard', 'yes', 'danger'], ['Finish it later', 'later']]);
      if (!answer) return;
      if (answer === 'later') { keep(); goInstead('/'); return; }
      forget();
      await store.deleteDraft(id);
    }
    goInstead(saved ? `/recipe/${id}` : '/');
  };
  const remove = async () => {
    if (!await ask('Delete this recipe?', 'It stays in backups you made earlier.', [['Delete', 'yes', 'danger']])) return;
    try {
      forget();
      await store.deleteRecipe(id);
      recipes.delete(id);
      goInstead('/');
    } catch (error) { failed(error); }
  };

  const bind = (target, name, props = {}) => ({ ...props, value: target[name] ?? '', oninput: event => { target[name] = event.target.value; touch(); } });
  const choice = (label, pairs, isOn, pick, hint) => {
    const box = h('div', { class: 'chips', role: 'group', 'aria-label': label });
    const fill = () => box.replaceChildren(...pairs.map(([value, text]) => chip(text, isOn(value), () => { pick(value); touch(); fill(); })));
    fill();
    return h('div', { class: 'field' }, h('span', { class: 'label' }, label), box, hint && h('p', { class: 'hint' }, hint));
  };

  const title = h('input', bind(draft, 'title', { id: 'title', autocomplete: 'off', autocapitalize: 'sentences' }));

  /* Steps */
  const stepsBox = h('div', { class: 'steps' });
  const summary = h('div');
  const updateSummary = () => {
    const plan = schedule(draft.steps, mealTime(draft));
    summary.replaceChildren(...(plan.total ? [h('p', { class: 'hint' }, timeSummary(plan), plan.days > 1 && `, over ${plan.days} days`), h('div', { class: 'spaced' }, track(plan, plan.total))] : []));
    return plan;
  };
  const drawSteps = () => {
    const plan = updateSummary();
    const dayOf = new Map(plan.items.filter(i => i.step).map(i => [i.index, i.day]));
    stepsBox.replaceChildren(...draft.steps.flatMap((step, index) => [
      plan.days > 1 && dayOf.get(index) !== dayOf.get(index - 1) && h('p', { class: 'day-mark' }, `Day ${dayOf.get(index)}`),
      stepCard(step, index),
    ]).filter(Boolean));
  };
  const move = (index, by) => {
    const [step] = draft.steps.splice(index, 1);
    draft.steps.splice(index + by, 0, step);
    touch();
    drawSteps();
  };
  const stepCard = (step, index) => {
    const isOpen = openStep === step.id;
    const row = h('button', {
      type: 'button', class: 'step-row', 'aria-expanded': String(isOpen),
      onclick: () => { openStep = isOpen ? null : step.id; drawSteps(); },
    }, h('span', {}, step.title || step.text || `Step ${index + 1}`),
    step.minutes ? h('span', {}, duration(step.minutes)) : h('span', { class: 'unset' }, 'Set time'));
    if (!isOpen) return h('div', { class: `step ${step.kind}` }, row);

    const hours = h('input', { type: 'text', inputmode: 'numeric', 'aria-label': 'Hours', maxlength: 3, value: step.minutes ? String(Math.floor(step.minutes / 60)) : '', placeholder: '0' });
    const minutes = h('input', { type: 'text', inputmode: 'numeric', 'aria-label': 'Minutes', maxlength: 4, value: step.minutes ? String(step.minutes % 60) : '', placeholder: '0' });
    const setLength = () => {
      step.minutes = (parseInt(hours.value, 10) || 0) * 60 + (parseInt(minutes.value, 10) || 0) || null;
      touch();
      updateSummary();
    };
    hours.addEventListener('input', setLength);
    minutes.addEventListener('input', setLength);
    const flag = (name, on) => () => { step[name] = on; touch(); drawSteps(); };
    const linkable = draft.ingredients.filter(i => i.text.trim() && !isHeading(i));

    return h('div', { class: `step ${step.kind}` }, row, h('div', { class: 'step-form' },
      h('div', { class: 'field' }, h('label', { for: 'step-title' }, 'Short name'), h('input', bind(step, 'title', { id: 'step-title', autocomplete: 'off' }))),
      h('div', { class: 'field' }, h('label', { for: 'step-text' }, 'What to do'), h('textarea', bind(step, 'text', { id: 'step-text', rows: 4 }))),
      h('div', { class: 'field' }, h('div', { class: 'chips' },
        chip('You work', step.kind === 'work', flag('kind', 'work')), chip('It rests or cooks', step.kind === 'wait', flag('kind', 'wait')))),
      h('div', { class: 'field' }, h('span', { class: 'label' }, 'How long'), h('div', { class: 'length' }, hours, 'h', minutes, 'min',
        step.kind === 'wait' && h('button', { type: 'button', class: 'chip', onclick: () => { step.minutes = 720; touch(); drawSteps(); } }, 'Overnight'))),
      index > 0 && h('button', { type: 'button', class: 'switch', role: 'switch', 'aria-checked': String(step.newDay), onclick: flag('newDay', !step.newDay) },
        'Starts on a new day', h('i')),
      linkable.length > 0 && h('div', { class: 'field' }, h('span', { class: 'label' }, 'Ingredients used here'), h('div', { class: 'chips uses-chips' },
        linkable.map(i => {
          const toggle = chip(i.text, step.ingredients.includes(i.id), () => {
            const on = !step.ingredients.includes(i.id);
            step.ingredients = on ? [...step.ingredients, i.id] : step.ingredients.filter(x => x !== i.id);
            toggle.setAttribute('aria-pressed', String(on));
            touch();
          });
          return toggle;
        }))),
      h('div', { class: 'step-tools' }, h('div', { class: 'bar' },
        iconButton('up', 'Move step up', () => move(index, -1), { disabled: index === 0 }),
        iconButton('down', 'Move step down', () => move(index, 1), { disabled: index === draft.steps.length - 1 })),
      h('div', { class: 'bar' },
        iconButton('trash', 'Delete step', async () => {
          if ((step.title || step.text) && !await ask('Delete this step?', '', [['Delete', 'yes', 'danger']])) return;
          draft.steps.splice(draft.steps.indexOf(step), 1);
          touch();
          drawSteps();
        })))));
  };
  const addStep = () => {
    const step = newStep();
    draft.steps.push(step);
    openStep = step.id;
    touch();
    drawSteps();
    stepsBox.querySelector('#step-title')?.focus();
  };

  const ingredients = h('textarea', {
    id: 'ingredients', rows: Math.min(18, Math.max(5, draft.ingredients.length + 1)), placeholder: '500 g Mehl\n250 ml Milch',
    value: draft.ingredients.map(i => i.text).join('\n'),
    oninput: event => { draft.ingredients = updateIngredients(draft.ingredients, event.target.value); touch(); },
    onchange: () => drawSteps(),
  });

  drawSteps();
  show(
    h('div', { class: 'bar edit-bar' }, iconButton('close', 'Cancel', cancel), h('h2', {}, saved ? 'Edit recipe' : 'New recipe'), button('Save', save, 'primary small')),
    draft.imported && h('div', { class: 'notice' }, h('span', {}, 'Check the steps before saving. Times and rests are guesses from the text.')),
    h('div', {}, h('label', { for: 'title' }, 'Name'), title),
    choice('Type', TYPES.map(([value, , one]) => [value, one]), v => draft.type === v, v => { draft.type = v; }),
    choice('Season', SEASONS, v => draft.seasons.includes(v),
      v => { draft.seasons = draft.seasons.includes(v) ? draft.seasons.filter(s => s !== v) : [...draft.seasons, v]; },
      'Choose none for a recipe that suits the whole year.'),
    h('div', { class: 'field' }, h('label', { for: 'serves' }, 'Makes'), h('input', bind(draft, 'serves', { id: 'serves', placeholder: '4 Portionen', autocomplete: 'off' }))),
    h('div', { class: 'field' }, h('label', { for: 'ingredients' }, 'Ingredients, one per line'), ingredients,
      h('p', { class: 'hint' }, 'End a line with a colon to make it a heading.')),
    h('div', { class: 'field' }, h('h2', {}, 'Steps'), summary, stepsBox, h('div', { class: 'spaced' }, button('Add a step', addStep))),
    h('div', { class: 'field' }, h('label', { for: 'notes' }, 'Notes'), h('textarea', bind(draft, 'notes', { id: 'notes', rows: 3 }))),
    h('div', { class: 'field' }, h('label', { for: 'source' }, 'Web address'), h('input', bind(draft, 'source', { id: 'source', type: 'url', autocomplete: 'off', placeholder: 'https://' }))),
    saved && h('div', { class: 'field' }, button('Delete recipe', remove, 'danger')),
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
  const stays = await store.staysUnlocked();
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
      h('p', {}, 'The code encrypts the recipes on this device. The app itself is a public web page, but it holds none of your recipes.'),
      h('div', { class: 'stack' }, button('Change the code', () => go('/code')), button('Lock now', async () => { await store.stayUnlocked(false); lockNow(); })),
      h('button', {
        type: 'button', class: 'switch', role: 'switch', 'aria-checked': String(stays),
        onclick: async () => { await store.stayUnlocked(!stays).catch(failed); settings(); },
      }, 'Stay unlocked on this device', h('i'))),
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
  const [, screen, id] = location.hash.replace(/^#/, '').split('/');
  const screens = { recipe: recipeScreen, edit: editor, add: addScreen, shortcut: shortcutScreen, settings, code: changeCode };
  (Object.hasOwn(screens, screen) ? screens[screen] : overview)(id);
}

let overviewScroll = 0;
addEventListener('hashchange', event => {
  hideToast();
  const from = new URL(event.oldURL).hash;
  if (from === '' || from === '#/') overviewScroll = scrollY;
  route();
  scrollTo(0, /^#?\/?$/.test(location.hash) ? overviewScroll : 0);
});

// Ask for the code again when the app was out of sight for four hours.
let hiddenAt = 0;
document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState === 'hidden') { hiddenAt = Date.now(); leaveEditor?.(); return; }
  if (store.isUnlocked() && hiddenAt && Date.now() - hiddenAt > 4 * 36e5 && !await store.staysUnlocked()) lockNow();
});

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(console.error);

try {
  if (!globalThis.crypto?.subtle || !globalThis.indexedDB) throw new Error('This browser is too old for the recipe book.');
  if (!await store.isSetUp()) setupScreen();
  else if (await store.resume()) await enter();
  else lockScreen();
} catch (error) {
  show(h('div', { class: 'lock' }, h('h1', {}, 'Recipes'), h('p', {}, `The app could not start. ${error.message}`), button('Try again', () => location.reload())));
}
