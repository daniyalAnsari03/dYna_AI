-- dYna Business, step 7: places of goods, expiry, staff, attendance, salary, GST.
-- Plan: docs/dYna-Business-Workspace-Plan.md, "Step 7 in detail".
-- APPLIED to Upgrade_TaskForce on 2026-12-24. Never edit or run it again.
-- Existing rows stay as they are. Every shop gets its first place of goods, sales get two columns
-- for GST, one check list gets longer, and six functions become wider: biz_kind_roles,
-- biz_stock_out, biz_expense_json, biz_save_expense_cancel, biz_sale_get and biz_draft_save.
begin;
set local lock_timeout = '5s';

-- ------------------------------------------------------------------ tables

create table public.biz_warehouses (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.biz_shops (id),
  name text not null check (name = btrim(name) and char_length(name) between 1 and 60),
  -- the shop itself: goods are bought, sold and counted here
  main boolean not null default false,
  created_at timestamptz not null default clock_timestamp(),
  archived_at timestamptz null,
  unique (shop_id, id),
  check (not main or archived_at is null)
);
create unique index biz_warehouses_name_idx on public.biz_warehouses (shop_id, lower(name)) where archived_at is null;
create unique index biz_warehouses_main_idx on public.biz_warehouses (shop_id) where main;

create function public.biz_new_shop_place()
returns trigger language plpgsql set search_path = '' as $$
begin
  insert into public.biz_warehouses (shop_id, name, main) values (new.id, 'Shop', true);
  return new;
end $$;
create trigger biz_shops_place after insert on public.biz_shops
  for each row execute function public.biz_new_shop_place();
insert into public.biz_warehouses (shop_id, name, main) select s.id, 'Shop', true from public.biz_shops s;

-- Only the other places have rows here. The shop holds the rest: the stock less these.
create table public.biz_warehouse_stock (
  shop_id uuid not null references public.biz_shops (id),
  warehouse_id uuid not null,
  product_id uuid not null,
  qty numeric(14, 3) not null check (qty >= 0),
  primary key (shop_id, warehouse_id, product_id),
  foreign key (shop_id, warehouse_id) references public.biz_warehouses (shop_id, id),
  foreign key (shop_id, product_id) references public.biz_products (shop_id, id)
);
create index biz_warehouse_stock_product_idx on public.biz_warehouse_stock (shop_id, product_id) where qty > 0;

create table public.biz_warehouse_moves (
  id uuid primary key default gen_random_uuid(),
  seq bigint generated always as identity,
  shop_id uuid not null references public.biz_shops (id),
  product_id uuid not null,
  from_id uuid not null,
  to_id uuid not null,
  qty numeric(14, 3) not null check (qty > 0),
  actor_id uuid not null,
  draft_id uuid not null,
  created_at timestamptz not null default clock_timestamp(),
  check (from_id <> to_id),
  foreign key (shop_id, product_id) references public.biz_products (shop_id, id),
  foreign key (shop_id, from_id) references public.biz_warehouses (shop_id, id),
  foreign key (shop_id, to_id) references public.biz_warehouses (shop_id, id),
  foreign key (shop_id, actor_id) references public.biz_members (shop_id, user_id),
  foreign key (shop_id, draft_id) references public.biz_drafts (shop_id, id)
);
create index biz_warehouse_moves_seq_idx on public.biz_warehouse_moves (shop_id, seq desc);

create table public.biz_employees (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.biz_shops (id),
  name text not null check (name = btrim(name) and char_length(name) between 1 and 80),
  phone text null check (char_length(phone) between 1 and 30),
  job text null check (char_length(job) between 1 and 60),
  -- for one month
  salary numeric(14, 2) not null check (salary > 0),
  started_on date not null,
  -- the last day of work; empty while the person works here
  left_on date null,
  rev integer not null default 1,
  created_at timestamptz not null default now(),
  unique (shop_id, id),
  check (left_on is null or left_on >= started_on)
);

create table public.biz_attendance (
  shop_id uuid not null references public.biz_shops (id),
  employee_id uuid not null,
  day date not null,
  state text not null check (state in ('present', 'absent', 'half', 'leave')),
  actor_id uuid not null,
  draft_id uuid not null,
  entered_at timestamptz not null default clock_timestamp(),
  primary key (shop_id, employee_id, day),
  foreign key (shop_id, employee_id) references public.biz_employees (shop_id, id),
  foreign key (shop_id, actor_id) references public.biz_members (shop_id, user_id),
  foreign key (shop_id, draft_id) references public.biz_drafts (shop_id, id)
);

-- Money before the salary. The expense holds the account and the money.
create table public.biz_advances (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.biz_shops (id),
  employee_id uuid not null,
  amount numeric(14, 2) not null check (amount > 0),
  day date not null,
  expense_id uuid not null,
  created_at timestamptz not null default clock_timestamp(),
  cancelled_at timestamptz null,
  unique (shop_id, expense_id),
  foreign key (shop_id, employee_id) references public.biz_employees (shop_id, id),
  foreign key (shop_id, expense_id) references public.biz_expenses (shop_id, id)
);
create index biz_advances_employee_idx on public.biz_advances (shop_id, employee_id);

create table public.biz_salaries (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.biz_shops (id),
  employee_id uuid not null,
  -- the first day of the month
  month date not null check (extract(day from month) = 1),
  -- as it was in that moment
  salary numeric(14, 2) not null check (salary > 0),
  days integer not null,
  -- days before the first and after the last day of work
  days_not_here integer not null check (days_not_here >= 0),
  -- a half day counts 0.5
  days_absent numeric(4, 1) not null check (days_absent >= 0),
  off_not_here numeric(14, 2) not null check (off_not_here >= 0),
  off_absent numeric(14, 2) not null check (off_absent >= 0),
  bonus numeric(14, 2) not null default 0 check (bonus >= 0),
  advance numeric(14, 2) not null default 0 check (advance >= 0),
  paid numeric(14, 2) not null check (paid >= 0),
  day date not null,
  -- empty when the advances took all of it
  expense_id uuid null,
  actor_id uuid not null,
  draft_id uuid not null,
  created_at timestamptz not null default clock_timestamp(),
  cancelled_at timestamptz null,
  cancel_reason text null check (char_length(cancel_reason) <= 200),
  unique (shop_id, id),
  unique (shop_id, expense_id),
  check (paid = salary - off_not_here - off_absent + bonus - advance),
  check ((paid = 0) = (expense_id is null)),
  foreign key (shop_id, employee_id) references public.biz_employees (shop_id, id),
  foreign key (shop_id, expense_id) references public.biz_expenses (shop_id, id),
  foreign key (shop_id, actor_id) references public.biz_members (shop_id, user_id),
  foreign key (shop_id, draft_id) references public.biz_drafts (shop_id, id)
);
create unique index biz_salaries_month_idx on public.biz_salaries (shop_id, employee_id, month) where cancelled_at is null;

