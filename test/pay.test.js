// Checks Chit's encoding against the live ChitPay contract with eth_call. Nothing is sent.
import assert from 'node:assert/strict';
import { keccak_256 } from '@noble/hashes/sha3.js';
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js';
import { execFileSync } from 'node:child_process';
globalThis.fetch = async (u, o) => { const b = execFileSync('curl', ['-sS', '-m', '20', u, ...(o?.body ? ['-H', 'content-type: application/json', '--data-raw', o.body] : [])]).toString(); return { ok: true, status: 200, json: async () => JSON.parse(b) }; };
const L = await import('../src/lib.js');
const from = '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed', to = '0xfB6916095ca1df60bB79Ce92cE3Ea74c37c5d359';
const mk = (people) => L.decodeRequest(L.encodeRequest({ to, wei: 10n ** 16n, at: 1798142000, note: 'x', people }));
const run = (t, paid) => L.rpc('eth_call', [{ from, to: t.to, data: t.data, value: '0x' + t.value.toString(16) }, 'latest', { [from]: { balance: '0xde0b6b3a7640000' }, ...paid }]);
const slot = (key) => '0x' + bytesToHex(keccak_256(hexToBytes(key.slice(2) + '0'.repeat(64))));
const mark = (r, i) => ({ [L.PAY]: { stateDiff: { [slot(L.payKey(r, i))]: '0x' + from.slice(2).toLowerCase().padStart(64, '0') } } });
const one = mk(1), three = mk(3);
assert.equal(await run(L.payTx(one, 0)), '0x');
// With our key marked as paid, the live contract must refuse: proves both sides compute the same key.
await assert.rejects(run(L.payTx(one, 0), mark(one, 0)));
assert.equal(await run(L.payTx(three, 1), mark(three, 0)), '0x');
await assert.rejects(run({ ...L.payTx(one, 0), value: 0n }));
assert.equal(await L.freeShare(one), 0);
assert.equal(await L.freeShare(three), 0);
assert.equal(new Set([0, 1, 2].map((i) => L.requestId(three, i))).size, 3);
console.log('ok');
