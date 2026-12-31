import test from 'node:test';
import assert from 'node:assert/strict';
import { schedule, mealTime, axisLength } from '../js/schedule.js';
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
