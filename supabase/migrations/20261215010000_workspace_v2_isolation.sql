begin;
set local lock_timeout = '3s';
create role app_reader nologin noinherit nosuperuser nobypassrls;
create role app_writer nologin noinherit nosuperuser nobypassrls;
create schema workspace_v2;
set local search_path = workspace_v2, pg_catalog;
revoke all on schema workspace_v2 from public;
grant usage on schema workspace_v2 to app_reader, app_writer;

create table users (
  created_at timestamptz not null default now(),
  user_id uuid primary key references auth.users(id),
  email text not null,
  role text not null default 'member' check (role in ('owner','admin','member'))
);

create table dyna_api_keys (
  created_at timestamptz not null default now(),
  user_id uuid not null references users(user_id),
  id uuid not null default gen_random_uuid(),
  primary key (user_id,id),
  key_hash text not null check (key_hash ~ '^[a-f0-9]{64}$'),
  prefix text not null,
  expires_at timestamptz not null default now() + interval '720 hours',
  revoked_at timestamptz,
  five_hour_cap numeric(14,8) not null default 2 check (five_hour_cap > 0),
  weekly_cap numeric(14,8) not null default 5 check (weekly_cap > 0),
  check (expires_at > created_at and expires_at <= created_at + interval '720 hours'),
  unique (user_id,key_hash)
);

create table secret_unlock_attempts (
  created_at timestamptz not null default now(),
  user_id uuid not null references users(user_id),
  id uuid not null default gen_random_uuid(),
  primary key (user_id,id),
  source text not null,
  success boolean not null
);

create table projects (
  created_at timestamptz not null default now(),
  user_id uuid not null references users(user_id),
  id uuid not null default gen_random_uuid(),
  primary key (user_id,id),
  key_id uuid not null,
  name text not null check (btrim(name) <> ''),
  description text not null default '',
  theme text not null default '',
  foreign key (user_id,key_id) references dyna_api_keys,
  unique (user_id,id,key_id)
);

create table project_instructions (
  created_at timestamptz not null default now(),
  user_id uuid not null references users(user_id),
  id uuid not null default gen_random_uuid(),
  primary key (user_id,id),
  project_id uuid not null,
  foreign key (user_id,project_id) references projects,
  instructions text not null,
  unique (user_id,project_id)
);

create table project_context_files (
  created_at timestamptz not null default now(),
  user_id uuid not null references users(user_id),
  id uuid not null default gen_random_uuid(),
  primary key (user_id,id),
  project_id uuid not null,
  foreign key (user_id,project_id) references projects,
  file_name text not null,
  storage_path text not null,
  unique (user_id,project_id,file_name)
);

create table threads (
  created_at timestamptz not null default now(),
  user_id uuid not null references users(user_id),
  id uuid not null default gen_random_uuid(),
  primary key (user_id,id),
  project_id uuid not null,
  foreign key (user_id,project_id) references projects,
  title text not null,
  status text not null default 'open' check (status in ('open','resolved')),
  unique (user_id,project_id,id)
);

create table thread_messages (
  created_at timestamptz not null default now(),
  user_id uuid not null references users(user_id),
  id uuid not null default gen_random_uuid(),
  primary key (user_id,id),
  thread_id uuid not null,
  side text not null check (side in ('manager','thread')),
  role text not null,
  body text not null,
  foreign key (user_id,thread_id) references threads
);

create table runs (
  created_at timestamptz not null default now(),
  user_id uuid not null references users(user_id),
  id uuid not null default gen_random_uuid(),
  primary key (user_id,id),
  project_id uuid not null,
  thread_id uuid not null,
  key_id uuid not null,
  model text not null check (model in ('dyna-5','dyna-5.5')),
  status text not null default 'pending',
  calls_used integer not null default 0 check (calls_used >= 0),
  calls_cap integer not null default 25 check (calls_cap > 0),
  cost_used numeric(14,8) not null default 0 check (cost_used >= 0),
  cost_cap numeric(14,8) not null check (cost_cap > 0),
  started_at timestamptz,
  ended_at timestamptz,
  stop_reason text,
  skill_versions jsonb not null default '{}',
  foreign key (user_id,project_id,thread_id) references threads(user_id,project_id,id),
  foreign key (user_id,project_id,key_id) references projects(user_id,id,key_id),
  unique (user_id,project_id,id),
  unique (user_id,key_id,id,model)
);

create table dyna_key_usage (
  created_at timestamptz not null default now(),
  user_id uuid not null references users(user_id),
  id uuid not null default gen_random_uuid(),
  primary key (user_id,id),
  key_id uuid not null,
  run_id uuid not null,
  model text not null,
  cost numeric(14,8) not null check (cost >= 0),
  tokens jsonb not null default '{}',
  foreign key (user_id,key_id,run_id,model) references runs(user_id,key_id,id,model)
);

