import { CHAIN } from './lib.js';
const found = new Map();
addEventListener('eip6963:announceProvider', (e) => { if (e.detail?.info?.uuid) found.set(e.detail.info.uuid, e.detail); });
dispatchEvent(new Event('eip6963:requestProvider'));

export function wallets() {
  const l = [...found.values()].map((d) => ({ name: d.info.name, provider: d.provider }));
  return l.length ? l : window.ethereum ? [{ name: 'Browser wallet', provider: window.ethereum }] : [];
}
export async function connect(p) {
  const [a] = await p.request({ method: 'eth_requestAccounts' });
  if (!a) throw new Error('The wallet did not share an account');
  return a;
}
export async function useChain(p) {
  const on = async () => parseInt(await p.request({ method: 'eth_chainId' }), 16) === CHAIN.id;
  if (await on()) return;
  try { await p.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: CHAIN.hex }] }); }
  catch (e) {
    if (e.code === 4001) throw e;
    await p.request({ method: 'wallet_addEthereumChain', params: [{ chainId: CHAIN.hex, chainName: CHAIN.name, rpcUrls: [CHAIN.rpc], blockExplorerUrls: [CHAIN.explorer], nativeCurrency: { name: CHAIN.symbol, symbol: CHAIN.symbol, decimals: 18 } }] });
  }
  // Never send unless the wallet confirms it is on the testnet.
  if (!(await on())) throw new Error('Your wallet is still on another network. Switch it to QMS Testnet and try again.');
}
export async function sendTx(p, from, { to, value, data }) {
  const tx = await p.request({ method: 'eth_sendTransaction', params: [{ from, to, value: '0x' + value.toString(16), ...(data && { data }), chainId: CHAIN.hex }] });
  if (!/^0x[0-9a-f]{64}$/i.test(tx)) throw new Error('The wallet did not return a transaction. Check its activity list before trying again.');
  return tx;
}
export const send = (p, from, req) => sendTx(p, from, { to: req.to, value: req.wei });
export function explain(e) {
  if (e?.code === 4001) return 'You cancelled in the wallet. Nothing was sent.';
  if (e?.code === -32002) return 'Your wallet already has a request open. Open the wallet to answer it.';
  if (/insufficient funds/i.test(e?.message ?? '')) return 'This account does not have enough tQMS for the amount and the network fee.';
  return e?.message || 'The wallet returned an error. Nothing was confirmed.';
}
