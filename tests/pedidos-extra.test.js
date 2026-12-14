// Rodar: node tests/pedidos-extra.test.js
const assert = require('assert/strict');
Object.assign(globalThis, {localStorage: {getItem: () => null, setItem() {}}, window: globalThis, document: {addEventListener() {}, createElement: () => ({setAttribute() {}}), body: {appendChild() {}, classList: {toggle() {}}}}, E: s => String(s), money: n => 'R$ ' + Number(n).toFixed(2).replace('.', ','),
  MobileFeatures: {balance: o => ({remaining: o.total - (o.paid || 0), received: o.paid || 0}), done: (o, i) => i.done || 0}, role: {area: 'completo'}});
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
// Preços sugeridos: catálogo primeiro; só preço já definido; sem duplicar nome
const PL = X.priceList(
  [{name: 'Chaveiro', promo_manual_price: 4.5, product_variants: []},
   {name: 'Terço', promo_price: 30, product_variants: [{name: 'Azul', sort_order: 1, promo_manual_price: 35}, {name: 'Rosa', sort_order: 2, cost: 8}, {name: 'Cru', sort_order: 3}]},
   {name: 'Antigo', credit_price: 21, product_variants: []}],
  [{project: 'chaveiro', results: {unitPrice: 9}}, {project: 'Quadro', results: {unitPrice: 12.345}}, {project: 'Sem preço', results: {}}]);
const by = n => PL.find(x => x.name === n);
assert.equal(by('Chaveiro').price, 4.5);                                  // catálogo vence o cálculo de mesmo nome
assert.equal(PL.filter(x => x.name.toLowerCase() === 'chaveiro').length, 1);
assert.equal(by('Terço · Azul').price, 35);                               // variante com preço próprio
assert.equal(by('Terço · Rosa').price, null);                             // variante só com custo: sem preço sugerido
assert.equal(by('Terço · Cru').price, 30);                                // variante sem preço herda o produto
assert.equal(by('Antigo').price, 20);                                     // só crédito: crédito / 1,05
assert.equal(by('Quadro').price, 12.35);
assert.equal(by('Quadro').origin, 'Cálculo salvo');
assert.equal(by('Sem preço').price, null);
// Busca enquanto digita: sem acento, começo do nome primeiro, no máximo 4, foto vem do catálogo
const L = [{name: 'Terço Azul'}, {name: 'Chaveiro Nossa Senhora'}, {name: 'Quadro Santa Rita'}, {name: 'Nossa Senhora da Conceição'}, {name: 'Anjo da guarda'}];
assert.deepEqual(X.match(L, 'senhora').map(x => x.name), ['Chaveiro Nossa Senhora', 'Nossa Senhora da Conceição']);
assert.deepEqual(X.match(L, 'NOSSA').map(x => x.name), ['Nossa Senhora da Conceição', 'Chaveiro Nossa Senhora']);   // começa com o texto: primeiro
assert.deepEqual(X.match(L, 'conceicao').map(x => x.name), ['Nossa Senhora da Conceição']);                        // sem acento
assert.deepEqual(X.match(L, '  '), []);
assert.equal(X.match(Array.from({length: 20}, (_, i) => ({name: 'Item ' + i})), 'item').length, 4);
assert.equal(X.priceList([{name: 'Chaveiro', photo_url: 'https://x/c.jpg', promo_price: 5, product_variants: [{name: 'Azul', photo_url: 'https://x/a.jpg', promo_price: 6}]}], []).find(x => x.name === 'Chaveiro · Azul').photo, 'https://x/a.jpg');
// Preço por forma de pagamento: Pix/dinheiro/débito = preço Pix; crédito = +5%; brinde = 0; ida e volta sem perder centavos
assert.equal(X.surcharge(), 0.05);
assert.equal(X.unit(4.5, 'pix'), 4.5); assert.equal(X.unit(4.5, 'dinheiro'), 4.5); assert.equal(X.unit(4.5, 'debito'), 4.5);
assert.equal(X.unit(4.5, 'credito'), 4.73);                                // 4,725 arredonda para 4,73, como a calculadora
assert.equal(X.unit(70, 'credito'), 73.5);
assert.equal(X.unit(70, 'brinde'), 0);
assert.equal(X.unit(10, 'credito', 0.08), 10.8);                           // acréscimo configurado na calculadora
for (const p of [10.47, 73.5, 4.73, 17]) assert.equal(X.unit(X.toBase(p, 'credito'), 'credito'), p);   // digitou no crédito: volta igual
assert.equal(X.toBase(50, 'pix'), 50);
// Catálogo: cada sugestão leva produto, modelo e a chave da ficha de filamento (id::modelo)
const CK = X.priceList([{id: 'p9', name: 'Terço', promo_price: 30, product_variants: [{name: ' Azul ', promo_manual_price: 35}]}, {id: 'p8', name: 'Quadro', promo_price: 50, product_variants: []}], []);
assert.deepEqual([CK[0].pid, CK[0].pname, CK[0].variant, CK[0].key], ['p8', 'Quadro', '', 'p8::']);
assert.deepEqual([CK[1].pid, CK[1].pname, CK[1].variant, CK[1].key], ['p9', 'Terço', ' Azul ', 'p9::Azul']);
// Cliente conhecido: sem repetir nome, por nome ou telefone
const CL = X.customers([{name: 'Ingrid Souza', phone: '(84) 99999-1234'}, {name: 'ingrid souza', phone: ''}, {name: 'Maria Lima', phone: '84988887777'}, {name: '', phone: '1'}]);
assert.equal(CL.length, 2);
assert.deepEqual(X.matchCustomer(CL, 'ingr').map(c => c.name), ['Ingrid Souza']);
assert.deepEqual(X.matchCustomer(CL, '8888').map(c => c.name), ['Maria Lima']);        // por telefone
assert.deepEqual(X.matchCustomer(CL, 'i'), []);                                         // muito curto
// Frete (R$ 5 até 5 km, +R$ 1 por km) e desconto (R$ ou %, nunca acima do valor dos produtos)
assert.equal(X.freight(3), 5); assert.equal(X.freight(5), 5); assert.equal(X.freight(8), 8); assert.equal(X.freight(8.5), 8.5);
assert.equal(X.freight(-1), null); assert.equal(X.freight(NaN), null); assert.equal(X.freight(5000), null);
assert.equal(X.discount(100, 'rs', 11), 11); assert.equal(X.discount(100, 'pct', 10), 10); assert.equal(X.discount(47.3, 'pct', 10), 4.73);
assert.equal(X.discount(50, 'rs', 80), 50); assert.equal(X.discount(50, 'rs', NaN), 0); assert.equal(X.discount(50, 'rs', -5), 0);
// Cobrança no crédito mostra as parcelas
assert.match(X.charge({...o, payment_method: 'credito', installments: 3}), /No crédito, fica em 3x de R\$ 40,00\./);
assert.match(X.charge({...o, payment_method: 'credito'}), /No crédito, fica em 1x de R\$ 120,00\./);
// Resumo da venda para o cliente
X.pix = 'chave@loja.com';
const SV = {id: 'z', number: 110, name: 'Ingrid Souza', phone: '84999991234', status: 'novo', total: 107, discount: 11, payment_method: 'credito', installments: 3, deadline: '2026-12-19',
  delivery_details: {method: 'delivery', fee: 8, address: 'Rua das Flores, 100'}, items: [{name: 'Terço', model: 'Azul', quantity: 10, price: 10}, {name: 'Chaveiro', quantity: 2, price: 5}]};
