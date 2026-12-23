-- Look of created files (docs/chat-features, part 4). Approved by the owner on
-- 2026-12-22. Additive only: one nullable column on public.files.
--   design : layout and colors of a PDF or Excel file, e.g. "editorial:teal".
--            The next file of the same user gets another look. Old files and
--            Markdown files keep NULL.
-- No data is changed. RLS and grants on public.files are unchanged (service
-- role from the backend only).
begin;
set local lock_timeout = '5s';

alter table public.files
  add column if not exists design text
    check (design is null or char_length(design) between 1 and 60);

comment on column public.files.design is
  'Layout and colors of a created PDF or Excel file. NULL: no design.';

commit;
