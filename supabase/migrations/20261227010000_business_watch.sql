-- dYna Business, "Malik ki nazar", step 1: cheap sales and the page "Please check".
-- Plan: docs/dYna-Business-Owner-Watch-and-Notifications-Plan.md.
-- Additive: one new table, one empty column on the lines of sales, one more line in biz_save_sale.
-- With the section "watch" switched off a sale is saved exactly as before.
begin;
set local lock_timeout = '5s';

-- the normal price of one sold unit on the day of the sale; empty: not known, which is not zero
alter table public.biz_sale_items add column list_price numeric(18, 6) null check (list_price >= 0);

-- What the owner should look at. Written together with the sale, one row per sale and kind.
create table public.biz_checks (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.biz_shops (id),
  kind text not null check (kind in ('price', 'below_cost', 'approved')),
  -- whom it is about: who made the bill, or who took the order it came from
  user_id uuid not null,
  sale_id uuid not null,
  -- the owner or manager who allowed it, if anybody had to
  approver_id uuid null,
  -- price, approved: how much less than the normal price; below_cost: how much less than the buy price
  amount numeric(14, 2) not null check (amount > 0),
  percent numeric(7, 2) null check (percent >= 0),
  created_at timestamptz not null default clock_timestamp(),
  seen_by uuid null,
  seen_at timestamptz null,
  note text null check (char_length(note) between 1 and 300),
  unique (shop_id, id),
  unique (shop_id, sale_id, kind),
  check ((seen_by is null) = (seen_at is null)),
  -- nobody closes a check about himself
  check (seen_by is distinct from user_id),
  foreign key (shop_id, sale_id) references public.biz_sales (shop_id, id),
  foreign key (shop_id, user_id) references public.biz_members (shop_id, user_id),
  foreign key (shop_id, approver_id) references public.biz_members (shop_id, user_id),
  foreign key (shop_id, seen_by) references public.biz_members (shop_id, user_id)
);
create index biz_checks_shop_idx on public.biz_checks (shop_id, created_at desc);
create index biz_checks_open_idx on public.biz_checks (shop_id, created_at desc) where seen_at is null;

alter table public.biz_checks enable row level security;
revoke all on public.biz_checks from public, anon, authenticated, service_role;
grant select, insert on public.biz_checks to service_role;
grant update (seen_by, seen_at, note) on public.biz_checks to service_role;

-- The normal price of every line of a bill, from the saved prices of this moment:
-- the price list of the customer, else retail or wholesale of the shop. Without a
-- name retail counts. A set is compared as one thing, with the price of the set;
-- its figures stand on its first line. worth, cut and loss are empty when a price
-- is not known. A line that is dearer than normal never makes up for another one.
create function public.biz_normal_prices(p_shop uuid, p_user uuid, p_data jsonb)
returns table (line integer, list_price numeric, worth numeric, cut numeric, loss numeric)
language plpgsql stable set search_path = '' as $$
#variable_conflict use_column
declare
  v_retail boolean := p_data ->> 'person_id' is null or p_data ->> 'price_kind' is distinct from 'wholesale';
