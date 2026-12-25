-- dYna Business, clothing, step 1: one product in sizes and colours.
-- Plan: docs/dYna-Business-Workspace-Plan.md, "Clothing in detail".
-- Additive: a new table, three empty columns and wider functions. Products that
-- exist keep an empty style_id and look and behave as before.
begin;
set local lock_timeout = '5s';

-- The parent of all sizes and colours of one product. Stock, prices and lots
-- stay with the rows of biz_products.
create table public.biz_styles (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.biz_shops (id),
  name text not null check (name = btrim(name) and char_length(name) between 1 and 80),
  name_key text generated always as (public.biz_fold(name)) stored,
  category_id uuid null,
  -- in the order in which they are shown
  sizes jsonb not null default '[]'::jsonb check (jsonb_typeof(sizes) = 'array'),
  colours jsonb not null default '[]'::jsonb check (jsonb_typeof(colours) = 'array'),
  -- goes up with every change of name, sizes or colours
  rev integer not null default 1,
  created_at timestamptz not null default now(),
  archived_at timestamptz null,
  unique (shop_id, id),
  foreign key (shop_id, category_id) references public.biz_categories (shop_id, id)
);
create unique index biz_styles_name_idx on public.biz_styles (shop_id, lower(name)) where archived_at is null;

alter table public.biz_products
  add column style_id uuid null,
  add column size text null check (size = btrim(size) and char_length(size) between 1 and 12),
  add column colour text null check (colour = btrim(colour) and char_length(colour) between 1 and 24),
  add constraint biz_products_style_fkey foreign key (shop_id, style_id) references public.biz_styles (shop_id, id),
  add constraint biz_products_style_check check (style_id is not null or (size is null and colour is null));
-- XL, XXL and XXXL are compared as they are written, never through biz_fold
create unique index biz_products_style_idx on public.biz_products (shop_id, style_id, lower(coalesce(size, '')), lower(coalesce(colour, '')))
  where archived_at is null and style_id is not null;

-- 1 gaz is 0.9144 metre: three places are too few for a unit
alter table public.biz_product_units alter column contains type numeric(18, 6);

alter table public.biz_styles enable row level security;
revoke all on public.biz_styles from public, anon, authenticated, service_role;
grant select, insert, update on public.biz_styles to service_role;

alter table public.biz_drafts drop constraint biz_drafts_kind_check;
alter table public.biz_drafts add constraint biz_drafts_kind_check check (kind in
  ('product', 'prices', 'adjust', 'count', 'archive', 'import', 'customer', 'sale', 'sale_return', 'sale_cancel', 'customer_payment',
  'supplier', 'purchase', 'purchase_return', 'purchase_cancel', 'supplier_payment', 'expense', 'expense_cancel', 'money_move', 'owner_money', 'day_closing',
  'order', 'order_status', 'quotation', 'rate_list', 'area',
  'warehouse', 'transfer', 'employee', 'attendance', 'staff_advance', 'salary', 'salary_cancel', 'gst', 'style'));

create or replace function public.biz_kind_roles(p_kind text)
returns text[] language sql immutable set search_path = '' as $$
  select case
    when p_kind in ('product', 'prices', 'adjust', 'count', 'archive', 'import', 'sale_return', 'sale_cancel', 'purchase_cancel',
      'expense_cancel', 'owner_money', 'order_status', 'rate_list', 'area', 'warehouse', 'transfer', 'employee', 'salary_cancel', 'gst', 'style')
      then array['owner', 'manager']
    when p_kind in ('sale', 'customer', 'order', 'quotation') then array['owner', 'manager', 'salesman']
    when p_kind in ('customer_payment', 'supplier', 'purchase', 'purchase_return', 'supplier_payment', 'expense', 'money_move', 'day_closing',
      'attendance', 'staff_advance', 'salary')
      then array['owner', 'manager', 'accounts']
    else array[]::text[] end
$$;

-- A size or colour of a style says so; every other product looks as before.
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
$$;

