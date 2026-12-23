-- Agent Performance: user feedback and rule-based improvement suggestions.
-- New tables only; no existing table or migration is changed. RLS is enabled
-- with no policies, matching the other task tables; the service-role backend
-- bypasses RLS and filters every query by user_id itself.

create table if not exists public.agent_feedback (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  task_id uuid not null references public.tasks (id) on delete cascade,
  agent_name text null,
  rating text not null check (rating in ('up', 'down')),
  comment text null check (char_length(comment) <= 300),
  created_at timestamptz not null default now()
);

create index if not exists idx_agent_feedback_user_agent_created_at
  on public.agent_feedback (user_id, agent_name, created_at desc);

create index if not exists idx_agent_feedback_user_task
  on public.agent_feedback (user_id, task_id);

create table if not exists public.agent_suggestions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  agent_name text not null,
  rule_id text not null,
  message text not null,
  evidence jsonb not null default '{}'::jsonb,
  status text not null default 'open'
    check (status in ('open', 'approved', 'dismissed')),
  created_at timestamptz not null default now(),
  decided_at timestamptz null,
  unique (user_id, agent_name, rule_id)
);

create index if not exists idx_agent_suggestions_user_status_created_at
  on public.agent_suggestions (user_id, status, created_at desc);

create index if not exists idx_agent_suggestions_user_agent
  on public.agent_suggestions (user_id, agent_name);

alter table public.agent_feedback enable row level security;

alter table public.agent_suggestions enable row level security;
