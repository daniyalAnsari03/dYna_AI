begin;
set local lock_timeout = '3s';

create function workspace_v2.guard_approval_update() returns trigger
language plpgsql security invoker set search_path = pg_catalog as $$
begin
  if old.user_id is distinct from nullif(current_setting('workspace.user_id', true),'')::uuid then
    raise exception 'Approval unavailable' using errcode = '42501';
  end if;

  if old.decision is null and new.decision in ('approved','rejected')
     and new.used_at is null then
    new.approver := old.user_id;
    new.decided_at := clock_timestamp();
    return new;
  end if;

  if old.decision = 'approved' and new.decision = 'approved'
     and old.used_at is null and new.used_at is not null then
    new.used_at := clock_timestamp();
    return new;
  end if;

  raise exception 'Invalid approval transition' using errcode = '23514';
end;
$$;

revoke all on function workspace_v2.guard_approval_update() from public;
create trigger guard_approval_update before update on workspace_v2.approvals
for each row execute function workspace_v2.guard_approval_update();
grant update (decision, used_at) on workspace_v2.approvals to app_writer;
commit;
