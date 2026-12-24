-- dYna Business, step 2: chats, cards (Allow), files, products and stock.
-- Plan: docs/dYna-Business-Workspace-Plan.md, sections 4, 9, 11 and "Step 2 in detail".
-- Additive only: new tables and functions, nothing that exists is changed.
--
-- The same wall as in step 1: every table carries shop_id, links carry it too,
-- every function checks the active membership again, RLS is on without a policy
-- and the browser roles have no rights.
begin;
set local lock_timeout = '5s';

create extension if not exists pg_trgm with schema extensions;

-- One spelling for names that are written in many ways: "Cheeni 1 kg",
-- "chini 1KG" and "cheeny-1kg" become the same key. Only for searching.
create function public.biz_fold(p_text text)
returns text language sql immutable strict set search_path = '' as $$
  select btrim(regexp_replace(translate(
    replace(replace(replace(replace(replace(replace(
      regexp_replace(
        regexp_replace(
          regexp_replace(lower(normalize(p_text, nfkc)), '[''’`]', '', 'g'),
          '[[:space:]!-/:-@\[-`{-~۔،؟]+', ' ', 'g'),
        '(\d) (kg|g|gm|l|ltr|ml|pcs|pc|inch|ft|m|cm|mm)\M', '\1\2', 'g'),
      'ee', 'i'), 'ea', 'i'), 'oo', 'u'), 'ou', 'u'), 'ph', 'f'), 'ck', 'k'),
    'wqy', 'vki'), '([a-z])\1+', '\1', 'g'))
$$;

-- ------------------------------------------------------------------ chats

create table public.biz_chats (
  -- made by the page, so a message that is sent again does not open a second chat
  id uuid primary key,
  shop_id uuid not null references public.biz_shops (id),
  user_id uuid not null,
  title text not null check (char_length(title) between 1 and 80),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default clock_timestamp(),
  hidden_at timestamptz null,
  unique (shop_id, id),
  foreign key (shop_id, user_id) references public.biz_members (shop_id, user_id)
);
create index biz_chats_person_idx on public.biz_chats (shop_id, user_id, updated_at desc) where hidden_at is null;

create table public.biz_messages (
  id uuid primary key default gen_random_uuid(),
  seq bigint generated always as identity,
  shop_id uuid not null references public.biz_shops (id),
  chat_id uuid not null,
  role text not null check (role in ('user', 'assistant')),
  text text not null default '' check (char_length(text) <= 20000),
  -- tables and figures that were drawn, files that were sent, records that were named
  parts jsonb not null default '{}'::jsonb check (jsonb_typeof(parts) = 'object'),
  status text not null default 'done' check (status in ('running', 'done', 'failed')),
  -- model, tokens and agents of the answer; no names and no figures of the shop
  usage jsonb null,
  created_at timestamptz not null default clock_timestamp(),
  finished_at timestamptz null,
  unique (shop_id, id),
  foreign key (shop_id, chat_id) references public.biz_chats (shop_id, id)
);
create index biz_messages_chat_idx on public.biz_messages (shop_id, chat_id, seq desc);
-- one answer at a time in one chat
create unique index biz_messages_running_idx on public.biz_messages (chat_id) where status = 'running';

create table public.biz_files (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.biz_shops (id),
  user_id uuid not null,
  name text not null check (char_length(name) between 1 and 120),
  mime text not null,
  size_bytes integer not null check (size_bytes > 0),
  -- always inside the folder of the shop
  storage_path text not null unique check (storage_path like 'business/' || shop_id::text || '/%'),
  created_at timestamptz not null default now(),
  unique (shop_id, id),
  foreign key (shop_id, user_id) references public.biz_members (shop_id, user_id)
);

-- A card that waits for Allow. payload is exactly what will be saved.
create table public.biz_drafts (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.biz_shops (id),
  user_id uuid not null,
  -- both empty for a form on a screen
  chat_id uuid null,
  message_id uuid null,
  kind text not null check (kind in ('product', 'prices', 'adjust', 'count', 'archive', 'import')),
  -- what was asked for, to work the card out again when a figure changed
  input jsonb not null,
  payload jsonb not null,
  card jsonb not null,
  hash text not null check (hash ~ '^[0-9a-f]{64}$'),
  state text not null default 'open' check (state in ('open', 'saved', 'denied', 'replaced', 'expired')),
  result jsonb null,
  created_at timestamptz not null default clock_timestamp(),
  decided_at timestamptz null,
  unique (shop_id, id),
  foreign key (shop_id, user_id) references public.biz_members (shop_id, user_id),
  foreign key (shop_id, chat_id) references public.biz_chats (shop_id, id),
  foreign key (shop_id, message_id) references public.biz_messages (shop_id, id),
  check ((state = 'open') = (decided_at is null))
);
create index biz_drafts_message_idx on public.biz_drafts (shop_id, message_id);
create index biz_drafts_chat_idx on public.biz_drafts (shop_id, chat_id, created_at);