create table public.biz_tax_settings (
  shop_id uuid primary key references public.biz_shops (id),
  -- percent that is inside the prices; empty: no GST on sales
  rate numeric(5, 2) null check (rate > 0 and rate <= 100),
  -- the number of the tax office, for the bills
  tax_no text null check (char_length(tax_no) between 1 and 40),
  rev integer not null default 1
);

-- Each sale keeps the rate of its day and the GST inside its total. Older sales have no rate.
alter table public.biz_sales add column tax_rate numeric(5, 2) null check (tax_rate > 0),
  add column tax numeric(14, 2) not null default 0 check (tax >= 0);

create function public.biz_sale_tax()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.kind = 'return' then
    -- goods go back with the tax they were sold with
    select s.tax_rate into new.tax_rate from public.biz_sales s where s.shop_id = new.shop_id and s.id = new.sale_id;
  else
    select t.rate into new.tax_rate from public.biz_tax_settings t join public.biz_shops s on s.id = t.shop_id
      where t.shop_id = new.shop_id and s.sections ? 'tax';
  end if;
  new.tax := coalesce(round(new.total * new.tax_rate / (100 + new.tax_rate), 2), 0);
  return new;
end $$;
create trigger biz_sales_tax before insert on public.biz_sales
  for each row execute function public.biz_sale_tax();

-- No policies on purpose: only the backend (service role) uses these tables.
do $$
declare
  t text;
begin
  foreach t in array array['biz_warehouses', 'biz_warehouse_stock', 'biz_warehouse_moves', 'biz_employees', 'biz_attendance',
    'biz_advances', 'biz_salaries', 'biz_tax_settings'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated, service_role', t);
    execute format('grant select, insert on public.%I to service_role', t);
  end loop;
end $$;
-- transfers are only ever added
grant update on public.biz_warehouses, public.biz_warehouse_stock, public.biz_employees, public.biz_attendance,
  public.biz_advances, public.biz_salaries, public.biz_tax_settings to service_role;

alter table public.biz_drafts drop constraint biz_drafts_kind_check;
alter table public.biz_drafts add constraint biz_drafts_kind_check check (kind in
  ('product', 'prices', 'adjust', 'count', 'archive', 'import', 'customer', 'sale', 'sale_return', 'sale_cancel', 'customer_payment',
   'supplier', 'purchase', 'purchase_return', 'purchase_cancel', 'supplier_payment',
   'expense', 'expense_cancel', 'money_move', 'owner_money', 'day_closing',
   'order', 'order_status', 'quotation', 'rate_list', 'area',
   'warehouse', 'transfer', 'employee', 'attendance', 'staff_advance', 'salary', 'salary_cancel', 'gst'));

create or replace function public.biz_kind_roles(p_kind text)
returns text[] language sql immutable set search_path = '' as $$
  select case
    when p_kind in ('product', 'prices', 'adjust', 'count', 'archive', 'import', 'sale_return', 'sale_cancel', 'purchase_cancel',
      'expense_cancel', 'owner_money', 'order_status', 'rate_list', 'area', 'warehouse', 'transfer', 'employee', 'salary_cancel', 'gst')
      then array['owner', 'manager']
    when p_kind in ('sale', 'customer', 'order', 'quotation') then array['owner', 'manager', 'salesman']
    when p_kind in ('customer_payment', 'supplier', 'purchase', 'purchase_return', 'supplier_payment', 'expense', 'money_move', 'day_closing',
      'attendance', 'staff_advance', 'salary')
      then array['owner', 'manager', 'accounts']
    else array[]::text[] end
$$;

-- ------------------------------------------------------------------ places of goods

-- What lies in one place; for the shop itself it can be below zero.
create function public.biz_place_qty(p_shop uuid, p_user uuid, p_place uuid, p_product uuid)
returns numeric language plpgsql stable set search_path = '' as $$
begin
  if coalesce(public.biz_role(p_shop, p_user), '') not in ('owner', 'manager', 'salesman') then
    perform public.biz_stop('not_allowed');
  end if;
  return case when (select w.main from public.biz_warehouses w where w.shop_id = p_shop and w.id = p_place)
    then (select p.stock from public.biz_products p where p.shop_id = p_shop and p.id = p_product)
      - coalesce((select sum(s.qty) from public.biz_warehouse_stock s where s.shop_id = p_shop and s.product_id = p_product), 0)
    else coalesce((select s.qty from public.biz_warehouse_stock s where s.shop_id = p_shop and s.warehouse_id = p_place and s.product_id = p_product), 0) end;
end $$;

create function public.biz_place_list(p_shop uuid, p_user uuid)
returns jsonb language plpgsql stable set search_path = '' as $$
begin
  if coalesce(public.biz_role(p_shop, p_user), '') not in ('owner', 'manager', 'salesman') then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  return jsonb_build_object('rows', (
    select jsonb_agg(jsonb_build_object('id', w.id, 'name', w.name, 'main', w.main,
      -- how many products have goods there
      'products', case when w.main then
          (select count(*) from public.biz_products p where p.shop_id = p_shop and p.archived_at is null
            and p.stock > coalesce((select sum(s.qty) from public.biz_warehouse_stock s where s.shop_id = p_shop and s.product_id = p.id), 0))
        else (select count(*) from public.biz_warehouse_stock s join public.biz_products p on p.shop_id = s.shop_id and p.id = s.product_id
          where s.shop_id = p_shop and s.warehouse_id = w.id and s.qty > 0 and p.archived_at is null) end)
      order by w.main desc, lower(w.name))
    from public.biz_warehouses w where w.shop_id = p_shop and w.archived_at is null));
end $$;

-- The goods of one place, with their whole stock beside it.
create function public.biz_place_stock(p_shop uuid, p_user uuid, p_place uuid, p_query text, p_limit integer, p_offset integer)
returns jsonb language plpgsql stable set search_path = '' as $$
declare
  v_place public.biz_warehouses;
  v_key text := public.biz_fold(coalesce(p_query, ''));
begin
  if coalesce(public.biz_role(p_shop, p_user), '') not in ('owner', 'manager', 'salesman') then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  select * into v_place from public.biz_warehouses where shop_id = p_shop and id = p_place and archived_at is null;
  if not found then
    return jsonb_build_object('error', 'not_found');
  end if;
  return (
    with away as (
      select s.product_id, sum(s.qty) as qty, coalesce(sum(s.qty) filter (where s.warehouse_id = p_place), 0) as here
      from public.biz_warehouse_stock s where s.shop_id = p_shop group by 1
    ), found as (
      select p.id, p.name, p.base_unit, p.stock, case when v_place.main then p.stock - coalesce(a.qty, 0) else coalesce(a.here, 0) end as qty
      from public.biz_products p left join away a on a.product_id = p.id
      where p.shop_id = p_shop and p.archived_at is null and (v_key = '' or strpos(p.name_key, v_key) > 0)
    ), wanted as (select * from found where qty <> 0)
    select jsonb_build_object('id', v_place.id, 'name', v_place.name, 'main', v_place.main, 'total', (select count(*) from wanted),
      'rows', (select coalesce(jsonb_agg(jsonb_build_object('product_id', w.id, 'name', w.name, 'base_unit', w.base_unit, 'qty', w.qty, 'stock', w.stock)
          order by lower(w.name)), '[]'::jsonb)
        from (select * from wanted order by lower(name) limit least(greatest(p_limit, 1), 200) offset greatest(p_offset, 0)) w)));
end $$;

-- Where these products are: {"<product>": [{"id", "name", "main", "qty"}]}. The shop itself is always in the list.
create function public.biz_product_places(p_shop uuid, p_user uuid, p_ids uuid[])
returns jsonb language plpgsql stable set search_path = '' as $$
begin
  if coalesce(public.biz_role(p_shop, p_user), '') not in ('owner', 'manager', 'salesman') then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  return (
    select coalesce(jsonb_object_agg(p.id, (
      select jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name, 'main', x.main, 'qty', x.qty) order by x.main desc, lower(x.name))
      from (select w.id, w.name, w.main, public.biz_place_qty(p_shop, p_user, w.id, p.id) as qty
        from public.biz_warehouses w where w.shop_id = p_shop and w.archived_at is null) x
      where x.main or x.qty <> 0)), '{}'::jsonb)
    from public.biz_products p where p.shop_id = p_shop and p.id = any (p_ids) and p.archived_at is null);
