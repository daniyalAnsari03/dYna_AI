-- dYna Business, step 1: shops, members, invite links and the change record.
-- Plan: docs/dYna-Business-Workspace-Plan.md, sections 4, 11 and 13.
-- Additive only: new tables and functions, nothing that exists is changed.
--
-- The wall between companies in this file:
--   * every table carries shop_id, and links between tables carry it too;
--   * every function gets shop and user from the server and checks the active
--     membership again in the same transaction;
--   * RLS is on without a policy, and the browser roles have no rights at all.
begin;
set local lock_timeout = '5s';

-- ------------------------------------------------------------------ tables

create table public.biz_shops (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null,
  name text not null check (name = btrim(name) and char_length(name) between 1 and 80),
  kind text not null check (kind in ('retail', 'wholesale', 'both')),
  city text null check (city = btrim(city) and char_length(city) between 1 and 80),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  -- ids of the sections that are on; these three can never be switched off
  sections jsonb not null
    check (jsonb_typeof(sections) = 'array' and sections @> '["sales", "products", "stock"]'::jsonb),
  created_at timestamptz not null default now()
);

-- One row per person and shop. Leaving sets removed_at; joining again uses the
-- same row, so old records keep pointing to the same person.
create table public.biz_members (
  shop_id uuid not null references public.biz_shops (id),
  user_id uuid not null,
  name text not null check (name = btrim(name) and char_length(name) between 1 and 60),
  email text null,
  role text not null check (role in ('owner', 'manager', 'accounts', 'salesman')),
  joined_at timestamptz not null default now(),
  removed_at timestamptz null,
  primary key (shop_id, user_id),
  -- a shop never loses its owner
  check (role <> 'owner' or removed_at is null)
);
-- one business per account
create unique index biz_members_one_active_idx on public.biz_members (user_id) where removed_at is null;
create unique index biz_members_one_owner_idx on public.biz_members (shop_id) where role = 'owner';

create table public.biz_invites (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.biz_shops (id),
  name text not null check (name = btrim(name) and char_length(name) between 1 and 60),
  -- nobody becomes owner through a link
  role text not null check (role in ('manager', 'accounts', 'salesman')),
  -- SHA-256 of the secret in the link; the secret itself is never stored
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  created_by uuid not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at timestamptz null,
  used_by uuid null,
  cancelled_at timestamptz null,
  foreign key (shop_id, created_by) references public.biz_members (shop_id, user_id),
  foreign key (shop_id, used_by) references public.biz_members (shop_id, user_id),
  check ((used_at is null) = (used_by is null)),
  check (used_at is null or cancelled_at is null)
);
create index biz_invites_shop_idx on public.biz_invites (shop_id, created_at);

-- Who changed what and when. Rows are only ever added.
create table public.biz_changes (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.biz_shops (id),
  actor_id uuid not null,
  action text not null check (char_length(action) between 1 and 60),
  details jsonb not null default '{}'::jsonb check (jsonb_typeof(details) = 'object'),
  created_at timestamptz not null default clock_timestamp(),
  foreign key (shop_id, actor_id) references public.biz_members (shop_id, user_id)
);
create index biz_changes_shop_idx on public.biz_changes (shop_id, created_at desc, id);

-- No policies on purpose: only the backend (service role) uses these tables.
alter table public.biz_shops enable row level security;
alter table public.biz_members enable row level security;
alter table public.biz_invites enable row level security;
alter table public.biz_changes enable row level security;

revoke all on public.biz_shops, public.biz_members, public.biz_invites, public.biz_changes
  from public, anon, authenticated, service_role;
-- nothing is ever deleted, and the change record cannot be edited
grant select, insert, update on public.biz_shops, public.biz_members, public.biz_invites to service_role;
grant select, insert on public.biz_changes to service_role;

-- --------------------------------------------------------------- functions
-- Each one answers jsonb. {"error": "..."} means that nothing was changed.

