-- PIN for locked chats (docs/chat-features, part 3). New tables only.
--   chat_pins    : one 4-digit PIN per account, stored only as a salted scrypt
--                  hash, with the count of wrong tries and the wait after them.
--   chat_unlocks : which sign-in may read the locked chats, and until when.
begin;
set local lock_timeout = '5s';

create table if not exists public.chat_pins (
  user_id uuid primary key references auth.users (id) on delete cascade,
  pin_hash text not null check (pin_hash like 'scrypt$%'),
  failed_attempts integer not null default 0 check (failed_attempts >= 0),
  blocked_until timestamptz,
  -- "Forgot PIN?": only a sign-in after this time, in another session, may
  -- set a new PIN
  reset_after timestamptz,
  reset_session text,
  updated_at timestamptz not null default now(),
  check ((reset_after is null) = (reset_session is null))
);

create table if not exists public.chat_unlocks (
  user_id uuid not null references public.chat_pins (user_id) on delete cascade,
  session_id text not null check (char_length(session_id) between 1 and 100),
  expires_at timestamptz not null,
  primary key (user_id, session_id)
);

-- No policies on purpose: only the backend (service role) uses these tables.
alter table public.chat_pins enable row level security;
alter table public.chat_unlocks enable row level security;

commit;
