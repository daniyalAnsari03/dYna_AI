-- dYna Business: who sold what to whom: the sales of some days with their goods and notes, also of one person of the team only.
begin;

create or replace function public.biz_sold_goods(
  p_shop uuid, p_user uuid, p_from date, p_to date, p_person uuid, p_seller text, p_state text, p_limit integer, p_offset integer
) returns jsonb language plpgsql stable set search_path = '' as $$
declare
  v_role text := public.biz_role(p_shop, p_user);
  v_key text := public.biz_fold(coalesce(p_seller, ''));
  v_ids uuid[];
begin
  if v_role is null then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  -- the person of the team with this name, also when it is spelled a little differently
  if v_key <> '' then
    with near as (
      select m.user_id, case when public.biz_fold(m.name) = v_key then 2 when strpos(public.biz_fold(m.name), v_key) > 0 then 1
        else extensions.similarity(v_key, public.biz_fold(m.name)) end as score
      from public.biz_members m where m.shop_id = p_shop and (v_role <> 'salesman' or m.user_id = p_user)
    )
    select coalesce(array_agg(user_id), array[]::uuid[]) into v_ids from near where score >= 0.38 and score = (select max(score) from near);
  end if;
  return (
    with found as (
      select s.*, p.name as person, m.name as seller
      from public.biz_sales s
      left join public.biz_people p on p.shop_id = s.shop_id and p.id = s.person_id
      join public.biz_members m on m.shop_id = s.shop_id and m.user_id = s.actor_id
      where s.shop_id = p_shop and s.day between p_from and p_to
        and (p_person is null or s.person_id = p_person)
        and (v_ids is null or s.actor_id = any (v_ids))
        and (v_role <> 'salesman' or s.actor_id = p_user)
        and case p_state
          when 'paid' then s.kind = 'sale' and s.cancelled_at is null and s.open_amount = 0
          when 'unpaid' then s.kind = 'sale' and s.cancelled_at is null and s.open_amount > 0
          when 'cancelled' then s.cancelled_at is not null
          else true end
    )
    select jsonb_build_object(
      'sellers', (select coalesce(jsonb_agg(jsonb_build_object('name', m.name, 'role', m.role, 'joined_on', m.joined_at::date, 'here', m.removed_at is null) order by m.joined_at), '[]'::jsonb)
        from public.biz_members m where m.shop_id = p_shop and m.user_id = any (coalesce(v_ids, array[]::uuid[]))),
      'total', (select count(*) from found),
      'sum', (select coalesce(sum(case when kind = 'sale' then total else -total end) filter (where cancelled_at is null), 0) from found),
      'open', (select coalesce(sum(open_amount), 0) from found),
      'rows', (select coalesce(jsonb_agg(jsonb_build_object('no', x.no, 'kind', x.kind, 'day', x.day, 'person_id', x.person_id,
          'person', x.person, 'total', x.total, 'open', x.open_amount, 'due_on', x.due_on, 'cancelled', x.cancelled_at is not null,
          'by', x.seller, 'note', x.note, 'price_kind', x.price_kind, 'paid_now', x.paid_now,
          'items', (select coalesce(jsonb_agg(jsonb_build_object('name', i.name, 'qty', i.qty, 'unit', i.unit, 'base_qty', i.base_qty, 'price', i.price, 'discount', i.discount)
              || coalesce((select jsonb_strip_nulls(jsonb_build_object('base_unit', g.base_unit, 'colour', g.colour)) from public.biz_products g
                where g.shop_id = p_shop and g.id = i.product_id), '{}'::jsonb)
              || case when i.set_no is null then '{}'::jsonb
                else jsonb_build_object('set', jsonb_build_object('id', i.set_id, 'no', i.set_no, 'name', i.set_name, 'qty', i.set_qty, 'price', i.set_price)) end order by i.line), '[]'::jsonb)
            from public.biz_sale_items i where i.shop_id = p_shop and i.sale_id = x.id)) order by x.day desc, x.no desc), '[]'::jsonb)
        from (select * from found order by day desc, no desc
          limit least(greatest(p_limit, 1), 200) offset greatest(p_offset, 0)) x)));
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