begin
  if public.biz_role(p_shop, p_user) is null then
    perform public.biz_stop('not_allowed');
  end if;
  return query
  with lines as materialized (
    select t.n::integer as n, (t.i ->> 'qty')::numeric as qty, (t.i ->> 'net')::numeric as net,
      (t.i #>> '{set,id}')::uuid as set_id, (t.i #>> '{set,no}')::integer as set_no, (t.i #>> '{set,qty}')::numeric as set_qty,
      p.last_cost * (t.i ->> 'base_qty')::numeric as cost,
      round(round(coalesce(r.price, case when v_retail then coalesce(p.retail, p.wholesale) else coalesce(p.wholesale, p.retail) end)
        * case when lower(t.i ->> 'unit') = lower(p.base_unit) then 1
            else coalesce(u.contains, (t.i ->> 'base_qty')::numeric / (t.i ->> 'qty')::numeric) end, 2) * (t.i ->> 'qty')::numeric, 2) as own
    from jsonb_array_elements(p_data -> 'items') with ordinality as t(i, n)
    join public.biz_products p on p.shop_id = p_shop and p.id = (t.i ->> 'id')::uuid
    left join public.biz_product_units u on u.shop_id = p_shop and u.product_id = p.id and lower(u.name) = lower(t.i ->> 'unit')
    left join public.biz_people c on c.shop_id = p_shop and c.id = (p_data ->> 'person_id')::uuid
    left join public.biz_rate_items r on r.shop_id = p_shop and r.list_id = c.rate_list_id and r.product_id = p.id and t.i #>> '{set,id}' is null),
  parts as (
    select coalesce(l.set_no, -l.n) as g, min(l.n) as first, sum(l.net) as net, count(*) as many, sum(l.own) as own,
      case when count(l.own) = count(*) then sum(l.own) end as singly, case when count(l.cost) = count(*) then round(sum(l.cost), 2) end as cost,
      min(l.set_id::text)::uuid as set_id, min(l.set_qty) as set_qty
    from lines l group by 1),
  normal as (
    select p.*, coalesce((select case when v_retail then coalesce(s.retail, s.wholesale) else coalesce(s.wholesale, s.retail) end * p.set_qty
        from public.biz_sets s where s.shop_id = p_shop and s.id = p.set_id), p.singly) as worth
    from parts p)
  select l.n,
    round(m.worth * case when m.many = 1 then 1 when coalesce(m.own, 0) = 0 then 1.0 / m.many else coalesce(l.own, 0) / m.own end / l.qty, 6),
    case when l.n = m.first then m.worth end,
    case when l.n = m.first then greatest(m.worth - m.net, 0) end,
    case when l.n = m.first then greatest(m.cost - m.net, 0) end
  from lines l join normal m on m.g = coalesce(l.set_no, -l.n);
end $$;

-- Runs inside biz_save_sale, after the lines are written.
create function public.biz_sale_checked(p_shop uuid, p_user uuid, p_draft uuid, p_sale uuid, p_data jsonb)
returns void language plpgsql set search_path = '' as $$
declare
  v_worth numeric;
  v_cut numeric;
  v_loss numeric;
  v_about uuid;
begin
  if not public.biz_allowed(p_shop, p_user, array['owner', 'manager', 'salesman']) then
    perform public.biz_stop('not_allowed');
  end if;
  with found as materialized (select * from public.biz_normal_prices(p_shop, p_user, p_data)),
  written as (
    update public.biz_sale_items i set list_price = f.list_price from found f
      where i.shop_id = p_shop and i.sale_id = p_sale and i.line = f.line and f.list_price is not null returning 1)
  select sum(f.worth), coalesce(sum(f.cut), 0), coalesce(sum(f.loss), 0) into v_worth, v_cut, v_loss from found f;
  if not exists (select 1 from public.biz_shops where id = p_shop and sections ? 'watch') then
    return;
  end if;
  -- the price of a delivered order was given by the one who took the order
  v_about := coalesce((select o.actor_id from public.biz_drafts d join public.biz_orders o on o.shop_id = d.shop_id and o.kind = 'order'
      and o.no = (d.payload ->> 'order_no')::integer
    where d.shop_id = p_shop and d.id = p_draft and d.kind = 'order_status'), p_user);
  if (select role from public.biz_members where shop_id = p_shop and user_id = v_about) = 'owner' then
    return;
  end if;
  insert into public.biz_checks (shop_id, kind, user_id, sale_id, amount, percent)
    select p_shop, 'price', v_about, p_sale, v_cut, round(v_cut * 100 / v_worth, 2) where v_cut > 0
    union all
    select p_shop, 'below_cost', v_about, p_sale, v_loss, null where v_loss > 0;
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
  perform public.biz_sale_checked(p_shop, p_user, p_draft, v_sale, p_data);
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

-- One row per sale. A manager does not see what is about himself.
create function public.biz_check_list(
  p_shop uuid, p_user uuid, p_state text, p_member uuid, p_from date, p_to date, p_zone text, p_no integer, p_limit integer, p_offset integer
) returns jsonb language plpgsql stable set search_path = '' as $$
declare
  v_role text := public.biz_role(p_shop, p_user);
begin
  if coalesce(v_role, '') not in ('owner', 'manager') then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  return (
    with every as (
      select c.sale_id, min(c.user_id::text)::uuid as user_id, min(c.approver_id::text)::uuid as approver_id, min(c.created_at) as at,
        max(c.amount) filter (where c.kind <> 'below_cost') as cut, max(c.percent) as percent, max(c.amount) filter (where c.kind = 'below_cost') as loss,
        min(c.seen_by::text)::uuid as seen_by, min(c.seen_at) as seen_at, min(c.note) as note
      from public.biz_checks c
      where c.shop_id = p_shop and (v_role = 'owner' or (c.user_id <> p_user and c.approver_id is distinct from p_user))
      group by c.sale_id),
    found as (
      select * from every e where (p_no is null or e.sale_id = (select s.id from public.biz_sales s where s.shop_id = p_shop and s.no = p_no))
        and (p_member is null or e.user_id = p_member)
        and (p_state = 'all' or (e.seen_at is null) = (p_state = 'open'))
        and (p_from is null or e.at >= (p_from::timestamp at time zone p_zone)) and (p_to is null or e.at < ((p_to + 1)::timestamp at time zone p_zone)))
    select jsonb_build_object(
      'open', (select count(*) from every where seen_at is null), 'total', (select count(*) from found),
      -- a cancelled bill has cost nothing
      'cut', (select coalesce(sum(f.cut), 0) from found f join public.biz_sales s on s.shop_id = p_shop and s.id = f.sale_id where s.cancelled_at is null),
      'members', (select coalesce(jsonb_agg(jsonb_build_object('user_id', m.user_id, 'name', m.name) order by lower(m.name), m.user_id), '[]'::jsonb)
        from public.biz_members m where m.shop_id = p_shop and m.user_id in (select user_id from every)),
      'rows', (select coalesce(jsonb_agg(jsonb_build_object('no', s.no, 'day', s.day, 'at', x.at, 'total', s.total,
          'by', (select m.name from public.biz_members m where m.shop_id = p_shop and m.user_id = x.user_id),
          'person', (select p.name from public.biz_people p where p.shop_id = p_shop and p.id = s.person_id),
          'cut', x.cut, 'percent', x.percent, 'loss', x.loss, 'cancelled', s.cancelled_at is not null,
          'approver', (select m.name from public.biz_members m where m.shop_id = p_shop and m.user_id = x.approver_id),
          'seen_by', (select m.name from public.biz_members m where m.shop_id = p_shop and m.user_id = x.seen_by),
          'seen_at', x.seen_at, 'note', x.note) order by x.at desc, s.no desc), '[]'::jsonb)
        from (select * from found order by at desc, sale_id limit least(greatest(p_limit, 1), 1000) offset greatest(p_offset, 0)) x
        join public.biz_sales s on s.shop_id = p_shop and s.id = x.sale_id)));
end $$;

-- Marks everything about one sale as seen. Who was first stays; a second press changes nothing.
create function public.biz_check_close(p_shop uuid, p_user uuid, p_no integer, p_note text)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_role text;
  v_sale uuid;
  v_first boolean := false;
begin
  if not public.biz_allowed(p_shop, p_user, array['owner', 'manager']) then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  v_role := public.biz_role(p_shop, p_user);
  select id into v_sale from public.biz_sales where shop_id = p_shop and no = p_no;
  perform 1 from public.biz_checks c where c.shop_id = p_shop and c.sale_id = v_sale
    and (v_role = 'owner' or (c.user_id <> p_user and c.approver_id is distinct from p_user)) order by c.id for update;
  if not found then
    return jsonb_build_object('error', 'not_found');
  end if;
  update public.biz_checks set seen_by = p_user, seen_at = clock_timestamp(), note = nullif(btrim(p_note), '')
    where shop_id = p_shop and sale_id = v_sale and seen_at is null;
  if found then
    v_first := true;
    insert into public.biz_changes (shop_id, actor_id, action, details)
      values (p_shop, p_user, 'check.seen', jsonb_build_object('no', p_no));
  end if;
  return (select jsonb_build_object('ok', true, 'first', v_first, 'seen_at', c.seen_at, 'note', c.note,
      'seen_by', (select m.name from public.biz_members m where m.shop_id = p_shop and m.user_id = c.seen_by))
    from public.biz_checks c where c.shop_id = p_shop and c.sale_id = v_sale order by c.id limit 1);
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
