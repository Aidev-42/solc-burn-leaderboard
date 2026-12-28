// Reads the burns out of one transaction, as getTransaction gives it with encoding "jsonParsed".
//
// Only Burn and BurnChecked for our mint count, on the top level and inside other programs. A burn belongs to the
// owner of the token account at that very moment. Who signed or who paid the fee can be somebody else. The owner is
// followed instruction by instruction: it starts with the balances before the transaction and changes when the token
// program says so. If the end does not fit the balances after the transaction, the burn stays "Unattributed".
import { decode, encode } from './base58.js';
import { TOKEN_2022 } from './config.js';

const u64 = (b, i) => {
  let n = 0n;
  for (let k = 7; k >= 0; k--) n = (n << 8n) | BigInt(b[i + k]);
  return n;
};
/* nodes give an instruction as raw bytes when their own reader does not know it. These are the ones that matter here */
function raw(data, acc, out = []) {
  const t = data[0];
  if (t === 8 || t === 15)
    out.push({
      type: t === 8 ? 'burn' : 'burnChecked',
      info: { account: acc[0], mint: acc[1], authority: acc[2], amount: String(u64(data, 1)) },
    });
  else if (t === 1) out.push({ type: 'initializeAccount', info: { account: acc[0], mint: acc[1], owner: acc[2] } });
  else if (t === 16 || t === 18)
    out.push({ type: 'initializeAccount', info: { account: acc[0], mint: acc[1], owner: encode(data.subarray(1, 33)) } });
  else if (t === 6 && data[1] === 2)
    out.push({
      type: 'setAuthority',
      info: { account: acc[0], authorityType: 'accountOwner', newAuthority: data[2] ? encode(data.subarray(3, 35)) : null },
    });
  else if (t === 9) out.push({ type: 'closeAccount', info: { account: acc[0] } });
  else if (t === 255)
    // several instructions in one: number of accounts, length, bytes
    for (let i = 1, a = 0; i + 2 <= data.length;) {
      const n = data[i],
        l = data[i + 1];
      raw(data.subarray(i + 2, i + 2 + l), acc.slice(a, a + n), out);
      i += 2 + l;
      a += n;
    }
  return out;
}
const read = (ix, program) => {
  if (ix.programId !== program) return [];
  if (ix.parsed && typeof ix.parsed === 'object') return [ix.parsed];
  if (typeof ix.data !== 'string') return [];
  try {
    return raw(decode(ix.data), ix.accounts || []);
  } catch {
    return [];
  }
};
/* every instruction in the order it ran, with its place: 2 is the third one, 2.0 is the first one it called */
function* steps(tx) {
  const inner = new Map((tx.meta.innerInstructions || []).map(q => [q.index, q.instructions]));
  for (const [i, ix] of tx.transaction.message.instructions.entries()) {
    yield [String(i), ix, ix.programId];
    for (const [k, q] of (inner.get(i) || []).entries()) yield [`${i}.${k}`, q, ix.programId];
  }
}

export function readTransaction(tx, mint, program = TOKEN_2022) {
  const none = { burns: [], minted: 0n };
  if (!tx?.meta || tx.meta.err !== null) return none;
  const sig = tx.transaction.signatures[0],
    keys = tx.transaction.message.accountKeys.map(k => (typeof k === 'string' ? k : k.pubkey)),
    balances = list => new Map((list || []).filter(q => q.mint === mint).map(q => [keys[q.accountIndex], q.owner || null])),
    own = balances(tx.meta.preTokenBalances),
    after = balances(tx.meta.postTokenBalances),
    burns = [];
  let minted = 0n;
  for (const [place, ix, via] of steps(tx)) {
    const list = read(ix, program);
    for (const [n, { type, info }] of list.entries()) {
      if (/^initializeAccount/.test(type)) {
        if (info.mint === mint) own.set(info.account, info.owner);
      } else if (type === 'setAuthority') {
        if (info.authorityType === 'accountOwner' && own.has(info.account)) own.set(info.account, info.newAuthority || null);
      } else if (type === 'closeAccount') own.delete(info.account);
      else if ((type === 'mintTo' || type === 'mintToChecked') && info.mint === mint)
        minted += BigInt(info.amount ?? info.tokenAmount.amount);
      else if ((type === 'burn' || type === 'burnChecked') && info.mint === mint) {
        const amount = BigInt(info.amount ?? info.tokenAmount.amount);
        if (amount > 0n)
          burns.push({
            id: `${sig}:${place}${list.length > 1 ? 'b' + n : ''}`,
            sig,
            slot: tx.slot,
            time: tx.blockTime ?? null,
            type,
            amount,
            account: info.account,
            owner: own.get(info.account) || null,
            by: info.authority || info.multisigAuthority || null,
            payer: keys[0],
            via: via === program ? null : via,
          });
      }
    }
  }
  // the owner we followed has to be the owner the node reports at the end
  for (const b of burns) if (after.has(b.account) && own.has(b.account) && own.get(b.account) !== after.get(b.account)) b.owner = null;
  return { burns, minted };
}
