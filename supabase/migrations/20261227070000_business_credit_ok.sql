-- dYna Business: the udhaar limit of a customer, and the OK of the owner or a manager above it.
-- Owner's decision of 2026-12-27: a salesman cannot save a sale that takes a customer above the
-- limit; owner and managers still can, with the warning on the card.
-- It is the same question as for the discount limit (biz_asks): one question names both reasons.
-- Additive: two empty columns, two looser checks on biz_asks, three new functions, wider functions.
-- It counts in every shop, also where the section "watch" is off.
begin;
set local lock_timeout = '5s';

-- what the customer would owe after the bill, and the limit, when it was asked; empty: not about udhaar
alter table public.biz_asks add column owed numeric(14, 2) null, add column credit_most numeric(14, 2) null check (credit_most >= 0);
-- a question about udhaar alone has no low price in it
alter table public.biz_asks alter column most drop not null;
alter table public.biz_asks drop constraint biz_asks_cut_check;
alter table public.biz_asks add constraint biz_asks_cut_check check (cut >= 0),
  add constraint biz_asks_reason_check check (num_nulls(owed, credit_most) in (0, 2) and (owed is not null or (most is not null and cut > 0)));

-- Does this bill take its customer above the limit? Only for a salesman, and only when something of
-- the bill stays unpaid. The balance is the one of the card; saving stops when it is not the
-- balance of this moment any more. The limit is read here and now.
create function public.biz_credit_over(p_shop uuid, p_user uuid, p_bill jsonb)
returns jsonb language plpgsql stable set search_path = '' as $$
declare
  v_role text := public.biz_role(p_shop, p_user);
  v_limit numeric;
  v_owed numeric := coalesce((p_bill ->> 'balance')::numeric, 0) + (p_bill ->> 'total')::numeric - (p_bill ->> 'paid')::numeric;
begin
  if v_role is null then
    perform public.biz_stop('not_allowed');
  end if;
  -- an order or an offer has no "paid": nothing is owed for it yet
  if v_role <> 'salesman' or p_bill ->> 'person_id' is null or p_bill ->> 'paid' is null
    or (p_bill ->> 'total')::numeric <= (p_bill ->> 'paid')::numeric then
    return null;
  end if;
  select credit_limit into v_limit from public.biz_people where shop_id = p_shop and id = (p_bill ->> 'person_id')::uuid;
  return case when v_owed > v_limit then jsonb_build_object('owed', v_owed, 'limit', v_limit) end;
end $$;

create or replace function public.biz_watch(p_shop uuid, p_user uuid, p_bill jsonb)
returns jsonb language plpgsql stable set search_path = '' as $$
declare
  v_member public.biz_members;
  v_worth numeric;
  v_cut numeric;
  v_loss numeric;
  v_watched boolean;
  v_price jsonb;
  v_credit jsonb;
begin
  select * into v_member from public.biz_members where shop_id = p_shop and user_id = p_user and removed_at is null;
  if not found then
    perform public.biz_stop('not_allowed');
  end if;
  if p_bill is null or v_member.role = 'owner' then
    return null;
  end if;
  v_watched := exists (select 1 from public.biz_shops where id = p_shop and sections ? 'watch');
  if v_watched then
    select sum(f.worth), coalesce(sum(f.cut), 0), coalesce(sum(f.loss), 0) into v_worth, v_cut, v_loss from public.biz_normal_prices(p_shop, p_user, p_bill) f;
    v_price := jsonb_build_object('cut', v_cut, 'percent', case when v_worth > 0 then round(v_cut * 100 / v_worth, 2) else 0 end, 'loss', v_loss,
      'limit', v_member.discount_limit, 'price_over', coalesce(v_cut > 0 and v_cut * 100 > v_member.discount_limit * v_worth, false));
  end if;
  v_credit := public.biz_credit_over(p_shop, p_user, p_bill);
  if v_price is null and v_credit is null then
    return null;
  end if;
  v_price := coalesce(v_price, jsonb_build_object('cut', 0, 'percent', 0, 'loss', 0, 'limit', null, 'price_over', false));
  return v_price || jsonb_build_object('credit', v_credit, 'over', (v_price ->> 'price_over')::boolean or v_credit is not null);
end $$;

