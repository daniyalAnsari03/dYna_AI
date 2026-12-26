-- dYna Business, "Malik ki nazar", step 3: the record of each person for the reports and the chat.
-- Plan: docs/dYna-Business-Owner-Watch-and-Notifications-Plan.md.
-- Additive: one new function that only reads, and the own limit in biz_my_shop.
begin;
set local lock_timeout = '5s';

-- The same as before, with the discount limit of this person while the shop watches.
create or replace function public.biz_my_shop(p_user uuid)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'shop_id', s.id,
    'shop', jsonb_build_object('name', s.name, 'kind', s.kind, 'city', s.city,
      'currency', s.currency, 'sections', s.sections, 'created_at', s.created_at),
    'me', jsonb_build_object('user_id', m.user_id, 'name', m.name, 'email', m.email, 'role', m.role)
      || case when s.sections ? 'watch' and m.role <> 'owner' then jsonb_build_object('discount_limit', m.discount_limit) else '{}'::jsonb end)
  from public.biz_members m join public.biz_shops s on s.id = m.shop_id
  where m.user_id = p_user and m.removed_at is null
$$;

-- One row per person: what they sold, how far below the normal price, and what they asked for.
-- Bills count on their day and to the one who made them, as in the sales report; money below the
-- normal price counts to the one who gave the price; questions count on the day they were asked.
-- The figures of cancelled bills are only in "cancelled". A manager does not see the own row.
create function public.biz_person_report(p_shop uuid, p_user uuid, p_from date, p_to date, p_zone text, p_member text)
returns jsonb language plpgsql stable set search_path = '' as $$
declare
  v_role text := public.biz_role(p_shop, p_user);
begin
  if coalesce(v_role, '') not in ('owner', 'manager') then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  return (
    with people as (
      select * from public.biz_members m where m.shop_id = p_shop and (v_role = 'owner' or m.user_id <> p_user)),
    sold as (
      select s.seller_id as user_id, sum(s.sales) as sales, coalesce(-sum(s.sales) filter (where s.back), 0) as returned,
        count(distinct s.sale_id) filter (where not s.back) as bills
      from public.biz_sold(p_shop, p_user, p_from, p_to) s group by 1),
    undone as (
      select s.actor_id as user_id, count(*) as cancelled from public.biz_sales s
      where s.shop_id = p_shop and s.kind = 'sale' and s.cancelled_at is not null and s.day between p_from and p_to group by 1),
    low as (
      select c.user_id, count(*) filter (where c.kind <> 'below_cost') as low_bills, sum(c.amount) filter (where c.kind <> 'below_cost') as cut,
        max(c.percent) as most_percent, count(*) filter (where c.kind = 'below_cost') as loss_bills, sum(c.amount) filter (where c.kind = 'below_cost') as loss,
        count(distinct c.sale_id) filter (where c.seen_at is null and (v_role = 'owner' or c.approver_id is distinct from p_user)) as not_checked
      from public.biz_checks c join public.biz_sales s on s.shop_id = c.shop_id and s.id = c.sale_id
      where c.shop_id = p_shop and s.cancelled_at is null and s.day between p_from and p_to group by 1),
    asked as (
      select a.user_id, count(*) as asked, count(*) filter (where a.answer = 'allowed') as allowed, count(*) filter (where a.answer = 'refused') as refused,
        count(*) filter (where a.answer is null and public.biz_ask_state(a) = 'late') as no_answer
      from public.biz_asks a where a.shop_id = p_shop and a.asked_at >= (p_from::timestamp at time zone p_zone)
        and a.asked_at < ((p_to + 1)::timestamp at time zone p_zone) group by 1),
    every as (
      select p.user_id, p.name, p.role, p.removed_at is not null as gone, case when p.role <> 'owner' then p.discount_limit end as discount_limit,
        coalesce(s.bills, 0) as bills, coalesce(s.sales, 0) as sales, coalesce(s.returned, 0) as returned, coalesce(u.cancelled, 0) as cancelled,
        coalesce(l.low_bills, 0) as low_bills, coalesce(l.cut, 0) as cut, l.most_percent, coalesce(l.loss_bills, 0) as loss_bills, coalesce(l.loss, 0) as loss,
        coalesce(l.not_checked, 0) as not_checked, coalesce(a.asked, 0) as asked, coalesce(a.allowed, 0) as allowed, coalesce(a.refused, 0) as refused,
        coalesce(a.no_answer, 0) as no_answer,
        s.user_id is not null or u.user_id is not null or l.user_id is not null or a.user_id is not null as active
      from people p left join sold s using (user_id) left join undone u using (user_id) left join low l using (user_id) left join asked a using (user_id)),
    found as (
      -- people who sell always have a row; others and those who left only when something was there
      select * from every e where (e.active or (not e.gone and e.role in ('manager', 'salesman')))
        and (coalesce(btrim(p_member), '') = '' or strpos(lower(e.name), lower(btrim(p_member))) > 0))
    select jsonb_build_object(
      'members', (select coalesce(jsonb_agg(e.name order by lower(e.name), e.user_id), '[]'::jsonb) from every e where e.active or not e.gone),
      'rows', (select coalesce(jsonb_agg((to_jsonb(f) - 'active') order by f.cut desc, f.sales desc, lower(f.name), f.user_id), '[]'::jsonb) from found f)));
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
