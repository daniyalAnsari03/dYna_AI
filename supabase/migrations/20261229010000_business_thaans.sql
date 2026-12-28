-- dYna Business: every thaan on its own.
-- A thaan has its own gaz and its own purchase rate (the rate of the goods it came in with). The person chooses which one is cut;
-- the cost and the profit of a sale follow it. Goods that nobody divided yet stay "not divided": this file divides nothing
-- and changes no stock, price, sale or balance that is already there.
begin;

create table public.biz_thaans (
  id uuid primary key default gen_random_uuid(),
  seq bigint generated always as identity,
  shop_id uuid not null references public.biz_shops (id),
  product_id uuid not null,
  -- the goods it came in with: they hold the purchase rate
  lot_id uuid not null references public.biz_stock_lots (id),
  qty numeric(14, 3) not null check (qty > 0),
  remaining numeric(14, 3) not null check (remaining >= 0 and remaining <= qty),
  -- empty is the main shop
  warehouse_id uuid null,
  -- with another shop, to show
  given_id uuid null,
  draft_id uuid not null,
  created_at timestamptz not null default clock_timestamp(),
  unique (shop_id, id),
  foreign key (shop_id, product_id) references public.biz_products (shop_id, id),
  foreign key (shop_id, warehouse_id) references public.biz_warehouses (shop_id, id),
  foreign key (shop_id, given_id) references public.biz_given (shop_id, id),
  foreign key (shop_id, draft_id) references public.biz_drafts (shop_id, id)
);
create index biz_thaans_open_idx on public.biz_thaans (shop_id, product_id, seq) where remaining > 0;
create index biz_thaans_lot_idx on public.biz_thaans (lot_id);
create index biz_thaans_given_idx on public.biz_thaans (shop_id, given_id) where given_id is not null;

-- which goods a sold line took; empty for the sales before this file
alter table public.biz_item_costs add column lot_id uuid null references public.biz_stock_lots (id),
  add column thaan_id uuid null references public.biz_thaans (id),
  -- as it was called and how long the thaan was when it was cut
  add column which text null check (which in ('old', 'new')), add column thaan_gaz numeric(14, 3) null;
-- goods that came back are as old as when they were sold
alter table public.biz_stock_lots add column age bigint null;

-- No policies on purpose: only the backend (service role) uses these tables.
alter table public.biz_thaans enable row level security;
revoke all on public.biz_thaans from public, anon, authenticated, service_role;
grant select, insert, update on public.biz_thaans to service_role;

-- How old goods are: the later they were bought, the higher. What a customer brought back before this file keeps the age of its rate.
create or replace function public.biz_lot_age(p public.biz_stock_lots)
returns bigint language sql stable set search_path = '' as $$
  select coalesce(p.age, case when (select m.reason from public.biz_stock_moves m
      where m.shop_id = p.shop_id and m.product_id = p.product_id and m.created_at >= p.created_at order by m.seq limit 1)
      in ('sale_return', 'sale_cancel')
    then (select max(o.seq) from public.biz_stock_lots o where o.shop_id = p.shop_id and o.product_id = p.product_id
      and o.seq < p.seq and o.cost is not distinct from p.cost) end, p.seq)
$$;

-- What of these goods is in no thaan.
create or replace function public.biz_lot_loose(p public.biz_stock_lots)
returns numeric language sql stable set search_path = '' as $$
  select p.remaining - coalesce((select sum(t.remaining) from public.biz_thaans t where t.lot_id = p.id and t.remaining > 0), 0)
$$;

-- Takes goods out of the lots and tells which ones went. With p_take the person chose: [{thaan, lot, qty, before, given}].
-- Without a choice only goods that are in no thaan go, oldest first; a thaan is never picked here.
-- What comes back can be less than p_qty: the rest is not in the shop.
create or replace function public.biz_take(p_shop uuid, p_user uuid, p_product uuid, p_qty numeric, p_take jsonb, p_reason text, p_item uuid)
returns table (from_lot uuid, from_thaan uuid, took numeric, lot_cost numeric, which_stock text, thaan_gaz numeric) language plpgsql set search_path = '' as $$
declare
  v_left numeric := p_qty;
  v_one jsonb;
  v_lot public.biz_stock_lots;
  v_thaan public.biz_thaans;
