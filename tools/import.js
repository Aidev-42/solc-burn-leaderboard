// npm run import -- export.csv : takes every transaction signature out of a file and puts it on the list to check.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { signaturesIn } from '../src/base58.js';
const files = process.argv.slice(2),
  dir = path.join(path.dirname(path.dirname(fileURLToPath(import.meta.url))), 'candidates');
if (!files.length) {
  console.log('Usage: npm run import -- export.csv [more files]');
  process.exit(1);
}
for (const f of files) {
  if (!fs.existsSync(f)) {
    console.log(`${f}: there is no such file.`);
    process.exitCode = 1;
    continue;
  }
  const list = signaturesIn(fs.readFileSync(f, 'utf8'));
  if (!list.length) {
    console.log(`${f}: no complete transaction signature in it.`);
    process.exitCode = 1;
    continue;
  }
  const out = path.join(
    dir,
    `import-${path
      .basename(f)
      .replace(/\.[^.]*$/, '')
      .replace(/[^\w-]+/g, '-')}.txt`,
  );
  fs.writeFileSync(out, list.join('\n') + '\n');
  console.log(`${f}: ${list.length} signatures. The running server checks them on the chain by itself, nothing counts before that.`);
}