end $$;

create function public.biz_place_moves(p_shop uuid, p_user uuid, p_limit integer, p_offset integer)
returns jsonb language plpgsql stable set search_path = '' as $$
begin
  if coalesce(public.biz_role(p_shop, p_user), '') not in ('owner', 'manager') then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  return jsonb_build_object('total', (select count(*) from public.biz_warehouse_moves where shop_id = p_shop),
    'rows', (select coalesce(jsonb_agg(jsonb_build_object('at', x.created_at, 'name', p.name, 'qty', x.qty, 'unit', p.base_unit,
        'from', f.name, 'to', t.name, 'by', m.name) order by x.seq desc), '[]'::jsonb)
      from (select * from public.biz_warehouse_moves where shop_id = p_shop order by seq desc
        limit least(greatest(p_limit, 1), 200) offset greatest(p_offset, 0)) x
      join public.biz_products p on p.shop_id = p_shop and p.id = x.product_id
      join public.biz_warehouses f on f.shop_id = p_shop and f.id = x.from_id
      join public.biz_warehouses t on t.shop_id = p_shop and t.id = x.to_id
      join public.biz_members m on m.shop_id = p_shop and m.user_id = x.actor_id));
end $$;

create function public.biz_save_warehouse(p_shop uuid, p_user uuid, p_draft uuid, p_data jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_id uuid := (p_data ->> 'id')::uuid;
  v_gone boolean := coalesce((p_data ->> 'gone')::boolean, false);
  v_old public.biz_warehouses;
begin
  if not public.biz_allowed(p_shop, p_user, array['owner', 'manager']) then
    perform public.biz_stop('not_allowed');
  end if;
  perform 1 from public.biz_shops where id = p_shop for no key update;
  if v_id is null then
    insert into public.biz_warehouses (shop_id, name) values (p_shop, p_data ->> 'name');
  else
    select * into v_old from public.biz_warehouses where shop_id = p_shop and id = v_id and archived_at is null for update;
    if not found or (v_gone and v_old.main) then
      perform public.biz_stop('not_found');
    end if;
    -- goods cannot disappear with their place
    if v_gone and exists (select 1 from public.biz_warehouse_stock s join public.biz_products p on p.shop_id = s.shop_id and p.id = s.product_id
      where s.shop_id = p_shop and s.warehouse_id = v_id and s.qty > 0 and p.archived_at is null) then
      perform public.biz_stop('changed');
    end if;
    update public.biz_warehouses set name = p_data ->> 'name', archived_at = case when v_gone then now() end where id = v_id;
  end if;
  insert into public.biz_changes (shop_id, actor_id, action, details)
    values (p_shop, p_user, case when v_gone then 'warehouse.removed' when v_id is null then 'warehouse.created' else 'warehouse.renamed' end,
      jsonb_build_object('name', p_data ->> 'name', 'from', v_old.name, 'draft_id', p_draft));
  return jsonb_build_object('name', p_data ->> 'name', 'new', v_id is null, 'gone', v_gone);
end $$;

create function public.biz_save_transfer(p_shop uuid, p_user uuid, p_draft uuid, p_data jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_product public.biz_products;
  v_from public.biz_warehouses;
  v_to public.biz_warehouses;
  v_qty numeric := (p_data ->> 'qty')::numeric;
begin
  if not public.biz_allowed(p_shop, p_user, array['owner', 'manager']) then
    perform public.biz_stop('not_allowed');
  end if;
  -- the lock on the product keeps two transfers and a sale of it apart
  select * into v_product from public.biz_products
    where shop_id = p_shop and id = (p_data ->> 'id')::uuid and archived_at is null for update;
  if not found then
    perform public.biz_stop('not_found');
  end if;
  select * into v_from from public.biz_warehouses where shop_id = p_shop and id = (p_data ->> 'from_id')::uuid and archived_at is null for share;
  select * into v_to from public.biz_warehouses where shop_id = p_shop and id = (p_data ->> 'to_id')::uuid and archived_at is null for share;
  if v_from.id is null or v_to.id is null then
    perform public.biz_stop('not_found');
  end if;
  if public.biz_place_qty(p_shop, p_user, v_from.id, v_product.id) is distinct from (p_data ->> 'from_qty')::numeric
    or public.biz_place_qty(p_shop, p_user, v_to.id, v_product.id) is distinct from (p_data ->> 'to_qty')::numeric then
    perform public.biz_stop('changed');
  end if;
  if v_qty > (p_data ->> 'from_qty')::numeric then
    perform public.biz_stop('too_little');
  end if;
  if not v_from.main then
    update public.biz_warehouse_stock set qty = qty - v_qty where shop_id = p_shop and warehouse_id = v_from.id and product_id = v_product.id;
  end if;
  if not v_to.main then
    insert into public.biz_warehouse_stock as s (shop_id, warehouse_id, product_id, qty) values (p_shop, v_to.id, v_product.id, v_qty)
      on conflict (shop_id, warehouse_id, product_id) do update set qty = s.qty + excluded.qty;
  end if;
  insert into public.biz_warehouse_moves (shop_id, product_id, from_id, to_id, qty, actor_id, draft_id)
    values (p_shop, v_product.id, v_from.id, v_to.id, v_qty, p_user, p_draft);
  insert into public.biz_changes (shop_id, actor_id, action, details)
    values (p_shop, p_user, 'stock.transferred', jsonb_build_object('name', v_product.name, 'qty', v_qty, 'unit', v_product.base_unit,
      'from', v_from.name, 'to', v_to.name, 'draft_id', p_draft));
  return jsonb_build_object('product_id', v_product.id, 'name', v_product.name, 'count', v_qty, 'unit', v_product.base_unit, 'to', v_to.name);
end $$;

-- ------------------------------------------------------------------ expiry

-- Goods on the shelf whose supplier bill gave a date, up to p_days from today. Bill and price only for roles that see them.
create function public.biz_expiry_list(p_shop uuid, p_user uuid, p_today date, p_days integer, p_category text, p_limit integer, p_offset integer)
returns jsonb language plpgsql stable set search_path = '' as $$
declare
  v_role text := public.biz_role(p_shop, p_user);
begin
  if coalesce(v_role, '') not in ('owner', 'manager', 'salesman') then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  return (
    with found as (
      select p.id, p.name, p.base_unit, i.expiry, u.no, u.person_id, sum(l.remaining) as qty, sum(l.remaining * l.cost) as value
      from public.biz_stock_lots l
      join public.biz_purchase_items i on i.shop_id = l.shop_id and i.id = l.purchase_item_id
      join public.biz_purchases u on u.shop_id = i.shop_id and u.id = i.purchase_id
      join public.biz_products p on p.shop_id = l.shop_id and p.id = l.product_id
      left join public.biz_categories c on c.shop_id = p.shop_id and c.id = p.category_id
      where l.shop_id = p_shop and l.remaining > 0 and i.expiry is not null and i.expiry <= p_today + p_days and p.archived_at is null
        and (p_category is null or lower(c.name) = lower(btrim(p_category)))
      group by p.id, p.name, p.base_unit, i.expiry, u.no, u.person_id
    )
    select jsonb_build_object('total', (select count(*) from found), 'expired', (select count(*) from found where expiry < p_today),
      'rows', (select coalesce(jsonb_agg(jsonb_build_object('product_id', x.id, 'name', x.name, 'base_unit', x.base_unit, 'qty', x.qty,
            'expiry', x.expiry, 'days_left', x.expiry - p_today)
          || case when v_role = 'salesman' then '{}'::jsonb else jsonb_build_object('value', round(x.value, 2), 'purchase_no', x.no,
            'supplier', (select s.name from public.biz_people s where s.shop_id = p_shop and s.id = x.person_id)) end
          order by x.expiry, lower(x.name), x.no), '[]'::jsonb)
        from (select * from found order by expiry, lower(name), no limit least(greatest(p_limit, 1), 200) offset greatest(p_offset, 0)) x)));
end $$;

-- As in step 2; expired goods are the ones with the nearest date, not the oldest ones.
create or replace function public.biz_stock_out(
  p_shop uuid, p_user uuid, p_draft uuid, p_product uuid, p_qty numeric, p_reason text, p_note text
) returns numeric language plpgsql set search_path = '' as $$
declare
  v_stock numeric;
  v_left numeric := p_qty;
  v_value numeric := 0;
  v_take numeric;
  v_lot public.biz_stock_lots;
begin
  if not public.biz_allowed(p_shop, p_user, array['owner', 'manager']) then
    perform public.biz_stop('not_allowed');
  end if;
  update public.biz_products set stock = stock - p_qty
    where shop_id = p_shop and id = p_product returning stock into v_stock;
  if not found then
    perform public.biz_stop('not_found');
  end if;
  if v_stock < 0 then
    perform public.biz_stop('too_little');
  end if;
  for v_lot in select l.* from public.biz_stock_lots l
    where l.shop_id = p_shop and l.product_id = p_product and l.remaining > 0
    order by case when p_reason = 'expired' then
      (select i.expiry from public.biz_purchase_items i where i.shop_id = p_shop and i.id = l.purchase_item_id) end nulls last, l.seq
    for update of l
  loop
    exit when v_left <= 0;
    v_take := least(v_left, v_lot.remaining);
    update public.biz_stock_lots set remaining = remaining - v_take where id = v_lot.id;
    v_value := v_value + v_take * v_lot.cost; -- stays empty when a price is not known
    v_left := v_left - v_take;
  end loop;
  insert into public.biz_stock_moves (shop_id, product_id, change, stock_after, reason, value, note, actor_id, draft_id)
    values (p_shop, p_product, -p_qty, v_stock, p_reason, round(v_value, 2), p_note, p_user, p_draft);
  return v_stock;
end $$;

-- ------------------------------------------------------------------ staff

-- Advances that no salary has taken off yet.
create function public.biz_advance_open(p_shop uuid, p_user uuid, p_employee uuid)
returns numeric language plpgsql stable set search_path = '' as $$
begin
  if coalesce(public.biz_role(p_shop, p_user), '') not in ('owner', 'manager', 'accounts') then
    perform public.biz_stop('not_allowed');
  end if;
  return coalesce((select sum(a.amount) from public.biz_advances a where a.shop_id = p_shop and a.employee_id = p_employee and a.cancelled_at is null), 0)
    - coalesce((select sum(s.advance) from public.biz_salaries s where s.shop_id = p_shop and s.employee_id = p_employee and s.cancelled_at is null), 0);
end $$;

-- The people with their attendance in some days. A day up to today without an entry is named in "missing".
create function public.biz_staff_list(p_shop uuid, p_user uuid, p_employee uuid, p_from date, p_to date, p_today date)
returns jsonb language plpgsql stable set search_path = '' as $$
begin
  if coalesce(public.biz_role(p_shop, p_user), '') not in ('owner', 'manager', 'accounts') then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  return jsonb_build_object('rows', (
    select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'name', e.name, 'phone', e.phone, 'job', e.job, 'salary', e.salary,
        'started_on', e.started_on, 'left_on', e.left_on, 'rev', e.rev, 'advance_open', public.biz_advance_open(p_shop, p_user, e.id),
        'days', a.days, 'present', a.present, 'absent', a.absent, 'half', a.half, 'leave', a.leave, 'missing', m.days,
        'salaries', (select coalesce(jsonb_agg(jsonb_build_object('month', to_char(s.month, 'YYYY-MM'), 'paid', s.paid) order by s.month), '[]'::jsonb)
          from public.biz_salaries s where s.shop_id = p_shop and s.employee_id = e.id and s.cancelled_at is null
            and s.month between date_trunc('month', p_from)::date and p_to)) order by e.left_on is not null, lower(e.name), e.id), '[]'::jsonb)
    from public.biz_employees e
    cross join lateral (
      select coalesce(jsonb_object_agg(t.day, t.state), '{}'::jsonb) as days, count(*) filter (where t.state = 'present') as present,
        count(*) filter (where t.state = 'absent') as absent, count(*) filter (where t.state = 'half') as half, count(*) filter (where t.state = 'leave') as leave
      from public.biz_attendance t where t.shop_id = p_shop and t.employee_id = e.id and t.day between p_from and p_to) a
    cross join lateral (
      select coalesce(jsonb_agg(d.day::date order by d.day), '[]'::jsonb) as days
      from generate_series(greatest(p_from, e.started_on)::timestamp, least(p_to, p_today, coalesce(e.left_on, p_today))::timestamp, interval '1 day') d(day)
      where not exists (select 1 from public.biz_attendance t where t.shop_id = p_shop and t.employee_id = e.id and t.day = d.day::date)) m
    where e.shop_id = p_shop and (p_employee is null or e.id = p_employee)));
