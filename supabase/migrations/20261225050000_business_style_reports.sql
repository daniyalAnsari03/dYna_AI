-- dYna Business, clothing step 5: which size, colour and set sells best, and which sizes are finished.
-- A shop without sizes and colours gets the same figures as before.
begin;

create or replace function public.biz_sold_label(p_shop uuid, p_user uuid, p_group text, p_day date, p_product uuid, p_person uuid, p_seller uuid)
returns text language plpgsql stable set search_path = '' as $$
begin
  if public.biz_role(p_shop, p_user) is null then
    perform public.biz_stop('not_allowed');
  end if;
  return case p_group
    when 'day' then p_day::text
    when 'month' then to_char(p_day, 'YYYY-MM')
    -- a product in sizes and colours has one name; 'part' is one size and colour of it
    when 'product' then (select coalesce(s.name, p.name) from public.biz_products p
      left join public.biz_styles s on s.shop_id = p.shop_id and s.id = p.style_id where p.shop_id = p_shop and p.id = p_product)
    when 'part' then (select p.name from public.biz_products p where p.shop_id = p_shop and p.id = p_product)
    when 'size' then (select p.size from public.biz_products p where p.shop_id = p_shop and p.id = p_product)
    when 'colour' then (select p.colour from public.biz_products p where p.shop_id = p_shop and p.id = p_product)
    when 'category' then (select c.name from public.biz_products p join public.biz_categories c on c.shop_id = p.shop_id and c.id = p.category_id
      where p.shop_id = p_shop and p.id = p_product)
    when 'customer' then (select p.name from public.biz_people p where p.shop_id = p_shop and p.id = p_person)
    when 'salesman' then (select m.name from public.biz_members m where m.shop_id = p_shop and m.user_id = p_seller) end;
end $$;

create or replace function public.biz_sales_report(p_shop uuid, p_user uuid, p_from date, p_to date, p_group text)
returns jsonb language plpgsql stable set search_path = '' as $$
begin
  if coalesce(public.biz_role(p_shop, p_user), '') not in ('owner', 'manager', 'accounts') then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  if p_group = 'set' then
    -- only full sets; what came back is cut from the bill it was sold on
    return (
      with lines as (
        select s.id as sale_id, i.set_no, i.set_id, i.set_name, i.set_qty, i.net - i.returned_value as sales, i.returned_value as back,
          i.returned_qty / (i.base_qty / i.set_qty) as sets_back
        from public.biz_sales s join public.biz_sale_items i on i.shop_id = s.shop_id and i.sale_id = s.id
        where s.shop_id = p_shop and s.kind = 'sale' and s.cancelled_at is null and s.day between p_from and p_to and i.set_no is not null),
      sets as (select sale_id, set_no, set_id, set_name, max(set_qty) - floor(min(sets_back)) as qty, sum(sales) as sales, sum(back) as back
        from lines group by sale_id, set_no, set_id, set_name)
      select jsonb_build_object(
        'sales', (select coalesce(sum(sales), 0) from sets), 'returned', (select coalesce(sum(back), 0) from sets),
        'bills', (select count(distinct sale_id) from sets),
        'first_day', (select min(day) from public.biz_sales where shop_id = p_shop and cancelled_at is null),
        'rows', (select coalesce(jsonb_agg(jsonb_build_object('label', r.name, 'sales', r.sales, 'bills', r.bills, 'qty', r.qty, 'unit', 'set') order by r.name), '[]'::jsonb)
          from (select max(set_name) as name, sum(sales) as sales, count(distinct sale_id) as bills, sum(qty) as qty
            from sets group by set_id, lower(set_name) limit 5000) r)));
  end if;
  return (
    with sold as materialized (
      select s.*, case p_group when 'product' then (select coalesce(p.style_id, p.id)::text from public.biz_products p where p.shop_id = p_shop and p.id = s.product_id)
          when 'part' then s.product_id::text when 'size' then lower(public.biz_sold_label(p_shop, p_user, p_group, null, s.product_id, null, null))
          when 'colour' then lower(public.biz_sold_label(p_shop, p_user, p_group, null, s.product_id, null, null)) when 'customer' then coalesce(s.person_id::text, '') when 'salesman' then s.seller_id::text
        else public.biz_sold_label(p_shop, p_user, p_group, s.day, s.product_id, s.person_id, s.seller_id) end as key
      from public.biz_sold(p_shop, p_user, p_from, p_to) s)
    select jsonb_build_object(
      'sales', (select coalesce(sum(sales), 0) from sold),
      'returned', (select coalesce(-sum(sales) filter (where back), 0) from sold),
      'bills', (select count(distinct sale_id) from sold where not back),
      'first_day', (select min(day) from public.biz_sales where shop_id = p_shop and cancelled_at is null),
      'rows', (select coalesce(jsonb_agg(jsonb_build_object(
          'label', case p_group when 'day' then r.key when 'month' then r.key when 'category' then r.key
            else public.biz_sold_label(p_shop, p_user, p_group, null, r.product_id, r.person_id, r.seller_id) end,
          'sales', r.sales, 'bills', r.bills,
          -- what is counted in different units cannot be added
          'qty', case when r.units = 1 then r.qty end,
          'unit', case when r.units = 1 then r.unit end)
          order by r.key), '[]'::jsonb)
        from (select key, max(product_id::text)::uuid as product_id, max(person_id::text)::uuid as person_id, max(seller_id::text)::uuid as seller_id,
            sum(sales) as sales, sum(qty) as qty, count(distinct sale_id) filter (where not back) as bills,
            count(distinct unit) as units, max(unit) as unit
          from (select o.*, case when p_group in ('product', 'part', 'size', 'colour') then
              (select p.base_unit from public.biz_products p where p.shop_id = p_shop and p.id = o.product_id) end as unit from sold o) o
          group by key limit 5000) r)));