-- ------------------------------------------------------- products and stock

create table public.biz_categories (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.biz_shops (id),
  name text not null check (name = btrim(name) and char_length(name) between 1 and 60),
  unique (shop_id, id)
);
create unique index biz_categories_name_idx on public.biz_categories (shop_id, lower(name));

create table public.biz_products (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.biz_shops (id),
  name text not null check (name = btrim(name) and char_length(name) between 1 and 120),
  name_key text generated always as (public.biz_fold(name)) stored,
  category_id uuid null,
  -- stock and prices are always per this unit
  base_unit text not null check (base_unit = btrim(base_unit) and char_length(base_unit) between 1 and 30),
  retail numeric(14, 2) null check (retail >= 0),
  wholesale numeric(14, 2) null check (wholesale >= 0),
  low_stock_at numeric(14, 3) null check (low_stock_at >= 0),
  -- the sum of all moves; changed only together with a move
  stock numeric(14, 3) not null default 0,
  -- newest known purchase price of one base unit; empty when nobody said it
  last_cost numeric(14, 4) null check (last_cost >= 0),
  -- goes up with every change of name, units or prices
  rev integer not null default 1,
  created_at timestamptz not null default now(),
  archived_at timestamptz null,
  unique (shop_id, id),
  foreign key (shop_id, category_id) references public.biz_categories (shop_id, id)
);
create unique index biz_products_name_idx on public.biz_products (shop_id, lower(name)) where archived_at is null;
create index biz_products_key_idx on public.biz_products using gin (name_key extensions.gin_trgm_ops);

create table public.biz_product_units (
  shop_id uuid not null references public.biz_shops (id),
  product_id uuid not null,
  name text not null check (name = btrim(name) and char_length(name) between 1 and 30),
  contains numeric(14, 3) not null check (contains > 0),
  primary key (shop_id, product_id, name),
  foreign key (shop_id, product_id) references public.biz_products (shop_id, id)
);

create table public.biz_product_names (
  shop_id uuid not null references public.biz_shops (id),
  product_id uuid not null,
  name text not null check (name = btrim(name) and char_length(name) between 1 and 80),
  name_key text generated always as (public.biz_fold(name)) stored,
  primary key (shop_id, product_id, name),
  foreign key (shop_id, product_id) references public.biz_products (shop_id, id)
);

-- Goods that came in together at one purchase price. Goods that leave take
-- from the oldest lot first, so profit later uses each piece's own price.
create table public.biz_stock_lots (
  id uuid primary key default gen_random_uuid(),
  seq bigint generated always as identity,
  shop_id uuid not null references public.biz_shops (id),
  product_id uuid not null,
  qty numeric(14, 3) not null check (qty > 0),
  remaining numeric(14, 3) not null check (remaining >= 0 and remaining <= qty),
  -- per base unit; empty means nobody said the price, which is not zero
  cost numeric(14, 4) null check (cost >= 0),
  created_at timestamptz not null default clock_timestamp(),
  foreign key (shop_id, product_id) references public.biz_products (shop_id, id)
);
create index biz_stock_lots_open_idx on public.biz_stock_lots (shop_id, product_id, seq) where remaining > 0;

create table public.biz_stock_moves (
  id uuid primary key default gen_random_uuid(),
  seq bigint generated always as identity,
  shop_id uuid not null references public.biz_shops (id),
  product_id uuid not null,
  change numeric(14, 3) not null check (change <> 0),
  stock_after numeric(14, 3) not null,
  reason text not null check (reason in
    ('opening', 'received', 'damaged', 'lost', 'found', 'own_use', 'expired', 'count')),
  -- what these goods had cost; empty when part of it is not known
  value numeric(16, 2) null,
  note text null check (char_length(note) <= 300),
  actor_id uuid not null,
  draft_id uuid not null,
  created_at timestamptz not null default clock_timestamp(),
  foreign key (shop_id, product_id) references public.biz_products (shop_id, id),
  foreign key (shop_id, actor_id) references public.biz_members (shop_id, user_id),
  foreign key (shop_id, draft_id) references public.biz_drafts (shop_id, id)
);
create index biz_stock_moves_product_idx on public.biz_stock_moves (shop_id, product_id, seq desc);

-- No policies on purpose: only the backend (service role) uses these tables.
do $$
declare
  t text;
