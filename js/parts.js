// What the screens share: the recipes in memory, moving between screens, and pieces used on more than one.

import { h, iconButton, toast } from './ui.js';
import { duration, when, localInput } from './format.js';
import { isQuick, planFor, mealTime, showsTimes } from './schedule.js';

const app = document.getElementById('app');
export const recipes = new Map();
export const drafts = new Map();

export const go = path => { location.hash = path; };
// Leaves a finished form out of the history, so that swiping back does not reopen it.
export const goInstead = path => { location.replace(`#${path}`); };
export const show = (...nodes) => { app.replaceChildren(...nodes.flat().filter(Boolean)); };
export const failed = error => { console.error(error); toast(`That did not work: ${error.message || error}`); };

export const percent = (part, whole) => `${(part / whole) * 100}%`;

export function track(plan, axis, tall = false) {
  return h('div', { class: `track${tall ? ' tall' : ''}${plan.total > axis ? ' long' : ''}`, 'aria-hidden': 'true' },
    plan.items.filter(i => i.minutes && i.kind !== 'quick').map(i => h('span', { class: i.kind, style: { width: percent(i.minutes, axis) } })),
    plan.total > 0 && plan.items.filter(i => i.kind === 'quick').map(i => h('span', { class: 'quick', style: { right: percent((plan.end - i.start) / 60000, axis) } })));
}

export function timeSummary(plan) {
  if (!plan.items.length) return ['no steps yet'];
  if (!plan.total) return ['no times yet'];
  const work = plan.work === plan.total ? ', all work' : `, ${duration(plan.work)} work`;
  return [h('b', {}, duration(plan.total)), plan.untimed ? `, ${plan.untimed} untimed` : work];
}

export const chip = (label, pressed, onclick) =>
  h('button', { type: 'button', class: 'chip', 'aria-pressed': String(pressed), onclick }, label);

export const header = (title, backTo, ...actions) => h('div', { class: 'bar flush' },
  iconButton('back', 'Back', () => go(backTo)), title && h('h2', {}, title),
  actions.length ? h('div', { class: 'bar' }, actions) : h('span', { class: 'icon' }));

/** One choice out of a few, side by side. */
export function segments(label, pairs, value, pick) {
  return h('div', { class: 'segments', role: 'group', 'aria-label': label }, pairs.map(([id, text]) =>
    h('button', { type: 'button', 'aria-pressed': String(id === value), onclick: () => { if (id !== value) pick(id); } }, text)));
}

/**
 * Clock times or durations only, and the start and meal times. Either of the two can be set and
 * the other follows. `changed` is called after the recipe was changed.
 */
export function planner(recipe, changed) {
  const box = h('div', { class: 'planner' });
  const update = () => {
    const plan = planFor(recipe);
    const timed = showsTimes(recipe);
    const switcher = segments('Times', [[true, 'Clock times'], [false, 'Durations only']], timed, on => { recipe.showTimes = on; changed(); update(); });
    if (!timed) { box.replaceChildren(switcher); return; }
    const byStart = recipe.planBy === 'start';
    const timeBox = (label, date, style, set) => {
      const input = h('input', { type: 'datetime-local', 'aria-label': `${label} time`, value: localInput(date) });
      input.addEventListener('change', () => { set(input.value || null); changed(); update(); });
      if (matchMedia('(pointer: fine)').matches) input.addEventListener('click', () => { try { input.showPicker(); } catch { /* typing still works */ } });
      const own = (label === 'Start') === byStart;
      const past = label === 'Start' && !byStart && date < new Date();
      return h('div', { class: `time-box ${style}` }, h('small', {}, `${label}, ${past ? 'already past' : own && (byStart ? recipe.startAt : recipe.mealAt) ? 'set by you' : 'tap to set'}`), h('b', {}, when(date)), input);
    };
    box.replaceChildren(switcher, h('div', { class: 'times' },
      timeBox('Start', plan.start, '', value => {
        recipe.planBy = 'start';
        recipe.startAt = value;
        // The time picked here replaces a time set on the first step.
        const first = recipe.steps.find(s => !isQuick(s));
        if (first) first.startsAt = null;
      }),
      timeBox('Eat', byStart ? plan.end : mealTime(recipe), 'eat', value => { recipe.planBy = 'meal'; recipe.mealAt = value; })));
  };
  update();
  return { box, update };
}
