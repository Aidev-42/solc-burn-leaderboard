import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/server.js';
import { createRpc } from '../src/rpc.js';
import { MINT } from '../src/config.js';
import { fakeNode, burn, transaction, person, programAddress, SYSTEM } from './fake-node.js';
const SWIG = 'swigypWHEksbC64pWKwah1WTeh9JXwx8H1rJHLdbQMB';
async function setup(t, more = {}) {
  const node = await fakeNode(),
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'burn-')),
    folder = path.join(dir, 'candidates');
  fs.mkdirSync(folder);
  const make = (c = {}) =>
    createApp(
      { rpc: node.url, perSecond: 1000, poll: 5000, domain: 'test', data: path.join(dir, 'data'), ...more, ...c },
      { rpc: createRpc({ url: node.url, perSecond: 5000, tries: 2, wait: 1 }), log: () => {}, folder },
    );
  t.after(() => (node.close(), fs.rmSync(dir, { recursive: true })));
  return { node, dir, folder, make };
}
const by = (p, slot, amount, more = {}) => {
  const acc = programAddress();
  return transaction({ slot, holders: [[acc, p.address || p, p.address || p]], ixs: [burn(acc, p.address || p, amount)], ...more });
};
const noise = slot => transaction({ slot, holders: [[programAddress(), person().address, null]], ixs: [] });

