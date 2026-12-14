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
})();
