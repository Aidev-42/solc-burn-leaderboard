const A = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
export function decode(s) {
  let n = 0n;
  for (const c of s) {
    const i = A.indexOf(c);
    if (i < 0) throw new Error('not base58');
    n = n * 58n + BigInt(i);
  }
  const out = [];
  for (; n; n >>= 8n) out.unshift(Number(n & 255n));
  for (const c of s) {
    if (c !== '1') break;
    out.unshift(0);
  }
  return Uint8Array.from(out);
}
export function encode(b) {
  let n = 0n,
    s = '';
  for (const x of b) n = (n << 8n) | BigInt(x);
  for (; n; n /= 58n) s = A[Number(n % 58n)] + s;
  for (const x of b) {
    if (x) break;
    s = '1' + s;
  }
  return s;
}
const is = (s, n) => {
  try {
    return typeof s === 'string' && s.length < 100 && decode(s).length === n;
  } catch {
    return false;
  }
};
export const isAddress = s => is(s, 32);
export const isSignature = s => is(s, 64);
/* every transaction signature in a text, whatever else is in it (a CSV, a list, a page) */
export const signaturesIn = text => [...new Set(text.match(/[1-9A-HJ-NP-Za-km-z]{64,90}/g) || [])].filter(isSignature);

/* An address with a private key is a point on the Ed25519 curve. Addresses that belong to programs never are. */
const P = 2n ** 255n - 19n,
  mod = a => ((a % P) + P) % P,
  pow = (b, e) => {
    let r = 1n;
    for (b = mod(b); e; e >>= 1n, b = mod(b * b)) if (e & 1n) r = mod(r * b);
    return r;
  },
  D = mod(-121665n * pow(121666n, P - 2n));
export function onCurve(address) {
  const b = decode(address);
  let y = 0n;
  for (let i = 31; i >= 0; i--) y = (y << 8n) | BigInt(i === 31 ? b[i] & 127 : b[i]);
  if (y >= P) return false;
  const y2 = mod(y * y),
    x2 = mod((y2 - 1n) * pow(D * y2 + 1n, P - 2n));
  return x2 === 0n || pow(x2, (P - 1n) / 2n) === 1n;
}
