// Editar e cancelar pedido (Bob e Helena). Precisa de Instalar_Editar_Cancelar_Pedido.sql no Supabase.
(() => {
  const OE = window.OrderEdit = {};
  const open = o => !['concluido', 'cancelado'].includes(o.status);
  OE.buttons = o => open(o) ? `<button data-edit-order="${E(o.id)}">Editar pedido</button><button class="danger" data-cancel-order="${E(o.id)}">Cancelar pedido</button>` : '';

  function edit(o) {
    const items = o.items.filter(i => !i.stock && !i.supplier_received).map(i =>
      `<label>${E(i.name)}${i.model ? ' · ' + E(i.model) : ''} (quantidade)<input name="q_${E(i.id)}" type="number" min="1" step="1" inputmode="numeric" value="${Number(i.quantity)}" required></label>`).join('');
    modal('Editar pedido ' + o.number, `<form id="oe-form"><label>Nome do cliente<input name="name" value="${E(o.name)}" required></label>
      <label>WhatsApp<input name="phone" inputmode="tel" value="${E(o.phone || '')}"></label>
      <label>Prazo<input name="deadline" type="date" value="${E(String(o.deadline || '').slice(0, 10))}"></label>
      <label>Observações<textarea name="notes" rows="3">${E(o.observations || '')}</textarea></label>
      ${items}<p class="hint">Mudar a quantidade ajusta o total pelo preço de cada peça. Para tirar uma peça, cancele o pedido.</p>
      <p id="oe-error" class="error" role="alert"></p><div class="actions"><button class="primary">Salvar alterações</button><button type="button" data-close>Voltar</button></div></form>`);
    $('oe-form').onsubmit = e => {
      e.preventDefault();
      const f = new FormData(e.target);
      act(e.submitter, async () => {
        const r = await rpc('mobile_edit_order', {p_order: o.id, p_expected_updated_at: o.updated_at || null, p_name: f.get('name'), p_phone: f.get('phone'),
          p_deadline: f.get('deadline') || null, p_notes: f.get('notes'),
          p_items: o.items.filter(i => f.has('q_' + i.id)).map(i => ({id: i.id, quantity: Number(f.get('q_' + i.id))}))});
        $('modal').close(); await load(true);
        toast(r.total_delta ? 'Pedido atualizado. Total ajustado em ' + money(r.total_delta) + '.' : 'Pedido atualizado.');
      }, 'oe-error');
    };
  }

  function cancel(o) {
    const got = MobileFeatures.balance(o).received;
    modal('Cancelar pedido ' + o.number, `<form id="oc-form"><p><strong>${E(o.name)}</strong> · ${money(o.total)}</p>
      <p>O pedido sai da lista e a entrega em aberto é cancelada. O filamento já gasto não volta para o rolo.</p>
      ${got > 0 ? `<p class="error">Este pedido já recebeu ${money(got)}. Devolva ou ajuste o valor no Caixa do painel antes de cancelar.</p>` : ''}
      <label>Motivo (opcional)<input name="reason" placeholder="Ex.: não conseguimos atender"></label>
      <p id="oc-error" class="error" role="alert"></p><div class="actions"><button class="danger">Confirmar cancelamento</button><button type="button" data-close>Voltar</button></div></form>`);
    $('oc-form').onsubmit = e => {
      e.preventDefault();
      act(e.submitter, async () => {
        await rpc('mobile_cancel_order', {p_order: o.id, p_expected_updated_at: o.updated_at || null, p_reason: new FormData(e.target).get('reason')});
        $('modal').close(); await load(true); toast('Pedido ' + o.number + ' cancelado.');
      }, 'oc-error');
    };
  }

  document.addEventListener('click', e => {
    const b = e.target.closest('[data-edit-order],[data-cancel-order]'); if (!b) return;
    const o = orders.find(x => x.id === (b.dataset.editOrder || b.dataset.cancelOrder));
    if (o) (b.dataset.editOrder ? edit : cancel)(o);
  });
})();
