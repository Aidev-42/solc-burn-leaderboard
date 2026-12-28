// npm run report : what the server has found so far. Reads its files, asks nobody.
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { config } from '../src/config.js';
import { openStore } from '../src/store.js';
import { createBoard } from '../src/board.js';
const dir = path.resolve(path.dirname(path.dirname(fileURLToPath(import.meta.url))), config().data);
if (!fs.existsSync(path.join(dir, 'state.json'))) {
  console.log('Nothing has been read yet. Start the server first: npm start');
  process.exit(1);
}
const b = createBoard(openStore(dir)),
  s = b.summary(),
  t = q => (q?.time ? new Date(q.time).toISOString().slice(0, 16).replace('T', ' ') + ' UTC' : 'time not known');
if (!s.started) {
  console.log('No answer from the chain yet.');
  process.exit(1);
}
console.log(`Interval   slot ${s.from.slot} (${t(s.from)}) to slot ${s.to.slot} (${t(s.to)})
Burned     ${s.gone} SOLC, by the supply
Found      ${s.located} SOLC in ${s.burns} burns, ${s.transactions} transactions
Missing    ${s.missing} SOLC${s.complete ? ': the list is complete' : ''}
Wallets    ${s.wallets}, with ${s.totals.wallet} SOLC in ${s.counts.wallet} burns
Programs   ${s.programs}, with ${s.totals.program} SOLC in ${s.counts.program} burns
No owner   ${s.totals.unattributed} SOLC in ${s.counts.unattributed} burns
`);
for (const w of b.list('wallet', { limit: 3 }).rows) {
  const x = b.wallet(w.address, { limit: 1 }).list[0];
  console.log(`#${w.place} ${w.address}: ${w.total} SOLC in ${w.burns} burns\n   newest: ${x.amount} SOLC, https://solscan.io/tx/${x.sig}`);
}
