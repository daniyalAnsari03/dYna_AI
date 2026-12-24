-- dYna Business, step 6: orders, price offers, lists of special prices, areas.
-- Plan: docs/dYna-Business-Workspace-Plan.md, "Step 6 in detail".
-- APPLIED to Upgrade_TaskForce on 2026-12-24. Never edit or run it again.
-- Existing rows stay as they are. Customers get one empty column, one check list gets longer, and
-- three functions become wider: biz_person_json, biz_kind_roles and biz_draft_save.
begin;
set local lock_timeout = '5s';

-- ------------------------------------------------------------------ tables

create table public.biz_rate_lists (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.biz_shops (id),
  name text not null check (name = btrim(name) and char_length(name) between 1 and 60),
  rev integer not null default 1,
  created_at timestamptz not null default now(),
  archived_at timestamptz null,
  unique (shop_id, id)
);
create unique index biz_rate_lists_name_idx on public.biz_rate_lists (shop_id, lower(name)) where archived_at is null;

create table public.biz_rate_items (
  shop_id uuid not null references public.biz_shops (id),
  list_id uuid not null,
  product_id uuid not null,
  -- of one base unit
  price numeric(14, 2) not null check (price >= 0),
  primary key (shop_id, list_id, product_id),
  foreign key (shop_id, list_id) references public.biz_rate_lists (shop_id, id),
  foreign key (shop_id, product_id) references public.biz_products (shop_id, id)
);

-- a customer has the prices of one list, or none
alter table public.biz_people add column rate_list_id uuid null;
alter table public.biz_people add constraint biz_people_rate_list_fkey
  foreign key (shop_id, rate_list_id) references public.biz_rate_lists (shop_id, id);
create index biz_people_rate_list_idx on public.biz_people (shop_id, rate_list_id) where rate_list_id is not null;

create table public.biz_orders (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.biz_shops (id),
  kind text not null check (kind in ('order', 'quotation')),
  -- orders and offers are counted separately
  no integer not null check (no > 0),
  person_id uuid null,
  state text not null default 'open' check (state in ('open', 'delivered', 'cancelled')),
  day date not null,
  -- the day the goods are wanted, or the last day of the offer
  for_day date null,
  price_kind text not null check (price_kind in ('retail', 'wholesale')),
  total numeric(14, 2) not null check (total >= 0),
  note text null check (char_length(note) <= 300),
  -- the sale a delivered order became
  sale_id uuid null,
  actor_id uuid not null,
  draft_id uuid not null,
  created_at timestamptz not null default clock_timestamp(),
  closed_at timestamptz null,
  closed_by uuid null,
  unique (shop_id, id),
  unique (shop_id, kind, no),
  check (kind = 'quotation' or person_id is not null),
  check (kind = 'order' or state = 'open'),
  check ((state = 'delivered') = (sale_id is not null)),
  check ((state = 'open') = (closed_at is null)),
  foreign key (shop_id, person_id) references public.biz_people (shop_id, id),
  foreign key (shop_id, sale_id) references public.biz_sales (shop_id, id),
  foreign key (shop_id, actor_id) references public.biz_members (shop_id, user_id),
  foreign key (shop_id, closed_by) references public.biz_members (shop_id, user_id),
  foreign key (shop_id, draft_id) references public.biz_drafts (shop_id, id)
);
create index biz_orders_state_idx on public.biz_orders (shop_id, kind, state, for_day);
create index biz_orders_person_idx on public.biz_orders (shop_id, person_id);

create table public.biz_order_items (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.biz_shops (id),
  order_id uuid not null,
  line integer not null,
  product_id uuid not null,
  -- as it was called on that day
  name text not null,
  qty numeric(14, 3) not null check (qty > 0),
  unit text not null,
  base_qty numeric(14, 3) not null check (base_qty > 0),
  price numeric(14, 2) not null check (price >= 0),
  discount numeric(14, 2) not null default 0 check (discount >= 0),
  net numeric(14, 2) not null check (net >= 0),
  unique (shop_id, order_id, line),
  foreign key (shop_id, order_id) references public.biz_orders (shop_id, id),
  foreign key (shop_id, product_id) references public.biz_products (shop_id, id)
);
create index biz_order_items_product_idx on public.biz_order_items (shop_id, product_id);

