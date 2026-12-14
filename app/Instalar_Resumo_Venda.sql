-- Iluminart · A lista de pedidos do app passa a trazer o preço de cada item e o desconto, para o resumo da venda por WhatsApp. Pode rodar mais de uma vez.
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
 select o.created_at,jsonb_build_object('id',o.id,'number',o.order_number,'name',o.customer_name,'phone',o.customer_whatsapp,'status',o.status,'total',o.total,'paid_at',o.paid_at,'payment_method',o.payment_method,'updated_at',o.updated_at,'deadline',o.custom_deadline_date,'created_at',o.created_at,'ready',public.mobile_order_ready(o.id),'delivery_details',o.delivery_details,'installments',public.mobile_ops_meta(o.notes)->'sale'->'installments','discount',o.discount_amount,
 'observations',btrim(regexp_replace(coalesce(o.notes,''),'\s*\[\[LM_ADMIN_META:[A-Za-z0-9+/=]+\]\]\s*$','')),
 'production',public.mobile_ops_meta(o.notes)->'production','production_items',public.mobile_ops_meta(o.notes)->'productionItems','fulfillment',public.mobile_ops_meta(o.notes)->'fulfillment','payments',public.mobile_payment_summary(o.id),
 'items',(select coalesce(jsonb_agg(jsonb_build_object('id',i.id,'product_id',i.product_id,'name',i.product_name,'model',i.variant_name,'quantity',i.quantity,'price',i.unit_price,'stock',i.fulfilled_from_stock,'supplier_received',nullif(to_jsonb(i)->>'fornecedor_entregue_at','') is not null,'photo',coalesce((select v.photo_url from public.product_variants v where v.product_id=i.product_id and v.name=i.variant_name and v.photo_url is not null order by v.id limit 1),p.photo_url)) order by i.id),'[]') from public.order_items i left join public.products p on p.id=i.product_id where i.order_id=o.id)) data
 from public.orders o where o.status<>'cancelado' and (o.status<>'concluido' or o.id in(select id from public.orders where status='concluido' order by created_at desc limit 200)) order by o.created_at desc
 )x;return result;
end $function$;
