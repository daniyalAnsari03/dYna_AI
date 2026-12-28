-- dYna Business: a payment of a customer or to a supplier that was written wrong is cancelled. It stays in the record and the money goes back.
begin;

alter table public.biz_payments add column cancels uuid null;
alter table public.biz_payments add constraint biz_payments_cancels_key unique (shop_id, cancels);
alter table public.biz_payments add constraint biz_payments_cancels_fkey foreign key (shop_id, cancels) references public.biz_payments (shop_id, id);

-- The payments of one person that were saved on their own, newest first. Money that came with a bill belongs to that bill.
create or replace function public.biz_payment_find(p_shop uuid, p_user uuid, p_person uuid, p_amount numeric, p_day date)
returns jsonb language plpgsql stable set search_path = '' as $$
begin
  if not public.biz_allowed(p_shop, p_user, array['owner', 'manager']) then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  return jsonb_build_object('rows', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'amount', abs(x.amount), 'method', x.method, 'day', x.day, 'note', x.note) order by x.created_at desc), '[]'::jsonb)
    from (select y.* from public.biz_payments y
      where y.shop_id = p_shop and y.person_id = p_person and y.sale_id is null and y.purchase_id is null and y.cancels is null
        and not exists (select 1 from public.biz_payments c where c.shop_id = p_shop and c.cancels = y.id)
        and (p_amount is null or abs(y.amount) = p_amount) and (p_day is null or y.day = p_day)
      order by y.created_at desc limit 6) x));
end $$;

create or replace function public.biz_save_payment_cancel(p_shop uuid, p_user uuid, p_draft uuid, p_data jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_old public.biz_payments;
  v_person public.biz_people;
  v_day date := (p_data ->> 'date')::date;
begin
  if not public.biz_allowed(p_shop, p_user, array['owner', 'manager']) then
    perform public.biz_stop('not_allowed');
  end if;
  select * into v_old from public.biz_payments
    where shop_id = p_shop and id = (p_data ->> 'payment_id')::uuid and person_id is not null and sale_id is null and purchase_id is null and cancels is null;
  if not found then
    perform public.biz_stop('not_found');
  end if;
  -- payments are never changed; the lock on the person lets one cancellation in at a time
  select * into v_person from public.biz_people where shop_id = p_shop and id = v_old.person_id for update;
  if v_person.balance <> (p_data ->> 'balance')::numeric or exists (select 1 from public.biz_payments where shop_id = p_shop and cancels = v_old.id) then
    perform public.biz_stop('changed');
  end if;
  insert into public.biz_payments (shop_id, person_id, amount, method, day, note, actor_id, draft_id, cancels)
    values (p_shop, v_person.id, -v_old.amount, v_old.method, v_day, p_data ->> 'reason', p_user, p_draft, v_old.id);
  if v_person.kind = 'customer' then
    perform public.biz_ledger_add(p_shop, p_user, p_draft, v_person.id, 'cancel', v_old.amount, null, v_day, p_data ->> 'reason');
    perform public.biz_settle(p_shop, p_user, v_person.id);
  else
    perform public.biz_supplier_add(p_shop, p_user, p_draft, v_person.id, 'cancel', v_old.amount, null, v_day, p_data ->> 'reason');
    perform public.biz_supplier_settle(p_shop, p_user, v_person.id);
  end if;
  insert into public.biz_changes (shop_id, actor_id, action, details)
    values (p_shop, p_user, 'payment.cancelled', jsonb_build_object('name', v_person.name, 'amount', abs(v_old.amount), 'reason', p_data ->> 'reason', 'draft_id', p_draft));
  return jsonb_build_object('person_id', v_person.id, 'name', v_person.name, 'total', abs(v_old.amount), 'balance', v_person.balance + v_old.amount);
end $$;

alter table public.biz_drafts drop constraint biz_drafts_kind_check;
alter table public.biz_drafts add constraint biz_drafts_kind_check check (kind in (
  'product', 'prices', 'adjust', 'count', 'archive', 'import', 'customer', 'sale', 'sale_return',
  'sale_cancel', 'customer_payment', 'supplier', 'purchase', 'purchase_return', 'purchase_cancel', 'supplier_payment', 'expense', 'expense_cancel',
  'money_move', 'owner_money', 'day_closing', 'order', 'order_status', 'quotation', 'rate_list', 'area', 'warehouse',
  'transfer', 'employee', 'attendance', 'staff_advance', 'salary', 'salary_cancel', 'gst', 'style', 'set',
  'exchange', 'given_out', 'given_sold', 'given_back', 'thaans', 'buy_price', 'expenses', 'shop', 'member', 'sale_due', 'payment_cancel'));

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
      'given_out', 'given_sold', 'given_back', 'thaans', 'buy_price', 'payment_cancel')
      then array['owner', 'manager']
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
