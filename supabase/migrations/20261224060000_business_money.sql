-- dYna Business, step 5: cash and bank, expenses, money of the owner, day closing, reports.
-- Plan: docs/dYna-Business-Workspace-Plan.md, "Step 5 in detail".
-- APPLIED to Upgrade_TaskForce on 2026-12-24. Never edit or run it again.
-- Existing rows stay as they are. Every shop gets its five money accounts, one check list gets
-- longer, and two functions become wider: biz_kind_roles and biz_draft_save.
begin;
set local lock_timeout = '5s';

-- One place of money for each way to pay, so every payment that exists already has its place.
create table public.biz_money_accounts (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.biz_shops (id),
  method text not null check (method in ('cash', 'bank', 'easypaisa', 'jazzcash', 'cheque')),
  created_at timestamptz not null default now(),
  unique (shop_id, id),
  unique (shop_id, method)
);

create function public.biz_new_shop_accounts()
returns trigger language plpgsql set search_path = '' as $$
begin
  insert into public.biz_money_accounts (shop_id, method)
    select new.id, m from unnest(array['cash', 'bank', 'easypaisa', 'jazzcash', 'cheque']) m;
  return new;
end $$;
create trigger biz_shops_accounts after insert on public.biz_shops
  for each row execute function public.biz_new_shop_accounts();
insert into public.biz_money_accounts (shop_id, method)
  select s.id, m from public.biz_shops s, unnest(array['cash', 'bank', 'easypaisa', 'jazzcash', 'cheque']) m;

create table public.biz_expenses (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.biz_shops (id),
  no integer not null check (no > 0),
  category text not null check (category = btrim(category) and char_length(category) between 1 and 40),
  amount numeric(14, 2) not null check (amount > 0),
  account_id uuid not null,
  day date not null,
  note text null check (char_length(note) <= 300),
  actor_id uuid not null,
  draft_id uuid not null,
  created_at timestamptz not null default clock_timestamp(),
  -- a cancelled expense counts nowhere, also not on its own day
  cancelled_at timestamptz null,
  cancel_reason text null check (char_length(cancel_reason) <= 200),
  unique (shop_id, id),
  unique (shop_id, no),
  foreign key (shop_id, account_id) references public.biz_money_accounts (shop_id, id),
  foreign key (shop_id, actor_id) references public.biz_members (shop_id, user_id),
  foreign key (shop_id, draft_id) references public.biz_drafts (shop_id, id)
);
create index biz_expenses_day_idx on public.biz_expenses (shop_id, day desc, no desc);

create table public.biz_money_moves (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.biz_shops (id),
  kind text not null check (kind in ('move', 'owner_in', 'owner_out')),
  from_id uuid null,
  to_id uuid null,
  amount numeric(14, 2) not null check (amount > 0),
  day date not null,
  note text null check (char_length(note) <= 300),
  actor_id uuid not null,
  draft_id uuid not null,
  created_at timestamptz not null default clock_timestamp(),
  unique (shop_id, id),
  check ((from_id is null) = (kind = 'owner_in') and (to_id is null) = (kind = 'owner_out')),
  check (from_id is distinct from to_id),
  foreign key (shop_id, from_id) references public.biz_money_accounts (shop_id, id),
  foreign key (shop_id, to_id) references public.biz_money_accounts (shop_id, id),
  foreign key (shop_id, actor_id) references public.biz_members (shop_id, user_id),
  foreign key (shop_id, draft_id) references public.biz_drafts (shop_id, id)
);
create index biz_money_moves_day_idx on public.biz_money_moves (shop_id, day desc);

-- Money that was really counted. The balance is the last count and everything after it.
create table public.biz_day_closings (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.biz_shops (id),
  account_id uuid not null,
  day date not null,
  counted numeric(14, 2) not null,
  -- what the record said at that moment; empty at the first count
  expected numeric(14, 2) null,
  difference numeric(14, 2) null,
  note text null check (char_length(note) <= 300),
  actor_id uuid not null,
  draft_id uuid not null,
  created_at timestamptz not null default clock_timestamp(),
  unique (shop_id, id),
  check ((expected is null) = (difference is null)),
  foreign key (shop_id, account_id) references public.biz_money_accounts (shop_id, id),
  foreign key (shop_id, actor_id) references public.biz_members (shop_id, user_id),
  foreign key (shop_id, draft_id) references public.biz_drafts (shop_id, id)
);
create index biz_day_closings_day_idx on public.biz_day_closings (shop_id, account_id, day desc, created_at desc);
create index biz_changes_day_idx on public.biz_changes (shop_id, created_at desc);

-- No policies on purpose: only the backend (service role) uses these tables.
do $$
declare
  t text;