end $$;

create or replace function public.biz_profit_report(p_shop uuid, p_user uuid, p_from date, p_to date, p_group text)
returns jsonb language plpgsql stable set search_path = '' as $$
begin
  if coalesce(public.biz_role(p_shop, p_user), '') not in ('owner', 'manager') then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  return (
    with sold as materialized (
      select s.*, case p_group when 'product' then (select coalesce(p.style_id, p.id)::text from public.biz_products p where p.shop_id = p_shop and p.id = s.product_id)
          when 'part' then s.product_id::text when 'size' then lower(public.biz_sold_label(p_shop, p_user, p_group, null, s.product_id, null, null))
          when 'colour' then lower(public.biz_sold_label(p_shop, p_user, p_group, null, s.product_id, null, null)) when 'customer' then coalesce(s.person_id::text, '')
        else public.biz_sold_label(p_shop, p_user, p_group, s.day, s.product_id, s.person_id, s.seller_id) end as key
      from public.biz_sold(p_shop, p_user, p_from, p_to) s),
    spent as (select e.* from public.biz_expenses e where e.shop_id = p_shop and e.cancelled_at is null and e.day between p_from and p_to),
    spent_keys as (
      select case p_group when 'day' then e.day::text else to_char(e.day, 'YYYY-MM') end as key, sum(e.amount) as amount
      from spent e where p_group in ('day', 'month') group by 1),
    keys as (
      select key, max(product_id::text)::uuid as product_id, max(person_id::text)::uuid as person_id,
        sum(sales) as sales, sum(cost) as cost, sum(unknown_qty) as unknown_qty from sold group by key)
    select jsonb_build_object(
      'sales', (select coalesce(sum(sales), 0) from sold), 'cost', (select coalesce(sum(cost), 0) from sold),
      'returned', (select coalesce(-sum(sales) filter (where back), 0) from sold),
      'expenses', (select coalesce(sum(amount), 0) from spent),
      'bills', (select count(distinct sale_id) from sold where not back),
      'unknown_pieces', (select coalesce(sum(unknown_qty), 0) from sold),
      'waiting_pieces', (select coalesce(sum(waiting_qty), 0) from sold),
      'unknown_products', (select coalesce(jsonb_agg(n.name order by n.name), '[]'::jsonb) from (
        select distinct coalesce(y.name, p.name) as name from sold s join public.biz_products p on p.shop_id = p_shop and p.id = s.product_id
        left join public.biz_styles y on y.shop_id = p.shop_id and y.id = p.style_id
        where s.unknown_qty > 0 order by 1 limit 20) n),
      'first_day', (select min(d) from (select min(day) as d from public.biz_sales where shop_id = p_shop and cancelled_at is null
        union all select min(day) from public.biz_expenses where shop_id = p_shop and cancelled_at is null) f),
      'expense_kinds', (select coalesce(jsonb_agg(jsonb_build_object('category', k.category, 'sum', k.sum) order by k.sum desc, k.category), '[]'::jsonb)
        from (select category, sum(amount) as sum from spent group by 1) k),
      'rows', case when p_group = 'none' then '[]'::jsonb else (
        select coalesce(jsonb_agg(jsonb_build_object(
          'label', case p_group when 'customer' then (select p.name from public.biz_people p where p.shop_id = p_shop and p.id = r.person_id)
            when 'day' then r.key when 'month' then r.key when 'category' then r.key
            else public.biz_sold_label(p_shop, p_user, p_group, null, r.product_id, null, null) end,
          'sales', r.sales, 'cost', r.cost, 'expenses', r.expenses, 'unknown_pieces', r.unknown_qty) order by r.key), '[]'::jsonb)
        from (select coalesce(k.key, x.key) as key, k.product_id, k.person_id, coalesce(k.sales, 0) as sales, coalesce(k.cost, 0) as cost,
            coalesce(k.unknown_qty, 0) as unknown_qty, case when p_group in ('day', 'month') then coalesce(x.amount, 0) end as expenses
          from keys k full join spent_keys x on x.key = k.key limit 5000) r) end));
