-- Iluminart · Editar e cancelar pedido pelo app da equipe. Pode rodar mais de uma vez.
-- Qualquer pessoa da equipe (Bob e Helena) pode editar e cancelar.

create or replace function public.mobile_cancel_order(p_order uuid, p_expected_updated_at timestamptz, p_reason text default null)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public as $$
declare o public.orders%rowtype; got numeric;
begin
  perform public.mobile_require_staff();
  select * into o from public.orders where id = p_order for update;
  if not found then raise exception 'Pedido não encontrado.'; end if;
  if o.status = 'cancelado' then return jsonb_build_object('status', 'cancelado', 'existing', true); end if;
  if o.status = 'concluido' then raise exception 'Pedido concluído não pode ser cancelado. Reabra o pedido primeiro.'; end if;
  if o.updated_at is distinct from p_expected_updated_at then raise exception 'Este pedido foi alterado. Feche esta janela, atualize a lista e tente novamente.'; end if;
  got := coalesce((public.mobile_payment_summary(p_order)->>'received')::numeric, 0);
  if got > 0 then raise exception 'Este pedido já recebeu R$ % . Devolva ou ajuste o valor no Caixa do painel antes de cancelar.', to_char(got, 'FM999G990D00'); end if;
  update public.orders
     set status = 'cancelado',
         notes = 'Cancelado' || case when nullif(btrim(p_reason), '') is null then '' else ': ' || btrim(p_reason) end || case when nullif(notes, '') is null then '' else E'\n' || notes end,
         updated_at = now(), updated_by = auth.uid()
   where id = p_order;
  return jsonb_build_object('status', 'cancelado', 'existing', false);
end $$;

-- p_items: [{"id": "<item>", "quantity": 3}, ...]. O total muda só pela diferença de quantidade x preço unitário.
create or replace function public.mobile_edit_order(p_order uuid, p_expected_updated_at timestamptz, p_name text, p_phone text, p_deadline date, p_notes text, p_items jsonb default '[]')
returns jsonb language plpgsql security definer set search_path = pg_catalog, public as $$
declare o public.orders%rowtype; it record; delta numeric := 0; meta text; fresh timestamptz;
begin
  perform public.mobile_require_staff();
  select * into o from public.orders where id = p_order for update;
  if not found or o.status = 'cancelado' then raise exception 'Pedido não encontrado ou cancelado.'; end if;
  if o.status = 'concluido' then raise exception 'Pedido concluído não pode ser editado. Reabra o pedido primeiro.'; end if;
  if o.updated_at is distinct from p_expected_updated_at then raise exception 'Este pedido foi alterado. Feche esta janela, atualize a lista e tente novamente.'; end if;
  if nullif(btrim(p_name), '') is null then raise exception 'Informe o nome do cliente.'; end if;
  for it in select (x->>'id')::uuid as id, (x->>'quantity')::int as qty from jsonb_array_elements(coalesce(p_items, '[]')) x loop
    if it.qty is null or it.qty < 1 then raise exception 'A quantidade precisa ser 1 ou mais. Para tirar uma peça, cancele o pedido.'; end if;
    delta := delta + coalesce((select (it.qty - i.quantity) * i.unit_price from public.order_items i where i.id = it.id and i.order_id = p_order and not coalesce(i.fulfilled_from_stock, false) and i.fornecedor_entregue_at is null), 0);
    update public.order_items set quantity = it.qty where id = it.id and order_id = p_order and not coalesce(fulfilled_from_stock, false) and fornecedor_entregue_at is null;
  end loop;
  meta := coalesce(substring(o.notes from '\s*\[\[LM_ADMIN_META:[A-Za-z0-9+/=]+\]\]\s*$'), '');
  update public.orders
     set customer_name = btrim(p_name), customer_whatsapp = btrim(coalesce(p_phone, '')), custom_deadline_date = p_deadline,
         notes = btrim(coalesce(p_notes, '')) || meta, total = greatest(0, total + delta),
         updated_at = now(), updated_by = auth.uid()
   where id = p_order returning updated_at into fresh;
  return jsonb_build_object('updated_at', fresh, 'total_delta', delta);
end $$;

revoke all on function public.mobile_cancel_order(uuid, timestamptz, text) from public, anon;
revoke all on function public.mobile_edit_order(uuid, timestamptz, text, text, date, text, jsonb) from public, anon;
grant execute on function public.mobile_cancel_order(uuid, timestamptz, text) to authenticated;
grant execute on function public.mobile_edit_order(uuid, timestamptz, text, text, date, text, jsonb) to authenticated;
