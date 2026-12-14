// Rodar: node tests/pedidos-extra.test.js
const assert = require('assert/strict');
Object.assign(globalThis, {window: globalThis, document: {addEventListener() {}}, E: s => String(s), money: n => 'R$ ' + Number(n).toFixed(2).replace('.', ','),
  MobileFeatures: {balance: o => ({remaining: o.total - (o.paid || 0)}), done: (o, i) => i.done || 0}, role: {area: 'completo'}});
require('../app/pedidos-extra.js');
const X = globalThis.OrderExtras;
const o = {id: 'a', number: 99, name: 'Ingrid Souza', phone: '(84) 99999-1234', total: 120, ready: true, status: 'em_andamento', payment_method: 'pix', items: []};
assert.match(X.link(o, 'oi'), /^https:\/\/wa\.me\/5584999991234\?text=oi$/);
assert.match(decodeURIComponent(X.charge(o)), /Oi, Ingrid! .*pedido 99 está pronto e falta R\$ 120,00/);
assert.match(X.ready({...o, delivery_details: {method: 'pickup'}}), /retirar quando quiser/);
const b = X.buttons(o);
assert.ok(b.includes('Avisar: pedido pronto') && b.includes('Cobrar saldo') && b.includes('data-repeat-order'));
assert.ok(!X.buttons({...o, phone: ''}).includes('wa.me'));                    // sem telefone: sem WhatsApp
assert.ok(!X.buttons({...o, total: 0}).includes('Cobrar'));                    // quitado: sem cobrança
assert.ok(!X.buttons({...o, status: 'concluido'}).includes('Avisar'));         // concluído: sem aviso
assert.ok(X.doneButton(o, {id: 'i', quantity: 10, done: 4}).includes('Tudo pronto (6)'));
assert.equal(X.doneButton(o, {id: 'i', quantity: 10, done: 10}), '');          // já pronto
assert.equal(X.doneButton(o, {id: 'i', quantity: 10, stock: true}), '');       // veio do estoque
globalThis.role = {area: 'vendas'}; assert.equal(X.doneButton(o, {id: 'i', quantity: 10}), '');  // Helena não marca produção
console.log('pedidos-extra ok');
