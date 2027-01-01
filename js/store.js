// Recipes are kept in this browser's IndexedDB, encrypted with AES-GCM. A random data key encrypts
// them, and a key made from the access code encrypts ("wraps") the data key, so changing the code
// does not touch the recipes.
//
// Every project on the same github.io address shares storage, hence the specific database name.

const DB = 'peckmanger-recipe-book';
const ITERATIONS = 600000;

let db;
let key; // the data key, only in memory while unlocked
let queue = Promise.resolve(); // writes happen strictly in order

const done = request => new Promise((resolve, reject) => {
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});
const finished = tx => new Promise((resolve, reject) => {
  tx.oncomplete = () => resolve();
  tx.onabort = tx.onerror = () => reject(tx.error || new Error('Could not save on this device.'));
});

async function open() {
  if (db) return db;
  const request = indexedDB.open(DB, 1);
  request.onupgradeneeded = () => {
    request.result.createObjectStore('meta');
    request.result.createObjectStore('recipes');
    request.result.createObjectStore('drafts');
  };
  db = await done(request);
  // iOS can drop the connection while the app is in the background; reopen on next use.
  db.onclose = () => { db = null; };
  db.onversionchange = () => { db.close(); db = null; };
  return db;
}

async function transaction(stores, mode, work) {
  for (let attempt = 0; ; attempt++) {
    try {
      const tx = (await open()).transaction(stores, mode);
      const end = finished(tx);
      const result = work(tx);
      await end;
      return result instanceof IDBRequest ? result.result : result;
    } catch (error) {
      if (attempt || error?.name !== 'InvalidStateError') throw error;
      db = null;
    }
  }
}

const meta = name => transaction('meta', 'readonly', tx => tx.objectStore('meta').get(name));
const setMeta = (name, value) => transaction('meta', 'readwrite', tx => { tx.objectStore('meta').put(value, name); });

async function codeKey(code, salt, iterations) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(code.normalize('NFC')), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, base,
    { name: 'AES-GCM', length: 256 }, false, ['wrapKey', 'unwrapKey']);
}

async function makeLock(dataKey, code) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const wrapped = await crypto.subtle.wrapKey('raw', dataKey, await codeKey(code, salt, ITERATIONS), { name: 'AES-GCM', iv });
  return { salt, iv, wrapped, iterations: ITERATIONS };
}

/** Returns the data key, or null when the code is wrong. */
async function openLock(code, extractable = false) {
  const lock = await meta('lock');
  const outer = await codeKey(code, lock.salt, lock.iterations);
  try {
    return await crypto.subtle.unwrapKey('raw', lock.wrapped, outer, { name: 'AES-GCM', iv: lock.iv },
      'AES-GCM', extractable, ['encrypt', 'decrypt']);
  } catch (error) {
    if (error.name === 'OperationError') return null;
    throw error;
  }
}

async function encrypt(value) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(value)));
  return { iv, data };
}
async function decrypt({ iv, data }) {
  return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, data)));
}

export const isSetUp = async () => !!(await meta('lock'));
export const isUnlocked = () => !!key;

export async function setUp(code) {
  const dataKey = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
  await setMeta('lock', await makeLock(dataKey, code));
  key = await openLock(code);
  navigator.storage?.persist?.().catch(() => {});
}

export async function unlock(code) {
  key = await openLock(code);
  return !!key;
}

export async function changeCode(current, next) {
  const dataKey = await openLock(current, true);
  if (!dataKey) return false;
  await setMeta('lock', await makeLock(dataKey, next));
  return true;
}

/**
 * Once the code was right, this device remembers it: the browser keeps the data key, which can be
 * used but not read out. Locking forgets it, and the user can choose to be asked every time.
 */
export async function resume() {
  key = await meta('session');
  return !!key;
}
export const asksEveryTime = async () => !!(await meta('askEveryTime'));
export async function remember() {
  if (!await asksEveryTime()) await setMeta('session', key);
}
export const forget = () => transaction('meta', 'readwrite', tx => { tx.objectStore('meta').delete('session'); });
export async function setAskEveryTime(on) {
  await setMeta('askEveryTime', on);
  await (on ? forget() : remember());
}

export function lock() { key = null; }
/** Resolves once everything asked for so far is written. */
export const settled = () => queue;

async function readAll(store) {
  const records = await transaction(store, 'readonly', tx => tx.objectStore(store).getAll());
  return Promise.all(records.map(decrypt));
}

function write(stores, prepare) {
  const job = queue.then(async () => {
    const work = await prepare();
    await transaction(stores, 'readwrite', work);
  });
  queue = job.catch(() => {});
  return job;
}

export const loadRecipes = () => readAll('recipes');
export const loadDrafts = () => readAll('drafts');

export const saveDraft = recipe => write('drafts', async () => {
  const record = await encrypt(recipe);
  return tx => { tx.objectStore('drafts').put(record, recipe.id); };
});
export const deleteDraft = id => write('drafts', async () => tx => { tx.objectStore('drafts').delete(id); });

/** Saves recipes in one go; with replace, everything else is removed in the same transaction. */
export const saveRecipes = (recipes, { replace = false } = {}) => write(['recipes', 'drafts'], async () => {
  const records = await Promise.all(recipes.map(async r => [r.id, await encrypt(r)]));
  return tx => {
    if (replace) { tx.objectStore('recipes').clear(); tx.objectStore('drafts').clear(); }
    for (const [id, record] of records) {
      tx.objectStore('recipes').put(record, id);
    }
  };
});
export const deleteRecipe = id => write(['recipes', 'drafts'], async () => tx => {
  tx.objectStore('recipes').delete(id);
  tx.objectStore('drafts').delete(id);
});

export const lastBackup = () => meta('lastBackup');
export const setLastBackup = iso => setMeta('lastBackup', iso);

export async function eraseEverything() {
  await transaction(['meta', 'recipes', 'drafts'], 'readwrite', tx => {
    for (const store of ['meta', 'recipes', 'drafts']) tx.objectStore(store).clear();
  });
  key = null;
}