begin
  foreach t in array array['biz_chats', 'biz_messages', 'biz_files', 'biz_drafts', 'biz_categories', 'biz_products',
    'biz_product_units', 'biz_product_names', 'biz_stock_lots', 'biz_stock_moves']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated, service_role', t);
    execute format('grant select, insert on public.%I to service_role', t);
  end loop;
end $$;
-- moves, files and categories are only ever added
grant update on public.biz_chats, public.biz_messages, public.biz_drafts, public.biz_products,
  public.biz_stock_lots to service_role;
-- the units and nicknames of a product are written again when it is changed
grant delete on public.biz_product_units, public.biz_product_names to service_role;

-- ------------------------------------------------------------------ helpers

-- Stops everything a card has done so far; biz_draft_save turns it into an answer.
create function public.biz_stop(p_code text, p_about text default '')
returns void language plpgsql set search_path = '' as $$
begin
  raise exception using errcode = 'BZ001', message = p_code, detail = coalesce(p_about, '');
end $$;

create function public.biz_kind_roles(p_kind text)
returns text[] language sql immutable set search_path = '' as $$
  -- every kind of this step belongs to products and stock
  select case when p_kind in ('product', 'prices', 'adjust', 'count', 'archive', 'import')
    then array['owner', 'manager'] else array[]::text[] end
$$;

create function public.biz_role(p_shop uuid, p_user uuid)
returns text language sql stable set search_path = '' as $$
  select role from public.biz_members where shop_id = p_shop and user_id = p_user and removed_at is null
$$;

-- A product as the server hands it on. Purchase prices only for roles that see them.
create function public.biz_product_json(p public.biz_products, p_role text)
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
$$;

-- ------------------------------------------------------------------ reading

create function public.biz_product_find(p_shop uuid, p_user uuid, p_query text, p_limit integer)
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
      select p, s.score
      from public.biz_products p
      cross join lateral (
        select max(case
          when k.key = v_key then 1
          when strpos(k.key, v_key) > 0 then 0.95
          else greatest(extensions.similarity(v_key, k.key), 0.9 * extensions.word_similarity(v_key, k.key),
            0.85 * extensions.word_similarity(k.key, v_key)) end) as score
        from (select p.name_key as key union all
          select n.name_key from public.biz_product_names n where n.shop_id = p_shop and n.product_id = p.id) k
        where k.key <> '') s
      where p.shop_id = p_shop and p.archived_at is null and v_key <> '' and s.score >= 0.38
      order by s.score desc, p.name
      limit least(greatest(p_limit, 1), 20)
    ) f));
end $$;

-- Full details of products by id, for the cards. An unknown id is simply not there.
create function public.biz_product_get(p_shop uuid, p_user uuid, p_ids uuid[])
returns jsonb language plpgsql stable set search_path = '' as $$
declare
  v_role text := public.biz_role(p_shop, p_user);
begin
  if v_role is null then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  return (select coalesce(jsonb_agg(public.biz_product_json(p, v_role)), '[]'::jsonb)
    from public.biz_products p where p.shop_id = p_shop and p.id = any (p_ids) and p.archived_at is null);
end $$;

-- Which of these names are in use already (lower case).
create function public.biz_product_taken(p_shop uuid, p_user uuid, p_names text[])
returns jsonb language plpgsql stable set search_path = '' as $$
begin
  if public.biz_role(p_shop, p_user) is null then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  return (select coalesce(jsonb_agg(lower(p.name)), '[]'::jsonb) from public.biz_products p
    where p.shop_id = p_shop and p.archived_at is null
      and lower(p.name) = any (select lower(btrim(n)) from unnest(p_names) n));
end $$;

create function public.biz_product_list(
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
      select p from public.biz_products p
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
    )
    select jsonb_build_object(
      'total', (select count(*) from found),
      'rows', (select coalesce(jsonb_agg(public.biz_product_json(f.p, v_role) order by lower((f.p).name)), '[]'::jsonb)
        from (select p from found order by lower((p).name)
          limit least(greatest(p_limit, 1), 5000) offset greatest(p_offset, 0)) f),
      'categories', (select coalesce(jsonb_agg(c.name order by lower(c.name)), '[]'::jsonb) from public.biz_categories c
        where c.shop_id = p_shop and exists (select 1 from public.biz_products p
          where p.shop_id = p_shop and p.category_id = c.id and p.archived_at is null))));
end $$;

