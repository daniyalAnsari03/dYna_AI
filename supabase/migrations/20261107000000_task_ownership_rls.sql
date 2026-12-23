-- Task ownership: tasks.user_id + Row Level Security on the task tables.
--
-- The backend talks to Postgres with the service key, which bypasses RLS.
-- Enabling RLS with NO policies is what blocks direct access through the
-- public (publishable/anon) key. The private storage bucket is untouched.
--
-- Existing tasks keep user_id NULL: they stay hidden from every user (the API
-- filters by user_id) and are not deleted.

alter table public.tasks
  add column if not exists user_id uuid;

create index if not exists idx_tasks_user_id
  on public.tasks (user_id);

-- Enable RLS (idempotent); no policies are created on purpose.
alter table public.tasks enable row level security;
alter table public.task_steps enable row level security;
alter table public.tool_calls enable row level security;
alter table public.approvals enable row level security;
alter table public.files enable row level security;