-- A style with all its rows, as the server hands it on.
create function public.biz_style_json(s public.biz_styles, p_role text)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id', s.id, 'name', s.name,
    'category', (select c.name from public.biz_categories c where c.shop_id = s.shop_id and c.id = s.category_id),
    'sizes', s.sizes, 'colours', s.colours, 'rev', s.rev,
    'rows', (select coalesce(jsonb_agg(public.biz_product_json(p, p_role) order by
        -- colours and sizes in the order of the product
        (select min(o.nth) from jsonb_array_elements_text(s.colours) with ordinality o(word, nth) where lower(o.word) = lower(p.colour)),
        (select min(o.nth) from jsonb_array_elements_text(s.sizes) with ordinality o(word, nth) where lower(o.word) = lower(p.size)), p.name), '[]'::jsonb)
      from public.biz_products p where p.shop_id = s.shop_id and p.style_id = s.id and p.archived_at is null))
$$;

create function public.biz_style_get(p_shop uuid, p_user uuid, p_ids uuid[])
returns jsonb language plpgsql stable set search_path = '' as $$
declare
  v_role text := public.biz_role(p_shop, p_user);
begin
  if v_role is null then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  return (select coalesce(jsonb_agg(public.biz_style_json(s, v_role) order by array_position(p_ids, s.id)), '[]'::jsonb)
    from public.biz_styles s where s.shop_id = p_shop and s.id = any (p_ids) and s.archived_at is null);
end $$;

-- Every size, colour and unit this shop has written, for the lists to pick from.
create function public.biz_style_words(p_shop uuid, p_user uuid)
returns jsonb language plpgsql stable set search_path = '' as $$
begin
  if public.biz_role(p_shop, p_user) is null then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  return jsonb_build_object(
    'colours', (select coalesce(jsonb_agg(w.word order by lower(w.word)), '[]'::jsonb) from (
      select min(c) as word from public.biz_styles s, jsonb_array_elements_text(s.colours) c where s.shop_id = p_shop group by lower(c)) w),
    'sizes', (select coalesce(jsonb_agg(w.word order by lower(w.word)), '[]'::jsonb) from (
      select min(z) as word from public.biz_styles s, jsonb_array_elements_text(s.sizes) z where s.shop_id = p_shop group by lower(z)) w),
    'units', (select coalesce(jsonb_agg(w.word order by lower(w.word)), '[]'::jsonb) from (
      select min(p.base_unit) as word from public.biz_products p where p.shop_id = p_shop and p.archived_at is null group by lower(p.base_unit)) w),
    'categories', (select coalesce(jsonb_agg(c.name order by lower(c.name)), '[]'::jsonb) from public.biz_categories c where c.shop_id = p_shop));
end $$;

-- The products page: one row for a style with all its sizes and colours, one for
-- every other product.
create function public.biz_goods_list(
  p_shop uuid, p_user uuid, p_filter text, p_query text, p_category text, p_limit integer, p_offset integer
) returns jsonb language plpgsql stable set search_path = '' as $$
declare
  v_role text := public.biz_role(p_shop, p_user);
  v_key text := public.biz_fold(coalesce(p_query, ''));
begin
  if v_role is null or v_role not in ('owner', 'manager', 'salesman') then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  return (
    with found as materialized (
      select coalesce(p.style_id, p.id) as id, p.style_id is not null as is_style, min(lower(coalesce(s.name, p.name))) as name
      from public.biz_products p
      left join public.biz_styles s on s.shop_id = p.shop_id and s.id = p.style_id
      left join public.biz_categories c on c.shop_id = p.shop_id and c.id = p.category_id
      where p.shop_id = p_shop and p.archived_at is null
        and (coalesce(p_filter, 'all') = 'all'
          or (p_filter = 'low' and p.stock <= coalesce(p.low_stock_at, 0))
          or (p_filter = 'out' and p.stock <= 0))
        and (p_category is null or lower(c.name) = lower(btrim(p_category)))
        and (v_key = '' or strpos(p.name_key, v_key) > 0
          or extensions.word_similarity(v_key, p.name_key) >= 0.6
          or exists (select 1 from public.biz_product_names n
            where n.shop_id = p_shop and n.product_id = p.id and strpos(n.name_key, v_key) > 0))
      group by 1, 2
    )
    select jsonb_build_object(
      'total', (select count(*) from found),
      'rows', (select coalesce(jsonb_agg(case when f.is_style
          then (select public.biz_style_json(s, v_role) from public.biz_styles s where s.shop_id = p_shop and s.id = f.id)
          else (select public.biz_product_json(p, v_role) from public.biz_products p where p.shop_id = p_shop and p.id = f.id) end
          order by f.name, f.id), '[]'::jsonb)
        from (select * from found order by name, id limit least(greatest(p_limit, 1), 5000) offset greatest(p_offset, 0)) f),
      'categories', (select coalesce(jsonb_agg(c.name order by lower(c.name)), '[]'::jsonb) from public.biz_categories c
        where c.shop_id = p_shop and exists (select 1 from public.biz_products p
          where p.shop_id = p_shop and p.category_id = c.id and p.archived_at is null))));
