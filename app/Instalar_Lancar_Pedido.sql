-- Iluminart · Lançar pedido (venda manual) pelo app da equipe. Pode rodar mais de uma vez.
create or replace function public.mobile_create_order(p_name text, p_phone text, p_payment text, p_deadline date, p_notes text, p_items jsonb)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public as $$
declare it jsonb; new_id uuid; new_number int; tot numeric := 0; q numeric; pr numeric; n text;
begin
  perform public.mobile_require_staff();
  if btrim(coalesce(p_name, '')) = '' then raise exception 'Informe o nome do cliente.'; end if;
  if coalesce(p_payment, '') not in ('pix', 'dinheiro', 'debito', 'credito', 'brinde') then raise exception 'Escolha a forma de pagamento.'; end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'Inclua pelo menos um produto.'; end if;
  for it in select * from jsonb_array_elements(p_items) loop
    n := btrim(coalesce(it->>'name', '')); q := (it->>'quantity')::numeric; pr := (it->>'price')::numeric;
    if n = '' then raise exception 'Informe o nome de cada produto.'; end if;
    if q is null or q < 1 or q <> trunc(q) then raise exception 'A quantidade precisa ser um número inteiro maior que zero.'; end if;
    if pr is null or pr < 0 then raise exception 'O preço não pode ser negativo.'; end if;
    tot := tot + q * pr;
  end loop;
  insert into public.orders (customer_name, customer_whatsapp, payment_method, custom_deadline_date, notes, total, status, updated_by)
  values (btrim(p_name), btrim(coalesce(p_phone, '')), p_payment, p_deadline, nullif(btrim(coalesce(p_notes, '')), ''), tot, 'novo', auth.uid())
  returning id, order_number into new_id, new_number;
  insert into public.order_items (order_id, product_name, unit_price, quantity)
  select new_id, btrim(x->>'name'), (x->>'price')::numeric, (x->>'quantity')::int from jsonb_array_elements(p_items) x;
  return jsonb_build_object('id', new_id, 'number', new_number, 'total', tot);
end $$;
revoke all on function public.mobile_create_order(text, text, text, date, text, jsonb) from public, anon;
grant execute on function public.mobile_create_order(text, text, text, date, text, jsonb) to authenticated;
