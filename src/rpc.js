// Talks to one Solana node: not faster than allowed, again when it was busy, and never with its key in a message.
import { hostOf } from './config.js';
const sleep = ms => new Promise(r => setTimeout(r, ms));
export class RpcError extends Error {}
export function createRpc({ url, perSecond = 3, tries = 4, timeout = 25_000, wait = 700, fetch: get = fetch }) {
  const host = hostOf(url),
    gap = 1000 / perSecond;
  let next = 0,
    id = 0,
    calls = 0;
  async function call(method, params = []) {
    let last = '';
    for (let i = 0; i < tries; i++) {
      if (i) await sleep(wait * 2 ** (i - 1));
      const at = Math.max(Date.now(), next);
      next = at + gap;
      if (at > Date.now()) await sleep(at - Date.now());
      calls++;
      let r;
      try {
        r = await get(url, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }),
          signal: AbortSignal.timeout(timeout),
        });
      } catch (e) {
        last = e.name === 'TimeoutError' ? 'no answer in time' : 'no connection';
        continue;
      }
      if (r.status === 429 || r.status >= 500) {
        last = `status ${r.status}`;
        const s = Number(r.headers.get('retry-after'));
        if (s > 0) next = Math.max(next, Date.now() + Math.min(s, 60) * 1000);
        continue;
      }
      let j;
      try {
        j = await r.json();
      } catch {
        last = `status ${r.status}, not JSON`;
        if (r.ok) continue;
        break;
      }
      if (j.error) throw new RpcError(`${host}: ${method}: ${String(j.error.message || j.error.code).slice(0, 160)}`);
      if (!('result' in j)) {
        last = `status ${r.status}, no result`;
        break;
      }
      return j.result;
    }
    throw new RpcError(`${host}: ${method}: ${last}`);
  }
  return {
    host,
    call,
    get calls() {
      return calls;
    },
    async mint(address) {
      const r = await call('getAccountInfo', [address, { encoding: 'jsonParsed', commitment: 'finalized' }]),
        i = r.value?.data?.parsed?.info;
      if (r.value?.data?.parsed?.type !== 'mint') throw new RpcError(`${host}: the address is not a token mint`);
      return { slot: r.context.slot, program: r.value.owner, supply: BigInt(i.supply), decimals: i.decimals, authority: i.mintAuthority };
    },
    signatures: (address, before, limit = 1000) =>
      call('getSignaturesForAddress', [address, { limit, commitment: 'finalized', ...(before && { before }) }]),
    transaction: sig =>
      call('getTransaction', [sig, { encoding: 'jsonParsed', commitment: 'finalized', maxSupportedTransactionVersion: 0 }]),
    async owners(list) {
      const r = await call('getMultipleAccounts', [
        list,
        { encoding: 'base64', commitment: 'finalized', dataSlice: { offset: 0, length: 0 } },
      ]);
      return r.value.map(q => q?.owner || null);
    },
  };
}
