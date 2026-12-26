-- dYna Business, the bell (step 3) and its settings (step 4): what happened, for whom,
-- on which devices, and when it may ring.
-- Plan: docs/dYna-Business-Owner-Watch-and-Notifications-Plan.md.
-- Additive: three new tables, and triggers that write a note next to what is saved
-- anyway. A note that cannot be written never stops a sale.
begin;
set local lock_timeout = '5s';

-- One person's own switches. The row is made when the person opens the bell for the first time.
create table public.biz_notice_settings (
  shop_id uuid not null references public.biz_shops (id),
  user_id uuid not null,
  -- the kinds this person does not want
  off text[] not null default array['sale'],
  quiet boolean not null default true,
  quiet_from time not null default '23:00',
  quiet_to time not null default '09:00',
  -- a question for an OK, and its answer, ring also in the quiet hours
  ask_in_quiet boolean not null default true,
  summary_at time not null default '22:00',
  -- the clock of this person
  zone text not null check (char_length(zone) between 1 and 60),
  -- the last day that was summed up, and the last day old udhaar was looked at
  summary_day date null,
  dues_day date null,
  created_at timestamptz not null default now(),
  primary key (shop_id, user_id),
  foreign key (shop_id, user_id) references public.biz_members (shop_id, user_id)
);

-- One browser or phone that may ring. It belongs to who used it last.
create table public.biz_push_devices (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.biz_shops (id),
  user_id uuid not null,
  endpoint text not null unique check (char_length(endpoint) between 10 and 1000),
  p256dh text not null check (char_length(p256dh) between 20 and 200),
  auth text not null check (char_length(auth) between 8 and 100),
  created_at timestamptz not null default now(),
  -- switched off, logged out, or the push service does not know it any more
  gone_at timestamptz null,
  foreign key (shop_id, user_id) references public.biz_members (shop_id, user_id)
);
create index biz_push_devices_user_idx on public.biz_push_devices (shop_id, user_id) where gone_at is null;

create table public.biz_notices (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.biz_shops (id),
  -- who gets it
  user_id uuid not null,
  kind text not null check (kind in ('ask', 'answer', 'cheap_sale', 'stock', 'sale_undone', 'joined', 'summary', 'udhaar_old', 'supplier_due', 'sale')),
  -- one thing is told once
  key text not null check (char_length(key) between 1 and 200),
  details jsonb not null default '{}'::jsonb check (jsonb_typeof(details) = 'object'),
  created_at timestamptz not null default clock_timestamp(),
  read_at timestamptz null,
  -- when it may ring; empty: it only stands in the bell
  push_due_at timestamptz null,
  claimed_at timestamptz null,
  tries integer not null default 0,
  pushed_at timestamptz null,
  unique (shop_id, id),
  unique (shop_id, user_id, kind, key),
  foreign key (shop_id, user_id) references public.biz_members (shop_id, user_id)
);
create index biz_notices_user_idx on public.biz_notices (shop_id, user_id, created_at desc);
create index biz_notices_due_idx on public.biz_notices (push_due_at) where pushed_at is null and push_due_at is not null;

alter table public.biz_notice_settings enable row level security;
alter table public.biz_push_devices enable row level security;
alter table public.biz_notices enable row level security;
revoke all on public.biz_notice_settings, public.biz_push_devices, public.biz_notices from public, anon, authenticated, service_role;
grant select, insert, update on public.biz_notice_settings, public.biz_push_devices to service_role;
grant select, insert on public.biz_notices to service_role;
grant update (details, read_at, push_due_at, claimed_at, tries, pushed_at) on public.biz_notices to service_role;

-- What each role can be told at all. Everything else never reaches it.
create function public.biz_notice_kinds(p_role text)
returns text[] language sql immutable set search_path = '' as $$
  select case p_role
    when 'owner' then array['ask', 'cheap_sale', 'stock', 'sale_undone', 'joined', 'summary', 'udhaar_old', 'supplier_due', 'sale']
    when 'manager' then array['ask', 'answer', 'cheap_sale', 'stock', 'sale_undone', 'udhaar_old', 'supplier_due', 'sale']
    when 'accounts' then array['udhaar_old', 'supplier_due']
    when 'salesman' then array['answer'] else array[]::text[] end
$$;

