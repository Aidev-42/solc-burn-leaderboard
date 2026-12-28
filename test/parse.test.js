import test from 'node:test';
import assert from 'node:assert/strict';
import { readTransaction } from '../src/parse.js';
import { encode, signaturesIn, isAddress, isSignature } from '../src/base58.js';
import { MINT, TOKEN_2022 } from '../src/config.js';
import { burn, transaction, person, programAddress, newSig } from './fake-node.js';
const A = person().address,
  B = person().address,
  C = person().address,
  ACC = programAddress(),
  ACC2 = programAddress(),
  read = tx => readTransaction(tx, MINT).burns,
  tok = (type, info) => ({ programId: TOKEN_2022, program: 'spl-token-2022', parsed: { type, info } });

test('Burn and BurnChecked count, with the owner of the token account', () => {
  const l = read(transaction({ slot: 10, holders: [[ACC, A, A]], ixs: [burn(ACC, A, 5_000_000), burn(ACC, A, 7, { checked: false })] }));
  assert.deepEqual(
    l.map(b => [b.amount, b.owner, b.type]),
    [
      [5_000_000n, A, 'burnChecked'],
      [7n, A, 'burn'],
    ],
  );
  assert.notEqual(l[0].id, l[1].id, 'two burns in one transaction are two entries');
});
test('a delegate signs and somebody else pays: the burn still belongs to the owner', () => {
  const [b] = read(transaction({ slot: 10, payer: C, holders: [[ACC, A, A]], ixs: [burn(ACC, B, 9)] }));
  assert.deepEqual([b.owner, b.by, b.payer], [A, B, C]);
});
test('burns inside other programs are found, in order', () => {
  const p = programAddress(),
    l = read(
      transaction({
        slot: 10,
        holders: [
          [ACC, A, A],
          [ACC2, B, B],
        ],
        ixs: [{ programId: p, accounts: [], data: '1' }, burn(ACC, A, 1)],
        inner: [{ index: 0, instructions: [burn(ACC, A, 2), burn(ACC2, B, 3)] }],
      }),
    );
  assert.deepEqual(
    l.map(b => [b.id.split(':')[1], Number(b.amount), b.owner, b.via]),
    [
      ['0.0', 2, A, p],
      ['0.1', 3, B, p],
      ['1', 1, A, null],
    ],
  );
});
test('failed transactions, other tokens, other programs and plain transfers do not count', () => {
  const other = person().address;
  assert.equal(
    read(transaction({ slot: 1, err: { InstructionError: [0, 'Custom'] }, holders: [[ACC, A, A]], ixs: [burn(ACC, A, 5)] })).length,
    0,
  );
  assert.equal(read(transaction({ slot: 1, holders: [[ACC, A, A, other]], ixs: [burn(ACC, A, 5, { mint: other })] })).length, 0);
  assert.equal(read(transaction({ slot: 1, holders: [[ACC, A, A]], ixs: [burn(ACC, A, 5, { program: programAddress() })] })).length, 0);
  assert.equal(
    read(
      transaction({
        slot: 1,
        holders: [[ACC, A, A]],
        ixs: [tok('transferChecked', { source: ACC, mint: MINT, destination: ACC2, authority: A, tokenAmount: { amount: '5' } })],
      }),
    ).length,
    0,
  );
  assert.equal(read(null).length, 0);
});
test('an account that changes hands inside the transaction: the owner at the moment of the burn counts', () => {
  const l = read(
    transaction({
      slot: 1,
      holders: [[ACC, A, B]],
      ixs: [
        burn(ACC, A, 1),
        tok('setAuthority', { account: ACC, authorityType: 'accountOwner', authority: A, newAuthority: B }),
        burn(ACC, B, 2),
      ],
    }),
  );
  assert.deepEqual(
    l.map(b => b.owner),
    [A, B],
  );
});
test('an account that is opened, burned from and closed in one transaction', () => {
  const [b] = read(
    transaction({
      slot: 1,
      payer: C,
      holders: [],
      ixs: [
        tok('initializeAccount3', { account: ACC, mint: MINT, owner: A }),
        burn(ACC, A, 4),
        tok('closeAccount', { account: ACC, destination: A, owner: A }),
      ],
    }),
  );
  assert.equal(b.owner, A);
});
test('without a certain owner the burn is Unattributed', () => {
  assert.equal(read(transaction({ slot: 1, holders: [], ixs: [burn(ACC, A, 4)] }))[0].owner, null, 'no balance and no opening seen');
  assert.equal(
    read(transaction({ slot: 1, holders: [[ACC, A, B]], ixs: [burn(ACC, A, 4)] }))[0].owner,
    null,
    'the owner at the end is another one',
  );
});
test('raw instructions are read too, also several in one', () => {
  const u64 = n => {
      const b = Buffer.alloc(8);
      b.writeBigUInt64LE(BigInt(n));
      return b;
    },
    one = Buffer.concat([Buffer.from([15]), u64(1234), Buffer.from([6])]),
    ix = { programId: TOKEN_2022, accounts: [ACC, MINT, A], data: encode(one) },
    batch = {
      programId: TOKEN_2022,
      accounts: [ACC, MINT, A, ACC2, MINT, B],
      data: encode(Buffer.concat([Buffer.from([255, 3, one.length]), one, Buffer.from([3, 9, 8]), u64(77)])),
    };
  const l = read(
    transaction({
      slot: 1,
      holders: [
        [ACC, A, A],
        [ACC2, B, B],
      ],
      ixs: [ix, batch],
    }),
  );
  assert.deepEqual(
    l.map(b => [Number(b.amount), b.owner]),
    [
      [1234, A],
      [1234, A],
      [77, B],
    ],
  );
  assert.equal(new Set(l.map(b => b.id)).size, 3);
});
test('signatures are taken out of a file', () => {
  const a = newSig(),
    b = newSig();
  assert.deepEqual(signaturesIn(`Signature,Time\n"${a}",1\nhttps://solscan.io/tx/${b}?x=1\n${a}\n${MINT}`), [a, b]);
  assert.ok(isSignature(a) && !isSignature(MINT) && isAddress(MINT) && !isAddress(a) && !isAddress('0OIl'));
});
