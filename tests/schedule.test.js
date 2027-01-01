import test from 'node:test';
import assert from 'node:assert/strict';
import { schedule, scheduleFrom, durations, startTime, planFor, mealTime, axisLength } from '../js/schedule.js';
import { duration, localInput } from '../js/format.js';

const step = (kind, minutes, newDay = false) => ({ kind, minutes, newDay });
const meal = new Date(2027, 0, 3, 17, 0);
const starts = plan => plan.items.map(i => localInput(i.start).slice(5));

test('counts back from the meal across midnight', () => {
  const plan = schedule([step('work', 20), step('wait', 1000), step('work', 45), step('wait', 165), step('work', 30)], meal);
  assert.deepEqual(starts(plan), ['01-02T20:00', '01-02T20:20', '01-03T13:00', '01-03T13:45', '01-03T16:30']);
  assert.deepEqual(plan.items.map(i => i.day), [1, 1, 2, 2, 2]);
  assert.deepEqual([plan.total, plan.work, plan.days], [1260, 95, 2]);
});

test('a new day puts the work before it on the evening before', () => {
  const plan = schedule([step('work', 30), step('work', 60, true)], meal);
  assert.deepEqual(starts(plan), ['01-02T19:30', '01-02T20:00', '01-03T16:00']);
  assert.equal(plan.items[1].step, null);
  assert.equal(plan.work, 90);
});

test('a new day after a rest makes the rest longer', () => {
  const plan = schedule([step('work', 30), step('wait', 60), step('work', 60, true)], meal);
  assert.deepEqual(starts(plan), ['01-02T19:30', '01-02T20:00', '01-03T16:00']);
  assert.equal(plan.items[1].minutes, 1200);
});

test('a new day that the times already produce changes nothing', () => {
  const plan = schedule([step('work', 20), step('wait', 1200), step('work', 60, true)], meal);
  assert.equal(plan.total, 1280);
});

test('three days', () => {
  const plan = schedule([step('work', 10), step('work', 10, true), step('work', 10, true)], meal);
  assert.equal(plan.days, 3);
});

test('steps without a time are counted', () => {
  const plan = schedule([step('work', null), step('work', 10)], meal);
  assert.deepEqual([plan.untimed, plan.total], [1, 10]);
  assert.equal(schedule([], meal).total, 0);
});

test('meal time leaves room to start, and keeps a chosen future time', () => {
  const now = new Date(2027, 0, 2, 17, 30);
  assert.equal(localInput(mealTime({ steps: [step('work', 20)] }, now)), '2027-01-02T18:00');
  assert.equal(localInput(mealTime({ steps: [step('work', 60)] }, now)), '2027-01-03T18:00');
  assert.equal(localInput(mealTime({ steps: [], mealAt: '2027-01-05T12:30' }, now)), '2027-01-05T12:30');
  assert.equal(localInput(mealTime({ steps: [], mealAt: '2026-01-05T12:30' }, now)), '2027-01-03T12:30');
});

test('axis and durations', () => {
  assert.deepEqual([axisLength([]), axisLength([1260]), axisLength([9000])], [180, 1260, 1440]);
  assert.deepEqual([45, 180, 855, 4500].map(duration), ['45 min', '3 h', '14 h 15', '3 d 3 h']);
});

const at = (kind, minutes, startsAt, newDay = false) => ({ kind, minutes, newDay, startsAt });

test('a quick task runs alongside and adds no time', () => {
  const plan = schedule([step('wait', 60), step('quick', 15), step('work', 30)], meal);
  assert.deepEqual(plan.items.map(i => i.kind), ['wait', 'quick', 'work']);
  assert.deepEqual(starts(plan), ['01-03T15:30', '01-03T16:15', '01-03T16:30']);
  assert.deepEqual([plan.total, plan.work, plan.untimed], [90, 30, 0]);
  const long = schedule([step('work', 30), step('work', 5), step('quick', 15), step('wait', 30)], meal);
  assert.deepEqual(long.items.map(i => i.index), [0, 2, 1, 3]);
});

test('a quick task before everything else moves the start', () => {
  const steps = [step('quick', 15), step('wait', 30)];
  const plan = schedule(steps, meal);
  assert.deepEqual([localInput(plan.start), plan.total], ['2027-01-03T16:15', 45]);
  const from = scheduleFrom(steps, meal);
  assert.deepEqual([localInput(from.start), localInput(from.end)], ['2027-01-03T17:00', '2027-01-03T17:45']);
});

test('set times, planning back from the meal', () => {
  const plan = schedule([at('work', 20), at('work', 30, '14:00'), at('work', 60)], meal);
  assert.deepEqual(starts(plan), ['01-03T13:40', '01-03T14:00', '01-03T14:30', '01-03T16:00']);
  assert.equal(plan.items[2].step, null);
  const tight = schedule([at('work', 30, '16:00'), at('work', 60)], meal);
  assert.deepEqual([starts(tight)[0], tight.items[0].late], ['01-03T15:30', true]);
  const evening = schedule([at('work', 30, '21:30'), at('work', 60, null, true)], meal);
  assert.equal(starts(evening)[0], '01-02T21:30');
});

test('set times, planning forward from the start', () => {
  const plan = scheduleFrom([at('work', 20), at('work', 30, '19:00'), at('wait', 60), at('work', 10, '08:00', true)], meal);
  assert.deepEqual(starts(plan), ['01-03T17:00', '01-03T17:20', '01-03T19:00', '01-03T19:30', '01-04T08:00']);
  assert.deepEqual([plan.days, localInput(plan.end)], [2, '2027-01-04T08:10']);
  const tight = scheduleFrom([at('work', 20), at('work', 30, '17:10')], meal);
  assert.deepEqual([starts(tight)[1], tight.items[1].late], ['01-03T17:20', true]);
});

test('the start stays while cooking and then moves on', () => {
  const recipe = { steps: [step('work', 60)], startAt: '2027-01-03T10:30' };
  assert.equal(localInput(startTime(recipe, new Date(2027, 0, 3, 11, 0))), '2027-01-03T10:30');
  assert.equal(localInput(startTime(recipe, new Date(2027, 0, 3, 12, 0))), '2027-01-04T10:30');
});

test('durations only', () => {
  const steps = [at('work', 20), at('wait', 60), at('quick', 15), at('work', 30, '08:00', true)];
  const plan = durations(steps);
  assert.deepEqual([plan.total, plan.work, plan.days, plan.items.length], [110, 50, 2, 4]);
  assert.equal(planFor({ steps, showTimes: false }).total, 110);
});
