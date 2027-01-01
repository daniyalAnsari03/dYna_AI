-- One job, one card (owner, 2027-01-01): a new supplier or customer stands on the card of the bill, sale, order or
-- price offer and is saved together with it, or not at all. Additive: cards without new_person are saved as before.
begin;

-- adds the person of the card and gives back the payload as if the person had been there before
create function public.biz_new_person(p_shop uuid, p_user uuid, p_draft uuid, p_kind text, p_data jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_kind text := case when p_kind = 'purchase' then 'supplier' else 'customer' end;
  v_new jsonb := p_data -> 'new_person';
  v_made jsonb;
  v_row public.biz_people;
begin
  if p_kind not in ('purchase', 'sale', 'order', 'quotation') or p_data ->> 'person_id' is not null
    or nullif(btrim(v_new ->> 'name'), '') is null then
    perform public.biz_stop('not_allowed');
  end if;
  -- somebody added this name since the card was made: the card is worked out again and then takes that person
  perform 1 from public.biz_shops where id = p_shop for no key update;
  if exists (select 1 from public.biz_people where shop_id = p_shop and kind = v_kind and archived_at is null
      and lower(name) = lower(v_new ->> 'name')) then
    perform public.biz_stop('changed');
  end if;
  v_new := jsonb_build_object('id', null, 'name', v_new ->> 'name', 'phone', v_new ->> 'phone', 'area', null,
    'credit_limit', null, 'opening_balance', 0, 'date', p_data ->> 'date');
  v_made := case v_kind when 'supplier' then public.biz_save_supplier(p_shop, p_user, p_draft, v_new)
    else public.biz_save_customer(p_shop, p_user, p_draft, v_new) end;
  select * into v_row from public.biz_people where shop_id = p_shop and id = (v_made ->> 'person_id')::uuid;
  return (p_data - 'new_person') || jsonb_build_object('person_id', v_row.id)
    || case when p_kind in ('purchase', 'sale') then jsonb_build_object('balance', v_row.balance, 'person_rev', v_row.rev) else '{}'::jsonb end;
end $$;

-- "1 thaan is 100 gaz" of a product that is new with a supplier bill; products in sizes and colours have their own way
create function public.biz_new_units(p_shop uuid, p_user uuid, p_draft uuid, p_data jsonb)
returns void language plpgsql set search_path = '' as $$
begin
  if not public.biz_allowed(p_shop, p_user, array['owner', 'manager', 'accounts']) then
    perform public.biz_stop('not_allowed');
  end if;
  insert into public.biz_product_units (shop_id, product_id, name, contains)
  select distinct on (i.product_id, lower(u ->> 'name')) p_shop, i.product_id, u ->> 'name', (u ->> 'contains')::numeric
  from public.biz_purchases b
  join public.biz_purchase_items i on i.shop_id = b.shop_id and i.purchase_id = b.id
  join jsonb_array_elements(p_data -> 'items') with ordinality as t(line, n) on t.n = i.line
  cross join lateral jsonb_array_elements(case when jsonb_typeof(t.line #> '{new,units}') = 'array' then t.line #> '{new,units}' else '[]'::jsonb end) u
  where b.shop_id = p_shop and b.draft_id = p_draft and b.kind = 'purchase' and t.line #>> '{new,style}' is null
  order by i.product_id, lower(u ->> 'name'), i.line
  on conflict do nothing;
end $$;

create or replace function public.biz_draft_save(p_shop uuid, p_user uuid, p_draft uuid, p_hash text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_row public.biz_drafts;
  v_result jsonb;
  v_code text;
begin
  if public.biz_role(p_shop, p_user) is null then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  select * into v_row from public.biz_drafts
    where id = p_draft and shop_id = p_shop and user_id = p_user for update;
  if not found then
    return jsonb_build_object('error', 'not_found');
  end if;
  -- the role of this moment, not the one from when the card was made
  if not public.biz_allowed(p_shop, p_user, public.biz_kind_roles(v_row.kind)) then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  if v_row.state = 'saved' then
    return public.biz_draft_json(v_row);
  end if;
  if v_row.state = 'open' and v_row.created_at < now() - interval '24 hours' then
    update public.biz_drafts set state = 'expired', decided_at = now() where id = p_draft returning * into v_row;
    return public.biz_draft_json(v_row);
  end if;
  if v_row.state <> 'open' then
    return public.biz_draft_json(v_row);
  end if;
  if v_row.hash is distinct from p_hash then
    return jsonb_build_object('error', 'card_differs');
  end if;
  begin
    -- a new supplier or customer of this card: saved here, and gone again when anything below fails
    if jsonb_typeof(v_row.payload -> 'new_person') = 'object' then
      v_row.payload := public.biz_new_person(p_shop, p_user, p_draft, v_row.kind, v_row.payload);
    end if;
    v_result := case v_row.kind
      when 'product' then public.biz_save_product(p_shop, p_user, p_draft, v_row.payload, true)
      when 'prices' then public.biz_save_prices(p_shop, p_user, p_draft, v_row.payload)
      when 'adjust' then public.biz_save_adjust(p_shop, p_user, p_draft, v_row.payload)
      when 'count' then public.biz_save_count(p_shop, p_user, p_draft, v_row.payload)
      when 'archive' then public.biz_save_archive(p_shop, p_user, p_draft, v_row.payload)
      when 'import' then public.biz_save_import(p_shop, p_user, p_draft, v_row.payload)
      when 'customer' then public.biz_save_customer(p_shop, p_user, p_draft, v_row.payload)
      when 'sale' then public.biz_save_sale(p_shop, p_user, p_draft, v_row.payload)
      when 'sale_return' then public.biz_save_sale_return(p_shop, p_user, p_draft, v_row.payload)
      when 'sale_cancel' then public.biz_save_sale_cancel(p_shop, p_user, p_draft, v_row.payload)
      when 'customer_payment' then public.biz_save_customer_payment(p_shop, p_user, p_draft, v_row.payload)
      when 'supplier' then public.biz_save_supplier(p_shop, p_user, p_draft, v_row.payload)
      when 'purchase' then public.biz_save_purchase(p_shop, p_user, p_draft, v_row.payload)
      when 'purchase_return' then public.biz_save_purchase_return(p_shop, p_user, p_draft, v_row.payload)
      when 'purchase_cancel' then public.biz_save_purchase_cancel(p_shop, p_user, p_draft, v_row.payload)
      when 'supplier_payment' then public.biz_save_supplier_payment(p_shop, p_user, p_draft, v_row.payload)
      when 'expense' then public.biz_save_expense(p_shop, p_user, p_draft, v_row.payload)
      when 'expense_cancel' then public.biz_save_expense_cancel(p_shop, p_user, p_draft, v_row.payload)
      when 'money_move' then public.biz_save_money_move(p_shop, p_user, p_draft, v_row.payload)
      when 'owner_money' then public.biz_save_owner_money(p_shop, p_user, p_draft, v_row.payload)
      when 'day_closing' then public.biz_save_day_closing(p_shop, p_user, p_draft, v_row.payload)
      when 'order' then public.biz_order_add(p_shop, p_user, p_draft, 'order', v_row.payload)
      when 'quotation' then public.biz_order_add(p_shop, p_user, p_draft, 'quotation', v_row.payload)
      when 'order_status' then public.biz_save_order_status(p_shop, p_user, p_draft, v_row.payload)
      when 'rate_list' then public.biz_save_rate_list(p_shop, p_user, p_draft, v_row.payload)
      when 'area' then public.biz_save_area(p_shop, p_user, p_draft, v_row.payload)
      when 'warehouse' then public.biz_save_warehouse(p_shop, p_user, p_draft, v_row.payload)
      when 'transfer' then public.biz_save_transfer(p_shop, p_user, p_draft, v_row.payload)
      when 'employee' then public.biz_save_employee(p_shop, p_user, p_draft, v_row.payload)
      when 'attendance' then public.biz_save_attendance(p_shop, p_user, p_draft, v_row.payload)
      when 'staff_advance' then public.biz_save_staff_advance(p_shop, p_user, p_draft, v_row.payload)
      when 'salary' then public.biz_save_salary(p_shop, p_user, p_draft, v_row.payload)
      when 'salary_cancel' then public.biz_save_salary_cancel(p_shop, p_user, p_draft, v_row.payload)
      when 'gst' then public.biz_save_gst(p_shop, p_user, p_draft, v_row.payload)
      when 'style' then public.biz_save_style(p_shop, p_user, p_draft, v_row.payload)
      when 'set' then public.biz_save_set(p_shop, p_user, p_draft, v_row.payload)
      when 'exchange' then public.biz_save_exchange(p_shop, p_user, p_draft, v_row.payload)
      when 'given_out' then public.biz_save_given_out(p_shop, p_user, p_draft, v_row.payload)
      when 'given_sold' then public.biz_save_given_sold(p_shop, p_user, p_draft, v_row.payload)
      when 'given_back' then public.biz_save_given_back(p_shop, p_user, p_draft, v_row.payload)
      when 'member' then public.biz_save_member(p_shop, p_user, p_draft, v_row.payload)
      when 'shop' then public.biz_save_shop(p_shop, p_user, p_draft, v_row.payload)
      when 'expenses' then public.biz_save_expenses(p_shop, p_user, p_draft, v_row.payload)
      when 'buy_price' then public.biz_save_buy_price(p_shop, p_user, p_draft, v_row.payload)
      when 'thaans' then public.biz_save_thaans(p_shop, p_user, p_draft, v_row.payload)
      when 'sale_due' then public.biz_save_sale_due(p_shop, p_user, p_draft, v_row.payload)
      when 'payment_cancel' then public.biz_save_payment_cancel(p_shop, p_user, p_draft, v_row.payload)
      when 'person_archive' then public.biz_save_person_archive(p_shop, p_user, p_draft, v_row.payload)
      when 'check_seen' then public.biz_save_check_seen(p_shop, p_user, p_draft, v_row.payload)
      when 'ask_answer' then public.biz_save_ask_answer(p_shop, p_user, p_draft, v_row.payload)
      when 'notice_settings' then public.biz_save_notice_settings(p_shop, p_user, p_draft, v_row.payload)
      when 'notices_read' then public.biz_save_notices_read(p_shop, p_user, p_draft, v_row.payload)
      when 'chat_delete' then public.biz_save_chat_delete(p_shop, p_user, p_draft, v_row.payload)
    end;
    if v_row.kind = 'purchase' then
      perform public.biz_new_units(p_shop, p_user, p_draft, v_row.payload);
    end if;
  exception
    when sqlstate 'BZ001' then
      get stacked diagnostics v_code = message_text;
      return jsonb_build_object('error', v_code);
    when unique_violation then
      return jsonb_build_object('error', 'name_taken');
  end;
  update public.biz_drafts set state = 'saved', result = v_result, decided_at = now()
    where id = p_draft returning * into v_row;
  return public.biz_draft_json(v_row);
end $function$;

do $$
declare
  f regprocedure;
begin
  for f in
    select p.oid::regprocedure from pg_catalog.pg_proc p
    where p.pronamespace = 'public'::regnamespace and p.proname like 'biz\_%'
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

-- the API of Supabase learns the new functions at once
notify pgrst, 'reload schema';

commit;
