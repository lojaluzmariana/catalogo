-- Iluminart · Materiais de apoio descontam sozinhos na venda: o que a ficha de cada peça pede (ex.: 1 argola por chaveiro)
-- e a embalagem informada na venda (ex.: sacola kraft). Devolve ao estoque se o pedido for cancelado. Pode rodar mais de uma vez.
alter table public.production_profiles add column if not exists supplies jsonb not null default '[]'::jsonb;  -- [{"materialId":"...","qtyPerUnit":1}]

create table if not exists public.order_supply_use (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  material_id uuid not null,
  qty numeric(14,3) not null,            -- o que saiu de fato do estoque
  wanted numeric(14,3) not null,         -- o que a venda pedia (maior que qty quando faltou estoque)
  source text not null check (source in ('ficha', 'venda')),
  returned boolean not null default false,
  created_at timestamptz not null default now()
);
create table if not exists public.order_supply_done (order_id uuid primary key references public.orders(id) on delete cascade, created_at timestamptz not null default now());
alter table public.order_supply_use enable row level security;
alter table public.order_supply_done enable row level security;
create index if not exists order_supply_use_order_idx on public.order_supply_use(order_id);

create or replace function public.mobile_production_profiles() returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform public.mobile_require_staff();
  return coalesce((select jsonb_object_agg(key, jsonb_build_object('minutes', minutes_per_unit, 'filaments', filaments, 'supplies', supplies)) from public.production_profiles), '{}'::jsonb);
end $$;

drop function if exists public.mobile_save_production_profile(text, numeric, jsonb);
create or replace function public.mobile_save_production_profile(p_key text, p_minutes numeric, p_filaments jsonb, p_supplies jsonb default '[]'::jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.mobile_require_full();
  if btrim(coalesce(p_key, '')) = '' or p_minutes is null or p_minutes < 0
     or jsonb_typeof(p_filaments) is distinct from 'array' or jsonb_typeof(coalesce(p_supplies, '[]'::jsonb)) is distinct from 'array' then
    raise exception 'Ficha inválida.';
  end if;
  p_supplies := coalesce(p_supplies, '[]'::jsonb);
  if exists (select 1 from jsonb_array_elements(p_filaments) e where coalesce(e->>'materialId', '') = '' or coalesce((e->>'gramsPerUnit')::numeric, -1) <= 0) then
    raise exception 'Cada filamento da ficha precisa de gramas maiores que zero.';
  end if;
  if jsonb_array_length(p_supplies) > 8
     or exists (select 1 from jsonb_array_elements(p_supplies) e where coalesce(e->>'materialId', '') !~* '^[0-9a-f-]{36}$' or coalesce((e->>'qtyPerUnit')::numeric, -1) <= 0 or (e->>'qtyPerUnit')::numeric > 10000) then
    raise exception 'Cada material de apoio da ficha precisa de quantidade maior que zero (até 8 materiais).';
  end if;
  if exists (select 1 from jsonb_array_elements(p_supplies) e where not exists (select 1 from public.materials m where m.id = (e->>'materialId')::uuid and m.active
      and not (lower(coalesce(m.type, '')) like '%filamento%' or lower(coalesce(m.type, '')) in ('pla', 'petg')))) then
    raise exception 'Material de apoio não encontrado.';
  end if;
  insert into public.production_profiles (key, minutes_per_unit, filaments, supplies, updated_at, updated_by)
  values (p_key, p_minutes, p_filaments, p_supplies, now(), auth.uid())
  on conflict (key) do update set minutes_per_unit = excluded.minutes_per_unit, filaments = excluded.filaments, supplies = excluded.supplies, updated_at = now(), updated_by = auth.uid();
end $$;

-- Lista simples para escolher a embalagem na venda (a equipe toda; sem saldo nem custo).
create or replace function public.mobile_supply_options() returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, public as $$
begin
  perform public.mobile_require_staff();
  return coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'name', m.name, 'unit', coalesce(m.unit, 'un')) order by m.name)
    from public.materials m where m.active and not (lower(coalesce(m.type, '')) like '%filamento%' or lower(coalesce(m.type, '')) in ('pla', 'petg'))), '[]'::jsonb);
