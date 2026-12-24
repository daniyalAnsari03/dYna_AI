-- dYna Business, step 3: customers, sales, returns, credit and payments.
-- Plan: docs/dYna-Business-Workspace-Plan.md, "Step 3 in detail".
-- APPLIED to Upgrade_TaskForce on 2026-12-24. Never edit or run it again.
-- Existing rows stay as they are. Two check lists get longer and biz_kind_roles
-- and biz_draft_save know the new cards.
begin;
set local lock_timeout = '5s';

create table public.biz_people (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.biz_shops (id),
  kind text not null check (kind in ('customer', 'supplier')),
  name text not null check (name = btrim(name) and char_length(name) between 1 and 80),
  name_key text generated always as (public.biz_fold(name)) stored,
  phone text null check (char_length(phone) between 1 and 30),
  area text null check (char_length(area) between 1 and 60),
  -- empty is no limit, 0 is no credit at all
  credit_limit numeric(14, 2) null check (credit_limit >= 0),
  -- the sum of the ledger; above zero the person owes the shop
  balance numeric(14, 2) not null default 0,
  rev integer not null default 1,
  created_at timestamptz not null default now(),
  archived_at timestamptz null,
  unique (shop_id, id)
);
create index biz_people_name_idx on public.biz_people (shop_id, kind, lower(name));

create table public.biz_sales (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.biz_shops (id),
  no integer not null check (no > 0),
  kind text not null check (kind in ('sale', 'return')),
  sale_id uuid null,
  person_id uuid null,
  day date not null,
  price_kind text null check (price_kind in ('retail', 'wholesale')),
  subtotal numeric(14, 2) not null check (subtotal >= 0),
  bill_discount numeric(14, 2) not null default 0 check (bill_discount >= 0),
  total numeric(14, 2) not null check (total >= 0),
  paid_now numeric(14, 2) not null default 0 check (paid_now >= 0 and paid_now <= total),
  -- value of goods that came back
  returned numeric(14, 2) not null default 0 check (returned >= 0 and returned <= total),
  -- what the customer still owes for this sale, oldest sales paid first
  open_amount numeric(14, 2) not null default 0 check (open_amount >= 0),
  due_on date null,
  note text null check (char_length(note) <= 300),
  actor_id uuid not null,
  draft_id uuid not null,
  created_at timestamptz not null default clock_timestamp(),
  cancelled_at timestamptz null,
  cancel_reason text null check (char_length(cancel_reason) <= 200),
  unique (shop_id, id),
  unique (shop_id, no),
  check ((kind = 'return') = (sale_id is not null)),
  check (total = subtotal - bill_discount),
  foreign key (shop_id, sale_id) references public.biz_sales (shop_id, id),
  foreign key (shop_id, person_id) references public.biz_people (shop_id, id),
  foreign key (shop_id, actor_id) references public.biz_members (shop_id, user_id),
  foreign key (shop_id, draft_id) references public.biz_drafts (shop_id, id)
);
create index biz_sales_day_idx on public.biz_sales (shop_id, day desc, no desc);
create index biz_sales_person_idx on public.biz_sales (shop_id, person_id, no desc);

create table public.biz_sale_items (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.biz_shops (id),
  sale_id uuid not null,
  line integer not null,
  product_id uuid not null,
  -- as it was called and sold on that day
  name text not null,
  qty numeric(14, 3) not null check (qty > 0),
  unit text not null,
  base_qty numeric(14, 3) not null check (base_qty > 0),
  price numeric(14, 2) not null check (price >= 0),
  discount numeric(14, 2) not null default 0 check (discount >= 0),
  -- after the line discount and this line's share of the bill discount
  net numeric(14, 2) not null check (net >= 0),
  returned_qty numeric(14, 3) not null default 0 check (returned_qty >= 0 and returned_qty <= base_qty),
  returned_value numeric(14, 2) not null default 0 check (returned_value >= 0 and returned_value <= net),
  unique (shop_id, id),
  unique (shop_id, sale_id, line),
  foreign key (shop_id, sale_id) references public.biz_sales (shop_id, id),
  foreign key (shop_id, product_id) references public.biz_products (shop_id, id)
);

