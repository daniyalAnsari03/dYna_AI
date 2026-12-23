-- Locked chats (docs/chat-features, part 3). New table only.
-- A row means: the backend refuses this chat until the PIN was entered.
begin;
set local lock_timeout = '5s';

create table if not exists public.chat_locks (
  user_id uuid not null,
  conversation_id uuid not null,
  -- first question of the chat; the lock goes when the chat is really deleted
  task_id uuid not null references public.tasks (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, conversation_id)
);

create index if not exists idx_chat_locks_task_id on public.chat_locks (task_id);

-- No policies on purpose: only the backend (service role) uses this table.
alter table public.chat_locks enable row level security;

commit;