-- The area of a customer stays a word on the customer; this holds who looks after it.
create table public.biz_areas (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.biz_shops (id),
  name text not null check (name = btrim(name) and char_length(name) between 1 and 60),
  seller_id uuid null,
  created_at timestamptz not null default now(),
  foreign key (shop_id, seller_id) references public.biz_members (shop_id, user_id)
);
create unique index biz_areas_name_idx on public.biz_areas (shop_id, lower(name));

-- No policies on purpose: only the backend (service role) uses these tables.
do $$
declare
  t text;
begin
  foreach t in array array['biz_rate_lists', 'biz_rate_items', 'biz_orders', 'biz_order_items', 'biz_areas'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated, service_role', t);
    execute format('grant select, insert on public.%I to service_role', t);
  end loop;
end $$;
grant update on public.biz_rate_lists, public.biz_orders, public.biz_areas to service_role;
-- the prices of a list are written anew with every change; two names of one area become one
grant delete on public.biz_rate_items, public.biz_areas to service_role;

alter table public.biz_drafts drop constraint biz_drafts_kind_check;
alter table public.biz_drafts add constraint biz_drafts_kind_check check (kind in
  ('product', 'prices', 'adjust', 'count', 'archive', 'import', 'customer', 'sale', 'sale_return', 'sale_cancel', 'customer_payment',
   'supplier', 'purchase', 'purchase_return', 'purchase_cancel', 'supplier_payment',
   'expense', 'expense_cancel', 'money_move', 'owner_money', 'day_closing',
   'order', 'order_status', 'quotation', 'rate_list', 'area'));

create or replace function public.biz_kind_roles(p_kind text)
returns text[] language sql immutable set search_path = '' as $$
  select case
    when p_kind in ('product', 'prices', 'adjust', 'count', 'archive', 'import', 'sale_return', 'sale_cancel', 'purchase_cancel',
      'expense_cancel', 'owner_money', 'order_status', 'rate_list', 'area')
      then array['owner', 'manager']
    when p_kind in ('sale', 'customer', 'order', 'quotation') then array['owner', 'manager', 'salesman']
    when p_kind in ('customer_payment', 'supplier', 'purchase', 'purchase_return', 'supplier_payment', 'expense', 'money_move', 'day_closing')
      then array['owner', 'manager', 'accounts']
    else array[]::text[] end
$$;

-- As in step 3, with the list of special prices.
create or replace function public.biz_person_json(p public.biz_people)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('id', p.id, 'kind', p.kind, 'name', p.name, 'phone', p.phone, 'area', p.area,
    'credit_limit', p.credit_limit, 'balance', p.balance, 'rev', p.rev,
    'rate_list', (select jsonb_build_object('id', l.id, 'name', l.name) from public.biz_rate_lists l
      where l.shop_id = p.shop_id and l.id = p.rate_list_id and l.archived_at is null))
$$;

-- ------------------------------------------------------------------ orders and offers

-- Orders and offers are saved in the same way; the caller has checked the role of its card.
create function public.biz_order_add(p_shop uuid, p_user uuid, p_draft uuid, p_kind text, p_data jsonb)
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
    insert into public.biz_order_items (shop_id, order_id, line, product_id, name, qty, unit, base_qty, price, discount, net)
      values (p_shop, v_order, v_line, (v_item ->> 'id')::uuid, v_item ->> 'name', (v_item ->> 'qty')::numeric, v_item ->> 'unit',
        (v_item ->> 'base_qty')::numeric, (v_item ->> 'price')::numeric, (v_item ->> 'discount')::numeric, (v_item ->> 'net')::numeric);
  end loop;
  insert into public.biz_changes (shop_id, actor_id, action, details)
    values (p_shop, p_user, p_kind || '.created', jsonb_build_object('no', v_no, 'name', v_person.name, 'total', v_total, 'draft_id', p_draft));
  return jsonb_build_object('order_no', v_no, 'name', v_person.name, 'total', v_total);
end $$;

-- Delivered makes the sale with the code of every sale; cancelled only closes the order.
create function public.biz_save_order_status(p_shop uuid, p_user uuid, p_draft uuid, p_data jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_old public.biz_orders;
  v_sale jsonb;
  v_status text := p_data ->> 'status';
  v_name text;
begin
  if not public.biz_allowed(p_shop, p_user, array['owner', 'manager']) then
    perform public.biz_stop('not_allowed');
  end if;
  perform 1 from public.biz_shops where id = p_shop for no key update;
  select * into v_old from public.biz_orders
    where shop_id = p_shop and kind = 'order' and no = (p_data ->> 'order_no')::integer for update;
  if not found then
    perform public.biz_stop('not_found');
  end if;
  if v_old.state <> 'open' then
    perform public.biz_stop('changed');
  end if;
  select name into v_name from public.biz_people where shop_id = p_shop and id = v_old.person_id;
  if v_status = 'delivered' then
    -- what leaves the shop is what was ordered
    if (p_data #>> '{sale,total}')::numeric is distinct from v_old.total or (p_data #>> '{sale,person_id}')::uuid is distinct from v_old.person_id
      or (select jsonb_agg(jsonb_build_array(i.product_id, i.base_qty) order by i.line) from public.biz_order_items i
          where i.shop_id = p_shop and i.order_id = v_old.id)
        is distinct from
        (select jsonb_agg(jsonb_build_array(t.i ->> 'id', (t.i ->> 'base_qty')::numeric(14, 3)) order by t.n)
          from jsonb_array_elements(p_data #> '{sale,items}') with ordinality as t(i, n)) then
      perform public.biz_stop('changed');
    end if;
    v_sale := public.biz_save_sale(p_shop, p_user, p_draft, p_data -> 'sale');
  end if;
  update public.biz_orders set state = v_status, closed_at = clock_timestamp(), closed_by = p_user,
      sale_id = (select s.id from public.biz_sales s where s.shop_id = p_shop and s.no = (v_sale ->> 'sale_no')::integer)
    where id = v_old.id;
  insert into public.biz_changes (shop_id, actor_id, action, details)
    values (p_shop, p_user, 'order.' || v_status, jsonb_build_object('no', v_old.no, 'name', v_name, 'total', v_old.total,
      'sale_no', (v_sale ->> 'sale_no')::integer, 'draft_id', p_draft));
  return jsonb_strip_nulls(jsonb_build_object('order_no', v_old.no, 'name', v_name, 'total', v_old.total, 'sale_no', (v_sale ->> 'sale_no')::integer));
end $$;

create function public.biz_order_list(
  p_shop uuid, p_user uuid, p_kind text, p_state text, p_person uuid, p_today date, p_limit integer, p_offset integer
) returns jsonb language plpgsql stable set search_path = '' as $$
declare
  v_role text := public.biz_role(p_shop, p_user);
begin
  if coalesce(v_role, '') not in ('owner', 'manager', 'salesman') then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  return (
    with found as (
      select o.*, p.name as person, m.name as by, s.no as sale_no
      from public.biz_orders o
      left join public.biz_people p on p.shop_id = o.shop_id and p.id = o.person_id
      join public.biz_members m on m.shop_id = o.shop_id and m.user_id = o.actor_id
      left join public.biz_sales s on s.shop_id = o.shop_id and s.id = o.sale_id
      where o.shop_id = p_shop and o.kind = p_kind
        and (p_state = 'all' or o.state = p_state)
        and (p_person is null or o.person_id = p_person)
        and (v_role <> 'salesman' or o.actor_id = p_user)
    ), sorted as (
      -- what has to go out first stands first; everything else newest first
      select f.*, row_number() over (order by case when p_state = 'open' and p_kind = 'order' then f.for_day end nulls last, f.day desc, f.no desc) as place
      from found f
    )
    select jsonb_build_object(
      'total', (select count(*) from found),
      'sum', (select coalesce(sum(total) filter (where state <> 'cancelled'), 0) from found),
      -- open orders that are wanted today or were wanted before
      'due', (select count(*) from found where kind = 'order' and state = 'open' and for_day <= p_today),
      'rows', (select coalesce(jsonb_agg(jsonb_build_object('no', x.no, 'kind', x.kind, 'state', x.state, 'day', x.day, 'for_day', x.for_day,
          'person_id', x.person_id, 'person', x.person, 'total', x.total, 'sale_no', x.sale_no, 'by', x.by,
          'lines', (select count(*) from public.biz_order_items i where i.shop_id = p_shop and i.order_id = x.id),
          'items', (select jsonb_agg(jsonb_build_object('name', i.name, 'qty', i.qty, 'unit', i.unit) order by i.line)
            from public.biz_order_items i where i.shop_id = p_shop and i.order_id = x.id and i.line <= 5)) order by x.place), '[]'::jsonb)
        from (select * from sorted order by place limit least(greatest(p_limit, 1), 200) offset greatest(p_offset, 0)) x)));
end $$;

create function public.biz_order_get(p_shop uuid, p_user uuid, p_kind text, p_no integer)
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
        'base_qty', i.base_qty, 'price', i.price, 'discount', i.discount, 'net', i.net) order by i.line)
      from public.biz_order_items i where i.shop_id = p_shop and i.order_id = v_row.id));
end $$;

-- How much of these products is promised in open orders, in base units. Only sums, no customer.
create function public.biz_order_promised(p_shop uuid, p_user uuid, p_ids uuid[])
returns jsonb language plpgsql stable set search_path = '' as $$
begin
  if coalesce(public.biz_role(p_shop, p_user), '') not in ('owner', 'manager', 'salesman') then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  return (
    select coalesce(jsonb_object_agg(x.product_id, x.qty), '{}'::jsonb) from (
      select i.product_id, sum(i.base_qty) as qty
      from public.biz_order_items i join public.biz_orders o on o.shop_id = i.shop_id and o.id = i.order_id
      where i.shop_id = p_shop and i.product_id = any (p_ids) and o.kind = 'order' and o.state = 'open'
      group by i.product_id) x);
end $$;

-- ------------------------------------------------------------------ special prices

-- p_data holds the whole list as it shall be: its prices and its customers.
create function public.biz_save_rate_list(p_shop uuid, p_user uuid, p_draft uuid, p_data jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_id uuid := (p_data ->> 'id')::uuid;
  v_new boolean := v_id is null;
  v_gone boolean := coalesce((p_data ->> 'gone')::boolean, false);
  v_old public.biz_rate_lists;
  v_people uuid[] := array(select x::uuid from jsonb_array_elements_text(p_data -> 'person_ids') x);
begin
  if not public.biz_allowed(p_shop, p_user, array['owner', 'manager']) then
    perform public.biz_stop('not_allowed');
  end if;
  -- one list of a shop after the other, because customers move between them
  perform 1 from public.biz_shops where id = p_shop for no key update;
  if v_new then
    insert into public.biz_rate_lists (shop_id, name) values (p_shop, p_data ->> 'name') returning id into v_id;
  else
    select * into v_old from public.biz_rate_lists where shop_id = p_shop and id = v_id and archived_at is null for update;
    if not found then
      perform public.biz_stop('not_found');
    end if;
    if v_old.rev <> (p_data ->> 'rev')::integer then
      perform public.biz_stop('changed');
    end if;
    update public.biz_rate_lists set name = p_data ->> 'name', rev = rev + 1, archived_at = case when v_gone then now() end where id = v_id;
  end if;
  if v_gone then
    update public.biz_people set rate_list_id = null where shop_id = p_shop and rate_list_id = v_id;
  else
    if exists (select 1 from jsonb_array_elements(p_data -> 'items') i where not exists (
        select 1 from public.biz_products p where p.shop_id = p_shop and p.id = (i ->> 'id')::uuid and p.archived_at is null))
      or exists (select 1 from unnest(v_people) u where not exists (
        select 1 from public.biz_people p where p.shop_id = p_shop and p.id = u and p.kind = 'customer' and p.archived_at is null)) then
      perform public.biz_stop('not_found');
    end if;
    delete from public.biz_rate_items where shop_id = p_shop and list_id = v_id;
    insert into public.biz_rate_items (shop_id, list_id, product_id, price)
      select p_shop, v_id, (i ->> 'id')::uuid, (i ->> 'price')::numeric from jsonb_array_elements(p_data -> 'items') i;
    -- a list that loses a customer is another list now, for everybody who has it open
    update public.biz_rate_lists l set rev = l.rev + 1 where l.shop_id = p_shop and l.id <> v_id
      and exists (select 1 from public.biz_people p where p.shop_id = p_shop and p.rate_list_id = l.id and p.id = any (v_people));
    update public.biz_people set rate_list_id = null where shop_id = p_shop and rate_list_id = v_id and id <> all (v_people);
    update public.biz_people set rate_list_id = v_id where shop_id = p_shop and id = any (v_people) and rate_list_id is distinct from v_id;
  end if;
  insert into public.biz_changes (shop_id, actor_id, action, details)
    values (p_shop, p_user, case when v_gone then 'rates.removed' when v_new then 'rates.created' else 'rates.updated' end,
      jsonb_build_object('name', p_data ->> 'name', 'prices', jsonb_array_length(p_data -> 'items'), 'customers', cardinality(v_people), 'draft_id', p_draft));
  return jsonb_build_object('name', p_data ->> 'name', 'new', v_new, 'gone', v_gone);
end $$;

create function public.biz_rate_list_all(p_shop uuid, p_user uuid)
returns jsonb language plpgsql stable set search_path = '' as $$
begin
  if coalesce(public.biz_role(p_shop, p_user), '') not in ('owner', 'manager', 'salesman') then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  return jsonb_build_object('rows', (
    select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name,
      'prices', (select count(*) from public.biz_rate_items i join public.biz_products p on p.shop_id = i.shop_id and p.id = i.product_id
        where i.shop_id = p_shop and i.list_id = l.id and p.archived_at is null),
      'customers', (select count(*) from public.biz_people c where c.shop_id = p_shop and c.rate_list_id = l.id and c.archived_at is null))
      order by lower(l.name)), '[]'::jsonb)
    from public.biz_rate_lists l where l.shop_id = p_shop and l.archived_at is null));