begin
  foreach t in array array['biz_money_accounts', 'biz_expenses', 'biz_money_moves', 'biz_day_closings'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated, service_role', t);
    execute format('grant select, insert on public.%I to service_role', t);
  end loop;
end $$;
-- an expense can be cancelled; moves and counts are only ever added
grant update on public.biz_expenses to service_role;

alter table public.biz_drafts drop constraint biz_drafts_kind_check;
alter table public.biz_drafts add constraint biz_drafts_kind_check check (kind in
  ('product', 'prices', 'adjust', 'count', 'archive', 'import', 'customer', 'sale', 'sale_return', 'sale_cancel', 'customer_payment',
   'supplier', 'purchase', 'purchase_return', 'purchase_cancel', 'supplier_payment',
   'expense', 'expense_cancel', 'money_move', 'owner_money', 'day_closing'));

create or replace function public.biz_kind_roles(p_kind text)
returns text[] language sql immutable set search_path = '' as $$
  select case
    when p_kind in ('product', 'prices', 'adjust', 'count', 'archive', 'import', 'sale_return', 'sale_cancel', 'purchase_cancel',
      'expense_cancel', 'owner_money')
      then array['owner', 'manager']
    when p_kind in ('sale', 'customer') then array['owner', 'manager', 'salesman']
    when p_kind in ('customer_payment', 'supplier', 'purchase', 'purchase_return', 'supplier_payment', 'expense', 'money_move', 'day_closing')
      then array['owner', 'manager', 'accounts']
    else array[]::text[] end
$$;

-- ------------------------------------------------------------------ money

-- Every movement of money and every count, each account by itself, with the balance after it.
-- The order is the day and then the moment it was entered. A count sets the balance; what is
-- between it and the record is its difference. Before the first count the balance is worked
-- out backwards; without any count it stays empty, which is not zero.
create function public.biz_money_walk(p_shop uuid, p_user uuid)
returns table (account_id uuid, method text, day date, at timestamptz, id uuid, kind text, no integer, name text, note text,
  amount numeric, balance numeric, actor_id uuid)
language plpgsql stable set search_path = '' as $$
begin
  if coalesce(public.biz_role(p_shop, p_user), '') not in ('owner', 'manager', 'accounts') then
    perform public.biz_stop('not_allowed');
  end if;
  return query
  with moves as (
    select a.id as account_id, y.day, y.created_at as at, y.id,
      case when y.sale_id is not null then case when s.kind = 'return' then 'refund' when y.amount > 0 then 'sale' else 'sale_cancel' end
        when y.purchase_id is not null then case when y.amount < 0 then 'purchase' else 'purchase_cancel' end
        when p.kind = 'supplier' then 'supplier_payment' else 'collection' end as kind,
      coalesce(s.no, u.no) as no, p.name, y.note, y.amount, null::numeric as counted, y.actor_id
    from public.biz_payments y
    join public.biz_money_accounts a on a.shop_id = y.shop_id and a.method = y.method
    left join public.biz_sales s on s.shop_id = y.shop_id and s.id = y.sale_id
    left join public.biz_purchases u on u.shop_id = y.shop_id and u.id = y.purchase_id
    left join public.biz_people p on p.shop_id = y.shop_id and p.id = y.person_id
    where y.shop_id = p_shop
    union all
    select e.account_id, e.day, e.created_at, e.id, 'expense', e.no, e.category, e.note, -e.amount, null, e.actor_id
    from public.biz_expenses e where e.shop_id = p_shop and e.cancelled_at is null
    union all
    select m.from_id, m.day, m.created_at, m.id, case when m.kind = 'move' then 'move_out' else m.kind end, null, t.method, m.note, -m.amount, null, m.actor_id
    from public.biz_money_moves m left join public.biz_money_accounts t on t.shop_id = m.shop_id and t.id = m.to_id
    where m.shop_id = p_shop and m.from_id is not null
    union all
    select m.to_id, m.day, m.created_at, m.id, case when m.kind = 'move' then 'move_in' else m.kind end, null, f.method, m.note, m.amount, null, m.actor_id
    from public.biz_money_moves m left join public.biz_money_accounts f on f.shop_id = m.shop_id and f.id = m.from_id
    where m.shop_id = p_shop and m.to_id is not null
    union all
    select c.account_id, c.day, c.created_at, c.id, 'count', null, null, c.note, 0, c.counted, c.actor_id
    from public.biz_day_closings c where c.shop_id = p_shop
  ), parts as (
    -- part 0 lies before the first count
    select v.*, count(v.counted) over (partition by v.account_id order by v.day, v.at, v.id) as part from moves v
  ), sums as (
    select v.*,
      sum(v.amount) over (partition by v.account_id, v.part order by v.day, v.at, v.id) as so_far,
      case when v.part > 0 then first_value(v.counted) over (partition by v.account_id, v.part order by v.day, v.at, v.id)
        else (select c.counted from public.biz_day_closings c where c.shop_id = p_shop and c.account_id = v.account_id
          order by c.day, c.created_at, c.id limit 1) - sum(v.amount) over (partition by v.account_id, v.part) end as start
    from parts v
  ), walked as (
    select v.*, v.start + v.so_far as after, lag(v.start + v.so_far) over (partition by v.account_id order by v.day, v.at, v.id) as before from sums v
  )
  select w.account_id, a.method, w.day, w.at, w.id, case when w.kind = 'count' and w.part = 1 then 'start' else w.kind end, w.no, w.name, w.note,
    case when w.kind = 'count' then coalesce(w.counted - w.before, 0) else w.amount end, w.after, w.actor_id
  from walked w join public.biz_money_accounts a on a.shop_id = p_shop and a.id = w.account_id;
end $$;

-- What the record says at the end of a day; empty when this account was never counted.
create function public.biz_money_at(p_shop uuid, p_user uuid, p_account uuid, p_day date)
returns numeric language plpgsql stable set search_path = '' as $$
begin
  if coalesce(public.biz_role(p_shop, p_user), '') not in ('owner', 'manager', 'accounts') then
    perform public.biz_stop('not_allowed');
  end if;
  return coalesce(
    (select w.balance from public.biz_money_walk(p_shop, p_user) w where w.account_id = p_account and w.day <= p_day
      order by w.day desc, w.at desc, w.id desc limit 1),
    (select w.balance - w.amount from public.biz_money_walk(p_shop, p_user) w where w.account_id = p_account and w.day > p_day
      order by w.day, w.at, w.id limit 1));
end $$;

create function public.biz_save_expense(p_shop uuid, p_user uuid, p_draft uuid, p_data jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_account public.biz_money_accounts;
  v_no integer;
  v_kind text := p_data ->> 'category';
begin
  if not public.biz_allowed(p_shop, p_user, array['owner', 'manager', 'accounts']) then
    perform public.biz_stop('not_allowed');
  end if;
  -- numbers without gaps, and one balance at a time
  perform 1 from public.biz_shops where id = p_shop for no key update;
  select * into v_account from public.biz_money_accounts where shop_id = p_shop and id = (p_data ->> 'account_id')::uuid;
  if not found then
    perform public.biz_stop('not_found');
  end if;
  if public.biz_money_at(p_shop, p_user, v_account.id, 'infinity') is distinct from (p_data ->> 'balance')::numeric then
    perform public.biz_stop('changed');
  end if;
  -- "tea" and "Tea" are one kind
  select coalesce((select e.category from public.biz_expenses e where e.shop_id = p_shop and lower(e.category) = lower(v_kind)
    order by e.no limit 1), v_kind) into v_kind;
  select coalesce(max(no), 0) + 1 into v_no from public.biz_expenses where shop_id = p_shop;
  insert into public.biz_expenses (shop_id, no, category, amount, account_id, day, note, actor_id, draft_id)
    values (p_shop, v_no, v_kind, (p_data ->> 'amount')::numeric, v_account.id, (p_data ->> 'date')::date, p_data ->> 'note', p_user, p_draft);
  insert into public.biz_changes (shop_id, actor_id, action, details)
    values (p_shop, p_user, 'expense.created', jsonb_build_object('no', v_no, 'name', v_kind, 'total', (p_data ->> 'amount')::numeric, 'draft_id', p_draft));
  return jsonb_build_object('expense_no', v_no, 'name', v_kind, 'total', (p_data ->> 'amount')::numeric);
end $$;

create function public.biz_save_expense_cancel(p_shop uuid, p_user uuid, p_draft uuid, p_data jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_old public.biz_expenses;
begin
  if not public.biz_allowed(p_shop, p_user, array['owner', 'manager']) then
    perform public.biz_stop('not_allowed');
  end if;
  perform 1 from public.biz_shops where id = p_shop for no key update;
  select * into v_old from public.biz_expenses where shop_id = p_shop and no = (p_data ->> 'expense_no')::integer for update;
  if not found then
    perform public.biz_stop('not_found');
  end if;
  if v_old.cancelled_at is not null
    or public.biz_money_at(p_shop, p_user, v_old.account_id, 'infinity') is distinct from (p_data ->> 'balance')::numeric then
    perform public.biz_stop('changed');
  end if;
  update public.biz_expenses set cancelled_at = clock_timestamp(), cancel_reason = p_data ->> 'reason' where id = v_old.id;
  insert into public.biz_changes (shop_id, actor_id, action, details)
    values (p_shop, p_user, 'expense.cancelled',
      jsonb_build_object('no', v_old.no, 'name', v_old.category, 'total', v_old.amount, 'reason', p_data ->> 'reason', 'draft_id', p_draft));
  return jsonb_build_object('expense_no', v_old.no, 'name', v_old.category, 'total', v_old.amount);
end $$;

create function public.biz_save_money_move(p_shop uuid, p_user uuid, p_draft uuid, p_data jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_from public.biz_money_accounts;
  v_to public.biz_money_accounts;
begin
  if not public.biz_allowed(p_shop, p_user, array['owner', 'manager', 'accounts']) then
    perform public.biz_stop('not_allowed');
  end if;
  perform 1 from public.biz_shops where id = p_shop for no key update;
  select * into v_from from public.biz_money_accounts where shop_id = p_shop and id = (p_data ->> 'from_id')::uuid;
  select * into v_to from public.biz_money_accounts where shop_id = p_shop and id = (p_data ->> 'to_id')::uuid;
  if v_from.id is null or v_to.id is null then
    perform public.biz_stop('not_found');
  end if;
  if public.biz_money_at(p_shop, p_user, v_from.id, 'infinity') is distinct from (p_data ->> 'from_balance')::numeric
    or public.biz_money_at(p_shop, p_user, v_to.id, 'infinity') is distinct from (p_data ->> 'to_balance')::numeric then
    perform public.biz_stop('changed');
  end if;
  insert into public.biz_money_moves (shop_id, kind, from_id, to_id, amount, day, note, actor_id, draft_id)
    values (p_shop, 'move', v_from.id, v_to.id, (p_data ->> 'amount')::numeric, (p_data ->> 'date')::date, p_data ->> 'note', p_user, p_draft);
  insert into public.biz_changes (shop_id, actor_id, action, details)
    values (p_shop, p_user, 'money.moved',
      jsonb_build_object('from', v_from.method, 'to', v_to.method, 'total', (p_data ->> 'amount')::numeric, 'draft_id', p_draft));
  return jsonb_build_object('name', v_from.method || ' to ' || v_to.method, 'total', (p_data ->> 'amount')::numeric);
end $$;

create function public.biz_save_owner_money(p_shop uuid, p_user uuid, p_draft uuid, p_data jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_account public.biz_money_accounts;
  v_in boolean := p_data ->> 'kind' = 'in';
begin
  if not public.biz_allowed(p_shop, p_user, array['owner', 'manager']) then
    perform public.biz_stop('not_allowed');
  end if;
  perform 1 from public.biz_shops where id = p_shop for no key update;
  select * into v_account from public.biz_money_accounts where shop_id = p_shop and id = (p_data ->> 'account_id')::uuid;
  if not found then
    perform public.biz_stop('not_found');
  end if;
  if public.biz_money_at(p_shop, p_user, v_account.id, 'infinity') is distinct from (p_data ->> 'balance')::numeric then
    perform public.biz_stop('changed');
  end if;
  insert into public.biz_money_moves (shop_id, kind, from_id, to_id, amount, day, note, actor_id, draft_id)
    values (p_shop, case when v_in then 'owner_in' else 'owner_out' end, case when not v_in then v_account.id end, case when v_in then v_account.id end,
      (p_data ->> 'amount')::numeric, (p_data ->> 'date')::date, p_data ->> 'note', p_user, p_draft);
  insert into public.biz_changes (shop_id, actor_id, action, details)
    values (p_shop, p_user, case when v_in then 'owner.money_in' else 'owner.money_out' end,
      jsonb_build_object('name', v_account.method, 'total', (p_data ->> 'amount')::numeric, 'draft_id', p_draft));
  return jsonb_build_object('new', v_in, 'name', v_account.method, 'total', (p_data ->> 'amount')::numeric);
end $$;

create function public.biz_save_day_closing(p_shop uuid, p_user uuid, p_draft uuid, p_data jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_account public.biz_money_accounts;
  v_day date := (p_data ->> 'date')::date;
  v_counted numeric := (p_data ->> 'counted')::numeric;
  v_expected numeric;
begin
  if not public.biz_allowed(p_shop, p_user, array['owner', 'manager', 'accounts']) then
    perform public.biz_stop('not_allowed');
  end if;
  perform 1 from public.biz_shops where id = p_shop for no key update;
  select * into v_account from public.biz_money_accounts where shop_id = p_shop and id = (p_data ->> 'account_id')::uuid;
  -- nobody has counted the money of a day that is still to come; one day for the zones
  if not found or v_day > current_date + 1 then
    perform public.biz_stop('not_found');
  end if;
  v_expected := public.biz_money_at(p_shop, p_user, v_account.id, v_day);
  if v_expected is distinct from (p_data ->> 'expected')::numeric then
    perform public.biz_stop('changed');
  end if;
  insert into public.biz_day_closings (shop_id, account_id, day, counted, expected, difference, note, actor_id, draft_id)
    values (p_shop, v_account.id, v_day, v_counted, v_expected, v_counted - v_expected, p_data ->> 'note', p_user, p_draft);
  insert into public.biz_changes (shop_id, actor_id, action, details)
    values (p_shop, p_user, 'money.counted', jsonb_build_object('name', v_account.method, 'day', v_day, 'total', v_counted,
      'difference', v_counted - v_expected, 'draft_id', p_draft));
  return jsonb_build_object('name', v_account.method, 'total', v_counted, 'balance', v_counted - v_expected);
end $$;

-- ------------------------------------------------------------------ reading money

create function public.biz_balances(p_shop uuid, p_user uuid)
returns jsonb language plpgsql stable set search_path = '' as $$
begin
  if coalesce(public.biz_role(p_shop, p_user), '') not in ('owner', 'manager', 'accounts') then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  return (
    with walk as materialized (select * from public.biz_money_walk(p_shop, p_user)),
    found as (
      select a.id, a.method,
        (select w.balance from walk w where w.account_id = a.id order by w.day desc, w.at desc, w.id desc limit 1) as balance,
        exists (select 1 from walk w where w.account_id = a.id) as used,
        (select jsonb_build_object('day', w.day, 'counted', w.balance, 'difference', case when w.kind = 'count' then w.amount end, 'by', m.name, 'at', w.at)
          from walk w join public.biz_members m on m.shop_id = p_shop and m.user_id = w.actor_id
          where w.account_id = a.id and w.kind in ('count', 'start') order by w.day desc, w.at desc, w.id desc limit 1) as last_count
      from public.biz_money_accounts a where a.shop_id = p_shop)
    select jsonb_build_object(
      -- of the accounts whose balance is known
      'total', (select sum(balance) from found),
      'accounts', (select jsonb_agg(jsonb_build_object('id', f.id, 'method', f.method, 'balance', f.balance, 'used', f.used, 'last_count', f.last_count)
        order by array_position(array['cash', 'bank', 'easypaisa', 'jazzcash', 'cheque'], f.method)) from found f)));
end $$;

-- The movements of some days, with what was there before and after, and the sums by kind.
create function public.biz_cash_book(p_shop uuid, p_user uuid, p_account uuid, p_from date, p_to date, p_limit integer)
returns jsonb language plpgsql stable set search_path = '' as $$
begin
  if coalesce(public.biz_role(p_shop, p_user), '') not in ('owner', 'manager', 'accounts') then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  if p_account is not null and not exists (select 1 from public.biz_money_accounts where shop_id = p_shop and id = p_account) then
    return jsonb_build_object('error', 'not_found');
  end if;
  return (
    with walk as materialized (select w.* from public.biz_money_walk(p_shop, p_user) w where p_account is null or w.account_id = p_account),
    part as (select * from walk where day between p_from and p_to),
    accounts as (
      select a.id, a.method,
        coalesce((select w.balance - w.amount from walk w where w.account_id = a.id and w.day >= p_from order by w.day, w.at, w.id limit 1),
          (select w.balance from walk w where w.account_id = a.id order by w.day desc, w.at desc, w.id desc limit 1)) as opening,
        coalesce((select w.balance from walk w where w.account_id = a.id and w.day <= p_to order by w.day desc, w.at desc, w.id desc limit 1),
          (select w.balance - w.amount from walk w where w.account_id = a.id order by w.day, w.at, w.id limit 1)) as closing,
        (select coalesce(sum(x.amount) filter (where x.amount > 0), 0) from part x where x.account_id = a.id and x.kind not in ('count', 'start')) as came_in,
        (select coalesce(-sum(x.amount) filter (where x.amount < 0), 0) from part x where x.account_id = a.id and x.kind not in ('count', 'start')) as went_out,
        (select coalesce(sum(x.amount), 0) from part x where x.account_id = a.id and x.kind = 'count') as difference
      from public.biz_money_accounts a
      where a.shop_id = p_shop and (p_account is null or a.id = p_account) and exists (select 1 from walk w where w.account_id = a.id))
    select jsonb_build_object(
      'accounts', (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'method', a.method, 'opening', a.opening, 'closing', a.closing,
          'in', a.came_in, 'out', a.went_out, 'difference', a.difference)
        order by array_position(array['cash', 'bank', 'easypaisa', 'jazzcash', 'cheque'], a.method)), '[]'::jsonb) from accounts a),
      'kinds', (select coalesce(jsonb_agg(jsonb_build_object('kind', k.kind, 'sum', k.sum, 'count', k.count) order by k.kind), '[]'::jsonb)
        from (select kind, sum(amount) as sum, count(*) as count from part where kind <> 'start' group by kind) k),
      'total', (select count(*) from part),
      'rows', (select coalesce(jsonb_agg(jsonb_build_object('day', x.day, 'at', x.at, 'method', x.method, 'kind', x.kind, 'no', x.no, 'name', x.name, 'note', x.note,
          'amount', x.amount, 'balance', x.balance, 'by', m.name) order by x.day, x.at, x.id), '[]'::jsonb)
        from (select * from part order by day desc, at desc, id desc limit least(greatest(p_limit, 1), 1000)) x
        join public.biz_members m on m.shop_id = p_shop and m.user_id = x.actor_id)));
end $$;

create function public.biz_expense_json(e public.biz_expenses)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('no', e.no, 'category', e.category, 'amount', e.amount, 'day', e.day, 'note', e.note, 'cancelled', e.cancelled_at is not null,
    'cancel_reason', e.cancel_reason, 'account_id', e.account_id,
    'method', (select a.method from public.biz_money_accounts a where a.shop_id = e.shop_id and a.id = e.account_id),
    'by', (select m.name from public.biz_members m where m.shop_id = e.shop_id and m.user_id = e.actor_id))
$$;

create function public.biz_expense_list(p_shop uuid, p_user uuid, p_from date, p_to date, p_category text, p_limit integer, p_offset integer)
returns jsonb language plpgsql stable set search_path = '' as $$
begin
  if coalesce(public.biz_role(p_shop, p_user), '') not in ('owner', 'manager', 'accounts') then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  return (
    with found as (
      select e from public.biz_expenses e
      where e.shop_id = p_shop and e.day between p_from and p_to
        and (coalesce(btrim(p_category), '') = '' or lower(e.category) = lower(btrim(p_category))))
    select jsonb_build_object(
      'total', (select count(*) from found),
      'sum', (select coalesce(sum((e).amount) filter (where (e).cancelled_at is null), 0) from found),
      -- the sums of these days, and every kind that was ever used, so that one thing keeps one name
      'kinds', (select coalesce(jsonb_agg(jsonb_build_object('category', k.category, 'sum', k.sum, 'count', k.count) order by k.sum desc, k.category), '[]'::jsonb)
        from (select (e).category, sum((e).amount) as sum, count(*) as count from found where (e).cancelled_at is null group by 1) k),
      'used', (select coalesce(jsonb_agg(u.category order by u.times desc, u.category), '[]'::jsonb)
        from (select category, count(*) as times from public.biz_expenses where shop_id = p_shop and cancelled_at is null group by 1 order by 2 desc, 1 limit 60) u),
      'rows', (select coalesce(jsonb_agg(public.biz_expense_json(x.e) order by (x.e).day desc, (x.e).no desc), '[]'::jsonb)
        from (select e from found order by (e).day desc, (e).no desc
          limit least(greatest(p_limit, 1), 200) offset greatest(p_offset, 0)) x)));
end $$;

create function public.biz_expense_get(p_shop uuid, p_user uuid, p_no integer)
returns jsonb language plpgsql stable set search_path = '' as $$
declare
  v_row public.biz_expenses;
begin
  if coalesce(public.biz_role(p_shop, p_user), '') not in ('owner', 'manager', 'accounts') then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  select * into v_row from public.biz_expenses where shop_id = p_shop and no = p_no;
  if not found then
    return jsonb_build_object('error', 'not_found');
  end if;
  return public.biz_expense_json(v_row) || jsonb_build_object(
    -- false: the money was counted after it, so today's balance does not hold it any more
    'in_balance', not exists (select 1 from public.biz_day_closings c where c.shop_id = p_shop and c.account_id = v_row.account_id
      and (c.day, c.created_at) > (v_row.day, v_row.created_at)));
end $$;

-- ------------------------------------------------------------------ reports

-- Every sold line of these days and every line that came back, with what the pieces had cost.
-- A return belongs to the day it came back and to the person who made the sale.
create function public.biz_sold(p_shop uuid, p_user uuid, p_from date, p_to date)
returns table (day date, sale_id uuid, back boolean, product_id uuid, person_id uuid, seller_id uuid, qty numeric, sales numeric, cost numeric,
  unknown_qty numeric, waiting_qty numeric)
language plpgsql stable set search_path = '' as $$
begin
  if coalesce(public.biz_role(p_shop, p_user), '') not in ('owner', 'manager', 'accounts') then
    perform public.biz_stop('not_allowed');
  end if;
  return query
    select s.day, s.id, false, i.product_id, s.person_id, s.actor_id, i.base_qty, i.net,
      coalesce((select round(sum(c.qty * c.cost), 2) from public.biz_item_costs c where c.shop_id = p_shop and c.item_id = i.id), 0),
      coalesce((select sum(c.qty - c.returned) from public.biz_item_costs c where c.shop_id = p_shop and c.item_id = i.id and c.cost is null), 0),
      coalesce((select sum(c.qty - c.returned) from public.biz_item_costs c where c.shop_id = p_shop and c.item_id = i.id and c.waiting), 0)
    from public.biz_sales s join public.biz_sale_items i on i.shop_id = s.shop_id and i.sale_id = s.id
    where s.shop_id = p_shop and s.kind = 'sale' and s.cancelled_at is null and s.day between p_from and p_to
    union all
    select s.day, s.id, true, i.product_id, s.person_id, o.actor_id, -i.base_qty, -i.net, 0::numeric, 0::numeric, 0::numeric
    from public.biz_sales s join public.biz_sale_items i on i.shop_id = s.shop_id and i.sale_id = s.id
    join public.biz_sales o on o.shop_id = s.shop_id and o.id = s.sale_id
    where s.shop_id = p_shop and s.kind = 'return' and s.day between p_from and p_to
    union all
    -- the movement of the stock knows what the returned pieces had cost
    select s.day, s.id, true, m.product_id, s.person_id, o.actor_id, 0::numeric, 0::numeric, -coalesce(m.value, 0), 0::numeric, 0::numeric
    from public.biz_sales s join public.biz_stock_moves m on m.shop_id = s.shop_id and m.draft_id = s.draft_id and m.reason = 'sale_return'
    join public.biz_sales o on o.shop_id = s.shop_id and o.id = s.sale_id
    where s.shop_id = p_shop and s.kind = 'return' and s.day between p_from and p_to;
end $$;

create function public.biz_sold_label(p_shop uuid, p_user uuid, p_group text, p_day date, p_product uuid, p_person uuid, p_seller uuid)
returns text language plpgsql stable set search_path = '' as $$
begin
  if public.biz_role(p_shop, p_user) is null then
    perform public.biz_stop('not_allowed');
  end if;
  return case p_group
    when 'day' then p_day::text
    when 'month' then to_char(p_day, 'YYYY-MM')
    when 'product' then (select p.name from public.biz_products p where p.shop_id = p_shop and p.id = p_product)
    when 'category' then (select c.name from public.biz_products p join public.biz_categories c on c.shop_id = p.shop_id and c.id = p.category_id
      where p.shop_id = p_shop and p.id = p_product)
    when 'customer' then (select p.name from public.biz_people p where p.shop_id = p_shop and p.id = p_person)
    when 'salesman' then (select m.name from public.biz_members m where m.shop_id = p_shop and m.user_id = p_seller) end;
end $$;

-- first_day: the first day on which anything of this kind was recorded, to know what can be compared.
create function public.biz_profit_report(p_shop uuid, p_user uuid, p_from date, p_to date, p_group text)
returns jsonb language plpgsql stable set search_path = '' as $$
begin
  if coalesce(public.biz_role(p_shop, p_user), '') not in ('owner', 'manager') then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  return (
    with sold as materialized (
      select s.*, case p_group when 'product' then s.product_id::text when 'customer' then coalesce(s.person_id::text, '')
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
        select p.name from sold s join public.biz_products p on p.shop_id = p_shop and p.id = s.product_id
        where s.unknown_qty > 0 group by p.id, p.name order by p.name limit 20) n),
      'first_day', (select min(d) from (select min(day) as d from public.biz_sales where shop_id = p_shop and cancelled_at is null
        union all select min(day) from public.biz_expenses where shop_id = p_shop and cancelled_at is null) f),
      'expense_kinds', (select coalesce(jsonb_agg(jsonb_build_object('category', k.category, 'sum', k.sum) order by k.sum desc, k.category), '[]'::jsonb)
        from (select category, sum(amount) as sum from spent group by 1) k),
      'rows', case when p_group = 'none' then '[]'::jsonb else (
        select coalesce(jsonb_agg(jsonb_build_object(
          'label', case p_group when 'product' then (select p.name from public.biz_products p where p.shop_id = p_shop and p.id = r.product_id)
            when 'customer' then (select p.name from public.biz_people p where p.shop_id = p_shop and p.id = r.person_id) else r.key end,
          'sales', r.sales, 'cost', r.cost, 'expenses', r.expenses, 'unknown_pieces', r.unknown_qty) order by r.key), '[]'::jsonb)
        from (select coalesce(k.key, x.key) as key, k.product_id, k.person_id, coalesce(k.sales, 0) as sales, coalesce(k.cost, 0) as cost,
            coalesce(k.unknown_qty, 0) as unknown_qty, case when p_group in ('day', 'month') then coalesce(x.amount, 0) end as expenses
          from keys k full join spent_keys x on x.key = k.key limit 5000) r) end));
end $$;

create function public.biz_sales_report(p_shop uuid, p_user uuid, p_from date, p_to date, p_group text)
returns jsonb language plpgsql stable set search_path = '' as $$
begin
  if coalesce(public.biz_role(p_shop, p_user), '') not in ('owner', 'manager', 'accounts') then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  return (
    with sold as materialized (
      select s.*, case p_group when 'product' then s.product_id::text when 'customer' then coalesce(s.person_id::text, '') when 'salesman' then s.seller_id::text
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
          -- pieces of different products cannot be added
          'qty', case when p_group = 'product' then r.qty end,
          'unit', case when p_group = 'product' then (select p.base_unit from public.biz_products p where p.shop_id = p_shop and p.id = r.product_id) end)
          order by r.key), '[]'::jsonb)
        from (select key, max(product_id::text)::uuid as product_id, max(person_id::text)::uuid as person_id, max(seller_id::text)::uuid as seller_id,
            sum(sales) as sales, sum(qty) as qty, count(distinct sale_id) filter (where not back) as bills
          from sold group by key limit 5000) r)));
