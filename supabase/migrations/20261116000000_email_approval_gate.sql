-- E0.6b: backend approval gate for the email tool.
-- Additive only: existing rows keep working with NULLs in the new columns.
alter table public.approvals
  add column if not exists payload_hash text,
  add column if not exists decided_by uuid,
  add column if not exists executed_at timestamptz;

comment on column public.approvals.payload_hash is
  'SHA-256 of the exact email payload the user approved (E0.6b).';
comment on column public.approvals.decided_by is
  'User who approved/rejected the request (E0.6b).';
comment on column public.approvals.executed_at is
  'Set when the approved side effect ran; prevents duplicate sends (E0.6b).';

create index if not exists approvals_task_hash_idx
  on public.approvals (task_id, payload_hash);
