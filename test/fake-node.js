// A pretend Solana node for the tests: the same questions and the same answers as a real one, with an invented chain.
// It lives in the test folder only. The site never uses it.
import http from 'node:http';
import { generateKeyPairSync, randomBytes } from 'node:crypto';
import { encode, onCurve } from '../src/base58.js';
import { MINT, TOKEN_2022, START_SIGNATURE } from '../src/config.js';
export const SYSTEM = '11111111111111111111111111111111';
export const person = () => {
  const k = generateKeyPairSync('ed25519');
  return { address: encode(k.publicKey.export({ format: 'der', type: 'spki' }).subarray(-32)), key: k.privateKey };
};
export const programAddress = () => {
  for (;;) {
    const a = encode(randomBytes(32));
    if (onCurve(a) === false) return a;
  }
};
export const newSig = () => encode(randomBytes(64));
export const burn = (account, authority, amount, { checked = true, mint = MINT, program = TOKEN_2022 } = {}) => ({
  program: 'spl-token-2022',
  programId: program,
  parsed: checked
    ? {
        type: 'burnChecked',
        info: {
          account,
          authority,
          mint,
          tokenAmount: { amount: String(amount), decimals: 6, uiAmount: amount / 1e6, uiAmountString: String(amount / 1e6) },
        },
      }
    : { type: 'burn', info: { account, authority, mint, amount: String(amount) } },
  stackHeight: null,
});
/* one transaction. holders: [token account, owner before, owner after] with null for "not there" */
export function transaction({ slot, ixs, inner = [], holders = [], payer, err = null, sig = newSig(), mint = MINT }) {
  const keys = [payer || holders[0]?.[1] || person().address, ...holders.map(h => h[0])];
  const side = n =>
    holders.flatMap((h, i) =>
      h[n]
        ? [{ accountIndex: i + 1, mint: h[3] || mint, owner: h[n], programId: TOKEN_2022, uiTokenAmount: { amount: '1', decimals: 6 } }]
        : [],
    );
  return {
    slot,
    blockTime: 1766300000 + Math.round((slot - 484000556) * 0.4),
    version: 0,
    meta: { err, fee: 5000, innerInstructions: inner, preTokenBalances: side(1), postTokenBalances: side(2), logMessages: [] },
    transaction: {
      signatures: [sig],
      message: { accountKeys: keys.map((pubkey, i) => ({ pubkey, signer: !i, writable: true, source: 'transaction' })), instructions: ixs },
    },
  };
}
export async function fakeNode() {
  const n = {
    slot: 484002000,
    supply: 10n ** 15n,
    authority: null,
    txs: [],
    owners: {},
    down: false,
    hide: new Set(),
    asked: {},
    /* puts a transaction on the chain and takes its burns out of the supply */
    put(tx) {
      n.txs.push(tx);
      n.txs.sort((a, b) => a.slot - b.slot);
      n.slot = Math.max(n.slot, tx.slot);
      if (!tx.meta.err)
        for (const ix of [...tx.transaction.message.instructions, ...tx.meta.innerInstructions.flatMap(q => q.instructions)]) {
          const p = ix.parsed;
          if (ix.programId === TOKEN_2022 && p?.info?.mint === MINT && /^burn/.test(p.type))
            n.supply -= BigInt(p.info.amount ?? p.info.tokenAmount.amount);
        }
      return tx;
    },
  };
  const maker = person().address;
  n.txs.push(
    transaction({
      slot: 484000556,
      sig: START_SIGNATURE,
      payer: maker,
      ixs: [{ programId: programAddress(), accounts: [], data: '1' }],
      inner: [
        {
          index: 0,
          instructions: [
            {
              programId: TOKEN_2022,
              program: 'spl-token-2022',
              parsed: { type: 'mintTo', info: { account: maker, amount: String(10n ** 15n), mint: MINT, mintAuthority: maker } },
            },
          ],
        },
      ],
    }),
  );
  const answer = {
    getAccountInfo: ([a]) => ({
      context: { slot: n.slot },
      value:
        a === MINT
          ? {
              owner: TOKEN_2022,
              data: {
                program: 'spl-token-2022',
                parsed: { type: 'mint', info: { decimals: 6, supply: String(n.supply), mintAuthority: n.authority, isInitialized: true } },
              },
            }
          : null,
    }),
    getSignaturesForAddress: ([, o]) => {
      const l = [...n.txs].reverse(),
        i = o.before ? l.findIndex(t => t.transaction.signatures[0] === o.before) + 1 : 0;
      return l
        .slice(i, i + Math.min(o.limit, n.page || 1000))
        .map(t => ({ signature: t.transaction.signatures[0], slot: t.slot, err: t.meta.err, blockTime: t.blockTime }));
    },
    getTransaction: ([s, o]) => {
      const t = n.hide.has(s) ? null : n.txs.find(t => t.transaction.signatures[0] === s) || null;
      if (n.broken?.has(s)) throw { code: -32603, message: 'Internal error' };
      if (t?.version > (o.maxSupportedTransactionVersion ?? -1))
        throw {
          code: -32015,
          message: `Transaction version (${t.version}) is not supported by the requesting client. Please try the request again with the following configuration parameter: "maxSupportedTransactionVersion": ${t.version}`,
        };
      return t;
    },
    getMultipleAccounts: ([l]) => ({
      context: { slot: n.slot },
      value: l.map(a => (n.owners[a] ? { owner: n.owners[a], data: ['', 'base64'] } : null)),
    }),
  };
  const server = http.createServer(async (req, res) => {
    let t = '';
    for await (const c of req) t += c;
    if (n.down) return res.writeHead(503).end();
    const q = JSON.parse(t);
    n.asked[q.method] = (n.asked[q.method] || 0) + 1;
    let out;
    try {
      out = { result: answer[q.method](q.params) };
    } catch (error) {
      out = { error };
    }
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ jsonrpc: '2.0', id: q.id, ...out }));
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  n.url = `http://127.0.0.1:${server.address().port}/`;
  n.close = () => (server.close(), server.closeAllConnections());
  return n;
}