end $$;

-- Who owes, and since when. Open bills count from their day, the rest from the first entry of the person.
create function public.biz_dues_report(p_shop uuid, p_user uuid, p_kind text, p_today date)
returns jsonb language plpgsql stable set search_path = '' as $$
begin
  if coalesce(public.biz_role(p_shop, p_user), '') not in ('owner', 'manager', 'accounts') then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  return (
    with people as (
      select p.*, abs(p.balance) as owed from public.biz_people p
      where p.shop_id = p_shop and case when p_kind = 'collect' then p.kind = 'customer' and p.balance > 0 else p.kind = 'supplier' and p.balance < 0 end),
    bills as (
      select s.person_id, s.day, s.open_amount as amount, s.due_on from public.biz_sales s
        where p_kind = 'collect' and s.shop_id = p_shop and s.open_amount > 0 and s.person_id is not null
      union all
      select u.person_id, u.day, u.open_amount, null from public.biz_purchases u where p_kind = 'pay' and u.shop_id = p_shop and u.open_amount > 0),
    parts as (
      select b.* from bills b
      union all
      select p.id, coalesce((select min(l.day) from public.biz_ledger l where l.shop_id = p_shop and l.person_id = p.id), p_today),
        p.owed - coalesce((select sum(b.amount) from bills b where b.person_id = p.id), 0), null
      from people p where p.owed > coalesce((select sum(b.amount) from bills b where b.person_id = p.id), 0))
    select jsonb_build_object(
      'total', (select count(*) from people), 'owed', (select coalesce(sum(owed), 0) from people),
      'rows', (select coalesce(jsonb_agg(jsonb_build_object('person_id', p.id, 'name', p.name, 'phone', p.phone, 'area', p.area, 'owed', p.owed,
          'to_30', a.to_30, 'to_60', a.to_60, 'over_60', a.over_60, 'oldest_day', a.oldest, 'due_on', a.due_on,
          'parts', a.parts, 'last_payment', y.last) order by p.owed desc, lower(p.name)), '[]'::jsonb)
        from people p
        cross join lateral (select coalesce(sum(x.amount) filter (where p_today - x.day <= 30), 0) as to_30,
            coalesce(sum(x.amount) filter (where p_today - x.day between 31 and 60), 0) as to_60,
            coalesce(sum(x.amount) filter (where p_today - x.day > 60), 0) as over_60, min(x.day) as oldest, min(x.due_on) as due_on,
            jsonb_agg(jsonb_build_object('day', x.day, 'amount', x.amount) order by x.day) as parts
          from parts x where x.person_id = p.id) a
        left join lateral (select jsonb_build_object('day', q.day, 'amount', abs(q.amount)) as last from public.biz_payments q
          where q.shop_id = p_shop and q.person_id = p.id and case when p_kind = 'collect' then q.amount > 0 else q.amount < 0 end
          order by q.day desc, q.created_at desc limit 1) y on true)));
