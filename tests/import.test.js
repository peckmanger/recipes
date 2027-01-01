import test from 'node:test';
import assert from 'node:assert/strict';
import { MARK, readPaste, findMinutes, suggestSteps, fromLines } from '../js/import.js';

const page = (ld, extra = {}) => MARK + JSON.stringify({ url: 'https://example.org/r', title: 'Seite', ld: [typeof ld === 'string' ? ld : JSON.stringify(ld)], ...extra });
const short = steps => steps.map(s => [s.kind, s.minutes, s.title]);

test('durations in text', () => {
  const cases = { '3 bis 3,5 Stunden schmoren': 210, '7-8 Minuten, dann 2 Minuten': 10, 'Alle 45 Minuten wenden': null, 'eine halbe Stunde': 30,
    '1 Stunde vor der Zubereitung': null, 'ca. 1 ½ Std. ruhen': 90, 'für 25 Min. backen': 25, 'zwei Tage ziehen lassen': 2880, 'bake for 1 hour': 60,
    'eineinhalb Stunden': 90, '180 °C und 500 g Mehl': null, 'mindestens 1 Stunde': 60, '10 Minutensteaks': null, 'nach 20 Minuten wenden': null };
  for (const [text, minutes] of Object.entries(cases)) assert.equal(findMinutes(text), minutes, text);
});

test('sections, graphs, entities and numbered names', () => {
  const { recipe } = readPaste(page({ '@graph': [{ '@type': 'WebPage' }, {
    '@type': ['Recipe', 'Thing'], name: 'Zimtschnecken &amp; Guss', recipeCategory: ['Gebäck'], recipeYield: ['12', '12 Stück'], keywords: 'Winter, Hefe',
    recipeIngredient: ['500&nbsp;g Mehl', '1 W&uuml;rfel Hefe', '2 TL Zimt'],
    recipeInstructions: [{ '@type': 'HowToSection', name: 'Teig', itemListElement: [
      { '@type': 'HowToStep', name: 'Schritt 1', text: 'Mehl und Hefe 10 Minuten kneten. Zugedeckt 1 Stunde gehen lassen.' }] },
    { '@type': 'HowToStep', text: '<p>Mit Zimt bestreuen und aufrollen.</p>' }, 'Bei 180 °C ca. 25 Minuten backen.'],
  }] }));
  assert.deepEqual([recipe.title, recipe.type, recipe.serves, recipe.seasons, recipe.source], ['Zimtschnecken & Guss', 'baking', '12 Stück', ['winter'], 'https://example.org/r']);
  assert.deepEqual(recipe.ingredients.map(i => i.text), ['500 g Mehl', '1 Würfel Hefe', '2 TL Zimt']);
  assert.deepEqual(short(recipe.steps), [['work', 10, ''], ['wait', 60, 'Gehen lassen'], ['work', null, ''], ['wait', 25, 'Backen']]);
  assert.deepEqual(recipe.steps[0].ingredients, recipe.ingredients.slice(0, 2).map(i => i.id));
  assert.deepEqual(recipe.steps[2].ingredients, [recipe.ingredients[2].id]);
});

test('one long instruction text, with raw line breaks in the JSON', () => {
  const { recipe } = readPaste(page('{"@type":"Recipe","name":"Brot","recipeIngredient":["Mehl"],"recipeInstructions":"1. Kneten.<br>2. Backen.\n"}'));
  assert.deepEqual(recipe.steps.map(s => s.text), ['Kneten.', 'Backen.']);
});

test('days', () => {
  const steps = suggestSteps([{ title: '', text: 'Am Vortag den Teig kneten.' }, { title: '', text: 'Formen.' },
    { title: '', text: 'Über Nacht in den Kühlschrank stellen.' }, { title: '', text: 'Am nächsten Tag backen.' }]);
  assert.deepEqual(steps.map(s => s.newDay), [false, true, false, true]);
  assert.deepEqual([steps[2].kind, steps[2].minutes], ['wait', 720]);
});

test('plain text is sorted under its headings', () => {
  const { lines } = readPaste('Omas Kuchen\nZutaten\n500 g\nMehl\n3 Eier\nZubereitung\nAlles verrühren und backen.\n');
  assert.deepEqual(lines.map(l => l.use), ['skip', 'skip', 'ingredient', 'ingredient', 'ingredient', 'skip', 'step']);
  const recipe = fromLines(lines, { title: 'Omas Kuchen' });
  assert.deepEqual(recipe.ingredients.map(i => i.text), ['500 g Mehl', '3 Eier']);
  assert.equal(recipe.type, 'baking');
});

test('links and empty pastes are explained', () => {
  assert.equal(readPaste('https://example.org/rezept').problem, 'link');
  assert.equal(readPaste('  ').problem, 'empty');
});

