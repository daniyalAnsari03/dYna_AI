-- One existing order owns at most one bill. Historical orders and bills are untouched.
begin;
set local lock_timeout = '5s';

create unique index biz_order_one_bill on public.biz_orders(shop_id, sale_id) where sale_id is not null;
create index biz_delivery_customer on public.biz_sales(shop_id, person_id, created_at)
  where kind = 'sale' and cancelled_at is null;

-- Group by product (each colour/size has its own id), in base units. Neither
-- a rate change nor picking two lots from the same colour changes the goods.
-- Called once for the preview and again AFTER the writer takes the shop lock.
create function public.biz_delivery_match(p_shop uuid, p_user uuid, p_order integer, p_person uuid, p_items jsonb, p_day date)
returns jsonb language plpgsql stable set search_path = '' as $$
declare
  v_role text := public.biz_role(p_shop, p_user);
  v_order public.biz_orders;
  goods jsonb;
  answer jsonb;
begin
  if coalesce(v_role,'') not in ('owner','manager','salesman') or (p_order is not null and v_role = 'salesman') then
    return jsonb_build_object('error','not_allowed');
  end if;
  if p_order is null then
    select jsonb_object_agg(g.id, g.qty) into goods from (
      select x.id, sum(x.base_qty) qty from jsonb_to_recordset(p_items) x(id uuid,base_qty numeric) group by x.id
    ) g;
    select jsonb_build_object(
      'stamp', md5(string_agg(o.id::text || o.state, ',' order by o.id)),
      'order_no', case when count(*) = 1 and v_role <> 'salesman' then max(o.no) end
    ) into answer from public.biz_orders o
    where o.shop_id=p_shop and o.person_id=p_person and o.kind='order'
      and (o.state='open' or (o.state='delivered' and exists (
        select 1 from public.biz_sales s where s.shop_id=p_shop and s.id=o.sale_id and s.cancelled_at is null
          and (s.day=p_day or o.closed_at::date=current_date))))
      and goods = (select jsonb_object_agg(g.product_id,g.qty) from (
        select i.product_id,sum(i.base_qty) qty from public.biz_order_items i
        where i.shop_id=p_shop and i.order_id=o.id group by i.product_id
      ) g);
  else
    select * into v_order from public.biz_orders where shop_id=p_shop and kind='order' and no=p_order;
    if not found then return jsonb_build_object('error','not_found'); end if;
    select jsonb_object_agg(g.product_id,g.qty) into goods from (
      select i.product_id,sum(i.base_qty) qty from public.biz_order_items i
      where i.shop_id=p_shop and i.order_id=v_order.id group by i.product_id
    ) g;
    select jsonb_build_object('bills',coalesce(jsonb_agg(s.no order by s.no),'[]'::jsonb))
    into answer from public.biz_sales s
    join public.biz_drafts d on d.shop_id=s.shop_id and d.id=s.draft_id
    where s.shop_id=p_shop and s.person_id=v_order.person_id and s.kind='sale' and s.cancelled_at is null
      and d.kind='sale' and d.payload->>'separate_from' is null and s.created_at>=v_order.created_at
      and not exists (select 1 from public.biz_orders o where o.shop_id=p_shop and o.sale_id=s.id)
      and goods = (select jsonb_object_agg(g.product_id,g.qty) from (
        select i.product_id,sum(i.base_qty) qty from public.biz_sale_items i
        where i.shop_id=p_shop and i.sale_id=s.id group by i.product_id
      ) g);
  end if;
  return answer;
end $$;
revoke all on function public.biz_delivery_match(uuid,uuid,integer,uuid,jsonb,date) from public,anon,authenticated;
grant execute on function public.biz_delivery_match(uuid,uuid,integer,uuid,jsonb,date) to service_role;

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
  -- A card from before this change has no such field: it saves as it always did.
  if p_data ? 'separate_from' and p_data ->> 'person_id' is not null and exists (
      select 1 from public.biz_drafts d where d.shop_id=p_shop and d.id=p_draft and d.kind='sale'
  ) and (public.biz_delivery_match(p_shop,p_user,null,(p_data->>'person_id')::uuid,p_data->'items',v_day)->>'stamp')
      is distinct from (p_data->>'separate_from') then
    perform public.biz_stop('check_order');
  end if;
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

