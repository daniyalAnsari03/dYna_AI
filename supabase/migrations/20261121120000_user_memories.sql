-- User memory storage. RLS is enabled with no policies, matching the other
-- task tables; the service-role backend bypasses RLS. Text search uses the
-- 'simple' configuration, which works for English and Roman Urdu words.

create table if not exists public.user_memories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  scope text not null default 'user'
    check (scope in ('user', 'company', 'task', 'document')),
  category text not null default 'other'
    check (category in ('preference', 'profile', 'instruction', 'task_summary', 'decision', 'other')),
  content text not null check (char_length(content) <= 500),
  status text not null default 'pending'
    check (status in ('pending', 'active')),
  source text not null default 'manual'
    check (source in ('manual', 'suggested')),
  source_task_id uuid null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  search tsvector generated always as (to_tsvector('simple', content)) stored
);

create index if not exists idx_user_memories_user_id_status
  on public.user_memories (user_id, status);

create index if not exists idx_user_memories_search
  on public.user_memories using gin (search);

create table if not exists public.memory_settings (
  user_id uuid primary key,
  enabled boolean not null default true,
  allowed_categories text[] not null default '{preference,profile,instruction,task_summary,decision,other}',
  updated_at timestamptz not null default now()
);

alter table public.user_memories enable row level security;

alter table public.memory_settings enable row level security;
