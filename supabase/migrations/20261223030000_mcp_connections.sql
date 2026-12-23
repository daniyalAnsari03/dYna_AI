-- "Add custom MCP" (ts-service/specs/custom-mcp.md). New table only.
-- One row per MCP server of a user. The link, the key and the login data are
-- one secret, encrypted by the backend (AES-256-GCM, key only in the backend
-- .env); it is NULL after "Disconnect". RLS on, no policies: only the
-- service-role backend reads it. org_id = the owner's user id (see
-- database_connections).
begin;
set local lock_timeout = '5s';

create table if not exists public.mcp_connections (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  created_by uuid not null,
  name text not null check (char_length(name) between 1 and 60),
  host text not null check (char_length(host) between 1 and 255),
  auth text not null check (auth in ('none', 'key', 'oauth')),
  secret_ciphertext text,
  secret_iv text,
  secret_tag text,
  key_id text,
  status text not null default 'connected' check (status in ('pending', 'connected', 'failed', 'disconnected')),
  tools jsonb not null default '[]'::jsonb check (jsonb_typeof(tools) = 'array'),
  settings jsonb not null default '{}'::jsonb check (jsonb_typeof(settings) = 'object'),
  last_tested_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint mcp_connections_secret_complete check (
    (secret_ciphertext is null and secret_iv is null and secret_tag is null and key_id is null)
    or (secret_ciphertext is not null and secret_iv is not null and secret_tag is not null and key_id is not null)
  )
);

create index if not exists idx_mcp_connections_org_created
  on public.mcp_connections (org_id, created_at desc);

alter table public.mcp_connections enable row level security;

comment on table public.mcp_connections is
  'MCP servers added by users. The secret (link, key, login) is encrypted and never returned by any API.';
comment on column public.mcp_connections.tools is
  'Tool list as read from the server: name, title, description, input_schema, group.';
comment on column public.mcp_connections.settings is
  'Permission per tool name chosen by the user; a missing name uses the safe default.';

commit;
