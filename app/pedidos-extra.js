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
    + (o.payment_method === 'pix' ? (X.pix ? ` Chave Pix: ${X.pix}. Me avisa quando fizer, por favor!` : ' Posso te passar o Pix?') : ' Qual forma de pagamento fica melhor para você?');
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
  X.ready = o => {const m = o.delivery_details?.method; return `Oi, ${first(o)}! Seu pedido ${o.number} ficou pronto! ${m === 'pickup' ? 'Pode retirar quando quiser.' : m === 'delivery' ? 'Vamos combinar a entrega.' : 'Vamos combinar a retirada ou a entrega?'} Luz Mariana`;};
  const wa = (o, text, label, cls = '') => `<a ${cls ? `class="${cls}" ` : ''}href="${E(X.link(o, text))}" target="_blank" rel="noopener">${label}</a>`;

  // Botões do detalhe do pedido.
  X.buttons = o => {
    const open = !['concluido', 'cancelado'].includes(o.status), p = phone(o);
    return (p && open && o.ready ? wa(o, X.ready(o), 'Avisar: pedido pronto', 'success') : '')
      + (p && open && MobileFeatures.balance(o).remaining > 0 && o.payment_method !== 'brinde' ? wa(o, X.charge(o), 'Cobrar saldo pelo WhatsApp') : '')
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
  const row = n => `<div class="card np-row"><div class="np-field"><label>Produto<input name="n${n}" autocomplete="off" placeholder="Digite o nome do produto" ${n === 0 ? 'required' : ''}></label><div class="np-sugg" id="ns${n}" role="listbox" hidden></div><div class="np-prev" id="nv${n}" hidden></div></div><label>Quantidade<input name="q${n}" type="number" min="1" step="1" inputmode="numeric" value="1"></label><label>Preço unitário (R$)<input name="p${n}" inputmode="decimal" placeholder="0,00"></label></div>`;
  // Preços sugeridos: Pix do catálogo e dos cálculos salvos. Só entram preços já definidos (o automático por custo fica na calculadora).
  // shortcut: não recalcula preço automático por custo nem taxas de cartão, quando precisar, mover a regra da calculadora para um módulo comum.
  const pos = n => n != null && n !== '' && Number.isFinite(Number(n)) && Number(n) > 0;
  const r2 = n => Math.round((n + Number.EPSILON) * 100) / 100;
  const pixOf = t => pos(t.promo_manual_price) ? Number(t.promo_manual_price) : pos(t.promo_price) ? Number(t.promo_price) : pos(t.credit_price) ? r2(Number(t.credit_price) / 1.05) : null;
  const own = v => !!v && [v.promo_manual_price, v.promo_price, v.credit_price, v.cost].some(pos);
  X.priceList = (products, history) => {
    const out = new Map(), add = (name, price, origin, photo = null) => {const k = String(name || '').trim().toLowerCase(); if (k && !out.has(k)) out.set(k, {name: String(name).trim(), price, origin, photo});};
    for (const p of products || []) {
      const vs = [...(p.product_variants || [])].sort((a, b) => (a.sort_order ?? 999) - (b.sort_order ?? 999));
      if (vs.length) vs.forEach(v => add(p.name + (v.name ? ' · ' + v.name : ''), pixOf(own(v) ? v : p), 'Catálogo', v.photo_url || p.photo_url)); else add(p.name, pixOf(p), 'Catálogo', p.photo_url);
    }
    for (const h of history || []) {
      const r = h.results || {}, u = pos(r.unitPrice) ? Number(r.unitPrice) : null;
      add(h.project || 'Sem nome', u == null ? null : r2(u), 'Cálculo salvo');
    }
    return [...out.values()].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  };
  let priceCache = null;
  const prices = () => priceCache || (priceCache = Promise.all([
    db.from('products').select('name,photo_url,promo_manual_price,promo_price,credit_price,product_variants(name,photo_url,sort_order,promo_manual_price,promo_price,credit_price,cost)').eq('active', true),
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
  function newOrder() {
    let rows = 1;
    modal('Lançar pedido', `<form id="np-form"><p class="hint">Digite o nome do produto e escolha na lista. O preço já vem preenchido e muda com a forma de pagamento: Pix, dinheiro e débito usam o preço Pix, crédito (até 3x) tem acréscimo e brinde não cobra. Você pode alterar o preço.</p>
      <label>Nome do cliente<input name="name" required></label>
      <label>WhatsApp<input name="phone" inputmode="tel" placeholder="(84) 99999-9999"></label>
      <label>Forma de pagamento<select name="pay"><option value="pix">Pix</option><option value="dinheiro">Dinheiro</option><option value="debito">Débito</option><option value="credito">Crédito</option><option value="brinde">Brinde</option></select></label>
      <label>Prazo de entrega<input name="deadline" type="date"></label>
      <div id="np-rows">${row(0)}</div><button type="button" id="np-add">+ Outro produto</button>
      <label>Observações<textarea name="notes" rows="2"></textarea></label>
      <p id="np-total" class="np-total">Total: ${money(0)}</p><p id="np-compare" class="muted" hidden></p>
      <p id="np-error" class="error" role="alert"></p><div class="actions"><button class="primary">Lançar pedido</button><button type="button" data-close>Voltar</button></div></form>`);
    const f = $('np-form'), method = () => f.elements.pay.value, base = {}, sur = X.surcharge();
    const items = () => Array.from({length: rows}, (_, n) => ({n, name: String(f.elements['n' + n].value).trim(), quantity: Number(f.elements['q' + n].value), price: dec(f.elements['p' + n].value)})).filter(i => i.name);
    const label = {pix: 'Pix', dinheiro: 'Dinheiro', debito: 'Débito', credito: 'Crédito até 3x', brinde: 'Brinde'};
    const total = () => {
      const it = items(), sel = it.reduce((t, i) => t + (i.quantity || 0) * (i.price || 0), 0);
      $('np-total').textContent = method() === 'brinde' ? 'Total: ' + money(0) + ' (brinde, sem cobrança)' : 'Total (' + label[method()] + '): ' + money(sel);
      const known = it.filter(i => base[i.n] != null && i.quantity > 0), c = $('np-compare');
      c.hidden = !known.length || method() === 'brinde';
      if (!c.hidden) {const pix = known.reduce((t, i) => t + i.quantity * X.unit(base[i.n], 'pix'), 0), cr = known.reduce((t, i) => t + i.quantity * X.unit(base[i.n], 'credito', sur), 0);
        c.textContent = 'Pix, dinheiro ou débito: ' + money(pix) + ' · Crédito até 3x (+' + Math.round(sur * 1000) / 10 + '%): ' + money(cr);}
    };
    const setPrice = n => {const el = f.elements['p' + n]; if (!el) return; el.readOnly = method() === 'brinde'; if (base[n] != null || method() === 'brinde') el.value = el.dataset.auto = brl(X.unit(base[n] ?? 0, method(), sur));};
    const refresh = () => {for (let n = 0; n < rows; n++) setPrice(n); total();};
    let pool = names().map(n => ({name: n, price: null, origin: 'Pedido anterior', photo: null})), found = {};
    prices().then(list => {const have = new Set(list.map(x => x.name.toLowerCase())); pool = list.concat(pool.filter(x => !have.has(x.name.toLowerCase())));});
    const hide = n => {const l = $('ns' + n); if (l) l.hidden = true;};
    const preview = (n, x) => {
      const v = $('nv' + n); if (!v) return;
      v.hidden = !x; v.innerHTML = x ? `${thumb(x)}<div><strong>${E(x.name)}</strong><div class="muted">${E(x.origin)}${x.price ? ' · Pix R$ ' + brl(x.price) + ' · Crédito R$ ' + brl(X.unit(x.price, 'credito', sur)) : ' · sem preço definido'}</div></div>` : '';
    };
    const pick = (n, x) => {
      f.elements['n' + n].value = x.name; hide(n); preview(n, x);
      const price = f.elements['p' + n];
      if (x.price && (!price.value || price.dataset.auto === price.value)) {base[n] = x.price; setPrice(n);}
      total();
    };
    const suggest = n => {
      const l = $('ns' + n), q = f.elements['n' + n].value; if (!l) return;
      const r = X.match(pool, q); found[n] = r;
      l.hidden = !r.length;
      l.innerHTML = r.map((x, i) => `<button type="button" class="np-opt" role="option" data-np-pick="${i}" data-np-row="${n}">${thumb(x)}<span class="np-info"><strong>${E(x.name)}</strong><small>${E(x.origin)}</small></span><span class="np-price">${x.price ? 'R$ ' + brl(X.unit(x.price, method(), sur)) : 'sem preço'}</span></button>`).join('');
      if (r.length) l.scrollIntoView({block: 'nearest'});
    };
    f.addEventListener('mousedown', e => {if (e.target.closest('.np-opt')) e.preventDefault();});  // mantém o foco no campo ao tocar na sugestão
    f.addEventListener('click', e => {const b = e.target.closest('.np-opt'); if (b) pick(Number(b.dataset.npRow), found[b.dataset.npRow][Number(b.dataset.npPick)]);});
    f.addEventListener('focusin', e => {const m = /^n(\d+)$/.exec(e.target.name || ''); if (m) {suggest(m[1]); e.target.closest('.np-field').scrollIntoView({block: 'start'});}});
    f.addEventListener('focusout', e => {const m = /^n(\d+)$/.exec(e.target.name || ''); if (m) setTimeout(() => hide(m[1]), 150);});
    f.addEventListener('change', e => {   // nome digitado igual a um produto conhecido: usa o preço e mostra a prévia
      const m = /^n(\d+)$/.exec(e.target.name || ''); if (!m) return;
      const hit = pool.find(x => x.name.toLowerCase() === e.target.value.trim().toLowerCase());
      if (hit) pick(Number(m[1]), hit); else preview(m[1], null);
    });
    f.addEventListener('input', e => {
      const m = /^n(\d+)$/.exec(e.target.name || ''), pm = /^p(\d+)$/.exec(e.target.name || '');
      if (pm && method() !== 'brinde') {const v = dec(e.target.value); base[pm[1]] = Number.isFinite(v) && e.target.value.trim() ? X.toBase(v, method(), sur) : null;}
      total(); if (m) suggest(m[1]);
    });
    f.elements.pay.addEventListener('change', refresh);
    $('np-add').onclick = () => {$('np-rows').insertAdjacentHTML('beforeend', row(rows++));};
    f.onsubmit = e => {
      e.preventDefault();
      const it = items().map(({n, ...i}) => i);
      act(e.submitter, async () => {
        if (it.some(i => !Number.isFinite(i.price) || i.price < 0)) throw new Error('Confira o preço de cada produto.');
        const r = await rpc('mobile_create_order', {p_name: f.elements.name.value, p_phone: f.elements.phone.value, p_payment: f.elements.pay.value, p_deadline: f.elements.deadline.value || null, p_notes: f.elements.notes.value, p_items: it});
        $('modal').close(); await load(true); toast('Pedido ' + r.number + ' lançado: ' + money(r.total) + '.');
      }, 'np-error');
    };
  }
  document.addEventListener('click', e => {
    if (e.target.closest('[data-new-order]')) return newOrder();
    const t = e.target.closest('[data-prod-sort]'); if (!t) return;
    e.preventDefault(); X.sort = t.dataset.prodSort; localStorage.setItem('lm-prod-sort', X.sort); render();
  });
})();
