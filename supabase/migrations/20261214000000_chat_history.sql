-- Existing tasks get distinct conversations. No task, file or project is deleted.
begin;
alter table public.tasks
  add column if not exists conversation_id uuid not null default gen_random_uuid(),
  add column if not exists history_deleted_at timestamptz;

create index if not exists tasks_visible_conversation_idx
  on public.tasks (user_id, conversation_id, created_at, id)
  where history_deleted_at is null;

-- Only the service can apply a confirmed selection. Keep all historical
-- records for ownership checks, approvals, analytics and project linkage.
create or replace function public.hide_task_conversations(
  p_user_id uuid, p_conversations uuid[], p_confirmed boolean
) returns void
language sql security invoker set search_path = ''
as $$
  update public.tasks
     set history_deleted_at = now()
   where p_confirmed is true
     and user_id = p_user_id
     and conversation_id = any(p_conversations)
     and history_deleted_at is null;
$$;
revoke all on function public.hide_task_conversations(uuid,uuid[],boolean)
  from public, anon, authenticated;
grant execute on function public.hide_task_conversations(uuid,uuid[],boolean)
  to service_role;
commit;

select column_name, data_type from information_schema.columns
where table_schema = 'public' and table_name = 'tasks'
  and column_name in ('conversation_id','history_deleted_at');