begin
  if not public.biz_allowed(p_shop, p_user, array['owner', 'manager', 'accounts', 'salesman']) then
    perform public.biz_stop('not_allowed');
  end if;
  for v_one in select t.e from jsonb_array_elements(case when jsonb_typeof(p_take) = 'array' then p_take else '[]'::jsonb end) with ordinality t(e, n) order by t.n loop
    took := (v_one ->> 'qty')::numeric;
    from_thaan := (v_one ->> 'thaan')::uuid;
    which_stock := v_one ->> 'which';
    thaan_gaz := case when from_thaan is not null then (v_one ->> 'before')::numeric end;
    if took is null or took <= 0 or took > v_left then
      perform public.biz_stop('changed');
    end if;
    if from_thaan is not null then
      select * into v_thaan from public.biz_thaans t where t.shop_id = p_shop and t.product_id = p_product and t.id = from_thaan for update;
      if not found or v_thaan.remaining <> (v_one ->> 'before')::numeric or v_thaan.remaining < took or v_thaan.warehouse_id is not null
        or v_thaan.given_id is distinct from (v_one ->> 'given')::uuid then
        perform public.biz_stop('changed');
      end if;
      update public.biz_thaans t set remaining = t.remaining - took where t.id = v_thaan.id;
      select * into v_lot from public.biz_stock_lots l where l.shop_id = p_shop and l.id = v_thaan.lot_id for update;
    else
      select * into v_lot from public.biz_stock_lots l
        where l.shop_id = p_shop and l.product_id = p_product and l.id = (v_one ->> 'lot')::uuid for update;
      if not found or public.biz_lot_loose(v_lot) <> (v_one ->> 'before')::numeric or public.biz_lot_loose(v_lot) < took then
        perform public.biz_stop('changed');
      end if;
    end if;
    update public.biz_stock_lots l set remaining = l.remaining - took where l.id = v_lot.id;
    from_lot := v_lot.id;
    lot_cost := v_lot.cost;
    v_left := v_left - took;
    return next;
  end loop;
  for v_lot in select l.* from public.biz_stock_lots l
    where l.shop_id = p_shop and l.product_id = p_product and l.remaining > 0
    order by (p_item is not null and l.purchase_item_id is not distinct from p_item) desc,
      case when p_reason = 'expired' then
        (select i.expiry from public.biz_purchase_items i where i.shop_id = p_shop and i.id = l.purchase_item_id) end nulls last, l.seq
    for update of l
  loop
    exit when v_left <= 0;
    took := least(v_left, public.biz_lot_loose(v_lot));
    continue when took <= 0;
    update public.biz_stock_lots l set remaining = l.remaining - took where l.id = v_lot.id;
    from_lot := v_lot.id;
    from_thaan := null;
    which_stock := null;
    thaan_gaz := null;
    lot_cost := v_lot.cost;
    v_left := v_left - took;
    return next;
  end loop;
  -- there is more, but in thaans: which one is for the person to say
  if v_left > 0 and exists (select 1 from public.biz_thaans t where t.shop_id = p_shop and t.product_id = p_product and t.remaining > 0) then
    perform public.biz_stop('choose_thaan');
  end if;
end $$;

-- The thaans of goods that came in just now, as they were counted: [25, 25, 20]. What went to earlier sales is left out at the end.
create or replace function public.biz_thaans_put(p_shop uuid, p_user uuid, p_draft uuid, p_product uuid, p_thaans jsonb)
returns void language plpgsql set search_path = '' as $$
declare
  v_lot public.biz_stock_lots;
  v_left numeric;
  v_gaz numeric;
begin
  if not public.biz_allowed(p_shop, p_user, array['owner', 'manager', 'accounts']) then
    perform public.biz_stop('not_allowed');
  end if;
  if jsonb_typeof(p_thaans) is distinct from 'array' then
    return;
  end if;
  select * into v_lot from public.biz_stock_lots where shop_id = p_shop and product_id = p_product order by seq desc limit 1 for update;
  if not found or (select sum(g::numeric) from jsonb_array_elements_text(p_thaans) g) > v_lot.qty then
    perform public.biz_stop('changed');
  end if;
  v_left := v_lot.remaining;
  for v_gaz in select t.g::numeric from jsonb_array_elements_text(p_thaans) with ordinality t(g, n) order by t.n loop
    exit when v_left <= 0;
    insert into public.biz_thaans (shop_id, product_id, lot_id, qty, remaining, draft_id)
      values (p_shop, p_product, v_lot.id, least(v_gaz, v_left), least(v_gaz, v_left), p_draft);
    v_left := v_left - v_gaz;
  end loop;
end $$;

-- Thaans go to another place or to another shop to show: whole, or a piece that becomes a thaan of its own there.
-- An entry without a thaan is one thaan out of goods that were not divided yet.
create or replace function public.biz_thaans_move(p_shop uuid, p_user uuid, p_draft uuid, p_product uuid, p_take jsonb,
  p_from uuid, p_to uuid, p_given_from uuid, p_given_to uuid)
returns void language plpgsql set search_path = '' as $$
declare
  v_one jsonb;
  v_qty numeric;
  v_thaan public.biz_thaans;
  v_lot public.biz_stock_lots;
begin
  if not public.biz_allowed(p_shop, p_user, array['owner', 'manager']) then
    perform public.biz_stop('not_allowed');
  end if;
  for v_one in select t.e from jsonb_array_elements(case when jsonb_typeof(p_take) = 'array' then p_take else '[]'::jsonb end) with ordinality t(e, n) order by t.n loop
    v_qty := (v_one ->> 'qty')::numeric;
    if v_one ->> 'thaan' is null then
      select * into v_lot from public.biz_stock_lots where shop_id = p_shop and product_id = p_product and id = (v_one ->> 'lot')::uuid for update;
      if not found or public.biz_lot_loose(v_lot) <> (v_one ->> 'before')::numeric or public.biz_lot_loose(v_lot) < v_qty then
        perform public.biz_stop('changed');
      end if;
      insert into public.biz_thaans (shop_id, product_id, lot_id, qty, remaining, warehouse_id, given_id, draft_id)
        values (p_shop, p_product, v_lot.id, v_qty, v_qty, p_to, p_given_to, p_draft);
      continue;
    end if;
    select * into v_thaan from public.biz_thaans where shop_id = p_shop and product_id = p_product and id = (v_one ->> 'thaan')::uuid for update;
    if not found or v_thaan.remaining <> (v_one ->> 'before')::numeric or v_qty > v_thaan.remaining or v_qty <= 0
      or v_thaan.warehouse_id is distinct from p_from or v_thaan.given_id is distinct from p_given_from then
      perform public.biz_stop('changed');
    end if;
    if v_qty = v_thaan.remaining then
      update public.biz_thaans set warehouse_id = p_to, given_id = p_given_to where id = v_thaan.id;
    else
      update public.biz_thaans set qty = qty - v_qty, remaining = remaining - v_qty where id = v_thaan.id;
      insert into public.biz_thaans (shop_id, product_id, lot_id, qty, remaining, warehouse_id, given_id, draft_id)
        values (p_shop, p_product, v_thaan.lot_id, v_qty, v_qty, p_to, p_given_to, p_draft);
    end if;
  end loop;
