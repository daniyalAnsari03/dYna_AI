-- dYna Business: has this customer an open order with exactly these goods for this day already?
-- A salesman does not see the orders of others. This answers only yes or no: no number, no name, no rate, no writer.
-- Reads only. The owner decided on 2026-12-28 that a salesman hears exactly this much.
begin;

create function public.biz_order_same(p_shop uuid, p_user uuid, p_person uuid, p_for_day date, p_items jsonb)
returns jsonb language plpgsql stable set search_path = '' as $$
begin
  if coalesce(public.biz_role(p_shop, p_user), '') not in ('owner', 'manager', 'salesman') then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  return jsonb_build_object('same', exists (
    select 1 from public.biz_orders o
    where o.shop_id = p_shop and o.person_id = p_person and o.kind = 'order' and o.state = 'open' and o.for_day is not distinct from p_for_day
      and (select coalesce(jsonb_object_agg(g.product_id, g.qty), '{}'::jsonb)
        from (select i.product_id, trim_scale(sum(i.base_qty)) as qty from public.biz_order_items i
          where i.shop_id = p_shop and i.order_id = o.id group by i.product_id) g)
        = (select coalesce(jsonb_object_agg(w.product_id, w.qty), '{}'::jsonb)
          from (select x.product_id, trim_scale(sum(x.base_qty)) as qty
            from jsonb_to_recordset(case when jsonb_typeof(p_items) = 'array' then p_items else '[]'::jsonb end) as x(product_id uuid, base_qty numeric)
            group by x.product_id) w)
  ));
end;
$$;

revoke all on function public.biz_order_same(uuid, uuid, uuid, date, jsonb) from public, anon, authenticated;
grant execute on function public.biz_order_same(uuid, uuid, uuid, date, jsonb) to service_role;

commit;
