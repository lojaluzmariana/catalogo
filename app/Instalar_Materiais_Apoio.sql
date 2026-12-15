-- Iluminart · Materiais de apoio (argola de chaveiro, embalagem, sacolas...): saldo, mínimo para avisar e compra. Pode rodar mais de uma vez.
alter table public.materials add column if not exists min_stock numeric(14,3) not null default 0;

create or replace function public.mobile_supplies() returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, public as $$
begin
  perform public.mobile_require_full();
  return coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'name', m.name, 'unit', coalesce(m.unit, 'un'), 'stock', coalesce(m.stock_qty, 0),
      'pack', m.package_qty, 'price', m.package_price, 'cost', m.unit_cost, 'min', m.min_stock, 'auto', m.qty_per_order is not null) order by m.name)
    from public.materials m
    where m.active and not (lower(coalesce(m.type, '')) like '%filamento%' or lower(coalesce(m.type, '')) in ('pla', 'petg'))), '[]'::jsonb);
end $$;

create or replace function public.mobile_save_supply(p_id uuid, p_name text, p_unit text, p_package numeric, p_price numeric, p_stock numeric, p_min numeric) returns uuid
language plpgsql security definer set search_path = pg_catalog, public as $$
declare v uuid; nm text := btrim(coalesce(p_name, ''));
begin
  perform public.mobile_require_full();
  if char_length(nm) < 2 or char_length(nm) > 80 then raise exception 'Informe o nome do material.'; end if;
  if p_unit not in ('un', 'm', 'g', 'ml') then raise exception 'Escolha a unidade: un, m, g ou ml.'; end if;
  if coalesce(p_package, 0) <= 0 then raise exception 'Informe quantas unidades vêm no pacote.'; end if;
  if p_price is null or p_price < 0 then raise exception 'Confira o preço do pacote.'; end if;
  if coalesce(p_min, 0) < 0 or (p_id is null and coalesce(p_stock, 0) < 0) then raise exception 'Saldo e mínimo não podem ser negativos.'; end if;
  if exists (select 1 from public.materials where active and lower(btrim(name)) = lower(nm) and id is distinct from p_id) then
    raise exception 'Já existe um material com esse nome.'; end if;
  if p_id is null then
    insert into public.materials (name, package_price, package_qty, unit, stock_qty, type, unit_cost, active, min_stock, created_by, updated_by, updated_at)
    values (nm, p_price, p_package, p_unit, coalesce(p_stock, 0), 'apoio', round(p_price / p_package, 4), true, coalesce(p_min, 0), auth.uid(), auth.uid(), now())
    returning id into v;
  else
    update public.materials set name = nm, unit = p_unit, package_qty = p_package, package_price = p_price, unit_cost = round(p_price / p_package, 4),
      min_stock = coalesce(p_min, 0), updated_by = auth.uid(), updated_at = now()
    where id = p_id and active and not (lower(coalesce(type, '')) like '%filamento%' or lower(coalesce(type, '')) in ('pla', 'petg'))
    returning id into v;
    if v is null then raise exception 'Material não encontrado.'; end if;
  end if;
  return v;
end $$;

-- Soma (p_set = false) ou define (p_set = true) o saldo. Nunca fica abaixo de zero.
create or replace function public.mobile_supply_stock(p_id uuid, p_qty numeric, p_set boolean default false) returns numeric
language plpgsql security definer set search_path = pg_catalog, public as $$
declare v numeric;
begin
  perform public.mobile_require_full();
  if p_qty is null then raise exception 'Informe a quantidade.'; end if;
  update public.materials set stock_qty = greatest(0, case when p_set then p_qty else coalesce(stock_qty, 0) + p_qty end), updated_by = auth.uid(), updated_at = now()
  where id = p_id and active and not (lower(coalesce(type, '')) like '%filamento%' or lower(coalesce(type, '')) in ('pla', 'petg'))
  returning stock_qty into v;
  if v is null then raise exception 'Material não encontrado.'; end if;
  return v;
end $$;

-- Só desativa (o painel, o caixa e as embalagens podem apontar para o material). Recusa o que o painel usa em toda venda.
create or replace function public.mobile_delete_supply(p_id uuid) returns void
language plpgsql security definer set search_path = pg_catalog, public as $$
declare auto numeric;
begin
  perform public.mobile_require_full();
  select qty_per_order into auto from public.materials where id = p_id and active;
  if not found then raise exception 'Material não encontrado.'; end if;
  if auto is not null then raise exception 'O painel desconta este material em toda venda. Tire essa regra no painel antes de excluir.'; end if;
  update public.materials set active = false, updated_by = auth.uid(), updated_at = now() where id = p_id;
end $$;

revoke all on function public.mobile_supplies(), public.mobile_save_supply(uuid,text,text,numeric,numeric,numeric,numeric), public.mobile_supply_stock(uuid,numeric,boolean), public.mobile_delete_supply(uuid) from public, anon;
grant execute on function public.mobile_supplies(), public.mobile_save_supply(uuid,text,text,numeric,numeric,numeric,numeric), public.mobile_supply_stock(uuid,numeric,boolean), public.mobile_delete_supply(uuid) to authenticated;
