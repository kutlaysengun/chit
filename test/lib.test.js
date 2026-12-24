import assert from 'node:assert/strict';
import * as L from '../src/lib.js';
const A = '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed'; // EIP-55 sample
assert.equal(L.parseAddress(A.toLowerCase()), A);
assert.equal(L.parseAddress(A.replace('5aA', '5AA')), null);
assert.equal(L.parseAddress('0x' + '0'.repeat(40)), null);
assert.equal(L.parseAmount('2,5'), 2500000000000000000n);
assert.equal(L.parseAmount('.000000000000000001'), 1n);
for (const x of ['', '0', '-1', '1e5', '1.2.3', '.', '0.0000000000000000001', '1,000.5']) assert.equal(L.parseAmount(x), null, x);
for (const x of ['1', '0.1', '1234.56789']) assert.equal(L.formatWei(L.parseAmount(x)), x);
const r = { to: A, wei: 15n * 10n ** 17n, at: 1798142000, note: 'Akşam yemeği 🍲 <b>x</b>' };
const d = L.decodeRequest(L.encodeRequest(r));
assert.deepEqual([d.to, d.wei, d.at, d.note], [r.to, r.wei, r.at, r.note]);
for (const x of ['', 'abc', '%%%', L.encodeRequest(r).slice(0, -6)]) assert.equal(L.decodeRequest(x), null);
console.log('ok');
