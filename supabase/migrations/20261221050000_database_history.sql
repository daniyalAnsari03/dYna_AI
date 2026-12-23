-- Database connector, history (plan B3.5). New table only.
-- One row per database tool call (read and write): what, when, which tool,
-- old -> new values for writes, who approved. Kept when a connection is
-- removed, so connection_id has no foreign key and connection_name is copied.
-- Created with the read tools (B9.6) because every call writes history (B5).
begin;
set local lock_timeout = '5s';

create table if not exists public.database_history (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  connection_id uuid not null,
  connection_name text check (connection_name is null or char_length(connection_name) <= 60),
  task_id uuid,
  agent_name text check (agent_name is null or char_length(agent_name) <= 120),
  tool_name text not null check (char_length(tool_name) <= 40),
  table_name text check (table_name is null or char_length(table_name) <= 128),
  row_key text check (row_key is null or char_length(row_key) <= 200),
  input_summary text check (input_summary is null or char_length(input_summary) <= 500),
  old_values jsonb,
  new_values jsonb,
  result_summary text check (result_summary is null or char_length(result_summary) <= 500),
  status text not null check (status in ('ok', 'failed', 'rejected', 'blocked')),
  approved_by uuid,
  created_at timestamptz not null default now()
);

create index if not exists idx_database_history_org_connection_created
  on public.database_history (org_id, connection_id, created_at desc);

alter table public.database_history enable row level security;

commit;
