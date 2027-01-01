// Works out when each step happens: back from the meal, forward from a start time, or as durations only.

const MIN = 60000;
const EVENING = 20; // work marked as "the day before" is planned to be done by 20:00
const MORNING = 9; // a new day starts at 9:00 when nothing else says when
const NEARLY = 120 * MIN; // a set time missed by less than this is reported, not moved by a day

const midnight = d => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const dayDiff = (a, b) => Math.round((midnight(b) - midnight(a)) / 864e5);
const atClock = (d, n, clock) => {
  const [hours, minutes] = clock.split(':').map(Number);
  const day = addDays(d, n);
  day.setHours(hours, minutes);
  return day;
};
const around = (d, clock) => [-1, 0, 1].map(n => atClock(d, n, clock));

/** Quick tasks run alongside the other steps. They have no place of their own in the time line. */
export const isQuick = step => step.kind === 'quick';
const mainSteps = steps => steps.map((step, index) => ({ step, index })).filter(s => !isQuick(s.step));
const filler = (start, end) => ({ step: null, index: -1, kind: 'wait', start, end });

/** Adds the quick tasks and the totals. */
function finish(items, steps, end) {
  steps.forEach((step, index) => {
    if (!isQuick(step)) return;
    let at = items.findIndex(i => i.index > index && i.kind !== 'quick');
    const next = items[at];
    if (at < 0) at = items.length;
    const start = new Date((next ? next.start : end) - (step.minutes || 0) * MIN);
    while (at > 0 && items[at - 1].start > start) at--;
    items.splice(at, 0, { step, index, kind: 'quick', start, end: start, day: next ? next.day : items.at(-1)?.day });
  });
  const start = items.length ? items[0].start : end;
  const first = items.find(i => i.kind !== 'quick');
  const firstStart = first ? first.start : end;
  // Keeps the bar complete when a quick task comes before everything else.
  if (firstStart > start) items.unshift({ ...filler(start, firstStart), lead: true, day: items[0].day });

  let work = 0;
  for (const item of items) {
    item.minutes = isQuick(item) ? item.step.minutes || 0 : Math.round((item.end - item.start) / MIN);
    item.day ??= dayDiff(start, item.start) + 1;
    if (item.kind === 'work') work += item.minutes;
  }
  return {
    items, start, end, work,
    total: Math.round((end - start) / MIN),
    untimed: steps.filter(s => !isQuick(s) && !s.minutes).length,
    days: Math.max(1, ...items.map(i => i.day)),
  };
}

/**
 * Plans back from the meal. Returns { items, start, end, total, work, untimed, days }.
 * Each item is { step, index, kind, start, end, minutes, day, late }. An item without a step is
 * time in between. `late` marks a step whose set time cannot be kept.
 */
export function schedule(steps, meal) {
  const items = [];
  const main = mainSteps(steps);
  let t = new Date(meal);
  let mustEndEarlier = false; // the step after this one begins a new day

  for (let n = main.length - 1; n >= 0; n--) {
    const { step, index } = main[n];
    const length = (step.minutes || 0) * MIN;
    let start = new Date(t - length);
    let stretched = false;
    let late = false;
    const pushed = mustEndEarlier && dayDiff(start, t) < 1;
    if (step.startsAt) {
      const times = around(start, step.startsAt);
      late = !pushed && times.some(p => p > start && p - start <= NEARLY);
      if (!late) start = times.filter(p => p <= start && (!pushed || dayDiff(p, t) >= 1)).at(-1);
    } else if (pushed) {
      const evening = addDays(t, -1);
      evening.setHours(EVENING);
      stretched = step.kind === 'wait'; // resting simply goes on for longer
      start = stretched ? evening : new Date(evening - length);
    }
    const end = stretched ? t : new Date(+start + length);
    if (end < t) items.unshift(filler(end, t));
    items.unshift({ step, index, kind: step.kind, start, end, late });
    mustEndEarlier = !!step.newDay && n > 0;
    t = start;
  }
  return finish(items, steps, new Date(meal));
}

/** Plans forward from the moment you start. Returns the same as schedule(). */
export function scheduleFrom(steps, begin) {
  const plan = from => {
    const items = [];
    let t = new Date(from);
    mainSteps(steps).forEach(({ step, index }, n) => {
      const previous = items.at(-1);
      let start = t;
      let late = false;
      if (n && step.newDay && dayDiff(previous.start, t) < 1) {
        start = atClock(t, 1, step.startsAt || `${MORNING}:00`);
        if (previous.kind === 'wait' && !previous.step.startsAt) { previous.end = start; t = start; }
      } else if (n && step.startsAt) {
        const times = around(t, step.startsAt);
        late = times.some(p => p < t && t - p <= NEARLY);
        if (!late) start = times.find(p => p >= t);
      }
      if (start > t) items.push(filler(t, start));
      t = new Date(+start + (step.minutes || 0) * MIN);
      items.push({ step, index, kind: step.kind, start, end: t, late });
    });
    return finish(items, steps, t);
  };
  const first = plan(begin);
  const early = begin - first.start; // a quick task comes before the first step
  return early > 0 && !mainSteps(steps)[0]?.step.startsAt ? plan(+begin + early) : first;
}

/** The steps one after the other, without clock times. Days change only where a step is marked. */
export function durations(steps) {
  let t = new Date(0);
  let day = 1;
  const items = mainSteps(steps).map(({ step, index }, n) => {
    if (n && step.newDay) day++;
    const start = t;
    t = new Date(+t + (step.minutes || 0) * MIN);
    return { step, index, kind: step.kind, start, end: t, day };
  });
  return finish(items, steps, t);
}

/** The chosen meal time, or the next one that leaves enough time to start now. */
export function mealTime(recipe, now = new Date()) {
  const chosen = recipe.mealAt ? new Date(recipe.mealAt) : null;
  if (chosen && chosen > now) return chosen;
  const hours = chosen ? chosen.getHours() : 18;
  const minutes = chosen ? chosen.getMinutes() : 0;
  for (let n = 0; ; n++) {
    const meal = addDays(now, n);
    meal.setHours(hours, minutes);
    if (n > 120 || schedule(recipe.steps, meal).start >= now) return meal;
  }
}

/** The chosen start time until the meal is over, after that the next day's. */
export function startTime(recipe, now = new Date()) {
  const chosen = recipe.startAt ? new Date(recipe.startAt) : null;
  const clock = mainSteps(recipe.steps)[0]?.step.startsAt || (chosen ? `${chosen.getHours()}:${chosen.getMinutes()}` : '10:00');
  if (chosen) {
    const start = atClock(chosen, 0, clock);
    if (start > now || scheduleFrom(recipe.steps, start).end > now) return start;
  }
  const today = atClock(now, 0, clock);
  return today >= now ? today : atClock(now, 1, clock);
}

export const showsTimes = recipe => recipe.showTimes !== false;

/** The plan in the way this recipe is set to be planned. */
export function planFor(recipe, now = new Date()) {
  if (!showsTimes(recipe)) return durations(recipe.steps);
  return recipe.planBy === 'start' ? scheduleFrom(recipe.steps, startTime(recipe, now)) : schedule(recipe.steps, mealTime(recipe, now));
}

/** Length of the shared time axis in minutes: whole thirds, between 3 hours and one day. */
export function axisLength(totals) {
  const longest = Math.max(0, ...totals);
  return Math.min(1440, Math.max(180, Math.ceil(longest / 180) * 180));
}
