-- Filamento e fichas de produção (Iluminart Equipe).
-- Instalar: Supabase > SQL Editor > colar tudo > Run. Pode rodar de novo sem problema.
-- Usa a tabela "materials" que o painel já tem (filamentos); só cria a tabela das fichas.

create table if not exists public.production_profiles (
  key text primary key,                                   -- "<id do produto>::<modelo>"
  minutes_per_unit numeric not null default 0 check (minutes_per_unit >= 0),
  filaments jsonb not null default '[]'::jsonb,           -- [{"materialId":"...","gramsPerUnit":10}]
  updated_at timestamptz not null default now(),
  updated_by uuid
);
alter table public.production_profiles enable row level security;  -- sem políticas: só as funções abaixo acessam

-- Mesma regra do app: só quem o mobile_role() reconhece como equipe.
create or replace function public.mobile_require_staff() returns void
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(to_jsonb(public.mobile_role())->>'role', '') <> 'staff' then
    raise exception 'Acesso restrito à equipe.' using errcode = '42501';
  end if;
end $$;

-- Duas áreas no app da equipe: 'vendas' (loja e cliente) e 'completo' (vendas + produção, técnica e filamento).
-- Quem está na equipe e não tem linha aqui é 'completo'. Exemplo para definir:
--   insert into public.mobile_areas select id, 'vendas' from auth.users where email = '...' on conflict (user_id) do update set area = excluded.area;
create table if not exists public.mobile_areas (
  user_id uuid primary key references auth.users(id) on delete cascade,
  area text not null check (area in ('vendas', 'completo'))
);
alter table public.mobile_areas enable row level security;  -- sem políticas: só as funções acessam

create or replace function public.mobile_area() returns text
language plpgsql security definer set search_path = public as $$
begin
  perform public.mobile_require_staff();
  return coalesce((select area from public.mobile_areas where user_id = auth.uid()), 'completo');
end $$;

-- Escrita de filamento e fichas: só a área completa.
create or replace function public.mobile_require_full() returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.mobile_area() <> 'completo' then
    raise exception 'Somente a área de produção pode alterar filamento e fichas.' using errcode = '42501';
  end if;
end $$;

create or replace function public.mobile_filaments() returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform public.mobile_require_staff();
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', id::text, 'name', name,
                                        'stock', coalesce(stock_qty, 0), 'pack', coalesce(package_qty, 1000)) order by name)
    from public.materials
    where active and (lower(coalesce(type, '')) like '%filamento%' or lower(coalesce(type, '')) in ('pla', 'petg'))
  ), '[]'::jsonb);
end $$;

create or replace function public.mobile_production_profiles() returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform public.mobile_require_staff();
  return coalesce((
    select jsonb_object_agg(key, jsonb_build_object('minutes', minutes_per_unit, 'filaments', filaments))
    from public.production_profiles
  ), '{}'::jsonb);
end $$;

create or replace function public.mobile_save_production_profile(p_key text, p_minutes numeric, p_filaments jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.mobile_require_full();
  if btrim(coalesce(p_key, '')) = '' or p_minutes is null or p_minutes < 0
     or jsonb_typeof(p_filaments) is distinct from 'array' then
    raise exception 'Ficha inválida.';
  end if;
  if exists (select 1 from jsonb_array_elements(p_filaments) e
             where coalesce(e->>'materialId', '') = '' or coalesce((e->>'gramsPerUnit')::numeric, -1) <= 0) then
    raise exception 'Cada filamento da ficha precisa de gramas maiores que zero.';
  end if;
  insert into public.production_profiles (key, minutes_per_unit, filaments, updated_at, updated_by)
  values (p_key, p_minutes, p_filaments, now(), auth.uid())
  on conflict (key) do update
    set minutes_per_unit = excluded.minutes_per_unit, filaments = excluded.filaments,
        updated_at = now(), updated_by = auth.uid();
end $$;

-- p_items: [{"id":"<material>","grams":-500}]. Soma ao saldo (negativo = consumo, nunca abaixo de 0).
-- p_set = true: o valor vira o saldo (ajuste manual). Devolve os saldos novos.
create or replace function public.mobile_filament_stock(p_items jsonb, p_set boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
declare result jsonb;
begin
  perform public.mobile_require_full();
  if jsonb_typeof(p_items) is distinct from 'array' then raise exception 'Lista de filamentos inválida.'; end if;
  with i as (
    select e->>'id' as id, sum((e->>'grams')::numeric) as grams
    from jsonb_array_elements(p_items) e group by 1
  ), u as (
    update public.materials m
    set stock_qty = greatest(0, case when p_set then i.grams else coalesce(m.stock_qty, 0) + i.grams end),
        updated_at = now(), updated_by = auth.uid()
    from i
    where m.id::text = i.id
      and (lower(coalesce(m.type, '')) like '%filamento%' or lower(coalesce(m.type, '')) in ('pla', 'petg'))
    returning m.id::text as id, m.stock_qty as stock
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'stock', stock)), '[]'::jsonb) into result from u;
  return result;
end $$;

-- Mesmas colunas que o painel usa ao cadastrar filamento.
create or replace function public.mobile_add_filament(p_name text, p_price numeric, p_package numeric default 1000, p_stock numeric default 0) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.mobile_require_full();
  if btrim(coalesce(p_name, '')) = '' or p_price is null or p_price < 0
     or coalesce(p_package, 0) <= 0 or coalesce(p_stock, 0) < 0 then
    raise exception 'Confira nome, preço e peso do rolo.';
  end if;
  insert into public.materials (name, package_price, package_qty, unit, stock_qty, type, unit_cost, active,
                                created_by, updated_by, updated_at)
  values (btrim(p_name), p_price, p_package, 'g', coalesce(p_stock, 0), 'Filamento', round(p_price / p_package, 2), true,
          auth.uid(), auth.uid(), now());
end $$;

revoke all on function public.mobile_require_staff(), public.mobile_require_full() from public, anon, authenticated;
revoke all on function public.mobile_area(), public.mobile_filaments(), public.mobile_production_profiles(),
  public.mobile_save_production_profile(text, numeric, jsonb), public.mobile_filament_stock(jsonb, boolean),
  public.mobile_add_filament(text, numeric, numeric, numeric) from public, anon;
grant execute on function public.mobile_area(), public.mobile_filaments(), public.mobile_production_profiles(),
  public.mobile_save_production_profile(text, numeric, jsonb), public.mobile_filament_stock(jsonb, boolean),
  public.mobile_add_filament(text, numeric, numeric, numeric) to authenticated;
