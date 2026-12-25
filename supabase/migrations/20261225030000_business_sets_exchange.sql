-- dYna Business, clothing, step 3: sets, and exchanging goods in one card.
-- Plan: docs/dYna-Business-Workspace-Plan.md, "Clothing in detail".
-- Additive: two new tables, five empty columns on the lines of sales and orders,
-- wider functions. A bill without a set is saved and read as before.
begin;
set local lock_timeout = '5s';

-- A set has no stock of its own: it is a list of products with one price.
create table public.biz_sets (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.biz_shops (id),
  name text not null check (name = btrim(name) and char_length(name) between 1 and 80),
  retail numeric(14, 2) null check (retail >= 0),
  wholesale numeric(14, 2) null check (wholesale >= 0),
  rev integer not null default 1,
  created_at timestamptz not null default now(),
  archived_at timestamptz null,
  unique (shop_id, id)
);
create unique index biz_sets_name_idx on public.biz_sets (shop_id, lower(name)) where archived_at is null;

create table public.biz_set_items (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.biz_shops (id),
  set_id uuid not null,
  -- a change writes new lines with the new number of the set; the old ones stay
  rev integer not null,
  line integer not null,
  -- one size of a product in sizes and colours, or an ordinary product
  style_id uuid null,
  product_id uuid null,
  size text null,
  -- empty: the colour is chosen while selling
  colour text null,
  qty numeric(14, 3) not null check (qty > 0),
  unit text not null,
  unique (shop_id, set_id, rev, line),
  check ((style_id is null) <> (product_id is null)),
  check (style_id is not null or (size is null and colour is null)),
  foreign key (shop_id, set_id) references public.biz_sets (shop_id, id),
  foreign key (shop_id, style_id) references public.biz_styles (shop_id, id),
  foreign key (shop_id, product_id) references public.biz_products (shop_id, id)
);

-- set_no: the first, second … set of this bill; price: of one set
alter table public.biz_sale_items
  add column set_id uuid null,
  add column set_no integer null check (set_no > 0),
  add column set_name text null check (char_length(set_name) between 1 and 120),
  add column set_qty numeric(14, 3) null check (set_qty > 0),
  add column set_price numeric(14, 2) null check (set_price >= 0),
  add constraint biz_sale_items_set_fkey foreign key (shop_id, set_id) references public.biz_sets (shop_id, id),
  add constraint biz_sale_items_set_check check (num_nulls(set_id, set_no, set_name, set_qty, set_price) in (0, 5));
alter table public.biz_order_items
  add column set_id uuid null,
  add column set_no integer null check (set_no > 0),
  add column set_name text null check (char_length(set_name) between 1 and 120),
  add column set_qty numeric(14, 3) null check (set_qty > 0),
  add column set_price numeric(14, 2) null check (set_price >= 0),
  add constraint biz_order_items_set_fkey foreign key (shop_id, set_id) references public.biz_sets (shop_id, id),
  add constraint biz_order_items_set_check check (num_nulls(set_id, set_no, set_name, set_qty, set_price) in (0, 5));

alter table public.biz_sets enable row level security;
alter table public.biz_set_items enable row level security;
revoke all on public.biz_sets, public.biz_set_items from public, anon, authenticated, service_role;
grant select, insert, update on public.biz_sets to service_role;
grant select, insert on public.biz_set_items to service_role;

alter table public.biz_drafts drop constraint biz_drafts_kind_check;
alter table public.biz_drafts add constraint biz_drafts_kind_check check (kind in
  ('product', 'prices', 'adjust', 'count', 'archive', 'import', 'customer', 'sale', 'sale_return', 'sale_cancel', 'customer_payment',
  'supplier', 'purchase', 'purchase_return', 'purchase_cancel', 'supplier_payment', 'expense', 'expense_cancel', 'money_move', 'owner_money', 'day_closing',
  'order', 'order_status', 'quotation', 'rate_list', 'area',
  'warehouse', 'transfer', 'employee', 'attendance', 'staff_advance', 'salary', 'salary_cancel', 'gst', 'style', 'set', 'exchange'));

