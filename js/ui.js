// Small helpers for building the page. Text always goes in as text, never as HTML.

export function h(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(props || {})) {
    if (value == null || value === false) continue;
    if (name === 'class') node.className = value;
    else if (name === 'style') for (const [k, v] of Object.entries(value)) node.style.setProperty(k, v);
    else if (name.startsWith('on')) node.addEventListener(name.slice(2), value);
    else if (name === 'value') node.value = value;
    else node.setAttribute(name, value === true ? '' : value);
  }
  node.append(...children.flat(Infinity).filter(c => c != null && c !== false));
  return node;
}

const PATHS = {
  search: ['M17.5 11a6.5 6.5 0 1 1-13 0a6.5 6.5 0 0 1 13 0', 'M16 16l4 4'],
  add: ['M12 5v14M5 12h14'],
  back: ['M15 5l-7 7 7 7'],
  edit: ['M4 20l1-4L16 5l3 3L8 19z'],
  share: ['M12 15V4M8 7.5L12 3.5l4 4', 'M7 11H5v9h14v-9h-2'],
  settings: ['M4 7h9M17 7h3M4 17h3M11 17h9', 'M17 7a2 2 0 1 1-4 0a2 2 0 0 1 4 0M11 17a2 2 0 1 1-4 0a2 2 0 0 1 4 0'],
  close: ['M6 6l12 12M18 6L6 18'],
  up: ['M12 19V5M6 11l6-6 6 6'],
  down: ['M12 5v14M6 13l6 6 6-6'],
  open: ['M6 9l6 6 6-6'],
  check: ['M5 12.5l4.5 4.5L19 7.5'],
  grip: ['M5 9h14M5 15h14'],
  trash: ['M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13'],
};

export function icon(name) {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  for (const [k, v] of Object.entries({ width: 22, height: 22, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
    'stroke-width': 1.8, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' })) svg.setAttribute(k, v);
  for (const d of PATHS[name]) {
    const path = document.createElementNS(NS, 'path');
    path.setAttribute('d', d);
    svg.append(path);
  }
  return svg;
}

export const iconButton = (name, label, onclick, props = {}) =>
  h('button', { type: 'button', class: 'icon', 'aria-label': label, onclick, ...props }, icon(name));

export const button = (label, onclick, style = '', props = {}) =>
  h('button', { type: 'button', class: `button ${style}`, onclick, ...props }, label);

/** Makes a textarea as tall as its text. */
export function growing(area) {
  const fit = () => { area.style.height = 'auto'; area.style.height = `${area.scrollHeight}px`; };
  area.addEventListener('input', fit);
  requestAnimationFrame(fit);
  return area;
}

/**
 * Returns a handle that drags `row` up and down among its siblings. The siblings are moved around
 * the row, never the row itself, because Safari ends a touch whose element leaves the page.
 * The arrow keys work too. `done` is called when the order has changed.
 */
export function sortable(row, label, done) {
  const handle = h('button', { type: 'button', class: 'icon grip', 'aria-label': label }, icon('grip'));
  handle.addEventListener('pointerdown', start => {
    if (start.button) return;
    start.preventDefault();
    let y = start.clientY;
    let moved = false;
    let scroller;
    const offset = y - row.getBoundingClientRect().top;
    const place = () => {
      row.style.transform = '';
      const target = y - offset;
      for (;;) {
        const above = row.previousElementSibling;
        const below = row.nextElementSibling;
        const middle = other => { const box = other.getBoundingClientRect(); return box.top + box.height / 2; };
        if (above && target < middle(above)) row.after(above);
        else if (below && target + row.offsetHeight > middle(below)) row.before(below);
        else break;
        moved = true;
      }
      const top = row.getBoundingClientRect().top;
      row.style.transform = `translateY(${target - top}px)`;
    };
    const tick = () => {
      const edge = 90;
      // Only towards the edge the finger is moving to, so that picking up a row near it does not scroll.
      const speed = y < edge + 60 && y < start.clientY - 10 ? -8 : y > innerHeight - edge && y > start.clientY + 10 ? 8 : 0;
      if (speed) { scrollBy(0, speed); place(); }
      scroller = requestAnimationFrame(tick);
    };
    const move = event => { if (event.pointerId === start.pointerId) { y = event.clientY; place(); } };
    const end = event => {
      if (event.pointerId !== start.pointerId) return;
      cancelAnimationFrame(scroller);
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', end);
      removeEventListener('pointercancel', end);
      row.classList.remove('dragging');
      row.style.transform = '';
      if (moved) done();
    };
    row.classList.add('dragging');
    addEventListener('pointermove', move);
    addEventListener('pointerup', end);
    addEventListener('pointercancel', end);
    scroller = requestAnimationFrame(tick);
  });
  handle.addEventListener('keydown', event => {
    const up = event.key === 'ArrowUp';
    if (!up && event.key !== 'ArrowDown') return;
    event.preventDefault();
    const other = up ? row.previousElementSibling : row.nextElementSibling;
    if (!other) return;
    if (up) row.after(other); else row.before(other);
    const { id } = row.dataset;
    const { parentElement } = row;
    done();
    parentElement.querySelector(`[data-id="${id}"] .grip`)?.focus();
  });
  return handle;
}

let toastTimer;
export function toast(message) {
  const node = document.getElementById('toast');
  node.textContent = message;
  node.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => node.classList.remove('on'), 3500);
}

export const hideToast = () => document.getElementById('toast').classList.remove('on');

/** Asks a question. Resolves to the chosen option's value, or null when dismissed. */
export function ask(title, text, options) {
  return new Promise(resolve => {
    const dialog = h('dialog', { 'aria-label': title, onclose: () => { dialog.remove(); resolve(answer); } },
      h('h2', {}, title), text && h('p', {}, text),
      h('div', { class: 'stack' }, options.map(([label, value, style]) =>
        button(label, () => { answer = value; dialog.close(); }, style || '')),
      button('Cancel', () => dialog.close())));
    let answer = null;
    document.body.append(dialog);
    dialog.showModal();
  });
}

const isTouch = () => matchMedia('(pointer: coarse)').matches;

/** Offers a file through the share sheet, or downloads it. Resolves to false when cancelled. */
export async function giveFile(name, type, text) {
  const file = new File([text], name, { type });
  if (isTouch() && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return true;
    } catch (error) {
      if (error.name === 'AbortError') return false;
      if (error.name !== 'NotAllowedError') throw error;
    }
  }
  const url = URL.createObjectURL(file);
  const link = h('a', { href: url, download: name });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  return true;
}

export async function giveText(title, text) {
  if (isTouch() && navigator.share) {
    try { await navigator.share({ title, text }); return; } catch (error) { if (error.name === 'AbortError') return; }
  }
  await copy(text, 'Recipe copied');
}

export async function copy(text, message = 'Copied') {
  try { await navigator.clipboard.writeText(text); toast(message); } catch { toast('Copying was not allowed.'); }
}

export function pickFile(accept) {
  return new Promise(resolve => {
    const input = h('input', { type: 'file', accept, onchange: () => { resolve(input.files[0] || null); input.remove(); } });
    input.addEventListener('cancel', () => { resolve(null); input.remove(); });
    document.body.append(input);
    input.click();
  });
}
