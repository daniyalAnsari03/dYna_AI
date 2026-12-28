-- dYna Business: goods given to another shop to show (they are sold there, or come back).
-- Plan: docs/dYna-Business-Goods-Given-to-Show-Plan.md.
-- NOT APPLIED. The owner is asked before it runs on the real database.
-- Additive: two tables, one longer check list, one guard on biz_products, four new functions, and four
-- wider ones (biz_kind_roles, biz_draft_bill, biz_draft_save, biz_product_json). Existing rows stay as they are.
-- The goods stay in the stock of the shop; what is with others cannot leave it in another way.
begin;
set local lock_timeout = '5s';

-- ------------------------------------------------------------------ tables

-- one row for each product that was given; open while something of it is neither sold nor back
create table public.biz_given (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.biz_shops (id),
  no integer not null check (no > 0),
  person_id uuid not null,
  product_id uuid not null,
  -- as it was called on that day
  name text not null,
  qty numeric(14, 3) not null check (qty > 0),
  unit text not null,
  -- in base units
  base_qty numeric(14, 3) not null check (base_qty > 0),
  sold numeric(14, 3) not null default 0 check (sold >= 0),
  back numeric(14, 3) not null default 0 check (back >= 0),
  day date not null,
  note text null check (char_length(note) <= 300),
  actor_id uuid not null,
  draft_id uuid not null,
  created_at timestamptz not null default clock_timestamp(),
  unique (shop_id, id),
  unique (shop_id, no),
  check (sold + back <= base_qty),
  foreign key (shop_id, person_id) references public.biz_people (shop_id, id),
  foreign key (shop_id, product_id) references public.biz_products (shop_id, id),
  foreign key (shop_id, actor_id) references public.biz_members (shop_id, user_id),
  foreign key (shop_id, draft_id) references public.biz_drafts (shop_id, id)
);
create index biz_given_open_idx on public.biz_given (shop_id, product_id) where sold + back < base_qty;
create index biz_given_person_idx on public.biz_given (shop_id, person_id);

-- what became of it; never changed afterwards
create table public.biz_given_moves (
  id uuid primary key default gen_random_uuid(),
  seq bigint generated always as identity,
  shop_id uuid not null references public.biz_shops (id),
  given_id uuid not null,
  what text not null check (what in ('sold', 'back')),
  qty numeric(14, 3) not null check (qty > 0),
  sale_id uuid null,
  day date not null,
  note text null check (char_length(note) <= 300),
  actor_id uuid not null,
  draft_id uuid not null,
  created_at timestamptz not null default clock_timestamp(),
  check ((what = 'sold') = (sale_id is not null)),
  foreign key (shop_id, given_id) references public.biz_given (shop_id, id),
  foreign key (shop_id, sale_id) references public.biz_sales (shop_id, id),
  foreign key (shop_id, actor_id) references public.biz_members (shop_id, user_id),
  foreign key (shop_id, draft_id) references public.biz_drafts (shop_id, id)
);
create index biz_given_moves_given_idx on public.biz_given_moves (shop_id, given_id, seq);

-- No policies on purpose: only the backend (service role) uses these tables.
alter table public.biz_given enable row level security;
alter table public.biz_given_moves enable row level security;
revoke all on public.biz_given, public.biz_given_moves from public, anon, authenticated, service_role;
grant select, insert, update on public.biz_given to service_role;
grant select, insert on public.biz_given_moves to service_role;

alter table public.biz_drafts drop constraint biz_drafts_kind_check;
alter table public.biz_drafts add constraint biz_drafts_kind_check check (kind in
  ('product', 'prices', 'adjust', 'count', 'archive', 'import', 'customer', 'sale', 'sale_return', 'sale_cancel', 'customer_payment',
  'supplier', 'purchase', 'purchase_return', 'purchase_cancel', 'supplier_payment', 'expense', 'expense_cancel', 'money_move', 'owner_money', 'day_closing',
  'order', 'order_status', 'quotation', 'rate_list', 'area',
  'warehouse', 'transfer', 'employee', 'attendance', 'staff_advance', 'salary', 'salary_cancel', 'gst', 'style', 'set', 'exchange',
  'given_out', 'given_sold', 'given_back'));