-- the clock of a shop as long as a person has not said his own
create function public.biz_currency_zone(p_currency text)
returns text language sql immutable set search_path = '' as $$
  select case p_currency when 'PKR' then 'Asia/Karachi' when 'AED' then 'Asia/Dubai' when 'SAR' then 'Asia/Riyadh' when 'INR' then 'Asia/Kolkata'
    when 'BDT' then 'Asia/Dhaka' when 'USD' then 'America/New_York' when 'EUR' then 'Europe/Berlin' when 'GBP' then 'Europe/London' else 'UTC' end
$$;

-- When something may ring. A question and its answer at once; the rest a minute later,
-- so that several of one kind become one; in the quiet hours when they end.
create function public.biz_ring_at(p_kind text, p_now timestamptz, p_quiet boolean, p_from time, p_to time, p_ask_in_quiet boolean, p_zone text)
returns timestamptz language plpgsql stable set search_path = '' as $$
declare
  v_asks boolean := p_kind in ('ask', 'answer');
  v_local timestamp := p_now at time zone p_zone;
  v_time time := (p_now at time zone p_zone)::time;
  v_end timestamp;
begin
  -- the night summary has its own time, which the person chose
  if p_kind = 'summary' then
    return p_now;
  end if;
  if p_quiet and p_from <> p_to and not (v_asks and p_ask_in_quiet)
    and (case when p_from < p_to then v_time >= p_from and v_time < p_to else v_time >= p_from or v_time < p_to end) then
    v_end := v_local::date + p_to;
    return (case when v_end <= v_local then v_end + interval '1 day' else v_end end) at time zone p_zone;
  end if;
  return case when v_asks then p_now else p_now + interval '1 minute' end;
end $$;

-- Tells one person one thing, once. p_user is who gets it.
create function public.biz_notice_add(p_shop uuid, p_user uuid, p_kind text, p_key text, p_details jsonb, p_now timestamptz)
returns void language plpgsql set search_path = '' as $$
declare
  v_role text := public.biz_role(p_shop, p_user);
  v_own public.biz_notice_settings;
  v_zone text;
  v_due timestamptz;
begin
  if v_role is null then
    perform public.biz_stop('not_allowed');
  end if;
  select * into v_own from public.biz_notice_settings where shop_id = p_shop and user_id = p_user;
  if not (p_kind = any (public.biz_notice_kinds(v_role))) or p_kind = any (coalesce(v_own.off, array['sale'])) then
    return;
  end if;
  -- without a phone or browser that rings nothing waits to be sent later
  if exists (select 1 from public.biz_push_devices where shop_id = p_shop and user_id = p_user and gone_at is null) then
    v_zone := coalesce(v_own.zone, (select public.biz_currency_zone(s.currency) from public.biz_shops s where s.id = p_shop));
    v_due := public.biz_ring_at(p_kind, p_now, coalesce(v_own.quiet, true), coalesce(v_own.quiet_from, '23:00'), coalesce(v_own.quiet_to, '09:00'),
      coalesce(v_own.ask_in_quiet, true), v_zone);
  end if;
  insert into public.biz_notices (shop_id, user_id, kind, key, details, created_at, push_due_at)
    values (p_shop, p_user, p_kind, p_key, p_details, p_now, v_due)
    -- a sale below the buy price is two checks and one note
    on conflict (shop_id, user_id, kind, key) do update set details = public.biz_notices.details || excluded.details;
end $$;

-- ------------------------------------------------------------------ what happens in the shop

create function public.biz_on_change()
returns trigger language plpgsql set search_path = '' as $$
declare
  v_kind text := case new.action when 'sale.cancelled' then 'sale_undone' when 'sale.returned' then 'sale_undone'
    when 'member.joined' then 'joined' when 'sale.created' then 'sale' end;
begin
  if v_kind is null then
    return null;
  end if;
  perform public.biz_notice_add(new.shop_id, m.user_id, v_kind, new.id::text,
      (new.details - 'draft_id') || jsonb_build_object('action', new.action,
        'by', (select a.name from public.biz_members a where a.shop_id = new.shop_id and a.user_id = new.actor_id)), new.created_at)
    from public.biz_members m where m.shop_id = new.shop_id and m.removed_at is null and m.role in ('owner', 'manager') and m.user_id <> new.actor_id;
  return null;
exception when others then
  raise warning 'biz_on_change: %', sqlstate;
  return null;
