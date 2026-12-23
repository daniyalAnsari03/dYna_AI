-- Developer Preview (Phase 3): database-backed state for short-lived project previews.
-- Additive only: no existing migration is edited; no seed row is inserted.
-- The database is the source of truth: no in-memory cache, timer, background job or
-- local-disk write. RLS is enabled with no policies, matching the other user-scoped
-- tables; the service-role backend bypasses RLS and filters every query by user_id,
-- so another user's row is a 404, never a 403.
-- "expired" is a derived API state (expires_at < now()), not a stored status.

create table if not exists public.project_previews (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  user_id uuid not null,
  sandbox_id text,
  url text,
  port integer check (port between 1 and 65535),
  status text not null default 'starting'
    check (status in ('starting', 'running', 'stopped', 'failed')),
  start_command text
    check (start_command is null or char_length(start_command) <= 200),
  error text
    check (error is null or char_length(error) <= 500),
  log_tail text
    check (log_tail is null or char_length(log_tail) <= 4000),
  started_at timestamptz,
  expires_at timestamptz,
  stopped_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_project_previews_project_created_at
  on public.project_previews (project_id, created_at desc);

create index if not exists idx_project_previews_user_status
  on public.project_previews (user_id, status);

alter table public.project_previews enable row level security;

comment on table public.project_previews is
  'Preview lifecycle rows; sandbox name, URL and expiry live in the database only.';
comment on column public.project_previews.sandbox_id is
  'SDK sandbox name, the only reconnect key exposed by Sandbox.get; never an auth secret.';
comment on column public.project_previews.status is
  'starting|running|stopped|failed; expired is derived on read from expires_at.';
comment on column public.project_previews.url is
  'Public https://*.vercel.run domain; returned only to the owning user.';
comment on column public.project_previews.error is
  'Short secret-free failure note, capped at 500 characters.';
comment on column public.project_previews.log_tail is
  'Last redacted server log lines, capped at 4000 characters.';
