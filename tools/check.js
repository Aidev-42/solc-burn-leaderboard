// npm run check : is this the right token, and can this node show real burns? Reads only, about ten requests.
import { config, MINT, TOKEN_2022, DECIMALS, START_SIGNATURE } from '../src/config.js';
import { createRpc } from '../src/rpc.js';
import { readTransaction } from '../src/parse.js';
import { amountOf } from '../src/board.js';
const KNOWN = [
  // what Solscan showed on 28 December 2026
  [
    'Cks22RGUtDKFXaVxapqHcvcZFpBzX2e1xVoebWGdyTtdsbRGkb4KVxoZW6CbDtC6ZYWhXEmgZwUoaFREmSiityL',
    'FYe7xH1CvvGuKh9xeXvdqxfajLu29VQXvG5BBAUoGkFL',
    '3172.114114',
  ],
  [
    '2VnBQXtWvk49YkL8Fx6zcavqLXK1UtHkv68xoTQSWm2sR3xAqUotHqhMsbhDAkyZgS9y6hS2xEGaUARm4jxVFFju',
    '7iC2nNMThgkrQSwifHJWSdZGXGTW4yKUajom7cMXPQqG',
    '2401.063701',
  ],
  [
    '4PEkeiJTSyN9qr58PaqXUBmYD3jcVXPywL5US5DDHbkzYhc7R6JhbWvi3kB9BdSSehc5vLM27j1CYXi4Mr9rWx34',
    'AUXsdxdn21rm4LsiQaLuHignHppgeAqfrR7iVaip1MF3',
    '64.29995',
  ],
];
const c = config(),
  rpc = createRpc({ url: c.rpc, perSecond: c.perSecond });
let bad = 0;
const line = (ok, text) => (ok || bad++, console.log(`${ok ? 'OK ' : 'NO '} ${text}`));
try {
  console.log(`Node: ${rpc.host}\nMint: ${MINT}\n`);
  const m = await rpc.mint(MINT);
  line(m.program === TOKEN_2022, `owner program ${m.program}${m.program === TOKEN_2022 ? ' (Token-2022)' : ''}`);
  line(m.decimals === DECIMALS, `${m.decimals} decimals`);
  line(!m.authority, m.authority ? `somebody can still make SOLC: ${m.authority}` : 'nobody can make new SOLC');
  const first = await rpc.transaction(START_SIGNATURE),
    made = readTransaction(first, MINT).minted;
  line(made > 0n, `${amountOf(made)} SOLC were made in slot ${first?.slot}`);
  console.log(
    `    ${amountOf(m.supply)} SOLC are left in slot ${m.slot} (finalized)\n    ${amountOf(made - m.supply)} SOLC have been burned in total\n`,
  );
  for (const [sig, owner, amount] of KNOWN) {
    const tx = await rpc.transaction(sig),
      b = readTransaction(tx, MINT).burns;
    line(
      b.some(q => q.owner === owner && amountOf(q.amount) === amount),
      `burn of ${b.map(q => amountOf(q.amount)).join(' + ') || 'nothing'} SOLC by ${b[0]?.owner || 'nobody'}\n    ${tx ? `slot ${tx.slot}, ${tx.blockTime ? new Date(tx.blockTime * 1000).toISOString() : 'no time'}` : 'the node does not have it'}\n    https://solscan.io/tx/${sig}`,
    );
  }
  console.log(bad ? `\n${bad} checks failed.` : '\nEverything fits. Start the site with: npm start');
} catch (e) {
  console.log(`Data unavailable: ${e.message}`);
  bad++;
}
process.exitCode = bad ? 1 : 0;