end $$;

create or replace function public.biz_stock_out_of(p_shop uuid, p_user uuid, p_draft uuid, p_product uuid, p_qty numeric, p_reason text, p_note text, p_take jsonb)
 RETURNS numeric
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_stock numeric;
  v_value numeric := 0;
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
  -- stays empty when a price is not known
  select sum(x.took * x.lot_cost) + case when bool_or(x.lot_cost is null) then null else 0 end into v_value
    from public.biz_take(p_shop, p_user, p_product, p_qty, p_take, p_reason, null) x;
  insert into public.biz_stock_moves (shop_id, product_id, change, stock_after, reason, value, note, actor_id, draft_id)
    values (p_shop, p_product, -p_qty, v_stock, p_reason, round(v_value, 2), p_note, p_user, p_draft);
  return v_stock;
end $function$;

create or replace function public.biz_stock_out(p_shop uuid, p_user uuid, p_draft uuid, p_product uuid, p_qty numeric, p_reason text, p_note text)
returns numeric language sql set search_path = '' as $$
  select public.biz_stock_out_of(p_shop, p_user, p_draft, p_product, p_qty, p_reason, p_note, null)
$$;

create or replace function public.biz_item_back(p_shop uuid, p_user uuid, p_draft uuid, p_item uuid, p_qty numeric, p_reason text)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_item public.biz_sale_items;
  v_cost public.biz_item_costs;
  v_left numeric := p_qty;
  v_take numeric;
  v_value numeric := 0;
  v_stock numeric;
  v_fit numeric;
  v_lot uuid;
  v_thaan public.biz_thaans;
begin
  if not public.biz_allowed(p_shop, p_user, array['owner', 'manager']) then
    perform public.biz_stop('not_allowed');
  end if;
  select * into v_item from public.biz_sale_items where shop_id = p_shop and id = p_item;
  for v_cost in select * from public.biz_item_costs
    where shop_id = p_shop and item_id = p_item and returned < qty order by waiting desc, seq desc for update
  loop
    exit when v_left <= 0;
    v_take := least(v_left, v_cost.qty - v_cost.returned);
    update public.biz_item_costs set returned = returned + v_take where id = v_cost.id;
    -- pieces that never came in leave no lot behind; the others first fill what is still missing
    if not v_cost.waiting then
      v_fit := public.biz_cover(p_shop, p_user, v_item.product_id, v_take, v_cost.cost);
      select * into v_thaan from public.biz_thaans where shop_id = p_shop and id = v_cost.thaan_id for update;
      if found and v_fit > 0 then
        update public.biz_stock_lots set remaining = remaining + v_fit where shop_id = p_shop and id = v_thaan.lot_id;
        if v_thaan.given_id is null and v_thaan.warehouse_id is null and (v_thaan.remaining = 0 or p_reason = 'sale_cancel') then
          -- the thaan is as it was before the sale
          update public.biz_thaans set remaining = remaining + v_fit where id = v_thaan.id;
        else
          -- a cut piece cannot be joined again: it is a small thaan of its own, with its old rate
          update public.biz_thaans set qty = qty - v_fit where id = v_thaan.id and qty > v_fit;
          insert into public.biz_thaans (shop_id, product_id, lot_id, qty, remaining, draft_id)
            values (p_shop, v_item.product_id, v_thaan.lot_id, v_fit, v_fit, p_draft);
        end if;
      elsif v_thaan.id is null then
        insert into public.biz_stock_lots (shop_id, product_id, qty, remaining, cost, age)
          values (p_shop, v_item.product_id, v_take, v_fit, v_cost.cost,
            coalesce((select public.biz_lot_age(l) from public.biz_stock_lots l where l.shop_id = p_shop and l.id = v_cost.lot_id),
              (select max(public.biz_lot_age(l)) from public.biz_stock_lots l
                where l.shop_id = p_shop and l.product_id = v_item.product_id and l.cost is not distinct from v_cost.cost)));
      end if;
    end if;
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
end $function$;

