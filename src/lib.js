import { keccak_256 } from '@noble/hashes/sha3.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';

export const CHAIN = {
  id: 19480, hex: '0x4c18', name: 'QMS Testnet', symbol: 'QMS',
  rpc: 'https://rpc.testnet.qms.finance',
  explorer: 'https://testnet.qmsscan.io',
  faucet: 'https://faucet.testnet.qms.finance',
};
export const NOTE_MAX = 80;
const MAX_WEI = 10n ** 27n; // one billion coins; anything above is a typo

export function checksum(addr) {
  const a = addr.toLowerCase().slice(2);
  const h = bytesToHex(keccak_256(utf8ToBytes(a)));
  return '0x' + [...a].map((c, i) => (parseInt(h[i], 16) > 7 ? c.toUpperCase() : c)).join('');
}
// Returns the checksummed address, or null. Mixed-case input must carry a valid checksum.
export function parseAddress(s) {
  s = String(s ?? '').trim();
  if (!/^0x[0-9a-fA-F]{40}$/.test(s) || /^0x0{40}$/.test(s)) return null;
  const body = s.slice(2), c = checksum(s);
  const mixed = body !== body.toLowerCase() && body !== body.toUpperCase();
  return mixed && c !== s ? null : c;
}
// Decimal string to wei (BigInt), or null.
export function parseAmount(s) {
  s = String(s ?? '').trim().replace(',', '.');
  if (!/^(\d+\.?\d*|\.\d+)$/.test(s)) return null;
  const [i, f = ''] = s.split('.');
  if (f.length > 18) return null;
  const wei = BigInt(i || '0') * 10n ** 18n + BigInt(f.padEnd(18, '0'));
  return wei > 0n && wei <= MAX_WEI ? wei : null;
}
export function formatWei(wei) {
  const s = BigInt(wei).toString().padStart(19, '0');
  const f = s.slice(-18).replace(/0+$/, '');
  return s.slice(0, -18) + (f ? '.' + f : '');
}
const b64 = (s) => btoa(String.fromCharCode(...new TextEncoder().encode(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = (s) => new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)));
const cleanNote = (n) => String(n ?? '').replace(/[\p{Cc}\p{Cf}]/gu, ' ').trim().slice(0, NOTE_MAX);

// A request is [version, address, amount, unix seconds, note]
export const encodeRequest = (r) => b64(JSON.stringify([1, r.to, formatWei(r.wei), r.at, cleanNote(r.note)]));
export function decodeRequest(code) {
  try {
    if (code.length > 700) return null;
    const [v, a, amt, at, note] = JSON.parse(unb64(code));
    const to = parseAddress(a), wei = parseAmount(amt);
    if (v !== 1 || !to || wei === null || !Number.isSafeInteger(at) || at < 1.7e9 || at > 1e10) return null;
    return { to, wei, at, note: cleanNote(note), code };
  } catch { return null; }
}
export const serial = (code) => bytesToHex(keccak_256(utf8ToBytes(code))).slice(0, 6).toUpperCase();

export async function rpc(method, params = []) {
  const r = await fetch(CHAIN.rpc, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
  const j = await r.json();
  if (j.error) throw new Error(j.error.message || 'The network returned an error');
  return j.result;
}

// Reads a transaction from the chain itself and says whether it settles the request.
export async function checkTx(req, hash) {
  const [tx, rc] = await Promise.all([rpc('eth_getTransactionByHash', [hash]), rpc('eth_getTransactionReceipt', [hash])]);
  if (!tx && !rc) return { state: 'unknown' };
  if (!rc) return { state: 'pending' };
  if (rc.status !== '0x1') return { state: 'failed' };
  const block = await rpc('eth_getBlockByNumber', [rc.blockNumber, false]);
  const time = parseInt(block.timestamp, 16);
  const right = tx.to && tx.to.toLowerCase() === req.to.toLowerCase() && BigInt(tx.value) === req.wei && time >= req.at - 60;
  return right ? { state: 'paid', hash, from: checksum(tx.from), time, block: parseInt(rc.blockNumber, 16) } : { state: 'mismatch' };
}
// Uses the explorer's index to find a payment, then checkTx confirms it against the chain.
export async function findPayment(req, skip = new Set()) {
  let q = 'filter=to';
  for (let page = 0; page < 5; page++) {
    const r = await fetch(`${CHAIN.explorer}/api/v2/addresses/${req.to}/transactions?${q}`);
    if (r.status === 404) return null;
    if (!r.ok) throw new Error('The explorer did not answer');
    const j = await r.json();
    for (const t of j.items ?? []) {
      if (t.timestamp && Date.parse(t.timestamp) / 1000 < req.at - 60) return null;
      if (t.value === req.wei.toString() && t.status === 'ok' && !skip.has(t.hash)) {
        const c = await checkTx(req, t.hash);
        if (c.state === 'paid') return c;
      }
    }
    if (!j.next_page_params) return null;
    q = 'filter=to&' + new URLSearchParams(j.next_page_params);
  }
  return null;
}
