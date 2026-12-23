-- Feature 1: one row per planned team agent.
-- Additive only: no existing table is changed. RLS is enabled with no policies,
-- matching the other task tables; the service-role backend bypasses RLS.

create table if not exists public.task_agents (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks (id) on delete cascade,
  agent_key text not null,
  agent_name text not null,
  position int not null,
  tools text[] not null default '{}',
  focus text,
  plan_source text not null
    check (plan_source in ('planned', 'fallback')),
  attempts int not null check (attempts in (1, 2)),
  status text not null default 'planned'
    check (status in ('planned', 'running', 'done', 'failed')),
  started_at timestamptz,
  finished_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_task_agents_task_id
  on public.task_agents (task_id);

alter table public.task_agents enable row level security;