-- p_from and p_to are days in the time zone of the person.
create function public.biz_stock_history(
  p_shop uuid, p_user uuid, p_product uuid, p_from date, p_to date, p_zone text, p_limit integer
) returns jsonb language plpgsql stable set search_path = '' as $$
declare
  v_role text := public.biz_role(p_shop, p_user);
  v_product public.biz_products;
  v_start timestamptz := p_from::timestamp at time zone p_zone;
  v_end timestamptz := (p_to + 1)::timestamp at time zone p_zone;
begin
  if v_role is null or v_role not in ('owner', 'manager') then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  select * into v_product from public.biz_products where shop_id = p_shop and id = p_product;
  if not found then
    return jsonb_build_object('error', 'not_found');
  end if;
  return jsonb_build_object(
    'product', public.biz_product_json(v_product, v_role),
    'total', (select count(*) from public.biz_stock_moves m
      where m.shop_id = p_shop and m.product_id = p_product and m.created_at >= v_start and m.created_at < v_end),
    'rows', (select coalesce(jsonb_agg(jsonb_build_object('at', m.created_at, 'change', m.change, 'stock_after', m.stock_after,
        'reason', m.reason, 'note', m.note, 'by', b.name) order by m.seq desc), '[]'::jsonb)
      from (select * from public.biz_stock_moves m
        where m.shop_id = p_shop and m.product_id = p_product and m.created_at >= v_start and m.created_at < v_end
        order by m.seq desc limit least(greatest(p_limit, 1), 200)) m
      join public.biz_members b on b.shop_id = m.shop_id and b.user_id = m.actor_id));
end $$;

-- The figures of products and stock. Accounts does not see stock, a salesman no value.
create function public.biz_overview(p_shop uuid, p_user uuid)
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
      'products', count(*),
      'low', count(*) filter (where p.stock <= coalesce(p.low_stock_at, 0)),
      'out', count(*) filter (where p.stock <= 0),
      'attention', (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'name', a.name, 'stock', a.stock,
          'low_stock_at', a.low_stock_at, 'base_unit', a.base_unit) order by a.stock, lower(a.name)), '[]'::jsonb)
        from (select * from public.biz_products x where x.shop_id = p_shop and x.archived_at is null
          and x.stock <= coalesce(x.low_stock_at, 0) order by x.stock, lower(x.name) limit 5) a))
      || case when v_role in ('owner', 'manager') then jsonb_build_object(
        'value', (select coalesce(round(sum(l.remaining * l.cost), 2), 0) from public.biz_stock_lots l
          join public.biz_products x on x.shop_id = l.shop_id and x.id = l.product_id
          where l.shop_id = p_shop and l.remaining > 0 and x.archived_at is null),
        -- products whose stock is partly worth an unknown amount
        'value_unknown', (select count(distinct l.product_id) from public.biz_stock_lots l
          join public.biz_products x on x.shop_id = l.shop_id and x.id = l.product_id
          where l.shop_id = p_shop and l.remaining > 0 and l.cost is null and x.archived_at is null))
        else '{}'::jsonb end
    from public.biz_products p where p.shop_id = p_shop and p.archived_at is null));
end $$;

-- ------------------------------------------------------------------ chats

create function public.biz_chat_start(
  p_shop uuid, p_user uuid, p_chat uuid, p_message uuid, p_title text, p_text text, p_files uuid[]
) returns jsonb language plpgsql set search_path = '' as $$
declare
  v_answer uuid;
  v_files jsonb;
begin
  if not public.biz_allowed(p_shop, p_user, array['owner', 'manager', 'accounts', 'salesman']) then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  insert into public.biz_chats (id, shop_id, user_id, title) values (p_chat, p_shop, p_user, p_title)
    on conflict (id) do nothing;
  perform 1 from public.biz_chats
    where id = p_chat and shop_id = p_shop and user_id = p_user and hidden_at is null for update;
  if not found then
    return jsonb_build_object('error', 'not_found');
  end if;
  if exists (select 1 from public.biz_messages where id = p_message) then
    return jsonb_build_object('error', 'already_sent');
  end if;
  -- an answer that was cut off does not close the chat for ever
  update public.biz_messages set status = 'failed', finished_at = now()
    where shop_id = p_shop and chat_id = p_chat and status = 'running' and created_at < now() - interval '4 minutes';
  if exists (select 1 from public.biz_messages where shop_id = p_shop and chat_id = p_chat and status = 'running') then
    return jsonb_build_object('error', 'busy');
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'name', f.name)), '[]'::jsonb) into v_files
    from public.biz_files f where f.shop_id = p_shop and f.user_id = p_user and f.id = any (p_files);
  if jsonb_array_length(v_files) <> cardinality(p_files) then
    return jsonb_build_object('error', 'not_found');
  end if;
  insert into public.biz_messages (id, shop_id, chat_id, role, text, parts, finished_at)
    values (p_message, p_shop, p_chat, 'user', p_text, jsonb_build_object('files', v_files), now());
  insert into public.biz_messages (shop_id, chat_id, role, status) values (p_shop, p_chat, 'assistant', 'running')
    returning id into v_answer;
  update public.biz_chats set updated_at = clock_timestamp() where id = p_chat;
  return jsonb_build_object('answer_id', v_answer);