create or replace function public.biz_save_order_status(p_shop uuid, p_user uuid, p_draft uuid, p_data jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_old public.biz_orders;
  v_sale jsonb;
  v_status text := p_data ->> 'status';
  v_name text;
  candidates jsonb;
  bill public.biz_sales;
  sale jsonb := p_data->'sale';
  v_kind text := sale->>'price_kind';
  link_no integer := (p_data->>'link_sale_no')::integer;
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
    candidates := public.biz_delivery_match(p_shop,p_user,v_old.no,null,null,null)->'bills';
    if link_no is not null then
      -- The bill has already posted. Only the relationship changes.
      select * into bill from public.biz_sales s where s.shop_id=p_shop and s.no=link_no for update;
      if not found or not coalesce(candidates @> jsonb_build_array(link_no),false)
        or bill.kind<>'sale' or bill.cancelled_at is not null or bill.person_id is distinct from v_old.person_id
        or bill.total is distinct from (p_data->>'bill_total')::numeric
        or bill.price_kind is distinct from (p_data->>'bill_rate')
        or bill.open_amount is distinct from (p_data->>'bill_open')::numeric
         or exists (
           select 1 from (
             select product_id, sum(qty) rolls from public.biz_order_items
             where shop_id=p_shop and order_id=v_old.id group by product_id
             having bool_and(lower(unit) in ('thaan','roll','bolt'))
           ) ord join (
             select product_id, sum(qty) rolls from public.biz_sale_items
             where shop_id=p_shop and sale_id=bill.id group by product_id
             having bool_and(lower(unit) in ('thaan','roll','bolt'))
           ) sold using (product_id) where ord.rolls<>sold.rolls
         )
        or bill.returned<>0 or exists(select 1 from public.biz_sales r where r.shop_id=p_shop
          and r.kind='return' and (r.sale_id=bill.id or r.draft_id=bill.draft_id))
      then perform public.biz_stop('bad_link'); end if;
      v_sale := jsonb_build_object('sale_no',bill.no,'total',bill.total);
    else
      if candidates is distinct from '[]'::jsonb then perform public.biz_stop('check_bill'); end if;
      if v_kind is null or v_kind not in ('retail','wholesale')
        or (sale->>'person_id')::uuid is distinct from v_old.person_id
        or coalesce((sale->>'bill_discount')::numeric,0)<>0
        or (v_kind=v_old.price_kind and (sale->>'total')::numeric is distinct from v_old.total)
        or (v_kind<>v_old.price_kind and p_data->>'delivery_rate' is distinct from v_kind)
        or jsonb_array_length(sale->'items') is distinct from
          (select count(*) from public.biz_order_items i where i.shop_id=p_shop and i.order_id=v_old.id)
        or exists (
          select 1 from public.biz_order_items i
          join public.biz_products p on p.shop_id=i.shop_id and p.id=i.product_id
          cross join lateral (select sale->'items'->(i.line-1) item) x
          cross join lateral (select case when v_kind=v_old.price_kind then i.price
            else round((case v_kind when 'wholesale' then p.wholesale else p.retail end)*i.base_qty/i.qty,2) end rate) k
          where i.shop_id=p_shop and i.order_id=v_old.id and (
            i.product_id is distinct from (item->>'id')::uuid or i.base_qty is distinct from (item->>'base_qty')::numeric
            or i.qty is distinct from (item->>'qty')::numeric or i.unit is distinct from item->>'unit'
            or i.discount is distinct from (item->>'discount')::numeric
            or i.set_id is distinct from (item#>>'{set,id}')::uuid
            or i.set_no is distinct from (item#>>'{set,no}')::integer
            or i.set_qty is distinct from (item#>>'{set,qty}')::numeric
            or ((i.set_id is null or v_kind=v_old.price_kind) and (
              k.rate is null or k.rate is distinct from (item->>'price')::numeric
              or (case when v_kind=v_old.price_kind then i.net else round(i.qty*k.rate,2)-i.discount end) is distinct from (item->>'net')::numeric
            ))
          )
        ) or exists (
          select 1 from public.biz_order_items i
          left join public.biz_sets s on s.shop_id=i.shop_id and s.id=i.set_id and s.archived_at is null
          cross join lateral (select sale->'items'->(i.line-1) item) x
          cross join lateral (select case when v_kind=v_old.price_kind then i.set_price
            when v_kind='wholesale' then s.wholesale else s.retail end price) k
          where i.shop_id=p_shop and i.order_id=v_old.id and i.set_id is not null
          group by i.set_no,k.price,i.set_qty
          having k.price is null or bool_or((item#>>'{set,price}')::numeric is distinct from k.price)
            or sum((item->>'net')::numeric) is distinct from round(i.set_qty*k.price,2)
        ) then perform public.biz_stop('changed'); end if;
      if exists (select 1 from public.biz_order_items i join public.biz_products p on p.shop_id=i.shop_id and p.id=i.product_id
          where i.shop_id=p_shop and i.order_id=v_old.id group by p.id,p.stock having sum(i.base_qty)>p.stock)
      then perform public.biz_stop('too_little'); end if;
      v_sale := public.biz_save_sale(p_shop,p_user,p_draft,sale);
    end if;
  end if;
  update public.biz_orders set state = v_status, closed_at = clock_timestamp(), closed_by = p_user,
      sale_id = (select s.id from public.biz_sales s where s.shop_id = p_shop and s.no = (v_sale ->> 'sale_no')::integer)
    where shop_id=p_shop and id = v_old.id;
  insert into public.biz_changes (shop_id, actor_id, action, details)
    values (p_shop, p_user, case when link_no is null then 'order.' || v_status else 'order.linked' end, jsonb_build_object('no', v_old.no, 'name', v_name, 'total', v_old.total,
      'sale_no', (v_sale ->> 'sale_no')::integer, 'bill_total',v_sale->'total','draft_id', p_draft));
  return jsonb_strip_nulls(jsonb_build_object('order_no', v_old.no, 'name', v_name, 'total',coalesce((v_sale->>'total')::numeric,v_old.total), 'sale_no', (v_sale ->> 'sale_no')::integer));
end $$;

-- A replaced delivery card must still be the current one. Price changes
-- never inherit approval from a prior deal.
create or replace function public.biz_draft_add(
  p_shop uuid, p_user uuid, p_draft uuid, p_chat uuid, p_answer uuid, p_kind text,
  p_input jsonb, p_payload jsonb, p_card jsonb, p_hash text, p_replaces uuid
) returns jsonb language plpgsql set search_path = '' as $$
declare
  v_row public.biz_drafts;
begin
  if not public.biz_allowed(p_shop, p_user, public.biz_kind_roles(p_kind)) then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  if p_chat is not null and not exists (select 1 from public.biz_chats c join public.biz_messages m
      on m.shop_id = c.shop_id and m.chat_id = c.id and m.id = p_answer
      where c.shop_id = p_shop and c.id = p_chat and c.user_id = p_user) then
    return jsonb_build_object('error', 'not_found');
  end if;
  if p_replaces is not null and p_kind='order_status' then
    select * into v_row from public.biz_drafts d where d.shop_id=p_shop and d.user_id=p_user and d.id=p_replaces
      and d.chat_id is not distinct from p_chat and d.kind=p_kind and d.state='open'
      and d.created_at>=now()-interval '24 hours' for update;
    if not found then return jsonb_build_object('error','card_differs'); end if;
    -- A refresh or price click must never silently swap the selected rolls.
    -- Another order, or cancelled instead of delivered, is a correction in the chat and not the same deal.
    if v_row.payload->>'order_no'=p_payload->>'order_no' and v_row.payload->>'status'=p_payload->>'status'
       and (v_row.payload->>'link_sale_no') is not distinct from (p_payload->>'link_sale_no')
       and v_row.input->'stock' is not distinct from p_input->'stock' and
       jsonb_path_query_array(v_row.payload,'$.sale.items[*].take') is distinct from
       jsonb_path_query_array(p_payload,'$.sale.items[*].take')
    then return jsonb_build_object('error','choose_thaan'); end if;
  end if;
  insert into public.biz_drafts (id, shop_id, user_id, chat_id, message_id, kind, input, payload, card, hash)
    values (p_draft, p_shop, p_user, p_chat, p_answer, p_kind, p_input, p_payload, p_card, p_hash)
    on conflict (id) do nothing;
  select * into v_row from public.biz_drafts where id = p_draft and shop_id = p_shop and user_id = p_user;
  if not found then
    return jsonb_build_object('error', 'not_found');
  end if;
  if p_replaces is not null then
    if p_kind <> 'order_status' then
      perform public.biz_ask_moves(p_shop, p_user, p_replaces, p_draft);
    end if;
    update public.biz_drafts set state = 'replaced', decided_at = now()
      where id = p_replaces and id <> p_draft and shop_id = p_shop and user_id = p_user
        and chat_id is not distinct from p_chat and state = 'open';
  end if;
  return public.biz_draft_json(v_row);
end $$;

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
    'order_no', (select o.no from public.biz_orders o where o.shop_id=p_shop and o.sale_id=v_sale.id
      and (v_role in ('owner','manager') or o.actor_id=p_user)),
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

-- A cancelled bill takes its delivery back: before, the order stayed delivered with a bill that was not there any more.
create or replace function public.biz_save_sale_cancel(p_shop uuid, p_user uuid, p_draft uuid, p_data jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_sale public.biz_sales;
  v_line public.biz_sale_items;
  v_day date := (p_data ->> 'date')::date;
  v_order integer;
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
  -- the goods are back, so the order that this bill delivered waits again
  update public.biz_orders set state = 'open', sale_id = null, closed_at = null, closed_by = null
    where shop_id = p_shop and sale_id = v_sale.id returning no into v_order;
  insert into public.biz_changes (shop_id, actor_id, action, details)
    values (p_shop, p_user, 'sale.cancelled', jsonb_strip_nulls(
      jsonb_build_object('no', v_sale.no, 'total', v_sale.total, 'reason', p_data ->> 'reason', 'draft_id', p_draft, 'order_no', v_order)));
  return jsonb_strip_nulls(jsonb_build_object('sale_no', v_sale.no, 'total', v_sale.total, 'order_no', v_order));
end $$;

notify pgrst, 'reload schema';
commit;
