-- Part C: one row per validated team subtask.
-- Separate from the task_agents migration. RLS is enabled with no policies,
-- matching the other task tables; the service-role backend bypasses RLS.

create table if not exists public.task_subtasks (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks (id) on delete cascade,
  user_id uuid not null,
  subtask_key text not null,
  title text not null,
  agent_instance_id text not null,
  depends_on text[] not null default '{}',
  status text not null default 'waiting'
    check (status in ('waiting', 'working', 'done', 'failed', 'skipped')),
  output text,
  error text,
  attempt int not null default 0,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz
);

create index if not exists idx_task_subtasks_task_id
  on public.task_subtasks (task_id);

create index if not exists idx_task_subtasks_user_id
  on public.task_subtasks (user_id);

alter table public.task_subtasks enable row level security;
