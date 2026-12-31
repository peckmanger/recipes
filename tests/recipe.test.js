import test from 'node:test';
import assert from 'node:assert/strict';
import { normalise, updateIngredients, compareBackup, makeBackup, readBackup } from '../js/recipe.js';
import { bookHtml, recipeText } from '../js/export.js';

test('editing ingredients keeps the links to steps', () => {
  const old = [{ id: 'a', text: 'Mehl' }, { id: 'b', text: 'Milch' }, { id: 'c', text: 'Salz' }];
  const ids = text => updateIngredients(old, text).map(i => i.id);
  assert.deepEqual(ids('Mehl\n250 ml Milch\nSalz'), ['a', 'b', 'c']);
  assert.deepEqual(ids('Mehl\nSalz'), ['a', 'c']);
  const added = ids('Mehl\nZucker\nMilch\nSalz');
  assert.deepEqual([added[0], added[2], added[3]], ['a', 'b', 'c']);
});

test('a backup restores exactly what was saved', () => {
  const recipe = normalise({ title: 'Brot', type: 'baking', seasons: ['winter'], ingredients: [{ id: 'a', text: 'Mehl' }],
    steps: [{ title: 'Kneten', minutes: 10, ingredients: ['a', 'gone'] }, { kind: 'wait', minutes: 720, newDay: true }], source: 'https://example.org/brot' });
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
});
