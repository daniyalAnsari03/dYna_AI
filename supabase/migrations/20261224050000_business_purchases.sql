-- dYna Business, step 4: supplier bills, returns to suppliers, suppliers and payments to them.
-- Plan: docs/dYna-Business-Workspace-Plan.md, "Step 4 in detail".
-- APPLIED to Upgrade_TaskForce on 2026-12-24. Never edit or run it again.
-- Existing rows stay as they are. Three check lists get longer, three tables get one
-- empty column that points to a purchase, and four functions become wider:
-- biz_kind_roles, biz_draft_save, biz_cover and biz_file_add.
begin;
set local lock_timeout = '5s';

create table public.biz_purchases (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.biz_shops (id),
  no integer not null check (no > 0),
  kind text not null check (kind in ('purchase', 'return')),
  purchase_id uuid null,
  person_id uuid not null,
  -- the number on the paper of the supplier
  bill_no text null check (char_length(bill_no) between 1 and 40),
  day date not null,
  subtotal numeric(14, 2) not null check (subtotal >= 0),
  extra_cost numeric(14, 2) not null default 0 check (extra_cost >= 0),
  tax numeric(14, 2) not null default 0 check (tax >= 0),
  total numeric(14, 2) not null check (total >= 0),
  paid_now numeric(14, 2) not null default 0 check (paid_now >= 0 and paid_now <= total),
  -- value of goods that went back
  returned numeric(14, 2) not null default 0 check (returned >= 0 and returned <= total),
  -- what the shop still owes for this bill, oldest bills paid first
  open_amount numeric(14, 2) not null default 0 check (open_amount >= 0),
  file_id uuid null,
  note text null check (char_length(note) <= 300),
  actor_id uuid not null,
  draft_id uuid not null,
  created_at timestamptz not null default clock_timestamp(),
  cancelled_at timestamptz null,
  cancel_reason text null check (char_length(cancel_reason) <= 200),
  unique (shop_id, id),
  unique (shop_id, no),
  check ((kind = 'return') = (purchase_id is not null)),
  check (total = subtotal + extra_cost + tax),
  foreign key (shop_id, purchase_id) references public.biz_purchases (shop_id, id),
  foreign key (shop_id, person_id) references public.biz_people (shop_id, id),
  foreign key (shop_id, file_id) references public.biz_files (shop_id, id),
  foreign key (shop_id, actor_id) references public.biz_members (shop_id, user_id),
  foreign key (shop_id, draft_id) references public.biz_drafts (shop_id, id)
);
create index biz_purchases_day_idx on public.biz_purchases (shop_id, day desc, no desc);
create index biz_purchases_person_idx on public.biz_purchases (shop_id, person_id, no desc);

create table public.biz_purchase_items (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.biz_shops (id),
  purchase_id uuid not null,
  line integer not null,
  product_id uuid not null,
  name text not null,
  qty numeric(14, 3) not null check (qty > 0),
  unit text not null,
  base_qty numeric(14, 3) not null check (base_qty > 0),
  -- as on the paper, for one of the unit
  price numeric(14, 2) not null check (price >= 0),
  discount numeric(14, 2) not null default 0 check (discount >= 0),
  net numeric(14, 2) not null check (net >= 0),
  -- net and this line's share of the tax: what the supplier takes off when all of it goes back
  value numeric(14, 2) not null check (value >= net),
  -- one base unit with its share of tax and delivery
  cost numeric(14, 4) not null check (cost >= 0),
  -- the newest buy price before this bill, for a cancellation
  cost_before numeric(14, 4) null check (cost_before >= 0),
  expiry date null,
  returned_qty numeric(14, 3) not null default 0 check (returned_qty >= 0 and returned_qty <= base_qty),
  returned_value numeric(14, 2) not null default 0 check (returned_value >= 0 and returned_value <= value),
  unique (shop_id, id),
  unique (shop_id, purchase_id, line),
  foreign key (shop_id, purchase_id) references public.biz_purchases (shop_id, id),
  foreign key (shop_id, product_id) references public.biz_products (shop_id, id)
);
create index biz_purchase_items_product_idx on public.biz_purchase_items (shop_id, product_id);

alter table public.biz_ledger add column purchase_id uuid null,
  add foreign key (shop_id, purchase_id) references public.biz_purchases (shop_id, id);
alter table public.biz_payments add column purchase_id uuid null,
  add foreign key (shop_id, purchase_id) references public.biz_purchases (shop_id, id);
create index biz_payments_purchase_idx on public.biz_payments (shop_id, purchase_id) where purchase_id is not null;
-- the line of the bill that brought these goods; empty for all other goods
alter table public.biz_stock_lots add column purchase_item_id uuid null,
  add foreign key (shop_id, purchase_item_id) references public.biz_purchase_items (shop_id, id);

-- No policies on purpose: only the backend (service role) uses these tables.
do $$
declare
  t text;