end $$;

create or replace function public.biz_overview(p_shop uuid, p_user uuid)
returns jsonb language plpgsql stable set search_path = '' as $$
declare
  v_role text := public.biz_role(p_shop, p_user);
begin
  if v_role is null then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  if v_role = 'accounts' then
    return jsonb_build_object('stock', null);
  end if;
  return jsonb_build_object('stock', (
    select jsonb_build_object(
      -- a product counts once, with all its sizes and colours
      'products', count(distinct coalesce(p.style_id, p.id)),
      'low', count(distinct coalesce(p.style_id, p.id)) filter (where p.stock <= coalesce(p.low_stock_at, 0)),
      'out', count(distinct coalesce(p.style_id, p.id)) filter (where p.stock <= 0),
      'attention', (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'name', a.name, 'stock', a.stock,
          'low_stock_at', a.low_stock_at, 'base_unit', a.base_unit) || case when a.is_style then jsonb_build_object('parts', a.parts) else '{}'::jsonb end
          order by a.stock, lower(a.name)), '[]'::jsonb)
        from (select coalesce(x.style_id, x.id) as id, x.style_id is not null as is_style, coalesce(y.name, x.name) as name, min(x.stock) as stock,
            max(x.low_stock_at) as low_stock_at, x.base_unit,
            jsonb_agg(jsonb_build_object('colour', x.colour, 'size', x.size, 'stock', x.stock) order by x.stock,
              (select min(o.nth) from jsonb_array_elements_text(y.colours) with ordinality o(word, nth) where lower(o.word) = lower(x.colour)),
              (select min(o.nth) from jsonb_array_elements_text(y.sizes) with ordinality o(word, nth) where lower(o.word) = lower(x.size))) as parts
          from public.biz_products x left join public.biz_styles y on y.shop_id = x.shop_id and y.id = x.style_id
          where x.shop_id = p_shop and x.archived_at is null and x.stock <= coalesce(x.low_stock_at, 0)
          group by coalesce(x.style_id, x.id), x.style_id is not null, coalesce(y.name, x.name), x.base_unit
          order by min(x.stock), lower(coalesce(y.name, x.name)) limit 5) a))
      || case when v_role in ('owner', 'manager') then jsonb_build_object(
        'value', (select coalesce(round(sum(l.remaining * l.cost), 2), 0) from public.biz_stock_lots l
          join public.biz_products x on x.shop_id = l.shop_id and x.id = l.product_id
          where l.shop_id = p_shop and l.remaining > 0 and x.archived_at is null),
        -- products whose stock is partly worth an unknown amount
        'value_unknown', (select count(distinct coalesce(x.style_id, x.id)) from public.biz_stock_lots l
          join public.biz_products x on x.shop_id = l.shop_id and x.id = l.product_id
          where l.shop_id = p_shop and l.remaining > 0 and l.cost is null and x.archived_at is null))
        else '{}'::jsonb end
    from public.biz_products p where p.shop_id = p_shop and p.archived_at is null));
end $$;