-- Is this person an active member with one of these roles? The row stays
-- locked, so a removal at the same moment waits for the end of the change.
create function public.biz_allowed(p_shop uuid, p_user uuid, p_roles text[])
returns boolean language plpgsql set search_path = '' as $$
begin
  perform 1 from public.biz_members
    where shop_id = p_shop and user_id = p_user and removed_at is null and role = any (p_roles)
    for share;
  return found;
end $$;

create function public.biz_my_shop(p_user uuid)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'shop_id', s.id,
    'shop', jsonb_build_object('name', s.name, 'kind', s.kind, 'city', s.city,
      'currency', s.currency, 'sections', s.sections, 'created_at', s.created_at),
    'me', jsonb_build_object('user_id', m.user_id, 'name', m.name, 'email', m.email, 'role', m.role))
  from public.biz_members m join public.biz_shops s on s.id = m.shop_id
  where m.user_id = p_user and m.removed_at is null
$$;

create function public.biz_create_shop(
  p_user uuid, p_person text, p_email text,
  p_name text, p_kind text, p_city text, p_currency text, p_sections jsonb
) returns jsonb language plpgsql set search_path = '' as $$
declare
  v_shop uuid;
begin
  insert into public.biz_shops (owner_id, name, kind, city, currency, sections)
    values (p_user, p_name, p_kind, p_city, p_currency, p_sections)
    returning id into v_shop;
  insert into public.biz_members (shop_id, user_id, name, email, role)
    values (v_shop, p_user, p_person, p_email, 'owner');
  insert into public.biz_changes (shop_id, actor_id, action, details)
    values (v_shop, p_user, 'shop.created', jsonb_build_object('name', p_name));
  return public.biz_my_shop(p_user);
exception when unique_violation then
  -- already in a business, or pressed twice: the shop row above is gone again
  return jsonb_build_object('error', 'has_business');
end $$;

-- p_changes holds only the fields that should change.
create function public.biz_update_shop(p_shop uuid, p_user uuid, p_changes jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_old public.biz_shops;
  v_new public.biz_shops;
  v_details jsonb;
begin
  if not public.biz_allowed(p_shop, p_user, array['owner']) then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  select * into v_old from public.biz_shops where id = p_shop for update;
  update public.biz_shops set
    name = case when p_changes ? 'name' then p_changes ->> 'name' else name end,
    kind = case when p_changes ? 'kind' then p_changes ->> 'kind' else kind end,
    city = case when p_changes ? 'city' then p_changes ->> 'city' else city end,
    currency = case when p_changes ? 'currency' then p_changes ->> 'currency' else currency end,
    sections = case when p_changes ? 'sections' then p_changes -> 'sections' else sections end
    where id = p_shop returning * into v_new;
  -- {"name": {"from": "A", "to": "B"}}, only what really changed
  select jsonb_object_agg(n.key, jsonb_build_object('from', o.value, 'to', n.value)) into v_details
    from jsonb_each(to_jsonb(v_new)) n join jsonb_each(to_jsonb(v_old)) o on o.key = n.key
    where n.value is distinct from o.value;
  if v_details is not null then
    insert into public.biz_changes (shop_id, actor_id, action, details)
      values (p_shop, p_user, 'shop.updated', v_details);
  end if;
  return public.biz_my_shop(p_user);
end $$;

-- The people of the shop. Emails and open invites are for the owner only.
create function public.biz_team(p_shop uuid, p_user uuid)
returns jsonb language plpgsql stable set search_path = '' as $$
declare
  v_role text;
begin
  select role into v_role from public.biz_members
    where shop_id = p_shop and user_id = p_user and removed_at is null;
  if v_role is null or v_role not in ('owner', 'manager') then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  return jsonb_build_object(
    'members', (
      select coalesce(jsonb_agg(jsonb_build_object('user_id', m.user_id, 'name', m.name,
        'email', case when v_role = 'owner' then m.email end, 'role', m.role, 'joined_at', m.joined_at)
        order by m.role <> 'owner', m.joined_at, m.user_id), '[]'::jsonb)
      from public.biz_members m where m.shop_id = p_shop and m.removed_at is null),
    'invites', (
      select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'name', i.name, 'role', i.role,
        'expires_at', i.expires_at, 'expired', i.expires_at <= now())
        order by i.created_at, i.id), '[]'::jsonb)
      from public.biz_invites i
      where v_role = 'owner' and i.shop_id = p_shop and i.used_at is null and i.cancelled_at is null));
