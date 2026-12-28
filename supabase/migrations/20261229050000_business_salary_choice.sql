-- dYna Business: whether a salary is cut, and by how much, is the decision of the person who pays it.
begin;

-- empty: by the days, as every salary before this file
alter table public.biz_salaries add column cut text null check (cut in ('days', 'none', 'own'));

create or replace function public.biz_salary_sheet(p_shop uuid, p_user uuid, p_employee uuid, p_month date, p_today date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare
  v_who public.biz_employees;
  v_first date := date_trunc('month', p_month)::date;
  v_last date := (date_trunc('month', p_month) + interval '1 month - 1 day')::date;
  v_days integer;
  v_from date;
  v_to date;
  v_away integer;
  v_absent numeric;
  v_earned numeric;
  v_off_away numeric;
  v_paid public.biz_salaries;
begin
  if coalesce(public.biz_role(p_shop, p_user), '') not in ('owner', 'manager', 'accounts') then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  select * into v_who from public.biz_employees where shop_id = p_shop and id = p_employee;
  if not found then
    return jsonb_build_object('error', 'not_found');
  end if;
  v_days := v_last - v_first + 1;
  v_from := greatest(v_first, v_who.started_on);
  v_to := least(v_last, coalesce(v_who.left_on, v_last));
  v_away := v_days - greatest(v_to - v_from + 1, 0);
  select coalesce(sum(case t.state when 'absent' then 1 when 'half' then 0.5 else 0 end), 0) into v_absent
    from public.biz_attendance t where t.shop_id = p_shop and t.employee_id = p_employee and t.day between v_from and v_to;
  v_off_away := round(v_who.salary * v_away / v_days, 2);
  v_earned := round(v_who.salary * (v_days - v_away - v_absent) / v_days, 2);
  select * into v_paid from public.biz_salaries where shop_id = p_shop and employee_id = p_employee and month = v_first and cancelled_at is null;
  return jsonb_build_object('employee_id', v_who.id, 'name', v_who.name, 'job', v_who.job, 'month', to_char(v_first, 'YYYY-MM'),
    'salary', v_who.salary, 'days', v_days, 'days_not_here', v_away, 'days_absent', v_absent, 'off_not_here', v_off_away,
    'off_absent', v_who.salary - v_off_away - v_earned, 'earned', v_earned, 'advance_open', public.biz_advance_open(p_shop, p_user, p_employee),
    'entries', (select count(*) from public.biz_attendance t where t.shop_id = p_shop and t.employee_id = p_employee and t.day between v_from and v_to),
    'missing', (select coalesce(jsonb_agg(d.day::date order by d.day), '[]'::jsonb)
      from generate_series(v_from::timestamp, least(v_to, p_today)::timestamp, interval '1 day') d(day)
      where not exists (select 1 from public.biz_attendance t where t.shop_id = p_shop and t.employee_id = p_employee and t.day = d.day::date)),
    'paid', case when v_paid.id is null then null else jsonb_build_object('id', v_paid.id, 'salary', v_paid.salary, 'days_not_here', v_paid.days_not_here,
      'days_absent', v_paid.days_absent, 'off_not_here', v_paid.off_not_here, 'off_absent', v_paid.off_absent, 'bonus', v_paid.bonus, 'advance', v_paid.advance, 'cut', v_paid.cut,
      'paid', v_paid.paid, 'day', v_paid.day, 'method', x.method, 'expense_no', x.no,
      'by', (select m.name from public.biz_members m where m.shop_id = p_shop and m.user_id = v_paid.actor_id)) end)
  from (select 1) one left join lateral (
    select a.method, e.no from public.biz_expenses e join public.biz_money_accounts a on a.shop_id = e.shop_id and a.id = e.account_id
    where e.shop_id = p_shop and e.id = v_paid.expense_id) x on true;
end $function$;

create or replace function public.biz_save_salary(p_shop uuid, p_user uuid, p_draft uuid, p_data jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_who public.biz_employees;
  v_month date := (p_data ->> 'month')::date;
  v_sheet jsonb;
  v_bonus numeric := (p_data ->> 'bonus')::numeric;
  v_advance numeric;
  v_paid numeric;
  v_cut text := coalesce(p_data ->> 'cut', 'days');
  v_not_here numeric := (p_data ->> 'off_not_here')::numeric;
  v_absent numeric := (p_data ->> 'off_absent')::numeric;
  v_earned numeric;
  v_expense public.biz_expenses;
begin
  if not public.biz_allowed(p_shop, p_user, array['owner', 'manager', 'accounts']) then
    perform public.biz_stop('not_allowed');
  end if;
  -- one salary, one expense number and one balance after the other
  perform 1 from public.biz_shops where id = p_shop for no key update;
  select * into v_who from public.biz_employees where shop_id = p_shop and id = (p_data ->> 'employee_id')::uuid for update;
  if not found or v_month > current_date + 1 then
    perform public.biz_stop('not_found');
  end if;
  v_sheet := public.biz_salary_sheet(p_shop, p_user, v_who.id, v_month, current_date);
  -- the days count unless the person said: pay all of it, or take off this much
  if v_cut = 'none' and (v_not_here <> 0 or v_absent <> 0) or v_cut = 'own' and (v_not_here <> 0 or v_absent < 0 or v_absent > v_who.salary)
    or v_cut = 'days' and ((v_sheet ->> 'off_not_here')::numeric <> v_not_here or (v_sheet ->> 'off_absent')::numeric <> v_absent)
    or v_cut not in ('days', 'none', 'own') or v_not_here is null or v_absent is null then
    perform public.biz_stop('changed');
  end if;
  v_earned := v_who.salary - v_not_here - v_absent;
  v_advance := least((v_sheet ->> 'advance_open')::numeric, v_earned + v_bonus);
  v_paid := v_earned + v_bonus - v_advance;
  -- the card showed exactly these figures
  if v_sheet -> 'paid' <> 'null'::jsonb or v_who.salary <> (p_data ->> 'salary')::numeric
    or v_advance <> (p_data ->> 'advance')::numeric or v_paid <> (p_data ->> 'paid')::numeric then
    perform public.biz_stop('changed');
  end if;
  if v_paid > 0 then
    v_expense := public.biz_staff_expense(p_shop, p_user, p_draft, 'Salary', v_paid, p_data, v_who.name || ', ' || to_char(v_month, 'FMMonth YYYY'));
  end if;
  insert into public.biz_salaries (shop_id, employee_id, month, salary, days, days_not_here, days_absent, off_not_here, off_absent, bonus, advance, paid,
      day, expense_id, actor_id, draft_id, cut)
    values (p_shop, v_who.id, v_month, v_who.salary, (v_sheet ->> 'days')::integer, (v_sheet ->> 'days_not_here')::integer, (v_sheet ->> 'days_absent')::numeric,
      v_not_here, v_absent, v_bonus, v_advance, v_paid,
      (p_data ->> 'date')::date, v_expense.id, p_user, p_draft, v_cut);
  insert into public.biz_changes (shop_id, actor_id, action, details)
    values (p_shop, p_user, 'salary.paid', jsonb_strip_nulls(jsonb_build_object('name', v_who.name, 'month', to_char(v_month, 'YYYY-MM'), 'total', v_paid,
      'advance', v_advance, 'expense_no', v_expense.no, 'draft_id', p_draft)));
  return jsonb_strip_nulls(jsonb_build_object('name', v_who.name, 'month', to_char(v_month, 'YYYY-MM'), 'total', v_paid, 'expense_no', v_expense.no));
end $function$;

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
