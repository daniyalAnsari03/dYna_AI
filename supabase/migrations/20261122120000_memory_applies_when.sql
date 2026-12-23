alter table public.user_memories add column applies_when text not null default 'always';

alter table public.user_memories add constraint user_memories_applies_when_check
  check (applies_when in ('always', 'documents', 'email', 'chat'));
