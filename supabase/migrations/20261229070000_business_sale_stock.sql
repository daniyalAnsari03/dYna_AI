-- dYna Business: after a sale the owner and managers see which stock went and what the sale earned. Nobody else, and never on a bill.
begin;

create or replace function public.biz_sale_get(p_shop uuid, p_user uuid, p_no integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare
  v_role text := public.biz_role(p_shop, p_user);
  v_sale public.biz_sales;
begin
  if v_role is null then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  select * into v_sale from public.biz_sales where shop_id = p_shop and no = p_no;
  if not found or (v_role = 'salesman' and v_sale.actor_id <> p_user) then
    return jsonb_build_object('error', 'not_found');
  end if;
  return jsonb_build_object(
    'no', v_sale.no, 'kind', v_sale.kind, 'day', v_sale.day, 'price_kind', v_sale.price_kind,
    'of_sale', (select o.no from public.biz_sales o where o.shop_id = p_shop and o.id = v_sale.sale_id),
    'returns', (select coalesce(jsonb_agg(r.no order by r.no), '[]'::jsonb) from public.biz_sales r where r.shop_id = p_shop and r.sale_id = v_sale.id),
    'person', (select public.biz_person_json(p) from public.biz_people p where p.shop_id = p_shop and p.id = v_sale.person_id),
    'subtotal', v_sale.subtotal, 'bill_discount', v_sale.bill_discount, 'total', v_sale.total, 'paid_now', v_sale.paid_now,
    'returned', v_sale.returned, 'open', v_sale.open_amount, 'due_on', v_sale.due_on, 'note', v_sale.note,
    'cancelled', v_sale.cancelled_at is not null, 'cancel_reason', v_sale.cancel_reason,
    'tax_rate', v_sale.tax_rate, 'tax', v_sale.tax,
    'tax_no', case when v_sale.tax_rate is not null then (select t.tax_no from public.biz_tax_settings t where t.shop_id = p_shop) end,
    'by', (select m.name from public.biz_members m where m.shop_id = p_shop and m.user_id = v_sale.actor_id),
    'approver', (select m.name from public.biz_members m where m.shop_id = p_shop and m.user_id = v_sale.approver_id),
    'items', (select jsonb_agg(jsonb_build_object('id', i.id, 'product_id', i.product_id, 'name', i.name, 'qty', i.qty, 'unit', i.unit,
        'base_qty', i.base_qty, 'price', i.price, 'discount', i.discount, 'net', i.net,
        'returned_qty', i.returned_qty, 'returned_value', i.returned_value)
        || coalesce((select jsonb_strip_nulls(jsonb_build_object('style_id', p.style_id, 'base_unit', p.base_unit, 'colour', p.colour)) from public.biz_products p
          where p.shop_id = p_shop and p.id = i.product_id), '{}'::jsonb)
        || case when i.set_no is null then '{}'::jsonb
          else jsonb_build_object('set', jsonb_build_object('id', i.set_id, 'no', i.set_no, 'name', i.set_name, 'qty', i.set_qty, 'price', i.set_price)) end order by i.line)
      from public.biz_sale_items i where i.shop_id = p_shop and i.sale_id = v_sale.id),
    'payments', (select coalesce(jsonb_agg(jsonb_build_object('day', y.day, 'amount', y.amount, 'method', y.method) order by y.created_at), '[]'::jsonb)
      from public.biz_payments y where y.shop_id = p_shop and y.sale_id = v_sale.id))
    || case when v_role in ('owner', 'manager') and v_sale.kind = 'sale' then jsonb_build_object('stock', (
        select jsonb_build_object(
          'lines', coalesce(jsonb_agg(jsonb_build_object('item_id', c.item_id, 'which', c.which, 'thaan', c.thaan_gaz, 'qty', c.qty - c.returned, 'cost', c.cost, 'waiting', c.waiting)
            order by i.line, c.seq), '[]'::jsonb),
          -- empty as long as one purchase rate is not known
          'cost', sum((c.qty - c.returned) * c.cost) + case when bool_or(c.cost is null and c.qty > c.returned) then null else 0 end)
        from public.biz_item_costs c join public.biz_sale_items i on i.shop_id = c.shop_id and i.id = c.item_id
        where c.shop_id = p_shop and i.sale_id = v_sale.id)) else '{}'::jsonb end
    -- a sale that was half of an exchange says for which one
    || coalesce((select jsonb_build_object('exchange_of', o.no) from public.biz_sales r
        join public.biz_sales o on o.shop_id = r.shop_id and o.id = r.sale_id
        where r.shop_id = p_shop and r.draft_id = v_sale.draft_id and r.kind = 'return' and v_sale.kind = 'sale'), '{}'::jsonb);
end $function$;

-- The lines of a supplier bill name the smallest unit and the colour.
create or replace function public.biz_purchase_get(p_shop uuid, p_user uuid, p_no integer)
returns jsonb language plpgsql stable set search_path = '' as $$
declare
  v_row public.biz_purchases;
begin
  if coalesce(public.biz_role(p_shop, p_user), '') not in ('owner', 'manager', 'accounts') then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  select * into v_row from public.biz_purchases where shop_id = p_shop and no = p_no;
  if not found then
    return jsonb_build_object('error', 'not_found');
  end if;
  return jsonb_build_object(
    'no', v_row.no, 'kind', v_row.kind, 'day', v_row.day, 'bill_no', v_row.bill_no,
    'of_purchase', (select o.no from public.biz_purchases o where o.shop_id = p_shop and o.id = v_row.purchase_id),
    'returns', (select coalesce(jsonb_agg(r.no order by r.no), '[]'::jsonb) from public.biz_purchases r where r.shop_id = p_shop and r.purchase_id = v_row.id),
    'person', (select public.biz_person_json(p) from public.biz_people p where p.shop_id = p_shop and p.id = v_row.person_id),
    'subtotal', v_row.subtotal, 'extra_cost', v_row.extra_cost, 'tax', v_row.tax, 'total', v_row.total, 'paid_now', v_row.paid_now,
    'returned', v_row.returned, 'open', v_row.open_amount, 'note', v_row.note, 'photo', v_row.file_id is not null,
    'cancelled', v_row.cancelled_at is not null, 'cancel_reason', v_row.cancel_reason,
    'by', (select m.name from public.biz_members m where m.shop_id = p_shop and m.user_id = v_row.actor_id),
    'items', (select jsonb_agg(jsonb_build_object('id', i.id, 'product_id', i.product_id, 'name', i.name, 'qty', i.qty, 'unit', i.unit,
        'base_qty', i.base_qty, 'price', i.price, 'discount', i.discount, 'net', i.net, 'value', i.value, 'cost', i.cost, 'expiry', i.expiry,
        'returned_qty', i.returned_qty, 'returned_value', i.returned_value)
        || coalesce((select jsonb_strip_nulls(jsonb_build_object('base_unit', p.base_unit, 'colour', p.colour)) from public.biz_products p
          where p.shop_id = p_shop and p.id = i.product_id), '{}'::jsonb) order by i.line)
      from public.biz_purchase_items i where i.shop_id = p_shop and i.purchase_id = v_row.id),
    'payments', (select coalesce(jsonb_agg(jsonb_build_object('day', y.day, 'amount', -y.amount, 'method', y.method) order by y.created_at), '[]'::jsonb)
      from public.biz_payments y where y.shop_id = p_shop and y.purchase_id = v_row.id));
end $$;

-- The lines of an order name the smallest unit and the colour as well.
create or replace function public.biz_order_get(p_shop uuid, p_user uuid, p_kind text, p_no integer)
returns jsonb language plpgsql stable set search_path = '' as $$
declare
  v_role text := public.biz_role(p_shop, p_user);
  v_row public.biz_orders;
begin
  if coalesce(v_role, '') not in ('owner', 'manager', 'salesman') then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  select * into v_row from public.biz_orders where shop_id = p_shop and kind = p_kind and no = p_no;
  if not found or (v_role = 'salesman' and v_row.actor_id <> p_user) then
    return jsonb_build_object('error', 'not_found');
  end if;
  return jsonb_build_object(
    'no', v_row.no, 'kind', v_row.kind, 'state', v_row.state, 'day', v_row.day, 'for_day', v_row.for_day, 'price_kind', v_row.price_kind,
    'person', (select public.biz_person_json(p) from public.biz_people p where p.shop_id = p_shop and p.id = v_row.person_id),
    'total', v_row.total, 'note', v_row.note,
    'sale_no', (select s.no from public.biz_sales s where s.shop_id = p_shop and s.id = v_row.sale_id),
    'by', (select m.name from public.biz_members m where m.shop_id = p_shop and m.user_id = v_row.actor_id),
    'closed_by', (select m.name from public.biz_members m where m.shop_id = p_shop and m.user_id = v_row.closed_by),
    'items', (select jsonb_agg(jsonb_build_object('product_id', i.product_id, 'name', i.name, 'qty', i.qty, 'unit', i.unit,
        'base_qty', i.base_qty, 'price', i.price, 'discount', i.discount, 'net', i.net)
        || coalesce((select jsonb_strip_nulls(jsonb_build_object('base_unit', p.base_unit, 'colour', p.colour)) from public.biz_products p
          where p.shop_id = p_shop and p.id = i.product_id), '{}'::jsonb)
        || case when i.set_no is null then '{}'::jsonb
          else jsonb_build_object('set', jsonb_build_object('id', i.set_id, 'no', i.set_no, 'name', i.set_name, 'qty', i.set_qty, 'price', i.set_price)) end order by i.line)
      from public.biz_order_items i where i.shop_id = p_shop and i.order_id = v_row.id));
end $$;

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