-- What the pieces of a line had cost, oldest lots first.
create table public.biz_item_costs (
  id uuid primary key default gen_random_uuid(),
  seq bigint generated always as identity,
  shop_id uuid not null references public.biz_shops (id),
  item_id uuid not null,
  qty numeric(14, 3) not null check (qty > 0),
  returned numeric(14, 3) not null default 0 check (returned >= 0 and returned <= qty),
  -- empty is not known, which is not zero
  cost numeric(14, 4) null check (cost >= 0),
  foreign key (shop_id, item_id) references public.biz_sale_items (shop_id, id)
);
create index biz_item_costs_item_idx on public.biz_item_costs (shop_id, item_id, seq);

create table public.biz_payments (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.biz_shops (id),
  person_id uuid null,
  sale_id uuid null,
  -- above zero came in, below zero went out
  amount numeric(14, 2) not null check (amount <> 0),
  method text not null check (char_length(method) between 1 and 30),
  day date not null,
  note text null check (char_length(note) <= 300),
  actor_id uuid not null,
  draft_id uuid not null,
  created_at timestamptz not null default clock_timestamp(),
  unique (shop_id, id),
  foreign key (shop_id, person_id) references public.biz_people (shop_id, id),
  foreign key (shop_id, sale_id) references public.biz_sales (shop_id, id),
  foreign key (shop_id, actor_id) references public.biz_members (shop_id, user_id),
  foreign key (shop_id, draft_id) references public.biz_drafts (shop_id, id)
);
create index biz_payments_day_idx on public.biz_payments (shop_id, day desc);
create index biz_payments_sale_idx on public.biz_payments (shop_id, sale_id);

create table public.biz_ledger (
  id uuid primary key default gen_random_uuid(),
  seq bigint generated always as identity,
  shop_id uuid not null references public.biz_shops (id),
  person_id uuid not null,
  kind text not null check (kind in ('opening', 'sale', 'payment', 'return', 'refund', 'cancel')),
  amount numeric(14, 2) not null check (amount <> 0),
  balance_after numeric(14, 2) not null,
  sale_id uuid null,
  day date not null,
  note text null check (char_length(note) <= 300),
  actor_id uuid not null,
  draft_id uuid not null,
  created_at timestamptz not null default clock_timestamp(),
  foreign key (shop_id, person_id) references public.biz_people (shop_id, id),
  foreign key (shop_id, sale_id) references public.biz_sales (shop_id, id),
  foreign key (shop_id, actor_id) references public.biz_members (shop_id, user_id),
  foreign key (shop_id, draft_id) references public.biz_drafts (shop_id, id)
);
create index biz_ledger_person_idx on public.biz_ledger (shop_id, person_id, seq desc);

-- No policies on purpose: only the backend (service role) uses these tables.
do $$
declare
  t text;
begin
  foreach t in array array['biz_people', 'biz_sales', 'biz_sale_items', 'biz_item_costs', 'biz_payments', 'biz_ledger']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated, service_role', t);
    execute format('grant select, insert on public.%I to service_role', t);
  end loop;
end $$;
-- payments and the ledger are only ever added
grant update on public.biz_people, public.biz_sales, public.biz_sale_items, public.biz_item_costs to service_role;

alter table public.biz_drafts drop constraint biz_drafts_kind_check;
alter table public.biz_drafts add constraint biz_drafts_kind_check check (kind in
  ('product', 'prices', 'adjust', 'count', 'archive', 'import', 'customer', 'sale', 'sale_return', 'sale_cancel', 'customer_payment'));
alter table public.biz_stock_moves drop constraint biz_stock_moves_reason_check;
alter table public.biz_stock_moves add constraint biz_stock_moves_reason_check check (reason in
  ('opening', 'received', 'damaged', 'lost', 'found', 'own_use', 'expired', 'count', 'sale', 'sale_return', 'sale_cancel'));