create or replace function public.biz_save_sale(p_shop uuid, p_user uuid, p_draft uuid, p_data jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_person public.biz_people;
  v_product public.biz_products;
  v_part record;
  v_need record;
  v_item jsonb;
  v_line integer := 0;
  v_sale uuid;
  v_no integer;
  v_item_id uuid;
  v_left numeric;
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
    -- the thaan the person chose, or goods that are in no thaan
    for v_part in select * from public.biz_take(p_shop, p_user, (v_item ->> 'id')::uuid, v_left, v_item -> 'take', 'sale', null) loop
      insert into public.biz_item_costs (shop_id, item_id, qty, cost, lot_id, thaan_id, which, thaan_gaz)
        values (p_shop, v_item_id, v_part.took, v_part.lot_cost, v_part.from_lot, v_part.from_thaan, v_part.which_stock, v_part.thaan_gaz);
      v_value := v_value + v_part.took * v_part.lot_cost; -- stays empty when a price is not known
      v_left := v_left - v_part.took;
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
end $function$;

create or replace function public.biz_purchase_out_of(p_shop uuid, p_user uuid, p_draft uuid, p_item uuid, p_qty numeric, p_reason text, p_sold boolean, p_take jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_item public.biz_purchase_items;
  v_own public.biz_stock_lots;
  v_part record;
  v_choice jsonb := p_take;
  v_stock numeric;
  v_left numeric := p_qty;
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
  -- all that is left of this purchase goes: then there is no thaan to choose
  if v_choice is null then
    select * into v_own from public.biz_stock_lots where shop_id = p_shop and purchase_item_id = p_item order by seq limit 1;
    if v_own.remaining <= p_qty then
      if exists (select 1 from public.biz_thaans where lot_id = v_own.id and remaining > 0 and (warehouse_id is not null or given_id is not null)) then
        perform public.biz_stop('choose_thaan');
      end if;
      select jsonb_agg(jsonb_build_object('thaan', id, 'qty', remaining, 'before', remaining) order by seq) into v_choice
        from public.biz_thaans where lot_id = v_own.id and remaining > 0;
    end if;
  end if;
  for v_part in select * from public.biz_take(p_shop, p_user, v_item.product_id, p_qty, v_choice, p_reason, p_item) loop
    v_value := v_value + v_part.took * v_part.lot_cost; -- stays empty when a price is not known
    v_left := v_left - v_part.took;
  end loop;
  if v_left > 0 then
    if not p_sold or public.biz_uncover(p_shop, p_user, v_item.product_id, v_left, v_item.cost_before) > 0 then
      perform public.biz_stop('too_little');
    end if;
    v_value := v_value + v_left * v_item.cost;
  end if;
  insert into public.biz_stock_moves (shop_id, product_id, change, stock_after, reason, value, note, actor_id, draft_id)
    values (p_shop, v_item.product_id, -p_qty, v_stock, p_reason, round(v_value, 2), null, p_user, p_draft);
end $function$;

create or replace function public.biz_purchase_out(p_shop uuid, p_user uuid, p_draft uuid, p_item uuid, p_qty numeric, p_reason text, p_sold boolean)
returns void language sql set search_path = '' as $$
  select public.biz_purchase_out_of(p_shop, p_user, p_draft, p_item, p_qty, p_reason, p_sold, null)
$$;

create or replace function public.biz_save_purchase(p_shop uuid, p_user uuid, p_draft uuid, p_data jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_person public.biz_people;
  v_product public.biz_products;
  v_need record;
  v_item jsonb;
  v_made jsonb := '{}'::jsonb;
  v_styles jsonb := '{}'::jsonb;
  v_style jsonb;
  v_style_id uuid;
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
  -- products that get new sizes or colours with this bill, like biz_save_style: the product as a whole, then its rows
  for v_style in select s from jsonb_array_elements(coalesce(p_data -> 'styles', '[]'::jsonb)) s order by s ->> 'id' nulls last, s ->> 'key' loop
    if v_style ->> 'id' is null then
      v_category := null;
      if v_style ->> 'category' is not null then
        insert into public.biz_categories (shop_id, name) values (p_shop, v_style ->> 'category') on conflict do nothing;
        select id into v_category from public.biz_categories where shop_id = p_shop and lower(name) = lower(v_style ->> 'category');
      end if;
      insert into public.biz_styles (shop_id, name, category_id, sizes, colours)
        values (p_shop, v_style ->> 'name', v_category, v_style -> 'sizes', v_style -> 'colours') returning id into v_style_id;
      insert into public.biz_changes (shop_id, actor_id, action, details)
        values (p_shop, p_user, 'product.created', jsonb_build_object('name', v_style ->> 'name', 'draft_id', p_draft));
    else
      update public.biz_styles set sizes = v_style -> 'sizes', colours = v_style -> 'colours', rev = rev + 1
        where shop_id = p_shop and id = (v_style ->> 'id')::uuid and archived_at is null and rev = (v_style ->> 'rev')::integer
        returning id into v_style_id;
      if not found then
        perform public.biz_stop('changed');
      end if;
      insert into public.biz_changes (shop_id, actor_id, action, details)
        values (p_shop, p_user, 'product.updated', jsonb_build_object('name', v_style ->> 'name', 'draft_id', p_draft));
    end if;
    v_styles := v_styles || jsonb_build_object(v_style ->> 'key', v_style_id);
  end loop;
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
    if v_product_id is null and v_item #>> '{new,style}' is not null then
      v_style_id := (v_styles ->> (v_item #>> '{new,style}'))::uuid;
      select category_id into v_category from public.biz_styles where shop_id = p_shop and id = v_style_id;
      if not found then
        perform public.biz_stop('not_found');
      end if;
      v_product_id := public.biz_style_row(p_shop, p_user, p_draft, v_style_id, v_category, v_item -> 'new',
        (v_item -> 'new') || jsonb_build_object('id', null, 'name', v_item ->> 'name'));
      v_made := v_made || jsonb_build_object(lower(v_item ->> 'name'), v_product_id);
    elsif v_product_id is null then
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
    perform public.biz_thaans_put(p_shop, p_user, p_draft, (select i.product_id from public.biz_purchase_items i where i.shop_id = p_shop and i.id = v_item_id), v_item -> 'thaans');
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
end $function$;

create or replace function public.biz_save_purchase_return(p_shop uuid, p_user uuid, p_draft uuid, p_data jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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
    perform public.biz_purchase_out_of(p_shop, p_user, p_draft, v_line.id, v_qty, 'purchase_return', false, v_item -> 'take');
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
end $function$;

create or replace function public.biz_save_adjust(p_shop uuid, p_user uuid, p_draft uuid, p_data jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_old public.biz_products;
  v_change numeric := (p_data ->> 'change')::numeric;
  v_cost numeric := (p_data ->> 'cost')::numeric;
  v_stock numeric;
  v_item jsonb;
  v_done jsonb;
  v_log jsonb := '[]'::jsonb;
begin
  if not public.biz_allowed(p_shop, p_user, array['owner', 'manager']) then
    perform public.biz_stop('not_allowed');
  end if;
  -- several sizes and colours of one card: each of them like a card of its own
  if jsonb_typeof(p_data -> 'items') = 'array' then
    for v_item in select i from jsonb_array_elements(p_data -> 'items') i order by i ->> 'id' loop
      v_done := public.biz_save_adjust(p_shop, p_user, p_draft, (p_data - 'items') || v_item);
      v_log := v_log || v_done;
    end loop;
    return jsonb_build_object('count', jsonb_array_length(v_log), 'name', p_data ->> 'name');
  end if;
  select * into v_old from public.biz_products
    where shop_id = p_shop and id = (p_data ->> 'id')::uuid and archived_at is null for update;
  if not found then
    perform public.biz_stop('not_found');
  end if;
  if v_old.stock <> (p_data ->> 'stock')::numeric then
    perform public.biz_stop('changed');
  end if;
  if v_change > 0 then
    v_stock := public.biz_stock_in(p_shop, p_user, p_draft, v_old.id, v_change,
      -- found goods are worth what the last ones cost
      case when p_data ->> 'reason' = 'found' then v_old.last_cost else v_cost end, p_data ->> 'reason', p_data ->> 'note');
    perform public.biz_thaans_put(p_shop, p_user, p_draft, v_old.id, p_data -> 'thaans');
  else
    v_stock := public.biz_stock_out_of(p_shop, p_user, p_draft, v_old.id, -v_change, p_data ->> 'reason', p_data ->> 'note', p_data -> 'take');
  end if;
  insert into public.biz_changes (shop_id, actor_id, action, details)
    values (p_shop, p_user, 'stock.adjusted', jsonb_build_object('name', v_old.name, 'change', v_change, 'unit', v_old.base_unit,
      'reason', p_data ->> 'reason', 'from', v_old.stock, 'to', v_stock, 'draft_id', p_draft));
  return jsonb_build_object('product_id', v_old.id, 'name', v_old.name, 'stock', v_stock, 'unit', v_old.base_unit);
end $function$;

create or replace function public.biz_save_count(p_shop uuid, p_user uuid, p_draft uuid, p_data jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_item jsonb;
  v_old public.biz_products;
  v_diff numeric;
  v_log jsonb := '[]'::jsonb;
begin
  if not public.biz_allowed(p_shop, p_user, array['owner', 'manager']) then
    perform public.biz_stop('not_allowed');
  end if;
  for v_item in select i from jsonb_array_elements(p_data -> 'items') i order by i ->> 'id' loop
    select * into v_old from public.biz_products
      where shop_id = p_shop and id = (v_item ->> 'id')::uuid and archived_at is null for update;
    if not found then
      perform public.biz_stop('not_found');
    end if;
    if v_old.stock <> (v_item ->> 'stock')::numeric then
      perform public.biz_stop('changed');
    end if;
    v_diff := (v_item ->> 'counted')::numeric - v_old.stock;
    if v_diff > 0 then
      perform public.biz_stock_in(p_shop, p_user, p_draft, v_old.id, v_diff, v_old.last_cost, 'count', null);
      perform public.biz_thaans_put(p_shop, p_user, p_draft, v_old.id, v_item -> 'thaans');
    elsif v_diff < 0 then
      perform public.biz_stock_out_of(p_shop, p_user, p_draft, v_old.id, -v_diff, 'count', null, v_item -> 'take');
    end if;
    v_log := v_log || jsonb_build_object('name', v_old.name, 'from', v_old.stock, 'to', v_item -> 'counted');
  end loop;
  insert into public.biz_changes (shop_id, actor_id, action, details)
    values (p_shop, p_user, 'stock.counted',
      jsonb_build_object('count', jsonb_array_length(v_log), 'items', v_log, 'draft_id', p_draft));
  return jsonb_build_object('count', jsonb_array_length(v_log), 'name', v_log #>> '{0,name}');
end $function$;

create or replace function public.biz_style_row(p_shop uuid, p_user uuid, p_draft uuid, p_style uuid, p_category uuid, p_data jsonb, p_row jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_id uuid := (p_row ->> 'id')::uuid;
  v_old public.biz_products;
begin
  if not public.biz_allowed(p_shop, p_user, array['owner', 'manager', 'accounts']) then
    perform public.biz_stop('not_allowed');
  end if;
  if v_id is null then
    insert into public.biz_products (shop_id, name, category_id, base_unit, retail, wholesale, low_stock_at, style_id, size, colour)
      values (p_shop, p_row ->> 'name', p_category, p_data ->> 'base_unit', (p_row ->> 'retail')::numeric, (p_row ->> 'wholesale')::numeric,
        (p_data ->> 'low_stock_at')::numeric, p_style, p_row ->> 'size', p_row ->> 'colour')
      returning id into v_id;
    -- a price list with one price for the whole product holds for its new size or colour too
    insert into public.biz_rate_items (shop_id, list_id, product_id, price)
      select p_shop, i.list_id, v_id, min(i.price)
      from public.biz_rate_items i join public.biz_products p on p.shop_id = i.shop_id and p.id = i.product_id
      where i.shop_id = p_shop and p.style_id = p_style and p.archived_at is null
      group by i.list_id
      having min(i.price) = max(i.price) and count(*) = (select count(*) from public.biz_products s
        where s.shop_id = p_shop and s.style_id = p_style and s.archived_at is null and s.id <> v_id);
  else
    select * into v_old from public.biz_products
      where shop_id = p_shop and id = v_id and style_id = p_style and archived_at is null for update;
    if not found then
      perform public.biz_stop('not_found');
    end if;
    if v_old.rev <> (p_row ->> 'rev')::integer then
      perform public.biz_stop('changed');
    end if;
    if v_old.base_unit <> p_data ->> 'base_unit'
      and exists (select 1 from public.biz_stock_moves where shop_id = p_shop and product_id = v_id) then
      perform public.biz_stop('unit_fixed');
    end if;
    update public.biz_products set name = p_row ->> 'name', category_id = p_category, base_unit = p_data ->> 'base_unit',
      retail = (p_row ->> 'retail')::numeric, wholesale = (p_row ->> 'wholesale')::numeric,
      low_stock_at = (p_data ->> 'low_stock_at')::numeric, size = p_row ->> 'size', colour = p_row ->> 'colour', rev = rev + 1
      where id = v_id;
    delete from public.biz_product_units where shop_id = p_shop and product_id = v_id;
  end if;
  insert into public.biz_product_units (shop_id, product_id, name, contains)
    select p_shop, v_id, u ->> 'name', (u ->> 'contains')::numeric from jsonb_array_elements(p_data -> 'units') u;
  if jsonb_typeof(p_row -> 'opening') = 'object' then
    perform public.biz_stock_in(p_shop, p_user, p_draft, v_id, (p_row #>> '{opening,qty}')::numeric,
      (p_row #>> '{opening,cost}')::numeric, 'opening', null);
    perform public.biz_thaans_put(p_shop, p_user, p_draft, v_id, p_row #> '{opening,thaans}');
  end if;
  return v_id;
end $function$;

create or replace function public.biz_save_product(p_shop uuid, p_user uuid, p_draft uuid, p_data jsonb, p_log boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_id uuid := (p_data ->> 'id')::uuid;
  v_new boolean := v_id is null;
  v_old public.biz_products;
  v_category uuid;
begin
  if not public.biz_allowed(p_shop, p_user, array['owner', 'manager']) then
    perform public.biz_stop('not_allowed');
  end if;
  if p_data ->> 'category' is not null then
    insert into public.biz_categories (shop_id, name) values (p_shop, p_data ->> 'category') on conflict do nothing;
    select id into v_category from public.biz_categories
      where shop_id = p_shop and lower(name) = lower(p_data ->> 'category');
  end if;
  if v_new then
    insert into public.biz_products (shop_id, name, category_id, base_unit, retail, wholesale, low_stock_at)
      values (p_shop, p_data ->> 'name', v_category, p_data ->> 'base_unit', (p_data ->> 'retail')::numeric,
        (p_data ->> 'wholesale')::numeric, (p_data ->> 'low_stock_at')::numeric)
      returning id into v_id;
  else
    select * into v_old from public.biz_products
      where shop_id = p_shop and id = v_id and archived_at is null for update;
    if not found then
      perform public.biz_stop('not_found');
    end if;
    if v_old.rev <> (p_data ->> 'rev')::integer then
      perform public.biz_stop('changed');
    end if;
    -- the numbers already recorded were counted in this unit
    if v_old.base_unit <> p_data ->> 'base_unit'
      and exists (select 1 from public.biz_stock_moves where shop_id = p_shop and product_id = v_id) then
      perform public.biz_stop('unit_fixed');
    end if;
    update public.biz_products set name = p_data ->> 'name', category_id = v_category, base_unit = p_data ->> 'base_unit',
      retail = (p_data ->> 'retail')::numeric, wholesale = (p_data ->> 'wholesale')::numeric,
      low_stock_at = (p_data ->> 'low_stock_at')::numeric, rev = rev + 1
      where id = v_id;
    delete from public.biz_product_units where shop_id = p_shop and product_id = v_id;
    delete from public.biz_product_names where shop_id = p_shop and product_id = v_id;
  end if;
  insert into public.biz_product_units (shop_id, product_id, name, contains)
    select p_shop, v_id, u ->> 'name', (u ->> 'contains')::numeric from jsonb_array_elements(p_data -> 'units') u;
  insert into public.biz_product_names (shop_id, product_id, name)
    select p_shop, v_id, n from jsonb_array_elements_text(p_data -> 'nicknames') n;
  if v_new and jsonb_typeof(p_data -> 'opening') = 'object' then
    perform public.biz_stock_in(p_shop, p_user, p_draft, v_id, (p_data #>> '{opening,qty}')::numeric,
      (p_data #>> '{opening,cost}')::numeric, 'opening', null);
    perform public.biz_thaans_put(p_shop, p_user, p_draft, v_id, p_data #> '{opening,thaans}');
  end if;
  if p_log then
    insert into public.biz_changes (shop_id, actor_id, action, details)
      values (p_shop, p_user, case when v_new then 'product.created' else 'product.updated' end,
        jsonb_build_object('name', p_data ->> 'name', 'draft_id', p_draft));
  end if;
  return jsonb_build_object('product_id', v_id, 'name', p_data ->> 'name', 'new', v_new);
end $function$;

create or replace function public.biz_save_transfer(p_shop uuid, p_user uuid, p_draft uuid, p_data jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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
  perform public.biz_thaans_move(p_shop, p_user, p_draft, v_product.id, p_data -> 'take',
    case when not v_from.main then v_from.id end, case when not v_to.main then v_to.id end, null, null);
  insert into public.biz_warehouse_moves (shop_id, product_id, from_id, to_id, qty, actor_id, draft_id)
    values (p_shop, v_product.id, v_from.id, v_to.id, v_qty, p_user, p_draft);
  insert into public.biz_changes (shop_id, actor_id, action, details)
    values (p_shop, p_user, 'stock.transferred', jsonb_build_object('name', v_product.name, 'qty', v_qty, 'unit', v_product.base_unit,
      'from', v_from.name, 'to', v_to.name, 'draft_id', p_draft));
  return jsonb_build_object('product_id', v_product.id, 'name', v_product.name, 'count', v_qty, 'unit', v_product.base_unit, 'to', v_to.name);
end $function$;

create or replace function public.biz_save_given_out(p_shop uuid, p_user uuid, p_draft uuid, p_data jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_person uuid := (p_data ->> 'person_id')::uuid;
  v_name text;
  v_need record;
  v_item jsonb;
  v_product public.biz_products;
  v_no integer;
  v_given uuid;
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
        (v_item ->> 'base_qty')::numeric, v_day, p_data ->> 'note', p_user, p_draft) returning id into v_given;
    perform public.biz_thaans_move(p_shop, p_user, p_draft, (v_item ->> 'id')::uuid, v_item -> 'take', null, null, null, v_given);
  end loop;
  insert into public.biz_changes (shop_id, actor_id, action, details)
    values (p_shop, p_user, 'given.out', jsonb_build_object('name', v_name, 'items', p_data -> 'items', 'draft_id', p_draft));
  return jsonb_build_object('person_id', v_person, 'name', v_name, 'count', jsonb_array_length(p_data -> 'items'));
end $function$;

create or replace function public.biz_save_given_back(p_shop uuid, p_user uuid, p_draft uuid, p_data jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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
    -- all of it is back: every thaan of it is
    perform public.biz_thaans_move(p_shop, p_user, p_draft, v_row.product_id, case when (v_take ->> 'qty')::numeric < (v_take ->> 'left')::numeric then v_take -> 'thaans'
      else (select jsonb_agg(jsonb_build_object('thaan', t.id, 'qty', t.remaining, 'before', t.remaining)) from public.biz_thaans t
        where t.shop_id = p_shop and t.given_id = v_row.id and t.remaining > 0) end, null, null, v_row.id, null);
    insert into public.biz_given_moves (shop_id, given_id, what, qty, day, note, actor_id, draft_id)
      values (p_shop, v_row.id, 'back', (v_take ->> 'qty')::numeric, (p_data ->> 'date')::date, p_data ->> 'note', p_user, p_draft);
  end loop;
  select name into v_name from public.biz_people where shop_id = p_shop and id = (p_data ->> 'person_id')::uuid;
  insert into public.biz_changes (shop_id, actor_id, action, details)
    values (p_shop, p_user, 'given.back', jsonb_build_object('name', v_name, 'items', p_data -> 'items', 'draft_id', p_draft));
  return jsonb_build_object('name', v_name, 'count', jsonb_array_length(p_data -> 'items'));
end $function$;

-- What is in stock of these products: every purchase rate, every thaan, what is not divided, and what is held in open orders.
-- Old goods first. The purchase rate is for the owner, managers and accounts; whose order holds goods is for the owner and managers,
-- and for a salesman only when it is his own order.
create or replace function public.biz_stock_parts(p_shop uuid, p_user uuid, p_ids uuid[])
returns jsonb language plpgsql stable set search_path = '' as $$
declare
  v_role text := public.biz_role(p_shop, p_user);
begin
  if v_role is null then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  return (select coalesce(jsonb_object_agg(p.id, jsonb_build_object(
    'stock', p.stock,
    'held', (select coalesce(sum(i.base_qty), 0) from public.biz_order_items i join public.biz_orders o on o.shop_id = i.shop_id and o.id = i.order_id
      where i.shop_id = p_shop and i.product_id = p.id and o.kind = 'order' and o.state = 'open'),
    'orders', case when v_role = 'accounts' then '[]'::jsonb else (select coalesce(jsonb_agg(jsonb_build_object('no', x.no, 'qty', x.qty, 'name', x.name) order by x.no), '[]'::jsonb) from (
        select o.no, sum(i.base_qty) as qty, (select c.name from public.biz_people c where c.shop_id = p_shop and c.id = o.person_id) as name
        from public.biz_order_items i join public.biz_orders o on o.shop_id = i.shop_id and o.id = i.order_id
        where i.shop_id = p_shop and i.product_id = p.id and o.kind = 'order' and o.state = 'open' and (v_role <> 'salesman' or o.actor_id = p_user)
        group by o.no, o.person_id) x) end,
    'groups', (select coalesce(jsonb_agg(jsonb_build_object('qty', g.qty, 'lots', g.lots, 'thaans', g.thaans)
          || case when v_role = 'salesman' then jsonb_build_object('known', g.cost is not null) else jsonb_build_object('cost', g.cost, 'known', g.cost is not null) end order by g.age), '[]'::jsonb)
      from (select l.cost, max(public.biz_lot_age(l)) as age, sum(l.remaining) as qty,
          jsonb_agg(jsonb_build_object('id', l.id, 'seq', l.seq, 'loose', public.biz_lot_loose(l), 'item', l.purchase_item_id) order by l.seq) as lots,
          (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'gaz', t.remaining, 'lot', t.lot_id, 'place_id', t.warehouse_id, 'given_id', t.given_id,
                'place', (select w.name from public.biz_warehouses w where w.shop_id = p_shop and w.id = t.warehouse_id),
                'given', case when v_role in ('owner', 'manager') then (select c.name from public.biz_given v join public.biz_people c on c.shop_id = v.shop_id and c.id = v.person_id
                  where v.shop_id = p_shop and v.id = t.given_id) end) order by t.seq), '[]'::jsonb)
            from public.biz_thaans t where t.lot_id = any (array_agg(l.id)) and t.remaining > 0) as thaans
        from public.biz_stock_lots l where l.shop_id = p_shop and l.product_id = p.id and l.remaining > 0 group by l.cost) g))), '{}'::jsonb)
    from public.biz_products p where p.shop_id = p_shop and p.id = any (p_ids) and p.archived_at is null);
end $$;

-- The owner says how his stock is divided: [{id, groups: [{cost, loose, was, again, thaans: [25, 25]}]}].
-- The quantity, the rate and the value stay exactly the same. "again" is a new division of the thaans that are in the main shop.
create or replace function public.biz_save_thaans(p_shop uuid, p_user uuid, p_draft uuid, p_data jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_item jsonb;
  v_group jsonb;
  v_product public.biz_products;
  v_cost numeric;
  v_loose numeric;
  v_was numeric;
  v_gaz numeric;
  v_need numeric;
  v_lot public.biz_stock_lots;
  v_other public.biz_stock_lots;
  v_count integer := 0;
begin
  if not public.biz_allowed(p_shop, p_user, array['owner', 'manager']) then
    perform public.biz_stop('not_allowed');
  end if;
  for v_item in select i from jsonb_array_elements(p_data -> 'items') i order by i ->> 'id' loop
    select * into v_product from public.biz_products
      where shop_id = p_shop and id = (v_item ->> 'id')::uuid and archived_at is null for update;
    if not found then
      perform public.biz_stop('not_found');
    end if;
    for v_group in select g from jsonb_array_elements(v_item -> 'groups') g loop
      v_cost := (v_group ->> 'cost')::numeric;
      select coalesce(sum(public.biz_lot_loose(l)), 0) into v_loose from public.biz_stock_lots l
        where l.shop_id = p_shop and l.product_id = v_product.id and l.remaining > 0 and l.cost is not distinct from v_cost;
      select coalesce(sum(t.remaining), 0) into v_was from public.biz_thaans t join public.biz_stock_lots l on l.id = t.lot_id
        where t.shop_id = p_shop and t.product_id = v_product.id and t.remaining > 0 and t.warehouse_id is null and t.given_id is null
          and l.cost is not distinct from v_cost;
      if v_loose <> (v_group ->> 'loose')::numeric or v_was <> (v_group ->> 'was')::numeric then
        perform public.biz_stop('changed');
      end if;
      if coalesce((v_group ->> 'again')::boolean, false) then
        update public.biz_thaans t set remaining = 0 from public.biz_stock_lots l
          where l.id = t.lot_id and t.shop_id = p_shop and t.product_id = v_product.id and t.remaining > 0 and t.warehouse_id is null and t.given_id is null
            and l.cost is not distinct from v_cost;
        v_loose := v_loose + v_was;
      end if;
      if (select sum(g::numeric) from jsonb_array_elements_text(v_group -> 'thaans') g) > v_loose then
        perform public.biz_stop('too_little');
      end if;
      for v_gaz in select t.g::numeric from jsonb_array_elements_text(v_group -> 'thaans') with ordinality t(g, n) order by t.n loop
        -- a thaan lies in one lot; goods of the same rate are put together when none has enough
        select * into v_lot from public.biz_stock_lots l
          where l.shop_id = p_shop and l.product_id = v_product.id and l.remaining > 0 and l.cost is not distinct from v_cost
          order by public.biz_lot_loose(l) >= v_gaz desc, case when public.biz_lot_loose(l) >= v_gaz then 0 else -public.biz_lot_loose(l) end, l.seq limit 1 for update;
        v_need := v_gaz - public.biz_lot_loose(v_lot);
        for v_other in select l.* from public.biz_stock_lots l
          where l.shop_id = p_shop and l.product_id = v_product.id and l.remaining > 0 and l.cost is not distinct from v_cost and l.id <> v_lot.id
          order by l.seq for update
        loop
          exit when v_need <= 0;
          v_loose := least(v_need, public.biz_lot_loose(v_other));
          continue when v_loose <= 0;
          update public.biz_stock_lots set remaining = remaining - v_loose where id = v_other.id;
          update public.biz_stock_lots set remaining = remaining + v_loose, qty = greatest(qty, remaining + v_loose) where id = v_lot.id;
          v_need := v_need - v_loose;
        end loop;
        insert into public.biz_thaans (shop_id, product_id, lot_id, qty, remaining, draft_id)
          values (p_shop, v_product.id, v_lot.id, v_gaz, v_gaz, p_draft);
        v_count := v_count + 1;
      end loop;
    end loop;
  end loop;
  insert into public.biz_changes (shop_id, actor_id, action, details)
    values (p_shop, p_user, 'stock.thaans', jsonb_build_object('name', p_data ->> 'name', 'items', p_data -> 'items', 'draft_id', p_draft));
  return jsonb_build_object('name', p_data ->> 'name', 'count', v_count);
end $$;

alter table public.biz_drafts drop constraint biz_drafts_kind_check;
alter table public.biz_drafts add constraint biz_drafts_kind_check check (kind in (
  'product', 'prices', 'adjust', 'count', 'archive', 'import', 'customer', 'sale', 'sale_return',
  'sale_cancel', 'customer_payment', 'supplier', 'purchase', 'purchase_return', 'purchase_cancel', 'supplier_payment', 'expense', 'expense_cancel',
  'money_move', 'owner_money', 'day_closing', 'order', 'order_status', 'quotation', 'rate_list', 'area', 'warehouse',
  'transfer', 'employee', 'attendance', 'staff_advance', 'salary', 'salary_cancel', 'gst', 'style', 'set',
  'exchange', 'given_out', 'given_sold', 'given_back', 'thaans'));

create or replace function public.biz_kind_roles(p_kind text)
 RETURNS text[]
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  select case
    when p_kind in ('product', 'prices', 'adjust', 'count', 'archive', 'import', 'sale_return', 'sale_cancel', 'purchase_cancel',
      'expense_cancel', 'owner_money', 'order_status', 'rate_list', 'area', 'warehouse', 'transfer', 'employee', 'salary_cancel', 'gst', 'style', 'set', 'exchange',
      'given_out', 'given_sold', 'given_back', 'thaans')
      then array['owner', 'manager']
    when p_kind in ('sale', 'customer', 'order', 'quotation') then array['owner', 'manager', 'salesman']
    when p_kind in ('customer_payment', 'supplier', 'purchase', 'purchase_return', 'supplier_payment', 'expense', 'money_move', 'day_closing',
      'attendance', 'staff_advance', 'salary')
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
      when 'thaans' then public.biz_save_thaans(p_shop, p_user, p_draft, v_row.payload)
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