create table run_steps (
  created_at timestamptz not null default now(),
  user_id uuid not null references users(user_id),
  id uuid not null default gen_random_uuid(),
  primary key (user_id,id),
  run_id uuid not null,
  foreign key (user_id,run_id) references runs,
  role text not null,
  step_number integer not null check (step_number > 0),
  tool text not null,
  input jsonb not null,
  output jsonb not null,
  status text not null,
  failure_name text,
  unique (user_id,run_id,step_number)
);

create table approvals (
  created_at timestamptz not null default now(),
  user_id uuid not null references users(user_id),
  id uuid not null default gen_random_uuid(),
  primary key (user_id,id),
  run_id uuid not null,
  foreign key (user_id,run_id) references runs,
  action jsonb not null,
  approver uuid check (approver = user_id),
  decision text check (decision in ('approved','rejected')),
  decided_at timestamptz,
  used_at timestamptz,
  check ((decision is null) = (decided_at is null) and (decision is null) = (approver is null)),
  check (used_at is null or (decision is not distinct from 'approved' and used_at >= decided_at))
);

create table project_files (
  created_at timestamptz not null default now(),
  user_id uuid not null references users(user_id),
  id uuid not null default gen_random_uuid(),
  primary key (user_id,id),
  project_id uuid not null,
  foreign key (user_id,project_id) references projects,
  path text not null check (btrim(path) <> ''),
  latest_revision_id uuid,
  unique (user_id,project_id,path),
  unique (user_id,project_id,id)
);

create table file_revisions (
  created_at timestamptz not null default now(),
  user_id uuid not null references users(user_id),
  id uuid not null default gen_random_uuid(),
  primary key (user_id,id),
  project_id uuid not null,
  file_id uuid not null,
  run_id uuid not null,
  content_hash text not null,
  content text not null check (octet_length(content) <= 65536),
  foreign key (user_id,project_id,file_id) references project_files(user_id,project_id,id),
  foreign key (user_id,project_id,run_id) references runs(user_id,project_id,id),
  unique (user_id,file_id,id)
);

create table memory_pages (
  created_at timestamptz not null default now(),
  user_id uuid not null references users(user_id),
  id uuid not null default gen_random_uuid(),
  primary key (user_id,id),
  project_id uuid not null,
  foreign key (user_id,project_id) references projects,
  slug text not null,
  unique (user_id,project_id,slug)
);

create table memory_versions (
  created_at timestamptz not null default now(),
  user_id uuid not null references users(user_id),
  id uuid not null default gen_random_uuid(),
  primary key (user_id,id),
  page_id uuid not null,
  content text not null,
  content_hash text not null,
  written_by text not null,
  foreign key (user_id,page_id) references memory_pages
);

create table run_scratch_notes (
  created_at timestamptz not null default now(),
  user_id uuid not null references users(user_id),
  id uuid not null default gen_random_uuid(),
  primary key (user_id,id),
  run_id uuid not null,
  foreign key (user_id,run_id) references runs,
  body text not null
);

alter table project_files add foreign key (user_id,id,latest_revision_id)
  references file_revisions(user_id,file_id,id);
create index on secret_unlock_attempts(user_id,source,created_at);
create index on dyna_key_usage(user_id,key_id,created_at);
create index on thread_messages(user_id,thread_id,created_at);
create index on memory_versions(user_id,page_id,created_at);
create index on run_scratch_notes(user_id,run_id,created_at);

do $policies$
declare
  t text;
begin
  for t in select tablename from pg_catalog.pg_tables where schemaname = 'workspace_v2'
  loop
    execute format('alter table workspace_v2.%I enable row level security', t);
    execute format('alter table workspace_v2.%I force row level security', t);
    execute format($policy$
      create policy request_owner on workspace_v2.%I to app_reader, app_writer
      using (user_id = nullif(current_setting('workspace.user_id',true),'')::uuid)
      with check (user_id = nullif(current_setting('workspace.user_id',true),'')::uuid)
    $policy$, t);
  end loop;
end
$policies$;

revoke all on all tables in schema workspace_v2 from public;
grant select on all tables in schema workspace_v2 to app_reader, app_writer;
grant insert (user_id,email) on users to app_writer;
grant insert (user_id,run_id,action) on approvals to app_writer;
grant insert on dyna_api_keys,
  secret_unlock_attempts,
  projects,
  project_instructions,
  project_context_files,
  threads,
  thread_messages,
  runs,
  dyna_key_usage,
  run_steps,
  project_files,
  file_revisions,
  memory_pages,
  memory_versions,
  run_scratch_notes to app_writer;
grant update (revoked_at) on dyna_api_keys to app_writer;
grant update (name,description,theme) on projects to app_writer;
grant update (instructions) on project_instructions to app_writer;
grant update (title,status) on threads to app_writer;
grant update (status,calls_used,cost_used,started_at,ended_at,stop_reason) on runs to app_writer;
grant update (latest_revision_id) on project_files to app_writer;
commit;
