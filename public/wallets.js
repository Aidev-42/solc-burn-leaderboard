// Finds the wallets in this browser and asks one of them to sign a text. It has no code to make or send a transaction.
const found = new Map();
function register(...list) {
  for (const w of list)
    if (w?.features?.['standard:connect'] && w.features['solana:signMessage'])
      found.set(w.name, {
        name: w.name,
        async connect() {
          const r = await w.features['standard:connect'].connect(),
            a = (r?.accounts || w.accounts).find(q => q.chains.some(c => c.startsWith('solana:')));
          if (!a) throw new Error('This wallet has no Solana address.');
          return {
            address: a.address,
            sign: async bytes => (await w.features['solana:signMessage'].signMessage({ account: a, message: bytes }))[0].signature,
          };
        },
      });
  return () => {};
}
addEventListener('wallet-standard:register-wallet', e => {
  try {
    e.detail({ register });
  } catch {}
});
export function wallets() {
  dispatchEvent(new CustomEvent('wallet-standard:app-ready', { detail: Object.freeze({ register }) }));
  const old = window.phantom?.solana || window.solana;
  if (!found.size && old?.signMessage && old.connect)
    found.set('Wallet', {
      name: old.isPhantom ? 'Phantom' : 'Wallet in this browser',
      async connect() {
        const r = await old.connect();
        return {
          address: String(r?.publicKey || old.publicKey),
          sign: async bytes => {
            const s = await old.signMessage(bytes, 'utf8');
            return s.signature || s;
          },
        };
      },
    });
  return [...found.values()];
}
