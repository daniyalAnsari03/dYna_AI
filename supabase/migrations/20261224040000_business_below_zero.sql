-- dYna Business: a sale may take the stock below zero.
-- Plan: docs/dYna-Business-Workspace-Plan.md, decision 6 ("Stock may go below zero")
-- and section 11 ("the last cost is used and corrected when the purchase is entered").
-- Adds one column. Existing rows stay as they are. Three functions are replaced,
-- the differences are: biz_stock_in and biz_item_back fill what is missing first,
-- biz_save_sale no longer refuses a sale above the stock. All other ways out
-- (damaged, lost, own use) still need the goods to be there.
-- APPLIED to Upgrade_TaskForce on 2026-12-24. Never edit or run it again.
begin;
set local lock_timeout = '5s';

-- True while these pieces were sold and have not come in yet. Always holds:
-- open lots = stock above zero, waiting pieces = stock below zero.
alter table public.biz_item_costs add column waiting boolean not null default false;
create index biz_item_costs_waiting_idx on public.biz_item_costs (shop_id, item_id) where waiting;

-- Goods came in: the pieces that were sold too early get them first, the oldest
-- sale before the others, with the real price. Answers what is left for the shelf.
-- The caller holds the lock on the product.
create function public.biz_cover(p_shop uuid, p_user uuid, p_product uuid, p_qty numeric, p_cost numeric)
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

create or replace function public.biz_stock_in(
  p_shop uuid, p_user uuid, p_draft uuid, p_product uuid, p_qty numeric, p_cost numeric, p_reason text, p_note text
) returns numeric language plpgsql set search_path = '' as $$
declare
  v_stock numeric;
  v_rest numeric;
begin
  if not public.biz_allowed(p_shop, p_user, array['owner', 'manager']) then
    perform public.biz_stop('not_allowed');
  end if;
  update public.biz_products set stock = stock + p_qty, last_cost = coalesce(p_cost, last_cost)
    where shop_id = p_shop and id = p_product returning stock into v_stock;
  if not found then
    perform public.biz_stop('not_found');
  end if;
  v_rest := public.biz_cover(p_shop, p_user, p_product, p_qty, p_cost);
  insert into public.biz_stock_lots (shop_id, product_id, qty, remaining, cost)
    values (p_shop, p_product, p_qty, v_rest, p_cost);
  insert into public.biz_stock_moves (shop_id, product_id, change, stock_after, reason, value, note, actor_id, draft_id)
    values (p_shop, p_product, p_qty, v_stock, p_reason, round(p_qty * p_cost, 2), p_note, p_user, p_draft);
  return v_stock;
end $$;

-- Pieces of one line come back: into new lots, at the price they had cost.
create or replace function public.biz_item_back(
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
    where shop_id = p_shop and item_id = p_item and returned < qty order by waiting desc, seq desc for update
  loop
    exit when v_left <= 0;
    v_take := least(v_left, v_cost.qty - v_cost.returned);
    update public.biz_item_costs set returned = returned + v_take where id = v_cost.id;
    -- pieces that never came in leave no lot behind; the others first fill what is still missing
    if not v_cost.waiting then
      insert into public.biz_stock_lots (shop_id, product_id, qty, remaining, cost)
        values (p_shop, v_item.product_id, v_take,
          public.biz_cover(p_shop, p_user, v_item.product_id, v_take, v_cost.cost), v_cost.cost);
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