end $$;

-- Interna: desconta do estoque o que as fichas pedem para os itens do pedido, mais p_extra ([{"id","qty"}]). Uma vez por pedido.
create or replace function public._apply_order_supplies(p_order uuid, p_extra jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public as $$
declare r record; st numeric; delta numeric; ex jsonb := coalesce(p_extra, '[]'::jsonb);
begin
  if exists (select 1 from public.order_supply_done where order_id = p_order) then raise exception 'Os materiais deste pedido já foram descontados.'; end if;
  if jsonb_typeof(ex) is distinct from 'array' then raise exception 'Lista de materiais inválida.'; end if;
  if exists (select 1 from jsonb_array_elements(ex) e where coalesce(e->>'id', '') !~* '^[0-9a-f-]{36}$' or coalesce((e->>'qty')::numeric, 0) <= 0 or (e->>'qty')::numeric > 100000) then
    raise exception 'Confira o material e a quantidade usada.';
  end if;
  for r in
    with ficha as (
      select (e->>'materialId')::uuid as mid, sum((e->>'qtyPerUnit')::numeric * oi.quantity) as q, 'ficha'::text as src
      from public.order_items oi
      join public.production_profiles pp on pp.key = coalesce(oi.product_id::text, 'nome:' || btrim(oi.product_name)) || '::' || btrim(coalesce(oi.variant_name, ''))
      cross join lateral jsonb_array_elements(pp.supplies) e
      where oi.order_id = p_order group by 1
    ), venda as (
      select (e->>'id')::uuid as mid, sum((e->>'qty')::numeric) as q, 'venda'::text as src from jsonb_array_elements(ex) e group by 1
    )
    select mid, src, q from ficha union all select mid, src, q from venda
  loop
    select stock_qty into st from public.materials
      where id = r.mid and active and not (lower(coalesce(type, '')) like '%filamento%' or lower(coalesce(type, '')) in ('pla', 'petg')) for update;
    if not found then
      if r.src = 'venda' then raise exception 'Material não encontrado.'; end if;
      continue;
    end if;
    delta := least(r.q, greatest(coalesce(st, 0), 0));
    update public.materials set stock_qty = coalesce(st, 0) - delta, updated_at = now(), updated_by = auth.uid() where id = r.mid;
    insert into public.order_supply_use (order_id, material_id, qty, wanted, source) values (p_order, r.mid, delta, r.q, r.src);
  end loop;
  insert into public.order_supply_done (order_id) values (p_order);
  return public._order_supply_summary(p_order);
end $$;

create or replace function public._order_supply_summary(p_order uuid) returns jsonb
language sql stable security definer set search_path = pg_catalog, public as $$
  select jsonb_build_object('done', exists (select 1 from public.order_supply_done where order_id = p_order),
    'items', coalesce((select jsonb_agg(jsonb_build_object('name', m.name, 'unit', coalesce(m.unit, 'un'), 'qty', u.qty, 'wanted', u.wanted, 'source', u.source, 'returned', u.returned) order by m.name)
      from public.order_supply_use u join public.materials m on m.id = u.material_id where u.order_id = p_order), '[]'::jsonb),
    'short', coalesce((select jsonb_agg(distinct m.name) from public.order_supply_use u join public.materials m on m.id = u.material_id where u.order_id = p_order and u.qty < u.wanted), '[]'::jsonb));
$$;

-- Para pedidos que não nasceram na Nova venda (ex.: orçamento aprovado): registra os materiais depois.
create or replace function public.mobile_order_use_supplies(p_order uuid, p_supplies jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public as $$
declare st text;
begin
  perform public.mobile_require_staff();
  select status into st from public.orders where id = p_order;
  if not found then raise exception 'Pedido não encontrado.'; end if;
  if st = 'cancelado' then raise exception 'Pedido cancelado.'; end if;
  return public._apply_order_supplies(p_order, p_supplies);
end $$;

create or replace function public.mobile_order_supplies(p_order uuid) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, public as $$
begin
  perform public.mobile_require_staff();
  return public._order_supply_summary(p_order);
end $$;

-- Cancelou: devolve ao estoque. Reabriu: desconta de novo. Vale também para cancelamentos feitos no painel.
create or replace function public._orders_supply_return() returns trigger
language plpgsql security definer set search_path = pg_catalog, public as $$
begin
  if new.status = 'cancelado' and old.status is distinct from 'cancelado' then
    update public.materials m set stock_qty = coalesce(m.stock_qty, 0) + u.q from (select material_id, sum(qty) q from public.order_supply_use where order_id = new.id and not returned group by 1) u where m.id = u.material_id;
    update public.order_supply_use set returned = true where order_id = new.id and not returned;
  elsif old.status = 'cancelado' and new.status is distinct from 'cancelado' then
    update public.materials m set stock_qty = greatest(0, coalesce(m.stock_qty, 0) - u.q) from (select material_id, sum(qty) q from public.order_supply_use where order_id = new.id and returned group by 1) u where m.id = u.material_id;
    update public.order_supply_use set returned = false where order_id = new.id and returned;
  end if;
  return null;
end $$;
drop trigger if exists orders_supply_return on public.orders;
create trigger orders_supply_return after update of status on public.orders for each row execute function public._orders_supply_return();

drop function if exists public.mobile_create_order(text, text, text, date, text, jsonb, numeric, jsonb, int);
create or replace function public.mobile_create_order(p_name text, p_phone text, p_payment text, p_deadline date, p_notes text, p_items jsonb, p_discount numeric DEFAULT 0, p_delivery jsonb DEFAULT NULL::jsonb, p_installments integer DEFAULT 1, p_supplies jsonb DEFAULT '[]'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare it jsonb; new_id uuid; new_number int; sub numeric := 0; q numeric; pr numeric; n text; disc numeric := coalesce(p_discount, 0);
        del jsonb; fee numeric := 0; tot numeric; inst int := 1; meta jsonb; pid uuid; vname text; body text; custos jsonb := '{}'::jsonb; linha uuid; c numeric; sup jsonb;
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
    values (new_id, pid, btrim(it->>'name'), vname, (it->>'price')::numeric, (it->>'quantity')::int, false) returning id into linha;
    -- Custo por unidade (produto fora do catálogo ou cálculo salvo): o primeiro recebimento do pedido precisa dele para lançar o custo no Caixa.
    c := nullif(it->>'cost', '')::numeric;
    if c is not null and c >= 0 and c < 100000 then custos := jsonb_set(custos, array[linha::text], to_jsonb(round(c, 2))); end if;
  end loop;
  if custos <> '{}'::jsonb then
    meta := meta || jsonb_build_object('calculatorCosts', custos);
    update public.orders set notes = coalesce(replace(body, '[[LM_ADMIN_META:', '[LM_ADMIN_META:') || E'\n\n', '') || '[[LM_ADMIN_META:' || replace(encode(convert_to(meta::text, 'UTF8'), 'base64'), E'\n', '') || ']]' where id = new_id;
  end if;
  if btrim(coalesce(p_phone, '')) <> '' then
    perform public.upsert_customer_from_order(p_name => btrim(p_name), p_whatsapp => btrim(p_phone), p_instagram => null);
  end if;
  -- Materiais de apoio: o que a ficha de cada peça pede + a embalagem informada na venda.
  sup := public._apply_order_supplies(new_id, p_supplies);
  return jsonb_build_object('id', new_id, 'number', new_number, 'total', tot, 'supplies', sup);
end $function$;

revoke all on function public._apply_order_supplies(uuid, jsonb), public._order_supply_summary(uuid), public._orders_supply_return() from public, anon, authenticated;
revoke all on function public.mobile_create_order(text, text, text, date, text, jsonb, numeric, jsonb, int, jsonb), public.mobile_save_production_profile(text, numeric, jsonb, jsonb),
  public.mobile_supply_options(), public.mobile_order_use_supplies(uuid, jsonb), public.mobile_order_supplies(uuid) from public, anon;
grant execute on function public.mobile_create_order(text, text, text, date, text, jsonb, numeric, jsonb, int, jsonb), public.mobile_save_production_profile(text, numeric, jsonb, jsonb),
  public.mobile_supply_options(), public.mobile_order_use_supplies(uuid, jsonb), public.mobile_order_supplies(uuid) to authenticated;