end $$;

-- A style counts once, before the limit: 30 sizes and colours are one answer.
create or replace function public.biz_product_find(p_shop uuid, p_user uuid, p_query text, p_limit integer)
returns jsonb language plpgsql stable set search_path = '' as $$
declare
  v_role text := public.biz_role(p_shop, p_user);
  v_key text := public.biz_fold(coalesce(p_query, ''));
begin
  if v_role is null then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  return jsonb_build_object('rows', (
    select coalesce(jsonb_agg(public.biz_product_json(f.p, v_role) || jsonb_build_object('match', round(f.score::numeric, 2))
      order by f.score desc, (f.p).name), '[]'::jsonb)
    from (
      select g.p, g.score from (
      select p, s.score,
        row_number() over (partition by coalesce(p.style_id, p.id) order by s.score desc, p.stock desc, p.name) as nth
      from public.biz_products p
      cross join lateral (
        select max(case
          when k.key = v_key then 1
          when strpos(k.key, v_key) > 0 then 0.95
          else greatest(extensions.similarity(v_key, k.key), 0.9 * extensions.word_similarity(v_key, k.key),
            0.85 * extensions.word_similarity(k.key, v_key)) end) as score
        from (select p.name_key as key union all
          select n.name_key from public.biz_product_names n where n.shop_id = p_shop and n.product_id = p.id union all
          select y.name_key from public.biz_styles y where y.shop_id = p_shop and y.id = p.style_id) k
        where k.key <> '') s
      where p.shop_id = p_shop and p.archived_at is null and v_key <> '' and s.score >= 0.38
      ) g where g.nth = 1
      order by g.score desc, (g.p).name
      limit least(greatest(p_limit, 1), 20)
    ) f));
end $$;

create or replace function public.biz_product_taken(p_shop uuid, p_user uuid, p_names text[])
returns jsonb language plpgsql stable set search_path = '' as $$
begin
  if public.biz_role(p_shop, p_user) is null then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  return (select coalesce(jsonb_agg(t.name), '[]'::jsonb) from (
    select lower(p.name) as name from public.biz_products p where p.shop_id = p_shop and p.archived_at is null
    union select lower(s.name) from public.biz_styles s where s.shop_id = p_shop and s.archived_at is null) t
    where t.name = any (select lower(btrim(n)) from unnest(p_names) n));
end $$;

-- All movements of a style, each with the name of its size and colour.
create function public.biz_style_history(
  p_shop uuid, p_user uuid, p_style uuid, p_from date, p_to date, p_zone text, p_limit integer
) returns jsonb language plpgsql stable set search_path = '' as $$
declare
  v_role text := public.biz_role(p_shop, p_user);
  v_style public.biz_styles;
  v_start timestamptz := p_from::timestamp at time zone p_zone;
  v_end timestamptz := (p_to + 1)::timestamp at time zone p_zone;
begin
  if v_role is null or v_role not in ('owner', 'manager') then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  select * into v_style from public.biz_styles where shop_id = p_shop and id = p_style;
  if not found then
    return jsonb_build_object('error', 'not_found');
  end if;
  return (
    with moves as (
      select m.*, concat_ws(', ', p.colour, p.size) as part from public.biz_stock_moves m
      join public.biz_products p on p.shop_id = m.shop_id and p.id = m.product_id
      where m.shop_id = p_shop and p.style_id = p_style and m.created_at >= v_start and m.created_at < v_end)
    select jsonb_build_object('name', v_style.name, 'total', (select count(*) from moves),
      'rows', (select coalesce(jsonb_agg(jsonb_build_object('at', m.created_at, 'part', m.part, 'change', m.change, 'stock_after', m.stock_after,
          'reason', m.reason, 'note', m.note, 'by', b.name) order by m.seq desc), '[]'::jsonb)
        from (select * from moves order by seq desc limit least(greatest(p_limit, 1), 200)) m
        join public.biz_members b on b.shop_id = p_shop and b.user_id = m.actor_id)));
