-- Iluminart · Repetir pedido e reabrir pedido cancelado, pelo app da equipe. Pode rodar mais de uma vez.

-- Cria um pedido novo com os mesmos itens e preços de um pedido antigo (sem desconto, frete ou pagamento).
create or replace function public.mobile_repeat_order(p_order uuid)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public as $$
declare o public.orders%rowtype; new_id uuid; new_number int; tot numeric;
begin
  perform public.mobile_require_staff();
  select * into o from public.orders where id = p_order;
  if not found then raise exception 'Pedido não encontrado.'; end if;
  select coalesce(sum(unit_price * quantity), 0) into tot from public.order_items where order_id = p_order;
  if not exists (select 1 from public.order_items where order_id = p_order) then raise exception 'Este pedido não tem itens para repetir.'; end if;
  insert into public.orders (customer_name, customer_whatsapp, customer_instagram, payment_method, notes, total, status, updated_by)
  values (o.customer_name, o.customer_whatsapp, o.customer_instagram, o.payment_method, 'Repetição do pedido ' || o.order_number, tot, 'novo', auth.uid())
  returning id, order_number into new_id, new_number;
  insert into public.order_items (order_id, product_id, product_name, unit_price, quantity, variant_name)
  select new_id, product_id, product_name, unit_price, quantity, variant_name from public.order_items where order_id = p_order;
  return jsonb_build_object('id', new_id, 'number', new_number, 'total', tot);
end $$;

-- Últimos 10 pedidos cancelados.
create or replace function public.mobile_cancelled_orders()
returns jsonb language plpgsql stable security definer set search_path = pg_catalog, public as $$
begin
  perform public.mobile_require_staff();
  return (select coalesce(jsonb_agg(x order by x.at desc nulls last), '[]') from (
    select id, order_number as number, customer_name as name, total, coalesce(updated_at, created_at) as at,
           nullif(btrim(regexp_replace(split_part(coalesce(notes, ''), E'\n', 1), '^Cancelado:?\s*', '')), '') as reason
      from public.orders where status = 'cancelado' order by coalesce(updated_at, created_at) desc limit 10) x);
end $$;

-- Volta um pedido cancelado para Novo (ou Em andamento, se já tinha sido aceito). Corridas já canceladas continuam canceladas.
create or replace function public.mobile_reopen_cancelled(p_order uuid)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public as $$
declare o public.orders%rowtype;
begin
  perform public.mobile_require_staff();
  select * into o from public.orders where id = p_order for update;
  if not found then raise exception 'Pedido não encontrado.'; end if;
  if o.status <> 'cancelado' then raise exception 'Este pedido não está cancelado.'; end if;
  update public.orders
     set status = case when accepted_at is not null then 'em_andamento' else 'novo' end,
         notes = nullif(regexp_replace(coalesce(notes, ''), '^Cancelado[^\n]*(\n|$)', ''), ''),
         updated_at = now(), updated_by = auth.uid()
   where id = p_order;
  return jsonb_build_object('status', (select status from public.orders where id = p_order));
end $$;

revoke all on function public.mobile_repeat_order(uuid), public.mobile_cancelled_orders(), public.mobile_reopen_cancelled(uuid) from public, anon;
grant execute on function public.mobile_repeat_order(uuid), public.mobile_cancelled_orders(), public.mobile_reopen_cancelled(uuid) to authenticated;