end $$;
create trigger biz_changes_notice after insert on public.biz_changes for each row execute function public.biz_on_change();

create function public.biz_on_check()
returns trigger language plpgsql set search_path = '' as $$
begin
  -- what the owner allowed himself needs no second look
  if new.seen_at is not null then
    return null;
  end if;
  perform public.biz_notice_add(new.shop_id, m.user_id, 'cheap_sale', new.sale_id::text,
      jsonb_build_object('no', (select s.no from public.biz_sales s where s.shop_id = new.shop_id and s.id = new.sale_id),
        'by', (select a.name from public.biz_members a where a.shop_id = new.shop_id and a.user_id = new.user_id))
      || case when new.kind = 'below_cost' then jsonb_build_object('loss', new.amount) else jsonb_build_object('cut', new.amount, 'percent', new.percent) end, new.created_at)
    from public.biz_members m where m.shop_id = new.shop_id and m.removed_at is null and m.role in ('owner', 'manager')
      and m.user_id <> new.user_id and m.user_id is distinct from new.approver_id;
  return null;
exception when others then
  raise warning 'biz_on_check: %', sqlstate;
  return null;
end $$;
create trigger biz_checks_notice after insert on public.biz_checks for each row execute function public.biz_on_check();

create function public.biz_on_ask()
returns trigger language plpgsql set search_path = '' as $$
declare
  v_name text;
begin
  if tg_op = 'INSERT' then
    perform public.biz_notice_add(new.shop_id, m.user_id, 'ask', new.id::text, jsonb_build_object('ask_id', new.id, 'cut', new.cut, 'percent', new.percent,
        'by', (select a.name from public.biz_members a where a.shop_id = new.shop_id and a.user_id = new.user_id)), new.asked_at)
      from public.biz_members m where m.shop_id = new.shop_id and m.removed_at is null and m.role in ('owner', 'manager')
        and public.biz_may_answer(new.shop_id, m.user_id, new.user_id);
  elsif old.answer is null and new.answer is not null then
    select a.name into v_name from public.biz_members a where a.shop_id = new.shop_id and a.user_id = new.answered_by;
    -- the others see that it is answered, and it does not ring any more
    update public.biz_notices n set details = n.details || jsonb_build_object('answer', new.answer, 'answered_by', v_name), push_due_at = null,
        read_at = case when n.user_id = new.answered_by then coalesce(n.read_at, new.answered_at) else n.read_at end
      where n.shop_id = new.shop_id and n.kind = 'ask' and n.key = new.id::text;
    if public.biz_role(new.shop_id, new.user_id) is not null then
      perform public.biz_notice_add(new.shop_id, new.user_id, 'answer', new.id::text,
        jsonb_build_object('ask_id', new.id, 'cut', new.cut, 'percent', new.percent, 'answer', new.answer, 'by', v_name), new.answered_at);
    end if;
  end if;
  return null;
exception when others then
  raise warning 'biz_on_ask: %', sqlstate;
  return null;
end $$;
create trigger biz_asks_notice after insert or update of answer on public.biz_asks for each row execute function public.biz_on_ask();

-- Only when the stock crosses the line, and once a day for one product.
create function public.biz_on_stock()
returns trigger language plpgsql set search_path = '' as $$
declare
  v_state text := case when old.stock > 0 and new.stock <= 0 then 'out'
    when new.stock > 0 and old.stock > new.low_stock_at and new.stock <= new.low_stock_at then 'low' end;
  v_now timestamptz := clock_timestamp();
begin
  if v_state is null or new.archived_at is not null then
    return null;
  end if;
  perform public.biz_notice_add(new.shop_id, m.user_id, 'stock',
      new.id::text || ':' || v_state || ':' || (v_now at time zone (select public.biz_currency_zone(s.currency) from public.biz_shops s where s.id = new.shop_id))::date,
      jsonb_build_object('name', new.name, 'state', v_state, 'stock', new.stock, 'unit', new.base_unit), v_now)
    from public.biz_members m where m.shop_id = new.shop_id and m.removed_at is null and m.role in ('owner', 'manager');
  return null;
exception when others then
  raise warning 'biz_on_stock: %', sqlstate;
  return null;
end $$;
create trigger biz_products_notice after update of stock on public.biz_products for each row
  when (new.stock < old.stock) execute function public.biz_on_stock();

