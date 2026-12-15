// Atalhos de pedido: "Tudo pronto", mensagens de WhatsApp, repetir pedido e reabrir cancelados.
// Precisa de Instalar_Pedidos_Extra.sql no Supabase (repetir e reabrir).
(() => {
  const X = window.OrderExtras = {};
  const phone = o => {const d = String(o.phone || '').replace(/\D/g, ''); return d ? (d.length <= 11 ? '55' : '') + d : '';};
  const first = o => String(o.name || '').trim().split(/\s+/)[0] || 'tudo bem';
  X.link = (o, text) => 'https://wa.me/' + phone(o) + '?text=' + encodeURIComponent(text);
  // Chave Pix da loja (guardada no Supabase pelo Bob). Entra na cobrança só quando o pedido é no Pix.
  X.pix = '';
  X.load = async () => {X.pix = (await rpc('mobile_pix_key')) || '';};
  X.charge = o => `Oi, ${first(o)}! Aqui é da Luz Mariana. Seu pedido ${o.number} ${o.ready ? 'está pronto' : 'está em andamento'} e falta ${money(MobileFeatures.balance(o).remaining)} para quitar.`
    + (o.payment_method === 'pix' ? (X.pix ? ` Chave Pix: ${X.pix}. Me avisa quando fizer, por favor!` : ' Posso te passar o Pix?')
    : o.payment_method === 'credito' ? ` No crédito, fica em ${Number(o.installments) || 1}x de ${money(MobileFeatures.balance(o).remaining / (Number(o.installments) || 1))}.`
    : ' Qual forma de pagamento fica melhor para você?');
  X.pixBox = () => `<details class="card" id="pix-box"><summary>Chave Pix da loja</summary><form id="pix-form"><p class="hint">Entra na mensagem de cobrança só dos pedidos pagos no Pix. Deixe vazio para tirar.</p><label>Chave Pix<input name="pix" maxlength="140" autocomplete="off" value="${E(X.pix)}"></label><p id="pix-error" class="error" role="alert"></p><button class="primary" type="submit">Salvar chave</button></form></details>`;
  document.addEventListener('submit', e => {
    if (e.target.id !== 'pix-form') return;
    e.preventDefault();
    const v = String(new FormData(e.target).get('pix') || '').trim();
    act(e.submitter, async () => {await rpc('mobile_set_pix_key', {p_key: v}); X.pix = v; toast(v ? 'Chave Pix salva.' : 'Chave Pix removida.');}, 'pix-error');
  });

  // 2) Pedidos novos há mais de 2 dias sem andamento, no Hoje.
  X.stalled = () => {
    const now = Date.now(), list = orders.filter(o => o.status === 'novo' && now - new Date(o.created_at).getTime() > 2 * 864e5).sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
    return list.length ? `<section class="card today-notice"><h2>Pedidos parados</h2><p class="hint">Novos há mais de 2 dias, ainda sem andamento.</p>${list.slice(0, 5).map(o => `<article class="today-line"><div><strong>Pedido ${E(o.number)} · ${E(o.name)}</strong><small>Há ${Math.floor((now - new Date(o.created_at)) / 864e5)} dias · ${money(o.total)}</small></div><button data-order="${E(o.id)}">Abrir pedido</button></article>`).join('')}${list.length > 5 ? `<p class="hint">e mais ${list.length - 5}. Veja em Pedidos → Novos.</p>` : ''}</section>` : '';
  };
  // 6) Resumo do mês: vendido, recebido e a receber, por forma de pagamento. Considera os pedidos que o app carrega (abertos e os últimos 200 concluídos).
  X.monthCard = () => {
    const now = new Date(), start = new Date(now.getFullYear(), now.getMonth(), 1).getTime(), at = o => new Date(o.created_at).getTime();
    const list = orders.filter(o => o.status !== 'cancelado' && at(o) >= start);
    const done = orders.filter(o => o.status === 'concluido'), partial = done.length >= 200 && Math.min(...done.map(at)) >= start;
    const sum = (arr, f) => arr.reduce((t, o) => t + f(o), 0), by = {};
    list.forEach(o => {const k = o.payment_method || 'outro'; (by[k] = by[k] || {n: 0, t: 0}); by[k].n++; by[k].t += Number(o.total) || 0;});
    const names = {pix: 'Pix', dinheiro: 'Dinheiro', debito: 'Débito', credito: 'Crédito', brinde: 'Brinde'};
    return `<section class="card"><h2>Resumo de ${E(now.toLocaleDateString('pt-BR', {month: 'long'}))}</h2>
      <div class="row"><span>Pedidos</span><strong>${list.length}</strong></div>
      <div class="row"><span>Vendido</span><strong>${money(sum(list, o => Number(o.total) || 0))}</strong></div>
      <div class="row"><span>Recebido</span><strong>${money(sum(list, o => MobileFeatures.balance(o).received))}</strong></div>
      <div class="row"><span>A receber</span><strong>${money(sum(list, o => o.payment_method === 'brinde' ? 0 : MobileFeatures.balance(o).remaining))}</strong></div>
      ${Object.entries(by).map(([k, v]) => `<div class="row"><span>${E(names[k] || k)} · ${v.n} pedido${v.n > 1 ? 's' : ''}</span><strong>${money(v.t)}</strong></div>`).join('')}
      <p class="hint">Conta os pedidos lançados neste mês, sem os cancelados.${partial ? ' Atenção: o app só carrega os últimos 200 concluídos, então o começo do mês pode estar incompleto.' : ''}</p></section>`;
  };
  X.ready = o => {const m = o.delivery_details?.method; return `Oi, ${first(o)}! Seu pedido ${o.number} ficou pronto! ${m === 'pickup' ? 'Pode retirar quando quiser.' : m === 'delivery' ? 'Vamos combinar a entrega.' : 'Vamos combinar a retirada ou a entrega?'} Luz Mariana`;};
  // Resumo da venda para mandar ao cliente (itens, desconto, entrega, total, prazo e, no Pix, a chave).
  X.summary = o => {
    const rs = n => money(n), items = o.items || [], d = Number(o.discount) || 0, del = o.delivery_details, n = Number(o.installments) || 1;
    const fee = del?.method === 'delivery' ? Number(del.fee) || 0 : 0, total = Number(o.total) || 0, pay = {pix: 'Pix', dinheiro: 'dinheiro', debito: 'débito', credito: 'crédito'}[o.payment_method];
    return [`Oi, ${first(o)}! Aqui é da Luz Mariana. Segue o resumo do seu pedido ${o.number}:`, '',
      ...items.map(i => `• ${i.quantity} × ${i.name}${i.model ? ' · ' + i.model : ''}${i.price != null ? ' — ' + rs(Number(i.price) * Number(i.quantity)) : ''}`),
      d ? `Desconto: −${rs(d)}` : null, fee ? `Frete: ${rs(fee)}` : null,
      del?.method === 'pickup' ? 'Retirada na loja' : del?.method === 'delivery' ? 'Entrega' + (del.address ? ': ' + del.address : '') : null, '',
      o.payment_method === 'brinde' ? 'Total: brinde, sem cobrança' : `Total: ${rs(total)}${pay ? ' (' + pay + ')' : ''}${o.payment_method === 'credito' && n > 1 ? ` em ${n}x de ${rs(total / n)}` : ''}`,
      o.deadline ? 'Prazo: ' + String(o.deadline).slice(0, 10).split('-').reverse().join('/') : null,
      o.payment_method === 'pix' && X.pix ? 'Chave Pix: ' + X.pix : null, '', 'Qualquer dúvida é só chamar!'].filter(x => x !== null).join('\n');
  };
  const wa = (o, text, label, cls = '') => `<a ${cls ? `class="${cls}" ` : ''}href="${E(X.link(o, text))}" target="_blank" rel="noopener">${label}</a>`;

  // Botões do detalhe do pedido.
  X.buttons = o => {
    const open = !['concluido', 'cancelado'].includes(o.status), p = phone(o);
    return (p && open && o.ready ? wa(o, X.ready(o), 'Avisar: pedido pronto', 'success') : '')
      + (p && open && MobileFeatures.balance(o).remaining > 0 && o.payment_method !== 'brinde' ? wa(o, X.charge(o), 'Cobrar saldo pelo WhatsApp') : '')
      + (p && open && (o.items || []).length && o.items.every(i => i.price != null) ? wa(o, X.summary(o), 'Enviar resumo da venda') : '')
      + (open ? `<button data-order-supplies="${E(o.id)}">Materiais usados</button>` : '')
      + `<button data-repeat-order="${E(o.id)}">Repetir pedido</button>`;
  };

  // Em cada peça: marca todas as unidades como prontas (e desconta o filamento) com um toque.
  X.doneButton = (o, i) => {
    const left = Number(i.quantity) - MobileFeatures.done(o, i);
    return role.area !== 'vendas' && left > 0 && !i.stock && !i.supplier_received && o.status !== 'concluido' ? `<button class="success" data-all-done="${E(i.id)}" data-id="${E(o.id)}">Tudo pronto (${left})</button>` : '';
  };
  X.cancelledBox = () => '<details class="card" id="cancelled-box"><summary>Pedidos cancelados</summary><div id="cancelled-list"><p class="hint">Carregando…</p></div></details>';

  async function loadCancelled() {
    const box = $('cancelled-list'); if (!box) return;
    try {
      const l = await rpc('mobile_cancelled_orders');
      box.innerHTML = l.length ? l.map(c => `<article class="today-line"><div><strong>Pedido ${E(c.number)} · ${E(c.name)}</strong><small>${money(c.total)} · ${new Date(c.at).toLocaleDateString('pt-BR')}${c.reason ? ' · ' + E(c.reason) : ''}</small></div><button data-reopen-order="${E(c.id)}">Reabrir</button></article>`).join('') : '<p class="hint">Nenhum pedido cancelado.</p>';
    } catch (e) {box.innerHTML = `<p class="error">${E(/PGRST202|does not exist|schema cache/i.test(e?.message || '') ? 'Falta instalar o Instalar_Pedidos_Extra.sql no Supabase.' : errorMessage(e))}</p>`;}
  }

  document.addEventListener('toggle', e => {if (e.target.id === 'cancelled-box' && e.target.open) loadCancelled();}, true);
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-all-done],[data-repeat-order],[data-reopen-order]'); if (!b) return;
    if (b.dataset.allDone) {
      const o = orders.find(x => x.id === b.dataset.id), i = o?.items.find(x => x.id === b.dataset.allDone); if (!i) return;
      act(b, async () => {
        const before = MobileFeatures.done(o, i), qty = Number(i.quantity);
        await rpc('mobile_production_quantity', {p_order: o.id, p_item: i.id, p_done: qty, p_stage: 'ready', p_expected_updated_at: o.updated_at || null});
        await Filament.consume(o, i, qty - before).catch(() => toast('Peça pronta, mas o filamento não foi descontado. Ajuste o saldo em Filamento.'));
        const wasOpen = $('modal').open; await load(true);
        const n = orders.find(x => x.id === o.id);
        if (n?.ready && phone(n)) modal('Pedido ' + n.number + ' pronto', `<p>Todas as peças ficaram prontas. Quer avisar ${E(n.name)}?</p><div class="actions">${wa(n, X.ready(n), 'Avisar no WhatsApp', 'primary')}<button data-close>Agora não</button></div>`);
        else {if (wasOpen && n) MobileFeatures.detail(n.id); toast('Peça pronta.');}
      });
    } else if (b.dataset.repeatOrder) {
      const o = orders.find(x => x.id === b.dataset.repeatOrder); if (!o || !confirm(`Criar um novo pedido para ${o.name} com os mesmos itens do pedido ${o.number}?`)) return;
      act(b, async () => {
        const r = await rpc('mobile_repeat_order', {p_order: o.id}); $('modal').close(); await load(true);
        toast(`Pedido ${r.number} criado. Ajuste prazo, entrega e valor se precisar.`); if (orders.some(x => x.id === r.id)) MobileFeatures.detail(r.id);
      });
    } else {
      if (!confirm('Reabrir este pedido cancelado?')) return;
      act(b, async () => {await rpc('mobile_reopen_cancelled', {p_order: b.dataset.reopenOrder}); await load(true); toast('Pedido reaberto.');});
    }
  });

  // Ordem da fila de produção: por prazo (mais curto primeiro) ou cronológica (mais antigo primeiro). A escolha fica no aparelho.
  X.sort = localStorage.getItem('lm-prod-sort') === 'data' ? 'data' : 'prazo';
  const byDate = (a, b) => String(a.created_at || '').localeCompare(String(b.created_at || ''));
  const byDeadline = (a, b) => String(a.deadline || '9999').localeCompare(String(b.deadline || '9999'));
  X.sortProduction = list => list.sort(X.sort === 'data' ? byDate : (a, b) => byDeadline(a, b) || byDate(a, b));
  X.sortTabs = () => `<div class="phase-tabs" aria-label="Ordem da fila"><a href="#producao" data-prod-sort="prazo" class="${X.sort === 'prazo' ? 'active' : ''}">Por prazo</a><a href="#producao" data-prod-sort="data" class="${X.sort === 'data' ? 'active' : ''}">Mais antigos primeiro</a></div>`;

  // Botão flutuante "+ Nova venda", nas telas Hoje e Pedidos (equipe).
  const fab = document.createElement('button');
  fab.id = 'fab-new'; fab.className = 'primary fab'; fab.type = 'button'; fab.hidden = true; fab.textContent = '+ Nova venda'; fab.setAttribute('data-new-order', '');
  document.body.appendChild(fab);
  X.fab = () => {const on = !!role && role.role === 'staff' && (route === 'hoje' || route === 'inicio'); fab.hidden = !on; document.body.classList.toggle('has-fab', on);};

  // Lançar pedido (venda manual). Precisa de Instalar_Lancar_Pedido.sql no Supabase.
  const row = n => `<div class="card np-row"><div class="np-field"><label>Produto<input name="n${n}" autocomplete="off" placeholder="Digite o nome do produto" ${n === 0 ? 'required' : ''}></label><div class="np-sugg" id="ns${n}" role="listbox" hidden></div><div class="np-prev" id="nv${n}" hidden></div></div><label>Quantidade<input name="q${n}" type="number" min="1" step="1" inputmode="numeric" value="1"></label><label>Preço unitário (R$)<input name="p${n}" inputmode="decimal" placeholder="0,00"></label><label class="np-cost" id="nc${n}" hidden>Custo por unidade (R$, interno)<input name="c${n}" inputmode="decimal" placeholder="Ex.: 2,50"></label></div>`;
  // Preços sugeridos: Pix do catálogo e dos cálculos salvos. Só entram preços já definidos (o automático por custo fica na calculadora).
  // shortcut: não recalcula preço automático por custo nem taxas de cartão, quando precisar, mover a regra da calculadora para um módulo comum.
  const pos = n => n != null && n !== '' && Number.isFinite(Number(n)) && Number(n) > 0;
  const r2 = n => Math.round((n + Number.EPSILON) * 100) / 100;
  const pixOf = t => pos(t.promo_manual_price) ? Number(t.promo_manual_price) : pos(t.promo_price) ? Number(t.promo_price) : pos(t.credit_price) ? r2(Number(t.credit_price) / 1.05) : null;
  const own = v => !!v && [v.promo_manual_price, v.promo_price, v.credit_price, v.cost].some(pos);
  X.priceList = (products, history) => {
    const out = new Map(), add = (name, price, origin, photo = null, ref = {}) => {const k = String(name || '').trim().toLowerCase(); if (k && !out.has(k)) out.set(k, {name: String(name).trim(), price, origin, photo, ...ref});};
    for (const p of products || []) {
      const vs = [...(p.product_variants || [])].sort((a, b) => (a.sort_order ?? 999) - (b.sort_order ?? 999));
      if (vs.length) vs.forEach(v => add(p.name + (v.name ? ' · ' + v.name : ''), pixOf(own(v) ? v : p), 'Catálogo', v.photo_url || p.photo_url, {pid: p.id, pname: p.name, variant: v.name || '', key: p.id + '::' + String(v.name || '').trim()})); else add(p.name, pixOf(p), 'Catálogo', p.photo_url, {pid: p.id, pname: p.name, variant: '', key: p.id + '::'});
    }
    for (const h of history || []) {
      const r = h.results || {}, u = pos(r.unitPrice) ? Number(r.unitPrice) : null;
      const uc = r.unitCost == null || r.unitCost === '' ? NaN : Number(r.unitCost);
      add(h.project || 'Sem nome', u == null ? null : r2(u), 'Cálculo salvo', null, {cost: Number.isFinite(uc) && uc >= 0 ? r2(uc) : null});
    }
    return [...out.values()].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  };
  let priceCache = null;
  const prices = () => priceCache || (priceCache = Promise.all([
    db.from('products').select('id,name,photo_url,promo_manual_price,promo_price,credit_price,product_variants(name,photo_url,sort_order,promo_manual_price,promo_price,credit_price,cost)').eq('active', true),
    db.from('calculadora_3d_historico').select('project,results').order('updated_at', {ascending: false})
  ]).then(([a, b]) => X.priceList(a.data, b.data)).catch(() => (priceCache = null, [])));
  const norm = t => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
  X.match = (list, q, max = 4) => {const k = norm(q); return k ? list.filter(x => norm(x.name).includes(k)).sort((a, b) => norm(b.name).startsWith(k) - norm(a.name).startsWith(k) || a.name.localeCompare(b.name, 'pt-BR')).slice(0, max) : [];};
  const thumb = x => {const u = x.photo && MobileCore.photo(x.photo); return u ? `<img src="${E(u)}" alt="" loading="lazy" onerror="this.outerHTML='<span class=&quot;np-ph&quot;>📦</span>'">` : '<span class="np-ph" aria-hidden="true">📦</span>';};
  // Preço por forma de pagamento, igual à calculadora: Pix, dinheiro e débito usam o preço Pix; crédito até 3x soma o acréscimo da loja (padrão 5%); brinde não cobra.
  // O acréscimo é lido do mesmo ajuste que a calculadora guarda neste aparelho (luz-mariana-card-rates-ton-v1).
  X.surcharge = () => {try {const v = Number(JSON.parse(localStorage.getItem('luz-mariana-card-rates-ton-v1') || 'null')?.customerSurchargeUpTo3); return Number.isFinite(v) && v >= 0 ? v : 0.05;} catch {return 0.05;}};
  X.unit = (base, method, sur = X.surcharge()) => method === 'brinde' ? 0 : method === 'credito' ? r2(base * (1 + sur)) : r2(base);
  X.toBase = (price, method, sur = X.surcharge()) => method === 'credito' ? price / (1 + sur) : price;   // sem arredondar, para trocar de forma e voltar sem perder centavos
  const brl = n => Number(n).toFixed(2).replace('.', ',');
  const names = () => [...new Set(orders.flatMap(o => o.items.map(i => i.name)).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  const dec = v => Number(String(v || '').replace(/\./g, '').replace(',', '.'));
  // Clientes dos pedidos anteriores (mais recente primeiro, sem repetir o nome).
  X.customers = list => {const seen = new Set(); return list.filter(o => o.name && !seen.has(norm(o.name)) && seen.add(norm(o.name))).map(o => ({name: o.name, phone: o.phone || ''}));};
  X.matchCustomer = (list, q, max = 4) => {const k = norm(q), d = String(q).replace(/\D/g, ''); return k.length < 2 && d.length < 3 ? [] : list.filter(c => norm(c.name).includes(k) || (d.length >= 3 && c.phone.replace(/\D/g, '').includes(d))).slice(0, max);};
  // Frete da entrega: mesma regra do orçamento (R$ 5 até 5 km, mais R$ 1 por km acima disso).
  X.freight = km => Number.isFinite(km) && km >= 0 && km <= 1000 ? r2(5 + Math.max(0, km - 5)) : null;
  X.discount = (sub, type, value) => {const v = Number.isFinite(value) && value > 0 ? value : 0; return type === 'pct' ? Math.min(sub, Math.round(sub * 100 * v / 100) / 100) : Math.min(sub, r2(v));};

  const supRow = n => `<div class="np-two"><label>Material usado<select name="sm${n}"><option value="">Escolher…</option>${Supplies.options.map(m => `<option value="${E(m.id)}">${E(m.name)}</option>`).join('')}</select></label><label>Quantidade<input name="sq${n}" inputmode="decimal" value="1"></label></div>`;
  const supRead = (f, count) => Array.from({length: count}, (_, n) => ({id: f.elements['sm' + n].value, qty: dec(f.elements['sq' + n].value)})).filter(x => x.id);
  function newOrder(pre) {
    pre = pre || {};
    let rows = 1, srows = 0;
    modal('Nova venda', `<form id="np-form"><p class="hint">Digite o nome do produto e escolha na lista. O preço já vem preenchido e muda com a forma de pagamento: Pix, dinheiro e débito usam o preço Pix, crédito (até 3x) tem acréscimo e brinde não cobra. Você pode alterar o preço.</p>
      <div class="np-field"><label>Nome do cliente<input name="name" autocomplete="off" required></label><div class="np-sugg" id="ncs" role="listbox" hidden></div></div>
      <label>WhatsApp<input name="phone" inputmode="tel" placeholder="(84) 99999-9999"></label>
      <label>Forma de pagamento<select name="pay"><option value="pix">Pix</option><option value="dinheiro">Dinheiro</option><option value="debito">Débito</option><option value="credito">Crédito</option><option value="brinde">Brinde</option></select></label>
      <label id="np-inst-l" hidden>Parcelas no crédito<select name="inst"><option value="1">1x</option><option value="2">2x</option><option value="3">3x</option></select></label>
      <label>Prazo de entrega<input name="deadline" type="date"></label><div id="np-prazo" class="np-prev" hidden></div>
      <div id="np-rows">${row(0)}</div><button type="button" id="np-add">+ Outro produto</button>
      <div id="np-sup-rows"></div><button type="button" id="np-sup-add">+ Embalagem ou material usado</button><p id="np-sup-prev" class="hint" aria-live="polite"></p>
      <div class="np-two"><label>Desconto<input name="disc" inputmode="decimal" placeholder="0,00"></label><label>Tipo<select name="dtype"><option value="rs">R$</option><option value="pct">%</option></select></label></div>
      <label>Entrega<select name="dm"><option value="pickup">Retirada na loja</option><option value="delivery">Entrega</option></select></label>
      <div id="np-del" hidden><label>Distância (km)<input name="km" inputmode="decimal"></label><label>Endereço<input name="addr" placeholder="Rua, número"></label><label>Bairro ou região<input name="region"></label><label>Referência (opcional)<input name="ref"></label><p id="np-fee" class="hint"></p></div>
      <label>Observações<textarea name="notes" rows="2"></textarea></label>
      <div id="np-paid"><label>Valor já recebido, o sinal (R$)<input name="paid" inputmode="decimal" placeholder="0,00"></label><div class="actions"><button type="button" data-np-paid="half">Sinal de 50%</button><button type="button" data-np-paid="all">Pago por inteiro</button></div></div>
      <p id="np-total" class="np-total">Total: ${money(0)}</p><p id="np-detail" class="muted" hidden></p><p id="np-compare" class="muted" hidden></p>
      <p id="np-error" class="error" role="alert"></p><div class="actions"><button class="primary">Lançar pedido</button><button type="button" data-close>Voltar</button></div></form>`);
    const f = $('np-form'), method = () => f.elements.pay.value, base = {}, chosen = {}, sur = X.surcharge();
    const items = () => Array.from({length: rows}, (_, n) => ({n, name: String(f.elements['n' + n].value).trim(), quantity: Number(f.elements['q' + n].value), price: dec(f.elements['p' + n].value)})).filter(i => i.name);
    const label = {pix: 'Pix', dinheiro: 'Dinheiro', debito: 'Débito', credito: 'Crédito', brinde: 'Brinde'};
    const fee = () => f.elements.dm.value === 'delivery' ? X.freight(dec(f.elements.km.value)) || 0 : 0;
    const disc = sub => X.discount(sub, f.elements.dtype.value, dec(f.elements.disc.value));
    let grand = 0;
    const syncCost = n => {const l = $('nc' + n); if (l) l.hidden = !String(f.elements['n' + n].value).trim() || !!chosen[n]?.key;};
    const supExtra = () => supRead(f, srows);
    const supPreview = () => {
      const auto = Supplies.plan(items().map(i => ({product_id: chosen[i.n]?.pid || null, name: chosen[i.n]?.pname || i.name, model: chosen[i.n]?.variant || '', quantity: i.quantity})).filter(i => i.name && i.quantity > 0));
      const all = [...auto, ...supExtra().map(x => ({name: Supplies.name(x.id), unit: Supplies.unit(x.id), qty: x.qty}))].filter(x => x.qty > 0);
      $('np-sup-prev').textContent = all.length ? 'Vai descontar do estoque: ' + all.map(x => Supplies.fmt(x.qty, x.unit) + ' ' + x.name).join(' · ') : '';
    };
    const total = () => {
      supPreview();
      for (let n = 0; n < rows; n++) syncCost(n);
      const it = items(), sel = it.reduce((t, i) => t + (i.quantity || 0) * (i.price || 0), 0), m = method(), d = m === 'brinde' ? 0 : disc(sel), fr = m === 'brinde' ? 0 : fee();
      const parts = [], n = Number(f.elements.inst.value);
      grand = r2(sel - d + fr); $('np-paid').hidden = m === 'brinde';
      $('np-total').textContent = m === 'brinde' ? 'Total: ' + money(0) + ' (brinde, sem cobrança)' : 'Total (' + label[m] + '): ' + money(sel - d + fr);
      if (m !== 'brinde') {if (d) parts.push('Produtos ' + money(sel) + ' · Desconto −' + money(d)); if (fr) parts.push('Frete +' + money(fr)); if (m === 'credito' && n > 1) parts.push(n + 'x de ' + money((sel - d + fr) / n));}
      $('np-detail').hidden = !parts.length; $('np-detail').textContent = parts.join(' · ');
      const known = it.filter(i => base[i.n] != null && i.quantity > 0), c = $('np-compare');
      c.hidden = !known.length || m === 'brinde';
      if (!c.hidden) {const tot = k => {const s2 = known.reduce((t, i) => t + i.quantity * X.unit(base[i.n], k, sur), 0); return s2 - disc(s2) + fr;};
        c.textContent = 'Pix, dinheiro ou débito: ' + money(tot('pix')) + ' · Crédito até 3x (+' + Math.round(sur * 1000) / 10 + '%): ' + money(tot('credito'));}
      prazo();
    };
    // Previsão: este pedido entra no fim da fila de produção, só com produtos que têm ficha de filamento e tempo.
    const keyOf = i => chosen[i.n]?.key || 'nome:' + i.name + '::';
    const prazo = () => {
      const box = $('np-prazo'), it = items();
      const r = Filament.ready ? Filament.sum(it.map(i => ({key: keyOf(i), qty: i.quantity}))) : {min: 0, missing: 0};
      box.hidden = !r.min; if (!r.min) return;
      const a = Filament.readyAfter(r.min), want = f.elements.deadline.value, late = want && want < a.iso;
      box.innerHTML = `<div><strong>Previsão de ficar pronto: ${E(a.text)}</strong><div class="muted">Fila atual ${E(Filament.dur(a.queue))} + este pedido ${E(Filament.dur(r.min))}${r.missing ? ' · ' + r.missing + (r.missing === 1 ? ' produto sem ficha não entrou' : ' produtos sem ficha não entraram') + ' na conta' : ''}</div>
        ${late ? '<div class="error">Pode atrasar: o prazo escolhido é antes da previsão.</div>' : ''}${!want || late ? `<button type="button" data-np-date="${E(a.iso)}">Usar ${E(a.text)} como prazo</button>` : ''}</div>`;
    };
    let pool = names().map(n => ({name: n, price: null, origin: 'Pedido anterior', photo: null})), found = {};
    const custs = X.customers(orders); let foundC = [];
    prices().then(list => {const have = new Set(list.map(x => x.name.toLowerCase())); pool = list.concat(pool.filter(x => !have.has(x.name.toLowerCase())));});
    const hide = n => {const l = $('ns' + n); if (l) l.hidden = true;};
    const preview = (n, x) => {
      const v = $('nv' + n); if (!v) return;
      v.hidden = !x; v.innerHTML = x ? `${thumb(x)}<div><strong>${E(x.name)}</strong><div class="muted">${E(x.origin)}${x.price ? ' · Pix R$ ' + brl(x.price) + ' · Crédito R$ ' + brl(X.unit(x.price, 'credito', sur)) : ' · sem preço definido'}</div></div>` : '';
    };
    const setPrice = n => {const el = f.elements['p' + n]; if (!el) return; el.readOnly = method() === 'brinde'; if (base[n] != null || method() === 'brinde') el.value = el.dataset.auto = brl(X.unit(base[n] ?? 0, method(), sur));};
    const refresh = () => {$('np-inst-l').hidden = method() !== 'credito'; for (let n = 0; n < rows; n++) setPrice(n); total();};
    const pick = (n, x) => {
      f.elements['n' + n].value = x.name; chosen[n] = x.key ? x : null; hide(n); preview(n, x);
      const price = f.elements['p' + n];
      if (x.price && (!price.value || price.dataset.auto === price.value)) {base[n] = x.price; setPrice(n);}
      if (x.cost != null && !x.key && !f.elements['c' + n].value) f.elements['c' + n].value = brl(x.cost);
      total();
    };
    const suggest = n => {
      const l = $('ns' + n), q = f.elements['n' + n].value; if (!l) return;
      const r = X.match(pool, q); found[n] = r;
      l.hidden = !r.length;
      l.innerHTML = r.map((x, i) => `<button type="button" class="np-opt" role="option" data-np-pick="${i}" data-np-row="${n}">${thumb(x)}<span class="np-info"><strong>${E(x.name)}</strong><small>${E(x.origin)}</small></span><span class="np-price">${x.price ? 'R$ ' + brl(X.unit(x.price, method(), sur)) : 'sem preço'}</span></button>`).join('');
      if (r.length) l.scrollIntoView({block: 'nearest'});
    };
    const suggestCust = () => {
      const l = $('ncs'); foundC = X.matchCustomer(custs, f.elements.name.value);
      l.hidden = !foundC.length;
      l.innerHTML = foundC.map((c, i) => `<button type="button" class="np-opt" role="option" data-np-cust="${i}"><span class="np-ph" aria-hidden="true">👤</span><span class="np-info"><strong>${E(c.name)}</strong><small>${E(c.phone || 'sem WhatsApp')}</small></span></button>`).join('');
      if (foundC.length) l.scrollIntoView({block: 'nearest'});
    };
    f.addEventListener('mousedown', e => {if (e.target.closest('.np-opt')) e.preventDefault();});  // mantém o foco no campo ao tocar na sugestão
    f.addEventListener('click', e => {
      const b = e.target.closest('.np-opt'), u = e.target.closest('[data-np-date]');
      if (u) {f.elements.deadline.value = u.dataset.npDate; total(); return;}
      const pd = e.target.closest('[data-np-paid]'); if (pd) {f.elements.paid.value = brl(pd.dataset.npPaid === 'half' ? r2(grand / 2) : grand); return;}
      if (!b) return;
      if (b.dataset.npCust !== undefined) {const c = foundC[Number(b.dataset.npCust)]; f.elements.name.value = c.name; if (c.phone) f.elements.phone.value = c.phone; $('ncs').hidden = true; return;}
      pick(Number(b.dataset.npRow), found[b.dataset.npRow][Number(b.dataset.npPick)]);
    });
    f.addEventListener('focusin', e => {
      const m = /^n(\d+)$/.exec(e.target.name || ''); if (m) {suggest(m[1]); e.target.closest('.np-field').scrollIntoView({block: 'start'});}
      if (e.target.name === 'name') suggestCust();
    });
    f.addEventListener('focusout', e => {const m = /^n(\d+)$/.exec(e.target.name || ''); if (m) setTimeout(() => hide(m[1]), 150); if (e.target.name === 'name') setTimeout(() => {$('ncs').hidden = true;}, 150);});
    f.addEventListener('change', e => {   // nome digitado igual a um produto conhecido: usa o preço e mostra a prévia
      const m = /^n(\d+)$/.exec(e.target.name || ''); if (!m) return;
      const hit = pool.find(x => x.name.toLowerCase() === e.target.value.trim().toLowerCase());
      if (hit) pick(Number(m[1]), hit); else {chosen[m[1]] = null; preview(m[1], null);}
    });
    f.addEventListener('input', e => {
      const m = /^n(\d+)$/.exec(e.target.name || ''), pm = /^p(\d+)$/.exec(e.target.name || '');
      if (pm && method() !== 'brinde') {const v = dec(e.target.value); base[pm[1]] = Number.isFinite(v) && e.target.value.trim() ? X.toBase(v, method(), sur) : null;}
      if (m && chosen[m[1]] && chosen[m[1]].name.toLowerCase() !== e.target.value.trim().toLowerCase()) chosen[m[1]] = null;
      if (e.target.name === 'paid') return;
      if (e.target.name === 'name') suggestCust();
      if (e.target.name === 'km') {const x = X.freight(dec(e.target.value)); $('np-fee').textContent = x == null ? '' : 'Frete: ' + money(x) + ' (R$ 5 até 5 km, mais R$ 1 por km acima disso)';}
      total(); if (m) suggest(m[1]);
    });
    f.elements.pay.addEventListener('change', refresh);
    f.elements.inst.addEventListener('change', total);
    f.elements.dtype.addEventListener('change', total);
    f.elements.dm.addEventListener('change', () => {$('np-del').hidden = f.elements.dm.value !== 'delivery'; total();});
    $('np-add').onclick = () => {$('np-rows').insertAdjacentHTML('beforeend', row(rows++));};
    $('np-sup-add').hidden = !Supplies.options.length;
    $('np-sup-add').onclick = () => {$('np-sup-rows').insertAdjacentHTML('beforeend', supRow(srows++)); supPreview();};
    f.addEventListener('change', supPreview);
    if (pre.name) {
      f.elements.name.value = pre.name; f.elements.phone.value = pre.phone || ''; f.elements.deadline.value = pre.deadline || ''; f.elements.notes.value = pre.notes || '';
      f.elements.n0.value = pre.product || '';
      if (pre.price != null) {f.elements.p0.value = String(Number(pre.price).toFixed(2)).replace('.', ','); f.elements.p0.dispatchEvent(new Event('input', {bubbles: true}));}
      total();
    }
    f.onsubmit = e => {
      e.preventDefault();
      const it = items(), m = method(), delivery = f.elements.dm.value === 'delivery';
      act(e.submitter, async () => {
        if (it.some(i => !Number.isFinite(i.price) || i.price < 0)) throw new Error('Confira o preço de cada produto.');
        const sub = it.reduce((t, i) => t + i.quantity * i.price, 0), d = m === 'brinde' ? 0 : disc(sub), paid = m === 'brinde' || !f.elements.paid.value.trim() ? 0 : dec(f.elements.paid.value);
        if (Number.isFinite(dec(f.elements.disc.value)) && f.elements.dtype.value === 'rs' && dec(f.elements.disc.value) > sub + 1e-9) throw new Error('O desconto não pode ser maior que o valor dos produtos.');
        if (f.elements.dtype.value === 'pct' && dec(f.elements.disc.value) > 100) throw new Error('O desconto em % não pode passar de 100.');
        const km = dec(f.elements.km.value);
        if (delivery && (X.freight(km) == null || f.elements.addr.value.trim().length < 8 || f.elements.region.value.trim().length < 2)) throw new Error('Confira distância, endereço e região da entrega.');
        if (!Number.isFinite(paid) || paid < 0 || paid > grand + 1e-9) throw new Error('O valor já recebido precisa ser entre zero e o total do pedido.');
        const costOf = i => {const c = f.elements['c' + i.n], v = c && !$('nc' + i.n).hidden && c.value.trim() ? dec(c.value) : null; return Number.isFinite(v) && v >= 0 ? v : null;};
        const noCost = paid > 0 ? it.find(i => !chosen[i.n]?.key && costOf(i) == null) : null;
        if (noCost) throw new Error('Informe o custo por unidade de "' + noCost.name + '" para registrar o sinal no Caixa.');
        const sup = supExtra();
        if (sup.some(x => !(x.qty > 0))) throw new Error('Confira a quantidade de cada material usado.');
        const r = await rpc('mobile_create_order', {p_name: f.elements.name.value, p_phone: f.elements.phone.value, p_payment: m, p_deadline: f.elements.deadline.value || null, p_notes: f.elements.notes.value,
          p_items: it.map(i => ({name: chosen[i.n]?.pname || i.name, quantity: i.quantity, price: i.price, product_id: chosen[i.n]?.pid || null, variant: chosen[i.n]?.variant || '', cost: chosen[i.n]?.key ? null : costOf(i)})),
          p_discount: d, p_installments: m === 'credito' ? Number(f.elements.inst.value) : 1,
          p_delivery: delivery ? {method: 'delivery', distance_km: km, address: f.elements.addr.value.trim(), region: f.elements.region.value.trim(), reference: f.elements.ref.value.trim()} : {method: 'pickup'},
          p_supplies: sup});
        if (pre.onDone) {try {await pre.onDone(r);} catch (_) {}}
        let received = '';
        const shortMsg = (r.supplies?.short || []).length ? 'Faltou estoque de ' + r.supplies.short.join(', ') + ': descontei só o que havia.' : '';
        if (paid > 0) {
          const n = m === 'credito' ? Number(f.elements.inst.value) : 1;
          try {await rpc('mobile_receive_payment', {p_order: r.id, p_amount: r2(paid), p_method: m, p_installments: n, p_card_rate: MobileFeatures.rate(m, n), p_request: LMUUID()}); received = `Sinal de ${money(paid)} registrado no Caixa.`;}
          catch (err) {received = `O pedido foi lançado, mas o sinal não foi registrado: ${errorMessage(err)} Confira em "Receber pagamento" no pedido antes de tentar de novo.`;}
        }
        received = [received, shortMsg].filter(Boolean).join(' ');
        Supplies.load().catch(() => {});
        $('modal').close(); await load(true);
        const o = orders.find(x => x.id === r.id);
        if (o && phone(o)) {
          modal('Pedido ' + r.number + ' lançado', `<p><strong>${E(o.name)}</strong> · ${money(r.total)}</p>${received ? `<p class="${received.startsWith('O pedido') ? 'error' : 'muted'}">${E(received)}</p>` : ''}<p>Quer mandar o resumo da venda para o cliente?</p>
            <div class="actions">${wa(o, X.summary(o), 'Enviar resumo ao cliente', 'success')}<button type="button" data-close>Agora não</button></div>`);
        } else toast('Pedido ' + r.number + ' lançado: ' + money(r.total) + '.' + (received ? ' ' + received : ''));
      }, 'np-error');
    };
  }
  X.newOrder = newOrder;
  // Pedidos que não nasceram na Nova venda (ex.: orçamento aprovado): registra e desconta os materiais depois.
  async function orderSupplies(id) {
    const o = orders.find(x => x.id === id); if (!o) return;
    let s; try {s = await rpc('mobile_order_supplies', {p_order: id});} catch (err) {return toast(errorMessage(err));}
    if (s.done) {
      return modal('Materiais do pedido ' + o.number, `<p class="hint">Já descontados do estoque.</p>${s.items.length ? s.items.map(i => `<div class="row"><span>${E(i.name)}</span><strong>${Supplies.fmt(i.qty, i.unit)}${Number(i.qty) < Number(i.wanted) ? ' (pedia ' + Supplies.fmt(i.wanted, i.unit) + ')' : ''}</strong></div>`).join('') : '<p class="muted">Nenhum material foi descontado neste pedido.</p>'}<div class="actions"><button type="button" data-close>Fechar</button></div>`);
    }
    const auto = Supplies.plan(o.items || []); let n = 0;
    modal('Materiais do pedido ' + o.number, `<form id="os-form"><p class="hint">Escolha a embalagem e os outros materiais usados. O que as fichas das peças pedem entra sozinho.</p>
      ${auto.length ? `<p class="hint">Pelas fichas: ${E(auto.map(x => Supplies.fmt(x.qty, x.unit) + ' ' + x.name).join(' · '))}</p>` : ''}
      <div id="os-rows">${Supplies.options.length ? supRow(n++) : '<p class="muted">Ainda não há materiais de apoio cadastrados.</p>'}</div>${Supplies.options.length ? '<button type="button" id="os-add">+ Outro material</button>' : ''}
      <p id="os-error" class="error" role="alert"></p><div class="actions"><button class="primary">Descontar do estoque</button><button type="button" data-close>Voltar</button></div></form>`);
    if ($('os-add')) $('os-add').onclick = () => {$('os-rows').insertAdjacentHTML('beforeend', supRow(n++));};
    $('os-form').onsubmit = e => {
      e.preventDefault();
      act(e.submitter, async () => {
        const sup = supRead($('os-form'), n);
        if (sup.some(x => !(x.qty > 0))) throw new Error('Confira a quantidade de cada material usado.');
        const r = await rpc('mobile_order_use_supplies', {p_order: id, p_supplies: sup});
        $('modal').close(); Supplies.load().catch(() => {});
        toast((r.short || []).length ? 'Faltou estoque de ' + r.short.join(', ') + ': descontei só o que havia.' : 'Materiais descontados do estoque.');
      }, 'os-error');
    };
  }
  document.addEventListener('click', e => {
    if (e.target.closest('[data-new-order]')) return newOrder();
    const sb = e.target.closest('[data-order-supplies]'); if (sb) return void orderSupplies(sb.dataset.orderSupplies);
    const t = e.target.closest('[data-prod-sort]'); if (!t) return;
    e.preventDefault(); X.sort = t.dataset.prodSort; localStorage.setItem('lm-prod-sort', X.sort); render();
  });
})();