end $$;

create function public.biz_stock_report(p_shop uuid, p_user uuid, p_kind text, p_days integer, p_today date, p_zone text)
returns jsonb language plpgsql stable set search_path = '' as $$
begin
  if coalesce(public.biz_role(p_shop, p_user), '') not in ('owner', 'manager') then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  if p_kind in ('value', 'not_selling') then
    return (
      with found as (
        select p.id, p.name, p.stock, p.base_unit, l.value, l.unknown, coalesce(s.last_day, (p.created_at at time zone p_zone)::date) as since, s.last_day
        from public.biz_products p
        cross join lateral (select coalesce(round(sum(x.remaining * x.cost), 2), 0) as value, coalesce(sum(x.remaining) filter (where x.cost is null), 0) as unknown
          from public.biz_stock_lots x where x.shop_id = p_shop and x.product_id = p.id and x.remaining > 0) l
        cross join lateral (select max(s.day) as last_day from public.biz_sale_items i join public.biz_sales s on s.shop_id = i.shop_id and s.id = i.sale_id
          where i.shop_id = p_shop and i.product_id = p.id and s.kind = 'sale' and s.cancelled_at is null) s
        where p.shop_id = p_shop and p.archived_at is null and p.stock > 0),
      wanted as (select * from found where p_kind = 'value' or since <= p_today - p_days)
      select jsonb_build_object('total', (select count(*) from wanted), 'value', (select coalesce(sum(value), 0) from wanted),
        'unknown_products', (select count(*) from wanted where unknown > 0),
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

create function public.biz_change_report(
  p_shop uuid, p_user uuid, p_from date, p_to date, p_zone text, p_member text, p_limit integer, p_offset integer
) returns jsonb language plpgsql stable set search_path = '' as $$
begin
  if coalesce(public.biz_role(p_shop, p_user), '') not in ('owner', 'manager') then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  return (
    with found as (
      select c.*, m.name as actor from public.biz_changes c
      join public.biz_members m on m.shop_id = c.shop_id and m.user_id = c.actor_id
      where c.shop_id = p_shop and c.created_at >= (p_from::timestamp at time zone p_zone) and c.created_at < ((p_to + 1)::timestamp at time zone p_zone)
        and (coalesce(btrim(p_member), '') = '' or strpos(lower(m.name), lower(btrim(p_member))) > 0))
    select jsonb_build_object('total', (select count(*) from found),
      'members', (select coalesce(jsonb_agg(m.name order by m.name), '[]'::jsonb) from public.biz_members m where m.shop_id = p_shop and m.removed_at is null),
      'rows', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'actor', x.actor, 'action', x.action, 'details', x.details, 'created_at', x.created_at)
          order by x.created_at desc, x.id), '[]'::jsonb)
        from (select * from found order by created_at desc, id limit least(greatest(p_limit, 1), 1000) offset greatest(p_offset, 0)) x)));
