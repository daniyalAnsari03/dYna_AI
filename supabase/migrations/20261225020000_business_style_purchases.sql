-- dYna Business, clothing, step 2: a supplier bill brings new sizes and colours.
-- Plan: docs/dYna-Business-Workspace-Plan.md, "Clothing in detail".
-- biz_save_purchase: a bill without new sizes or colours is saved as before. biz_rate_list_get: names the product of a size or colour.
begin;

create or replace function public.biz_save_purchase(p_shop uuid, p_user uuid, p_draft uuid, p_data jsonb)
returns jsonb language plpgsql set search_path = '' as $$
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

-- a price list says which prices belong to one product in sizes and colours
create or replace function public.biz_rate_list_get(p_shop uuid, p_user uuid, p_list uuid)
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
        || case when p.style_id is null then '{}'::jsonb else jsonb_build_object('style_id', p.style_id,
          'style', (select s.name from public.biz_styles s where s.shop_id = p.shop_id and s.id = p.style_id)) end
        || case when v_role = 'salesman' then '{}'::jsonb else jsonb_build_object('cost', p.last_cost) end order by lower(p.name)), '[]'::jsonb)
      from public.biz_rate_items i join public.biz_products p on p.shop_id = i.shop_id and p.id = i.product_id
      where i.shop_id = p_shop and i.list_id = v_row.id and p.archived_at is null),
    'people', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'area', c.area) order by lower(c.name), c.id), '[]'::jsonb)
      from public.biz_people c where c.shop_id = p_shop and c.rate_list_id = v_row.id and c.archived_at is null));
end $$;

revoke all on function public.biz_save_purchase(uuid, uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.biz_save_purchase(uuid, uuid, uuid, jsonb) to service_role;
revoke all on function public.biz_rate_list_get(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.biz_rate_list_get(uuid, uuid, uuid) to service_role;
notify pgrst, 'reload schema';

commit;
