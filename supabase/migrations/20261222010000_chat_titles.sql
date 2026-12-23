-- Short chat names (docs/chat-features, part 2). Approved by the owner on
-- 2026-12-22. Additive only: one nullable column on public.tasks.
--   title : name of the chat, at most 5 words, written for the first question
--           of a new chat. Old chats and follow-up questions keep NULL and
--           show their text as before.
-- No data is changed. RLS and grants on public.tasks are unchanged (service
-- role from the backend only).
begin;
set local lock_timeout = '5s';

alter table public.tasks
  add column if not exists title text
    check (title is null or char_length(title) between 1 and 80);

comment on column public.tasks.title is
  'Short chat name of the first question (max 5 words). NULL: show the question.';

commit;
