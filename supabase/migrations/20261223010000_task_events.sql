-- Live events of running tasks, for hosting where requests do not share memory
-- (specs/vercel-only.md). Additive only; no existing table is changed.
create table if not exists public.task_events (
  id bigint generated always as identity primary key,
  task_id uuid not null references public.tasks(id) on delete cascade,
  name text not null,
  data jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists task_events_task_id_id_idx on public.task_events (task_id, id);
create index if not exists task_events_created_at_idx on public.task_events (created_at);
-- A decided approval is carried out by exactly one request.
create unique index if not exists task_events_approval_taken_idx
  on public.task_events ((data->>'approval_id')) where name = 'approval_taken';
-- No policies: only the backend's service key reads and writes this table.
alter table public.task_events enable row level security;