test('no burn at all: the list is empty, complete, and no transaction had to be read', async t => {
  const { node, make } = await setup(t),
    a = make();
  for (let i = 0; i < 30; i++) node.put(noise(484001000 + i));
  await a.sync.round();
  node.slot += 500;
  await a.sync.round();
  const s = a.status();
  assert.deepEqual([s.burns, s.complete, s.available, s.gone, s.to.slot], [0, true, true, '0', node.slot]);
  assert.equal(node.asked.getTransaction, 1, 'only the first transaction, which made the supply');
});
test('new burns are found when the supply falls, once, and the list stays complete', async t => {
  const { node, make } = await setup(t),
    a = make(),
    p = person(),
    q = person();
  await a.sync.round();
  for (let i = 0; i < 25; i++) node.put(noise(484002100 + i));
  node.put(by(p, 484002110, 3_000_000));
  node.put(by(q, 484002120, 5_000_001));
  node.put(by(p, 484002121, 9_000_000, { err: { InstructionError: [0, 'Custom'] } }));
  await a.sync.round();
  await a.sync.round();
  let s = a.status();
  assert.deepEqual([s.burns, s.wallets, s.gone, s.located, s.complete], [2, 2, '8.000001', '8.000001', true]);
  assert.deepEqual(
    a.board.list('wallet').rows.map(r => [r.place, r.address, r.total]),
    [
      [1, q.address, '5.000001'],
      [2, p.address, '3'],
    ],
  );
  // the same files again: nothing doubles, and it goes on where it stopped
  const b = make();
  await b.sync.round();
  assert.deepEqual([b.status().burns, b.status().complete], [2, true]);
  node.put(by(p, node.slot + 50, 4_000_000));
  await b.sync.round();
  assert.equal(b.board.wallet(p.address).total, '7');
  assert.equal(b.board.wallet(p.address).place, 1);
});
test('old burns: what is missing is said, a file with signatures closes the gap', async t => {
  const { node, make, folder } = await setup(t),
    p = person(),
    old = node.put(by(p, 484001500, 2_500_000)),
    dust = node.put(by(p, 484001600, 1)),
    a = make();
  await a.sync.round();
  let s = a.status();
  assert.deepEqual([s.complete, s.missing, s.burns], [false, '2.500001', 0]);
  fs.writeFileSync(path.join(folder, 'x.csv'), `sig\n${old.transaction.signatures[0]},a\n${node.txs[0].transaction.signatures[0]}\n`);
  await a.sync.round();
  s = a.status();
  assert.deepEqual([s.complete, s.missing, s.burns], [false, '0.000001', 1]);
  fs.appendFileSync(path.join(folder, 'x.csv'), dust.transaction.signatures[0]);
  await a.sync.round();
  s = a.status();
  assert.deepEqual([s.complete, s.missing, s.burns, s.wallets], [true, '0', 2, 1]);
});
test('HISTORY=on walks back by itself, page by page, and stops when everything is explained', async t => {
  const { node, make } = await setup(t, { history: true }),
    p = person();
  node.page = 7;
  for (let i = 0; i < 60; i++) node.put(noise(484000600 + i));
  node.put(by(p, 484000640, 42));
  const a = make();
  await a.sync.round();
  assert.deepEqual([a.status().complete, a.status().burns], [true, 1]);
  assert.ok(node.asked.getTransaction < 45, 'it did not read what lies before the last missing burn');
});
test('a node that is late: nothing is skipped', async t => {
  const { node, make } = await setup(t),
    a = make(),
    p = person();
  await a.sync.round();
  const x = node.put(by(p, 484002300, 10)),
    sig = x.transaction.signatures[0];
  node.hide.add(sig);
  await a.sync.round();
  assert.deepEqual([a.status().complete, a.status().missing], [false, '0.00001']);
  node.hide.clear();
  await a.sync.round();
  assert.equal(a.status().complete, true);
});
test('the provider is gone: Data unavailable, and what was checked stays', async t => {
  const { node, make } = await setup(t),
    a = make();
  node.down = true;
  await a.sync.round();
  assert.deepEqual([a.status().available, a.status().started, a.board.list().rows.length], [false, false, 0]);
  node.down = false;
  await a.sync.round();
  node.put(by(person(), 484002300, 10));
  await a.sync.round();
  node.down = true;
  await a.sync.round();
  const s = a.status();
  assert.deepEqual([s.available, s.burns], [false, 1]);
  assert.ok(s.checked && /503/.test(s.error) && !s.error.includes('/?'));
});
test('pools are no wallets, smart wallets are, and an unclear owner has no place', async t => {
  const { node, make } = await setup(t),
    pool = programAddress(),
    vault = programAddress(),
    swig = programAddress(),
    gone = programAddress(),
    p = person(),
    a = make();
  Object.assign(node.owners, { [pool]: programAddress(), [vault]: SYSTEM, [swig]: SWIG });
  await a.sync.round();
  for (const [i, w] of [pool, vault, swig, gone, p].entries()) node.put(by(w, 484002300 + i, 100 - i));
  node.put(transaction({ slot: 484002310, holders: [], ixs: [burn(programAddress(), p.address, 1000)] }));
  await a.sync.round();
  assert.deepEqual(
    a.board.list('wallet').rows.map(r => r.address),
    [vault, swig, p.address],
  );
  assert.deepEqual(
    a.board.list('program').rows.map(r => r.address),
    [pool, gone],
  );
  assert.equal(a.board.list('unattributed').rows[0].amount, '0.001');
  assert.equal(a.status().complete, true, 'and still every burn is accounted for');
});
test('same total: who was there first is ahead', async t => {
  const { node, make } = await setup(t),
    a = make(),
    [p, q, r] = [person(), person(), person()];
  await a.sync.round();
  node.put(by(p, 484002310, 50));
  node.put(by(q, 484002305, 50));
  node.put(by(r, 484002301, 20));
  node.put(by(r, 484002320, 30));
  await a.sync.round();
  assert.deepEqual(
    a.board.list().rows.map(x => x.address),
    [q, p, r].map(x => x.address),
  );
});
test('somebody can make SOLC again: the supply proves nothing, so nothing is called complete', async t => {
  const { node, make } = await setup(t),
    a = make();
  node.authority = person().address;
  await a.sync.round();
  assert.equal(a.status().available, false);
  assert.match(a.status().error, /authority/);
});
test('newer transaction versions are read, also ones nobody knows yet', async t => {
  const { node, make } = await setup(t),
    a = make(),
    p = person();
  await a.sync.round();
  for (const [i, version] of ['legacy', 0, 1, 2].entries()) node.put({ ...by(p, 484002300 + i, 10), version });
  await a.sync.round();
  assert.deepEqual([a.status().available, a.status().burns, a.status().complete], [true, 4, true]);
});
test('one transaction that cannot be read does not stop the others, and is not hidden', async t => {
  const { node, make } = await setup(t),
    a = make(),
    [x, y, z] = [by(person(), 484002300, 10), by(person(), 484002301, 20), by(person(), 484002302, 30)];
  await a.sync.round();
  for (const q of [x, y, z]) node.put(q);
  node.broken = new Set([y.transaction.signatures[0]]);
  await a.sync.round();
  assert.deepEqual([a.status().available, a.status().burns, a.status().missing, a.status().complete], [true, 2, '0.00002', false]);
});
