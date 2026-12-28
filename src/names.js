// A public name for an address. The owner signs a plain message, and only a message: nothing here can move a token.
import { createPublicKey, randomBytes, verify } from 'node:crypto';
import { decode, isAddress } from './base58.js';
export const LIFE = 5 * 60_000;
const RESERVED = /^(unattributed|official|admin|solana ?classic|solc|data unavailable)$/i;
export function nameProblem(name) {
  if (name === '') return null; // takes the name away
  if (name.length < 2 || name.length > 24) return 'A name has 2 to 24 characters.';
  if (!/^[A-Za-z0-9](?:[A-Za-z0-9 ._-]*[A-Za-z0-9])?$/.test(name) || /\s\s/.test(name))
    return 'Use letters, numbers, spaces, dots, dashes and underscores.';
  if (RESERVED.test(name)) return 'This name is reserved.';
  return null;
}
/* what people read in their wallet before they sign */
export const messageFor = ({ domain, wallet, name, nonce, issued, expires }) =>
  [
    `${domain} asks you to confirm a public name.`,
    '',
    `Wallet: ${wallet}`,
    name ? `Public name: ${name}` : 'Public name: none (remove it)',
    '',
    'This is a message, not a transaction. It moves nothing, burns nothing and costs nothing.',
    '',
    `Nonce: ${nonce}`,
    `Issued: ${new Date(issued).toISOString()}`,
    `Expires: ${new Date(expires).toISOString()}`,
  ].join('\n');
const HEAD = Buffer.from('302a300506032b6570032100', 'hex');
export function signedBy(wallet, message, signature) {
  try {
    const key = createPublicKey({ key: Buffer.concat([HEAD, decode(wallet)]), format: 'der', type: 'spki' });
    return signature.length === 64 && verify(null, Buffer.from(message, 'utf8'), key, signature);
  } catch {
    return false;
  }
}
export function createNames({ store, board, domain, now = Date.now }) {
  const open = new Map();
  const fail = (code, error) => ({ code, body: { error } });
  return {
    ask({ wallet, name }) {
      if (!isAddress(wallet)) return fail(400, 'This is not a Solana address.');
      name = typeof name === 'string' ? name.trim() : '';
      const p = nameProblem(name);
      if (p) return fail(400, p);
      if (!board.has(wallet)) return fail(404, 'This address has no burn on this list yet.');
      if (name && Object.entries(store.names).some(([w, q]) => w !== wallet && q.name.toLowerCase() === name.toLowerCase()))
        return fail(409, 'Another address already has this name.');
      for (const [k, v] of open) if (v.expires <= now()) open.delete(k);
      if (open.size > 5000) return fail(503, 'Too many open requests. Try again in a few minutes.');
      const q = { domain, wallet, name, nonce: randomBytes(16).toString('hex'), issued: now(), expires: now() + LIFE };
      const message = messageFor(q);
      open.set(q.nonce, { ...q, message });
      return { code: 200, body: { nonce: q.nonce, message, expires: q.expires } };
    },
    confirm({ wallet, nonce, signature }) {
      const q = typeof nonce === 'string' ? open.get(nonce) : null;
      if (!q || q.wallet !== wallet) return fail(400, 'This request is not known or was used already. Start again.');
      open.delete(nonce); // once, whatever comes out of it
      if (q.expires <= now()) return fail(400, 'This request is too old. Start again.');
      if (typeof signature !== 'string' || signature.length > 200 || !signedBy(wallet, q.message, Buffer.from(signature, 'base64')))
        return fail(401, 'The signature does not belong to this address.');
      if (q.name && Object.entries(store.names).some(([w, v]) => w !== wallet && v.name.toLowerCase() === q.name.toLowerCase()))
        return fail(409, 'Another address already has this name.');
      if (q.name) store.names[wallet] = { name: q.name, time: now() };
      else delete store.names[wallet];
      store.saveNames();
      return { code: 200, body: { wallet, name: q.name || null } };
    },
  };
}
