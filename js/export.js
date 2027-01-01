// Readable copies of recipes, for sharing, printing and keeping.

import { TYPES, SEASONS, duration, isHeading } from './format.js';
import { isQuick, showsTimes } from './schedule.js';

const names = (pairs, ids) => pairs.filter(p => ids.includes(p[0])).map(p => p[1]);
const stepMeta = (s, r) => (isQuick(s)
  ? [s.minutes ? `${duration(s.minutes)} before the next step` : 'quick, in between']
  : [s.newDay && 'new day', showsTimes(r) && s.startsAt && `at ${s.startsAt}`, s.kind === 'wait' && 'rests or cooks', s.minutes && duration(s.minutes)])
  .filter(Boolean).join(', ');
const stepUses = (s, r) => r.ingredients.filter(i => s.ingredients.includes(i.id)).map(i => i.text).join(', ');

export function recipeText(r) {
  const out = [r.title];
  const facts = [r.serves, ...names(SEASONS, r.seasons)].filter(Boolean).join(', ');
  if (facts) out.push(facts);
  if (r.ingredients.length) out.push('', 'Ingredients', ...r.ingredients.map(i => (isHeading(i) ? `\n${i.text}` : `- ${i.text}`)));
  if (r.steps.length) out.push('', 'Steps');
  let number = 0;
  for (const s of r.steps) {
    const meta = stepMeta(s, r);
    const head = [s.title, meta && `(${meta})`].filter(Boolean).join(' ');
    const lines = [head, ...s.text.split('\n'), stepUses(s, r) && `Needs: ${stepUses(s, r)}`].filter(Boolean);
    out.push(`${isQuick(s) ? 'In between:' : `${++number}.`} ${lines.join('\n   ')}`);
  }
  if (r.notes) out.push('', 'Notes', r.notes);
  for (const s of r.sections || []) out.push('', s.title || 'More', s.text);
  if (r.source) out.push('', r.source);
  return out.join('\n');
}

const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/** One web page holding every recipe. It opens anywhere without the app and prints one recipe per sheet. */
export function bookHtml(recipes) {
  const groups = TYPES.map(([id, label]) => [label, recipes.filter(r => r.type === id).sort((a, b) => a.title.localeCompare(b.title, 'de'))])
    .filter(g => g[1].length);
  const recipe = r => `<article id="r-${esc(r.id)}"><h2>${esc(r.title)}</h2>
<p class="facts">${esc([r.serves, ...names(SEASONS, r.seasons)].filter(Boolean).join(', '))}</p>
<ul>${r.ingredients.map(i => (isHeading(i) ? `<li class="h">${esc(i.text)}</li>` : `<li>${esc(i.text)}</li>`)).join('')}</ul>
<ol>${r.steps.map(s => `<li${isQuick(s) ? ' class="q"' : ''}>${s.title ? `<b>${esc(s.title)}</b> ` : ''}<i>${esc(stepMeta(s, r))}</i>${s.text ? `<div>${esc(s.text)}</div>` : ''}${stepUses(s, r) ? `<div class="n">${esc(stepUses(s, r))}</div>` : ''}</li>`).join('')}</ol>
${r.notes ? `<p class="notes">${esc(r.notes)}</p>` : ''}${(r.sections || []).map(s => `<h3>${esc(s.title || 'More')}</h3><p class="notes">${esc(s.text)}</p>`).join('')}${r.source ? `<p><a href="${esc(r.source)}">${esc(r.source)}</a></p>` : ''}</article>`;
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Recipes</title>
<style>body{font:16px/1.5 system-ui,sans-serif;max-width:680px;margin:0 auto;padding:24px;color:#14222a}h1,h2{line-height:1.15}article{border-top:1px solid #aaa;margin-top:32px;padding-top:12px}ol div{white-space:pre-line}ol li{margin:0 0 10px}.h{list-style:none;font-weight:600;margin-top:8px}.q{list-style:none;background:#f8e6b4;padding:4px 8px}.n{font-weight:600}i,.facts{color:#4c5a61}.notes{white-space:pre-line}a{color:inherit;overflow-wrap:anywhere}@media print{nav{display:none}article{break-before:page;border:0}}</style>
</head><body><h1>Recipes</h1><nav>${groups.map(([label, list]) => `<h3>${label}</h3><ul>${list.map(r => `<li><a href="#r-${esc(r.id)}">${esc(r.title)}</a></li>`).join('')}</ul>`).join('')}</nav>
${groups.flatMap(g => g[1]).map(recipe).join('\n')}</body></html>`;
}