-- Is this question about at least what the bill needs now? A yes to a low price is no yes to udhaar.
create function public.biz_ask_covers(a public.biz_asks, p_watch jsonb)
returns boolean language sql immutable set search_path = '' as $$
  select a.cut >= coalesce((p_watch ->> 'cut')::numeric, 0)
    and (a.most is not null or not coalesce((p_watch ->> 'price_over')::boolean, false))
    and (jsonb_typeof(p_watch -> 'credit') is distinct from 'object'
      or coalesce(a.owed >= (p_watch #>> '{credit,owed}')::numeric and a.credit_most <= (p_watch #>> '{credit,limit}')::numeric, false))
$$;

-- The reasons of a question for the bell: a low price, udhaar above the limit, or both.
create function public.biz_ask_why(a public.biz_asks)
returns jsonb language sql stable set search_path = '' as $$
  select case when a.most is null then '{}'::jsonb else jsonb_build_object('cut', a.cut, 'percent', a.percent) end
    || case when a.owed is null then '{}'::jsonb else jsonb_build_object('owed', a.owed, 'credit_limit', a.credit_most,
      'person', (select d.card ->> 'name' from public.biz_drafts d where d.shop_id = a.shop_id and d.id = a.draft_id)) end
$$;

create or replace function public.biz_ask_json(a public.biz_asks)
returns jsonb language sql volatile set search_path = '' as $$
  select jsonb_build_object('id', a.id, 'state', public.biz_ask_state(a), 'cut', a.cut, 'percent', a.percent, 'limit', a.most, 'owed', a.owed, 'credit_limit', a.credit_most, 'asked_at', a.asked_at,
    'until', coalesce(a.answered_at, a.asked_at) + interval '10 minutes', 'answer', a.answer, 'answered_at', a.answered_at,
    'left', greatest(0, ceil(extract(epoch from coalesce(a.answered_at, a.asked_at) + interval '10 minutes' - clock_timestamp()))),
    'by', (select m.name from public.biz_members m where m.shop_id = a.shop_id and m.user_id = a.answered_by))
$$;

create or replace function public.biz_ask_moves(p_shop uuid, p_user uuid, p_from uuid, p_to uuid)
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
    and public.biz_ask_covers(a, public.biz_watch(p_shop, p_user, public.biz_draft_bill(v_new.kind, v_new.payload)));
end $$;

-- A question about less than the bill needs now does not stop a new one.
create or replace function public.biz_ask(p_shop uuid, p_user uuid, p_draft uuid, p_hash text)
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
        where a.shop_id = p_shop and a.draft_id = p_draft and public.biz_ask_state(a) in ('waiting', 'allowed') and public.biz_ask_covers(a, v_watch)) then
      insert into public.biz_asks (shop_id, draft_id, user_id, cut, percent, most, owed, credit_most)
        values (p_shop, p_draft, p_user, (v_watch ->> 'cut')::numeric, (v_watch ->> 'percent')::numeric,
          case when (v_watch ->> 'price_over')::boolean then (v_watch ->> 'limit')::numeric end,
          (v_watch #>> '{credit,owed}')::numeric, (v_watch #>> '{credit,limit}')::numeric);
    end if;
  end if;
  return public.biz_draft_json(v_row);
end $$;

create or replace function public.biz_ask_answer(p_shop uuid, p_user uuid, p_ask uuid, p_allow boolean)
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
        'percent', case when v_ask.most is not null then v_ask.percent end, 'owed', v_ask.owed, 'credit_limit', v_ask.credit_most, 'ask_id', v_ask.id, 'draft_id', v_row.id));
  end if;
  return public.biz_ask_get(p_shop, p_user, p_ask);
end $$;

create or replace function public.biz_limit_checked(p_shop uuid, p_user uuid, p_draft uuid, p_bill jsonb)
returns uuid language plpgsql set search_path = '' as $$
declare
  v_by uuid;
  v_watch jsonb;
begin
  if not public.biz_allowed(p_shop, p_user, array['owner', 'manager', 'salesman']) then
    perform public.biz_stop('not_allowed');
  end if;
  v_watch := public.biz_watch(p_shop, p_user, p_bill);
  if not coalesce((v_watch ->> 'over')::boolean, false) then
    return null;
  end if;
  select a.answered_by into v_by from public.biz_asks a
    where a.shop_id = p_shop and a.draft_id = p_draft and a.user_id = p_user and public.biz_ask_state(a) = 'allowed'
      -- prices or the balance went up since: that was not what somebody said yes to
      and public.biz_ask_covers(a, v_watch)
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
  -- also in a shop that does not watch its prices
  update public.biz_sales set approver_id = v_by where id = p_sale and v_by is not null;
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

create or replace function public.biz_on_ask()
returns trigger language plpgsql set search_path = '' as $$
declare
  v_name text;
begin
  if tg_op = 'INSERT' then
    perform public.biz_notice_add(new.shop_id, m.user_id, 'ask', new.id::text, public.biz_ask_why(new) || jsonb_build_object('ask_id', new.id,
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
        public.biz_ask_why(new) || jsonb_build_object('ask_id', new.id, 'answer', new.answer, 'by', v_name), new.answered_at);
    end if;
  end if;
  return null;
exception when others then
  raise warning 'biz_on_ask: %', sqlstate;
  return null;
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