create or replace function public.biz_kind_roles(p_kind text)
returns text[] language sql immutable set search_path = '' as $$
  select case
    when p_kind in ('product', 'prices', 'adjust', 'count', 'archive', 'import', 'sale_return', 'sale_cancel')
      then array['owner', 'manager']
    when p_kind in ('sale', 'customer') then array['owner', 'manager', 'salesman']
    when p_kind = 'customer_payment' then array['owner', 'manager', 'accounts']
    else array[]::text[] end
$$;

-- ------------------------------------------------------------------ helpers

create function public.biz_ledger_add(
  p_shop uuid, p_user uuid, p_draft uuid, p_person uuid, p_kind text, p_amount numeric, p_sale uuid, p_day date, p_note text
) returns void language plpgsql set search_path = '' as $$
declare
  v_balance numeric;
begin
  if not public.biz_allowed(p_shop, p_user, array['owner', 'manager', 'accounts', 'salesman']) then
    perform public.biz_stop('not_allowed');
  end if;
  if p_amount = 0 then
    return;
  end if;
  update public.biz_people set balance = balance + p_amount
    where shop_id = p_shop and id = p_person returning balance into v_balance;
  if not found then
    perform public.biz_stop('not_found');
  end if;
  insert into public.biz_ledger (shop_id, person_id, kind, amount, balance_after, sale_id, day, note, actor_id, draft_id)
    values (p_shop, p_person, p_kind, p_amount, v_balance, p_sale, p_day, p_note, p_user, p_draft);
end $$;

-- The oldest sales are paid first, so what is still owed belongs to the newest.
create function public.biz_settle(p_shop uuid, p_user uuid, p_person uuid)
returns void language plpgsql set search_path = '' as $$
declare
  v_left numeric;
  v_open numeric;
  v_sale public.biz_sales;
begin
  if not public.biz_allowed(p_shop, p_user, array['owner', 'manager', 'accounts', 'salesman']) then
    perform public.biz_stop('not_allowed');
  end if;
  select greatest(balance, 0) into v_left from public.biz_people where shop_id = p_shop and id = p_person;
  for v_sale in select * from public.biz_sales
    where shop_id = p_shop and person_id = p_person and kind = 'sale' order by no desc for update
  loop
    v_open := case when v_sale.cancelled_at is not null then 0
      else least(v_left, greatest(v_sale.total - v_sale.paid_now - v_sale.returned, 0)) end;
    v_left := v_left - v_open;
    if v_open <> v_sale.open_amount then
      update public.biz_sales set open_amount = v_open where id = v_sale.id;
    end if;
  end loop;
end $$;

-- Pieces of one line come back: into new lots, at the price they had cost.
create function public.biz_item_back(
  p_shop uuid, p_user uuid, p_draft uuid, p_item uuid, p_qty numeric, p_reason text
) returns void language plpgsql set search_path = '' as $$
declare
  v_item public.biz_sale_items;
  v_cost public.biz_item_costs;
  v_left numeric := p_qty;
  v_take numeric;
  v_value numeric := 0;
  v_stock numeric;
begin
  if not public.biz_allowed(p_shop, p_user, array['owner', 'manager']) then
    perform public.biz_stop('not_allowed');
  end if;
  select * into v_item from public.biz_sale_items where shop_id = p_shop and id = p_item;
  for v_cost in select * from public.biz_item_costs
    where shop_id = p_shop and item_id = p_item and returned < qty order by seq desc for update
  loop
    exit when v_left <= 0;
    v_take := least(v_left, v_cost.qty - v_cost.returned);
    update public.biz_item_costs set returned = returned + v_take where id = v_cost.id;
    insert into public.biz_stock_lots (shop_id, product_id, qty, remaining, cost)
      values (p_shop, v_item.product_id, v_take, v_take, v_cost.cost);
    v_value := v_value + v_take * v_cost.cost;
    v_left := v_left - v_take;
  end loop;
  if v_left > 0 then
    perform public.biz_stop('changed');
  end if;
  update public.biz_products set stock = stock + p_qty
    where shop_id = p_shop and id = v_item.product_id returning stock into v_stock;
  insert into public.biz_stock_moves (shop_id, product_id, change, stock_after, reason, value, note, actor_id, draft_id)
    values (p_shop, v_item.product_id, p_qty, v_stock, p_reason, round(v_value, 2), null, p_user, p_draft);
