import test from 'node:test';
import assert from 'node:assert/strict';
import { normalise, splitIngredient, compareBackup, makeBackup, readBackup } from '../js/recipe.js';
import { bookHtml, recipeText } from '../js/export.js';

test('splitting an ingredient line keeps the link to steps', () => {
  const split = text => {
    const list = [{ id: 'a', text: 'Mehl' }, { id: 'b', text: 'Milch' }];
    const last = splitIngredient(list, 0, text);
    return [list.map(i => i.text), list.findIndex(i => i.id === 'a'), last];
  };
  assert.deepEqual(split('Mehl\n'), [['Mehl', '', 'Milch'], 0, 1]);
  assert.deepEqual(split('\nMehl'), [['', 'Mehl', 'Milch'], 1, 1]);
  assert.deepEqual(split('Mehl\n\nZucker\nSalz\n'), [['Mehl', 'Zucker', 'Salz', 'Milch'], 0, 2]);
  assert.deepEqual(split('\n\n'), [['', 'Milch'], 0, 0]);
});

test('recipes and backups from the first version still open', () => {
  const old = { id: 'r1', title: 'Brot', type: 'baking', seasons: [], serves: '', source: '', notes: '', mealAt: '2027-01-05T12:30',
    ingredients: [{ id: 'h', text: 'Teig:' }, { id: 'a', text: 'Mehl' }],
    steps: [{ id: 's', title: 'Kneten', text: '', kind: 'work', minutes: 10, newDay: false, ingredients: ['a'] }],
    createdAt: '2027-01-01T00:00:00Z', updatedAt: '2027-01-01T00:00:00Z' };
  const [read] = readBackup(JSON.stringify({ app: 'recipe-book', version: 1, recipes: [old] }));
  assert.deepEqual(read, { ...old, steps: [{ ...old.steps[0], startsAt: null }], showTimes: true, planBy: 'meal', startAt: null, sections: [] });
});

test('a backup restores exactly what was saved', () => {
  const recipe = normalise({ title: 'Brot', type: 'baking', seasons: ['winter'], ingredients: [{ id: 'a', text: 'Mehl' }],
    steps: [{ title: 'Kneten', minutes: 10, ingredients: ['a', 'gone'] }, { kind: 'wait', minutes: 720, newDay: true, startsAt: '21:30' }, { kind: 'quick', title: 'Ofen', minutes: 15 }], showTimes: false, planBy: 'start',
    sections: [{ id: 't', title: 'Tipps', text: 'Eins\nZwei' }], source: 'https://example.org/brot' });
  assert.deepEqual(recipe.steps[0].ingredients, ['a']);
  assert.deepEqual(readBackup(makeBackup([recipe])), [recipe]);
});

test('other files and unsafe addresses are refused', () => {
  assert.throws(() => readBackup('hello'), /not a recipe backup/);
  assert.throws(() => readBackup('{"recipes":[]}'), /not a recipe backup/);
  assert.equal(normalise({ source: 'javascript:alert(1)' }).source, '');
  assert.equal(normalise(null).title, '');
  assert.match(normalise({}).id, /^[\da-f-]{36}$/);
});

test('restoring keeps the newer version', () => {
  const at = (id, day) => ({ id, updatedAt: `2027-01-0${day}T00:00:00Z` });
  const result = compareBackup([at('a', 2), at('b', 2)], [at('a', 1), at('b', 3), at('c', 1)]);
  assert.deepEqual([result.added, result.newer, result.kept].map(l => l.map(r => r.id)), [['c'], ['b'], ['a']]);
});

test('exports carry the content and escape markup', () => {
  const r = normalise({ title: '<b>Brot</b>', ingredients: [{ text: '500 g Mehl' }], steps: [{ text: 'Kneten & ruhen', minutes: 90 }] });
  assert.match(bookHtml([r]), /&lt;b&gt;Brot/);
  assert.match(recipeText(r), /1\. \(1 h 30\)\n {3}Kneten & ruhen/);
  const q = normalise({ title: 'Brot', ingredients: [{ id: 'a', text: 'Mehl' }], steps: [{ title: 'Kneten', ingredients: ['a'] },
    { title: 'Ofen', kind: 'quick', minutes: 15 }, { title: 'Backen', startsAt: '08:00' }] });
  assert.match(recipeText(q), /1\. Kneten\n {3}Needs: Mehl\nIn between: Ofen \(15 min before the next step\)\n2\. Backen \(at 08:00\)/);
});
