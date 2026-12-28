// Turns the burns into the ranking and says how complete it is. Nothing here asks the network.
import { DECIMALS, MINT, TOKEN_2022 } from './config.js';
export const amountOf = n => {
  const s = String(n < 0n ? -n : n).padStart(DECIMALS + 1, '0'),
    f = s.slice(-DECIMALS).replace(/0+$/, '');
  return (n < 0n ? '-' : '') + s.slice(0, -DECIMALS) + (f && '.' + f);
};
const kindOf = (store, owner) =>
  !owner ? 'unattributed' : !store.state.kinds?.[owner] ? 'checking' : store.state.kinds[owner] === 'wallet' ? 'wallet' : 'program';
export function createBoard(store) {
  let made = 0,
    view;
  function build() {
    const sums = new Map(),
      total = { wallet: 0n, program: 0n, unattributed: 0n, checking: 0n },
      count = { wallet: 0, program: 0, unattributed: 0, checking: 0 };
    for (const b of store.burns.values()) {
      const kind = kindOf(store, b.owner);
      total[kind] += b.amount;
      count[kind]++;
      if (!b.owner) continue;
      const q = sums.get(b.owner) || { address: b.owner, kind, sum: 0n, burns: [], last: 0 };
      q.sum += b.amount;
      q.burns.push(b);
      q.last = Math.max(q.last, b.slot);
      sums.set(b.owner, q);
    }
    const lists = { wallet: [], program: [], checking: [] };
    for (const q of sums.values()) lists[q.kind].push(q);
    // same total: who reached it first is ahead, then the address decides, so the order never jumps
    for (const l of Object.values(lists)) {
      l.sort((a, b) => (a.sum < b.sum ? 1 : a.sum > b.sum ? -1 : a.last - b.last || (a.address < b.address ? -1 : 1)));
      l.forEach((q, i) => (q.place = i + 1));
    }
    return { sums, total, count, lists, loose: [...store.burns.values()].filter(b => !b.owner) };
  }
  const now = () => (made === store.version ? view : ((made = store.version), (view = build()))),
    burnOut = b => ({
      id: b.id,
      sig: b.sig,
      slot: b.slot,
      time: b.time ? b.time * 1000 : null,
      amount: amountOf(b.amount),
      type: b.type,
      account: b.account,
      owner: b.owner,
      by: b.by,
      payer: b.payer,
      via: b.via,
    }),
    row = q => ({
      place: q.place,
      address: q.address,
      name: store.names[q.address]?.name || null,
      total: amountOf(q.sum),
      burns: q.burns.length,
      last: q.last,
      program: q.kind === 'program' ? store.state.kinds[q.address].slice(8) : undefined,
    }),
    newest = l => [...l].sort((a, b) => b.slot - a.slot || (a.id < b.id ? -1 : 1));
  return {
    summary() {
      const v = now(),
        S = store.state,
        first = BigInt(S.start?.supply || 0),
        supply = BigInt(S.live?.supply || 0),
        all = v.total.wallet + v.total.program + v.total.unattributed + v.total.checking,
        gone = S.live ? first - supply : 0n,
        gaps = (S.gaps || []).filter(g => !g.done);
      return {
        mint: MINT,
        program: TOKEN_2022,
        decimals: DECIMALS,
        started: !!S.live,
        from: S.start ? { slot: S.start.slot, time: S.start.time, sig: S.start.sig, supply: amountOf(first) } : null,
        to: S.live ? { slot: S.live.slot, time: S.live.time, supply: amountOf(supply) } : null,
        firstLook: S.first || null,
        gone: amountOf(gone),
        located: amountOf(all),
        missing: amountOf(gone - all),
        complete: !!S.live && !gaps.length && gone === all,
        problem: gaps.some(g => g.over),
        burns: store.burns.size,
        transactions: store.seen.size,
        wallets: v.lists.wallet.length,
        programs: v.lists.program.length,
        totals: Object.fromEntries(Object.entries(v.total).map(([k, n]) => [k, amountOf(n)])),
        counts: v.count,
      };
    },
    list(kind = 'wallet', { offset = 0, limit = 50, q = '' } = {}) {
      const v = now();
      if (kind === 'unattributed')
        return {
          total: v.loose.length,
          rows: newest(v.loose)
            .slice(offset, offset + limit)
            .map(burnOut),
        };
      const l = v.lists[kind] || [],
        s = q.trim().toLowerCase(),
        hit = s ? l.filter(r => r.address.toLowerCase().includes(s) || store.names[r.address]?.name.toLowerCase().includes(s)) : l;
      return { total: hit.length, top: l.length ? amountOf(l[0].sum) : '0', rows: hit.slice(offset, offset + limit).map(row) };
    },
    wallet(address, { offset = 0, limit = 50 } = {}) {
      const v = now(),
        q = v.sums.get(address);
      if (!q) return null;
      return {
        ...row(q),
        kind: q.kind,
        of: v.lists[q.kind].length,
        list: newest(q.burns)
          .slice(offset, offset + limit)
          .map(burnOut),
      };
    },
    /* the newest burns with a certain owner, for the list at the side */
    latest: (limit = 12) =>
      newest([...store.burns.values()].filter(b => b.owner))
        .slice(0, limit)
        .map(b => ({ ...burnOut(b), name: store.names[b.owner]?.name || null, kind: kindOf(store, b.owner) })),
    has: address => now().sums.has(address),
  };
}
