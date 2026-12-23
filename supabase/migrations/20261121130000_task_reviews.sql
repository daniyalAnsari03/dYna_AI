create table if not exists public.task_reviews (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks (id) on delete cascade,
  user_id uuid not null,
  attempt int not null default 1,
  status text not null check (status in ('passed', 'failed')),
  checks jsonb not null default '[]'::jsonb,
  feedback text,
  revision_requested boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists idx_task_reviews_task_id_attempt
  on public.task_reviews (task_id, attempt);

alter table public.task_reviews enable row level security;