end $$;

create function public.biz_chat_finish(
  p_shop uuid, p_user uuid, p_answer uuid, p_text text, p_parts jsonb, p_status text, p_usage jsonb
) returns jsonb language plpgsql set search_path = '' as $$
begin
  if not public.biz_allowed(p_shop, p_user, array['owner', 'manager', 'accounts', 'salesman']) then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  update public.biz_messages m set text = p_text, parts = p_parts, status = p_status, usage = p_usage, finished_at = now()
    where m.id = p_answer and m.shop_id = p_shop and m.role = 'assistant' and m.finished_at is null
      and exists (select 1 from public.biz_chats c where c.id = m.chat_id and c.shop_id = p_shop and c.user_id = p_user);
  if not found then
    return jsonb_build_object('error', 'not_found');
  end if;
  return jsonb_build_object('ok', true);
end $$;

create function public.biz_chat_list(p_shop uuid, p_user uuid, p_limit integer, p_offset integer)
returns jsonb language plpgsql stable set search_path = '' as $$
begin
  if public.biz_role(p_shop, p_user) is null then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  return jsonb_build_object(
    'total', (select count(*) from public.biz_chats where shop_id = p_shop and user_id = p_user and hidden_at is null),
    'rows', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'title', c.title, 'updated_at', c.updated_at)
        order by c.updated_at desc, c.id), '[]'::jsonb)
      from (select * from public.biz_chats where shop_id = p_shop and user_id = p_user and hidden_at is null
        order by updated_at desc, id limit least(greatest(p_limit, 1), 100) offset greatest(p_offset, 0)) c));
end $$;

-- The newest messages of an own chat, oldest first, with their cards.
create function public.biz_chat_read(p_shop uuid, p_user uuid, p_chat uuid, p_limit integer, p_before bigint)
returns jsonb language plpgsql stable set search_path = '' as $$
declare
  v_chat public.biz_chats;
begin
  if public.biz_role(p_shop, p_user) is null then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  select * into v_chat from public.biz_chats
    where id = p_chat and shop_id = p_shop and user_id = p_user and hidden_at is null;
  if not found then
    return jsonb_build_object('error', 'not_found');
  end if;
  return (
    with latest as materialized (
      select * from public.biz_messages m
      where m.shop_id = p_shop and m.chat_id = p_chat and (p_before is null or m.seq < p_before)
      order by m.seq desc limit least(greatest(p_limit, 1), 100))
    select jsonb_build_object('id', v_chat.id, 'title', v_chat.title,
      'more', exists (select 1 from public.biz_messages m where m.shop_id = p_shop and m.chat_id = p_chat
        and m.seq < (select min(l.seq) from latest l)),
      'messages', (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'seq', l.seq, 'role', l.role, 'text', l.text,
          'parts', l.parts, 'created_at', l.created_at,
          'status', case when l.status = 'running' and l.created_at < now() - interval '4 minutes' then 'failed' else l.status end,
          'cards', (select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'kind', d.kind, 'card', d.card, 'hash', d.hash,
              'state', case when d.state = 'open' and d.created_at < now() - interval '24 hours' then 'expired' else d.state end,
              'result', d.result) order by d.created_at, d.id), '[]'::jsonb)
            from public.biz_drafts d where d.shop_id = p_shop and d.user_id = p_user and d.message_id = l.id))
        order by l.seq), '[]'::jsonb) from latest l)));
end $$;

-- Taken off the list; the messages stay for the record of the saved cards.
create function public.biz_chat_hide(p_shop uuid, p_user uuid, p_chat uuid)
returns jsonb language plpgsql set search_path = '' as $$
begin
  if not public.biz_allowed(p_shop, p_user, array['owner', 'manager', 'accounts', 'salesman']) then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  update public.biz_chats set hidden_at = now()
    where id = p_chat and shop_id = p_shop and user_id = p_user and hidden_at is null;
  if not found then
    return jsonb_build_object('error', 'not_found');
  end if;
  update public.biz_drafts set state = 'denied', decided_at = now()
    where shop_id = p_shop and user_id = p_user and chat_id = p_chat and state = 'open';
  return jsonb_build_object('ok', true);
end $$;

