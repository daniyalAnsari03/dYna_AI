-- Database connector, step B9.1 (plan "dYna Agents and Database Connector" v1, B3.1).
-- New table only. Holds the user's own Postgres connection, with the
-- connection string encrypted by the backend (AES-256-GCM, key only in the
-- backend .env). The secret columns are NULL after "Disconnect".
-- org_id: the owning company. dYna has no company table yet, so the backend
-- stores the owner's user id here (one-person company) until Company
-- Workspace exists. RLS on, no policies: only the service-role backend reads it.
begin;
set local lock_timeout = '5s';

create table if not exists public.database_connections (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  created_by uuid not null,
  name text not null check (char_length(name) between 1 and 60),
  provider text not null check (provider in ('supabase', 'neon', 'postgresql', 'railway', 'render', 'amazon_rds')),
  host text not null check (char_length(host) between 1 and 255),
  port integer not null check (port between 1 and 65535),
  database text not null check (char_length(database) between 1 and 128),
  ssl_mode text not null check (ssl_mode in ('require', 'verify-ca', 'verify-full')),
  secret_ciphertext text,
  secret_iv text,
  secret_tag text,
  key_id text,
  status text not null default 'connected' check (status in ('connected', 'failed', 'disconnected')),
  last_tested_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint database_connections_secret_complete check (
    (secret_ciphertext is null and secret_iv is null and secret_tag is null and key_id is null)
    or (secret_ciphertext is not null and secret_iv is not null and secret_tag is not null and key_id is not null)
  )
);

create index if not exists idx_database_connections_org_created
  on public.database_connections (org_id, created_at desc);

alter table public.database_connections enable row level security;

comment on table public.database_connections is
  'User-owned Postgres connections (B9.1). Secret is encrypted; never returned by any API.';
comment on column public.database_connections.org_id is
  'Owning company; equals the owner user id until Company Workspace exists.';

commit;