-- ------------------------------------------------------------------ the bell and its settings

create function public.biz_notice_list(p_shop uuid, p_user uuid, p_limit integer, p_offset integer)
returns jsonb language plpgsql stable set search_path = '' as $$
declare
  v_role text := public.biz_role(p_shop, p_user);
begin
  if v_role is null then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  return (
    -- a job that changed takes the old notes of the other job away
    with mine as (select n.* from public.biz_notices n where n.shop_id = p_shop and n.user_id = p_user and n.kind = any (public.biz_notice_kinds(v_role)))
    select jsonb_build_object('unread', (select count(*) from mine where read_at is null), 'total', (select count(*) from mine),
      'rows', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'kind', x.kind, 'details', x.details, 'at', x.created_at, 'read', x.read_at is not null)
          order by x.created_at desc, x.id), '[]'::jsonb)
        from (select * from mine order by created_at desc, id limit least(greatest(p_limit, 0), 100) offset greatest(p_offset, 0)) x)));
end $$;

-- One note, or everything up to now, is read; it does not ring any more.
create function public.biz_notice_read(p_shop uuid, p_user uuid, p_notice uuid)
returns jsonb language plpgsql set search_path = '' as $$
begin
  if public.biz_role(p_shop, p_user) is null then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  update public.biz_notices set read_at = now(), push_due_at = case when pushed_at is null then null else push_due_at end
    where shop_id = p_shop and user_id = p_user and read_at is null and (p_notice is null or id = p_notice);
  return jsonb_build_object('ok', true);
end $$;

create function public.biz_notice_settings_json(s public.biz_notice_settings, p_role text)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('kinds', public.biz_notice_kinds(p_role), 'off', s.off, 'quiet', s.quiet, 'quiet_from', to_char(s.quiet_from, 'HH24:MI'),
    'quiet_to', to_char(s.quiet_to, 'HH24:MI'), 'ask_in_quiet', s.ask_in_quiet, 'summary_at', to_char(s.summary_at, 'HH24:MI'), 'zone', s.zone,
    'devices', (select count(*) from public.biz_push_devices d where d.shop_id = s.shop_id and d.user_id = s.user_id and d.gone_at is null))
$$;

