-- Iluminart · Nova venda completa pelo app: produto do catálogo, desconto, entrega com frete e parcelas no crédito. Pode rodar mais de uma vez.
-- Grava o pedido no mesmo formato do orçamento aprovado (desconto em discount_amount, entrega em delivery_details, parcelas na meta do pedido).
drop function if exists public.mobile_create_order(text, text, text, date, text, jsonb);
create or replace function public.mobile_create_order(p_name text, p_phone text, p_payment text, p_deadline date, p_notes text, p_items jsonb,
  p_discount numeric default 0, p_delivery jsonb default null, p_installments int default 1)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public as $$
declare it jsonb; new_id uuid; new_number int; sub numeric := 0; q numeric; pr numeric; n text; disc numeric := coalesce(p_discount, 0);
        del jsonb; fee numeric := 0; tot numeric; inst int := 1; meta jsonb; pid uuid; vname text; body text;
begin
  perform public.mobile_require_staff();
  if btrim(coalesce(p_name, '')) = '' then raise exception 'Informe o nome do cliente.'; end if;
  if coalesce(p_payment, '') not in ('pix', 'dinheiro', 'debito', 'credito', 'brinde') then raise exception 'Escolha a forma de pagamento.'; end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'Inclua pelo menos um produto.'; end if;
  if p_deadline is not null and p_deadline < current_date then raise exception 'O prazo não pode ser anterior a hoje.'; end if;
  if p_payment = 'credito' then inst := coalesce(p_installments, 1); if inst not between 1 and 3 then raise exception 'Escolha de 1 a 3 parcelas.'; end if; end if;
  del := public.normalize_customer_delivery(coalesce(p_delivery, '{"method":"pickup"}'::jsonb));
  if del->>'method' = 'delivery' then fee := coalesce((del->>'fee')::numeric, 0); end if;
  for it in select * from jsonb_array_elements(p_items) loop
    n := btrim(coalesce(it->>'name', '')); q := (it->>'quantity')::numeric; pr := (it->>'price')::numeric;
    if n = '' then raise exception 'Informe o nome de cada produto.'; end if;
    if q is null or q < 1 or q <> trunc(q) then raise exception 'A quantidade precisa ser um número inteiro maior que zero.'; end if;
    if pr is null or pr < 0 then raise exception 'O preço não pode ser negativo.'; end if;
    sub := sub + q * pr;
  end loop;
  if disc < 0 or disc <> round(disc, 2) or disc > sub then raise exception 'O desconto não pode ser maior que o valor dos produtos.'; end if;
  if p_payment = 'brinde' then disc := 0; tot := 0; else tot := sub - disc + fee; end if;
  meta := jsonb_build_object('v', 1, 'production', '{}'::jsonb, 'fulfillment', '{}'::jsonb, 'checklist', '{}'::jsonb,
    'sale', jsonb_build_object('origin', 'App da equipe', 'createdVia', 'app_nova_venda_v1', 'paymentMethod', p_payment, 'installments', inst,
      'manualDiscount', disc, 'manualDiscountReason', case when disc > 0 then 'Desconto da venda lançada no app' end,
      'deliveryMethod', case when del->>'method' = 'delivery' then 'entrega_local' else 'retirada' end, 'deliveryFee', fee));
  body := nullif(left(btrim(coalesce(p_notes, '')), 2000), '');
  insert into public.orders (customer_name, customer_whatsapp, payment_method, custom_deadline_date, notes, total, discount_amount, delivery_details, status, updated_by)
  values (btrim(p_name), btrim(coalesce(p_phone, '')), p_payment, p_deadline,
          coalesce(replace(body, '[[LM_ADMIN_META:', '[LM_ADMIN_META:') || E'\n\n', '') || '[[LM_ADMIN_META:' || replace(encode(convert_to(meta::text, 'UTF8'), 'base64'), E'\n', '') || ']]',
          tot, nullif(disc, 0), del, 'novo', auth.uid())
  returning id, order_number into new_id, new_number;
  for it in select * from jsonb_array_elements(p_items) loop
    pid := null; vname := nullif(btrim(coalesce(it->>'variant', '')), '');
    if nullif(it->>'product_id', '') is not null then
      select id into pid from public.products where id = (it->>'product_id')::uuid;
      if pid is null or (vname is not null and not exists (select 1 from public.product_variants where product_id = pid and name = vname)) then vname := null; end if;
    else vname := null; end if;
    insert into public.order_items (order_id, product_id, product_name, variant_name, unit_price, quantity, fulfilled_from_stock)
    values (new_id, pid, btrim(it->>'name'), vname, (it->>'price')::numeric, (it->>'quantity')::int, false);
  end loop;
  if btrim(coalesce(p_phone, '')) <> '' then
    perform public.upsert_customer_from_order(p_name => btrim(p_name), p_whatsapp => btrim(p_phone), p_instagram => null);
  end if;
  return jsonb_build_object('id', new_id, 'number', new_number, 'total', tot);
end $$;
revoke all on function public.mobile_create_order(text, text, text, date, text, jsonb, numeric, jsonb, int) from public, anon;
grant execute on function public.mobile_create_order(text, text, text, date, text, jsonb, numeric, jsonb, int) to authenticated;

-- A lista de pedidos do app passa a trazer também as parcelas do crédito.
CREATE OR REPLACE FUNCTION public.mobile_store_orders()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare result jsonb;
begin
 if not public.mobile_is_staff() then raise exception 'Acesso restrito à loja.';end if;
 select coalesce(jsonb_agg(x.data order by x.created_at desc),'[]') into result from(
 select o.created_at,jsonb_build_object('id',o.id,'number',o.order_number,'name',o.customer_name,'phone',o.customer_whatsapp,'status',o.status,'total',o.total,'paid_at',o.paid_at,'payment_method',o.payment_method,'updated_at',o.updated_at,'deadline',o.custom_deadline_date,'created_at',o.created_at,'ready',public.mobile_order_ready(o.id),'delivery_details',o.delivery_details,'installments',public.mobile_ops_meta(o.notes)->'sale'->'installments',
 'observations',btrim(regexp_replace(coalesce(o.notes,''),'\s*\[\[LM_ADMIN_META:[A-Za-z0-9+/=]+\]\]\s*$','')),
 'production',public.mobile_ops_meta(o.notes)->'production','production_items',public.mobile_ops_meta(o.notes)->'productionItems','fulfillment',public.mobile_ops_meta(o.notes)->'fulfillment','payments',public.mobile_payment_summary(o.id),
 'items',(select coalesce(jsonb_agg(jsonb_build_object('id',i.id,'product_id',i.product_id,'name',i.product_name,'model',i.variant_name,'quantity',i.quantity,'stock',i.fulfilled_from_stock,'supplier_received',nullif(to_jsonb(i)->>'fornecedor_entregue_at','') is not null,'photo',coalesce((select v.photo_url from public.product_variants v where v.product_id=i.product_id and v.name=i.variant_name and v.photo_url is not null order by v.id limit 1),p.photo_url)) order by i.id),'[]') from public.order_items i left join public.products p on p.id=i.product_id where i.order_id=o.id)) data
 from public.orders o where o.status<>'cancelado' and (o.status<>'concluido' or o.id in(select id from public.orders where status='concluido' order by created_at desc limit 200)) order by o.created_at desc
 )x;return result;
end $function$;
