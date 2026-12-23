-- Developer Workspace (Phase 2): one private, database-backed project per build task.
-- Additive only: no existing migration is edited; tasks gains one nullable column.
-- The database is the source of truth. RLS is enabled with no policies, matching the
-- other user-scoped tables; the service-role backend bypasses RLS and filters by
-- user_id itself, so another user's row is a 404, never a 403.

create table if not exists public.projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  task_id uuid references public.tasks (id) on delete set null,
  name text
    check (name is null or char_length(trim(name)) <= 80),
  stack text
    check (stack is null or stack in ('html-css-js', 'react-ts', 'nextjs', 'tailwind', 'python')),
  status text not null default 'draft'
    check (status in ('draft', 'ready', 'failed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.project_files (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  path text not null,
  content text not null,
  size_bytes integer not null,
  updated_at timestamptz not null default now(),
  unique (project_id, path),
  constraint project_files_path_check check (
    char_length(path) between 1 and 200
    and path ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,59}(/[A-Za-z0-9][A-Za-z0-9._-]{0,59}){0,7}$'
    and path !~ '\.\.'
    and path ~* '\.(html|htm|css|js|jsx|mjs|cjs|ts|tsx|json|md|txt|py|yml|yaml|svg)$'
    and lower(path) !~ '(^|/)(credentials\.json|id_rsa|\.npmrc|\.htpasswd)$'
    and lower(path) !~ '\.(pem|key|p12)$'
  ),
  constraint project_files_size_check check (
    size_bytes between 0 and 65536
    and size_bytes = octet_length(content)
  )
);

alter table public.tasks
  add column if not exists project_id uuid
    references public.projects (id) on delete set null;

create index if not exists idx_projects_user_created_at
  on public.projects (user_id, created_at desc);

create index if not exists idx_projects_task_id
  on public.projects (task_id);

create index if not exists idx_projects_status
  on public.projects (status);

create index if not exists idx_project_files_project_id_updated_at
  on public.project_files (project_id, updated_at desc);

create index if not exists idx_tasks_project_id
  on public.tasks (project_id);

alter table public.projects enable row level security;

alter table public.project_files enable row level security;

comment on table public.projects is
  'Private build workspace; the database row is the source of truth, never local disk.';
comment on column public.projects.status is
  'draft while the worker writes files, ready on completion, failed on terminal error.';
comment on table public.project_files is
  'Relative safe paths and text content of one project; no binaries or secret files.';
comment on column public.project_files.size_bytes is
  'octet_length(content); capped at 65536 bytes by check constraint.';
