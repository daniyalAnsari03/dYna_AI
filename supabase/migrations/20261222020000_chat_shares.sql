-- Public read-only links of a chat (docs/chat-features, part 3). New table only.
-- One link per chat. snapshot holds the questions, answers and data cards as
-- they were when the link was made; it holds no email address, no steps, no
-- approvals and no ids. The backend checks the chat again on every read, so a
-- deleted or locked chat is never shown.
begin;
set local lock_timeout = '5s';

create table if not exists public.chat_shares (
  id uuid primary key default gen_random_uuid(),
  token text not null unique check (char_length(token) between 32 and 64),
  user_id uuid not null,
  conversation_id uuid not null,
  -- first question of the chat; the link goes when the chat is really deleted
  task_id uuid not null references public.tasks (id) on delete cascade,
  snapshot jsonb not null check (jsonb_typeof(snapshot) = 'object'),
  created_at timestamptz not null default now(),
  unique (user_id, conversation_id)
);

create index if not exists idx_chat_shares_task_id on public.chat_shares (task_id);

-- No policies on purpose: only the backend (service role) reads this table.
alter table public.chat_shares enable row level security;

commit;
