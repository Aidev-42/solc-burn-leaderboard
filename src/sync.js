// Keeps the list complete, and knows when it is.
//
// Nobody can make new SOLC: the mint authority is gone. So the supply can only fall, and only by a burn.
//   - Supply unchanged between two looks: there was no burn in between. That is proof, no transaction has to be read.
//   - Supply fell: the transactions of that stretch are read until the burns found add up to exactly that amount.
//   - Before the first look: what is missing from the 1,000,000,000 at the start is what the old burns must add up to.
// Every stretch that is not explained yet is a "gap". A gap is closed when nothing is missing any more.
import fs from 'node:fs';
import path from 'node:path';
import { readTransaction } from './parse.js';
import { onCurve, signaturesIn } from './base58.js';
import { MINT, TOKEN_2022, DECIMALS, START_SIGNATURE } from './config.js';

const SYSTEM = '11111111111111111111111111111111',
  /* programs whose accounts are the wallets of people */
  SMART = new Set(['swigypWHEksbC64pWKwah1WTeh9JXwx8H1rJHLdbQMB']);

export function createSync({ rpc, store, history = false, folder = 'candidates', log = () => {}, now = Date.now }) {
  const S = store.state,
    status = { ok: false, error: null, tried: 0, waiting: 0, odd: 0 };
  S.gaps ??= [];
  S.kinds ??= {};
  S.none ??= [];
  for (const g of S.gaps) if (g.stuck && !g.over) Object.assign(g, { stuck: false, rounds: 0, cursor: null }); // a new start, a new try
  const skip = new Set(S.none), // offered signatures that are no burn of SOLC
    absent = new Set(); // signatures the node did not know. Tried again after a restart

  const found = g => {
      let n = 0n;
      for (const b of store.burns.values()) if (b.slot > g.from && b.slot <= g.to) n += b.amount;
      return n;
    },
    missing = g => BigInt(g.before) - BigInt(g.after) - found(g);

  async function take(sig) {
    if (store.seen.has(sig)) return 'known';
    let tx, burns;
    try {
      tx = await rpc.transaction(sig);
      if (!tx) return 'absent';
      ({ burns } = readTransaction(tx, MINT));
    } catch (e) {
      // no connection stops the round. One transaction that cannot be read does not: its SOLC shows up as missing
      if (e.name !== 'TypeError' && !e.answered) throw e;
      log(`Not readable: ${sig}: ${e.message}`);
      return 'absent';
    }
    if (!burns.length) return 'none';
    store.add(sig, tx.slot, burns);
    return 'burn';
  }

  async function start() {
    if (S.start) return;
    const tx = await rpc.transaction(START_SIGNATURE);
    if (!tx) throw new Error('the node does not have the transaction that created SOLC');
    const { minted } = readTransaction(tx, MINT);
    if (!minted) throw new Error('the first transaction does not create SOLC');
    S.start = { sig: START_SIGNATURE, slot: tx.slot, time: tx.blockTime ? tx.blockTime * 1000 : null, supply: String(minted) };
    log(`Start: ${minted / 10n ** BigInt(DECIMALS)} SOLC in slot ${tx.slot}`);
  }

  /* one look at the supply */
  async function look() {
    await start();
    const m = await rpc.mint(MINT);
    if (m.program !== TOKEN_2022 || m.decimals !== DECIMALS) throw new Error('the mint is not the one this site was made for');
    if (m.authority) throw new Error('the mint has an authority again, so the supply proves nothing');
    const supply = String(m.supply);
    if (!S.live) {
      S.gaps.push({ kind: 'history', from: S.start.slot - 1, to: m.slot, before: S.start.supply, after: supply, cursor: null, read: 0 });
      S.first = { slot: m.slot, time: now() };
    } else if (m.slot <= S.live.slot)
      return; // this node is behind the last one that answered
    else if (supply !== S.live.supply)
      S.gaps.push({ kind: 'live', from: S.live.slot, to: m.slot, before: S.live.supply, after: supply, cursor: null, read: 0 });
    S.live = { slot: m.slot, time: now(), supply };
  }

  /* reads one gap from its new end to its old end. Stops when it is explained, or when the time is up */
  async function walk(g, until) {
    while (missing(g) !== 0n) {
      if (now() >= until) return;
      const page = await rpc.signatures(MINT, g.cursor);
      const todo = page.filter(q => q.slot > g.from && q.slot <= g.to && !q.err);
      for (let i = 0; i < todo.length && missing(g) !== 0n; i += 10) {
        const got = await Promise.all(todo.slice(i, i + 10).map(q => take(q.signature)));
        g.read += got.length;
        if (got.includes('absent')) g.absent = (g.absent || 0) + got.filter(q => q === 'absent').length;
        g.cursor = todo[Math.min(i + 9, todo.length - 1)].signature;
        if (now() >= until && i + 10 < todo.length) return;
      }
      if (missing(g) === 0n) break;
      if (!page.length || page.at(-1).slot <= g.from) {
        // the end, and something is still missing: a node can be late, so it is read again, three times at most
        g.rounds = (g.rounds || 0) + 1;
        g.cursor = null;
        if (g.rounds >= 3) Object.assign(g, { stuck: true, at: now() });
        return;
      }
      g.cursor = page.at(-1).signature;
    }
  }
  function close() {
    for (const g of S.gaps) {
      if (g.done) continue;
      const m = missing(g);
      if (m === 0n) g.done = true;
      if (m < 0n) g.stuck = g.over = true; // more burned than the supply says: never hide that
    }
    S.gaps = S.gaps.filter(g => g.kind === 'history' || !g.done);
  }

  /* signatures from a file are only a hint where to look. Every one is read from the chain before it counts */
  function offered() {
    if (!fs.existsSync(folder)) return [];
    const all = new Set();
    for (const f of fs.readdirSync(folder).sort())
      if (/\.(txt|csv)$/i.test(f)) for (const s of signaturesIn(fs.readFileSync(path.join(folder, f), 'utf8'))) all.add(s);
    return [...all].filter(s => !store.seen.has(s) && !skip.has(s) && !absent.has(s));
  }
  async function hints(until) {
    const list = offered();
    status.waiting = list.length;
    for (let i = 0; i < list.length && now() < until; i += 10) {
      const part = list.slice(i, i + 10),
        got = await Promise.all(part.map(take));
      got.forEach((q, k) => (q === 'none' ? (skip.add(part[k]), S.none.push(part[k])) : q === 'absent' && absent.add(part[k])));
      status.waiting = Math.max(0, list.length - i - 10);
      people();
    }
    status.odd = absent.size;
  }

  /* wallet of a person, or account of a program (a pool, for example)? An address with a private key needs no question */
  function people() {
    const open = new Set();
    let n = 0;
    for (const b of store.burns.values())
      if (b.owner && !S.kinds[b.owner]) {
        if (onCurve(b.owner)) {
          S.kinds[b.owner] = 'wallet';
          n++;
        } else open.add(b.owner);
      }
    if (n) store.touch();
    return open;
  }
  async function kinds() {
    const list = [...people()].slice(0, 100);
    if (!list.length) return;
    (await rpc.owners(list)).forEach((o, i) => (S.kinds[list[i]] = o === SYSTEM || SMART.has(o) ? 'wallet' : `program:${o || 'closed'}`));
    store.touch();
  }

  /* one round: look, explain, and use the rest of the time for old transactions */
  async function round(until = now() + 25_000) {
    status.tried = now();
    try {
      await look();
      status.lastOk = S.checked = now();
      status.ok = true;
      status.error = null;
      store.saveState();
      for (const g of S.gaps) if (g.stuck && !g.over && now() - g.at > 600_000) Object.assign(g, { stuck: false, rounds: 0 }); // ten minutes later, once more
      for (const g of S.gaps) if (g.kind === 'live' && !g.done && !g.stuck) await walk(g, until);
      await hints(until);
      close();
      const old = S.gaps.find(g => g.kind === 'history');
      if (history && old && !old.done && !old.stuck) await walk(old, until);
      await kinds();
    } catch (e) {
      status.ok = false;
      status.error = e.message;
      log('Data unavailable: ' + e.message);
    }
    close();
    store.touch();
    store.saveState();
    return status.ok;
  }
  return { round, status, missing, found, take, offered };
}