end $$;

create function public.biz_save_employee(p_shop uuid, p_user uuid, p_draft uuid, p_data jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_id uuid := (p_data ->> 'id')::uuid;
  v_new boolean := v_id is null;
  v_old public.biz_employees;
  v_left date := (p_data ->> 'left_on')::date;
begin
  if not public.biz_allowed(p_shop, p_user, array['owner', 'manager']) then
    perform public.biz_stop('not_allowed');
  end if;
  if v_new then
    insert into public.biz_employees (shop_id, name, phone, job, salary, started_on, left_on)
      values (p_shop, p_data ->> 'name', p_data ->> 'phone', p_data ->> 'job', (p_data ->> 'salary')::numeric, (p_data ->> 'started_on')::date, v_left)
      returning id into v_id;
  else
    select * into v_old from public.biz_employees where shop_id = p_shop and id = v_id for update;
    if not found then
      perform public.biz_stop('not_found');
    end if;
    if v_old.rev <> (p_data ->> 'rev')::integer then
      perform public.biz_stop('changed');
    end if;
    update public.biz_employees set name = p_data ->> 'name', phone = p_data ->> 'phone', job = p_data ->> 'job',
      salary = (p_data ->> 'salary')::numeric, started_on = (p_data ->> 'started_on')::date, left_on = v_left, rev = rev + 1 where id = v_id;
  end if;
  insert into public.biz_changes (shop_id, actor_id, action, details)
    values (p_shop, p_user, case when v_new then 'employee.created' when v_old.left_on is null and v_left is not null then 'employee.left' else 'employee.updated' end,
      jsonb_build_object('name', p_data ->> 'name', 'draft_id', p_draft)
        -- salaries are seen by everybody who reads this record: owner and manager
        || case when not v_new and v_old.salary <> (p_data ->> 'salary')::numeric
          then jsonb_build_object('from', v_old.salary, 'to', (p_data ->> 'salary')::numeric) else '{}'::jsonb end);
  return jsonb_build_object('name', p_data ->> 'name', 'new', v_new, 'gone', v_left is not null);
end $$;

create function public.biz_save_attendance(p_shop uuid, p_user uuid, p_draft uuid, p_data jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_day date := (p_data ->> 'date')::date;
  v_item jsonb;
  v_who public.biz_employees;
  v_was text;
  v_count integer := 0;
begin
  if not public.biz_allowed(p_shop, p_user, array['owner', 'manager', 'accounts']) then
    perform public.biz_stop('not_allowed');
  end if;
  -- one day for the zones
  if v_day > current_date + 1 then
    perform public.biz_stop('not_found');
  end if;
  for v_item in select i from jsonb_array_elements(p_data -> 'items') i order by i ->> 'id' loop
    select * into v_who from public.biz_employees where shop_id = p_shop and id = (v_item ->> 'id')::uuid for update;
    if not found or v_day < v_who.started_on or v_day > coalesce(v_who.left_on, v_day) then
      perform public.biz_stop('not_found');
    end if;
    select t.state into v_was from public.biz_attendance t where t.shop_id = p_shop and t.employee_id = v_who.id and t.day = v_day;
    if v_was is distinct from (v_item ->> 'was') then
      perform public.biz_stop('changed');
    end if;
    insert into public.biz_attendance (shop_id, employee_id, day, state, actor_id, draft_id)
      values (p_shop, v_who.id, v_day, v_item ->> 'state', p_user, p_draft)
      on conflict (shop_id, employee_id, day) do update
        set state = excluded.state, actor_id = excluded.actor_id, draft_id = excluded.draft_id, entered_at = clock_timestamp();
    v_count := v_count + 1;
  end loop;
  insert into public.biz_changes (shop_id, actor_id, action, details)
    values (p_shop, p_user, 'attendance.saved', jsonb_build_object('day', v_day, 'count', v_count, 'name', v_who.name, 'draft_id', p_draft,
      -- days that were entered before and are different now
      'corrected', (select count(*) from jsonb_array_elements(p_data -> 'items') i where i ->> 'was' is not null and i ->> 'was' <> i ->> 'state')));
  return jsonb_build_object('count', v_count, 'name', v_who.name, 'day', v_day);
end $$;

-- ------------------------------------------------------------------ salary

-- One person and one month: what was earned, before bonus and advances. The rounding stays in the absent days.
create function public.biz_salary_sheet(p_shop uuid, p_user uuid, p_employee uuid, p_month date, p_today date)
returns jsonb language plpgsql stable set search_path = '' as $$
declare
  v_who public.biz_employees;
  v_first date := date_trunc('month', p_month)::date;
  v_last date := (date_trunc('month', p_month) + interval '1 month - 1 day')::date;
  v_days integer;
  v_from date;
  v_to date;
  v_away integer;
  v_absent numeric;
  v_earned numeric;
  v_off_away numeric;
  v_paid public.biz_salaries;
begin
  if coalesce(public.biz_role(p_shop, p_user), '') not in ('owner', 'manager', 'accounts') then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  select * into v_who from public.biz_employees where shop_id = p_shop and id = p_employee;
  if not found then
    return jsonb_build_object('error', 'not_found');
  end if;
  v_days := v_last - v_first + 1;
  v_from := greatest(v_first, v_who.started_on);
  v_to := least(v_last, coalesce(v_who.left_on, v_last));
  v_away := v_days - greatest(v_to - v_from + 1, 0);
  select coalesce(sum(case t.state when 'absent' then 1 when 'half' then 0.5 else 0 end), 0) into v_absent
    from public.biz_attendance t where t.shop_id = p_shop and t.employee_id = p_employee and t.day between v_from and v_to;
  v_off_away := round(v_who.salary * v_away / v_days, 2);
  v_earned := round(v_who.salary * (v_days - v_away - v_absent) / v_days, 2);
  select * into v_paid from public.biz_salaries where shop_id = p_shop and employee_id = p_employee and month = v_first and cancelled_at is null;
  return jsonb_build_object('employee_id', v_who.id, 'name', v_who.name, 'job', v_who.job, 'month', to_char(v_first, 'YYYY-MM'),
    'salary', v_who.salary, 'days', v_days, 'days_not_here', v_away, 'days_absent', v_absent, 'off_not_here', v_off_away,
    'off_absent', v_who.salary - v_off_away - v_earned, 'earned', v_earned, 'advance_open', public.biz_advance_open(p_shop, p_user, p_employee),
    'entries', (select count(*) from public.biz_attendance t where t.shop_id = p_shop and t.employee_id = p_employee and t.day between v_from and v_to),
    'missing', (select coalesce(jsonb_agg(d.day::date order by d.day), '[]'::jsonb)
      from generate_series(v_from::timestamp, least(v_to, p_today)::timestamp, interval '1 day') d(day)
      where not exists (select 1 from public.biz_attendance t where t.shop_id = p_shop and t.employee_id = p_employee and t.day = d.day::date)),
    'paid', case when v_paid.id is null then null else jsonb_build_object('id', v_paid.id, 'salary', v_paid.salary, 'days_not_here', v_paid.days_not_here,
      'days_absent', v_paid.days_absent, 'off_not_here', v_paid.off_not_here, 'off_absent', v_paid.off_absent, 'bonus', v_paid.bonus, 'advance', v_paid.advance,
      'paid', v_paid.paid, 'day', v_paid.day, 'method', x.method, 'expense_no', x.no,
      'by', (select m.name from public.biz_members m where m.shop_id = p_shop and m.user_id = v_paid.actor_id)) end)
  from (select 1) one left join lateral (
    select a.method, e.no from public.biz_expenses e join public.biz_money_accounts a on a.shop_id = e.shop_id and a.id = e.account_id
    where e.shop_id = p_shop and e.id = v_paid.expense_id) x on true;
end $$;

-- Everybody who worked in this month.
create function public.biz_salary_list(p_shop uuid, p_user uuid, p_month date, p_today date)
returns jsonb language plpgsql stable set search_path = '' as $$
declare
  v_first date := date_trunc('month', p_month)::date;
begin
  if coalesce(public.biz_role(p_shop, p_user), '') not in ('owner', 'manager', 'accounts') then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  return jsonb_build_object('month', to_char(v_first, 'YYYY-MM'), 'rows', (
    select coalesce(jsonb_agg(public.biz_salary_sheet(p_shop, p_user, e.id, v_first, p_today) order by lower(e.name), e.id), '[]'::jsonb)
    from public.biz_employees e where e.shop_id = p_shop and e.started_on < v_first + interval '1 month' and coalesce(e.left_on, v_first) >= v_first));
end $$;

-- Salary and advance are expenses, so the cash book, the balances and the profit hold them.
create function public.biz_staff_expense(p_shop uuid, p_user uuid, p_draft uuid, p_category text, p_amount numeric, p_data jsonb, p_note text)
returns public.biz_expenses language plpgsql set search_path = '' as $$
declare
  v_account public.biz_money_accounts;
  v_row public.biz_expenses;
begin
  if not public.biz_allowed(p_shop, p_user, array['owner', 'manager', 'accounts']) then
    perform public.biz_stop('not_allowed');
  end if;
  select * into v_account from public.biz_money_accounts where shop_id = p_shop and id = (p_data ->> 'account_id')::uuid;
  if not found then
    perform public.biz_stop('not_found');
  end if;
  if public.biz_money_at(p_shop, p_user, v_account.id, 'infinity') is distinct from (p_data ->> 'balance')::numeric then
    perform public.biz_stop('changed');
  end if;
  insert into public.biz_expenses (shop_id, no, category, amount, account_id, day, note, actor_id, draft_id)
    select p_shop, coalesce(max(e.no), 0) + 1, p_category, p_amount, v_account.id, (p_data ->> 'date')::date, p_note, p_user, p_draft
    from public.biz_expenses e where e.shop_id = p_shop
    returning * into v_row;
  return v_row;
end $$;

create function public.biz_save_staff_advance(p_shop uuid, p_user uuid, p_draft uuid, p_data jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_who public.biz_employees;
  v_amount numeric := (p_data ->> 'amount')::numeric;
  v_expense public.biz_expenses;
begin
  if not public.biz_allowed(p_shop, p_user, array['owner', 'manager', 'accounts']) then
    perform public.biz_stop('not_allowed');
  end if;
  perform 1 from public.biz_shops where id = p_shop for no key update;
  select * into v_who from public.biz_employees where shop_id = p_shop and id = (p_data ->> 'employee_id')::uuid for update;
  if not found then
    perform public.biz_stop('not_found');
  end if;
  if public.biz_advance_open(p_shop, p_user, v_who.id) <> (p_data ->> 'open')::numeric then
    perform public.biz_stop('changed');
  end if;
  v_expense := public.biz_staff_expense(p_shop, p_user, p_draft, 'Salary advance', v_amount, p_data,
    left(v_who.name || coalesce(': ' || (p_data ->> 'note'), ''), 300));
  insert into public.biz_advances (shop_id, employee_id, amount, day, expense_id)
    values (p_shop, v_who.id, v_amount, v_expense.day, v_expense.id);
  insert into public.biz_changes (shop_id, actor_id, action, details)
    values (p_shop, p_user, 'advance.given', jsonb_build_object('name', v_who.name, 'total', v_amount, 'expense_no', v_expense.no, 'draft_id', p_draft));
  return jsonb_build_object('name', v_who.name, 'total', v_amount, 'expense_no', v_expense.no);
end $$;

create function public.biz_save_salary(p_shop uuid, p_user uuid, p_draft uuid, p_data jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_who public.biz_employees;
  v_month date := (p_data ->> 'month')::date;
  v_sheet jsonb;
  v_bonus numeric := (p_data ->> 'bonus')::numeric;
  v_advance numeric;
  v_paid numeric;
  v_expense public.biz_expenses;
begin
  if not public.biz_allowed(p_shop, p_user, array['owner', 'manager', 'accounts']) then
    perform public.biz_stop('not_allowed');
  end if;
  -- one salary, one expense number and one balance after the other
  perform 1 from public.biz_shops where id = p_shop for no key update;
  select * into v_who from public.biz_employees where shop_id = p_shop and id = (p_data ->> 'employee_id')::uuid for update;
  if not found or v_month > current_date + 1 then
    perform public.biz_stop('not_found');
  end if;
  v_sheet := public.biz_salary_sheet(p_shop, p_user, v_who.id, v_month, current_date);
  v_advance := least((v_sheet ->> 'advance_open')::numeric, (v_sheet ->> 'earned')::numeric + v_bonus);
  v_paid := (v_sheet ->> 'earned')::numeric + v_bonus - v_advance;
  -- the card showed exactly these figures
  if v_sheet -> 'paid' <> 'null'::jsonb or v_who.salary <> (p_data ->> 'salary')::numeric
    or (v_sheet ->> 'off_not_here')::numeric <> (p_data ->> 'off_not_here')::numeric or (v_sheet ->> 'off_absent')::numeric <> (p_data ->> 'off_absent')::numeric
    or v_advance <> (p_data ->> 'advance')::numeric or v_paid <> (p_data ->> 'paid')::numeric then
    perform public.biz_stop('changed');
  end if;
  if v_paid > 0 then
    v_expense := public.biz_staff_expense(p_shop, p_user, p_draft, 'Salary', v_paid, p_data, v_who.name || ', ' || to_char(v_month, 'FMMonth YYYY'));
  end if;
  insert into public.biz_salaries (shop_id, employee_id, month, salary, days, days_not_here, days_absent, off_not_here, off_absent, bonus, advance, paid,
      day, expense_id, actor_id, draft_id)
    values (p_shop, v_who.id, v_month, v_who.salary, (v_sheet ->> 'days')::integer, (v_sheet ->> 'days_not_here')::integer, (v_sheet ->> 'days_absent')::numeric,
      (v_sheet ->> 'off_not_here')::numeric, (v_sheet ->> 'off_absent')::numeric, v_bonus, v_advance, v_paid,
      (p_data ->> 'date')::date, v_expense.id, p_user, p_draft);
  insert into public.biz_changes (shop_id, actor_id, action, details)
    values (p_shop, p_user, 'salary.paid', jsonb_strip_nulls(jsonb_build_object('name', v_who.name, 'month', to_char(v_month, 'YYYY-MM'), 'total', v_paid,
      'advance', v_advance, 'expense_no', v_expense.no, 'draft_id', p_draft)));
  return jsonb_strip_nulls(jsonb_build_object('name', v_who.name, 'month', to_char(v_month, 'YYYY-MM'), 'total', v_paid, 'expense_no', v_expense.no));
end $$;

-- Takes a salary back, also one of zero. Its expense is cancelled with it; the advances are open again.
create function public.biz_save_salary_cancel(p_shop uuid, p_user uuid, p_draft uuid, p_data jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_old public.biz_salaries;
  v_expense public.biz_expenses;
  v_name text;
begin
  if not public.biz_allowed(p_shop, p_user, array['owner', 'manager']) then
    perform public.biz_stop('not_allowed');
  end if;
  perform 1 from public.biz_shops where id = p_shop for no key update;
  select * into v_old from public.biz_salaries where shop_id = p_shop and employee_id = (p_data ->> 'employee_id')::uuid
    and month = (p_data ->> 'month')::date and cancelled_at is null for update;
  if not found then
    perform public.biz_stop('not_found');
  end if;
  if v_old.expense_id is not null then
    select * into v_expense from public.biz_expenses where shop_id = p_shop and id = v_old.expense_id for update;
    if public.biz_money_at(p_shop, p_user, v_expense.account_id, 'infinity') is distinct from (p_data ->> 'balance')::numeric then
      perform public.biz_stop('changed');
    end if;
    update public.biz_expenses set cancelled_at = clock_timestamp(), cancel_reason = p_data ->> 'reason' where id = v_expense.id;
  end if;
  update public.biz_salaries set cancelled_at = clock_timestamp(), cancel_reason = p_data ->> 'reason' where id = v_old.id;
  select name into v_name from public.biz_employees where shop_id = p_shop and id = v_old.employee_id;
  insert into public.biz_changes (shop_id, actor_id, action, details)
    values (p_shop, p_user, 'salary.cancelled', jsonb_build_object('name', v_name, 'month', to_char(v_old.month, 'YYYY-MM'), 'total', v_old.paid,
      'reason', p_data ->> 'reason', 'draft_id', p_draft));
  return jsonb_build_object('name', v_name, 'month', to_char(v_old.month, 'YYYY-MM'), 'total', v_old.paid);
end $$;

-- As in step 5; "staff" says that this money was a salary or an advance, and of whom.
create or replace function public.biz_expense_json(e public.biz_expenses)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('no', e.no, 'category', e.category, 'amount', e.amount, 'day', e.day, 'note', e.note, 'cancelled', e.cancelled_at is not null,
    'cancel_reason', e.cancel_reason, 'account_id', e.account_id,
    'method', (select a.method from public.biz_money_accounts a where a.shop_id = e.shop_id and a.id = e.account_id),
    'by', (select m.name from public.biz_members m where m.shop_id = e.shop_id and m.user_id = e.actor_id),
    'staff', coalesce(
      (select jsonb_build_object('is', 'salary', 'employee_id', p.id, 'name', p.name, 'month', to_char(s.month, 'YYYY-MM'))
        from public.biz_salaries s join public.biz_employees p on p.shop_id = s.shop_id and p.id = s.employee_id
        where s.shop_id = e.shop_id and s.expense_id = e.id),
      (select jsonb_build_object('is', 'advance', 'employee_id', p.id, 'name', p.name, 'month', null)
        from public.biz_advances a join public.biz_employees p on p.shop_id = a.shop_id and p.id = a.employee_id
        where a.shop_id = e.shop_id and a.expense_id = e.id)))
$$;

-- As in step 5; the salary or the advance goes with its expense. An advance that a salary took off stays.
create or replace function public.biz_save_expense_cancel(p_shop uuid, p_user uuid, p_draft uuid, p_data jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_old public.biz_expenses;
  v_who uuid;
begin
  if not public.biz_allowed(p_shop, p_user, array['owner', 'manager']) then
    perform public.biz_stop('not_allowed');
  end if;
  perform 1 from public.biz_shops where id = p_shop for no key update;
  select * into v_old from public.biz_expenses where shop_id = p_shop and no = (p_data ->> 'expense_no')::integer for update;
  if not found then
    perform public.biz_stop('not_found');
  end if;
  if v_old.cancelled_at is not null
    or public.biz_money_at(p_shop, p_user, v_old.account_id, 'infinity') is distinct from (p_data ->> 'balance')::numeric then
    perform public.biz_stop('changed');
  end if;
  update public.biz_salaries set cancelled_at = clock_timestamp(), cancel_reason = p_data ->> 'reason'
    where shop_id = p_shop and expense_id = v_old.id and cancelled_at is null;
  update public.biz_advances set cancelled_at = clock_timestamp()
    where shop_id = p_shop and expense_id = v_old.id and cancelled_at is null returning employee_id into v_who;
  if v_who is not null and public.biz_advance_open(p_shop, p_user, v_who) < 0 then
    perform public.biz_stop('changed');
  end if;
  update public.biz_expenses set cancelled_at = clock_timestamp(), cancel_reason = p_data ->> 'reason' where id = v_old.id;
  insert into public.biz_changes (shop_id, actor_id, action, details)
    values (p_shop, p_user, 'expense.cancelled',
      jsonb_build_object('no', v_old.no, 'name', v_old.category, 'total', v_old.amount, 'reason', p_data ->> 'reason', 'draft_id', p_draft));
  return jsonb_build_object('expense_no', v_old.no, 'name', v_old.category, 'total', v_old.amount);
end $$;

-- ------------------------------------------------------------------ GST

create function public.biz_tax_get(p_shop uuid, p_user uuid)
returns jsonb language plpgsql stable set search_path = '' as $$
begin
  if coalesce(public.biz_role(p_shop, p_user), '') not in ('owner', 'manager', 'accounts') then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  return coalesce((select jsonb_build_object('rate', t.rate, 'tax_no', t.tax_no, 'rev', t.rev) from public.biz_tax_settings t where t.shop_id = p_shop),
    jsonb_build_object('rate', null, 'tax_no', null, 'rev', 0));
end $$;

create function public.biz_save_gst(p_shop uuid, p_user uuid, p_draft uuid, p_data jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_old jsonb;
begin
  if not public.biz_allowed(p_shop, p_user, array['owner', 'manager']) then
    perform public.biz_stop('not_allowed');
  end if;
  perform 1 from public.biz_shops where id = p_shop for no key update;
  v_old := public.biz_tax_get(p_shop, p_user);
  if (v_old ->> 'rev')::integer <> (p_data ->> 'rev')::integer then
    perform public.biz_stop('changed');
  end if;
  insert into public.biz_tax_settings as t (shop_id, rate, tax_no) values (p_shop, (p_data ->> 'rate')::numeric, p_data ->> 'tax_no')
    on conflict (shop_id) do update set rate = excluded.rate, tax_no = excluded.tax_no, rev = t.rev + 1;
  insert into public.biz_changes (shop_id, actor_id, action, details)
    values (p_shop, p_user, 'gst.saved', jsonb_build_object('from', v_old -> 'rate', 'to', p_data -> 'rate', 'draft_id', p_draft));
  return jsonb_build_object('rate', (p_data ->> 'rate')::numeric);
end $$;

-- What the record holds for some days. Cancelled bills count nowhere; goods that went back are taken off.
create function public.biz_gst_report(p_shop uuid, p_user uuid, p_from date, p_to date)
returns jsonb language plpgsql stable set search_path = '' as $$
begin
  if coalesce(public.biz_role(p_shop, p_user), '') not in ('owner', 'manager', 'accounts') then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  return (
    with sold as (
      select s.no, s.kind, s.day, s.total, s.tax, s.tax_rate, p.name as person,
        case when s.kind = 'return' then -1 else 1 end as sign
      from public.biz_sales s left join public.biz_people p on p.shop_id = s.shop_id and p.id = s.person_id
      where s.shop_id = p_shop and s.cancelled_at is null and s.day between p_from and p_to
    ), bought as (
      select u.no, u.kind, u.day, u.total, u.bill_no, p.name as person, case when u.kind = 'return' then -1 else 1 end as sign,
        -- the tax was spread over the lines by their value, so goods that went back hold the same part of it
        case when u.kind = 'return' then coalesce(round(u.total * o.tax / nullif(o.subtotal + o.tax, 0), 2), 0) else u.tax end as tax
      from public.biz_purchases u join public.biz_people p on p.shop_id = u.shop_id and p.id = u.person_id
      left join public.biz_purchases o on o.shop_id = u.shop_id and o.id = u.purchase_id
      where u.shop_id = p_shop and u.cancelled_at is null and u.day between p_from and p_to
    )
    select public.biz_tax_get(p_shop, p_user) || jsonb_build_object(
      'collected', (select coalesce(sum(sign * tax), 0) from sold), 'sales', (select coalesce(sum(sign * total) filter (where tax_rate is not null), 0) from sold),
      'bills', (select count(*) from sold where kind = 'sale' and tax_rate is not null),
      'paid', (select coalesce(sum(sign * tax), 0) from bought), 'purchases', (select coalesce(sum(sign * total) filter (where tax > 0), 0) from bought),
      'rates', (select coalesce(jsonb_agg(jsonb_build_object('rate', r.tax_rate, 'sales', r.total, 'tax', r.tax) order by r.tax_rate), '[]'::jsonb)
        from (select tax_rate, sum(sign * total) as total, sum(sign * tax) as tax from sold where tax_rate is not null group by 1) r),
      'sales_without', jsonb_build_object('count', (select count(*) from sold where kind = 'sale' and tax_rate is null),
        'total', (select coalesce(sum(sign * total) filter (where tax_rate is null), 0) from sold)),
      'purchases_with', (select coalesce(jsonb_agg(jsonb_build_object('no', b.no, 'kind', b.kind, 'day', b.day, 'person', b.person, 'bill_no', b.bill_no, 'total', b.total, 'tax', b.tax)
          order by b.day, b.no), '[]'::jsonb) from (select * from bought where tax > 0 order by day, no limit 200) b),
      'purchases_without', jsonb_build_object('count', (select count(*) from bought where kind = 'purchase' and tax = 0),
        'rows', (select coalesce(jsonb_agg(jsonb_build_object('no', b.no, 'day', b.day, 'person', b.person, 'bill_no', b.bill_no, 'total', b.total) order by b.day, b.no), '[]'::jsonb)
          from (select * from bought where kind = 'purchase' and tax = 0 order by day, no limit 50) b))));
end $$;

-- As in step 3, with the GST inside the total.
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
        'returned_qty', i.returned_qty, 'returned_value', i.returned_value) order by i.line)
      from public.biz_sale_items i where i.shop_id = p_shop and i.sale_id = v_sale.id),
    'payments', (select coalesce(jsonb_agg(jsonb_build_object('day', y.day, 'amount', y.amount, 'method', y.method) order by y.created_at), '[]'::jsonb)
      from public.biz_payments y where y.shop_id = p_shop and y.sale_id = v_sale.id));
end $$;

-- ------------------------------------------------------------------ Allow

-- As in step 6, with the new cards.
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