create or replace function public.biz_kind_roles(p_kind text)
returns text[] language sql immutable set search_path = '' as $$
  select case
    when p_kind in ('product', 'prices', 'adjust', 'count', 'archive', 'import', 'sale_return', 'sale_cancel', 'purchase_cancel',
      'expense_cancel', 'owner_money', 'order_status', 'rate_list', 'area', 'warehouse', 'transfer', 'employee', 'salary_cancel', 'gst', 'style', 'set', 'exchange',
      'given_out', 'given_sold', 'given_back')
      then array['owner', 'manager']
    when p_kind in ('sale', 'customer', 'order', 'quotation') then array['owner', 'manager', 'salesman']
    when p_kind in ('customer_payment', 'supplier', 'purchase', 'purchase_return', 'supplier_payment', 'expense', 'money_move', 'day_closing',
      'attendance', 'staff_advance', 'salary')
      then array['owner', 'manager', 'accounts']
    else array[]::text[] end
$$;

-- As before; goods that were with another shop and are sold now are a bill like any other.
create or replace function public.biz_draft_bill(p_kind text, p_payload jsonb)
returns jsonb language sql immutable set search_path = '' as $$
  select case when p_kind in ('sale', 'order', 'quotation') then p_payload
    when p_kind in ('exchange', 'order_status', 'given_sold') then nullif(p_payload -> 'sale', 'null'::jsonb) end
$$;

-- As before, with the quantity that is with other shops while there is any.
create or replace function public.biz_product_json(p public.biz_products, p_role text)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id', p.id, 'name', p.name,
    'category', (select c.name from public.biz_categories c where c.shop_id = p.shop_id and c.id = p.category_id),
    'base_unit', p.base_unit,
    'units', (select coalesce(jsonb_agg(jsonb_build_object('name', u.name, 'contains', u.contains) order by u.contains, u.name), '[]'::jsonb)
      from public.biz_product_units u where u.shop_id = p.shop_id and u.product_id = p.id),
    'nicknames', (select coalesce(jsonb_agg(n.name order by n.name), '[]'::jsonb)
      from public.biz_product_names n where n.shop_id = p.shop_id and n.product_id = p.id),
    'stock', p.stock, 'low_stock_at', p.low_stock_at,
    'state', case when p.stock <= 0 then 'out' when p.stock <= p.low_stock_at then 'low' else 'ok' end,
    'retail', p.retail, 'wholesale', p.wholesale, 'rev', p.rev)
    || case when p_role in ('owner', 'manager', 'accounts') then jsonb_build_object('cost', p.last_cost) else '{}'::jsonb end
    || case when p.style_id is null then '{}'::jsonb else jsonb_build_object('style_id', p.style_id, 'size', p.size, 'colour', p.colour,
      'style', (select s.name from public.biz_styles s where s.shop_id = p.shop_id and s.id = p.style_id)) end
    -- a quantity only: who has the goods is for the owner and managers
    || coalesce((select jsonb_build_object('with_others', sum(g.base_qty - g.sold - g.back)) from public.biz_given g
      where g.shop_id = p.shop_id and g.product_id = p.id and g.sold + g.back < g.base_qty having count(*) > 0), '{}'::jsonb)
$$;

-- ------------------------------------------------------------------ the guard

-- Goods with another shop can only be marked as sold or back. Whatever else takes stock away (a sale, a loss,
-- a count, a supplier return, taking the product off the list) stops here, also when its card is older.
create function public.biz_on_product_given()
returns trigger language plpgsql set search_path = '' as $$
declare
  v_away numeric;
