-- dYna Business: what the pages Please check and Notifications do with a button can be done with a card from the chat too.
begin;

create or replace function public.biz_save_check_seen(p_shop uuid, p_user uuid, p_draft uuid, p_data jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_no integer;
  v_done jsonb;
  v_count integer := 0;
begin
  if not public.biz_allowed(p_shop, p_user, array['owner', 'manager']) then
    perform public.biz_stop('not_allowed');
  end if;
  for v_no in select x::integer from jsonb_array_elements_text(p_data -> 'sale_nos') x order by 1 loop
    v_done := public.biz_check_close(p_shop, p_user, v_no, p_data ->> 'note');
    if v_done ? 'error' then
      perform public.biz_stop(v_done ->> 'error');
    end if;
    v_count := v_count + 1;
  end loop;
  return jsonb_build_object('count', v_count);
end $$;

create or replace function public.biz_save_ask_answer(p_shop uuid, p_user uuid, p_draft uuid, p_data jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_was jsonb;
  v_done jsonb;
begin
  if not public.biz_allowed(p_shop, p_user, array['owner', 'manager']) then
    perform public.biz_stop('not_allowed');
  end if;
  -- 10 minutes, and exactly the bill that the card showed
  v_was := public.biz_ask_get(p_shop, p_user, (p_data ->> 'ask_id')::uuid);
  if v_was ? 'error' then
    perform public.biz_stop('not_found');
  end if;
  if v_was ->> 'mine' <> 'false' or v_was ->> 'open' <> 'true' or v_was #>> '{ask,state}' <> 'waiting' or v_was #>> '{card,total,value}' is distinct from p_data ->> 'total' then
    perform public.biz_stop('changed');
  end if;
  v_done := public.biz_ask_answer(p_shop, p_user, (p_data ->> 'ask_id')::uuid, (p_data ->> 'allow')::boolean);
  if v_done ? 'error' then
    perform public.biz_stop(v_done ->> 'error');
  end if;
  return jsonb_build_object('name', v_was ->> 'name', 'allowed', (p_data ->> 'allow')::boolean);
end $$;

create or replace function public.biz_save_notice_settings(p_shop uuid, p_user uuid, p_draft uuid, p_data jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_done jsonb;
begin
  if not public.biz_allowed(p_shop, p_user, array['owner', 'manager', 'accounts', 'salesman']) then
    perform public.biz_stop('not_allowed');
  end if;
  v_done := public.biz_notice_set(p_shop, p_user, p_data ->> 'zone', p_data -> 'changes');
  if v_done ? 'error' then
    perform public.biz_stop(v_done ->> 'error');
  end if;
  return '{}'::jsonb;
end $$;

create or replace function public.biz_save_notices_read(p_shop uuid, p_user uuid, p_draft uuid, p_data jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_id uuid;
  v_done jsonb;
begin
  if not public.biz_allowed(p_shop, p_user, array['owner', 'manager', 'accounts', 'salesman']) then
    perform public.biz_stop('not_allowed');
  end if;
  -- only those that the card counted: a note that came later stays new
  for v_id in select x::uuid from jsonb_array_elements_text(p_data -> 'ids') x loop
    v_done := public.biz_notice_read(p_shop, p_user, v_id);
    if v_done ? 'error' then
      perform public.biz_stop(v_done ->> 'error');
    end if;
  end loop;
  return jsonb_build_object('count', jsonb_array_length(p_data -> 'ids'));
end $$;

create or replace function public.biz_save_chat_delete(p_shop uuid, p_user uuid, p_draft uuid, p_data jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_done jsonb;
begin
  -- biz_chat_hide only finds a chat of this person in this shop
  v_done := public.biz_chat_hide(p_shop, p_user, (p_data ->> 'chat_id')::uuid);
  if v_done ? 'error' then
    perform public.biz_stop(v_done ->> 'error');
  end if;
  return jsonb_build_object('name', p_data ->> 'title');
end $$;

alter table public.biz_drafts drop constraint biz_drafts_kind_check;
alter table public.biz_drafts add constraint biz_drafts_kind_check check (kind in (
  'product', 'prices', 'adjust', 'count', 'archive', 'import', 'customer', 'sale', 'sale_return',
  'sale_cancel', 'customer_payment', 'supplier', 'purchase', 'purchase_return', 'purchase_cancel', 'supplier_payment', 'expense', 'expense_cancel',
  'money_move', 'owner_money', 'day_closing', 'order', 'order_status', 'quotation', 'rate_list', 'area', 'warehouse',
  'transfer', 'employee', 'attendance', 'staff_advance', 'salary', 'salary_cancel', 'gst', 'style', 'set',
  'exchange', 'given_out', 'given_sold', 'given_back', 'thaans', 'buy_price', 'expenses', 'shop', 'member', 'sale_due', 'payment_cancel', 'person_archive', 'check_seen', 'ask_answer', 'notice_settings', 'notices_read', 'chat_delete'));

create or replace function public.biz_kind_roles(p_kind text)
 RETURNS text[]
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  select case
    when p_kind in ('shop', 'member') then array['owner']
    when p_kind in ('product', 'prices', 'adjust', 'count', 'archive', 'import', 'sale_return', 'sale_cancel', 'purchase_cancel',
      'expense_cancel', 'owner_money', 'order_status', 'rate_list', 'area', 'warehouse', 'transfer', 'employee', 'salary_cancel', 'gst', 'style', 'set', 'exchange',
      'given_out', 'given_sold', 'given_back', 'thaans', 'buy_price', 'payment_cancel', 'person_archive', 'check_seen', 'ask_answer')
      then array['owner', 'manager']
    when p_kind in ('notice_settings', 'notices_read', 'chat_delete') then array['owner', 'manager', 'accounts', 'salesman']
    when p_kind in ('sale', 'customer', 'order', 'quotation') then array['owner', 'manager', 'salesman']
    when p_kind in ('customer_payment', 'supplier', 'purchase', 'purchase_return', 'supplier_payment', 'expense', 'money_move', 'day_closing',
      'attendance', 'staff_advance', 'salary', 'expenses', 'sale_due')
      then array['owner', 'manager', 'accounts']
    else array[]::text[] end
$function$;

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