begin
  foreach t in array array['biz_purchases', 'biz_purchase_items'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated, service_role', t);
    execute format('grant select, insert, update on public.%I to service_role', t);
  end loop;
end $$;

alter table public.biz_drafts drop constraint biz_drafts_kind_check;
alter table public.biz_drafts add constraint biz_drafts_kind_check check (kind in
  ('product', 'prices', 'adjust', 'count', 'archive', 'import', 'customer', 'sale', 'sale_return', 'sale_cancel', 'customer_payment',
   'supplier', 'purchase', 'purchase_return', 'purchase_cancel', 'supplier_payment'));
alter table public.biz_stock_moves drop constraint biz_stock_moves_reason_check;
alter table public.biz_stock_moves add constraint biz_stock_moves_reason_check check (reason in
  ('opening', 'received', 'damaged', 'lost', 'found', 'own_use', 'expired', 'count', 'sale', 'sale_return', 'sale_cancel',
   'purchase', 'purchase_return', 'purchase_cancel'));
alter table public.biz_ledger drop constraint biz_ledger_kind_check;
alter table public.biz_ledger add constraint biz_ledger_kind_check check (kind in
  ('opening', 'sale', 'payment', 'return', 'refund', 'cancel', 'purchase'));

create or replace function public.biz_kind_roles(p_kind text)
returns text[] language sql immutable set search_path = '' as $$
  select case
    when p_kind in ('product', 'prices', 'adjust', 'count', 'archive', 'import', 'sale_return', 'sale_cancel', 'purchase_cancel')
      then array['owner', 'manager']
    when p_kind in ('sale', 'customer') then array['owner', 'manager', 'salesman']
    when p_kind in ('customer_payment', 'supplier', 'purchase', 'purchase_return', 'supplier_payment')
      then array['owner', 'manager', 'accounts']
    else array[]::text[] end
$$;

-- Accounts attaches photos of bills. Everything else as in step 2.
create or replace function public.biz_file_add(
  p_shop uuid, p_user uuid, p_file uuid, p_name text, p_mime text, p_size integer, p_path text
) returns jsonb language plpgsql set search_path = '' as $$
begin
  if not public.biz_allowed(p_shop, p_user, array['owner', 'manager', 'accounts']) then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  insert into public.biz_files (id, shop_id, user_id, name, mime, size_bytes, storage_path)
    values (p_file, p_shop, p_user, p_name, p_mime, p_size, p_path);
  return jsonb_build_object('id', p_file, 'name', p_name);
end $$;

-- ------------------------------------------------------------------ helpers

-- As before; accounts may enter bills, so it may also fill what was sold too early.
create or replace function public.biz_cover(p_shop uuid, p_user uuid, p_product uuid, p_qty numeric, p_cost numeric)
returns numeric language plpgsql set search_path = '' as $$
declare
  v_row public.biz_item_costs;
  v_left numeric := p_qty;
  v_take numeric;
begin
  if not public.biz_allowed(p_shop, p_user, array['owner', 'manager', 'accounts']) then
    perform public.biz_stop('not_allowed');
  end if;
  for v_row in select c.* from public.biz_item_costs c
    join public.biz_sale_items i on i.shop_id = c.shop_id and i.id = c.item_id
    where c.shop_id = p_shop and i.product_id = p_product and c.waiting and c.returned < c.qty
    order by c.seq for update of c
  loop
    exit when v_left <= 0;
    v_take := least(v_left, v_row.qty - v_row.returned);
    if v_take = v_row.qty then
      -- without a new price the last known one stays
      update public.biz_item_costs set waiting = false, cost = coalesce(p_cost, cost) where id = v_row.id;
    else
      update public.biz_item_costs set qty = qty - v_take, waiting = qty - v_take > returned where id = v_row.id;
      insert into public.biz_item_costs (shop_id, item_id, qty, cost)
        values (p_shop, v_row.item_id, v_take, coalesce(p_cost, v_row.cost));
    end if;
    v_left := v_left - v_take;
  end loop;
  return v_left;
end $$;

-- The other way round: goods of a cancelled bill were sold already, so the newest
-- sold pieces wait again. Answers how many pieces no sale can answer for.
create function public.biz_uncover(p_shop uuid, p_user uuid, p_product uuid, p_qty numeric, p_cost numeric)
returns numeric language plpgsql set search_path = '' as $$
declare
  v_row public.biz_item_costs;
  v_left numeric := p_qty;
  v_take numeric;
begin
  if not public.biz_allowed(p_shop, p_user, array['owner', 'manager']) then
    perform public.biz_stop('not_allowed');
  end if;
  for v_row in select c.* from public.biz_item_costs c
    join public.biz_sale_items i on i.shop_id = c.shop_id and i.id = c.item_id
    where c.shop_id = p_shop and i.product_id = p_product and not c.waiting and c.returned < c.qty
    order by c.seq desc for update of c
  loop
    exit when v_left <= 0;
    v_take := least(v_left, v_row.qty - v_row.returned);
    if v_take = v_row.qty then
      update public.biz_item_costs set waiting = true, cost = coalesce(p_cost, cost) where id = v_row.id;
    else
      update public.biz_item_costs set qty = qty - v_take where id = v_row.id;
      insert into public.biz_item_costs (shop_id, item_id, qty, cost, waiting)
        values (p_shop, v_row.item_id, v_take, coalesce(p_cost, v_row.cost), true);
    end if;
    v_left := v_left - v_take;
  end loop;
  return v_left;
end $$;

-- One row in the ledger of a supplier. Below zero: the shop owes more.
create function public.biz_supplier_add(
  p_shop uuid, p_user uuid, p_draft uuid, p_person uuid, p_kind text, p_amount numeric, p_purchase uuid, p_day date, p_note text
) returns void language plpgsql set search_path = '' as $$
declare
  v_balance numeric;
begin
  if not public.biz_allowed(p_shop, p_user, array['owner', 'manager', 'accounts']) then
    perform public.biz_stop('not_allowed');
  end if;
  if p_amount = 0 then
    return;
  end if;
  update public.biz_people set balance = balance + p_amount
    where shop_id = p_shop and id = p_person and kind = 'supplier' returning balance into v_balance;
  if not found then
    perform public.biz_stop('not_found');
  end if;
  insert into public.biz_ledger (shop_id, person_id, kind, amount, balance_after, purchase_id, day, note, actor_id, draft_id)
    values (p_shop, p_person, p_kind, p_amount, v_balance, p_purchase, p_day, p_note, p_user, p_draft);
end $$;

-- The oldest bills are paid first, so what is still owed belongs to the newest.
create function public.biz_supplier_settle(p_shop uuid, p_user uuid, p_person uuid)
returns void language plpgsql set search_path = '' as $$
declare
  v_left numeric;
  v_open numeric;
  v_row public.biz_purchases;
begin
  if not public.biz_allowed(p_shop, p_user, array['owner', 'manager', 'accounts']) then
    perform public.biz_stop('not_allowed');
  end if;
  select greatest(-balance, 0) into v_left from public.biz_people where shop_id = p_shop and id = p_person;
  for v_row in select * from public.biz_purchases
    where shop_id = p_shop and person_id = p_person and kind = 'purchase' order by no desc for update
  loop
    v_open := case when v_row.cancelled_at is not null then 0
      else least(v_left, greatest(v_row.total - v_row.paid_now - v_row.returned, 0)) end;
    v_left := v_left - v_open;
    if v_open <> v_row.open_amount then
      update public.biz_purchases set open_amount = v_open where id = v_row.id;
    end if;
  end loop;
end $$;

-- The goods of one line come in. The caller holds the lock on the product.
create function public.biz_purchase_in(p_shop uuid, p_user uuid, p_draft uuid, p_item uuid)
returns void language plpgsql set search_path = '' as $$
declare
  v_item public.biz_purchase_items;
  v_stock numeric;
begin
  if not public.biz_allowed(p_shop, p_user, array['owner', 'manager', 'accounts']) then
    perform public.biz_stop('not_allowed');
  end if;
  select * into v_item from public.biz_purchase_items where shop_id = p_shop and id = p_item;
  update public.biz_products set stock = stock + v_item.base_qty, last_cost = v_item.cost
    where shop_id = p_shop and id = v_item.product_id returning stock into v_stock;
  if not found then
    perform public.biz_stop('not_found');
  end if;
  insert into public.biz_stock_lots (shop_id, product_id, qty, remaining, cost, purchase_item_id)
    values (p_shop, v_item.product_id, v_item.base_qty,
      public.biz_cover(p_shop, p_user, v_item.product_id, v_item.base_qty, v_item.cost), v_item.cost, p_item);
  insert into public.biz_stock_moves (shop_id, product_id, change, stock_after, reason, value, note, actor_id, draft_id)
    values (p_shop, v_item.product_id, v_item.base_qty, v_stock, 'purchase', round(v_item.base_qty * v_item.cost, 2), null, p_user, p_draft);
end $$;

-- Goods of one line leave again: its own lot first, then the oldest others. Only a
-- cancellation may ask for more than is on the shelf (p_sold): sold pieces wait then.
create function public.biz_purchase_out(
  p_shop uuid, p_user uuid, p_draft uuid, p_item uuid, p_qty numeric, p_reason text, p_sold boolean
) returns void language plpgsql set search_path = '' as $$
declare
  v_item public.biz_purchase_items;
  v_lot public.biz_stock_lots;
  v_stock numeric;
  v_left numeric := p_qty;
  v_take numeric;
  v_value numeric := 0;
begin
  if not public.biz_allowed(p_shop, p_user, case when p_sold then array['owner', 'manager'] else array['owner', 'manager', 'accounts'] end) then
    perform public.biz_stop('not_allowed');
  end if;
  select * into v_item from public.biz_purchase_items where shop_id = p_shop and id = p_item;
  update public.biz_products set stock = stock - p_qty
    where shop_id = p_shop and id = v_item.product_id returning stock into v_stock;
  if not found then
    perform public.biz_stop('not_found');
  end if;
  for v_lot in select * from public.biz_stock_lots
    where shop_id = p_shop and product_id = v_item.product_id and remaining > 0
    order by purchase_item_id is not distinct from p_item desc, seq for update
  loop
    exit when v_left <= 0;
    v_take := least(v_left, v_lot.remaining);
    update public.biz_stock_lots set remaining = remaining - v_take where id = v_lot.id;
    v_value := v_value + v_take * v_lot.cost; -- stays empty when a price is not known
    v_left := v_left - v_take;
  end loop;
  if v_left > 0 then
    if not p_sold or public.biz_uncover(p_shop, p_user, v_item.product_id, v_left, v_item.cost_before) > 0 then
      perform public.biz_stop('too_little');
    end if;
    v_value := v_value + v_left * v_item.cost;
  end if;
  insert into public.biz_stock_moves (shop_id, product_id, change, stock_after, reason, value, note, actor_id, draft_id)
    values (p_shop, v_item.product_id, -p_qty, v_stock, p_reason, round(v_value, 2), null, p_user, p_draft);
end $$;

-- ------------------------------------------------------------------ saving

create function public.biz_save_supplier(p_shop uuid, p_user uuid, p_draft uuid, p_data jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_id uuid := (p_data ->> 'id')::uuid;
  v_new boolean := v_id is null;
  v_old public.biz_people;
begin
  if not public.biz_allowed(p_shop, p_user, array['owner', 'manager', 'accounts']) then
    perform public.biz_stop('not_allowed');
  end if;
  if v_new then
    insert into public.biz_people (shop_id, kind, name, phone)
      values (p_shop, 'supplier', p_data ->> 'name', p_data ->> 'phone') returning id into v_id;
    perform public.biz_supplier_add(p_shop, p_user, p_draft, v_id, 'opening',
      -coalesce((p_data ->> 'opening_balance')::numeric, 0), null, (p_data ->> 'date')::date, null);
  else
    select * into v_old from public.biz_people
      where shop_id = p_shop and id = v_id and kind = 'supplier' and archived_at is null for update;
    if not found then
      perform public.biz_stop('not_found');
    end if;
    if v_old.rev <> (p_data ->> 'rev')::integer then
      perform public.biz_stop('changed');
    end if;
    update public.biz_people set name = p_data ->> 'name', phone = p_data ->> 'phone', rev = rev + 1 where id = v_id;
  end if;
  insert into public.biz_changes (shop_id, actor_id, action, details)
    values (p_shop, p_user, case when v_new then 'supplier.created' else 'supplier.updated' end,
      jsonb_build_object('name', p_data ->> 'name', 'draft_id', p_draft));
  return jsonb_build_object('person_id', v_id, 'name', p_data ->> 'name', 'new', v_new);
end $$;

create function public.biz_save_purchase(p_shop uuid, p_user uuid, p_draft uuid, p_data jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_person public.biz_people;
  v_product public.biz_products;
  v_need record;
  v_item jsonb;
  v_made jsonb := '{}'::jsonb;
  v_line integer := 0;
  v_id uuid;
  v_no integer;
  v_product_id uuid;
  v_category uuid;
  v_item_id uuid;
  v_subtotal numeric := (p_data ->> 'subtotal')::numeric;
  v_extra numeric := (p_data ->> 'extra_cost')::numeric;
  v_tax numeric := (p_data ->> 'tax')::numeric;
  v_total numeric := (p_data ->> 'total')::numeric;
  v_paid numeric := (p_data ->> 'paid')::numeric;
  v_day date := (p_data ->> 'date')::date;
begin
  if not public.biz_allowed(p_shop, p_user, array['owner', 'manager', 'accounts']) then
    perform public.biz_stop('not_allowed');
  end if;
  -- the buy prices have four places, so their sum may miss the total by a hair
  if exists (
    select 1 from (select sum((i ->> 'net')::numeric) as net, sum((i ->> 'value')::numeric) as value,
        sum((i ->> 'base_qty')::numeric) as pieces, sum((i ->> 'cost')::numeric * (i ->> 'base_qty')::numeric) as cost
      from jsonb_array_elements(p_data -> 'items') i) s
    where s.net is distinct from v_subtotal or s.value is distinct from v_subtotal + v_tax
      or v_subtotal + v_extra + v_tax <> v_total or abs(s.cost - v_total) > 0.01 + 0.0001 * s.pieces) then
    perform public.biz_stop('changed');
  end if;
  -- numbers without gaps: one bill of a shop after the other
  perform 1 from public.biz_shops where id = p_shop for no key update;
  -- products first, always in the same order, then the supplier
  for v_need in
    select (i ->> 'id')::uuid as id, min((i ->> 'rev')::integer) as rev
    from jsonb_array_elements(p_data -> 'items') i where i ->> 'id' is not null group by 1 order by 1
  loop
    select * into v_product from public.biz_products
      where shop_id = p_shop and id = v_need.id and archived_at is null for update;
    if not found then
      perform public.biz_stop('not_found');
    end if;
    if v_product.rev <> v_need.rev then
      perform public.biz_stop('changed');
    end if;
  end loop;
  select * into v_person from public.biz_people
    where shop_id = p_shop and id = (p_data ->> 'person_id')::uuid and kind = 'supplier' and archived_at is null for update;
  if not found then
    perform public.biz_stop('not_found');
  end if;
  if v_person.balance <> (p_data ->> 'balance')::numeric or v_person.rev <> (p_data ->> 'person_rev')::integer then
    perform public.biz_stop('changed');
  end if;
  -- a photo of this person, and no Excel file
  if p_data ->> 'file_id' is not null and not exists (select 1 from public.biz_files
      where shop_id = p_shop and user_id = p_user and id = (p_data ->> 'file_id')::uuid and mime like 'image/%') then
    perform public.biz_stop('not_found');
  end if;

  select coalesce(max(no), 0) + 1 into v_no from public.biz_purchases where shop_id = p_shop;
  insert into public.biz_purchases (shop_id, no, kind, person_id, bill_no, day, subtotal, extra_cost, tax, total, paid_now,
      file_id, note, actor_id, draft_id)
    values (p_shop, v_no, 'purchase', v_person.id, p_data ->> 'bill_no', v_day, v_subtotal, v_extra, v_tax, v_total, v_paid,
      (p_data ->> 'file_id')::uuid, p_data ->> 'note', p_user, p_draft)
    returning id into v_id;
  for v_item in select t.i from jsonb_array_elements(p_data -> 'items') with ordinality as t(i, n) order by t.n loop
    v_line := v_line + 1;
    -- a new product can stand on two lines of the bill
    v_product_id := coalesce((v_item ->> 'id')::uuid, (v_made ->> lower(v_item ->> 'name'))::uuid);
    if v_product_id is null then
      v_category := null;
      if v_item #>> '{new,category}' is not null then
        insert into public.biz_categories (shop_id, name) values (p_shop, v_item #>> '{new,category}') on conflict do nothing;
        select id into v_category from public.biz_categories
          where shop_id = p_shop and lower(name) = lower(v_item #>> '{new,category}');
      end if;
      insert into public.biz_products (shop_id, name, category_id, base_unit, retail, wholesale)
        values (p_shop, v_item ->> 'name', v_category, v_item #>> '{new,base_unit}',
          (v_item #>> '{new,retail}')::numeric, (v_item #>> '{new,wholesale}')::numeric)
        returning id into v_product_id;
      v_made := v_made || jsonb_build_object(lower(v_item ->> 'name'), v_product_id);
      insert into public.biz_changes (shop_id, actor_id, action, details)
        values (p_shop, p_user, 'product.created', jsonb_build_object('name', v_item ->> 'name', 'draft_id', p_draft));
    end if;
    insert into public.biz_purchase_items (shop_id, purchase_id, line, product_id, name, qty, unit, base_qty, price, discount,
        net, value, cost, cost_before, expiry)
      select p_shop, v_id, v_line, p.id, v_item ->> 'name', (v_item ->> 'qty')::numeric, v_item ->> 'unit',
        (v_item ->> 'base_qty')::numeric, (v_item ->> 'price')::numeric, (v_item ->> 'discount')::numeric,
        (v_item ->> 'net')::numeric, (v_item ->> 'value')::numeric, (v_item ->> 'cost')::numeric, p.last_cost, (v_item ->> 'expiry')::date
      from public.biz_products p where p.shop_id = p_shop and p.id = v_product_id
      returning id into v_item_id;
    perform public.biz_purchase_in(p_shop, p_user, p_draft, v_item_id);
  end loop;
  if v_paid > 0 then
    insert into public.biz_payments (shop_id, person_id, purchase_id, amount, method, day, actor_id, draft_id)
      values (p_shop, v_person.id, v_id, -v_paid, p_data ->> 'method', v_day, p_user, p_draft);
  end if;
  perform public.biz_supplier_add(p_shop, p_user, p_draft, v_person.id, 'purchase', -v_total, v_id, v_day, null);
  perform public.biz_supplier_add(p_shop, p_user, p_draft, v_person.id, 'payment', v_paid, v_id, v_day, null);
  perform public.biz_supplier_settle(p_shop, p_user, v_person.id);
  insert into public.biz_changes (shop_id, actor_id, action, details)
    values (p_shop, p_user, 'purchase.created', jsonb_build_object('no', v_no, 'name', v_person.name, 'total', v_total, 'draft_id', p_draft));
  return jsonb_build_object('purchase_no', v_no, 'name', v_person.name, 'total', v_total);
end $$;

create function public.biz_save_purchase_return(p_shop uuid, p_user uuid, p_draft uuid, p_data jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_old public.biz_purchases;
  v_line public.biz_purchase_items;
  v_person public.biz_people;
  v_item jsonb;
  v_id uuid;
  v_no integer;
  v_qty numeric;
  v_value numeric;
  v_n integer := 0;
  v_sum numeric := 0;
  v_total numeric := (p_data ->> 'total')::numeric;
  v_day date := (p_data ->> 'date')::date;
begin
  if not public.biz_allowed(p_shop, p_user, array['owner', 'manager', 'accounts']) then
    perform public.biz_stop('not_allowed');
  end if;
  perform 1 from public.biz_shops where id = p_shop for no key update;
  select * into v_old from public.biz_purchases
    where shop_id = p_shop and no = (p_data ->> 'purchase_no')::integer and kind = 'purchase' for update;
  if not found or v_old.cancelled_at is not null then
    perform public.biz_stop('not_found');
  end if;
  perform 1 from public.biz_products where shop_id = p_shop
    and id in (select product_id from public.biz_purchase_items where shop_id = p_shop and purchase_id = v_old.id) order by id for update;
  if exists (select 1 from jsonb_each_text(p_data -> 'stocks') s
      left join public.biz_products p on p.shop_id = p_shop and p.id = s.key::uuid where p.stock is distinct from s.value::numeric) then
    perform public.biz_stop('changed');
  end if;
  select * into v_person from public.biz_people where shop_id = p_shop and id = v_old.person_id for update;
  if v_person.balance <> (p_data ->> 'balance')::numeric then
    perform public.biz_stop('changed');
  end if;
  select coalesce(max(no), 0) + 1 into v_no from public.biz_purchases where shop_id = p_shop;
  insert into public.biz_purchases (shop_id, no, kind, purchase_id, person_id, day, subtotal, total, note, actor_id, draft_id)
    values (p_shop, v_no, 'return', v_old.id, v_old.person_id, v_day, v_total, v_total, p_data ->> 'note', p_user, p_draft)
    returning id into v_id;
  for v_item in select t.i from jsonb_array_elements(p_data -> 'items') with ordinality as t(i, n) order by t.n loop
    v_n := v_n + 1;
    v_qty := (v_item ->> 'base_qty')::numeric;
    select * into v_line from public.biz_purchase_items
      where shop_id = p_shop and purchase_id = v_old.id and id = (v_item ->> 'item_id')::uuid for update;
    if not found or v_line.returned_qty + v_qty > v_line.base_qty then
      perform public.biz_stop('changed');
    end if;
    -- in proportion; the last piece takes the rest, so the paisa add up
    v_value := case when v_line.returned_qty + v_qty = v_line.base_qty then v_line.value - v_line.returned_value
      else least(round(v_line.value * v_qty / v_line.base_qty, 2), v_line.value - v_line.returned_value) end;
    if v_value <> (v_item ->> 'value')::numeric then
      perform public.biz_stop('changed');
    end if;
    v_sum := v_sum + v_value;
    update public.biz_purchase_items set returned_qty = returned_qty + v_qty, returned_value = returned_value + v_value
      where id = v_line.id;
    insert into public.biz_purchase_items (shop_id, purchase_id, line, product_id, name, qty, unit, base_qty, price, net, value, cost)
      values (p_shop, v_id, v_n, v_line.product_id, v_line.name, (v_item ->> 'qty')::numeric, v_item ->> 'unit', v_qty,
        round(v_value / (v_item ->> 'qty')::numeric, 2), v_value, v_value, v_line.cost);
    perform public.biz_purchase_out(p_shop, p_user, p_draft, v_line.id, v_qty, 'purchase_return', false);
  end loop;
  if v_n = 0 or v_sum <> v_total then
    perform public.biz_stop('changed');
  end if;
  update public.biz_purchases set returned = returned + v_total where id = v_old.id;
  perform public.biz_supplier_add(p_shop, p_user, p_draft, v_old.person_id, 'return', v_total, v_id, v_day, null);
  perform public.biz_supplier_settle(p_shop, p_user, v_old.person_id);
  insert into public.biz_changes (shop_id, actor_id, action, details)
    values (p_shop, p_user, 'purchase.returned',
      jsonb_build_object('no', v_no, 'purchase_no', v_old.no, 'name', v_person.name, 'total', v_total, 'draft_id', p_draft));
  return jsonb_build_object('purchase_no', v_no, 'of_purchase', v_old.no, 'name', v_person.name, 'total', v_total);
end $$;

create function public.biz_save_purchase_cancel(p_shop uuid, p_user uuid, p_draft uuid, p_data jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_old public.biz_purchases;
  v_line public.biz_purchase_items;
  v_person public.biz_people;
  v_day date := (p_data ->> 'date')::date;
begin
  if not public.biz_allowed(p_shop, p_user, array['owner', 'manager']) then
    perform public.biz_stop('not_allowed');
  end if;
  perform 1 from public.biz_shops where id = p_shop for no key update;
  select * into v_old from public.biz_purchases
    where shop_id = p_shop and no = (p_data ->> 'purchase_no')::integer and kind = 'purchase' for update;
  if not found then
    perform public.biz_stop('not_found');
  end if;
  if v_old.cancelled_at is not null
    or exists (select 1 from public.biz_purchases where shop_id = p_shop and purchase_id = v_old.id) then
    perform public.biz_stop('changed');
  end if;
  perform 1 from public.biz_products where shop_id = p_shop
    and id in (select product_id from public.biz_purchase_items where shop_id = p_shop and purchase_id = v_old.id) order by id for update;
  if exists (select 1 from jsonb_each_text(p_data -> 'stocks') s
      left join public.biz_products p on p.shop_id = p_shop and p.id = s.key::uuid where p.stock is distinct from s.value::numeric) then
    perform public.biz_stop('changed');
  end if;
  select * into v_person from public.biz_people where shop_id = p_shop and id = v_old.person_id for update;
  if v_person.balance <> (p_data ->> 'balance')::numeric then
    perform public.biz_stop('changed');
  end if;
  -- the last line first, so that a product on two lines gets its oldest price back
  for v_line in select * from public.biz_purchase_items where shop_id = p_shop and purchase_id = v_old.id order by line desc loop
    perform public.biz_purchase_out(p_shop, p_user, p_draft, v_line.id, v_line.base_qty, 'purchase_cancel', true);
    update public.biz_products set last_cost = v_line.cost_before
      where shop_id = p_shop and id = v_line.product_id and last_cost = v_line.cost;
  end loop;
  update public.biz_purchases set cancelled_at = clock_timestamp(), cancel_reason = p_data ->> 'reason', open_amount = 0
    where id = v_old.id;
  -- the money comes back the way it went
  insert into public.biz_payments (shop_id, person_id, purchase_id, amount, method, day, actor_id, draft_id)
    select p_shop, person_id, purchase_id, -amount, method, v_day, p_user, p_draft from public.biz_payments
    where shop_id = p_shop and purchase_id = v_old.id;
  perform public.biz_supplier_add(p_shop, p_user, p_draft, v_old.person_id, 'cancel', v_old.total, v_old.id, v_day, p_data ->> 'reason');
  perform public.biz_supplier_add(p_shop, p_user, p_draft, v_old.person_id, 'refund', -v_old.paid_now, v_old.id, v_day, null);
  perform public.biz_supplier_settle(p_shop, p_user, v_old.person_id);
  insert into public.biz_changes (shop_id, actor_id, action, details)
    values (p_shop, p_user, 'purchase.cancelled',
      jsonb_build_object('no', v_old.no, 'name', v_person.name, 'total', v_old.total, 'reason', p_data ->> 'reason', 'draft_id', p_draft));
  return jsonb_build_object('purchase_no', v_old.no, 'name', v_person.name, 'total', v_old.total);
end $$;

create function public.biz_save_supplier_payment(p_shop uuid, p_user uuid, p_draft uuid, p_data jsonb)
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
    where shop_id = p_shop and id = (p_data ->> 'person_id')::uuid and kind = 'supplier' and archived_at is null for update;
  if not found then
    perform public.biz_stop('not_found');
  end if;
  if v_person.balance <> (p_data ->> 'balance')::numeric or v_amount <= 0 then
    perform public.biz_stop('changed');
  end if;
  insert into public.biz_payments (shop_id, person_id, amount, method, day, note, actor_id, draft_id)
    values (p_shop, v_person.id, -v_amount, p_data ->> 'method', v_day, p_data ->> 'note', p_user, p_draft);
  perform public.biz_supplier_add(p_shop, p_user, p_draft, v_person.id, 'payment', v_amount, null, v_day, p_data ->> 'note');
  perform public.biz_supplier_settle(p_shop, p_user, v_person.id);
  insert into public.biz_changes (shop_id, actor_id, action, details)
    values (p_shop, p_user, 'supplier.paid', jsonb_build_object('name', v_person.name, 'amount', v_amount, 'draft_id', p_draft));
  return jsonb_build_object('person_id', v_person.id, 'name', v_person.name, 'total', v_amount, 'balance', v_person.balance + v_amount);
end $$;

-- ------------------------------------------------------------------ reading

create function public.biz_supplier_list(p_shop uuid, p_user uuid, p_query text, p_owing boolean, p_limit integer, p_offset integer)
returns jsonb language plpgsql stable set search_path = '' as $$
declare
  v_key text := public.biz_fold(coalesce(p_query, ''));
begin
  if coalesce(public.biz_role(p_shop, p_user), '') not in ('owner', 'manager', 'accounts') then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  return (
    with found as (
      select p from public.biz_people p
      where p.shop_id = p_shop and p.kind = 'supplier' and p.archived_at is null
        and (not p_owing or p.balance < 0)
        and (coalesce(btrim(p_query), '') = '' or (v_key <> '' and strpos(p.name_key, v_key) > 0) or strpos(p.phone, btrim(p_query)) > 0)
    )
    select jsonb_build_object(
      'total', (select count(*) from found),
      -- what the shop owes to all of them
      'owed', (select coalesce(sum(-(p).balance) filter (where (p).balance < 0), 0) from found),
      'rows', (select coalesce(jsonb_agg(public.biz_person_json(x.p) order by lower((x.p).name), (x.p).id), '[]'::jsonb)
        from (select p from found order by lower((p).name), (p).id
          limit least(greatest(p_limit, 1), 200) offset greatest(p_offset, 0)) x)));
end $$;

-- From the side of the shop: above zero is what it owes.
create function public.biz_supplier_ledger(p_shop uuid, p_user uuid, p_person uuid, p_from date, p_to date, p_limit integer)
returns jsonb language plpgsql stable set search_path = '' as $$
declare
  v_person public.biz_people;
begin
  if coalesce(public.biz_role(p_shop, p_user), '') not in ('owner', 'manager', 'accounts') then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  select * into v_person from public.biz_people where shop_id = p_shop and id = p_person and kind = 'supplier';
  if not found then
    return jsonb_build_object('error', 'not_found');
  end if;
  return (
    with walk as (
      select l.day, l.seq, l.kind, l.note, u.no, -l.amount as amount, -sum(l.amount) over (order by l.day, l.seq) as running
      from public.biz_ledger l left join public.biz_purchases u on u.shop_id = l.shop_id and u.id = l.purchase_id
      where l.shop_id = p_shop and l.person_id = p_person
    ), part as (select * from walk where day between p_from and p_to)
    select jsonb_build_object(
      'person', public.biz_person_json(v_person),
      'opening', (select coalesce(sum(amount), 0) from walk where day < p_from),
      'closing', (select coalesce(sum(amount), 0) from walk where day <= p_to),
      'total', (select count(*) from part),
      'rows', (select coalesce(jsonb_agg(jsonb_build_object('day', x.day, 'kind', x.kind, 'purchase_no', x.no,
          'amount', x.amount, 'balance', x.running, 'note', x.note) order by x.day, x.seq), '[]'::jsonb)
        from (select * from part order by day desc, seq desc limit least(greatest(p_limit, 1), 500)) x)));
end $$;

create function public.biz_purchase_list(
  p_shop uuid, p_user uuid, p_from date, p_to date, p_person uuid, p_state text, p_limit integer, p_offset integer
) returns jsonb language plpgsql stable set search_path = '' as $$
begin
  if coalesce(public.biz_role(p_shop, p_user), '') not in ('owner', 'manager', 'accounts') then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  return (
    with found as (
      select u.*, p.name as person, m.name as actor
      from public.biz_purchases u
      join public.biz_people p on p.shop_id = u.shop_id and p.id = u.person_id
      join public.biz_members m on m.shop_id = u.shop_id and m.user_id = u.actor_id
      where u.shop_id = p_shop and u.day between p_from and p_to
        and (p_person is null or u.person_id = p_person)
        and case p_state
          when 'paid' then u.kind = 'purchase' and u.cancelled_at is null and u.open_amount = 0
          when 'unpaid' then u.kind = 'purchase' and u.cancelled_at is null and u.open_amount > 0
          when 'cancelled' then u.cancelled_at is not null
          else true end
    )
    select jsonb_build_object(
      'total', (select count(*) from found),
      -- bills without cancelled ones, less what went back in these days
      'sum', (select coalesce(sum(case when kind = 'purchase' then total else -total end) filter (where cancelled_at is null), 0) from found),
      'open', (select coalesce(sum(open_amount), 0) from found),
      'rows', (select coalesce(jsonb_agg(jsonb_build_object('no', x.no, 'kind', x.kind, 'day', x.day, 'person_id', x.person_id,
          'person', x.person, 'bill_no', x.bill_no, 'total', x.total, 'open', x.open_amount, 'cancelled', x.cancelled_at is not null,
          'by', x.actor) order by x.day desc, x.no desc), '[]'::jsonb)
        from (select * from found order by day desc, no desc
          limit least(greatest(p_limit, 1), 200) offset greatest(p_offset, 0)) x)));
end $$;

create function public.biz_purchase_get(p_shop uuid, p_user uuid, p_no integer)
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
        'returned_qty', i.returned_qty, 'returned_value', i.returned_value) order by i.line)
      from public.biz_purchase_items i where i.shop_id = p_shop and i.purchase_id = v_row.id),
    'payments', (select coalesce(jsonb_agg(jsonb_build_object('day', y.day, 'amount', -y.amount, 'method', y.method) order by y.created_at), '[]'::jsonb)
      from public.biz_payments y where y.shop_id = p_shop and y.purchase_id = v_row.id));
end $$;

-- Bills of this supplier that could be the same paper: its number, or its total within five days.
create function public.biz_purchase_twice(p_shop uuid, p_user uuid, p_person uuid, p_bill text, p_day date, p_total numeric)
returns jsonb language plpgsql stable set search_path = '' as $$
begin
  if coalesce(public.biz_role(p_shop, p_user), '') not in ('owner', 'manager', 'accounts') then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  return jsonb_build_object('rows', (
    select coalesce(jsonb_agg(jsonb_build_object('no', u.no, 'day', u.day, 'total', u.total, 'bill_no', u.bill_no,
      'same_number', coalesce(lower(u.bill_no) = lower(p_bill), false)) order by u.no desc), '[]'::jsonb)
    from (select * from public.biz_purchases
      where shop_id = p_shop and person_id = p_person and kind = 'purchase' and cancelled_at is null
        and (lower(bill_no) = lower(p_bill) or (total = p_total and abs(day - p_day) <= 5))
      order by no desc limit 3) u));
end $$;

-- The photo of a bill belongs to the record, so everybody who keeps the books can open it.
create function public.biz_purchase_photo(p_shop uuid, p_user uuid, p_no integer)
returns jsonb language plpgsql stable set search_path = '' as $$
declare
  v_file public.biz_files;
begin
  if coalesce(public.biz_role(p_shop, p_user), '') not in ('owner', 'manager', 'accounts') then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  select f.* into v_file from public.biz_purchases u join public.biz_files f on f.shop_id = u.shop_id and f.id = u.file_id
    where u.shop_id = p_shop and u.no = p_no;
  if not found then
    return jsonb_build_object('error', 'not_found');
  end if;
  return jsonb_build_object('id', v_file.id, 'name', v_file.name, 'mime', v_file.mime, 'path', v_file.storage_path);
end $$;

-- ------------------------------------------------------------------ Allow

-- As in step 3, with the new cards.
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