end $$;

-- A report of an own chat, as it was shown there.
create function public.biz_chat_report(p_shop uuid, p_user uuid, p_chat uuid, p_report uuid)
returns jsonb language plpgsql stable set search_path = '' as $$
declare
  v_report jsonb;
begin
  if public.biz_role(p_shop, p_user) is null then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  select r into v_report from public.biz_chats c
    join public.biz_messages m on m.shop_id = c.shop_id and m.chat_id = c.id
    cross join lateral jsonb_array_elements(case when jsonb_typeof(m.parts -> 'reports') = 'array' then m.parts -> 'reports' else '[]'::jsonb end) r
    where c.shop_id = p_shop and c.user_id = p_user and c.id = p_chat and c.hidden_at is null and r ->> 'id' = p_report::text
    order by m.seq desc limit 1;
  if v_report is null then
    return jsonb_build_object('error', 'not_found');
  end if;
  return v_report;
end $$;

-- ------------------------------------------------------------------ Allow

-- As in step 4, with the new cards.
create or replace function public.biz_draft_save(p_shop uuid, p_user uuid, p_draft uuid, p_hash text)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_row public.biz_drafts;
  v_result jsonb;
  v_code text;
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
      when 'customer' then public.biz_save_customer(p_shop, p_user, p_draft, v_row.payload)
      when 'sale' then public.biz_save_sale(p_shop, p_user, p_draft, v_row.payload)
      when 'sale_return' then public.biz_save_sale_return(p_shop, p_user, p_draft, v_row.payload)
      when 'sale_cancel' then public.biz_save_sale_cancel(p_shop, p_user, p_draft, v_row.payload)
      when 'customer_payment' then public.biz_save_customer_payment(p_shop, p_user, p_draft, v_row.payload)
      when 'supplier' then public.biz_save_supplier(p_shop, p_user, p_draft, v_row.payload)
      when 'purchase' then public.biz_save_purchase(p_shop, p_user, p_draft, v_row.payload)
      when 'purchase_return' then public.biz_save_purchase_return(p_shop, p_user, p_draft, v_row.payload)
      when 'purchase_cancel' then public.biz_save_purchase_cancel(p_shop, p_user, p_draft, v_row.payload)
      when 'supplier_payment' then public.biz_save_supplier_payment(p_shop, p_user, p_draft, v_row.payload)
      when 'expense' then public.biz_save_expense(p_shop, p_user, p_draft, v_row.payload)
      when 'expense_cancel' then public.biz_save_expense_cancel(p_shop, p_user, p_draft, v_row.payload)
      when 'money_move' then public.biz_save_money_move(p_shop, p_user, p_draft, v_row.payload)
      when 'owner_money' then public.biz_save_owner_money(p_shop, p_user, p_draft, v_row.payload)
      when 'day_closing' then public.biz_save_day_closing(p_shop, p_user, p_draft, v_row.payload)
    end;
  exception
    when sqlstate 'BZ001' then
      get stacked diagnostics v_code = message_text;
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