create function public.biz_file_add(
  p_shop uuid, p_user uuid, p_file uuid, p_name text, p_mime text, p_size integer, p_path text
) returns jsonb language plpgsql set search_path = '' as $$
begin
  if not public.biz_allowed(p_shop, p_user, array['owner', 'manager']) then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  insert into public.biz_files (id, shop_id, user_id, name, mime, size_bytes, storage_path)
    values (p_file, p_shop, p_user, p_name, p_mime, p_size, p_path);
  return jsonb_build_object('id', p_file, 'name', p_name);
end $$;

-- A file belongs to the private chat of the person who sent it.
create function public.biz_file_get(p_shop uuid, p_user uuid, p_file uuid)
returns jsonb language plpgsql stable set search_path = '' as $$
declare
  v_row public.biz_files;
begin
  if public.biz_role(p_shop, p_user) is null then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  select * into v_row from public.biz_files where id = p_file and shop_id = p_shop and user_id = p_user;
  if not found then
    return jsonb_build_object('error', 'not_found');
  end if;
  return jsonb_build_object('id', v_row.id, 'name', v_row.name, 'mime', v_row.mime, 'path', v_row.storage_path);
end $$;

-- ------------------------------------------------- saving, only behind a card
-- These run only inside biz_draft_save. Each checks the role itself again.

create function public.biz_stock_in(
  p_shop uuid, p_user uuid, p_draft uuid, p_product uuid, p_qty numeric, p_cost numeric, p_reason text, p_note text
) returns numeric language plpgsql set search_path = '' as $$
declare
  v_stock numeric;
begin
  if not public.biz_allowed(p_shop, p_user, array['owner', 'manager']) then
    perform public.biz_stop('not_allowed');
  end if;
  update public.biz_products set stock = stock + p_qty, last_cost = coalesce(p_cost, last_cost)
    where shop_id = p_shop and id = p_product returning stock into v_stock;
  if not found then
    perform public.biz_stop('not_found');
  end if;
  insert into public.biz_stock_lots (shop_id, product_id, qty, remaining, cost)
    values (p_shop, p_product, p_qty, greatest(least(p_qty, v_stock), 0), p_cost);
  insert into public.biz_stock_moves (shop_id, product_id, change, stock_after, reason, value, note, actor_id, draft_id)
    values (p_shop, p_product, p_qty, v_stock, p_reason, round(p_qty * p_cost, 2), p_note, p_user, p_draft);
  return v_stock;
end $$;

create function public.biz_stock_out(
  p_shop uuid, p_user uuid, p_draft uuid, p_product uuid, p_qty numeric, p_reason text, p_note text
) returns numeric language plpgsql set search_path = '' as $$
declare
  v_stock numeric;
  v_left numeric := p_qty;
  v_value numeric := 0;
  v_take numeric;
  v_lot public.biz_stock_lots;
begin
  if not public.biz_allowed(p_shop, p_user, array['owner', 'manager']) then
    perform public.biz_stop('not_allowed');
  end if;
  update public.biz_products set stock = stock - p_qty
    where shop_id = p_shop and id = p_product returning stock into v_stock;
  if not found then
    perform public.biz_stop('not_found');
  end if;
  if v_stock < 0 then
    perform public.biz_stop('too_little');
  end if;
  for v_lot in select * from public.biz_stock_lots
    where shop_id = p_shop and product_id = p_product and remaining > 0 order by seq for update
  loop
    exit when v_left <= 0;
    v_take := least(v_left, v_lot.remaining);
    update public.biz_stock_lots set remaining = remaining - v_take where id = v_lot.id;
    v_value := v_value + v_take * v_lot.cost; -- stays empty when a price is not known
    v_left := v_left - v_take;
  end loop;
  insert into public.biz_stock_moves (shop_id, product_id, change, stock_after, reason, value, note, actor_id, draft_id)
    values (p_shop, p_product, -p_qty, v_stock, p_reason, round(v_value, 2), p_note, p_user, p_draft);
  return v_stock;
end $$;

