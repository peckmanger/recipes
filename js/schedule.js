// Works a recipe's clock times out backwards from the meal.

const MIN = 60000;
const EVENING = 20; // work marked as "the day before" is planned to be done by 20:00

const midnight = d => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const dayDiff = (a, b) => Math.round((midnight(b) - midnight(a)) / 864e5);

/**
 * Returns { items, start, end, total, work, untimed, days }.
 * Each item is { step, index, kind, start, end, minutes, day }. An item without a step is
 * waiting time added because the next step is marked to begin on a new day.
 */
export function schedule(steps, meal) {
  const items = [];
  let t = new Date(meal);
  let mustEndEarlier = false; // the step after this one begins a new day

  for (let index = steps.length - 1; index >= 0; index--) {
    const step = steps[index];
    const length = (step.minutes || 0) * MIN;
    let end = t;
    let start = new Date(end - length);

    if (mustEndEarlier && dayDiff(start, t) < 1) {
      const evening = addDays(t, -1);
      evening.setHours(EVENING);
      if (step.kind === 'wait') {
        start = evening; // resting simply goes on for longer
      } else {
        items.unshift({ step: null, index: -1, kind: 'wait', start: evening, end: t });
        end = evening;
        start = new Date(end - length);
      }
    }
    items.unshift({ step, index, kind: step.kind, start, end });
    mustEndEarlier = !!step.newDay && index > 0;
    t = start;
  }

  let work = 0;
  for (const item of items) {
    item.minutes = Math.round((item.end - item.start) / MIN);
    item.day = dayDiff(t, item.start) + 1;
    if (item.kind === 'work') work += item.minutes;
  }
  const end = new Date(meal);
  return {
    items, start: t, end, work,
    total: Math.round((end - t) / MIN),
    untimed: steps.filter(s => !s.minutes).length,
    days: dayDiff(t, end) + 1,
  };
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

/** Length of the shared time axis in minutes: whole thirds, between 3 hours and one day. */
export function axisLength(totals) {
  const longest = Math.max(0, ...totals);
  return Math.min(1440, Math.max(180, Math.ceil(longest / 180) * 180));
}
