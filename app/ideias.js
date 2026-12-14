// Ideias de clientes: o caderno de pedidos de coisas novas (medidas, prazo combinado e valor falado).
(() => {
  'use strict';
  const I = window.Ideas = {list: []};
  const ST = {nova: 'Nova', em_estudo: 'Em estudo', virou_pedido: 'Virou venda', descartada: 'Descartada'};
  const dec = v => String(v || '').trim() ? Number(String(v).replace(/\./g, '').replace(',', '.')) : null;
  const num = v => String(v).replace('.', ',');
  const day = d => d ? d.split('-').reverse().join('/') : '';
  const age = i => {const n = Math.floor((Date.now() - new Date(i.created_at).getTime()) / 864e5); return n < 1 ? 'hoje' : n === 1 ? 'há 1 dia' : 'há ' + n + ' dias';};
  const open = () => I.list.filter(i => i.status === 'nova' || i.status === 'em_estudo').sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
  I.open = open;
  I.load = async () => {I.list = (await rpc('mobile_ideas')) || []; I.render();};

  const card = i => {
    const closed = i.status === 'virou_pedido' || i.status === 'descartada', wa = String(i.whatsapp || '').replace(/\D/g, '');
    const line = (k, v) => v ? `<p class="hint"><strong>${k}:</strong> ${E(v)}</p>` : '';
    return `<article class="card idea"><div class="today-line"><div><strong>${E(i.customer_name)}</strong><br><span class="muted">${age(i)} · ${ST[i.status]}</span></div></div>
      <p>${E(i.description)}</p>${line('Medidas', i.measures)}${line('Prazo combinado', day(i.agreed_deadline))}${line('Valor falado', i.quoted_price != null ? money(i.quoted_price) : '')}${line('Observações', i.notes)}
      <div class="actions">${closed ? `<button type="button" data-idea-st="nova" data-id="${i.id}">Reabrir</button>`
        : `<button type="button" class="primary" data-idea-sell="${i.id}">Virar venda</button>
           <button type="button" data-idea-st="${i.status === 'nova' ? 'em_estudo' : 'nova'}" data-id="${i.id}">${i.status === 'nova' ? 'Marcar em estudo' : 'Voltar para nova'}</button>`}
        ${wa && !closed ? `<a class="link" href="https://wa.me/${wa.length <= 11 ? '55' : ''}${wa}" target="_blank" rel="noopener">WhatsApp</a>` : ''}
        <button type="button" data-idea-edit="${i.id}">Editar</button>${closed ? '' : `<button type="button" data-idea-st="descartada" data-id="${i.id}">Descartar</button>`}</div></article>`;
  };
  I.render = () => {
    const p = $('ideas-module'); if (!p) return;
    const o = open(), c = I.list.filter(i => !o.includes(i)).slice(0, 15);
    p.innerHTML = `<p class="hint">Anote aqui o que o cliente pediu e ainda não fazemos: medidas, prazo combinado e valor falado. Quando fechar, toque em "Virar venda".</p>
      <div class="actions"><button type="button" class="primary" data-idea-new>+ Nova ideia</button></div>
      ${o.length ? o.map(card).join('') : '<p class="empty">Nenhuma ideia esperando resposta.</p>'}
      ${c.length ? `<details class="card"><summary>Encerradas (${c.length})</summary>${c.map(card).join('')}</details>` : ''}`;
  };
  // Card do Hoje: ideias que ainda esperam resposta ao cliente.
  I.card = () => {
    const o = open(); if (!o.length) return '';
    return `<section class="card today-notice"><h2>Ideias esperando resposta</h2><p class="hint">${o.length} ${o.length === 1 ? 'ideia' : 'ideias'} de cliente sem resposta final.</p>
      ${o.slice(0, 3).map(i => `<article class="today-line"><div><strong>${E(i.customer_name)}</strong><br><span class="muted">${E(i.description.slice(0, 60))} · ${age(i)}</span></div></article>`).join('')}
      ${o.length > 3 ? `<p class="muted">e mais ${o.length - 3}</p>` : ''}<a class="link" href="#orcamentos" data-idea-open>Abrir ideias</a></section>`;
  };
  const form = i => {
    i = i || {};
    modal(i.id ? 'Editar ideia' : 'Nova ideia', `<form id="idea-form">
      <label>Nome do cliente<input name="name" autocomplete="off" required value="${E(i.customer_name || '')}"></label>
      <label>WhatsApp<input name="phone" inputmode="tel" placeholder="(84) 99999-9999" value="${E(i.whatsapp || '')}"></label>
      <label>O que o cliente quer<textarea name="desc" rows="3" required>${E(i.description || '')}</textarea></label>
      <label>Medidas<input name="measures" placeholder="Ex.: 12 x 8 cm" value="${E(i.measures || '')}"></label>
      <label>Prazo combinado<input name="deadline" type="date" value="${E(i.agreed_deadline || '')}"></label>
      <label>Valor já falado (R$)<input name="price" inputmode="decimal" placeholder="0,00" value="${i.quoted_price != null ? num(Number(i.quoted_price).toFixed(2)) : ''}"></label>
      <label>Observações<textarea name="notes" rows="2">${E(i.notes || '')}</textarea></label>
      <p id="idea-error" class="error" role="alert"></p><div class="actions"><button class="primary">Salvar</button><button type="button" data-close>Voltar</button></div></form>`);
    $('idea-form').onsubmit = e => {
      e.preventDefault(); const f = e.target.elements, price = dec(f.price.value);
      act(e.submitter, async () => {
        if (price != null && (!Number.isFinite(price) || price < 0)) throw new Error('Confira o valor falado.');
        await rpc('mobile_save_idea', {p_id: i.id || null, p_name: f.name.value, p_phone: f.phone.value, p_desc: f.desc.value, p_measures: f.measures.value, p_deadline: f.deadline.value || null, p_price: price, p_notes: f.notes.value});
        $('modal').close(); await I.load(); toast('Ideia salva.');
      }, 'idea-error');
    };
  };
  const setStatus = (id, s) => rpc('mobile_idea_status', {p_id: id, p_status: s}).then(() => I.load());
  document.addEventListener('click', e => {
    const t = e.target.closest('[data-idea-new],[data-idea-edit],[data-idea-st],[data-idea-sell],[data-idea-open]'); if (!t) return;
    if (t.matches('[data-idea-open]')) {I.pending = true; return;}
    e.preventDefault();
    if (t.matches('[data-idea-new]')) return form();
    if (t.matches('[data-idea-edit]')) return form(I.list.find(x => x.id === t.dataset.ideaEdit));
    if (t.matches('[data-idea-st]')) return act(t, () => setStatus(t.dataset.id, t.dataset.ideaSt));
    const i = I.list.find(x => x.id === t.dataset.ideaSell); if (!i) return;
    OrderExtras.newOrder({name: i.customer_name, phone: i.whatsapp, deadline: i.agreed_deadline, price: i.quoted_price,
      product: i.description.slice(0, 80), notes: [i.measures && 'Medidas: ' + i.measures, i.notes].filter(Boolean).join(' · '), onDone: () => setStatus(i.id, 'virou_pedido')});
  });
})();