const T = X.summary(SV);
assert.match(T, /^Oi, Ingrid! .*pedido 110:\n\n• 10 × Terço · Azul — R\$ 100,00\n• 2 × Chaveiro — R\$ 10,00\nDesconto: −R\$ 11,00\nFrete: R\$ 8,00\nEntrega: Rua das Flores, 100\n\nTotal: R\$ 107,00 \(crédito\) em 3x de R\$ 35,67\nPrazo: 19\/12\/2026\n\nQualquer dúvida/);
assert.ok(!T.includes('Chave Pix'));                                            // só no Pix
const T2 = X.summary({...SV, payment_method: 'pix', installments: null, discount: null, delivery_details: {method: 'pickup'}, deadline: null});
assert.match(T2, /Retirada na loja\n\nTotal: R\$ 107,00 \(Pix\)\nChave Pix: chave@loja\.com\n\nQualquer/);
assert.ok(!T2.includes('Desconto') && !T2.includes('Prazo'));
assert.match(X.summary({...SV, payment_method: 'brinde', total: 0}), /Total: brinde, sem cobrança/);
assert.ok(X.buttons(SV).includes('Enviar resumo da venda'));
assert.ok(!X.buttons({...SV, items: [{name: 'A', quantity: 1}]}).includes('Enviar resumo'));   // sem preço dos itens: sem resumo
assert.ok(!X.buttons({...SV, phone: ''}).includes('Enviar resumo'));
// Resumo do mês: só pedidos deste mês, sem cancelados; recebido, a receber e forma de pagamento
const ago = d => new Date(Date.now() - d * 864e5).toISOString(), mes = new Date(); mes.setDate(1); mes.setHours(12);
globalThis.orders = [{status: 'novo', created_at: mes.toISOString(), total: 100, paid: 40, payment_method: 'pix'}, {status: 'concluido', created_at: mes.toISOString(), total: 50, paid: 50, payment_method: 'credito'},
  {status: 'cancelado', created_at: mes.toISOString(), total: 999, payment_method: 'pix'}, {status: 'concluido', created_at: ago(70), total: 700, paid: 700, payment_method: 'pix'}, {status: 'novo', created_at: mes.toISOString(), total: 0, payment_method: 'brinde'}];
const MC = X.monthCard();
assert.match(MC, /Pedidos<\/span><strong>3<\/strong>/); assert.match(MC, /Vendido<\/span><strong>R\$ 150,00/);
assert.match(MC, /Recebido<\/span><strong>R\$ 90,00/); assert.match(MC, /A receber<\/span><strong>R\$ 60,00/);
assert.match(MC, /Pix · 1 pedido<\/span><strong>R\$ 100,00/); assert.ok(!MC.includes('999') && !MC.includes('incompleto'));
console.log('pedidos-extra ok');
