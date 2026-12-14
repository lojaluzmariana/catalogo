-- Iluminart · Chave Pix da loja para a mensagem de cobrança do app. Pode rodar mais de uma vez.
create table if not exists public.app_settings (
  key text primary key,
  value text not null,
  updated_at timestamptz not null default now(),
  updated_by uuid
);
alter table public.app_settings enable row level security;

create or replace function public.mobile_pix_key() returns text
language plpgsql stable security definer set search_path = pg_catalog, public as $$
begin
  perform public.mobile_require_staff();
  return (select value from public.app_settings where key = 'pix');
end $$;

-- Só a área de produção (Bob) altera. Chave vazia remove.
create or replace function public.mobile_set_pix_key(p_key text) returns void
language plpgsql security definer set search_path = pg_catalog, public as $$
begin
  perform public.mobile_require_full();
  if char_length(coalesce(p_key, '')) > 140 then raise exception 'Chave Pix muito longa.'; end if;
  if nullif(btrim(p_key), '') is null then
    delete from public.app_settings where key = 'pix';
  else
    insert into public.app_settings (key, value, updated_by) values ('pix', btrim(p_key), auth.uid())
    on conflict (key) do update set value = excluded.value, updated_at = now(), updated_by = auth.uid();
  end if;
end $$;

revoke all on function public.mobile_pix_key(), public.mobile_set_pix_key(text) from public, anon;
grant execute on function public.mobile_pix_key(), public.mobile_set_pix_key(text) to authenticated;
