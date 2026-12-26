-- dYna Business, "Malik ki nazar", step 2: a discount limit per person, and the
-- OK of the owner or a manager that is good for ten minutes.
-- Plan: docs/dYna-Business-Owner-Watch-and-Notifications-Plan.md.
-- Additive: one new table, one empty column on members, sales and orders, wider functions.
-- The limit counts only while the section "watch" is on and only for a person who has one.
begin;
set local lock_timeout = '5s';

-- percent off the normal price of a whole bill; empty: no limit; the owner has none
alter table public.biz_members add column discount_limit numeric(5, 2) null check (discount_limit between 0 and 100);
alter table public.biz_sales add column approver_id uuid null,
  add constraint biz_sales_approver_fkey foreign key (shop_id, approver_id) references public.biz_members (shop_id, user_id);
alter table public.biz_orders add column approver_id uuid null,
  add constraint biz_orders_approver_fkey foreign key (shop_id, approver_id) references public.biz_members (shop_id, user_id);

-- One question of one person: may this card be saved above my limit? Asking again
-- after the time is over is a new row, so the record of the month can count them.
create table public.biz_asks (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.biz_shops (id),
  draft_id uuid not null,
  user_id uuid not null,
  -- the figures when it was asked
  cut numeric(14, 2) not null check (cut > 0),
  percent numeric(7, 2) not null check (percent >= 0),
  most numeric(5, 2) not null check (most between 0 and 100),
  asked_at timestamptz not null default clock_timestamp(),
  answer text null check (answer in ('allowed', 'refused')),
  answered_at timestamptz null,
  answered_by uuid null,
  unique (shop_id, id),
  check (num_nulls(answer, answered_at, answered_by) in (0, 3)),
  -- nobody allows himself anything
  check (answered_by is distinct from user_id),
  foreign key (shop_id, draft_id) references public.biz_drafts (shop_id, id),
  foreign key (shop_id, user_id) references public.biz_members (shop_id, user_id),
  foreign key (shop_id, answered_by) references public.biz_members (shop_id, user_id)
);
create index biz_asks_draft_idx on public.biz_asks (shop_id, draft_id, asked_at desc);
create index biz_asks_shop_idx on public.biz_asks (shop_id, asked_at desc);

alter table public.biz_asks enable row level security;
revoke all on public.biz_asks from public, anon, authenticated, service_role;
grant select, insert on public.biz_asks to service_role;
grant update (draft_id, answer, answered_at, answered_by) on public.biz_asks to service_role;

-- The bill inside a card; empty for a card that sells nothing.
create function public.biz_draft_bill(p_kind text, p_payload jsonb)
returns jsonb language sql immutable set search_path = '' as $$
  select case when p_kind in ('sale', 'order', 'quotation') then p_payload
    when p_kind in ('exchange', 'order_status') then nullif(p_payload -> 'sale', 'null'::jsonb) end
$$;

-- How far a bill is below the normal prices, and the limit of this person. Empty when nobody watches.
create function public.biz_watch(p_shop uuid, p_user uuid, p_bill jsonb)
returns jsonb language plpgsql stable set search_path = '' as $$
declare
  v_member public.biz_members;
  v_worth numeric;
  v_cut numeric;
  v_loss numeric;
begin
  select * into v_member from public.biz_members where shop_id = p_shop and user_id = p_user and removed_at is null;
  if not found then
    perform public.biz_stop('not_allowed');
  end if;
  if p_bill is null or v_member.role = 'owner' or not exists (select 1 from public.biz_shops where id = p_shop and sections ? 'watch') then
    return null;
  end if;
  select sum(f.worth), coalesce(sum(f.cut), 0), coalesce(sum(f.loss), 0) into v_worth, v_cut, v_loss from public.biz_normal_prices(p_shop, p_user, p_bill) f;
  return jsonb_build_object('cut', v_cut, 'percent', case when v_worth > 0 then round(v_cut * 100 / v_worth, 2) else 0 end, 'loss', v_loss,
    'limit', v_member.discount_limit, 'over', coalesce(v_cut > 0 and v_cut * 100 > v_member.discount_limit * v_worth, false));
