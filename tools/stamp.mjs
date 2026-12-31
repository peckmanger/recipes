// Writes the list of app files and a version made from their contents into sw.js.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);
const read = path => readFileSync(new URL(path, root));

export function stamped() {
  const files = ['index.html', 'app.css', 'manifest.webmanifest',
    ...['js', 'fonts', 'icons'].flatMap(dir => readdirSync(new URL(dir, root)).sort().map(f => `${dir}/${f}`))]
    .filter(f => !f.endsWith('.txt'));
  const source = read('sw.js').toString();
  const hash = createHash('sha256').update(source.replace(/^const VERSION = .*$/m, '').replace(/^const FILES = .*$/m, ''));
  for (const file of files) hash.update(file).update(read(file));
  const list = ['./', ...files.filter(f => f !== 'index.html')];
  return source
    .replace(/^const VERSION = .*$/m, `const VERSION = '${hash.digest('hex').slice(0, 12)}';`)
    .replace(/^const FILES = .*$/m, `const FILES = ${JSON.stringify(list)};`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) writeFileSync(new URL('sw.js', root), stamped());