end $$;

-- ------------------------------------------------------------------ saving

-- One new row of a style, or the new details of one that is there.
create function public.biz_style_row(p_shop uuid, p_user uuid, p_draft uuid, p_style uuid, p_category uuid, p_data jsonb, p_row jsonb)
returns uuid language plpgsql set search_path = '' as $$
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
  end if;
  return v_id;
end $$;

create function public.biz_save_style(p_shop uuid, p_user uuid, p_draft uuid, p_data jsonb)
returns jsonb language plpgsql set search_path = '' as $$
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
end $$;

create or replace function public.biz_save_adjust(p_shop uuid, p_user uuid, p_draft uuid, p_data jsonb)
returns jsonb language plpgsql set search_path = '' as $$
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
  else
    v_stock := public.biz_stock_out(p_shop, p_user, p_draft, v_old.id, -v_change, p_data ->> 'reason', p_data ->> 'note');
  end if;
  insert into public.biz_changes (shop_id, actor_id, action, details)
    values (p_shop, p_user, 'stock.adjusted', jsonb_build_object('name', v_old.name, 'change', v_change, 'unit', v_old.base_unit,
      'reason', p_data ->> 'reason', 'from', v_old.stock, 'to', v_stock, 'draft_id', p_draft));
  return jsonb_build_object('product_id', v_old.id, 'name', v_old.name, 'stock', v_stock, 'unit', v_old.base_unit);
end $$;

create or replace function public.biz_save_archive(p_shop uuid, p_user uuid, p_draft uuid, p_data jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_old public.biz_products;
  v_style public.biz_styles;
  v_item jsonb;
begin
  if not public.biz_allowed(p_shop, p_user, array['owner', 'manager']) then
    perform public.biz_stop('not_allowed');
  end if;
  if p_data ->> 'style_id' is not null then
    select * into v_style from public.biz_styles
      where shop_id = p_shop and id = (p_data ->> 'style_id')::uuid and archived_at is null for update;
    if not found then
      perform public.biz_stop('not_found');
    end if;
    if v_style.rev <> (p_data ->> 'rev')::integer then
      perform public.biz_stop('changed');
    end if;
    for v_item in select i from jsonb_array_elements(p_data -> 'items') i order by i ->> 'id' loop
      update public.biz_products set archived_at = now(), rev = rev + 1
        where shop_id = p_shop and id = (v_item ->> 'id')::uuid and style_id = v_style.id and archived_at is null
          and stock = (v_item ->> 'stock')::numeric;
      if not found then
        perform public.biz_stop('changed');
      end if;
    end loop;
    update public.biz_styles set archived_at = now(), rev = rev + 1 where id = v_style.id;
    insert into public.biz_changes (shop_id, actor_id, action, details)
      values (p_shop, p_user, 'product.archived', jsonb_build_object('name', v_style.name, 'stock', p_data -> 'stock', 'draft_id', p_draft));
    return jsonb_build_object('name', v_style.name);
  end if;
  select * into v_old from public.biz_products
    where shop_id = p_shop and id = (p_data ->> 'id')::uuid and archived_at is null for update;
  if not found then
    perform public.biz_stop('not_found');
  end if;
  if v_old.stock <> (p_data ->> 'stock')::numeric then
    perform public.biz_stop('changed');
  end if;
  update public.biz_products set archived_at = now(), rev = rev + 1 where id = v_old.id;
  insert into public.biz_changes (shop_id, actor_id, action, details)
    values (p_shop, p_user, 'product.archived', jsonb_build_object('name', v_old.name, 'stock', v_old.stock, 'draft_id', p_draft));
  return jsonb_build_object('name', v_old.name);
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
