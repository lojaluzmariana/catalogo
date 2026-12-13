/* Filamento: ficha de cada peça (g e min por unidade), saldo dos rolos e estimativa por pedido.
   Dados no Supabase (funções em Instalar_Filamento_Producao.sql). Sem o SQL instalado, o app segue normal, sem estimativas. */
(() => {
  'use strict';
  const Fil = window.Filament = {rolls: [], profiles: {}, ready: false};
  const num = v => Number(String(v ?? '').trim().replace(',', '.'));
  const grams = n => Number(n || 0).toLocaleString('pt-BR', {maximumFractionDigits: 1}) + ' g';
  const dur = min => {const m = Math.round(min), h = Math.floor(m / 60); return h ? h + ' h' + (m % 60 ? ' ' + m % 60 + ' min' : '') : m + ' min';};
  const roll = id => Fil.rolls.find(r => r.id === String(id));
  const filled = p => p && (p.minutes > 0 || p.filaments.length);
  const missing = e => /PGRST202|does not exist|schema cache/i.test(e?.message || '') ? 'Falta instalar o Instalar_Filamento_Producao.sql no Supabase.' : errorMessage(e);
  let products = [];

  // Mesma chave das fichas do painel: id do produto + modelo. Itens sem produto (avulsos) não têm ficha.
  Fil.key = i => (i.product_id || 'nome:' + String(i.name || '').trim()) + '::' + String(i.model || '').trim();

  Fil.load = async () => {
    [Fil.rolls, Fil.profiles] = await Promise.all([rpc('mobile_filaments'), rpc('mobile_production_profiles')]);
    Fil.ready = true;
  };

  // entries: [{key, qty}] -> tempo total, gramas por filamento e quantos itens estão sem ficha.
  Fil.sum = entries => {
    const r = {min: 0, by: {}, missing: 0};
    for (const {key, qty} of entries) {
      if (!(qty > 0)) continue;
      const p = Fil.profiles[key];
      if (!filled(p)) {r.missing++; continue;}
      r.min += p.minutes * qty;
      for (const f of p.filaments) r.by[f.materialId] = (r.by[f.materialId] || 0) + f.gramsPerUnit * qty;
    }
    return r;
  };
  Fil.order = o => Fil.sum(o.items.map(i => ({key: Fil.key(i), qty: Number(i.quantity) - MobileFeatures.done(o, i)})));
  Fil.text = r => [dur(r.min), ...Object.entries(r.by).map(([id, g]) => grams(g) + ' ' + E(roll(id)?.name || 'filamento removido'))].join(' · ');

  // Linha mostrada nos pedidos: o que ainda falta produzir.
  Fil.line = o => {
    if (!Fil.ready) return '';
    const r = Fil.order(o);
    if (!r.min && !Object.keys(r.by).length && !r.missing) return '';
    return `<p class="hint">Estimativa para o que falta: ${r.min || Object.keys(r.by).length ? Fil.text(r) : 'sem ficha'}${r.missing ? ' · ' + r.missing + (r.missing > 1 ? ' peças sem ficha' : ' peça sem ficha') : ''}</p>`;
  };

  // Chamada depois de salvar a quantidade pronta: delta > 0 desconta do rolo, delta < 0 devolve.
  Fil.consume = async (order, item, delta) => {
    const key = Fil.key(item), p = Fil.profiles[key];
    if (!Fil.ready || !delta || !p?.filaments.length || item.stock || item.supplier_received || order.fulfillment?.[C.key(item)]?.alreadyProduced) return;
    const result = await rpc('mobile_filament_stock', {p_items: p.filaments.map(f => ({id: f.materialId, grams: -f.gramsPerUnit * delta}))});
    for (const s of result) {const r = roll(s.id); if (r) r.stock = s.stock;}
  };

  // Botão em cada peça da linha de produção: informa (ou edita) filamento, gramas e tempo na hora.
  Fil.itemButton = (o, i) => !Fil.ready ? '' :
    `<button data-fil-ficha="${E(i.id)}" data-id="${E(o.id)}">${filled(Fil.profiles[Fil.key(i)]) ? 'Editar ficha (filamento e tempo)' : 'Informar filamento e tempo'}</button>`;
  // Aviso no topo da produção: quantas peças dos pedidos abertos ainda não têm ficha.
  Fil.pending = list => {
    if (!Fil.ready) return '';
    const n = list.reduce((s, o) => s + o.items.filter(i => Number(i.quantity) > MobileFeatures.done(o, i) && !filled(Fil.profiles[Fil.key(i)])).length, 0);
    return n ? `<p class="hint"><strong>${n} ${n > 1 ? 'peças sem ficha' : 'peça sem ficha'}.</strong> Toque em "Informar filamento e tempo" na peça para calcular o prazo e dar baixa no rolo.</p>` : '';
  };
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-fil-ficha]'); if (!b) return;
    const o = orders.find(x => x.id === b.dataset.id), i = o?.items.find(x => x.id === b.dataset.filFicha);
    if (!i || !Fil.ready) return;
    editProfile(Fil.key(i), i.name + (i.model ? ' · ' + i.model : ''), Math.max(0, Number(i.quantity) - MobileFeatures.done(o, i)));
  });

  const openNeeds = () => {
    const by = {};
    for (const o of orders) if (!['concluido', 'cancelado'].includes(o.status)) for (const [id, g] of Object.entries(Fil.order(o).by)) by[id] = (by[id] || 0) + g;
    return by;
  };
  const profileRows = () => products.flatMap(p => (p.product_variants?.length ? p.product_variants.map(v => [p.name + ' · ' + v.name, p.id + '::' + String(v.name).trim()]) : [[p.name, p.id + '::']]));

  function draw() {
    const sales = role.area === 'vendas', needs = openNeeds(), rows = profileRows();
    const rollCards = Fil.rolls.map(r => {
      const need = needs[r.id] || 0, short = need > r.stock;
      return `<article class="card"><div class="card-head"><h3>${E(r.name)}</h3><span class="badge ${short ? 'warn' : 'good'}">${short ? 'Comprar' : 'OK'}</span></div>
        <div class="row"><span>Saldo</span><strong>${grams(r.stock)}</strong></div>
        <div class="row"><span>Pedidos abertos pedem</span><strong>${grams(need)}</strong></div>
        ${short ? `<p class="error">Faltam ${grams(need - r.stock)} · ${Math.ceil((need - r.stock) / r.pack)} rolo(s) de ${grams(r.pack)}</p>` : ''}
        <div class="actions"><button data-fil-add="${E(r.id)}">Entrou rolo novo (+${grams(r.pack)})</button><button data-fil-set="${E(r.id)}">Ajustar saldo</button></div></article>`;
    }).join('') || '<p class="empty">Nenhum filamento cadastrado.</p>';
    const simOptions = rows.filter(([, k]) => filled(Fil.profiles[k])).map(([l, k]) => `<option value="${E(k)}">${E(l)}</option>`).join('');
    $('view').innerHTML = (sales ? heading('Loja', 'Prazo de produção', 'Quanto tempo leva e quanto filamento gasta, para combinar o prazo com o cliente.') : heading('Produção', 'Filamento', 'Fichas das peças, saldo dos rolos e estimativas.')) + `<div id="fil-root">
      <section class="card"><h2>Quanto tempo e filamento?</h2>${simOptions ? `<label>Peça<select id="fil-sim-key">${simOptions}</select></label>
        <label>Quantidade<input id="fil-sim-qty" type="number" min="1" step="1" value="50"></label><div id="fil-sim-out" aria-live="polite"></div>` : `<p class="muted">${sales ? 'Ainda não há peça com ficha. Peça ao Bob para cadastrar.' : 'Cadastre a ficha de uma peça abaixo para simular.'}</p>`}</section>${sales ? '' : `
      <h2>Rolos</h2><div class="cards">${rollCards}</div>
      <details class="card"><summary>Cadastrar filamento</summary><form id="fil-new"><label>Tipo e cor<input name="name" maxlength="80" placeholder="Ex.: PLA Preto" required></label>
        <label>Preço do rolo (R$)<input name="price" inputmode="decimal" required></label><label>Peso do rolo (g)<input name="pack" inputmode="decimal" value="1000" required></label>
        <label>Saldo inicial (g)<input name="stock" inputmode="decimal" value="1000" required></label><p id="fil-new-error" class="error" role="alert"></p><button class="primary" type="submit">Cadastrar</button></form></details>
      <details class="card"><summary>Fichas das peças (${rows.length})</summary>${rows.map(([label, key], n) => {const p = Fil.profiles[key];
        return `<div class="row"><span>${E(label)}<small class="hint"> ${filled(p) ? E(dur(p.minutes) + ' · ' + p.filaments.map(f => grams(f.gramsPerUnit) + ' ' + (roll(f.materialId)?.name || '?')).join(' + ')) + ' por un.' : 'sem ficha'}</small></span><button data-fil-edit="${n}">Editar</button></div>`;}).join('')}</details>`}</div>` + info();

    const sim = () => {
      if (!$('fil-sim-key')) return;
      const r = Fil.sum([{key: $('fil-sim-key').value, qty: num($('fil-sim-qty').value)}]);
      $('fil-sim-out').innerHTML = r.min || Object.keys(r.by).length
        ? `<p><strong>Tempo de impressão:</strong> ${dur(r.min)}</p>` + Object.entries(r.by).map(([id, g]) => {const s = roll(id)?.stock || 0;
            return `<p class="${!sales && g > s ? 'error' : ''}"><strong>${E(roll(id)?.name || 'Filamento')}:</strong> ${grams(g)} ${sales ? '' : ` (saldo ${grams(s)})${g > s ? ' · não chega' : ''}`}</p>`;}).join('')
        : '<p class="muted">Informe uma quantidade inteira.</p>';
    };
    sim();
    $('fil-root').oninput = e => {if (e.target.id === 'fil-sim-key' || e.target.id === 'fil-sim-qty') sim();};
    $('fil-root').onclick = e => {
      const b = e.target.closest('button'); if (!b) return;
      const add = b.dataset.filAdd, set = b.dataset.filSet, edit = b.dataset.filEdit;
      if (add) act(b, async () => {const r = roll(add); await rpc('mobile_filament_stock', {p_items: [{id: add, grams: r.pack}]}); await Fil.load(); draw(); toast('Saldo atualizado.');});
      if (set) {
        const v = prompt('Saldo atual do rolo, em gramas:', roll(set).stock), g = num(v);
        if (v === null) return;
        if (!(g >= 0)) return toast('Informe um valor em gramas, de 0 para cima.');
        act(b, async () => {await rpc('mobile_filament_stock', {p_items: [{id: set, grams: g}], p_set: true}); await Fil.load(); draw(); toast('Saldo atualizado.');});
      }
      if (edit !== undefined) editProfile(rows[edit][1], rows[edit][0]);
    };
    if (!sales) $('fil-new').onsubmit = e => {
      e.preventDefault();
      const f = new FormData(e.target), price = num(f.get('price')), pack = num(f.get('pack')), stock = num(f.get('stock'));
      if (!(price >= 0 && pack > 0 && stock >= 0)) {$('fil-new-error').textContent = 'Confira preço, peso e saldo.'; return;}
      act(e.submitter, async () => {await rpc('mobile_add_filament', {p_name: f.get('name'), p_price: price, p_package: pack, p_stock: stock}); await Fil.load(); draw(); toast('Filamento cadastrado.');}, 'fil-new-error');
    };
  }

  function editProfile(key, label, qty = 0) {
    const p = Fil.profiles[key] || {minutes: 0, filaments: []};
    const opts = sel => '<option value="">Sem filamento</option>' + Fil.rolls.map(r => `<option value="${E(r.id)}" ${r.id === sel ? 'selected' : ''}>${E(r.name)}</option>`).join('');
    const slots = [0, 1, 2, 3].map(n => {const f = p.filaments[n] || {}; return `<div class="row"><select name="m${n}" aria-label="Filamento ${n + 1}">${opts(f.materialId)}</select>
      <input name="g${n}" inputmode="decimal" placeholder="g por unidade" aria-label="Gramas por unidade do filamento ${n + 1}" value="${f.gramsPerUnit || ''}"></div>`;}).join('');
    modal('Ficha · ' + label, `<form id="fil-profile"><label>Minutos de impressão por unidade<input name="min" inputmode="decimal" value="${p.minutes || ''}" placeholder="Ex.: 2" required></label>
      <p class="hint">Filamentos usados em cada unidade (até 4 cores) e as gramas de cada um.</p>${slots}<p id="fil-prev" class="hint" aria-live="polite"></p><p id="fil-error" class="error" role="alert"></p><button class="primary" type="submit">Salvar ficha</button></form>`);
    // Com a quantidade do pedido à mão, mostra o total enquanto o Bob preenche.
    const preview = () => {
      const f = new FormData($('fil-profile')), min = num(f.get('min'));
      const by = [0, 1, 2, 3].map(n => [f.get('m' + n), num(f.get('g' + n))]).filter(([id, g]) => id && g > 0);
      $('fil-prev').textContent = qty > 0 && min >= 0 && f.get('min') !== '' ? `Para ${qty} un.: ${dur(min * qty)}${by.map(([id, g]) => ' · ' + grams(g * qty) + ' ' + (roll(id)?.name || '')).join('')}` : '';
    };
    if (qty > 0) {$('fil-profile').oninput = preview; preview();}
    $('fil-profile').onsubmit = e => {
      e.preventDefault();
      const f = new FormData(e.target), minutes = num(f.get('min')), filaments = [];
      for (let n = 0; n < 4; n++) {const id = f.get('m' + n), g = num(f.get('g' + n)); if (id) filaments.push({materialId: id, gramsPerUnit: g});}
      if (!(minutes >= 0) || filaments.some(x => !(x.gramsPerUnit > 0))) {$('fil-error').textContent = 'Informe os minutos e as gramas de cada filamento escolhido.'; return;}
      act(e.submitter, async () => {await rpc('mobile_save_production_profile', {p_key: key, p_minutes: minutes, p_filaments: filaments}); await Fil.load(); $('modal').close(); route === 'filamento' ? draw() : render(); toast('Ficha salva.');}, 'fil-error');
    };
  }

  Fil.render = async () => {
    $('view').innerHTML = heading('Produção', 'Filamento') + '<p class="empty">Carregando…</p>';
    try {
      if (!products.length) {
        const r = await db.from('products').select('id,name,product_variants(name)').eq('active', true).order('name');
        if (r.error) throw r.error;
        products = r.data || [];
      }
      await Fil.load();
      draw();
    } catch (e) {$('view').innerHTML = heading('Produção', 'Filamento') + `<p class="empty">${E(missing(e))}</p><button data-go="producao">Voltar à produção</button>`;}
  };
})();