end $$;

create function public.biz_rate_list_get(p_shop uuid, p_user uuid, p_list uuid)
returns jsonb language plpgsql stable set search_path = '' as $$
declare
  v_role text := public.biz_role(p_shop, p_user);
  v_row public.biz_rate_lists;
begin
  if coalesce(v_role, '') not in ('owner', 'manager', 'salesman') then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  select * into v_row from public.biz_rate_lists where shop_id = p_shop and id = p_list and archived_at is null;
  if not found then
    return jsonb_build_object('error', 'not_found');
  end if;
  return jsonb_build_object('id', v_row.id, 'name', v_row.name, 'rev', v_row.rev,
    'items', (select coalesce(jsonb_agg(jsonb_build_object('product_id', p.id, 'name', p.name, 'base_unit', p.base_unit, 'price', i.price,
          'retail', p.retail, 'wholesale', p.wholesale)
        || case when v_role = 'salesman' then '{}'::jsonb else jsonb_build_object('cost', p.last_cost) end order by lower(p.name)), '[]'::jsonb)
      from public.biz_rate_items i join public.biz_products p on p.shop_id = i.shop_id and p.id = i.product_id
      where i.shop_id = p_shop and i.list_id = v_row.id and p.archived_at is null),
    'people', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'area', c.area) order by lower(c.name), c.id), '[]'::jsonb)
      from public.biz_people c where c.shop_id = p_shop and c.rate_list_id = v_row.id and c.archived_at is null));
