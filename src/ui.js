import * as W from './wallet.js';

// Text always goes in as text nodes, so nothing in a link can become markup.
function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat().filter((k) => k != null && k !== false));
  return el;
}
const ext = (href, text) => h('a', { href, target: '_blank', rel: 'noopener noreferrer' }, text);
const row = (k, ...v) => h('div', { class: 'row' }, h('dt', null, k), h('dd', null, ...v));
const addr = (a) => h('span', { class: 'addr' }, a.match(/.{1,6}/g).map((p) => h('span', null, p)));
function slip(copy, title, no, ...kids) {
  return h('section', { class: `slip ${copy}` }, h('header', null, h('h1', null, title), no && h('span', { class: 'no' }, 'No. ' + no)), ...kids);
}
function pickWallet(use) {
  const box = h('div', { class: 'wallets' });
  const l = W.wallets();
  if (l.length === 1) use(l[0].provider);
  else l.forEach((w) => box.append(h('button', { class: 'btn', type: 'button', onclick: () => { box.replaceChildren(); use(w.provider); } }, w.name)));
  return box;
}
export const ui = { h, ext, row, addr, slip, pickWallet };