end $$;

-- open: nobody answered yet and there is time; late: the ten minutes are over,
-- also when the answer was yes but the bill was not saved in time
create function public.biz_ask_state(a public.biz_asks)
returns text language sql volatile set search_path = '' as $$
  select case when a.answer = 'refused' then 'refused'
    when coalesce(a.answered_at, a.asked_at) + interval '10 minutes' < clock_timestamp() then 'late'
    when a.answer = 'allowed' then 'allowed' else 'waiting' end
$$;

create function public.biz_ask_json(a public.biz_asks)
returns jsonb language sql volatile set search_path = '' as $$
  select jsonb_build_object('id', a.id, 'state', public.biz_ask_state(a), 'cut', a.cut, 'percent', a.percent, 'limit', a.most, 'asked_at', a.asked_at,
    'until', coalesce(a.answered_at, a.asked_at) + interval '10 minutes', 'answer', a.answer, 'answered_at', a.answered_at,
    'left', greatest(0, ceil(extract(epoch from coalesce(a.answered_at, a.asked_at) + interval '10 minutes' - clock_timestamp()))),
    'by', (select m.name from public.biz_members m where m.shop_id = a.shop_id and m.user_id = a.answered_by))
$$;

-- The card as its own person gets it. The buy price is never in it: loss stays out.
create or replace function public.biz_draft_json(d public.biz_drafts)
returns jsonb language plpgsql stable set search_path = '' as $$
declare
  v_state text := case when d.state = 'open' and d.created_at < now() - interval '24 hours' then 'expired' else d.state end;
  v_bill jsonb := public.biz_draft_bill(d.kind, d.payload);
begin
  return jsonb_build_object('id', d.id, 'kind', d.kind, 'card', d.card, 'hash', d.hash, 'result', d.result, 'state', v_state)
    || case when v_state = 'open' and v_bill is not null and public.biz_role(d.shop_id, d.user_id) is not null
      then jsonb_build_object('watch', public.biz_watch(d.shop_id, d.user_id, v_bill) - 'loss') else '{}'::jsonb end
    || coalesce((select jsonb_build_object('ask', public.biz_ask_json(a)) from public.biz_asks a
      where v_bill is not null and a.shop_id = d.shop_id and a.draft_id = d.id order by a.asked_at desc limit 1), '{}'::jsonb);
end $$;

create or replace function public.biz_chat_read(p_shop uuid, p_user uuid, p_chat uuid, p_limit integer, p_before bigint)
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
          'cards', (select coalesce(jsonb_agg(public.biz_draft_json(d) order by d.created_at, d.id), '[]'::jsonb)
            from public.biz_drafts d where d.shop_id = p_shop and d.user_id = p_user and d.message_id = l.id))
        order by l.seq), '[]'::jsonb) from latest l)));
end $$;

-- What was decided on: everything of the card except figures that only say how the shop stood.
create function public.biz_deal(p_kind text, p_payload jsonb)
returns jsonb language sql immutable set search_path = '' as $$
  select jsonb_build_array(p_payload - 'sale' - 'items' - 'balance' - 'person_rev', b.bill - 'items' - 'balance' - 'person_rev',
      (select jsonb_agg(t.i - 'stock' - 'rev' - 'name' order by t.n) from jsonb_array_elements(b.bill -> 'items') with ordinality as t(i, n)))
  from (select public.biz_draft_bill(p_kind, p_payload) as bill) b
$$;

-- Stock moved and the card was made again: the question and its answer go along,
-- but only to the same bill, and only when it is not further below the normal price.
create function public.biz_ask_moves(p_shop uuid, p_user uuid, p_from uuid, p_to uuid)
returns void language plpgsql set search_path = '' as $$
declare
  v_old public.biz_drafts;
  v_new public.biz_drafts;
