-- AI Marketplace: curated, data-only agents that a user can install personally.
-- New tables only; no existing table or migration is changed. RLS is enabled
-- with no policies, matching the other user-scoped tables; the service-role
-- backend bypasses RLS and filters every query by user_id itself.
-- No catalog rows are inserted here: the catalog is seeded by a separate,
-- offline SQL seed file documented in ts-service/specs/marketplace.md.

create table if not exists public.marketplace_agents (
  key text primary key
    check (key ~ '^mp_[a-z][a-z0-9_]*$' and char_length(key) between 4 and 64),
  name text not null
    check (char_length(trim(name)) between 1 and 80),
  category text not null
    check (category in ('Business', 'Finance', 'Marketing', 'Sales', 'HR', 'Support', 'Development')),
  description text not null
    check (char_length(trim(description)) between 1 and 300),
  responsibilities jsonb not null
    check (
      case
        when jsonb_typeof(responsibilities) = 'array'
          then jsonb_array_length(responsibilities) between 2 and 4
        else false
      end
    ),
  example_tasks jsonb not null
    check (
      case
        when jsonb_typeof(example_tasks) = 'array'
          then jsonb_array_length(example_tasks) between 1 and 3
        else false
      end
    ),
  allowed_tools text[] not null
    check (
      allowed_tools <@ array['web_search', 'create_pdf', 'create_xlsx']::text[]
      and cardinality(allowed_tools) between 1 and 3
    ),
  instructions text not null
    check (char_length(trim(instructions)) between 1 and 8000),
  version integer not null
    check (version between 1 and 9999),
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create index if not exists idx_marketplace_agents_category_active
  on public.marketplace_agents (category, is_active, key);

create table if not exists public.user_installed_agents (
  user_id uuid not null,
  agent_key text not null
    references public.marketplace_agents (key) on delete cascade,
  enabled boolean not null default true,
  custom_instructions text
    check (custom_instructions is null or char_length(trim(custom_instructions)) <= 1000),
  installed_version integer not null
    check (installed_version between 1 and 9999),
  installed_at timestamptz not null default now(),
  primary key (user_id, agent_key)
);

create index if not exists idx_user_installed_agents_user_enabled
  on public.user_installed_agents (user_id, enabled, agent_key);

create index if not exists idx_user_installed_agents_user_installed_at
  on public.user_installed_agents (user_id, installed_at desc);

alter table public.marketplace_agents enable row level security;

alter table public.user_installed_agents enable row level security;

comment on table public.marketplace_agents is
  'Curated marketplace catalog; plain-text data only, never executable code.';
comment on column public.marketplace_agents.allowed_tools is
  'Subset of web_search, create_pdf, create_xlsx; no email or code tools.';
comment on table public.user_installed_agents is
  'Personal installs; (user_id, agent_key) is the unique key, scoped by the service role.';
