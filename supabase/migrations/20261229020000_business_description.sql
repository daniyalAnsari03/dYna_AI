-- dYna Business: a few words about a product ("soft summer cloth, 58 inch"). Nothing that is there changes.
begin;

alter table public.biz_products add column description text null check (char_length(description) between 1 and 500);
alter table public.biz_styles add column description text null check (char_length(description) between 1 and 500);

create or replace function public.biz_product_json(p biz_products, p_role text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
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
    || case when p.description is null then '{}'::jsonb else jsonb_build_object('description', p.description) end
    || case when p_role in ('owner', 'manager', 'accounts') then jsonb_build_object('cost', p.last_cost) else '{}'::jsonb end
    || case when p.style_id is null then '{}'::jsonb else jsonb_build_object('style_id', p.style_id, 'size', p.size, 'colour', p.colour,
      'style', (select s.name from public.biz_styles s where s.shop_id = p.shop_id and s.id = p.style_id)) end
    -- a quantity only: who has the goods is for the owner and managers
    || coalesce((select jsonb_build_object('with_others', sum(g.base_qty - g.sold - g.back)) from public.biz_given g
      where g.shop_id = p.shop_id and g.product_id = p.id and g.sold + g.back < g.base_qty having count(*) > 0), '{}'::jsonb)
$function$;

create or replace function public.biz_style_json(s biz_styles, p_role text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select jsonb_build_object(
    'id', s.id, 'name', s.name,
    'category', (select c.name from public.biz_categories c where c.shop_id = s.shop_id and c.id = s.category_id),
    'sizes', s.sizes, 'colours', s.colours, 'rev', s.rev, 'description', s.description,
    'rows', (select coalesce(jsonb_agg(public.biz_product_json(p, p_role) order by
        -- colours and sizes in the order of the product
        (select min(o.nth) from jsonb_array_elements_text(s.colours) with ordinality o(word, nth) where lower(o.word) = lower(p.colour)),
        (select min(o.nth) from jsonb_array_elements_text(s.sizes) with ordinality o(word, nth) where lower(o.word) = lower(p.size)), p.name), '[]'::jsonb)
      from public.biz_products p where p.shop_id = s.shop_id and p.style_id = s.id and p.archived_at is null))
$function$;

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
  -- a card that says nothing about the words leaves them
  if p_data ? 'description' then
    update public.biz_products set description = p_data ->> 'description' where shop_id = p_shop and id = v_id;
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

create or replace function public.biz_save_style(p_shop uuid, p_user uuid, p_draft uuid, p_data jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_id uuid := (p_data ->> 'id')::uuid;
  v_new boolean := v_id is null;
  v_old public.biz_styles;
  v_category uuid;
  v_row jsonb;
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
    insert into public.biz_styles (shop_id, name, category_id, sizes, colours)
      values (p_shop, p_data ->> 'name', v_category, p_data -> 'sizes', p_data -> 'colours') returning id into v_id;
  else
    select * into v_old from public.biz_styles where shop_id = p_shop and id = v_id and archived_at is null for update;
    if not found then
      perform public.biz_stop('not_found');
    end if;
    if v_old.rev <> (p_data ->> 'rev')::integer then
      perform public.biz_stop('changed');
    end if;
    update public.biz_styles set name = p_data ->> 'name', category_id = v_category, sizes = p_data -> 'sizes',
      colours = p_data -> 'colours', rev = rev + 1 where id = v_id;
  end if;
  -- a card that says nothing about the words leaves them
  if p_data ? 'description' then
    update public.biz_styles set description = p_data ->> 'description' where shop_id = p_shop and id = v_id;
  end if;
  -- sizes and colours that were taken away go first; the same stock as on the card
  for v_row in select r from jsonb_array_elements(p_data -> 'gone') r order by r ->> 'id' loop
    update public.biz_products set archived_at = now(), rev = rev + 1
      where shop_id = p_shop and id = (v_row ->> 'id')::uuid and style_id = v_id and archived_at is null and stock = (v_row ->> 'stock')::numeric;
    if not found then
      perform public.biz_stop('changed');
    end if;
  end loop;
  for v_row in select r from jsonb_array_elements(p_data -> 'rows') with ordinality x(r, nth) order by r ->> 'id' nulls last, nth loop
    perform public.biz_style_row(p_shop, p_user, p_draft, v_id, v_category, p_data, v_row);
  end loop;
  insert into public.biz_changes (shop_id, actor_id, action, details)
    values (p_shop, p_user, case when v_new then 'product.created' else 'product.updated' end,
      jsonb_build_object('name', p_data ->> 'name', 'draft_id', p_draft));
  return jsonb_build_object('style_id', v_id, 'name', p_data ->> 'name', 'new', v_new);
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