end $$;

create function public.biz_add_invite(p_shop uuid, p_user uuid, p_name text, p_role text, p_token_hash text)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_row public.biz_invites;
begin
  if not public.biz_allowed(p_shop, p_user, array['owner']) then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  insert into public.biz_invites (shop_id, name, role, token_hash, created_by, expires_at)
    values (p_shop, p_name, p_role, p_token_hash, p_user, now() + interval '7 days')
    returning * into v_row;
  insert into public.biz_changes (shop_id, actor_id, action, details)
    values (p_shop, p_user, 'invite.created', jsonb_build_object('name', p_name, 'role', p_role));
  return jsonb_build_object('id', v_row.id, 'name', v_row.name, 'role', v_row.role,
    'expires_at', v_row.expires_at, 'expired', false);
end $$;

-- "Copy link" again, or another role: a new secret takes the place of the old
-- one, so the link that was sent before stops working at once.
create function public.biz_renew_invite(p_shop uuid, p_user uuid, p_invite uuid, p_role text, p_token_hash text)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_row public.biz_invites;
begin
  if not public.biz_allowed(p_shop, p_user, array['owner']) then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  update public.biz_invites
    set token_hash = p_token_hash, role = coalesce(p_role, role), expires_at = now() + interval '7 days'
    where id = p_invite and shop_id = p_shop and used_at is null and cancelled_at is null
    returning * into v_row;
  if not found then
    return jsonb_build_object('error', 'not_found');
  end if;
  insert into public.biz_changes (shop_id, actor_id, action, details)
    values (p_shop, p_user, 'invite.renewed', jsonb_build_object('name', v_row.name, 'role', v_row.role));
  return jsonb_build_object('id', v_row.id, 'name', v_row.name, 'role', v_row.role,
    'expires_at', v_row.expires_at, 'expired', false);
end $$;

create function public.biz_cancel_invite(p_shop uuid, p_user uuid, p_invite uuid)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_row public.biz_invites;
begin
  if not public.biz_allowed(p_shop, p_user, array['owner']) then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  update public.biz_invites set cancelled_at = now()
    where id = p_invite and shop_id = p_shop and used_at is null and cancelled_at is null
    returning * into v_row;
  if not found then
    return jsonb_build_object('error', 'not_found');
  end if;
  insert into public.biz_changes (shop_id, actor_id, action, details)
    values (p_shop, p_user, 'invite.cancelled', jsonb_build_object('name', v_row.name, 'role', v_row.role));
  return jsonb_build_object('ok', true);
end $$;

-- What the Join page may show: the name of the shop and the role, nothing else.
create function public.biz_invite_preview(p_user uuid, p_token_hash text)
returns jsonb language plpgsql stable set search_path = '' as $$
declare
  v_row public.biz_invites;
  v_mine uuid;
begin
  select * into v_row from public.biz_invites
    where token_hash = p_token_hash and used_at is null and cancelled_at is null and expires_at > now();
  if not found then
    return jsonb_build_object('error', 'link_invalid');
  end if;
  select shop_id into v_mine from public.biz_members where user_id = p_user and removed_at is null;
  return jsonb_build_object(
    'shop_name', (select name from public.biz_shops where id = v_row.shop_id),
    'role', v_row.role,
    'state', case when v_mine is null then 'ready'
                  when v_mine = v_row.shop_id then 'already_member'
                  else 'has_business' end);
end $$;

-- Shop, role and name come from the invite, never from the person who joins.
create function public.biz_join(p_user uuid, p_email text, p_token_hash text)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_row public.biz_invites;
  v_mine uuid;
