-- Cost Manager: real provider usage events, user pricing and user budgets.
-- New tables only; no existing table or migration is changed.
-- RLS is enabled with no policies, matching the other task tables; the
-- service-role backend bypasses RLS and filters by user_id itself.

create table if not exists public.usage_events (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks (id) on delete cascade,
  user_id uuid not null,
  kind text not null check (kind in ('model', 'tool')),
  agent_name text not null,
  agent_instance_id text,
  model text,
  tool_name text,
  input_tokens integer check (input_tokens >= 0),
  output_tokens integer check (output_tokens >= 0),
  total_tokens integer check (total_tokens >= 0),
  source text not null check (source in ('provider', 'unavailable')),
  created_at timestamptz not null default now()
);

create index if not exists idx_usage_events_user_id_created_at
  on public.usage_events (user_id, created_at);

create index if not exists idx_usage_events_task_id
  on public.usage_events (task_id);

-- Prices are per one million tokens. The table starts empty: no model price
-- is seeded, and a model without a row is reported as "price not set".
create table if not exists public.model_pricing (
  user_id uuid not null,
  model text not null,
  input_per_million numeric(18,6) not null check (input_per_million >= 0),
  output_per_million numeric(18,6) not null check (output_per_million >= 0),
  currency text not null default 'USD' check (currency = 'USD'),
  updated_at timestamptz not null default now(),
  primary key (user_id, model)
);

create table if not exists public.usage_budgets (
  user_id uuid primary key,
  daily_limit numeric(18,2) check (daily_limit >= 0),
  monthly_limit numeric(18,2) check (monthly_limit >= 0),
  currency text not null default 'USD' check (currency = 'USD'),
  alerts_enabled boolean not null default true,
  updated_at timestamptz not null default now()
);

alter table public.usage_events enable row level security;

alter table public.model_pricing enable row level security;

alter table public.usage_budgets enable row level security;
