// Materiais de apoio (argola de chaveiro, embalagem, sacolas...): saldo, mínimo para avisar e lista de compras. Só a área de produção.
(() => {
  'use strict';
  const S = window.Supplies = {list: []};
  const num = v => Number(String(v ?? '').trim().replace(/\./g, '').replace(',', '.'));
  const qty = (n, u) => Number(n || 0).toLocaleString('pt-BR', {maximumFractionDigits: 2}) + ' ' + (u || 'un');
  const find = id => S.list.find(m => m.id === id);
  const low = m => Number(m.min) > 0 && Number(m.stock) <= Number(m.min);
  S.options = [];
  S.fmt = qty;
  S.name = id => S.options.find(m => m.id === id)?.name || 'material removido';
  S.unit = id => S.options.find(m => m.id === id)?.unit || 'un';
  // O que as fichas das peças pedem para estes itens ({product_id, name, model, quantity}): [{id, name, unit, qty}].
  S.plan = items => {
    const by = {};
    for (const i of items) {const q = Number(i.quantity) || 0; for (const s of (Filament.profiles[Filament.key(i)]?.supplies || [])) by[s.materialId] = (by[s.materialId] || 0) + s.qtyPerUnit * q;}
    return Object.entries(by).filter(([, q]) => q > 0).map(([id, q]) => ({id, name: S.name(id), unit: S.unit(id), qty: q}));
  };
  S.load = async () => {
    S.options = (await rpc('mobile_supply_options')) || [];
    S.list = role?.area === 'vendas' ? [] : (await rpc('mobile_supplies')) || [];
    S.redraw();
  };
  S.redraw = () => {const r = $('sup-root'); if (r) r.outerHTML = S.html();};
  const fields = (m = {}) => `<label>Nome<input name="name" required maxlength="80" autocomplete="off" placeholder="Ex.: Argola de chaveiro" value="${E(m.name || '')}"></label>
    <label>Unidade<select name="unit">${['un', 'm', 'g', 'ml'].map(u => `<option${(m.unit || 'un') === u ? ' selected' : ''}>${u}</option>`).join('')}</select></label>
    <label>Quantidade por pacote<input name="pack" inputmode="decimal" required value="${m.pack != null ? E(String(Number(m.pack)).replace('.', ',')) : ''}" placeholder="Ex.: 100"></label>
    <label>Preço do pacote (R$)<input name="price" inputmode="decimal" required value="${m.price != null ? E(Number(m.price).toFixed(2).replace('.', ',')) : ''}" placeholder="0,00"></label>
    ${m.id ? '' : '<label>Saldo inicial<input name="stock" inputmode="decimal" value="0"></label>'}
    <label>Avisar quando chegar a<input name="min" inputmode="decimal" value="${m.min != null ? E(String(Number(m.min)).replace('.', ',')) : '0'}"></label>`;
  const save = (form, id, errId) => {
    const f = new FormData(form), pack = num(f.get('pack')), price = num(f.get('price')), stock = f.has('stock') ? num(f.get('stock')) : 0, min = num(f.get('min') || 0);
    if (!(pack > 0 && price >= 0 && stock >= 0 && min >= 0)) {$(errId).textContent = 'Confira pacote, preço, saldo e mínimo.'; return null;}
    return rpc('mobile_save_supply', {p_id: id, p_name: f.get('name'), p_unit: f.get('unit'), p_package: pack, p_price: price, p_stock: stock, p_min: min});
  };
  S.html = () => {
    const cards = S.list.map(m => `<article class="card"><div class="card-head"><h3>${E(m.name)}</h3><span class="badge ${low(m) ? 'warn' : 'good'}">${low(m) ? 'Comprar' : 'OK'}</span></div>
      <div class="row"><span>Saldo</span><strong>${qty(m.stock, m.unit)}</strong></div>
      <div class="row"><span>Avisar quando chegar a</span><strong>${Number(m.min) > 0 ? qty(m.min, m.unit) : 'não definido'}</strong></div>
      <p class="muted">Pacote de ${qty(m.pack, m.unit)} por ${money(m.price)} · ${money(m.cost)} cada</p>${m.auto ? '<p class="hint">O painel desconta este material em toda venda.</p>' : ''}
      <div class="actions"><button data-sup-add="${E(m.id)}">Entrou${Number(m.pack) > 1 ? ' (+' + qty(m.pack, m.unit) + ')' : ''}</button><button data-sup-set="${E(m.id)}">Ajustar saldo</button><button data-sup-edit="${E(m.id)}">Editar</button><button class="danger" data-sup-del="${E(m.id)}">Excluir</button></div></article>`).join('')
      || '<p class="empty">Nenhum material de apoio cadastrado.</p>';
    return `<div id="sup-root"><h2>Materiais de apoio</h2><p class="hint">Argolas, embalagens, sacolas e outros itens que apoiam a venda. Registre o saldo e o mínimo para o app avisar na hora de comprar.</p>
      <div class="cards">${cards}</div>
      <details class="card"><summary>Cadastrar material de apoio</summary><form id="sup-new">${fields()}<p id="sup-new-error" class="error" role="alert"></p><button class="primary" type="submit">Cadastrar</button></form></details></div>`;
  };
  S.alerts = () => {
    const l = S.list.filter(low); if (!l.length) return '';
    return `<section class="card today-notice"><h2>Materiais de apoio acabando</h2>${l.map(m => `<article class="today-line"><div><strong>${E(m.name)}</strong><small>Saldo ${qty(m.stock, m.unit)} · aviso em ${qty(m.min, m.unit)}</small></div></article>`).join('')}
      <div class="actions"><button type="button" data-sup-buy>Enviar lista de compras</button></div></section>`;
  };
  const refresh = msg => async () => {await S.load(); toast(msg);};
  document.addEventListener('submit', e => {
    if (e.target.id === 'sup-new') {e.preventDefault(); const p = save(e.target, null, 'sup-new-error'); if (p) act(e.submitter, async () => {await p; await S.load(); toast('Material cadastrado.');}, 'sup-new-error');}
    if (e.target.id === 'sup-edit') {e.preventDefault(); const p = save(e.target, e.target.dataset.id, 'sup-edit-error'); if (p) act(e.submitter, async () => {await p; $('modal').close(); await S.load(); toast('Material salvo.');}, 'sup-edit-error');}
  });
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-sup-add],[data-sup-set],[data-sup-edit],[data-sup-del],[data-sup-buy]'); if (!b) return;
    if (b.matches('[data-sup-buy]')) {
      const text = 'Lista de compras (materiais de apoio)\n' + S.list.filter(low).map(m => `- ${m.name}: comprar 1 pacote de ${qty(m.pack, m.unit)} (saldo ${qty(m.stock, m.unit)})`).join('\n');
      return void window.open('https://wa.me/?text=' + encodeURIComponent(text), '_blank', 'noopener');
    }
    const m = find(b.dataset.supAdd || b.dataset.supSet || b.dataset.supEdit || b.dataset.supDel); if (!m) return;
    if (b.dataset.supAdd) {
      const v = prompt('Quanto entrou no estoque? (' + m.unit + ')', String(Number(m.pack)).replace('.', ',')), q = num(v);
      if (v === null) return; if (!(q > 0)) return toast('Informe uma quantidade maior que zero.');
      act(b, async () => {await rpc('mobile_supply_stock', {p_id: m.id, p_qty: q}); await refresh('Saldo atualizado.')();});
    }
    if (b.dataset.supSet) {
      const v = prompt('Saldo atual de "' + m.name + '" (' + m.unit + '):', String(Number(m.stock)).replace('.', ',')), q = num(v);
      if (v === null) return; if (!(q >= 0)) return toast('Informe um valor de 0 para cima.');
      act(b, async () => {await rpc('mobile_supply_stock', {p_id: m.id, p_qty: q, p_set: true}); await refresh('Saldo atualizado.')();});
    }
    if (b.dataset.supEdit) {
      modal('Editar material', `<form id="sup-edit" data-id="${E(m.id)}">${fields(m)}<p class="hint">O saldo muda por "Entrou" e "Ajustar saldo".</p><p id="sup-edit-error" class="error" role="alert"></p><div class="actions"><button class="primary">Salvar</button><button type="button" data-close>Voltar</button></div></form>`);
    }
    if (b.dataset.supDel) {
      modal('Excluir material', `<p>Excluir <strong>${E(m.name)}</strong>? Ele some da lista e dos avisos. O saldo atual é ${qty(m.stock, m.unit)}.</p><p id="sup-del-error" class="error" role="alert"></p><div class="actions"><button id="sup-del-ok" class="danger">Excluir</button><button type="button" data-close>Voltar</button></div>`);
      $('sup-del-ok').onclick = ev => act(ev.currentTarget, async () => {await rpc('mobile_delete_supply', {p_id: m.id}); $('modal').close(); await refresh('Material excluído.')();}, 'sup-del-error');
    }
  });
})();
