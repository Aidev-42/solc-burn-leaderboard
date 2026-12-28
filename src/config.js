// Everything that can be set from outside, in one place.
const env = process.env;
export const MINT = '9Dhqtqn6CbMobNBcEZVDD6MUNJjsxdx4RNrtKWAUSoLC';
export const TOKEN_2022 = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';
export const DECIMALS = 6;
/* the transaction that made all the SOLC there ever was. The server reads the amount from it, it is not taken for granted */
export const START_SIGNATURE = '3g29ZVwAkxNUHNg4vVfT5eB5wZ39idVquQJwDjeDEqj3Xfsj9JTCUKCRmqLHsPCmxaSk4dz6yFT7xPrm4Vobz9Rp';
export const config = (e = env) => ({
  rpc: e.RPC_URL || 'https://api.mainnet-beta.solana.com',
  perSecond: Math.max(0.2, Number(e.RPC_PER_SECOND) || 3),
  poll: Math.max(5, Number(e.POLL_SECONDS) || 30) * 1000,
  history: e.HISTORY === 'on',
  port: Number(e.PORT) || 8787,
  domain: e.DOMAIN || `localhost:${Number(e.PORT) || 8787}`,
  proxy: e.TRUST_PROXY === '1',
  data: e.DATA_DIR || 'data',
});
/* the provider's name without its key */
export const hostOf = url => {
  try {
    return new URL(url).host;
  } catch {
    return 'unknown';
  }
};