create or replace function public.biz_kind_roles(p_kind text)
returns text[] language sql immutable set search_path = '' as $$
  select case
    when p_kind in ('product', 'prices', 'adjust', 'count', 'archive', 'import', 'sale_return', 'sale_cancel', 'purchase_cancel',
      'expense_cancel', 'owner_money', 'order_status', 'rate_list', 'area', 'warehouse', 'transfer', 'employee', 'salary_cancel', 'gst', 'style', 'set', 'exchange')
      then array['owner', 'manager']
    when p_kind in ('sale', 'customer', 'order', 'quotation') then array['owner', 'manager', 'salesman']
    when p_kind in ('customer_payment', 'supplier', 'purchase', 'purchase_return', 'supplier_payment', 'expense', 'money_move', 'day_closing',
      'attendance', 'staff_advance', 'salary')
      then array['owner', 'manager', 'accounts']
    else array[]::text[] end
$$;

-- All sets with their products as they are now. rows: what one line of the set
-- can be; more than one when the colour is still open.
create function public.biz_set_list(p_shop uuid, p_user uuid)
returns jsonb language plpgsql stable set search_path = '' as $$
declare
  v_role text := public.biz_role(p_shop, p_user);
begin
  if coalesce(v_role, '') not in ('owner', 'manager', 'salesman') then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'retail', s.retail, 'wholesale', s.wholesale, 'rev', s.rev,
      'items', (select jsonb_agg(jsonb_build_object('style_id', i.style_id, 'product_id', i.product_id,
          'name', coalesce((select y.name from public.biz_styles y where y.shop_id = p_shop and y.id = i.style_id),
            (select p.name from public.biz_products p where p.shop_id = p_shop and p.id = i.product_id)),
          'size', i.size, 'colour', i.colour, 'qty', i.qty, 'unit', i.unit,
          'rows', (select coalesce(jsonb_agg(public.biz_product_json(p, v_role) order by
              (select c.n from public.biz_styles y, jsonb_array_elements_text(y.colours) with ordinality as c(word, n)
                where y.shop_id = p_shop and y.id = p.style_id and lower(c.word) = lower(p.colour) limit 1), p.id), '[]'::jsonb)
            from public.biz_products p
            where p.shop_id = p_shop and p.archived_at is null
              and (p.id = i.product_id or (p.style_id = i.style_id and lower(coalesce(p.size, '')) = lower(coalesce(i.size, ''))
                and (i.colour is null or lower(p.colour) = lower(i.colour)))))) order by i.line)
        from public.biz_set_items i where i.shop_id = p_shop and i.set_id = s.id and i.rev = s.rev)) order by lower(s.name), s.id), '[]'::jsonb)
    from public.biz_sets s where s.shop_id = p_shop and s.archived_at is null);
end $$;

