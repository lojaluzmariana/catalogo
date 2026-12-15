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

  // Previsão: fila em ordem de prazo, somando o tempo que falta de cada pedido, dividida pelas horas de impressão por dia (cadastradas pelo Bob).
  Fil.hours = () => Number(Fil.profiles.__horas?.minutes) || 12;
  const openOrders = () => orders.filter(o => !['concluido', 'cancelado'].includes(o.status));
  const dayKey = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const readyOn = min => {const d = new Date(); d.setDate(d.getDate() + Math.max(0, Math.ceil(min / (Fil.hours() * 60)) - 1)); return d;};
  const dayText = d => d.toLocaleDateString('pt-BR', {weekday: 'short', day: '2-digit', month: '2-digit'});
  Fil.queueMin = () => openOrders().reduce((s, o) => s + Fil.order(o).min, 0);
  Fil.forecast = o => {
    let acc = 0;
    const q = openOrders().sort((a, b) => String(a.deadline || '9999').localeCompare(String(b.deadline || '9999')) || String(a.created_at).localeCompare(String(b.created_at)));
    for (const x of q) {acc += Fil.order(x).min; if (x.id === o.id) break;}
    return acc ? {date: readyOn(acc), late: !!o.deadline && dayKey(readyOn(acc)) > String(o.deadline).slice(0, 10)} : null;
  };
  // Previsão para um pedido novo de jobMin minutos: entra no fim da fila atual.
  Fil.readyAfter = jobMin => {const q = Fil.queueMin(), d = readyOn(q + jobMin); return {iso: dayKey(d), text: dayText(d), queue: q, unknown: openOrders().reduce((a, o) => a + Fil.order(o).missing, 0)};};
  Fil.dur = m => dur(m);
  Fil.readyText = jobMin => {
    const q = Fil.queueMin(), unknown = openOrders().reduce((s, o) => s + Fil.order(o).missing, 0);
    return `<p><strong>Pronto em:</strong> ${dayText(readyOn(q + jobMin))}<small class="hint"> · fila atual ${dur(q)} + este pedido ${dur(jobMin)} · ${Fil.hours()} h de impressão por dia${unknown ? ' · há peças na fila sem ficha, o prazo pode ser maior' : ''}</small></p>`;
  };

  // Linha mostrada nos pedidos: o que ainda falta produzir.
  Fil.line = o => {
    if (!Fil.ready) return '';
    const r = Fil.order(o);
    if (!r.min && !Object.keys(r.by).length && !r.missing) return '';
    const f = r.min ? Fil.forecast(o) : null;
    return `<p class="hint">Estimativa para o que falta: ${r.min || Object.keys(r.by).length ? Fil.text(r) : 'sem ficha'}${r.missing ? ' · ' + r.missing + (r.missing > 1 ? ' peças sem ficha' : ' peça sem ficha') : ''}</p>`
      + (f ? `<p class="${f.late ? 'error' : 'hint'}">${f.late ? 'Pode atrasar: previsão ' : 'Previsão de ficar pronto: '}${dayText(f.date)}${f.late ? ', prazo ' + String(o.deadline).slice(8, 10) + '/' + String(o.deadline).slice(5, 7) : ''}</p>` : '');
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
  // Rolos que precisam de compra: faltam gramas para os pedidos abertos, ou o saldo está abaixo de 20% do rolo.
  Fil.shopping = () => {
    const needs = openNeeds();
    return Fil.rolls.map(r => {const need = needs[r.id] || 0, short = Math.max(0, need - r.stock); return short || r.stock < r.pack * 0.2 ? {r, need, short, packs: short ? Math.ceil(short / r.pack) : 1} : null;}).filter(Boolean);
  };
  Fil.alerts = () => {
    const l = Fil.ready ? Fil.shopping() : [];
    return l.length ? `<section class="card today-notice"><h2>Filamento acabando</h2>${l.map(({r, need, short, packs}) => `<article class="today-line"><div><strong>${E(r.name)}</strong><small>Saldo ${grams(r.stock)}${need ? ' · pedidos abertos pedem ' + grams(need) : ''}${short ? ' · faltam ' + grams(short) : ' · saldo baixo'} · comprar ${packs} rolo${packs > 1 ? 's' : ''}</small></div></article>`).join('')}<div class="actions"><button class="primary" data-fil-buy>Enviar lista de compras (WhatsApp)</button><button data-go="filamento">Abrir filamento</button></div></section>` : '';
  };
  document.addEventListener('click', e => {
    if (!e.target.closest('[data-fil-buy]')) return;
    const text = 'Lista de compras (filamento)\n' + Fil.shopping().map(({r, short, packs}) => `- ${r.name}: ${packs} rolo${packs > 1 ? 's' : ''} de ${grams(r.pack)}${short ? ' (faltam ' + grams(short) + ' para os pedidos)' : ' (saldo ' + grams(r.stock) + ')'}`).join('\n');
    window.open('https://wa.me/?text=' + encodeURIComponent(text), '_blank', 'noopener');
  });
  const profileRows = () => products.flatMap(p => (p.product_variants?.length ? p.product_variants.map(v => [p.name + ' · ' + v.name, p.id + '::' + String(v.name).trim()]) : [[p.name, p.id + '::']]));

  function draw() {
    const sales = role.area === 'vendas', needs = openNeeds(), rows = profileRows();
    const rollCards = Fil.rolls.map(r => {
      const need = needs[r.id] || 0, short = need > r.stock;
      return `<article class="card"><div class="card-head"><h3>${E(r.name)}</h3><span class="badge ${short ? 'warn' : 'good'}">${short ? 'Comprar' : 'OK'}</span></div>
        <p class="muted">${E(rollDetails(r))}</p>
        <div class="row"><span>Saldo</span><strong>${grams(r.stock)}</strong></div>
        <div class="row"><span>Pedidos abertos pedem</span><strong>${grams(need)}</strong></div>
        ${short ? `<p class="error">Faltam ${grams(need - r.stock)} · ${Math.ceil((need - r.stock) / r.pack)} rolo(s) de ${grams(r.pack)}</p>` : ''}
        <div class="actions"><button data-fil-add="${E(r.id)}">Entrou rolo novo (+${grams(r.pack)})</button><button data-fil-set="${E(r.id)}">Ajustar saldo</button><button data-fil-roll-edit="${E(r.id)}">Editar</button><button class="danger" data-fil-roll-del="${E(r.id)}">Excluir</button></div></article>`;
    }).join('') || '<p class="empty">Nenhum filamento cadastrado.</p>';
    const simOptions = rows.filter(([, k]) => filled(Fil.profiles[k])).map(([l, k]) => `<option value="${E(k)}">${E(l)}</option>`).join('');
    $('view').innerHTML = (sales ? heading('Loja', 'Prazo de produção', 'Quanto tempo leva e quanto filamento gasta, para combinar o prazo com o cliente.') : heading('Produção', 'Filamento', 'Fichas das peças, saldo dos rolos e estimativas.')) + `<div id="fil-root">
      <section class="card"><h2>Quanto tempo e filamento?</h2>${simOptions ? `<label>Peça<select id="fil-sim-key">${simOptions}</select></label>
        <label>Quantidade<input id="fil-sim-qty" type="number" min="1" step="1" value="50"></label><div id="fil-sim-out" aria-live="polite"></div>` : `<p class="muted">${sales ? 'Ainda não há peça com ficha. Peça ao Bob para cadastrar.' : 'Cadastre a ficha de uma peça abaixo para simular.'}</p>`}</section>${sales ? '' : `
      ${sales ? '' : `<section class="card"><h2>Horas de impressão por dia</h2><p class="hint">Somando Aurora e Luz. Usado para prever quando cada pedido fica pronto.</p><form id="fil-hours"><label>Horas por dia<input name="h" inputmode="decimal" value="${Fil.hours()}" required></label><p id="fil-hours-error" class="error" role="alert"></p><button class="primary" type="submit">Salvar</button></form></section>`}
      <h2>Rolos</h2><div class="cards">${rollCards}</div>
      <details class="card"><summary>Cadastrar filamento</summary><form id="fil-new">${rollFields()}
        <label>Saldo inicial (g)<input name="stock" inputmode="decimal" value="1000" required></label><p id="fil-new-error" class="error" role="alert"></p><button class="primary" type="submit">Cadastrar</button></form></details>
      <details class="card"><summary>Fichas das peças (${rows.length})</summary>${rows.map(([label, key], n) => {const p = Fil.profiles[key];
        return `<div class="row"><span>${E(label)}<small class="hint"> ${filled(p) ? E(dur(p.minutes) + ' · ' + p.filaments.map(f => grams(f.gramsPerUnit) + ' ' + (roll(f.materialId)?.name || '?')).join(' + ')) + ' por un.' : 'sem ficha'}</small></span><button data-fil-edit="${n}">Editar</button></div>`;}).join('')}</details>`}</div>` + info();

    if (!sales) $('fil-root').insertAdjacentHTML('beforeend', Supplies.html());
    const sim = () => {
      if (!$('fil-sim-key')) return;
      const r = Fil.sum([{key: $('fil-sim-key').value, qty: num($('fil-sim-qty').value)}]);
      $('fil-sim-out').innerHTML = r.min || Object.keys(r.by).length
        ? `<p><strong>Tempo de impressão:</strong> ${dur(r.min)}</p>` + Object.entries(r.by).map(([id, g]) => {const s = roll(id)?.stock || 0;
            return `<p class="${!sales && g > s ? 'error' : ''}"><strong>${E(roll(id)?.name || 'Filamento')}:</strong> ${grams(g)} ${sales ? '' : ` (saldo ${grams(s)})${g > s ? ' · não chega' : ''}`}</p>`;}).join('')
        : '<p class="muted">Informe uma quantidade inteira.</p>';
      if (r.min) $('fil-sim-out').innerHTML += Fil.readyText(r.min);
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
      if (b.dataset.filRollEdit) editRoll(roll(b.dataset.filRollEdit));
      if (b.dataset.filRollDel) deleteRoll(roll(b.dataset.filRollDel), openNeeds()[b.dataset.filRollDel] || 0);
    };
    if (!sales) $('fil-hours').onsubmit = e => {
      e.preventDefault();
      const h = num(new FormData(e.target).get('h'));
      if (!(h > 0 && h <= 48)) {$('fil-hours-error').textContent = 'Informe de 1 a 48 horas.'; return;}
      act(e.submitter, async () => {await rpc('mobile_save_production_profile', {p_key: '__horas', p_minutes: h, p_filaments: []}); await Fil.load(); draw(); toast('Horas por dia salvas.');}, 'fil-hours-error');
    };
    if (!sales) $('fil-new').onsubmit = e => {
      e.preventDefault();
      const f = new FormData(e.target), price = num(f.get('price')), pack = num(f.get('pack')), stock = num(f.get('stock'));
      if (!(price >= 0 && pack > 0 && stock >= 0)) {$('fil-new-error').textContent = 'Confira preço, peso e saldo.'; return;}
      act(e.submitter, async () => {await rpc('mobile_save_filament', {p_id: null, p_brand: f.get('brand'), p_material: f.get('material'), p_color: f.get('color'), p_price: price, p_package: pack, p_stock: stock}); await Fil.load(); draw(); toast('Filamento cadastrado.');}, 'fil-new-error');
    };
  }

  // Marca, material e cor: usa o que foi cadastrado e, nos rolos antigos, tenta ler do nome ("PLA Basic · SOLEYIN").
  const rollInfo = r => ({brand: r.brand || String(r.name || '').split(' · ')[1] || '', material: r.material || (/^(PLA|PETG)\b/i.exec(r.name || '')?.[1] || 'PLA').toUpperCase(), color: r.color || ''});
  const rollDetails = r => {const i = rollInfo(r); return [i.brand || 'marca não informada', i.material, i.color || 'cor não informada', 'rolo de ' + grams(r.pack)].join(' · ');};
  const rollFields = (r = {}) => {const i = rollInfo(r), brands = [...new Set(Fil.rolls.map(x => rollInfo(x).brand).filter(Boolean))];
    return `<datalist id="fil-brands">${brands.map(b => `<option value="${E(b)}">`).join('')}</datalist>
      <label>Marca<input name="brand" list="fil-brands" maxlength="60" placeholder="Ex.: Bambu Lab, Soleyin" value="${E(i.brand)}" required></label>
      <label>Material<select name="material"><option value="PLA" ${i.material === 'PLA' ? 'selected' : ''}>PLA</option><option value="PETG" ${i.material === 'PETG' ? 'selected' : ''}>PETG</option></select></label>
      <label>Cor<input name="color" maxlength="40" placeholder="Ex.: Preto, Azul royal" value="${E(i.color)}" required></label>
      <label>Peso do rolo (g)<input name="pack" inputmode="decimal" value="${E(String(r.pack || 1000).replace('.', ','))}" required></label>
      <label>Preço do rolo (R$)<input name="price" inputmode="decimal" value="${r.price != null ? E(String(r.price).replace('.', ',')) : ''}" required></label>`;};

  function editRoll(r) {
    modal('Editar filamento', `<form id="fr-form">${rollFields(r)}<p class="hint">O saldo não muda aqui. Use "Entrou rolo novo" ou "Ajustar saldo".</p><p id="fr-error" class="error" role="alert"></p>
      <div class="actions"><button class="primary">Salvar alterações</button><button type="button" data-close>Voltar</button></div></form>`);
    $('fr-form').onsubmit = e => {
      e.preventDefault();
      const f = new FormData(e.target), price = num(f.get('price')), pack = num(f.get('pack'));
      if (!(price >= 0 && pack > 0)) {$('fr-error').textContent = 'Confira preço e peso.'; return;}
      act(e.submitter, async () => {await rpc('mobile_save_filament', {p_id: r.id, p_brand: f.get('brand'), p_material: f.get('material'), p_color: f.get('color'), p_price: price, p_package: pack}); $('modal').close(); await Fil.load(); draw(); toast('Filamento atualizado.');}, 'fr-error');
    };
  }

  function deleteRoll(r, need) {
    const used = Object.values(Fil.profiles).filter(p => filled(p) && p.filaments.some(f => f.materialId === r.id)).length;
    modal('Excluir filamento', `<p><strong>${E(r.name)}</strong> · saldo ${grams(r.stock)}</p><p>O filamento sai da lista.</p>
      ${used ? `<p class="error">${used === 1 ? '1 ficha de peça usa' : used + ' fichas de peça usam'} este filamento e vão mostrar "filamento removido" até você trocar.</p>` : ''}${need > 0 ? `<p class="error">Os pedidos abertos pedem ${grams(need)} dele.</p>` : ''}
      <p class="hint">O cadastro fica guardado no banco, só deixa de aparecer no app.</p><p id="fd-error" class="error" role="alert"></p>
      <div class="actions"><button class="danger" id="fd-ok">Excluir</button><button type="button" data-close>Voltar</button></div>`);
    $('fd-ok').onclick = e => act(e.currentTarget, async () => {await rpc('mobile_delete_filament', {p_id: r.id}); $('modal').close(); await Fil.load(); draw(); toast('Filamento excluído.');}, 'fd-error');
  }

  function editProfile(key, label, qty = 0) {
    const p = Fil.profiles[key] || {minutes: 0, filaments: []};
    const opts = sel => '<option value="">Sem filamento</option>' + Fil.rolls.map(r => `<option value="${E(r.id)}" ${r.id === sel ? 'selected' : ''}>${E(r.name)}</option>`).join('');
    const sopts = sel => '<option value="">Sem material</option>' + Supplies.options.map(m => `<option value="${E(m.id)}" ${m.id === sel ? 'selected' : ''}>${E(m.name)}</option>`).join('');
    const sslots = !Supplies.options.length ? '' : [0, 1, 2].map(n => {const s = (p.supplies || [])[n] || {}; return `<div class="row"><select name="s${n}" aria-label="Material de apoio ${n + 1}">${sopts(s.materialId)}</select>
      <input name="sq${n}" inputmode="decimal" placeholder="qtde por unidade" aria-label="Quantidade por unidade do material ${n + 1}" value="${s.qtyPerUnit || ''}"></div>`;}).join('');
    const slots = [0, 1, 2, 3].map(n => {const f = p.filaments[n] || {}; return `<div class="row"><select name="m${n}" aria-label="Filamento ${n + 1}">${opts(f.materialId)}</select>
      <input name="g${n}" inputmode="decimal" placeholder="g por unidade" aria-label="Gramas por unidade do filamento ${n + 1}" value="${f.gramsPerUnit || ''}"></div>`;}).join('');
    // "Copiar de outra peça": preenche minutos e filamentos com os de uma ficha pronta; o Bob só ajusta os números.
    const names = new Map(profileRows().map(([l, k]) => [k, l]));
    for (const o of orders) for (const i of o.items) if (!names.has(Fil.key(i))) names.set(Fil.key(i), i.name + (i.model ? ' · ' + i.model : ''));
    const copyFrom = [...names].filter(([k]) => k !== key && filled(Fil.profiles[k])).sort((a, b) => a[1].localeCompare(b[1], 'pt-BR'));
    modal('Ficha · ' + label, `<form id="fil-profile">${copyFrom.length ? `<label>Copiar de outra peça<select id="fil-copy"><option value="">Escolher…</option>${copyFrom.map(([k, l]) => `<option value="${E(k)}">${E(l)}</option>`).join('')}</select></label>` : ''}<label>Minutos de impressão por unidade<input name="min" inputmode="decimal" value="${p.minutes || ''}" placeholder="Ex.: 2" required></label>
      <p class="hint">Filamentos usados em cada unidade (até 4 cores) e as gramas de cada um.</p>${slots}<p class="hint">${Supplies.options.length ? 'Materiais de apoio usados em cada unidade, por exemplo 1 argola por chaveiro. Eles descontam do estoque na venda.' : 'Cadastre os materiais de apoio na tela Filamento para usá-los aqui.'}</p>${sslots}<p id="fil-prev" class="hint" aria-live="polite"></p><p id="fil-error" class="error" role="alert"></p><button class="primary" type="submit">Salvar ficha</button></form>`);
    // Com a quantidade do pedido à mão, mostra o total enquanto o Bob preenche.
    const preview = () => {
      const f = new FormData($('fil-profile')), min = num(f.get('min'));
      const by = [0, 1, 2, 3].map(n => [f.get('m' + n), num(f.get('g' + n))]).filter(([id, g]) => id && g > 0);
      $('fil-prev').textContent = qty > 0 && min >= 0 && f.get('min') !== '' ? `Para ${qty} un.: ${dur(min * qty)}${by.map(([id, g]) => ' · ' + grams(g * qty) + ' ' + (roll(id)?.name || '')).join('')}` : '';
    };
    if (qty > 0) {$('fil-profile').oninput = preview; preview();}
    $('fil-copy')?.addEventListener('change', e => {
      const s = Fil.profiles[e.target.value], f = $('fil-profile'); if (!s) return;
      f.elements.min.value = s.minutes || '';
      for (let n = 0; n < 4; n++) {const x = s.filaments[n]; f.elements['m' + n].value = x ? x.materialId : ''; f.elements['g' + n].value = x ? x.gramsPerUnit : '';}
      for (let n = 0; n < 3 && f.elements['s' + n]; n++) {const x = (s.supplies || [])[n]; f.elements['s' + n].value = x ? x.materialId : ''; f.elements['sq' + n].value = x ? x.qtyPerUnit : '';}
      f.dispatchEvent(new Event('input', {bubbles: true}));
    });
    $('fil-profile').onsubmit = e => {
      e.preventDefault();
      const f = new FormData(e.target), minutes = num(f.get('min')), filaments = [];
      for (let n = 0; n < 4; n++) {const id = f.get('m' + n), g = num(f.get('g' + n)); if (id) filaments.push({materialId: id, gramsPerUnit: g});}
      if (!(minutes >= 0) || filaments.some(x => !(x.gramsPerUnit > 0))) {$('fil-error').textContent = 'Informe os minutos e as gramas de cada filamento escolhido.'; return;}
      const supplies = [];
      for (let n = 0; n < 3 && f.get('s' + n) !== null; n++) {const id = f.get('s' + n); if (id) supplies.push({materialId: id, qtyPerUnit: num(f.get('sq' + n))});}
      if (supplies.some(x => !(x.qtyPerUnit > 0))) {$('fil-error').textContent = 'Informe a quantidade por unidade de cada material de apoio escolhido.'; return;}
      act(e.submitter, async () => {await rpc('mobile_save_production_profile', {p_key: key, p_minutes: minutes, p_filaments: filaments, p_supplies: supplies}); await Fil.load(); $('modal').close(); route === 'filamento' ? draw() : render(); toast('Ficha salva.');}, 'fil-error');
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
      await Promise.all([Fil.load(), Supplies.load().catch(() => {})]);
      draw();
    } catch (e) {$('view').innerHTML = heading('Produção', 'Filamento') + `<p class="empty">${E(missing(e))}</p><button data-go="producao">Voltar à produção</button>`;}
  };
})();
