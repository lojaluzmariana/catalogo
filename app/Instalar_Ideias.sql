-- Iluminart · Ideias de clientes: pedidos de coisas que ainda não fazemos (substitui o caderno). Pode rodar mais de uma vez.
create table if not exists public.customer_ideas (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  customer_name text not null,
  whatsapp text,
  description text not null,
  measures text,
  agreed_deadline date,
  quoted_price numeric(12,2),
  notes text,
  status text not null default 'nova' check (status in ('nova','em_estudo','virou_pedido','descartada'))
);
alter table public.customer_ideas enable row level security;  -- sem política: só as funções abaixo acessam

create or replace function public.mobile_ideas() returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, public as $$
begin
  perform public.mobile_require_staff();
  return coalesce((select jsonb_agg(to_jsonb(i) - 'created_by' order by i.created_at desc)
    from (select * from public.customer_ideas order by created_at desc limit 300) i), '[]'::jsonb);
end $$;

create or replace function public.mobile_save_idea(p_id uuid, p_name text, p_phone text, p_desc text, p_measures text,
  p_deadline date, p_price numeric, p_notes text) returns uuid
language plpgsql security definer set search_path = pg_catalog, public as $$
declare v uuid;
begin
  perform public.mobile_require_staff();
  if char_length(btrim(coalesce(p_name, ''))) < 2 then raise exception 'Informe o nome do cliente.'; end if;
  if char_length(btrim(coalesce(p_desc, ''))) < 3 then raise exception 'Descreva o que o cliente quer.'; end if;
  if p_price is not null and (p_price < 0 or p_price <> round(p_price, 2)) then raise exception 'Valor falado inválido.'; end if;
  if char_length(coalesce(p_desc,'')) > 1500 or char_length(coalesce(p_measures,'')) > 500 or char_length(coalesce(p_notes,'')) > 1500
    then raise exception 'Texto muito longo.'; end if;
  if p_id is null then
    insert into public.customer_ideas (customer_name, whatsapp, description, measures, agreed_deadline, quoted_price, notes)
    values (btrim(p_name), nullif(btrim(coalesce(p_phone,'')), ''), btrim(p_desc), nullif(btrim(coalesce(p_measures,'')), ''), p_deadline, p_price, nullif(btrim(coalesce(p_notes,'')), ''))
    returning id into v;
  else
    update public.customer_ideas set customer_name = btrim(p_name), whatsapp = nullif(btrim(coalesce(p_phone,'')), ''), description = btrim(p_desc),
      measures = nullif(btrim(coalesce(p_measures,'')), ''), agreed_deadline = p_deadline, quoted_price = p_price,
      notes = nullif(btrim(coalesce(p_notes,'')), ''), updated_at = now()
    where id = p_id returning id into v;
    if v is null then raise exception 'Ideia não encontrada.'; end if;
  end if;
  return v;
end $$;

create or replace function public.mobile_idea_status(p_id uuid, p_status text) returns void
language plpgsql security definer set search_path = pg_catalog, public as $$
begin
  perform public.mobile_require_staff();
  if p_status not in ('nova','em_estudo','virou_pedido','descartada') then raise exception 'Estado inválido.'; end if;
  update public.customer_ideas set status = p_status, updated_at = now() where id = p_id;
  if not found then raise exception 'Ideia não encontrada.'; end if;
end $$;

revoke all on function public.mobile_ideas(), public.mobile_save_idea(uuid,text,text,text,text,date,numeric,text), public.mobile_idea_status(uuid,text) from public, anon;
grant execute on function public.mobile_ideas(), public.mobile_save_idea(uuid,text,text,text,text,date,numeric,text), public.mobile_idea_status(uuid,text) to authenticated;