begin
  -- the second of two people with one link waits here and then finds it used
  select * into v_row from public.biz_invites where token_hash = p_token_hash for update;
  if not found or v_row.used_at is not null or v_row.cancelled_at is not null or v_row.expires_at <= now() then
    return jsonb_build_object('error', 'link_invalid');
  end if;
  select shop_id into v_mine from public.biz_members where user_id = p_user and removed_at is null;
  if v_mine is not null then
    -- the link stays open for the person it was made for
    return jsonb_build_object('error',
      case when v_mine = v_row.shop_id then 'already_member' else 'has_business' end);
  end if;
  insert into public.biz_members (shop_id, user_id, name, email, role)
    values (v_row.shop_id, p_user, v_row.name, p_email, v_row.role)
    on conflict (shop_id, user_id) do update
      set name = excluded.name, email = excluded.email, role = excluded.role,
          joined_at = now(), removed_at = null;
  update public.biz_invites set used_at = now(), used_by = p_user where id = v_row.id;
  insert into public.biz_changes (shop_id, actor_id, action, details)
    values (v_row.shop_id, p_user, 'member.joined', jsonb_build_object('name', v_row.name, 'role', v_row.role));
  return public.biz_my_shop(p_user);
exception when unique_violation then
  -- joined another shop at the same moment
  return jsonb_build_object('error', 'has_business');
end $$;

create function public.biz_change_role(p_shop uuid, p_user uuid, p_member uuid, p_role text)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_old public.biz_members;
begin
  if not public.biz_allowed(p_shop, p_user, array['owner']) then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  if p_role is null or p_role not in ('manager', 'accounts', 'salesman') then
    return jsonb_build_object('error', 'owner_fixed');
  end if;
  select * into v_old from public.biz_members
    where shop_id = p_shop and user_id = p_member and removed_at is null for update;
  if not found then
    return jsonb_build_object('error', 'not_found');
  end if;
  if v_old.role = 'owner' then
    return jsonb_build_object('error', 'owner_fixed');
  end if;
  if v_old.role <> p_role then
    update public.biz_members set role = p_role where shop_id = p_shop and user_id = p_member;
    insert into public.biz_changes (shop_id, actor_id, action, details)
      values (p_shop, p_user, 'member.role_changed',
        jsonb_build_object('name', v_old.name, 'from', v_old.role, 'to', p_role));
  end if;
  return jsonb_build_object('ok', true);
end $$;

create function public.biz_remove_member(p_shop uuid, p_user uuid, p_member uuid)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_old public.biz_members;
begin
  if not public.biz_allowed(p_shop, p_user, array['owner']) then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  select * into v_old from public.biz_members
    where shop_id = p_shop and user_id = p_member and removed_at is null for update;
  if not found then
    return jsonb_build_object('error', 'not_found');
  end if;
  if v_old.role = 'owner' then
    return jsonb_build_object('error', 'owner_fixed');
  end if;
  update public.biz_members set removed_at = now() where shop_id = p_shop and user_id = p_member;
  insert into public.biz_changes (shop_id, actor_id, action, details)
    values (p_shop, p_user, 'member.removed', jsonb_build_object('name', v_old.name, 'role', v_old.role));
  return jsonb_build_object('ok', true);
end $$;

create function public.biz_change_list(p_shop uuid, p_user uuid, p_limit integer, p_offset integer)
returns jsonb language plpgsql stable set search_path = '' as $$
begin
  if not exists (select 1 from public.biz_members where shop_id = p_shop and user_id = p_user
      and removed_at is null and role in ('owner', 'manager')) then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  return jsonb_build_object(
    'total', (select count(*) from public.biz_changes where shop_id = p_shop),
    'rows', (
      select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'actor', c.actor, 'action', c.action,
        'details', c.details, 'created_at', c.created_at) order by c.created_at desc, c.id), '[]'::jsonb)
      from (
        select ch.id, ch.action, ch.details, ch.created_at, m.name as actor
        from public.biz_changes ch
        join public.biz_members m on m.shop_id = ch.shop_id and m.user_id = ch.actor_id
        where ch.shop_id = p_shop
        order by ch.created_at desc, ch.id
        limit least(greatest(p_limit, 1), 100) offset greatest(p_offset, 0)
      ) c));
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
