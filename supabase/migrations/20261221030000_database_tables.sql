-- Database connector, step B9.3 (plan B3.2). New table only.
-- Snapshot of the user's database catalog (tables and columns), refreshed by
-- "Refresh tools list". hidden = "Hide from dYna"; user_note = short owner
-- note for unclear names; missing = the table is gone since the last refresh.
-- Removed together with its connection ("Remove"); "Disconnect" keeps it.
begin;
set local lock_timeout = '5s';

create table if not exists public.database_tables (
  id uuid primary key default gen_random_uuid(),
  connection_id uuid not null references public.database_connections (id) on delete cascade,
  org_id uuid not null,
  schema_name text not null check (char_length(schema_name) between 1 and 128),
  table_name text not null check (char_length(table_name) between 1 and 128),
  columns jsonb not null default '[]'::jsonb check (jsonb_typeof(columns) = 'array'),
  primary_key_column text,
  hidden boolean not null default false,
  user_note text check (user_note is null or char_length(user_note) <= 200),
  missing boolean not null default false,
  refreshed_at timestamptz not null default now(),
  unique (connection_id, schema_name, table_name)
);

create index if not exists idx_database_tables_org_connection
  on public.database_tables (org_id, connection_id);

alter table public.database_tables enable row level security;

comment on column public.database_tables.columns is
  'Array of {name, type, nullable, is_primary_key} from the user database catalog.';
comment on column public.database_tables.primary_key_column is
  'Single-column primary key, NULL when none or composite (writes need it, R8).';

commit;
