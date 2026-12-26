-- dYna Business, step 4: what happens without anybody pressing anything. Every minute:
-- questions whose ten minutes are over, the night summary, and udhaar that got old.
-- Plan: docs/dYna-Business-Owner-Watch-and-Notifications-Plan.md. Only new functions.
begin;
set local lock_timeout = '5s';

-- The day in figures. The profit is worked out like in the reports.
create function public.biz_day_summary(p_shop uuid, p_user uuid, p_day date)
returns jsonb language plpgsql stable set search_path = '' as $$
declare
  v_day jsonb;
begin
  if coalesce(public.biz_role(p_shop, p_user), '') <> 'owner' then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  v_day := public.biz_profit_report(p_shop, p_user, p_day, p_day, 'none');
  return jsonb_build_object('day', p_day, 'sales', v_day -> 'sales', 'bills', v_day -> 'bills',
    'profit', (v_day ->> 'sales')::numeric - (v_day ->> 'cost')::numeric - (v_day ->> 'expenses')::numeric,
    'complete', (v_day ->> 'unknown_pieces')::numeric = 0,
    -- given on udhaar on this day, and everything customers owe now
    'udhaar', (select coalesce(sum(s.total - s.paid_now), 0) from public.biz_sales s where s.shop_id = p_shop and s.kind = 'sale' and s.day = p_day
      and s.cancelled_at is null and s.person_id is not null),
    'owed', (select coalesce(sum(p.balance), 0) from public.biz_people p where p.shop_id = p_shop and p.kind = 'customer' and p.balance > 0));
end $$;

-- Udhaar that became old after p_after, until p_day: past the promised day, or without
-- one older than 30 days. A bill that was written late counts from the day it was written.
create function public.biz_dues_new(p_shop uuid, p_user uuid, p_kind text, p_after date, p_day date, p_zone text)
returns jsonb language plpgsql stable set search_path = '' as $$
begin
  if coalesce(public.biz_role(p_shop, p_user), '') not in ('owner', 'manager', 'accounts') then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  return (
    with people as (
      select p.id, p.name, abs(p.balance) as owed from public.biz_people p
      where p.shop_id = p_shop and case when p_kind = 'udhaar_old' then p.kind = 'customer' and p.balance > 0 else p.kind = 'supplier' and p.balance < 0 end),
    bills as (
      select s.person_id, s.open_amount as amount, greatest(coalesce(s.due_on + 1, s.day + 31), (s.created_at at time zone p_zone)::date + 1) as old_on from public.biz_sales s
        where p_kind = 'udhaar_old' and s.shop_id = p_shop and s.open_amount > 0 and s.person_id is not null
      union all
      select u.person_id, u.open_amount, greatest(u.day + 31, (u.created_at at time zone p_zone)::date + 1) from public.biz_purchases u
        where p_kind = 'supplier_due' and u.shop_id = p_shop and u.open_amount > 0),
    parts as (
      select b.* from bills b
      union all
      -- what was owed before the first bill; everything a person owes and no bill holds
      select p.id, p.owed - coalesce((select sum(b.amount) from bills b where b.person_id = p.id), 0),
        coalesce((select min(l.day) + 31 from public.biz_ledger l where l.shop_id = p_shop and l.person_id = p.id), p_day + 31)
      from people p where p.owed > coalesce((select sum(b.amount) from bills b where b.person_id = p.id), 0)),
    old as (
      select p.name, sum(x.amount) as amount, bool_or(p_after is null or x.old_on > p_after) as fresh
      from parts x join people p on p.id = x.person_id where x.old_on <= p_day and x.amount > 0 group by p.id, p.name)
    select case when bool_or(fresh) then jsonb_build_object('day', p_day, 'people', count(*) filter (where fresh), 'amount', sum(amount) filter (where fresh),
      'names', (select jsonb_agg(o.name) from (select name from old where fresh order by amount desc, lower(name) limit 3) o)) end from old);
end $$;

-- Everything that depends on the clock. One person's trouble does not stop the others.
-- Answers how many notes may ring now.
create function public.biz_notice_tick(p_now timestamptz)
returns integer language plpgsql set search_path = '' as $$
declare
  a record;
  r record;
  v_local timestamp;
  v_day date;
  v_found jsonb;
  v_kind text;
begin
  -- nobody answered in time; the seller can ask again
  for a in
    select k.* from public.biz_asks k join public.biz_drafts d on d.shop_id = k.shop_id and d.id = k.draft_id
    where k.answer is null and k.asked_at between p_now - interval '40 minutes' and p_now - interval '10 minutes' and d.state = 'open'
      and public.biz_role(k.shop_id, k.user_id) is not null
      and not exists (select 1 from public.biz_asks n where n.shop_id = k.shop_id and n.draft_id = k.draft_id and n.asked_at > k.asked_at)
      and not exists (select 1 from public.biz_notices n where n.shop_id = k.shop_id and n.user_id = k.user_id and n.kind = 'answer' and n.key = k.id::text)
  loop
    begin
      perform public.biz_notice_add(a.shop_id, a.user_id, 'answer', a.id::text,
        jsonb_build_object('ask_id', a.id, 'cut', a.cut, 'percent', a.percent, 'answer', 'late'), p_now);
    exception when others then
      raise warning 'biz_notice_tick, late: %', sqlstate;
    end;
  end loop;

  for r in
    select s.*, m.role from public.biz_notice_settings s join public.biz_members m on m.shop_id = s.shop_id and m.user_id = s.user_id
    where m.removed_at is null and m.role in ('owner', 'manager', 'accounts') order by s.shop_id, s.user_id
  loop
    begin
      v_local := p_now at time zone r.zone;
      -- the night summary, up to two hours late; a time shortly before midnight still belongs to its day
      v_day := case when v_local::time >= r.summary_at then v_local::date else v_local::date - 1 end;
      if r.role = 'owner' and not ('summary' = any (r.off)) and r.summary_day is distinct from v_day and v_local < v_day + r.summary_at + interval '2 hours' then
        -- a shop that nobody uses is left in peace
        if exists (select 1 from public.biz_changes c where c.shop_id = r.shop_id and c.created_at > p_now - interval '7 days') then
          perform public.biz_notice_add(r.shop_id, r.user_id, 'summary', v_day::text, public.biz_day_summary(r.shop_id, r.user_id, v_day), p_now);
        end if;
        update public.biz_notice_settings set summary_day = v_day where shop_id = r.shop_id and user_id = r.user_id;
      end if;
      -- old udhaar, once a day after ten in the morning
      if v_local::time >= '10:00' and r.dues_day is distinct from v_local::date then
        foreach v_kind in array array['udhaar_old', 'supplier_due'] loop
          v_found := public.biz_dues_new(r.shop_id, r.user_id, v_kind, r.dues_day, v_local::date, r.zone);
          if v_found is not null then
            perform public.biz_notice_add(r.shop_id, r.user_id, v_kind, v_local::date::text, v_found, p_now);
          end if;
        end loop;
        update public.biz_notice_settings set dues_day = v_local::date where shop_id = r.shop_id and user_id = r.user_id;
      end if;
    exception when others then
      raise warning 'biz_notice_tick: %', sqlstate;
    end;
  end loop;

  return (select count(*) from public.biz_notices where pushed_at is null and push_due_at <= p_now and tries < 3 and read_at is null
    and (claimed_at is null or claimed_at < p_now - interval '2 minutes') and created_at > p_now - interval '24 hours');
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
