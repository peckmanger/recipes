// The recipe editor: details, ingredients in groups, and steps. Each step opens on a page of its own.

import * as store from './store.js';
import { h, icon, iconButton, button, toast, ask, sortable, growing } from './ui.js';
import { TYPES, SEASONS, duration, clock, weekday, isHeading, headingName } from './format.js';
import { planFor, showsTimes, isQuick } from './schedule.js';
import { newId, newStep, normalise, splitIngredient } from './recipe.js';
import { recipes, drafts, go, goInstead, show, failed, track, timeSummary, chip, segments, planner } from './parts.js';

const TABS = [['about', 'Details'], ['ingredients', 'Ingredients'], ['steps', 'Steps']];
const KINDS = [['work', 'You work'], ['wait', 'It rests or cooks'], ['quick', 'Quick in between']];
const place = { id: null, tab: 'about', fromList: false }; // where the editor was left

const isBlank = s => !s.title.trim() && !s.text.trim() && !s.minutes && !s.ingredients.length;
const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Shows the editor, or one step of it. Returns a function that stores the draft at once. */
export function editor(id, stepId) {
  const saved = recipes.get(id);
  const draft = structuredClone(drafts.get(id) || saved || null);
  if (!draft) { goInstead('/'); return null; }
  draft.sections ||= [];
  if (place.id !== id) Object.assign(place, { id, tab: 'about', fromList: false });
  let changed = drafts.has(id);
  let timer = null;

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
  const forget = () => { clearTimeout(timer); timer = null; changed = false; drafts.delete(id); place.id = null; };
  const bind = (target, name, props = {}) => ({ ...props, value: target[name] ?? '', oninput: event => { target[name] = event.target.value; touch(); } });
  const field = (name, label, control, hint) => h('div', { class: 'field' }, h('label', { for: name }, label), control, hint && h('p', { class: 'hint' }, hint));

  if (stepId) stepScreen({ draft, stepId, touch, bind, field });
  else formScreen();
  return keep;

  /* ---------- The form ---------- */

  function formScreen() {
    const blanks = draft.steps.length;
    draft.steps = draft.steps.filter(s => !isBlank(s));
    if (draft.steps.length !== blanks) touch();

    const save = async () => {
      const recipe = normalise(draft);
      if (!recipe.title) { place.tab = 'about'; draw(); toast('Give the recipe a name first.'); document.getElementById('title').focus(); return; }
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

    const tabs = { about: aboutTab, ingredients: ingredientsTab, steps: stepsTab };
    const draw = () => show(
      h('div', { class: 'edit-bar' },
        h('div', { class: 'bar' }, iconButton('close', 'Cancel', cancel), h('h2', {}, saved ? 'Edit recipe' : 'New recipe'), button('Save', save, 'primary small')),
        segments('Part of the recipe', TABS, place.tab, tab => { place.tab = tab; draw(); scrollTo(0, 0); })),
      draft.imported && h('div', { class: 'notice' }, h('span', {}, 'Check the steps before saving. Times and rests are guesses from the text.')),
      tabs[place.tab](),
      place.tab === 'about' && saved && h('div', { class: 'field' }, button('Delete recipe', remove, 'danger')),
    );
    draw();
  }

  /* ---------- Details ---------- */

  function aboutTab() {
    const choice = (label, pairs, isOn, pick, hint) => {
      const box = h('div', { class: 'chips', role: 'group', 'aria-label': label });
      const fill = () => box.replaceChildren(...pairs.map(([value, text]) => chip(text, isOn(value), () => { pick(value); touch(); fill(); })));
      fill();
      return h('div', { class: 'field' }, h('span', { class: 'label' }, label), box, hint && h('p', { class: 'hint' }, hint));
    };
    return [
      field('title', 'Name', h('input', bind(draft, 'title', { id: 'title', autocomplete: 'off', autocapitalize: 'sentences' }))),
      choice('Type', TYPES.map(([value, , one]) => [value, one]), v => draft.type === v, v => { draft.type = v; }),
      choice('Season', SEASONS, v => draft.seasons.includes(v),
        v => { draft.seasons = draft.seasons.includes(v) ? draft.seasons.filter(s => s !== v) : [...draft.seasons, v]; },
        'Choose none for a recipe that suits the whole year.'),
      field('serves', 'Makes', h('input', bind(draft, 'serves', { id: 'serves', placeholder: '4 Portionen', autocomplete: 'off' }))),
      field('notes', 'Notes', h('textarea', bind(draft, 'notes', { id: 'notes', rows: 3 }))),
      sectionsField(),
      field('source', 'Web address', h('input', bind(draft, 'source', { id: 'source', type: 'url', autocomplete: 'off', placeholder: 'https://' }))),
    ];
  }

  function sectionsField() {
    const box = h('div');
    const fill = () => box.replaceChildren(...draft.sections.map((section, n) => h('div', { class: 'extra' },
      h('div', { class: 'extra-head' },
        h('input', bind(section, 'title', { 'aria-label': 'Section title', placeholder: 'Title, such as Variants', autocomplete: 'off' })),
        iconButton('up', 'Move section up', () => {
          draft.sections.splice(n - 1, 0, ...draft.sections.splice(n, 1));
          touch();
          fill();
        }, { disabled: n === 0 }),
        iconButton('trash', 'Delete section', async () => {
          if ((section.title || section.text) && !await ask('Delete this section?', '', [['Delete', 'yes', 'danger']])) return;
          draft.sections.splice(draft.sections.indexOf(section), 1);
          touch();
          fill();
        })),
      h('textarea', bind(section, 'text', { 'aria-label': 'Section text', rows: 4 })))));
    const add = title => () => {
      draft.sections.push({ id: newId(), title, text: '' });
      touch();
      fill();
      box.lastElementChild.querySelector(title ? 'textarea' : 'input').focus();
    };
    fill();
    return h('div', { class: 'field' }, h('span', { class: 'label' }, 'Extra sections'),
      h('p', { class: 'hint' }, 'They open and close at the bottom of the recipe.'), box,
      h('div', { class: 'chips spaced' }, chip('+ Variant', false, add('Variant')), chip('+ Tips', false, add('Tips')), chip('+ Other', false, add(''))));
  }

  /* ---------- Ingredients ---------- */

  function ingredientsTab() {
    const list = h('ul', { class: 'rows' });
    const add = h('div', { class: 'stack spaced' });
    const at = i => draft.ingredients.findIndex(x => x.id === i.id);
    const focus = key => {
      const input = list.querySelector(`[data-id="${key}"] .line`);
      input?.focus();
      input?.setSelectionRange(input.value.length, input.value.length);
    };
    const insert = (index, text) => {
      const item = { id: newId(), text };
      draft.ingredients.splice(index, 0, item);
      touch();
      fill();
      focus(item.id);
    };
    const drop = item => {
      const index = at(item);
      draft.ingredients.splice(index, 1);
      for (const step of draft.steps) step.ingredients = step.ingredients.filter(x => x !== item.id);
      touch();
      fill();
      return index;
    };
    const reorder = () => {
      const order = [...list.children].map(row => row.dataset.id).filter(Boolean);
      draft.ingredients.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
      touch();
      fill();
    };
    const ingredientRow = item => {
      const input = growing(h('textarea', {
        class: 'line', rows: 1, 'aria-label': 'Ingredient', placeholder: 'Amount and ingredient', autocomplete: 'off', enterkeyhint: 'next', value: item.text,
        oninput: event => {
          const { value } = event.target;
          if (!value.includes('\n')) { item.text = value; touch(); return; }
          // Enter starts the next ingredient, and a pasted list becomes one row per line.
          const last = splitIngredient(draft.ingredients, at(item), value);
          touch();
          fill();
          focus(draft.ingredients[last].id);
        },
        onkeydown: event => {
          if (event.key !== 'Backspace' || event.target.value) return;
          const index = at(item);
          const before = draft.ingredients[index - 1];
          if (!before || isHeading(before)) return;
          event.preventDefault();
          drop(item);
          focus(before.id);
        },
      }));
      const row = h('li', { 'data-id': item.id });
      row.append(sortable(row, 'Move ingredient', reorder), input, iconButton('close', 'Remove ingredient', () => drop(item)));
      return row;
    };
    const groupRow = (item, first) => h('li', { class: 'group-row', 'data-id': item.id },
      h('input', {
        class: 'line', 'aria-label': 'Group name', placeholder: 'Group name, such as Dough', autocomplete: 'off', value: headingName(item),
        oninput: event => { item.text = `${event.target.value}:`; touch(); },
      }),
      iconButton('up', 'Move group up', () => {
        const from = at(item);
        let end = draft.ingredients.findIndex((x, i) => i > from && isHeading(x));
        if (end < 0) end = draft.ingredients.length;
        let to = from - 1;
        while (to > 0 && !isHeading(draft.ingredients[to])) to--;
        draft.ingredients.splice(to, 0, ...draft.ingredients.splice(from, end - from));
        touch();
        fill();
      }, { disabled: first }),
      iconButton('close', 'Remove group, keep its ingredients', () => drop(item)));

    function fill() {
      const rows = [];
      let sawGroup = false;
      const addHere = index => h('li', { class: 'add-row' }, h('button', { type: 'button', onclick: () => insert(index, '') }, icon('add'), 'Add ingredient'));
      draft.ingredients.forEach((item, index) => {
        if (!isHeading(item)) { rows.push(ingredientRow(item)); return; }
        if (index > 0) rows.push(addHere(index));
        rows.push(groupRow(item, !sawGroup));
        sawGroup = true;
      });
      rows.push(addHere(draft.ingredients.length));
      list.replaceChildren(...rows);
      add.replaceChildren(button('Add a group', () => insert(draft.ingredients.length, ':')));
    }
    fill();
    return [list, add, h('p', { class: 'hint' }, 'You can paste a whole list into a row. Each line becomes an ingredient.')];
  }

  /* ---------- Steps ---------- */

  function stepsTab() {
    const list = h('div', { class: 'steps' });
    const summary = h('div');
    const fill = () => {
      const plan = planFor(draft);
      const timed = showsTimes(draft);
      summary.replaceChildren(...(plan.total ? [h('p', { class: 'hint' }, timeSummary(plan), plan.days > 1 && `, over ${plan.days} days`), h('div', { class: 'spaced' }, track(plan, plan.total))] : []));
      const items = new Map(plan.items.filter(i => i.step).map(i => [i.index, i]));
      let day = 0;
      let number = 0;
      list.replaceChildren(...draft.steps.flatMap((step, index) => {
        const item = items.get(index);
        const newDay = plan.days > 1 && item.day > day;
        if (newDay) day = item.day;
        if (!isQuick(step)) number++;
        const lead = timed && plan.total ? clock(item.start) : isQuick(step) ? '' : String(number);
        const row = h('div', { class: `step ${step.kind}`, 'data-id': step.id });
        const facts = [step.startsAt && timed && (item.late ? `cannot keep ${step.startsAt}` : 'set time'), step.ingredients.length && count(step.ingredients.length, 'ingredient')].filter(Boolean).join(', ');
        const length = isQuick(step) ? (step.minutes ? `${duration(step.minutes)} before` : 'Quick') : step.minutes ? duration(step.minutes) : 'Set time';
        row.append(sortable(row, 'Move step', () => {
          const order = [...list.children].map(r => r.dataset.id).filter(Boolean);
          draft.steps.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
          touch();
          fill();
        }), h('button', { type: 'button', class: 'step-row', onclick: () => openStep(step) },
          h('time', {}, lead),
          h('span', { class: 'step-name' }, h('span', {}, step.title || step.text || `Step ${number}`), facts && h('small', { class: item.late && timed && 'late' }, facts)),
          h('span', { class: `step-length${step.minutes || isQuick(step) ? '' : ' unset'}` }, length)));
        return [newDay && h('p', { class: 'day-mark' }, `Day ${day}`), row].filter(Boolean);
      }));
    };
    const openStep = step => { place.fromList = true; go(`/edit/${id}/${step.id}`); };
    const addStep = kind => () => {
      const step = newStep({ kind, minutes: kind === 'quick' ? 15 : null });
      draft.steps.push(step);
      touch();
      openStep(step);
    };
    const plans = planner(draft, () => { touch(); fill(); });
    fill();
    return [
      plans.box, summary, list,
      h('div', { class: 'stack spaced' }, button('Add a step', addStep('work'), 'primary'), button('Add a quick task in between', addStep('quick'))),
      draft.steps.length > 1 && h('p', { class: 'hint' }, 'Tap a step to change it. Drag it by the handle to move it.'),
    ];
  }
}

/* ---------- One step ---------- */

function stepScreen({ draft, stepId, touch, bind, field }) {
  const step = draft.steps.find(s => s.id === stepId);
  const list = `/edit/${draft.id}`;
  place.tab = 'steps';
  if (!step) { goInstead(list); return; }
  const back = () => { if (place.fromList) { place.fromList = false; history.back(); } else goInstead(list); };
  const addNext = () => {
    if (isBlank(step)) { toast('This step is still empty.'); return; }
    const next = newStep();
    draft.steps.splice(draft.steps.indexOf(step) + 1, 0, next);
    touch();
    goInstead(`${list}/${next.id}`);
  };
  const remove = async () => {
    if (!isBlank(step) && !await ask('Delete this step?', '', [['Delete', 'yes', 'danger']])) return;
    draft.steps.splice(draft.steps.indexOf(step), 1);
    touch();
    back();
  };

  const outcome = h('p', { class: 'hint', role: 'status' });
  const explain = () => {
    const plan = planFor(draft);
    const at = plan.items.findIndex(i => i.step === step);
    const item = plan.items[at];
    const when = `${plan.days > 1 ? `Day ${item.day}, ` : ''}${weekday(item.start)} ${clock(item.start)}`;
    outcome.classList.toggle('late', !!item.late);
    if (isQuick(step)) {
      const during = plan.items.slice(0, at).filter(i => i.step && i.kind !== 'quick').at(-1);
      const running = during && during.end > item.start && (during.step.title || 'the step before');
      outcome.textContent = [showsTimes(draft) && when, running && `while this goes on: ${running}`].filter(Boolean).join(', ') || 'It adds no time to the recipe.';
    } else if (!showsTimes(draft)) outcome.textContent = '';
    else if (item.late) outcome.textContent = draft.planBy === 'start' ? `The steps before only end at ${clock(item.start)}, so it starts then.` : `To eat on time it has to start at ${clock(item.start)}.`;
    else {
      const gap = plan.items[at - 1];
      outcome.textContent = `Starts ${when}${gap && !gap.step && !gap.lead ? `, after ${duration(gap.minutes)} in between` : ''}.`;
    }
  };
  const changed = () => { touch(); explain(); };

  const draw = () => {
    const quick = isQuick(step);
    const main = draft.steps.filter(s => !isQuick(s));
    const number = main.indexOf(step) + 1;
    const timed = showsTimes(draft);

    const hours = h('input', { type: 'text', inputmode: 'numeric', 'aria-label': 'Hours', maxlength: 3, placeholder: '0' });
    const minutes = h('input', { type: 'text', inputmode: 'numeric', 'aria-label': 'Minutes', maxlength: 4, placeholder: '0' });
    const presets = h('div', { class: 'chips presets' });
    const fillLength = (inputs = true) => {
      if (inputs) {
        hours.value = step.minutes ? String(Math.floor(step.minutes / 60)) : '';
        minutes.value = step.minutes ? String(step.minutes % 60) : '';
      }
      const choices = quick ? [5, 10, 15, 20, 30] : step.kind === 'wait' ? [15, 30, 60, 120, 720] : [5, 10, 15, 20, 30];
      presets.replaceChildren(...choices.map(m => chip(m === 720 ? 'Overnight' : duration(m), step.minutes === m,
        () => { step.minutes = step.minutes === m ? null : m; fillLength(); changed(); })));
    };
    const typed = () => {
      step.minutes = (parseInt(hours.value, 10) || 0) * 60 + (parseInt(minutes.value, 10) || 0) || null;
      fillLength(false);
      changed();
    };
    hours.addEventListener('input', typed);
    minutes.addEventListener('input', typed);
    fillLength();

    const clockInput = step.startsAt && h('input', {
      type: 'time', class: 'clock', 'aria-label': 'Start time of this step', value: step.startsAt,
      onchange: event => { if (!event.target.value) { step.startsAt = null; draw(); } else step.startsAt = event.target.value; changed(); },
    });

    show(
      h('div', { class: 'bar edit-bar' }, iconButton('back', 'Back to all steps', back),
        h('h2', {}, quick ? 'Quick task' : `Step ${number} of ${main.length}`), button('Done', back, 'primary small')),
      h('div', { class: 'chips kinds', role: 'group', 'aria-label': 'Kind of step' }, KINDS.map(([kind, label]) => h('button', {
        type: 'button', class: `chip ${kind}`, 'aria-pressed': String(step.kind === kind),
        onclick: () => {
          step.kind = kind;
          if (kind === 'quick') { step.newDay = false; step.startsAt = null; }
          touch();
          draw();
        },
      }, label))),
      quick && h('p', { class: 'hint' }, 'Something small to do on the side, such as pre-heating the oven.'),
      field('step-title', 'Short name', h('input', bind(step, 'title', { id: 'step-title', autocomplete: 'off', placeholder: quick ? 'Ofen vorheizen' : '' }))),
      h('div', { class: 'field' }, h('span', { class: 'label' }, quick ? 'How long before the next step' : 'How long'),
        h('div', { class: 'length' }, hours, 'h', minutes, 'min'), presets, quick && outcome),
      !quick && timed && h('div', { class: 'field' }, h('span', { class: 'label' }, 'Start time'),
        h('div', { class: 'chips' },
          chip(number === 1 ? 'Worked out' : 'Follows on', !step.startsAt, () => { step.startsAt = null; touch(); draw(); }),
          chip('Set a time', !!step.startsAt, () => {
            step.startsAt ||= clock(planFor(draft).items.find(i => i.step === step).start);
            touch();
            draw();
          }), clockInput), outcome),
      number > 1 && h('button', { type: 'button', class: 'switch', role: 'switch', 'aria-checked': String(step.newDay), onclick: () => { step.newDay = !step.newDay; touch(); draw(); } },
        'Starts on a new day', h('i')),
      field('step-text', 'What to do', growing(h('textarea', bind(step, 'text', { id: 'step-text', rows: 4 })))),
      usesField(draft, step, touch),
      h('div', { class: 'stack field' }, button('Add the next step', addNext), button('Delete this step', remove, 'danger')),
    );
    explain();
  };
  draw();
  if (isBlank(step) || (isQuick(step) && !step.title)) document.getElementById('step-title').focus();
}

/** The ingredient list with its groups, to tick what a step needs. */
function usesField(draft, step, touch) {
  const box = h('div', { class: 'uses-list', role: 'group', 'aria-label': 'Ingredients for this step' });
  const extra = h('input', { 'aria-label': 'Add another ingredient', placeholder: 'Add another ingredient', autocomplete: 'off', enterkeyhint: 'done' });
  const fill = () => box.replaceChildren(...draft.ingredients.filter(i => isHeading(i) ? headingName(i) : i.text.trim()).map(i => {
    if (isHeading(i)) return h('h3', {}, headingName(i));
    const on = step.ingredients.includes(i.id);
    const elsewhere = draft.steps.filter(s => s !== step && s.ingredients.includes(i.id)).map(s => s.title || `step ${draft.steps.indexOf(s) + 1}`);
    return h('button', {
      type: 'button', role: 'checkbox', 'aria-checked': String(on),
      onclick: event => {
        const now = !step.ingredients.includes(i.id);
        step.ingredients = now ? [...step.ingredients, i.id] : step.ingredients.filter(x => x !== i.id);
        event.currentTarget.setAttribute('aria-checked', String(now));
        touch();
      },
    }, h('i', {}, icon('check')), h('span', {}, i.text, elsewhere.length > 0 && h('small', {}, `also in ${elsewhere.join(', ')}`)));
  }));
  const add = () => {
    const text = extra.value.trim();
    if (!text) return;
    const item = { id: newId(), text: text.replace(/\s*:$/, '') };
    // It joins the group of the ingredients this step already uses.
    const last = draft.ingredients.findLastIndex(i => step.ingredients.includes(i.id));
    draft.ingredients.splice(last < 0 ? draft.ingredients.length : last + 1, 0, item);
    step.ingredients = [...step.ingredients, item.id];
    extra.value = '';
    touch();
    fill();
  };
  extra.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); add(); } });
  extra.addEventListener('change', add);
  fill();
  return h('div', { class: 'field' }, h('span', { class: 'label' }, 'Ingredients for this step'), box, h('div', { class: 'spaced' }, extra));
}