begin
  if not public.biz_allowed(p_shop, p_user, array['owner', 'manager', 'accounts', 'salesman']) then
    perform public.biz_stop('not_allowed');
  end if;
  select * into v_old from public.biz_drafts where id = p_from and shop_id = p_shop and user_id = p_user and state = 'open' for update;
  select * into v_new from public.biz_drafts where id = p_to and id <> p_from and shop_id = p_shop and user_id = p_user and state = 'open';
  if v_old.id is null or v_new.id is null or v_old.kind <> v_new.kind or v_new.chat_id is distinct from v_old.chat_id
    or public.biz_draft_bill(v_old.kind, v_old.payload) is null
    or public.biz_deal(v_old.kind, v_old.payload) is distinct from public.biz_deal(v_new.kind, v_new.payload) then
    return;
  end if;
  update public.biz_asks a set draft_id = p_to where a.shop_id = p_shop and a.draft_id = p_from and public.biz_ask_state(a) in ('waiting', 'allowed')
    and a.cut >= (public.biz_watch(p_shop, p_user, public.biz_draft_bill(v_new.kind, v_new.payload)) ->> 'cut')::numeric;
end $$;

create or replace function public.biz_draft_add(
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
    perform public.biz_ask_moves(p_shop, p_user, p_replaces, p_draft);
    update public.biz_drafts set state = 'replaced', decided_at = now()
      where id = p_replaces and id <> p_draft and shop_id = p_shop and user_id = p_user
        and chat_id is not distinct from p_chat and state = 'open';
  end if;
  return public.biz_draft_json(v_row);
end $$;

-- Asks the owner or a manager. A question that still waits, or a yes that is still good, is not asked twice.
create function public.biz_ask(p_shop uuid, p_user uuid, p_draft uuid, p_hash text)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_row public.biz_drafts;
  v_watch jsonb;
begin
  if not public.biz_allowed(p_shop, p_user, array['owner', 'manager', 'salesman']) then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  select * into v_row from public.biz_drafts where id = p_draft and shop_id = p_shop and user_id = p_user for update;
  if not found then
    return jsonb_build_object('error', 'not_found');
  end if;
  if v_row.hash is distinct from p_hash then
    return jsonb_build_object('error', 'card_differs');
  end if;
  if v_row.state = 'open' and v_row.created_at >= now() - interval '24 hours' then
    v_watch := public.biz_watch(p_shop, p_user, public.biz_draft_bill(v_row.kind, v_row.payload));
    if (v_watch ->> 'over')::boolean and not exists (select 1 from public.biz_asks a
        where a.shop_id = p_shop and a.draft_id = p_draft and public.biz_ask_state(a) in ('waiting', 'allowed')) then
      insert into public.biz_asks (shop_id, draft_id, user_id, cut, percent, most)
        values (p_shop, p_draft, p_user, (v_watch ->> 'cut')::numeric, (v_watch ->> 'percent')::numeric, (v_watch ->> 'limit')::numeric);
    end if;
  end if;
  return public.biz_draft_json(v_row);
end $$;

-- May this person answer this question? Never the own one; the one of a manager only the owner.
create function public.biz_may_answer(p_shop uuid, p_user uuid, p_asker uuid)
returns boolean language plpgsql stable set search_path = '' as $$
declare
  v_role text := public.biz_role(p_shop, p_user);
begin
  if v_role is null then
    perform public.biz_stop('not_allowed');
  end if;
  return p_user <> p_asker and (v_role = 'owner' or (v_role = 'manager'
    and coalesce((select m.role from public.biz_members m where m.shop_id = p_shop and m.user_id = p_asker), '') = 'salesman'));
end $$;

-- The question with its card, for who asked and for who may answer. The loss is only for the second.
create function public.biz_ask_get(p_shop uuid, p_user uuid, p_ask uuid)
returns jsonb language plpgsql stable set search_path = '' as $$
declare
  v_ask public.biz_asks;
  v_row public.biz_drafts;
  v_mine boolean;
begin
  if public.biz_role(p_shop, p_user) is null then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  select * into v_ask from public.biz_asks where shop_id = p_shop and id = p_ask;
  v_mine := v_ask.user_id = p_user;
  if not found or not (v_mine or public.biz_may_answer(p_shop, p_user, v_ask.user_id)) then
    return jsonb_build_object('error', 'not_found');
  end if;
  select * into v_row from public.biz_drafts where shop_id = p_shop and id = v_ask.draft_id;
  if v_mine then
    return jsonb_build_object('mine', true, 'draft', public.biz_draft_json(v_row), 'ask', public.biz_ask_json(v_ask));
  end if;
  return jsonb_build_object('mine', false, 'ask', public.biz_ask_json(v_ask), 'kind', v_row.kind, 'card', v_row.card,
    -- a card that was closed, saved or changed needs no answer any more
    'open', v_row.state = 'open',
    'name', (select m.name from public.biz_members m where m.shop_id = p_shop and m.user_id = v_ask.user_id),
    'loss', case when public.biz_role(p_shop, v_ask.user_id) is not null
      then coalesce((public.biz_watch(p_shop, v_ask.user_id, public.biz_draft_bill(v_row.kind, v_row.payload)) ->> 'loss')::numeric, 0) else 0 end);
end $$;

-- The questions that wait for this owner or manager now.
create function public.biz_ask_list(p_shop uuid, p_user uuid)
returns jsonb language plpgsql stable set search_path = '' as $$
begin
  if coalesce(public.biz_role(p_shop, p_user), '') not in ('owner', 'manager') then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  return jsonb_build_object('rows', (select coalesce(jsonb_agg(public.biz_ask_json(a) || jsonb_build_object(
      'name', (select m.name from public.biz_members m where m.shop_id = p_shop and m.user_id = a.user_id),
      'person', d.card ->> 'name', 'total', d.card #>> '{total,value}') order by a.asked_at), '[]'::jsonb)
    from public.biz_asks a join public.biz_drafts d on d.shop_id = a.shop_id and d.id = a.draft_id
    where a.shop_id = p_shop and a.answer is null and a.asked_at > now() - interval '11 minutes' and public.biz_ask_state(a) = 'waiting'
      and d.state = 'open' and public.biz_may_answer(p_shop, p_user, a.user_id)));
end $$;

-- The first answer counts. Whoever comes second, or too late, gets what is there and changes nothing.
create function public.biz_ask_answer(p_shop uuid, p_user uuid, p_ask uuid, p_allow boolean)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_ask public.biz_asks;
  v_row public.biz_drafts;
  v_draft uuid;
begin
  if not public.biz_allowed(p_shop, p_user, array['owner', 'manager']) then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  -- the card first and then the question, in the same order as everywhere
  loop
    select draft_id into v_draft from public.biz_asks where shop_id = p_shop and id = p_ask;
    if not found then
      return jsonb_build_object('error', 'not_found');
    end if;
    select * into v_row from public.biz_drafts where shop_id = p_shop and id = v_draft for update;
    select * into v_ask from public.biz_asks where shop_id = p_shop and id = p_ask for update;
    exit when v_ask.draft_id = v_draft;
  end loop;
  if not public.biz_may_answer(p_shop, p_user, v_ask.user_id) then
    return jsonb_build_object('error', 'not_found');
  end if;
  if public.biz_ask_state(v_ask) = 'waiting' and v_row.state = 'open' then
    update public.biz_asks set answer = case when p_allow then 'allowed' else 'refused' end, answered_at = clock_timestamp(), answered_by = p_user
      where id = v_ask.id;
    if not p_allow then
      update public.biz_drafts set state = 'denied', decided_at = now() where id = v_row.id;
    end if;
    insert into public.biz_changes (shop_id, actor_id, action, details)
      values (p_shop, p_user, case when p_allow then 'ask.allowed' else 'ask.refused' end, jsonb_build_object(
        'name', (select m.name from public.biz_members m where m.shop_id = p_shop and m.user_id = v_ask.user_id),
        'percent', v_ask.percent, 'ask_id', v_ask.id, 'draft_id', v_row.id));
  end if;
  return public.biz_ask_get(p_shop, p_user, p_ask);
end $$;

-- Stops a bill above the limit of this person, unless somebody allowed exactly this
-- card in the last ten minutes. Answers who allowed it.
create function public.biz_limit_checked(p_shop uuid, p_user uuid, p_draft uuid, p_bill jsonb)
returns uuid language plpgsql set search_path = '' as $$
declare
  v_by uuid;
begin
  if not public.biz_allowed(p_shop, p_user, array['owner', 'manager', 'salesman']) then
    perform public.biz_stop('not_allowed');
  end if;
  if not coalesce((public.biz_watch(p_shop, p_user, p_bill) ->> 'over')::boolean, false) then
    return null;
  end if;
  select a.answered_by into v_by from public.biz_asks a
    where a.shop_id = p_shop and a.draft_id = p_draft and a.user_id = p_user and public.biz_ask_state(a) = 'allowed'
      -- prices went up since: that was not what somebody said yes to
      and a.cut >= (public.biz_watch(p_shop, p_user, p_bill) ->> 'cut')::numeric
    order by a.asked_at desc limit 1;
  if v_by is null then
    perform public.biz_stop('over_limit');
  end if;
  return v_by;
end $$;

create or replace function public.biz_sale_checked(p_shop uuid, p_user uuid, p_draft uuid, p_sale uuid, p_data jsonb)
returns void language plpgsql set search_path = '' as $$
declare
  v_worth numeric;
  v_cut numeric;
  v_loss numeric;
  v_about uuid;
  v_by uuid;
  v_before uuid;
  v_seen uuid;
begin
  if not public.biz_allowed(p_shop, p_user, array['owner', 'manager', 'salesman']) then
    perform public.biz_stop('not_allowed');
  end if;
  v_by := public.biz_limit_checked(p_shop, p_user, p_draft, p_data);
  with found as materialized (select * from public.biz_normal_prices(p_shop, p_user, p_data)),
  written as (
    update public.biz_sale_items i set list_price = f.list_price from found f
      where i.shop_id = p_shop and i.sale_id = p_sale and i.line = f.line and f.list_price is not null returning 1)
  select sum(f.worth), coalesce(sum(f.cut), 0), coalesce(sum(f.loss), 0) into v_worth, v_cut, v_loss from found f;
  if not exists (select 1 from public.biz_shops where id = p_shop and sections ? 'watch') then
    return;
  end if;
  -- the price of a delivered order was given by the one who took the order, and allowed when it was taken
  select o.actor_id, o.approver_id into v_about, v_before from public.biz_drafts d join public.biz_orders o on o.shop_id = d.shop_id and o.kind = 'order'
      and o.no = (d.payload ->> 'order_no')::integer
    where d.shop_id = p_shop and d.id = p_draft and d.kind = 'order_status';
  v_about := coalesce(v_about, p_user);
  v_by := coalesce(v_by, v_before);
  update public.biz_sales set approver_id = v_by where id = p_sale and v_by is not null;
  if (select role from public.biz_members where shop_id = p_shop and user_id = v_about) = 'owner' then
    return;
  end if;
  -- what the owner allowed himself, he has seen
  select user_id into v_seen from public.biz_members where shop_id = p_shop and user_id = v_by and role = 'owner';
  insert into public.biz_checks (shop_id, kind, user_id, sale_id, approver_id, amount, percent, seen_by, seen_at)
    select p_shop, case when v_by is null then 'price' else 'approved' end, v_about, p_sale, v_by, v_cut, round(v_cut * 100 / v_worth, 2),
      v_seen, case when v_seen is not null then clock_timestamp() end where v_cut > 0
    union all
    select p_shop, 'below_cost', v_about, p_sale, v_by, v_loss, null, v_seen, case when v_seen is not null then clock_timestamp() end where v_loss > 0;
end $$;

create or replace function public.biz_order_add(p_shop uuid, p_user uuid, p_draft uuid, p_kind text, p_data jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_person public.biz_people;
  v_item jsonb;
  v_line integer := 0;
  v_order uuid;
  v_no integer;
  v_total numeric := (p_data ->> 'total')::numeric;
begin
  if not public.biz_allowed(p_shop, p_user, array['owner', 'manager', 'salesman']) then
    perform public.biz_stop('not_allowed');
  end if;
  if (select sum((i ->> 'net')::numeric) from jsonb_array_elements(p_data -> 'items') i) is distinct from v_total then
    perform public.biz_stop('changed');
  end if;
  -- numbers without gaps
  perform 1 from public.biz_shops where id = p_shop for no key update;
  if exists (select 1 from jsonb_array_elements(p_data -> 'items') i where not exists (
    select 1 from public.biz_products p where p.shop_id = p_shop and p.id = (i ->> 'id')::uuid and p.archived_at is null)) then
    perform public.biz_stop('not_found');
  end if;
  if p_data ->> 'person_id' is not null then
    select * into v_person from public.biz_people
      where shop_id = p_shop and id = (p_data ->> 'person_id')::uuid and kind = 'customer' and archived_at is null for share;
    if not found then
      perform public.biz_stop('not_found');
    end if;
  elsif p_kind = 'order' then
    perform public.biz_stop('not_found');
  end if;
  select coalesce(max(no), 0) + 1 into v_no from public.biz_orders where shop_id = p_shop and kind = p_kind;
  insert into public.biz_orders (shop_id, kind, no, person_id, day, for_day, price_kind, total, note, actor_id, draft_id)
    values (p_shop, p_kind, v_no, v_person.id, (p_data ->> 'date')::date, (p_data ->> 'for_day')::date, p_data ->> 'price_kind',
      v_total, p_data ->> 'note', p_user, p_draft)
    returning id into v_order;
  for v_item in select t.i from jsonb_array_elements(p_data -> 'items') with ordinality as t(i, n) order by t.n loop
    v_line := v_line + 1;
    insert into public.biz_order_items (shop_id, order_id, line, product_id, name, qty, unit, base_qty, price, discount, net,
        set_id, set_no, set_name, set_qty, set_price)
      values (p_shop, v_order, v_line, (v_item ->> 'id')::uuid, v_item ->> 'name', (v_item ->> 'qty')::numeric, v_item ->> 'unit',
        (v_item ->> 'base_qty')::numeric, (v_item ->> 'price')::numeric, (v_item ->> 'discount')::numeric, (v_item ->> 'net')::numeric,
        (v_item #>> '{set,id}')::uuid, (v_item #>> '{set,no}')::integer, v_item #>> '{set,name}', (v_item #>> '{set,qty}')::numeric, (v_item #>> '{set,price}')::numeric);
  end loop;
  update public.biz_orders set approver_id = public.biz_limit_checked(p_shop, p_user, p_draft, p_data) where shop_id = p_shop and id = v_order;
  insert into public.biz_changes (shop_id, actor_id, action, details)
    values (p_shop, p_user, p_kind || '.created', jsonb_build_object('no', v_no, 'name', v_person.name, 'total', v_total, 'draft_id', p_draft));
  return jsonb_build_object('order_no', v_no, 'name', v_person.name, 'total', v_total);
end $$;

create or replace function public.biz_sale_get(p_shop uuid, p_user uuid, p_no integer)
returns jsonb language plpgsql stable set search_path = '' as $$
declare
  v_role text := public.biz_role(p_shop, p_user);
  v_sale public.biz_sales;
begin
  if v_role is null then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  select * into v_sale from public.biz_sales where shop_id = p_shop and no = p_no;
  if not found or (v_role = 'salesman' and v_sale.actor_id <> p_user) then
    return jsonb_build_object('error', 'not_found');
  end if;
  return jsonb_build_object(
    'no', v_sale.no, 'kind', v_sale.kind, 'day', v_sale.day, 'price_kind', v_sale.price_kind,
    'of_sale', (select o.no from public.biz_sales o where o.shop_id = p_shop and o.id = v_sale.sale_id),
    'returns', (select coalesce(jsonb_agg(r.no order by r.no), '[]'::jsonb) from public.biz_sales r where r.shop_id = p_shop and r.sale_id = v_sale.id),
    'person', (select public.biz_person_json(p) from public.biz_people p where p.shop_id = p_shop and p.id = v_sale.person_id),
    'subtotal', v_sale.subtotal, 'bill_discount', v_sale.bill_discount, 'total', v_sale.total, 'paid_now', v_sale.paid_now,
    'returned', v_sale.returned, 'open', v_sale.open_amount, 'due_on', v_sale.due_on, 'note', v_sale.note,
    'cancelled', v_sale.cancelled_at is not null, 'cancel_reason', v_sale.cancel_reason,
    'tax_rate', v_sale.tax_rate, 'tax', v_sale.tax,
    'tax_no', case when v_sale.tax_rate is not null then (select t.tax_no from public.biz_tax_settings t where t.shop_id = p_shop) end,
    'by', (select m.name from public.biz_members m where m.shop_id = p_shop and m.user_id = v_sale.actor_id),
    'approver', (select m.name from public.biz_members m where m.shop_id = p_shop and m.user_id = v_sale.approver_id),
    'items', (select jsonb_agg(jsonb_build_object('id', i.id, 'product_id', i.product_id, 'name', i.name, 'qty', i.qty, 'unit', i.unit,
        'base_qty', i.base_qty, 'price', i.price, 'discount', i.discount, 'net', i.net,
        'returned_qty', i.returned_qty, 'returned_value', i.returned_value)
        || coalesce((select jsonb_build_object('style_id', p.style_id) from public.biz_products p
          where p.shop_id = p_shop and p.id = i.product_id and p.style_id is not null), '{}'::jsonb)
        || case when i.set_no is null then '{}'::jsonb
          else jsonb_build_object('set', jsonb_build_object('id', i.set_id, 'no', i.set_no, 'name', i.set_name, 'qty', i.set_qty, 'price', i.set_price)) end order by i.line)
      from public.biz_sale_items i where i.shop_id = p_shop and i.sale_id = v_sale.id),
    'payments', (select coalesce(jsonb_agg(jsonb_build_object('day', y.day, 'amount', y.amount, 'method', y.method) order by y.created_at), '[]'::jsonb)
      from public.biz_payments y where y.shop_id = p_shop and y.sale_id = v_sale.id))
    -- a sale that was half of an exchange says for which one
    || coalesce((select jsonb_build_object('exchange_of', o.no) from public.biz_sales r
        join public.biz_sales o on o.shop_id = r.shop_id and o.id = r.sale_id
        where r.shop_id = p_shop and r.draft_id = v_sale.draft_id and r.kind = 'return' and v_sale.kind = 'sale'), '{}'::jsonb);
end $$;

create or replace function public.biz_team(p_shop uuid, p_user uuid)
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
        'email', case when v_role = 'owner' then m.email end, 'role', m.role, 'joined_at', m.joined_at, 'discount_limit', m.discount_limit)
        order by m.role <> 'owner', m.joined_at, m.user_id), '[]'::jsonb)
      from public.biz_members m where m.shop_id = p_shop and m.removed_at is null),
    'invites', (
      select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'name', i.name, 'role', i.role,
        'expires_at', i.expires_at, 'expired', i.expires_at <= now())
        order by i.created_at, i.id), '[]'::jsonb)
      from public.biz_invites i
      where v_role = 'owner' and i.shop_id = p_shop and i.used_at is null and i.cancelled_at is null));
end $$;

-- Only the owner sets it, and only for others. Empty: no limit.
create function public.biz_set_limit(p_shop uuid, p_user uuid, p_member uuid, p_limit numeric)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_old public.biz_members;
begin
  if not public.biz_allowed(p_shop, p_user, array['owner']) then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  select * into v_old from public.biz_members where shop_id = p_shop and user_id = p_member and removed_at is null for update;
  if not found then
    return jsonb_build_object('error', 'not_found');
  end if;
  if v_old.role = 'owner' then
    return jsonb_build_object('error', 'owner_fixed');
  end if;
  if v_old.discount_limit is distinct from p_limit then
    update public.biz_members set discount_limit = p_limit where shop_id = p_shop and user_id = p_member;
    insert into public.biz_changes (shop_id, actor_id, action, details)
      values (p_shop, p_user, 'member.limit', jsonb_build_object('name', v_old.name, 'from', v_old.discount_limit, 'to', p_limit));
  end if;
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