-- Adds a product, or writes all its details again. p_data is complete.
create function public.biz_save_product(p_shop uuid, p_user uuid, p_draft uuid, p_data jsonb, p_log boolean)
returns jsonb language plpgsql set search_path = '' as $$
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
  insert into public.biz_product_units (shop_id, product_id, name, contains)
    select p_shop, v_id, u ->> 'name', (u ->> 'contains')::numeric from jsonb_array_elements(p_data -> 'units') u;
  insert into public.biz_product_names (shop_id, product_id, name)
    select p_shop, v_id, n from jsonb_array_elements_text(p_data -> 'nicknames') n;
  if v_new and jsonb_typeof(p_data -> 'opening') = 'object' then
    perform public.biz_stock_in(p_shop, p_user, p_draft, v_id, (p_data #>> '{opening,qty}')::numeric,
      (p_data #>> '{opening,cost}')::numeric, 'opening', null);
  end if;
  if p_log then
    insert into public.biz_changes (shop_id, actor_id, action, details)
      values (p_shop, p_user, case when v_new then 'product.created' else 'product.updated' end,
        jsonb_build_object('name', p_data ->> 'name', 'draft_id', p_draft));
  end if;
  return jsonb_build_object('product_id', v_id, 'name', p_data ->> 'name', 'new', v_new);
end $$;

create function public.biz_save_prices(p_shop uuid, p_user uuid, p_draft uuid, p_data jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_item jsonb;
  v_old public.biz_products;
  v_log jsonb := '[]'::jsonb;
begin
  if not public.biz_allowed(p_shop, p_user, array['owner', 'manager']) then
    perform public.biz_stop('not_allowed');
  end if;
  -- always in the same order, so two cards at once cannot wait for each other
  for v_item in select i from jsonb_array_elements(p_data -> 'items') i order by i ->> 'id' loop
    select * into v_old from public.biz_products
      where shop_id = p_shop and id = (v_item ->> 'id')::uuid and archived_at is null for update;
    if not found then
      perform public.biz_stop('not_found');
    end if;
    if v_old.rev <> (v_item ->> 'rev')::integer then
      perform public.biz_stop('changed');
    end if;
    update public.biz_products set retail = coalesce((v_item ->> 'retail')::numeric, retail),
      wholesale = coalesce((v_item ->> 'wholesale')::numeric, wholesale), rev = rev + 1 where id = v_old.id;
    v_log := v_log || jsonb_build_object('name', v_old.name,
      'retail', case when v_item ->> 'retail' is not null then jsonb_build_object('from', v_old.retail, 'to', v_item -> 'retail') end,
      'wholesale', case when v_item ->> 'wholesale' is not null then jsonb_build_object('from', v_old.wholesale, 'to', v_item -> 'wholesale') end);
  end loop;
  insert into public.biz_changes (shop_id, actor_id, action, details)
    values (p_shop, p_user, 'prices.changed',
      jsonb_build_object('count', jsonb_array_length(v_log), 'items', v_log, 'draft_id', p_draft));
  return jsonb_build_object('count', jsonb_array_length(v_log), 'name', v_log #>> '{0,name}');
end $$;

create function public.biz_save_adjust(p_shop uuid, p_user uuid, p_draft uuid, p_data jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_old public.biz_products;
  v_change numeric := (p_data ->> 'change')::numeric;
  v_cost numeric := (p_data ->> 'cost')::numeric;
  v_stock numeric;
begin
  if not public.biz_allowed(p_shop, p_user, array['owner', 'manager']) then
    perform public.biz_stop('not_allowed');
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

create function public.biz_save_count(p_shop uuid, p_user uuid, p_draft uuid, p_data jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_item jsonb;
  v_old public.biz_products;
  v_diff numeric;
  v_log jsonb := '[]'::jsonb;
begin
  if not public.biz_allowed(p_shop, p_user, array['owner', 'manager']) then
    perform public.biz_stop('not_allowed');
  end if;
  for v_item in select i from jsonb_array_elements(p_data -> 'items') i order by i ->> 'id' loop
    select * into v_old from public.biz_products
      where shop_id = p_shop and id = (v_item ->> 'id')::uuid and archived_at is null for update;
    if not found then
      perform public.biz_stop('not_found');
    end if;
    if v_old.stock <> (v_item ->> 'stock')::numeric then
      perform public.biz_stop('changed');
    end if;
    v_diff := (v_item ->> 'counted')::numeric - v_old.stock;
    if v_diff > 0 then
      perform public.biz_stock_in(p_shop, p_user, p_draft, v_old.id, v_diff, v_old.last_cost, 'count', null);
    elsif v_diff < 0 then
      perform public.biz_stock_out(p_shop, p_user, p_draft, v_old.id, -v_diff, 'count', null);
    end if;
    v_log := v_log || jsonb_build_object('name', v_old.name, 'from', v_old.stock, 'to', v_item -> 'counted');
  end loop;
  insert into public.biz_changes (shop_id, actor_id, action, details)
    values (p_shop, p_user, 'stock.counted',
      jsonb_build_object('count', jsonb_array_length(v_log), 'items', v_log, 'draft_id', p_draft));
  return jsonb_build_object('count', jsonb_array_length(v_log), 'name', v_log #>> '{0,name}');
end $$;

create function public.biz_save_archive(p_shop uuid, p_user uuid, p_draft uuid, p_data jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_old public.biz_products;
begin
  if not public.biz_allowed(p_shop, p_user, array['owner', 'manager']) then
    perform public.biz_stop('not_allowed');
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

create function public.biz_save_import(p_shop uuid, p_user uuid, p_draft uuid, p_data jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_item jsonb;
  v_count integer := 0;
begin
  if not public.biz_allowed(p_shop, p_user, array['owner', 'manager']) then
    perform public.biz_stop('not_allowed');
  end if;
  for v_item in select i from jsonb_array_elements(p_data -> 'items') i loop
    perform public.biz_save_product(p_shop, p_user, p_draft, v_item, false);
    v_count := v_count + 1;
  end loop;
  insert into public.biz_changes (shop_id, actor_id, action, details)
    values (p_shop, p_user, 'products.imported',
      jsonb_build_object('count', v_count, 'file', p_data ->> 'file', 'draft_id', p_draft));
  return jsonb_build_object('count', v_count);
end $$;

-- ------------------------------------------------------------------ cards

create function public.biz_draft_json(d public.biz_drafts)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('id', d.id, 'kind', d.kind, 'card', d.card, 'hash', d.hash, 'result', d.result,
    'state', case when d.state = 'open' and d.created_at < now() - interval '24 hours' then 'expired' else d.state end)
$$;

create function public.biz_draft_add(
  p_shop uuid, p_user uuid, p_draft uuid, p_chat uuid, p_answer uuid, p_kind text,
  p_input jsonb, p_payload jsonb, p_card jsonb, p_hash text, p_replaces uuid
) returns jsonb language plpgsql set search_path = '' as $$
declare
  v_row public.biz_drafts;
begin
  if not public.biz_allowed(p_shop, p_user, public.biz_kind_roles(p_kind)) then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  if p_chat is not null and not exists (select 1 from public.biz_chats c join public.biz_messages m
      on m.shop_id = c.shop_id and m.chat_id = c.id and m.id = p_answer
      where c.shop_id = p_shop and c.id = p_chat and c.user_id = p_user) then
    return jsonb_build_object('error', 'not_found');
  end if;
  insert into public.biz_drafts (id, shop_id, user_id, chat_id, message_id, kind, input, payload, card, hash)
    values (p_draft, p_shop, p_user, p_chat, p_answer, p_kind, p_input, p_payload, p_card, p_hash)
    on conflict (id) do nothing;
  select * into v_row from public.biz_drafts where id = p_draft and shop_id = p_shop and user_id = p_user;
  if not found then
    return jsonb_build_object('error', 'not_found');
  end if;
  if p_replaces is not null then
    update public.biz_drafts set state = 'replaced', decided_at = now()
      where id = p_replaces and id <> p_draft and shop_id = p_shop and user_id = p_user
        and chat_id is not distinct from p_chat and state = 'open';
  end if;
  return public.biz_draft_json(v_row);
end $$;

create function public.biz_draft_get(p_shop uuid, p_user uuid, p_draft uuid)
returns jsonb language plpgsql stable set search_path = '' as $$
declare
  v_row public.biz_drafts;
begin
  if public.biz_role(p_shop, p_user) is null then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  select * into v_row from public.biz_drafts where id = p_draft and shop_id = p_shop and user_id = p_user;
  if not found then
    return jsonb_build_object('error', 'not_found');
  end if;
  return public.biz_draft_json(v_row)
    || jsonb_build_object('input', v_row.input, 'chat_id', v_row.chat_id, 'message_id', v_row.message_id);
end $$;

create function public.biz_draft_deny(p_shop uuid, p_user uuid, p_draft uuid)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_row public.biz_drafts;
begin
  if not public.biz_allowed(p_shop, p_user, array['owner', 'manager', 'accounts', 'salesman']) then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  update public.biz_drafts set state = 'denied', decided_at = now()
    where id = p_draft and shop_id = p_shop and user_id = p_user and state = 'open';
  select * into v_row from public.biz_drafts where id = p_draft and shop_id = p_shop and user_id = p_user;
  if not found then
    return jsonb_build_object('error', 'not_found');
  end if;
  return public.biz_draft_json(v_row);
end $$;

-- Allow. All of it is saved, or nothing. The second press gets the first result.
create function public.biz_draft_save(p_shop uuid, p_user uuid, p_draft uuid, p_hash text)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_row public.biz_drafts;
  v_result jsonb;
  v_code text;
  v_about text;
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
    end;
  exception
    when sqlstate 'BZ001' then
      get stacked diagnostics v_code = message_text, v_about = pg_exception_detail;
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
