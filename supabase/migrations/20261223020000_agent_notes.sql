-- The own memory of each agent: a few short lines per user (specs/agent-quality.md).
-- Additive only; no existing table is changed. Same pattern as user_memories.
create table if not exists public.agent_notes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  agent text not null check (char_length(agent) between 1 and 60),
  -- a note about a database goes away with that connection
  connection_id uuid null references public.database_connections(id) on delete cascade,
  content text not null check (char_length(content) between 1 and 500),
  source_task_id uuid null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists agent_notes_user_id_updated_at_idx
  on public.agent_notes (user_id, updated_at desc);
-- No policies: only the backend's service key reads and writes this table.
alter table public.agent_notes enable row level security;
