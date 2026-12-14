// Rodar: node tests/pedidos-extra.test.js
const assert = require('assert/strict');
Object.assign(globalThis, {localStorage: {getItem: () => null, setItem() {}}, window: globalThis, document: {addEventListener() {}}, E: s => String(s), money: n => 'R$ ' + Number(n).toFixed(2).replace('.', ','),
  MobileFeatures: {balance: o => ({remaining: o.total - (o.paid || 0)}), done: (o, i) => i.done || 0}, role: {area: 'completo'}});
require('../app/pedidos-extra.js');
const X = globalThis.OrderExtras;
const o = {id: 'a', number: 99, name: 'Ingrid Souza', phone: '(84) 99999-1234', total: 120, ready: true, status: 'em_andamento', payment_method: 'pix', items: []};
assert.match(X.link(o, 'oi'), /^https:\/\/wa\.me\/5584999991234\?text=oi$/);
assert.match(decodeURIComponent(X.charge(o)), /Oi, Ingrid! .*pedido 99 está pronto e falta R\$ 120,00/);
globalThis.orders = [{id: 'n', number: 5, name: 'Ana', status: 'novo', created_at: new Date(Date.now() - 3 * 864e5).toISOString(), total: 10}, {id: 'm', number: 6, name: 'Bia', status: 'novo', created_at: new Date().toISOString(), total: 10}, {id: 'k', number: 7, name: 'Cris', status: 'em_andamento', created_at: new Date(Date.now() - 9 * 864e5).toISOString(), total: 10}];
const st = X.stalled();
assert.ok(st.includes('Pedido 5') && !st.includes('Pedido 6') && !st.includes('Pedido 7'));  // só novo e parado há mais de 2 dias
globalThis.orders = []; assert.equal(X.stalled(), '');
assert.match(X.ready({...o, delivery_details: {method: 'pickup'}}), /retirar quando quiser/);
// Pix: a chave só entra em pedido pago no Pix
X.pix = 'chave@loja.com';
assert.match(X.charge(o), /Chave Pix: chave@loja\.com/);
assert.ok(!X.charge({...o, payment_method: 'cartao'}).includes('chave@loja.com'));
assert.match(X.charge({...o, payment_method: 'cartao'}), /Qual forma de pagamento/);
X.pix = ''; assert.match(X.charge(o), /Posso te passar o Pix\?/);          // sem chave cadastrada: pergunta
const b = X.buttons(o);
assert.ok(b.includes('Avisar: pedido pronto') && b.includes('Cobrar saldo') && b.includes('data-repeat-order'));
assert.ok(!X.buttons({...o, phone: ''}).includes('wa.me'));                    // sem telefone: sem WhatsApp
assert.ok(!X.buttons({...o, total: 0}).includes('Cobrar'));                    // quitado: sem cobrança
assert.ok(!X.buttons({...o, status: 'concluido'}).includes('Avisar'));         // concluído: sem aviso
assert.ok(X.doneButton(o, {id: 'i', quantity: 10, done: 4}).includes('Tudo pronto (6)'));
assert.equal(X.doneButton(o, {id: 'i', quantity: 10, done: 10}), '');          // já pronto
assert.equal(X.doneButton(o, {id: 'i', quantity: 10, stock: true}), '');       // veio do estoque
globalThis.role = {area: 'vendas'}; assert.equal(X.doneButton(o, {id: 'i', quantity: 10}), '');  // Helena não marca produção
// Ordem da produção: por prazo (sem prazo por último, empate pelo mais antigo) ou cronológica
const P = [{id: 'a', deadline: '2026-12-30', created_at: '2026-12-01'}, {id: 'b', deadline: '2026-12-20', created_at: '2026-12-03'}, {id: 'c', created_at: '2026-12-02'}, {id: 'd', deadline: '2026-12-20', created_at: '2026-12-02'}];
assert.deepEqual(X.sortProduction([...P]).map(x => x.id), ['d', 'b', 'a', 'c']);
X.sort = 'data'; assert.deepEqual(X.sortProduction([...P]).map(x => x.id), ['a', 'c', 'd', 'b']);
assert.ok(X.sortTabs().includes('Mais antigos primeiro'));
console.log('pedidos-extra ok');