begin
  select coalesce(sum(base_qty - sold - back), 0) into v_away from public.biz_given
    where shop_id = new.shop_id and product_id = new.id and sold + back < base_qty;
  if v_away > 0 and (new.archived_at is not null or new.stock < v_away) then
    perform public.biz_stop('with_others');
  end if;
  return new;
end $$;
create trigger biz_products_given before update of stock, archived_at on public.biz_products for each row
  when (new.stock < old.stock or (new.archived_at is not null and old.archived_at is null))
  execute function public.biz_on_product_given();

-- ------------------------------------------------------------------ saving

create function public.biz_save_given_out(p_shop uuid, p_user uuid, p_draft uuid, p_data jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_person uuid := (p_data ->> 'person_id')::uuid;
  v_name text;
  v_need record;
  v_item jsonb;
  v_product public.biz_products;
  v_no integer;
  v_day date := (p_data ->> 'date')::date;
begin
  if not public.biz_allowed(p_shop, p_user, array['owner', 'manager']) then
    perform public.biz_stop('not_allowed');
  end if;
  -- the same order as a sale: the shop, the products, the person
  perform 1 from public.biz_shops where id = p_shop for no key update;
  for v_need in
    select (i ->> 'id')::uuid as id, sum((i ->> 'base_qty')::numeric) as qty from jsonb_array_elements(p_data -> 'items') i group by 1 order by 1
  loop
    select * into v_product from public.biz_products
      where shop_id = p_shop and id = v_need.id and archived_at is null for update;
    if not found then
      perform public.biz_stop('not_found');
    end if;
    -- only what is free can go; the new card says how much that is
    if v_product.stock - (select coalesce(sum(g.base_qty - g.sold - g.back), 0) from public.biz_given g
        where g.shop_id = p_shop and g.product_id = v_need.id and g.sold + g.back < g.base_qty) < v_need.qty then
      perform public.biz_stop('changed');
    end if;
  end loop;
  if v_person is null then
    v_person := (public.biz_save_customer(p_shop, p_user, p_draft,
      jsonb_build_object('id', null, 'name', p_data ->> 'name', 'opening_balance', 0, 'date', v_day)) ->> 'person_id')::uuid;
  end if;
  select name into v_name from public.biz_people
    where shop_id = p_shop and id = v_person and kind = 'customer' and archived_at is null;
  if not found then
    perform public.biz_stop('not_found');
  end if;
  select coalesce(max(no), 0) into v_no from public.biz_given where shop_id = p_shop;
  for v_item in select t.i from jsonb_array_elements(p_data -> 'items') with ordinality as t(i, n) order by t.n loop
    v_no := v_no + 1;
    insert into public.biz_given (shop_id, no, person_id, product_id, name, qty, unit, base_qty, day, note, actor_id, draft_id)
      values (p_shop, v_no, v_person, (v_item ->> 'id')::uuid, v_item ->> 'name', (v_item ->> 'qty')::numeric, v_item ->> 'unit',
        (v_item ->> 'base_qty')::numeric, v_day, p_data ->> 'note', p_user, p_draft);
  end loop;
  insert into public.biz_changes (shop_id, actor_id, action, details)
    values (p_shop, p_user, 'given.out', jsonb_build_object('name', v_name, 'items', p_data -> 'items', 'draft_id', p_draft));
  return jsonb_build_object('person_id', v_person, 'name', v_name, 'count', jsonb_array_length(p_data -> 'items'));
end $$;

create function public.biz_save_given_back(p_shop uuid, p_user uuid, p_draft uuid, p_data jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_take jsonb;
  v_row public.biz_given;
  v_name text;
begin
  if not public.biz_allowed(p_shop, p_user, array['owner', 'manager']) then
    perform public.biz_stop('not_allowed');
  end if;
  perform 1 from public.biz_shops where id = p_shop for no key update;
  for v_take in select t from jsonb_array_elements(p_data -> 'takes') t order by t ->> 'id' loop
    select * into v_row from public.biz_given
      where shop_id = p_shop and id = (v_take ->> 'id')::uuid and person_id = (p_data ->> 'person_id')::uuid for update;
    if not found then
      perform public.biz_stop('not_found');
    end if;
    -- what was away when the card was made
    if v_row.base_qty - v_row.sold - v_row.back <> (v_take ->> 'left')::numeric then
      perform public.biz_stop('changed');
    end if;
    update public.biz_given set back = back + (v_take ->> 'qty')::numeric where id = v_row.id;
    insert into public.biz_given_moves (shop_id, given_id, what, qty, day, note, actor_id, draft_id)
      values (p_shop, v_row.id, 'back', (v_take ->> 'qty')::numeric, (p_data ->> 'date')::date, p_data ->> 'note', p_user, p_draft);
  end loop;
  select name into v_name from public.biz_people where shop_id = p_shop and id = (p_data ->> 'person_id')::uuid;
  insert into public.biz_changes (shop_id, actor_id, action, details)
    values (p_shop, p_user, 'given.back', jsonb_build_object('name', v_name, 'items', p_data -> 'items', 'draft_id', p_draft));
  return jsonb_build_object('name', v_name, 'count', jsonb_array_length(p_data -> 'items'));
end $$;

create function public.biz_save_given_sold(p_shop uuid, p_user uuid, p_draft uuid, p_data jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_take jsonb;
  v_row public.biz_given;
  v_sale jsonb;
  v_sale_id uuid;
begin
  if not public.biz_allowed(p_shop, p_user, array['owner', 'manager']) then
    perform public.biz_stop('not_allowed');
  end if;
  perform 1 from public.biz_shops where id = p_shop for no key update;
  perform 1 from public.biz_products where shop_id = p_shop
    and id in (select (i ->> 'id')::uuid from jsonb_array_elements(p_data #> '{sale,items}') i) order by id for update;
  for v_take in select t from jsonb_array_elements(p_data -> 'takes') t order by t ->> 'id' loop
    select * into v_row from public.biz_given
      where shop_id = p_shop and id = (v_take ->> 'id')::uuid and person_id = (p_data #>> '{sale,person_id}')::uuid for update;
    if not found then
      perform public.biz_stop('not_found');
    end if;
    if v_row.base_qty - v_row.sold - v_row.back <> (v_take ->> 'left')::numeric then
      perform public.biz_stop('changed');
    end if;
    update public.biz_given set sold = sold + (v_take ->> 'qty')::numeric where id = v_row.id;
  end loop;
  -- the bill holds exactly what was with this shop
  if exists (
    select 1 from (
      select g.product_id as id, sum((t ->> 'qty')::numeric) as qty from jsonb_array_elements(p_data -> 'takes') t
        join public.biz_given g on g.shop_id = p_shop and g.id = (t ->> 'id')::uuid group by 1) a
    full join (
      select (i ->> 'id')::uuid as id, sum((i ->> 'base_qty')::numeric) as qty from jsonb_array_elements(p_data #> '{sale,items}') i group by 1) b on b.id = a.id
    where a.qty is distinct from b.qty) then
    perform public.biz_stop('changed');
  end if;
  v_sale := public.biz_save_sale(p_shop, p_user, p_draft, p_data -> 'sale');
  select id into v_sale_id from public.biz_sales where shop_id = p_shop and no = (v_sale ->> 'sale_no')::integer;
  insert into public.biz_given_moves (shop_id, given_id, what, qty, sale_id, day, note, actor_id, draft_id)
    select p_shop, (t ->> 'id')::uuid, 'sold', (t ->> 'qty')::numeric, v_sale_id, (p_data #>> '{sale,date}')::date, p_data #>> '{sale,note}', p_user, p_draft
    from jsonb_array_elements(p_data -> 'takes') t order by t ->> 'id';
  insert into public.biz_changes (shop_id, actor_id, action, details)
    values (p_shop, p_user, 'given.sold', jsonb_build_object('name', v_sale -> 'name', 'sale_no', v_sale -> 'sale_no', 'total', v_sale -> 'total', 'draft_id', p_draft));
  return v_sale;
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
      when 'given_out' then public.biz_save_given_out(p_shop, p_user, p_draft, v_row.payload)
      when 'given_sold' then public.biz_save_given_sold(p_shop, p_user, p_draft, v_row.payload)
      when 'given_back' then public.biz_save_given_back(p_shop, p_user, p_draft, v_row.payload)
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

-- ------------------------------------------------------------------ reading

-- p_state: open (something is still away), done, all. p_ids: only these rows.
create function public.biz_given_list(
  p_shop uuid, p_user uuid, p_state text, p_person uuid, p_product uuid, p_ids uuid[], p_limit integer, p_offset integer
) returns jsonb language plpgsql stable set search_path = '' as $$
begin
  if coalesce(public.biz_role(p_shop, p_user), '') not in ('owner', 'manager') then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  return (
    with found as (
      select g.*, g.base_qty - g.sold - g.back as rest, p.name as person, p.phone, m.name as by, x.base_unit, x.style_id
      from public.biz_given g
      join public.biz_people p on p.shop_id = g.shop_id and p.id = g.person_id
      join public.biz_products x on x.shop_id = g.shop_id and x.id = g.product_id
      join public.biz_members m on m.shop_id = g.shop_id and m.user_id = g.actor_id
      where g.shop_id = p_shop
        and (p_state = 'all' or (g.sold + g.back < g.base_qty) = (p_state = 'open'))
        and (p_person is null or g.person_id = p_person)
        -- a product in sizes and colours stands for all of them
        and (p_product is null or g.product_id = p_product or x.style_id = p_product)
        and (p_ids is null or g.id = any (p_ids))
    )
    select jsonb_build_object(
      'total', (select count(*) from found),
      'shops', (select count(distinct person_id) from found where rest > 0),
      -- one sum for each unit and its size: 3 thaan are 75 gaz
      'away', (select coalesce(jsonb_agg(jsonb_build_object('qty', s.qty, 'unit', s.unit, 'base', s.base, 'base_unit', s.base_unit) order by s.base desc, s.unit), '[]'::jsonb)
        from (select round(sum(f.rest * f.qty / f.base_qty), 3) as qty, min(f.unit) as unit, sum(f.rest) as base, f.base_unit
          from found f where f.rest > 0 group by lower(f.unit), f.base_unit) s),
      -- what is away the longest stands first; finished ones newest first
      'rows', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'no', r.no, 'person_id', r.person_id, 'person', r.person, 'phone', r.phone,
          'product_id', r.product_id, 'name', r.name, 'qty', r.qty, 'unit', r.unit, 'base_qty', r.base_qty, 'base_unit', r.base_unit,
          'sold', r.sold, 'back', r.back, 'left', r.rest, 'day', r.day, 'note', r.note, 'by', r.by,
          'moves', (select coalesce(jsonb_agg(jsonb_build_object('what', v.what, 'qty', v.qty, 'day', v.day,
              'sale_no', (select s.no from public.biz_sales s where s.shop_id = p_shop and s.id = v.sale_id)) order by v.seq), '[]'::jsonb)
            from public.biz_given_moves v where v.shop_id = p_shop and v.given_id = r.id)) order by r.place), '[]'::jsonb)
        from (select f.*, row_number() over (order by (f.rest > 0) desc, case when f.rest > 0 then f.day end, case when f.rest > 0 then f.no end, f.day desc, f.no desc) as place
          from found f order by place limit least(greatest(p_limit, 1), 200) offset greatest(p_offset, 0)) r)));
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