create or replace function public.biz_stock_report(p_shop uuid, p_user uuid, p_kind text, p_days integer, p_today date, p_zone text)
returns jsonb language plpgsql stable set search_path = '' as $$
begin
  if coalesce(public.biz_role(p_shop, p_user), '') not in ('owner', 'manager') then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  if p_kind in ('value', 'not_selling') then
    return (
      with found as (
        select p.id, coalesce(p.style_id, p.id) as goods, p.name, p.stock, p.base_unit, l.value, l.unknown, coalesce(s.last_day, (p.created_at at time zone p_zone)::date) as since, s.last_day
        from public.biz_products p
        cross join lateral (select coalesce(round(sum(x.remaining * x.cost), 2), 0) as value, coalesce(sum(x.remaining) filter (where x.cost is null), 0) as unknown
          from public.biz_stock_lots x where x.shop_id = p_shop and x.product_id = p.id and x.remaining > 0) l
        cross join lateral (select max(s.day) as last_day from public.biz_sale_items i join public.biz_sales s on s.shop_id = i.shop_id and s.id = i.sale_id
          where i.shop_id = p_shop and i.product_id = p.id and s.kind = 'sale' and s.cancelled_at is null) s
        where p.shop_id = p_shop and p.archived_at is null and p.stock > 0),
      wanted as (select * from found where p_kind = 'value' or since <= p_today - p_days)
      select jsonb_build_object('total', (select count(*) from wanted), 'products', (select count(distinct goods) from wanted), 'value', (select coalesce(sum(value), 0) from wanted),
        'unknown_products', (select count(distinct goods) from wanted where unknown > 0),
        'rows', (select coalesce(jsonb_agg(jsonb_build_object('product_id', w.id, 'name', w.name, 'stock', w.stock, 'base_unit', w.base_unit, 'value', w.value,
            'unknown', w.unknown, 'last_sale', w.last_day, 'since', w.since) order by w.value desc, lower(w.name)), '[]'::jsonb)
          from (select * from wanted order by value desc, lower(name) limit 1000) w)));
  end if;
  return (
    with sold as (
      select s.product_id, sum(s.qty) as in_28, coalesce(sum(s.qty) filter (where s.day > p_today - 7), 0) as in_7
      from public.biz_sold(p_shop, p_user, p_today - 27, p_today) s group by 1 having sum(s.qty) > 0),
    -- a day without goods says nothing about how fast they sell
    days as (
      select s.product_id, count(*) as open_28, count(*) filter (where d.day::date > p_today - 7) as open_7
      from sold s cross join generate_series((p_today - 27)::timestamp, p_today::timestamp, interval '1 day') d(day)
      where coalesce((select m.stock_after > 0 from public.biz_stock_moves m where m.shop_id = p_shop and m.product_id = s.product_id
          and m.created_at < (d.day at time zone p_zone) order by m.seq desc limit 1), false)
        or exists (select 1 from public.biz_stock_moves m where m.shop_id = p_shop and m.product_id = s.product_id
          and m.created_at >= (d.day at time zone p_zone) and m.created_at < ((d.day + interval '1 day') at time zone p_zone)
          and (m.stock_after > 0 or m.change < 0))
      group by 1),
    speeds as (
      select p.id, p.name, p.stock, p.base_unit, s.in_28, s.in_7, coalesce(d.open_28, 0) as open_28,
        s.in_28 / nullif(d.open_28, 0) as slow, greatest(s.in_28 / nullif(d.open_28, 0), s.in_7 / nullif(d.open_7, 0)) as fast
      from sold s join public.biz_products p on p.shop_id = p_shop and p.id = s.product_id and p.archived_at is null
      left join days d on d.product_id = s.product_id),
    wanted as (select *, greatest(stock, 0) / fast as days_left from speeds where open_28 >= 7 and fast > 0 and greatest(stock, 0) / fast <= p_days)
    select jsonb_build_object('total', (select count(*) from wanted),
      'rows', (select coalesce(jsonb_agg(jsonb_build_object('product_id', w.id, 'name', w.name, 'stock', w.stock, 'base_unit', w.base_unit,
          'per_day', round(w.fast, 2), 'days_left', floor(w.days_left), 'need_30', greatest(round(w.slow * 30 - w.stock, 3), 0))
          order by w.days_left, lower(w.name)), '[]'::jsonb)
        from (select * from wanted order by days_left, lower(name) limit 500) w),
      'too_little_history', (select coalesce(jsonb_agg(n.name order by lower(n.name)), '[]'::jsonb)
        from (select name from speeds where open_28 < 7 order by lower(name) limit 100) n)));
end $$;

do $$
declare f text;
begin
  foreach f in array array[
    'public.biz_sold_label(uuid, uuid, text, date, uuid, uuid, uuid)',
    'public.biz_sales_report(uuid, uuid, date, date, text)',
    'public.biz_profit_report(uuid, uuid, date, date, text)',
    'public.biz_overview(uuid, uuid)',
    'public.biz_stock_report(uuid, uuid, text, integer, date, text)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

notify pgrst, 'reload schema';
commit;