test('preheating becomes a quick task right before the oven is needed', () => {
  const steps = suggestSteps([{ title: '', text: 'Backofen auf 180 °C vorheizen. Alles verrühren.' }, { title: '', text: '25 Minuten backen.' }]);
  assert.deepEqual(short(steps), [['work', null, ''], ['quick', 15, 'Ofen vorheizen'], ['wait', 25, 'Backen']]);
  const timed = suggestSteps([{ title: 'Teig (10 Min.)', text: 'Backofen vorheizen. Alles verrühren.' }]);
  assert.deepEqual(short(timed), [['quick', 15, 'Ofen vorheizen'], ['work', 10, 'Teig']]);
});

test('a copied page keeps only the recipe', () => {
  const { lines, page: found } = readPaste(`Menü\nRezepte\nZutaten\nZubereitung\nKommentare\nHome Rezepte Apfelkuchen mit Zimt\nApfelkuchen mit Zimt
4,6 (812)\nArbeitszeit ca. 30 Minuten\nDer beste Kuchen für kalte Tage, den schon unsere Großmutter jeden Sonntag gebacken hat.
Zutaten\nfür\n12\nStück\nFÜR DEN TEIG\n250 g\tMehl\n1 Prise\tSalz\n3\tÄpfel\nAuf die Einkaufsliste\nAnzeige
Zubereitung\nArbeitszeit ca. 30 Minuten\n1\nMehl und Salz verkneten.\nDen Teig 30 Minuten ruhen lassen.\n2\nDie Äpfel schälen und auf dem Teig verteilen.\n3\nBei 180 °C 40 Minuten backen.
Dieses Rezept teilen\nKommentare\nSusi\nHat super geklappt, 3 Eier mehr und 100 g Zucker weniger.\nWeitere Rezepte\nKäsekuchen\nImpressum\n`);
  const recipe = fromLines(lines, found);
  assert.equal(recipe.title, 'Apfelkuchen mit Zimt');
  assert.deepEqual(recipe.ingredients.map(i => i.text), ['Für den Teig:', '250 g Mehl', '1 Prise Salz', '3 Äpfel']);
  assert.deepEqual(short(recipe.steps), [['work', null, ''], ['wait', 30, 'Ruhen lassen'], ['work', null, ''], ['wait', 40, 'Backen']]);
});

test('steps without numbers stop at the end of the recipe', () => {
  const { lines } = readPaste(`Suppe\nZutaten für 4 Personen\n1 kg Kartoffeln\nSalz\nSo geht's\nKartoffeln schälen und in Würfel schneiden.\nIn Salzwasser weich kochen und fein pürieren.
Startseite\nÜber uns\nKontakt\nWir freuen uns auf Besuch in unserer Küche und auf viele Briefe von euch allen.`);
  assert.deepEqual(lines.filter(l => l.use === 'step').map(l => l.text), ['Kartoffeln schälen und in Würfel schneiden.', 'In Salzwasser weich kochen und fein pürieren.']);
  assert.deepEqual(lines.filter(l => l.use === 'ingredient').map(l => l.text), ['1 kg Kartoffeln', 'Salz']);
});

const packed = (html, charset) => Buffer.from(html, charset).toString('base64').replace(/.{76}/g, '$&\n');
test('page source from the Shortcut', () => {
  const data = JSON.stringify({ '@type': 'Recipe', name: 'Grütze', recipeIngredient: ['500 g Kirschen'], recipeInstructions: [{ '@type': 'HowToStep', name: 'Kochen (10 Min.)', text: 'Alles aufkochen.' }] });
  const html = charset => `<!doctype html><html><head><meta charset="${charset}"><link rel="canonical" href="https://example.org/gruetze"><script type="application/ld+json">${data}</script></head><body><p>Hallo</p></body></html>`;
  for (const [charset, encoding] of [['utf-8', 'utf8'], ['iso-8859-1', 'latin1']]) {
    const { recipe } = readPaste(packed(html(charset), encoding));
    assert.deepEqual([recipe.title, recipe.source], ['Grütze', 'https://example.org/gruetze']);
    assert.deepEqual(short(recipe.steps), [['work', 10, 'Kochen']]);
  }
  assert.equal(readPaste(packed(`<!doctype html><html><head><title>Einen Moment</title></head><body>${'<p>Bitte warten</p>'.repeat(20)}</body></html>`)).problem, 'page');
  const plainPage = readPaste(packed(`<!doctype html><html><head><title>Quark</title></head><body><nav>Zutaten</nav><h2>Zutaten</h2><ul><li>500 g\n Quark</li></ul><h2>Zubereitung</h2><p>Den Quark mit dem Zucker\n glatt rühren.</p>${'<p>x</p>'.repeat(20)}</body></html>`));
  assert.deepEqual(plainPage.lines.filter(l => l.use !== 'skip').map(l => l.text).slice(0, 2), ['500 g Quark', 'Den Quark mit dem Zucker glatt rühren.']);
});