-- The settings of this person; made with the usual values when there are none. Only given fields change.
create function public.biz_notice_set(p_shop uuid, p_user uuid, p_zone text, p_changes jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_role text := public.biz_role(p_shop, p_user);
  v_row public.biz_notice_settings;
begin
  if v_role is null then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  insert into public.biz_notice_settings (shop_id, user_id, zone) values (p_shop, p_user, p_zone)
    on conflict (shop_id, user_id) do update set zone = excluded.zone;
  update public.biz_notice_settings s set
      off = case when p_changes ? 'off' then array(select jsonb_array_elements_text(p_changes -> 'off')) else s.off end,
      quiet = coalesce((p_changes ->> 'quiet')::boolean, s.quiet),
      quiet_from = coalesce((p_changes ->> 'quiet_from')::time, s.quiet_from),
      quiet_to = coalesce((p_changes ->> 'quiet_to')::time, s.quiet_to),
      ask_in_quiet = coalesce((p_changes ->> 'ask_in_quiet')::boolean, s.ask_in_quiet),
      summary_at = coalesce((p_changes ->> 'summary_at')::time, s.summary_at)
    where s.shop_id = p_shop and s.user_id = p_user returning * into v_row;
  -- what still waits to ring follows the new settings
  update public.biz_notices n set push_due_at = case when n.kind = any (v_row.off) then null
      else greatest(n.created_at, public.biz_ring_at(n.kind, clock_timestamp(), v_row.quiet, v_row.quiet_from, v_row.quiet_to, v_row.ask_in_quiet, v_row.zone)) end
    where n.shop_id = p_shop and n.user_id = p_user and n.pushed_at is null and n.push_due_at is not null and p_changes <> '{}'::jsonb;
  return public.biz_notice_settings_json(v_row, v_role);
end $$;

create function public.biz_device_add(p_shop uuid, p_user uuid, p_endpoint text, p_p256dh text, p_auth text)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_new boolean;
begin
  if public.biz_role(p_shop, p_user) is null then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  v_new := not exists (select 1 from public.biz_push_devices where endpoint = p_endpoint and user_id = p_user and gone_at is null);
  insert into public.biz_push_devices (shop_id, user_id, endpoint, p256dh, auth) values (p_shop, p_user, p_endpoint, p_p256dh, p_auth)
    -- another person logged in on this phone: it rings for the new person only
    on conflict (endpoint) do update set shop_id = excluded.shop_id, user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, gone_at = null;
  -- nobody needs more; the oldest ones stop
  update public.biz_push_devices set gone_at = now() where gone_at is null and shop_id = p_shop and user_id = p_user and id in (
    select id from public.biz_push_devices where shop_id = p_shop and user_id = p_user and gone_at is null and endpoint <> p_endpoint
      order by created_at desc offset 9);
  return jsonb_build_object('ok', true, 'new', v_new);
end $$;

create function public.biz_device_off(p_shop uuid, p_user uuid, p_endpoint text)
returns jsonb language plpgsql set search_path = '' as $$
begin
  if public.biz_role(p_shop, p_user) is null then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  update public.biz_push_devices set gone_at = now() where shop_id = p_shop and user_id = p_user and endpoint = p_endpoint and gone_at is null;
  return jsonb_build_object('ok', true);
end $$;

-- ------------------------------------------------------------------ sending; only the server calls these, for all shops

-- Takes what may ring now, so that two servers never send the same. Somebody who left the
-- shop, changed the job or read it already gets nothing; nothing older than a day rings.
create function public.biz_notices_take(p_now timestamptz)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_ids uuid[];
begin
  with due as (
      select n.id from public.biz_notices n
      where n.pushed_at is null and n.push_due_at <= p_now + interval '1 minute' and n.tries < 3 and n.read_at is null
        and (n.claimed_at is null or n.claimed_at < p_now - interval '2 minutes') and n.created_at > p_now - interval '24 hours'
        -- an answer that comes after the ten minutes helps nobody
        and (n.kind <> 'ask' or n.created_at > p_now - interval '10 minutes')
        -- what is due takes along what comes within the next minute, but only with something of its own kind that is due
        and (n.push_due_at <= p_now or (n.kind not in ('ask', 'answer') and exists (select 1 from public.biz_notices o
          where o.shop_id = n.shop_id and o.user_id = n.user_id and o.kind = n.kind and o.pushed_at is null and o.push_due_at <= p_now
            and o.read_at is null and o.tries < 3 and (o.claimed_at is null or o.claimed_at < p_now - interval '2 minutes') and o.created_at > p_now - interval '24 hours')))
        and exists (select 1 from public.biz_members m where m.shop_id = n.shop_id and m.user_id = n.user_id and m.removed_at is null
          and n.kind = any (public.biz_notice_kinds(m.role)))
      order by n.push_due_at limit 500 for update skip locked),
    taken as (update public.biz_notices n set claimed_at = p_now, tries = n.tries + 1 from due where n.id = due.id returning n.id)
  select array_agg(id) into v_ids from taken;
  return (select coalesce(jsonb_agg(jsonb_build_object('user_id', g.user_id, 'kind', g.kind, 'currency', s.currency, 'shop', s.name, 'rows', g.rows,
      'devices', (select coalesce(jsonb_agg(jsonb_build_object('endpoint', d.endpoint, 'p256dh', d.p256dh, 'auth', d.auth)), '[]'::jsonb)
        from public.biz_push_devices d where d.shop_id = g.shop_id and d.user_id = g.user_id and d.gone_at is null)) order by g.first), '[]'::jsonb)
    from (select t.shop_id, t.user_id, t.kind, min(t.created_at) as first,
        jsonb_agg(jsonb_build_object('id', t.id, 'details', t.details, 'at', t.created_at) order by t.created_at) as rows
      from public.biz_notices t where t.id = any (v_ids) group by t.shop_id, t.user_id, t.kind,
        -- a question for an OK never hides behind another one
        case when t.kind in ('ask', 'answer') then t.id end) g
    join public.biz_shops s on s.id = g.shop_id);
end $$;

create function public.biz_notices_sent(p_ids uuid[], p_gone text[], p_now timestamptz)
returns jsonb language plpgsql set search_path = '' as $$
begin
  update public.biz_notices set pushed_at = p_now where id = any (p_ids) and pushed_at is null;
  update public.biz_push_devices set gone_at = p_now where endpoint = any (p_gone) and gone_at is null;
  return jsonb_build_object('ok', true);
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