create function public.biz_save_set(p_shop uuid, p_user uuid, p_draft uuid, p_data jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_id uuid := (p_data ->> 'id')::uuid;
  v_new boolean := v_id is null;
  v_gone boolean := coalesce((p_data ->> 'gone')::boolean, false);
begin
  if not public.biz_allowed(p_shop, p_user, array['owner', 'manager']) then
    perform public.biz_stop('not_allowed');
  end if;
  if v_new then
    insert into public.biz_sets (shop_id, name, retail, wholesale)
      values (p_shop, p_data ->> 'name', (p_data ->> 'retail')::numeric, (p_data ->> 'wholesale')::numeric) returning id into v_id;
  else
    update public.biz_sets set name = p_data ->> 'name', retail = (p_data ->> 'retail')::numeric, wholesale = (p_data ->> 'wholesale')::numeric,
        rev = rev + 1, archived_at = case when v_gone then clock_timestamp() end
      where shop_id = p_shop and id = v_id and archived_at is null and rev = (p_data ->> 'rev')::integer;
    if not found then
      perform public.biz_stop('changed');
    end if;
  end if;
  if not v_gone then
    if jsonb_array_length(p_data -> 'items') = 0 or exists (select 1 from jsonb_array_elements(p_data -> 'items') i
      where not exists (select 1 from public.biz_products p where p.shop_id = p_shop and p.id = (i ->> 'product_id')::uuid and p.archived_at is null)
        and not exists (select 1 from public.biz_styles s where s.shop_id = p_shop and s.id = (i ->> 'style_id')::uuid and s.archived_at is null)) then
      perform public.biz_stop('not_found');
    end if;
    insert into public.biz_set_items (shop_id, set_id, rev, line, style_id, product_id, size, colour, qty, unit)
      select p_shop, v_id, (select s.rev from public.biz_sets s where s.shop_id = p_shop and s.id = v_id), t.n, (t.i ->> 'style_id')::uuid, (t.i ->> 'product_id')::uuid, t.i ->> 'size', t.i ->> 'colour', (t.i ->> 'qty')::numeric, t.i ->> 'unit'
      from jsonb_array_elements(p_data -> 'items') with ordinality as t(i, n);
  end if;
  insert into public.biz_changes (shop_id, actor_id, action, details)
    values (p_shop, p_user, case when v_new then 'set.created' when v_gone then 'set.removed' else 'set.updated' end,
      jsonb_build_object('name', p_data ->> 'name', 'draft_id', p_draft));
  return jsonb_build_object('set_id', v_id, 'name', p_data ->> 'name', 'new', v_new, 'gone', v_gone);
end $$;

-- One card, one transaction: the goods come back, the others go out. Both halves
-- are the ordinary return and the ordinary sale, so stock, udhaar and money add up.
create function public.biz_save_exchange(p_shop uuid, p_user uuid, p_draft uuid, p_data jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_back jsonb;
  v_sale jsonb;
begin
  if not public.biz_allowed(p_shop, p_user, array['owner', 'manager']) then
    perform public.biz_stop('not_allowed');
  end if;
  if not exists (select 1 from public.biz_sales where shop_id = p_shop and no = (p_data #>> '{back,sale_no}')::integer
    and person_id is not distinct from (p_data #>> '{sale,person_id}')::uuid) then
    perform public.biz_stop('not_found');
  end if;
  v_back := public.biz_save_sale_return(p_shop, p_user, p_draft, p_data -> 'back');
  v_sale := public.biz_save_sale(p_shop, p_user, p_draft, p_data -> 'sale');
  return jsonb_build_object('sale_no', v_sale -> 'sale_no', 'of_sale', v_back -> 'of_sale', 'total', v_sale -> 'total');
end $$;

create or replace function public.biz_save_sale(p_shop uuid, p_user uuid, p_draft uuid, p_data jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_person public.biz_people;
  v_product public.biz_products;
  v_lot public.biz_stock_lots;
  v_need record;
  v_item jsonb;
  v_line integer := 0;
  v_sale uuid;
  v_no integer;
  v_item_id uuid;
  v_left numeric;
  v_take numeric;
  v_value numeric;
  v_stock numeric;
  v_total numeric := (p_data ->> 'total')::numeric;
  v_paid numeric := (p_data ->> 'paid')::numeric;
  v_day date := (p_data ->> 'date')::date;
begin
  if not public.biz_allowed(p_shop, p_user, array['owner', 'manager', 'salesman']) then
    perform public.biz_stop('not_allowed');
  end if;
  if (select sum((i ->> 'net')::numeric) from jsonb_array_elements(p_data -> 'items') i) is distinct from v_total then
    perform public.biz_stop('changed');
  end if;
  -- numbers without gaps: one sale of a shop after the other
  perform 1 from public.biz_shops where id = p_shop for no key update;
  -- products first, always in the same order, then the person
  for v_need in
    select (i ->> 'id')::uuid as id, sum((i ->> 'base_qty')::numeric) as qty,
      min((i ->> 'stock')::numeric) as stock, min((i ->> 'rev')::integer) as rev
    from jsonb_array_elements(p_data -> 'items') i group by 1 order by 1
  loop
    select * into v_product from public.biz_products
      where shop_id = p_shop and id = v_need.id and archived_at is null for update;
    if not found then
      perform public.biz_stop('not_found');
    end if;
    if v_product.stock <> v_need.stock or v_product.rev <> v_need.rev then
      perform public.biz_stop('changed');
    end if;
  end loop;
  if p_data ->> 'person_id' is null then
    -- without a name there is nobody who could owe the rest
    if v_paid <> v_total then
      perform public.biz_stop('not_found');
    end if;
  else
    select * into v_person from public.biz_people
      where shop_id = p_shop and id = (p_data ->> 'person_id')::uuid and kind = 'customer' and archived_at is null for update;
    if not found then
      perform public.biz_stop('not_found');
    end if;
    if v_person.balance <> (p_data ->> 'balance')::numeric or v_person.rev <> (p_data ->> 'person_rev')::integer then
      perform public.biz_stop('changed');
    end if;
  end if;

  select coalesce(max(no), 0) + 1 into v_no from public.biz_sales where shop_id = p_shop;
  insert into public.biz_sales (shop_id, no, kind, person_id, day, price_kind, subtotal, bill_discount, total, paid_now,
      due_on, note, actor_id, draft_id)
    values (p_shop, v_no, 'sale', v_person.id, v_day, p_data ->> 'price_kind', (p_data ->> 'subtotal')::numeric,
      (p_data ->> 'bill_discount')::numeric, v_total, v_paid, (p_data ->> 'due_on')::date, p_data ->> 'note', p_user, p_draft)
    returning id into v_sale;
  for v_item in select t.i from jsonb_array_elements(p_data -> 'items') with ordinality as t(i, n) order by t.n loop
    v_line := v_line + 1;
    v_left := (v_item ->> 'base_qty')::numeric;
    v_value := 0;
    insert into public.biz_sale_items (shop_id, sale_id, line, product_id, name, qty, unit, base_qty, price, discount, net,
        set_id, set_no, set_name, set_qty, set_price)
      values (p_shop, v_sale, v_line, (v_item ->> 'id')::uuid, v_item ->> 'name', (v_item ->> 'qty')::numeric, v_item ->> 'unit',
        v_left, (v_item ->> 'price')::numeric, (v_item ->> 'discount')::numeric, (v_item ->> 'net')::numeric,
        (v_item #>> '{set,id}')::uuid, (v_item #>> '{set,no}')::integer, v_item #>> '{set,name}', (v_item #>> '{set,qty}')::numeric, (v_item #>> '{set,price}')::numeric)
      returning id into v_item_id;
    update public.biz_products set stock = stock - v_left
      where shop_id = p_shop and id = (v_item ->> 'id')::uuid returning stock into v_stock;
    for v_lot in select * from public.biz_stock_lots
      where shop_id = p_shop and product_id = (v_item ->> 'id')::uuid and remaining > 0 order by seq for update
    loop
      exit when v_left <= 0;
      v_take := least(v_left, v_lot.remaining);
      update public.biz_stock_lots set remaining = remaining - v_take where id = v_lot.id;
      insert into public.biz_item_costs (shop_id, item_id, qty, cost) values (p_shop, v_item_id, v_take, v_lot.cost);
      v_value := v_value + v_take * v_lot.cost; -- stays empty when a price is not known
      v_left := v_left - v_take;
    end loop;
    -- more than the record holds: the last price counts until the goods come in
    if v_left > 0 then
      insert into public.biz_item_costs (shop_id, item_id, qty, cost, waiting)
        select p_shop, v_item_id, v_left, last_cost, true from public.biz_products
        where shop_id = p_shop and id = (v_item ->> 'id')::uuid
        returning v_value + qty * cost into v_value;
    end if;
    insert into public.biz_stock_moves (shop_id, product_id, change, stock_after, reason, value, note, actor_id, draft_id)
      values (p_shop, (v_item ->> 'id')::uuid, -(v_item ->> 'base_qty')::numeric, v_stock, 'sale', round(v_value, 2), null, p_user, p_draft);
  end loop;
  if v_paid > 0 then
    insert into public.biz_payments (shop_id, person_id, sale_id, amount, method, day, actor_id, draft_id)
      values (p_shop, v_person.id, v_sale, v_paid, p_data ->> 'method', v_day, p_user, p_draft);
  end if;
  if v_person.id is not null then
    perform public.biz_ledger_add(p_shop, p_user, p_draft, v_person.id, 'sale', v_total, v_sale, v_day, null);
    perform public.biz_ledger_add(p_shop, p_user, p_draft, v_person.id, 'payment', -v_paid, v_sale, v_day, null);
    perform public.biz_settle(p_shop, p_user, v_person.id);
  end if;
  insert into public.biz_changes (shop_id, actor_id, action, details)
    values (p_shop, p_user, 'sale.created', jsonb_build_object('no', v_no, 'name', v_person.name, 'total', v_total, 'draft_id', p_draft));
  return jsonb_build_object('sale_no', v_no, 'name', v_person.name, 'total', v_total);
end $$;

create or replace function public.biz_sale_get(p_shop uuid, p_user uuid, p_no integer)
returns jsonb language plpgsql stable set search_path = '' as $$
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
    'items', (select jsonb_agg(jsonb_build_object('id', i.id, 'product_id', i.product_id, 'name', i.name, 'qty', i.qty, 'unit', i.unit,
        'base_qty', i.base_qty, 'price', i.price, 'discount', i.discount, 'net', i.net,
        'returned_qty', i.returned_qty, 'returned_value', i.returned_value)
        || coalesce((select jsonb_build_object('style_id', p.style_id) from public.biz_products p
          where p.shop_id = p_shop and p.id = i.product_id and p.style_id is not null), '{}'::jsonb)
        || case when i.set_no is null then '{}'::jsonb
          else jsonb_build_object('set', jsonb_build_object('id', i.set_id, 'no', i.set_no, 'name', i.set_name, 'qty', i.set_qty, 'price', i.set_price)) end order by i.line)
      from public.biz_sale_items i where i.shop_id = p_shop and i.sale_id = v_sale.id),
    'payments', (select coalesce(jsonb_agg(jsonb_build_object('day', y.day, 'amount', y.amount, 'method', y.method) order by y.created_at), '[]'::jsonb)
      from public.biz_payments y where y.shop_id = p_shop and y.sale_id = v_sale.id))
    -- a sale that was half of an exchange says for which one
    || coalesce((select jsonb_build_object('exchange_of', o.no) from public.biz_sales r
        join public.biz_sales o on o.shop_id = r.shop_id and o.id = r.sale_id
        where r.shop_id = p_shop and r.draft_id = v_sale.draft_id and r.kind = 'return' and v_sale.kind = 'sale'), '{}'::jsonb);
end $$;

create or replace function public.biz_order_add(p_shop uuid, p_user uuid, p_draft uuid, p_kind text, p_data jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_person public.biz_people;
  v_item jsonb;
  v_line integer := 0;
  v_order uuid;
  v_no integer;
  v_total numeric := (p_data ->> 'total')::numeric;
begin
  if not public.biz_allowed(p_shop, p_user, array['owner', 'manager', 'salesman']) then
    perform public.biz_stop('not_allowed');
  end if;
  if (select sum((i ->> 'net')::numeric) from jsonb_array_elements(p_data -> 'items') i) is distinct from v_total then
    perform public.biz_stop('changed');
  end if;
  -- numbers without gaps
  perform 1 from public.biz_shops where id = p_shop for no key update;
  if exists (select 1 from jsonb_array_elements(p_data -> 'items') i where not exists (
    select 1 from public.biz_products p where p.shop_id = p_shop and p.id = (i ->> 'id')::uuid and p.archived_at is null)) then
    perform public.biz_stop('not_found');
  end if;
  if p_data ->> 'person_id' is not null then
    select * into v_person from public.biz_people
      where shop_id = p_shop and id = (p_data ->> 'person_id')::uuid and kind = 'customer' and archived_at is null for share;
    if not found then
      perform public.biz_stop('not_found');
    end if;
  elsif p_kind = 'order' then
    perform public.biz_stop('not_found');
  end if;
  select coalesce(max(no), 0) + 1 into v_no from public.biz_orders where shop_id = p_shop and kind = p_kind;
  insert into public.biz_orders (shop_id, kind, no, person_id, day, for_day, price_kind, total, note, actor_id, draft_id)
    values (p_shop, p_kind, v_no, v_person.id, (p_data ->> 'date')::date, (p_data ->> 'for_day')::date, p_data ->> 'price_kind',
      v_total, p_data ->> 'note', p_user, p_draft)
    returning id into v_order;
  for v_item in select t.i from jsonb_array_elements(p_data -> 'items') with ordinality as t(i, n) order by t.n loop
    v_line := v_line + 1;
    insert into public.biz_order_items (shop_id, order_id, line, product_id, name, qty, unit, base_qty, price, discount, net,
        set_id, set_no, set_name, set_qty, set_price)
      values (p_shop, v_order, v_line, (v_item ->> 'id')::uuid, v_item ->> 'name', (v_item ->> 'qty')::numeric, v_item ->> 'unit',
        (v_item ->> 'base_qty')::numeric, (v_item ->> 'price')::numeric, (v_item ->> 'discount')::numeric, (v_item ->> 'net')::numeric,
        (v_item #>> '{set,id}')::uuid, (v_item #>> '{set,no}')::integer, v_item #>> '{set,name}', (v_item #>> '{set,qty}')::numeric, (v_item #>> '{set,price}')::numeric);
  end loop;
  insert into public.biz_changes (shop_id, actor_id, action, details)
    values (p_shop, p_user, p_kind || '.created', jsonb_build_object('no', v_no, 'name', v_person.name, 'total', v_total, 'draft_id', p_draft));
  return jsonb_build_object('order_no', v_no, 'name', v_person.name, 'total', v_total);
end $$;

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
        || case when i.set_no is null then '{}'::jsonb
          else jsonb_build_object('set', jsonb_build_object('id', i.set_id, 'no', i.set_no, 'name', i.set_name, 'qty', i.set_qty, 'price', i.set_price)) end order by i.line)
      from public.biz_order_items i where i.shop_id = p_shop and i.order_id = v_row.id));
end $$;

create or replace function public.biz_draft_save(p_shop uuid, p_user uuid, p_draft uuid, p_hash text)
returns jsonb language plpgsql set search_path = '' as $$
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
