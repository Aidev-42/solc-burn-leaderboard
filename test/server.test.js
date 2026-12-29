import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { sign } from 'node:crypto';
import { createApp } from '../src/server.js';
import { createRpc } from '../src/rpc.js';
import { LIFE, nameProblem } from '../src/names.js';
import { fakeNode, burn, transaction, person, programAddress } from './fake-node.js';
async function setup(t) {
  const node = await fakeNode(),
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'burn-')),
    clock = { t: Date.now() },
    p = person(),
    q = person(),
    app = createApp(
      { rpc: node.url + '?api-key=SECRET', perSecond: 1000, poll: 5000, domain: 'burns.example', data: dir },
      {
        rpc: createRpc({ url: node.url + '?api-key=SECRET', perSecond: 5000, tries: 1 }),
        log: () => {},
        folder: dir + '/none',
        now: () => clock.t,
      },
    );
  await app.sync.round();
  for (const [i, w] of [p, q].entries()) {
    const acc = programAddress();
    node.put(transaction({ slot: 484002300 + i, holders: [[acc, w.address, w.address]], ixs: [burn(acc, w.address, 1000 + i)] }));
  }
  await app.sync.round();
  await new Promise(r => app.server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${app.server.address().port}`;
  t.after(() => (app.stop(), node.close(), fs.rmSync(dir, { recursive: true })));
  const post = async (u, b) => {
    const r = await fetch(base + u, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) });
    return [r.status, await r.json()];
  };
  return { node, app, base, post, p, q, clock, dir };
}
const signed = (who, text) => sign(null, Buffer.from(text), who.key).toString('base64');

test('reading is open, and the key of the provider never leaves the server', async t => {
  const { base, p, node, app } = await setup(t);
  const b = await (await fetch(base + '/api/board')).text();
  assert.equal(JSON.parse(b).rows.length, 2);
  assert.deepEqual(
    (await (await fetch(base + '/api/latest')).json()).rows.map(r => r.slot),
    [484002301, 484002300],
    'the newest first',
  );
  node.down = true;
  await app.sync.round();
  for (const u of ['/api/latest', '/fire.js', '/api/board', '/api/status', '/', '/app.js', `/api/wallet/${p.address}`]) {
    const r = await fetch(base + u),
      x = await r.text();
    assert.equal(r.status, 200, u);
    assert.ok(!x.includes('SECRET'), u);
    assert.match(r.headers.get('content-security-policy'), /script-src 'self'/);
  }
  for (const [u, c] of [
    ['/api/wallet/nope', 400],
    [`/api/wallet/${person().address}`, 404],
    ['/../package.json', 404],
    ['/.env', 404],
    ['/constructor', 404],
    ['/api/board?kind=__proto__', 400],
  ])
    assert.equal((await fetch(base + u)).status, c, u);
});
test('a name needs the signature of the address', async t => {
  const { post, p, q, base, dir } = await setup(t);
  const [c, r] = await post('/api/name/ask', { wallet: p.address, name: '  Ash  ' });
  assert.equal(c, 200);
  for (const x of ['burns.example', p.address, 'Public name: Ash\n', r.nonce, 'Expires: ', 'not a transaction'])
    assert.ok(r.message.includes(x), x);
  assert.deepEqual(await post('/api/name/confirm', { wallet: p.address, nonce: r.nonce, signature: signed(p, r.message) }), [
    200,
    { wallet: p.address, name: 'Ash' },
  ]);
  assert.equal(
    (await post('/api/name/confirm', { wallet: p.address, nonce: r.nonce, signature: signed(p, r.message) }))[0],
    400,
    'only once',
  );
  const row = (await (await fetch(base + '/api/board?q=ash')).json()).rows;
  assert.deepEqual([row.length, row[0].name], [1, 'Ash']);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'names.json')))[p.address].name, 'Ash');
  assert.equal((await post('/api/name/ask', { wallet: q.address, name: 'ASH' }))[0], 409, 'a name belongs to one address');
  const [, d] = await post('/api/name/ask', { wallet: p.address, name: '' });
  assert.match(d.message, /remove it/);
  await post('/api/name/confirm', { wallet: p.address, nonce: d.nonce, signature: signed(p, d.message) });
  assert.equal((await (await fetch(base + '/api/wallet/' + p.address)).json()).name, null);
});
test('a wrong signature, a changed text, an old request and another address are refused', async t => {
  const { post, p, q, clock } = await setup(t),
    ask = async () => (await post('/api/name/ask', { wallet: p.address, name: 'Ember' }))[1];
  let r = await ask();
  assert.equal((await post('/api/name/confirm', { wallet: p.address, nonce: r.nonce, signature: signed(q, r.message) }))[0], 401);
  assert.equal(
    (await post('/api/name/confirm', { wallet: p.address, nonce: r.nonce, signature: signed(p, r.message) }))[0],
    400,
    'a failed try uses the nonce up',
  );
  r = await ask();
  assert.equal(
    (await post('/api/name/confirm', { wallet: p.address, nonce: r.nonce, signature: signed(p, r.message.replace('Ember', 'Other')) }))[0],
    401,
  );
  r = await ask();
  assert.equal((await post('/api/name/confirm', { wallet: q.address, nonce: r.nonce, signature: signed(q, r.message) }))[0], 400);
  r = await ask();
  clock.t += LIFE;
  assert.equal((await post('/api/name/confirm', { wallet: p.address, nonce: r.nonce, signature: signed(p, r.message) }))[0], 400);
  assert.equal((await post('/api/name/ask', { wallet: person().address, name: 'Nobody' }))[0], 404, 'an address without a burn');
  assert.equal((await post('/api/name/confirm', {}))[0], 400);
  assert.equal((await post('/api/name/confirm', { wallet: p.address, nonce: { a: 1 }, signature: [] }))[0], 400);
});
test('names', () => {
  for (const n of ['Ash', 'f ran k', 'a_b-c.d', '42', '']) assert.equal(nameProblem(n), null, n);
  for (const n of ['a', 'x'.repeat(25), '<b>x</b>', 'a  b', ' x', 'Аsh', 'Unattributed', 'a\nb', 'x​y']) assert.ok(nameProblem(n), n);
});
test('too many name requests are stopped', async t => {
  const { post, p } = await setup(t);
  let last;
  for (let i = 0; i < 31; i++) [last] = await post('/api/name/ask', { wallet: p.address, name: 'Ash' });
  assert.equal(last, 429);
});
