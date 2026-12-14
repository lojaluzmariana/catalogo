-- Iluminart · Cadastro de filamento com marca, material (PLA/PETG), cor e peso, e editar/excluir pelo app. Pode rodar mais de uma vez.
-- Só acrescenta colunas vazias em public.materials; o painel e a calculadora continuam lendo o nome como antes.
alter table public.materials add column if not exists brand text, add column if not exists material text, add column if not exists color text;

-- Filamentos já cadastrados: aproveita o que dá para ler do nome ("PLA Basic · SOLEYIN"). A cor fica em branco para você preencher.
update public.materials m set
  material = case when upper(split_part(btrim(m.name), ' ', 1)) in ('PLA', 'PETG') then upper(split_part(btrim(m.name), ' ', 1)) end,
  brand = nullif(btrim(split_part(m.name, ' · ', 2)), '')
where m.material is null and m.brand is null
  and (lower(coalesce(m.type, '')) like '%filamento%' or lower(coalesce(m.type, '')) in ('pla', 'petg'));

create or replace function public.mobile_filaments() returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform public.mobile_require_staff();
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', id::text, 'name', name,
                                        'stock', coalesce(stock_qty, 0), 'pack', coalesce(package_qty, 1000),
                                        'price', coalesce(package_price, 0), 'brand', brand, 'material', material, 'color', color) order by name)
    from public.materials
    where active and (lower(coalesce(type, '')) like '%filamento%' or lower(coalesce(type, '')) in ('pla', 'petg'))
  ), '[]'::jsonb);
end $$;

-- Cadastra (p_id nulo) ou edita um filamento. O nome vira "PLA Preto · MARCA", que é o que o painel e a calculadora mostram.
-- O saldo inicial só vale no cadastro; depois o saldo muda por "Entrou rolo novo" e "Ajustar saldo".
create or replace function public.mobile_save_filament(p_id uuid, p_brand text, p_material text, p_color text, p_price numeric, p_package numeric, p_stock numeric default 0)
returns jsonb language plpgsql security definer set search_path = public as $$
declare nm text; mid uuid;
begin
  perform public.mobile_require_full();
  p_material := upper(btrim(coalesce(p_material, '')));
  if p_material not in ('PLA', 'PETG') then raise exception 'Escolha o material: PLA ou PETG.'; end if;
  if btrim(coalesce(p_brand, '')) = '' then raise exception 'Informe a marca.'; end if;
  if btrim(coalesce(p_color, '')) = '' then raise exception 'Informe a cor.'; end if;
  if p_price is null or p_price < 0 then raise exception 'Confira o preço do rolo.'; end if;
  if coalesce(p_package, 0) <= 0 then raise exception 'Confira o peso do rolo.'; end if;
  if coalesce(p_stock, 0) < 0 then raise exception 'O saldo não pode ser negativo.'; end if;
  nm := p_material || ' ' || btrim(p_color) || ' · ' || btrim(p_brand);
  if p_id is null then
    insert into public.materials (name, package_price, package_qty, unit, stock_qty, type, unit_cost, active, brand, material, color, created_by, updated_by, updated_at)
    values (nm, p_price, p_package, 'g', coalesce(p_stock, 0), 'Filamento', round(p_price / p_package, 2), true, btrim(p_brand), p_material, btrim(p_color), auth.uid(), auth.uid(), now())
    returning id into mid;
  else
    update public.materials set name = nm, package_price = p_price, package_qty = p_package, unit_cost = round(p_price / p_package, 2),
           brand = btrim(p_brand), material = p_material, color = btrim(p_color), updated_by = auth.uid(), updated_at = now()
     where id = p_id and active and (lower(coalesce(type, '')) like '%filamento%' or lower(coalesce(type, '')) in ('pla', 'petg'))
    returning id into mid;
    if mid is null then raise exception 'Filamento não encontrado.'; end if;
  end if;
  return jsonb_build_object('id', mid, 'name', nm);
end $$;

-- Exclui da lista. O registro fica guardado (active = false) porque produtos, caixa e embalagens podem apontar para ele.
create or replace function public.mobile_delete_filament(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  perform public.mobile_require_full();
  update public.materials set active = false, updated_by = auth.uid(), updated_at = now()
   where id = p_id and active and (lower(coalesce(type, '')) like '%filamento%' or lower(coalesce(type, '')) in ('pla', 'petg'));
  get diagnostics n = row_count;
  if n = 0 then raise exception 'Filamento não encontrado.'; end if;
end $$;

revoke all on function public.mobile_save_filament(uuid, text, text, text, numeric, numeric, numeric), public.mobile_delete_filament(uuid) from public, anon;
grant execute on function public.mobile_save_filament(uuid, text, text, text, numeric, numeric, numeric), public.mobile_delete_filament(uuid) to authenticated;
