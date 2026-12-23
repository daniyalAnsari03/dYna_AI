-- Database connector, step B9.5 (plan B3.3). New table only.
-- Per-connection setting for each of the 8 database tools. A tool with no
-- row uses its default (list_tables / describe_table always_allow, the read
-- and write tools needs_approval, delete_row blocked).
begin;
set local lock_timeout = '5s';

create table if not exists public.tool_permissions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  connection_id uuid not null references public.database_connections (id) on delete cascade,
  tool_name text not null check (tool_name in (
    'list_tables', 'describe_table', 'show_rows', 'count_rows',
    'sum_and_group', 'add_row', 'update_row', 'delete_row'
  )),
  setting text not null check (setting in ('always_allow', 'needs_approval', 'always_ask', 'blocked')),
  updated_by uuid not null,
  updated_at timestamptz not null default now(),
  unique (connection_id, tool_name)
);

create index if not exists idx_tool_permissions_org_connection
  on public.tool_permissions (org_id, connection_id);

alter table public.tool_permissions enable row level security;

commit;