end $$;

-- ------------------------------------------------------------------ saving

create function public.biz_save_customer(p_shop uuid, p_user uuid, p_draft uuid, p_data jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_role text := public.biz_role(p_shop, p_user);
  v_id uuid := (p_data ->> 'id')::uuid;
  v_new boolean := v_id is null;
  v_opening numeric := coalesce((p_data ->> 'opening_balance')::numeric, 0);
  v_old public.biz_people;
begin
  if not public.biz_allowed(p_shop, p_user, array['owner', 'manager', 'salesman'])
    or (v_role = 'salesman' and (not v_new or p_data ->> 'credit_limit' is not null or v_opening <> 0)) then
    perform public.biz_stop('not_allowed');
  end if;
  if v_new then
    insert into public.biz_people (shop_id, kind, name, phone, area, credit_limit)
      values (p_shop, 'customer', p_data ->> 'name', p_data ->> 'phone', p_data ->> 'area', (p_data ->> 'credit_limit')::numeric)
      returning id into v_id;
    perform public.biz_ledger_add(p_shop, p_user, p_draft, v_id, 'opening', v_opening, null, (p_data ->> 'date')::date, null);
  else
    select * into v_old from public.biz_people
      where shop_id = p_shop and id = v_id and kind = 'customer' and archived_at is null for update;
    if not found then
      perform public.biz_stop('not_found');
    end if;
    if v_old.rev <> (p_data ->> 'rev')::integer then
      perform public.biz_stop('changed');
    end if;
    update public.biz_people set name = p_data ->> 'name', phone = p_data ->> 'phone', area = p_data ->> 'area',
      credit_limit = (p_data ->> 'credit_limit')::numeric, rev = rev + 1 where id = v_id;
  end if;
  insert into public.biz_changes (shop_id, actor_id, action, details)
    values (p_shop, p_user, case when v_new then 'customer.created' else 'customer.updated' end,
      jsonb_build_object('name', p_data ->> 'name', 'draft_id', p_draft));
  return jsonb_build_object('person_id', v_id, 'name', p_data ->> 'name', 'new', v_new);
end $$;

create function public.biz_save_sale(p_shop uuid, p_user uuid, p_draft uuid, p_data jsonb)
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
    if v_product.stock < v_need.qty then
      perform public.biz_stop('too_little');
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
    insert into public.biz_sale_items (shop_id, sale_id, line, product_id, name, qty, unit, base_qty, price, discount, net)
      values (p_shop, v_sale, v_line, (v_item ->> 'id')::uuid, v_item ->> 'name', (v_item ->> 'qty')::numeric, v_item ->> 'unit',
        v_left, (v_item ->> 'price')::numeric, (v_item ->> 'discount')::numeric, (v_item ->> 'net')::numeric)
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
    if v_left > 0 then
      perform public.biz_stop('too_little');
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

create function public.biz_save_sale_return(p_shop uuid, p_user uuid, p_draft uuid, p_data jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_sale public.biz_sales;
  v_line public.biz_sale_items;
  v_item jsonb;
  v_id uuid;
  v_no integer;
  v_qty numeric;
  v_value numeric;
  v_n integer := 0;
  v_total numeric := (p_data ->> 'total')::numeric;
  v_sum numeric := 0;
  v_day date := (p_data ->> 'date')::date;
  v_money boolean := p_data ->> 'refund' <> 'credit';
begin
  if not public.biz_allowed(p_shop, p_user, array['owner', 'manager']) then
    perform public.biz_stop('not_allowed');
  end if;
  perform 1 from public.biz_shops where id = p_shop for no key update;
  select * into v_sale from public.biz_sales
    where shop_id = p_shop and no = (p_data ->> 'sale_no')::integer and kind = 'sale' for update;
  if not found or v_sale.cancelled_at is not null or (v_sale.person_id is null and not v_money) then
    perform public.biz_stop('not_found');
  end if;
  perform 1 from public.biz_products where shop_id = p_shop
    and id in (select product_id from public.biz_sale_items where shop_id = p_shop and sale_id = v_sale.id) order by id for update;
  select coalesce(max(no), 0) + 1 into v_no from public.biz_sales where shop_id = p_shop;
  insert into public.biz_sales (shop_id, no, kind, sale_id, person_id, day, subtotal, total, note, actor_id, draft_id)
    values (p_shop, v_no, 'return', v_sale.id, v_sale.person_id, v_day, v_total, v_total, p_data ->> 'note', p_user, p_draft)
    returning id into v_id;
  for v_item in select t.i from jsonb_array_elements(p_data -> 'items') with ordinality as t(i, n) order by t.n loop
    v_n := v_n + 1;
    v_qty := (v_item ->> 'base_qty')::numeric;
    select * into v_line from public.biz_sale_items
      where shop_id = p_shop and sale_id = v_sale.id and id = (v_item ->> 'item_id')::uuid for update;
    if not found or v_line.returned_qty + v_qty > v_line.base_qty then
      perform public.biz_stop('changed');
    end if;
    -- in proportion; the last piece takes the rest, so the paisa add up
    v_value := case when v_line.returned_qty + v_qty = v_line.base_qty then v_line.net - v_line.returned_value
      else least(round(v_line.net * v_qty / v_line.base_qty, 2), v_line.net - v_line.returned_value) end;
    if v_value <> (v_item ->> 'value')::numeric then
      perform public.biz_stop('changed');
    end if;
    v_sum := v_sum + v_value;
    update public.biz_sale_items set returned_qty = returned_qty + v_qty, returned_value = returned_value + v_value
      where id = v_line.id;
    insert into public.biz_sale_items (shop_id, sale_id, line, product_id, name, qty, unit, base_qty, price, net)
      values (p_shop, v_id, v_n, v_line.product_id, v_line.name, (v_item ->> 'qty')::numeric, v_item ->> 'unit', v_qty,
        round(v_value / (v_item ->> 'qty')::numeric, 2), v_value);
    perform public.biz_item_back(p_shop, p_user, p_draft, v_line.id, v_qty, 'sale_return');
  end loop;
  if v_n = 0 or v_sum <> v_total then
    perform public.biz_stop('changed');
  end if;
  update public.biz_sales set returned = returned + v_total where id = v_sale.id;
  if v_money and v_total > 0 then
    insert into public.biz_payments (shop_id, person_id, sale_id, amount, method, day, actor_id, draft_id)
      values (p_shop, v_sale.person_id, v_id, -v_total, p_data ->> 'refund', v_day, p_user, p_draft);
  end if;
  if v_sale.person_id is not null then
    perform public.biz_ledger_add(p_shop, p_user, p_draft, v_sale.person_id, 'return', -v_total, v_id, v_day, null);
    if v_money then
      perform public.biz_ledger_add(p_shop, p_user, p_draft, v_sale.person_id, 'refund', v_total, v_id, v_day, null);
    end if;
    perform public.biz_settle(p_shop, p_user, v_sale.person_id);
  end if;
  insert into public.biz_changes (shop_id, actor_id, action, details)
    values (p_shop, p_user, 'sale.returned',
      jsonb_build_object('no', v_no, 'sale_no', v_sale.no, 'total', v_total, 'draft_id', p_draft));
  return jsonb_build_object('sale_no', v_no, 'of_sale', v_sale.no, 'total', v_total);
end $$;

create function public.biz_save_sale_cancel(p_shop uuid, p_user uuid, p_draft uuid, p_data jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_sale public.biz_sales;
  v_line public.biz_sale_items;
  v_day date := (p_data ->> 'date')::date;
begin
  if not public.biz_allowed(p_shop, p_user, array['owner', 'manager']) then
    perform public.biz_stop('not_allowed');
  end if;
  perform 1 from public.biz_shops where id = p_shop for no key update;
  select * into v_sale from public.biz_sales
    where shop_id = p_shop and no = (p_data ->> 'sale_no')::integer and kind = 'sale' for update;
  if not found then
    perform public.biz_stop('not_found');
  end if;
  if v_sale.cancelled_at is not null
    or exists (select 1 from public.biz_sales where shop_id = p_shop and sale_id = v_sale.id) then
    perform public.biz_stop('changed');
  end if;
  perform 1 from public.biz_products where shop_id = p_shop
    and id in (select product_id from public.biz_sale_items where shop_id = p_shop and sale_id = v_sale.id) order by id for update;
  for v_line in select * from public.biz_sale_items where shop_id = p_shop and sale_id = v_sale.id order by line loop
    perform public.biz_item_back(p_shop, p_user, p_draft, v_line.id, v_line.base_qty, 'sale_cancel');
  end loop;
  update public.biz_sales set cancelled_at = clock_timestamp(), cancel_reason = p_data ->> 'reason', open_amount = 0
    where id = v_sale.id;
  -- the money goes back the way it came
  insert into public.biz_payments (shop_id, person_id, sale_id, amount, method, day, actor_id, draft_id)
    select p_shop, person_id, sale_id, -amount, method, v_day, p_user, p_draft from public.biz_payments
    where shop_id = p_shop and sale_id = v_sale.id;
  if v_sale.person_id is not null then
    perform public.biz_ledger_add(p_shop, p_user, p_draft, v_sale.person_id, 'cancel', -v_sale.total, v_sale.id, v_day, p_data ->> 'reason');
    perform public.biz_ledger_add(p_shop, p_user, p_draft, v_sale.person_id, 'refund', v_sale.paid_now, v_sale.id, v_day, null);
    perform public.biz_settle(p_shop, p_user, v_sale.person_id);
  end if;
  insert into public.biz_changes (shop_id, actor_id, action, details)
    values (p_shop, p_user, 'sale.cancelled',
      jsonb_build_object('no', v_sale.no, 'total', v_sale.total, 'reason', p_data ->> 'reason', 'draft_id', p_draft));
  return jsonb_build_object('sale_no', v_sale.no, 'total', v_sale.total);
end $$;

create function public.biz_save_customer_payment(p_shop uuid, p_user uuid, p_draft uuid, p_data jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_person public.biz_people;
  v_amount numeric := (p_data ->> 'amount')::numeric;
  v_day date := (p_data ->> 'date')::date;
begin
  if not public.biz_allowed(p_shop, p_user, array['owner', 'manager', 'accounts']) then
    perform public.biz_stop('not_allowed');
  end if;
  select * into v_person from public.biz_people
    where shop_id = p_shop and id = (p_data ->> 'person_id')::uuid and kind = 'customer' and archived_at is null for update;
  if not found then
    perform public.biz_stop('not_found');
  end if;
  if v_person.balance <> (p_data ->> 'balance')::numeric or v_amount <= 0 then
    perform public.biz_stop('changed');
  end if;
  insert into public.biz_payments (shop_id, person_id, amount, method, day, note, actor_id, draft_id)
    values (p_shop, v_person.id, v_amount, p_data ->> 'method', v_day, p_data ->> 'note', p_user, p_draft);
  perform public.biz_ledger_add(p_shop, p_user, p_draft, v_person.id, 'payment', -v_amount, null, v_day, p_data ->> 'note');
  perform public.biz_settle(p_shop, p_user, v_person.id);
  insert into public.biz_changes (shop_id, actor_id, action, details)
    values (p_shop, p_user, 'customer.paid', jsonb_build_object('name', v_person.name, 'amount', v_amount, 'draft_id', p_draft));
  return jsonb_build_object('person_id', v_person.id, 'name', v_person.name, 'total', v_amount, 'balance', v_person.balance - v_amount);
end $$;

-- ------------------------------------------------------------------ reading

create function public.biz_person_json(p public.biz_people)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('id', p.id, 'kind', p.kind, 'name', p.name, 'phone', p.phone, 'area', p.area,
    'credit_limit', p.credit_limit, 'balance', p.balance, 'rev', p.rev)
$$;

create function public.biz_person_find(p_shop uuid, p_user uuid, p_kind text, p_query text, p_limit integer)
returns jsonb language plpgsql stable set search_path = '' as $$
declare
  v_role text := public.biz_role(p_shop, p_user);
  v_key text := public.biz_fold(coalesce(p_query, ''));
  v_digits text := regexp_replace(coalesce(p_query, ''), '\D', '', 'g');
begin
  if v_role is null or (p_kind = 'supplier' and v_role = 'salesman') then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  return jsonb_build_object('rows', (
    select coalesce(jsonb_agg(public.biz_person_json(f.p) || jsonb_build_object('match', round(f.score::numeric, 2))
      order by f.score desc, lower((f.p).name), (f.p).id), '[]'::jsonb)
    from (
      select p, s.score
      from public.biz_people p
      cross join lateral (select case
        when length(v_digits) >= 5 and strpos(regexp_replace(coalesce(p.phone, ''), '\D', '', 'g'), v_digits) > 0 then 1
        when v_key = '' then 0
        when p.name_key = v_key then 1
        when strpos(p.name_key, v_key) > 0 then 0.95
        else greatest(extensions.similarity(v_key, p.name_key), 0.9 * extensions.word_similarity(v_key, p.name_key)) end as score) s
      where p.shop_id = p_shop and p.kind = p_kind and p.archived_at is null and s.score >= 0.38
      order by s.score desc, lower(p.name), p.id
      limit least(greatest(p_limit, 1), 20)
    ) f));
end $$;

create function public.biz_person_get(p_shop uuid, p_user uuid, p_person uuid)
returns jsonb language plpgsql stable set search_path = '' as $$
declare
  v_role text := public.biz_role(p_shop, p_user);
  v_person public.biz_people;
begin
  if v_role is null then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  select * into v_person from public.biz_people where shop_id = p_shop and id = p_person and archived_at is null;
  if not found or (v_person.kind = 'supplier' and v_role = 'salesman') then
    return jsonb_build_object('error', 'not_found');
  end if;
  return public.biz_person_json(v_person);
end $$;

create function public.biz_customer_list(p_shop uuid, p_user uuid, p_query text, p_owing boolean, p_limit integer, p_offset integer)
returns jsonb language plpgsql stable set search_path = '' as $$
declare
  v_key text := public.biz_fold(coalesce(p_query, ''));
begin
  if public.biz_role(p_shop, p_user) is null then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  return (
    with found as (
      select p from public.biz_people p
      where p.shop_id = p_shop and p.kind = 'customer' and p.archived_at is null
        and (not p_owing or p.balance > 0)
        and (coalesce(btrim(p_query), '') = '' or (v_key <> '' and strpos(p.name_key, v_key) > 0) or strpos(p.phone, btrim(p_query)) > 0)
    )
    select jsonb_build_object(
      'total', (select count(*) from found),
      'owed', (select coalesce(sum((p).balance) filter (where (p).balance > 0), 0) from found),
      'rows', (select coalesce(jsonb_agg(public.biz_person_json(x.p) order by lower((x.p).name), (x.p).id), '[]'::jsonb)
        from (select p from found order by lower((p).name), (p).id
          limit least(greatest(p_limit, 1), 200) offset greatest(p_offset, 0)) x)));
end $$;

create function public.biz_customer_ledger(p_shop uuid, p_user uuid, p_person uuid, p_from date, p_to date, p_limit integer)
returns jsonb language plpgsql stable set search_path = '' as $$
declare
  v_person public.biz_people;
begin
  if coalesce(public.biz_role(p_shop, p_user), '') not in ('owner', 'manager', 'accounts') then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  select * into v_person from public.biz_people where shop_id = p_shop and id = p_person and kind = 'customer';
  if not found then
    return jsonb_build_object('error', 'not_found');
  end if;
  return (
    -- in the order of the days, because a sale can be written for an earlier day
    with walk as (
      select l.*, s.no, sum(l.amount) over (order by l.day, l.seq) as running
      from public.biz_ledger l left join public.biz_sales s on s.shop_id = l.shop_id and s.id = l.sale_id
      where l.shop_id = p_shop and l.person_id = p_person
    ), part as (select * from walk where day between p_from and p_to)
    select jsonb_build_object(
      'person', public.biz_person_json(v_person),
      'opening', (select coalesce(sum(amount), 0) from walk where day < p_from),
      'closing', (select coalesce(sum(amount), 0) from walk where day <= p_to),
      'total', (select count(*) from part),
      'rows', (select coalesce(jsonb_agg(jsonb_build_object('day', x.day, 'kind', x.kind, 'sale_no', x.no,
          'amount', x.amount, 'balance', x.running, 'note', x.note) order by x.day, x.seq), '[]'::jsonb)
        from (select * from part order by day desc, seq desc limit least(greatest(p_limit, 1), 500)) x)));
end $$;

create function public.biz_sale_list(
  p_shop uuid, p_user uuid, p_from date, p_to date, p_person uuid, p_state text, p_limit integer, p_offset integer
) returns jsonb language plpgsql stable set search_path = '' as $$
declare
  v_role text := public.biz_role(p_shop, p_user);
begin
  if v_role is null then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  return (
    with found as (
      select s.*, p.name as person, m.name as seller
      from public.biz_sales s
      left join public.biz_people p on p.shop_id = s.shop_id and p.id = s.person_id
      join public.biz_members m on m.shop_id = s.shop_id and m.user_id = s.actor_id
      where s.shop_id = p_shop and s.day between p_from and p_to
        and (p_person is null or s.person_id = p_person)
        and (v_role <> 'salesman' or s.actor_id = p_user)
        and case p_state
          when 'paid' then s.kind = 'sale' and s.cancelled_at is null and s.open_amount = 0
          when 'unpaid' then s.kind = 'sale' and s.cancelled_at is null and s.open_amount > 0
          when 'cancelled' then s.cancelled_at is not null
          else true end
    )
    select jsonb_build_object(
      'total', (select count(*) from found),
      -- sales without cancelled ones, less what came back in these days
      'sum', (select coalesce(sum(case when kind = 'sale' then total else -total end) filter (where cancelled_at is null), 0) from found),
      'open', (select coalesce(sum(open_amount), 0) from found),
      'rows', (select coalesce(jsonb_agg(jsonb_build_object('no', x.no, 'kind', x.kind, 'day', x.day, 'person_id', x.person_id,
          'person', x.person, 'total', x.total, 'open', x.open_amount, 'due_on', x.due_on, 'cancelled', x.cancelled_at is not null,
          'by', x.seller) order by x.day desc, x.no desc), '[]'::jsonb)
        from (select * from found order by day desc, no desc
          limit least(greatest(p_limit, 1), 200) offset greatest(p_offset, 0)) x)));
end $$;

-- One sale, also for the bill. A salesman opens only his own; no cost in it for anybody.
create function public.biz_sale_get(p_shop uuid, p_user uuid, p_no integer)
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
    'by', (select m.name from public.biz_members m where m.shop_id = p_shop and m.user_id = v_sale.actor_id),
    'items', (select jsonb_agg(jsonb_build_object('id', i.id, 'product_id', i.product_id, 'name', i.name, 'qty', i.qty, 'unit', i.unit,
        'base_qty', i.base_qty, 'price', i.price, 'discount', i.discount, 'net', i.net,
        'returned_qty', i.returned_qty, 'returned_value', i.returned_value) order by i.line)
      from public.biz_sale_items i where i.shop_id = p_shop and i.sale_id = v_sale.id),
    'payments', (select coalesce(jsonb_agg(jsonb_build_object('day', y.day, 'amount', y.amount, 'method', y.method) order by y.created_at), '[]'::jsonb)
      from public.biz_payments y where y.shop_id = p_shop and y.sale_id = v_sale.id));
end $$;

-- ------------------------------------------------------------------ Allow

-- As in step 2, with the new cards.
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

-- New functions can be called by everybody unless that is taken away.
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
