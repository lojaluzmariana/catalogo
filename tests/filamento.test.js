// Rodar: node tests/filamento.test.js
const assert = require('assert/strict');
const calls = [];
Object.assign(globalThis, {
  window: globalThis, document: {addEventListener() {}}, E: s => String(s), C: {key: i => i.product_id + '::' + (i.model || '')},
  MobileFeatures: {done: (o, i) => i.done || 0}, errorMessage: e => e.message,
  rpc: async (name, args) => {calls.push([name, args]); return [{id: 'm1', stock: 800}];},
});
require('../app/filamento.js');
const F = globalThis.Filament;
F.ready = true;
F.rolls = [{id: 'm1', name: 'PLA Preto', stock: 1000, pack: 1000}];
F.profiles = {'p1::': {minutes: 2, filaments: [{materialId: 'm1', gramsPerUnit: 10}]}};

// 50 chaveiros, 2 min e 10 g cada: 1 h 40 min e 500 g
const r = F.sum([{key: 'p1::', qty: 50}]);
assert.equal(r.min, 100); assert.equal(r.by.m1, 500); assert.equal(r.missing, 0);

// o pedido só conta o que ainda falta produzir (50 pedidos, 20 prontos = 30 faltam)
const order = {items: [{product_id: 'p1', model: '', quantity: 50, done: 20}, {name: 'avulso', quantity: 1}]};
globalThis.orders = [{...order, id: 'a', status: 'em_andamento', deadline: '2099-01-10', created_at: '1'}];
const o = F.order(order);
assert.equal(o.min, 60); assert.equal(o.by.m1, 300); assert.equal(o.missing, 1);
assert.match(F.line(order), /1 h .*300 g.*PLA Preto.* peça sem ficha/);

// previsão: 60 min com 12 h/dia (padrão) fica pronto hoje; com 0,5 h/dia leva 2 dias; atrasa se passar do prazo
assert.equal(F.forecast(globalThis.orders[0]).late, false);
assert.equal(F.forecast(globalThis.orders[0]).date.toDateString(), new Date().toDateString());
F.profiles.__horas = {minutes: 0.5, filaments: []};
assert.equal(F.hours(), 0.5);
const d2 = new Date(); d2.setDate(d2.getDate() + 1);
assert.equal(F.forecast(globalThis.orders[0]).date.toDateString(), d2.toDateString());
globalThis.orders[0].deadline = '2000-01-01';
assert.equal(F.forecast(globalThis.orders[0]).late, true);
assert.match(F.line(globalThis.orders[0]), /Pode atrasar/);
delete F.profiles.__horas;

// lista de compras: pedido pede 300 g e o saldo é 1000 g -> sem alerta; saldo baixo ou falta -> compra
assert.equal(F.shopping().length, 0);
F.rolls[0].stock = 100;
assert.deepEqual(F.shopping().map(x => [x.short, x.packs]), [[200, 1]]);
F.rolls[0].stock = 1000;

// baixa no rolo: +20 prontas desconta 200 g; corrigir para menos devolve; item de estoque não mexe
(async () => {
  await F.consume(order, order.items[0], 20);
  assert.deepEqual(calls.at(-1), ['mobile_filament_stock', {p_items: [{id: 'm1', grams: -200}]}]);
  assert.equal(F.rolls[0].stock, 800);
  await F.consume(order, order.items[0], -5);
  assert.deepEqual(calls.at(-1)[1].p_items, [{id: 'm1', grams: 50}]);
  const n = calls.length;
  await F.consume(order, {...order.items[0], stock: true}, 10);
  await F.consume(order, order.items[0], 0);
  assert.equal(calls.length, n);
  console.log('filamento ok');
})();