end $$;

-- ------------------------------------------------------------------ areas

-- "from" is the area as it is written now; a new name goes to its customers too.
create function public.biz_save_area(p_shop uuid, p_user uuid, p_draft uuid, p_data jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_from text := p_data ->> 'from';
  v_name text := p_data ->> 'name';
  v_seller uuid := (p_data ->> 'seller_id')::uuid;
  v_moved integer := 0;
begin
  if not public.biz_allowed(p_shop, p_user, array['owner', 'manager']) then
    perform public.biz_stop('not_allowed');
  end if;
  perform 1 from public.biz_shops where id = p_shop for no key update;
  if v_seller is not null and not exists (
    select 1 from public.biz_members where shop_id = p_shop and user_id = v_seller and removed_at is null) then
    perform public.biz_stop('not_found');
  end if;
  if v_from is not null then
    -- also when only small and big letters change; the card of a customer that is open now is made again
    update public.biz_people set area = v_name, rev = rev + 1
      where shop_id = p_shop and kind = 'customer' and lower(area) = lower(v_from) and area <> v_name;
    get diagnostics v_moved = row_count;
    if lower(v_from) <> lower(v_name) then
      delete from public.biz_areas where shop_id = p_shop and lower(name) = lower(v_from);
    end if;
  end if;
  insert into public.biz_areas (shop_id, name, seller_id) values (p_shop, v_name, v_seller)
    on conflict (shop_id, lower(name)) do update set name = excluded.name, seller_id = excluded.seller_id;
  insert into public.biz_changes (shop_id, actor_id, action, details)
    values (p_shop, p_user, 'area.saved', jsonb_build_object('name', v_name, 'from', v_from, 'customers', v_moved,
      'seller', (select m.name from public.biz_members m where m.shop_id = p_shop and m.user_id = v_seller), 'draft_id', p_draft));
  return jsonb_build_object('name', v_name, 'new', v_from is null);
end $$;

create function public.biz_area_list(p_shop uuid, p_user uuid)
returns jsonb language plpgsql stable set search_path = '' as $$
begin
  if coalesce(public.biz_role(p_shop, p_user), '') not in ('owner', 'manager') then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  return (
    with used as (
      select lower(c.area) as key, min(c.area) as name, count(*) as customers, coalesce(sum(c.balance) filter (where c.balance > 0), 0) as owed
      from public.biz_people c where c.shop_id = p_shop and c.kind = 'customer' and c.archived_at is null and c.area is not null group by 1
    ), named as (
      select lower(a.name) as key, a.name, a.seller_id from public.biz_areas a where a.shop_id = p_shop
    )
    select jsonb_build_object(
      'rows', (select coalesce(jsonb_agg(jsonb_build_object('name', coalesce(n.name, u.name), 'customers', coalesce(u.customers, 0),
          'owed', coalesce(u.owed, 0), 'seller_id', m.user_id, 'seller', m.name) order by coalesce(n.key, u.key)), '[]'::jsonb)
        from used u full join named n on n.key = u.key
        left join public.biz_members m on m.shop_id = p_shop and m.user_id = n.seller_id and m.removed_at is null),
      'without', (select count(*) from public.biz_people c where c.shop_id = p_shop and c.kind = 'customer' and c.archived_at is null and c.area is null),
      'members', (select jsonb_agg(jsonb_build_object('user_id', m.user_id, 'name', m.name, 'role', m.role) order by m.role <> 'salesman', lower(m.name))
        from public.biz_members m where m.shop_id = p_shop and m.removed_at is null and m.role <> 'accounts')));
end $$;

-- ------------------------------------------------------------------ Allow

-- As in step 5, with the new cards.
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
