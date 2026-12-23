-- Approval Center: additive columns for generic approval review.
-- Existing rows stay valid: action_type defaults to send_email and every new
-- descriptive/result field is nullable. No old migration is edited.

alter table public.approvals
  add column if not exists user_id uuid,
  add column if not exists action_type text not null default 'send_email',
  add column if not exists agent_name text,
  add column if not exists reason text,
  add column if not exists decision_comment text,
  add column if not exists execution_status text,
  add column if not exists execution_error text;

-- approvals had no user_id; backfill from the owning task in the same migration.
-- Tasks with a null user_id remain hidden from every user, as in the ownership migration.
update public.approvals a
   set user_id = t.user_id
  from public.tasks t
 where a.user_id is null
   and a.task_id = t.id
   and t.user_id is not null;

-- Widen the status check without dropping any existing status value.
alter table public.approvals drop constraint if exists approvals_status_check;
alter table public.approvals add constraint approvals_status_check
  check (status in ('pending', 'approved', 'rejected', 'changes_requested', 'expired'));

alter table public.approvals drop constraint if exists approvals_decision_comment_length_check;
alter table public.approvals add constraint approvals_decision_comment_length_check
  check (decision_comment is null or char_length(decision_comment) <= 500);

alter table public.approvals drop constraint if exists approvals_execution_status_check;
alter table public.approvals add constraint approvals_execution_status_check
  check (execution_status is null or execution_status in ('ok', 'failed'));

create index if not exists idx_approvals_user_status_created_at
  on public.approvals (user_id, status, created_at desc);

comment on column public.approvals.user_id is
  'Owner of the approval, backfilled from tasks.user_id (Approval Center).';
comment on column public.approvals.action_type is
  'Generic action key; only send_email is created today (Approval Center).';
comment on column public.approvals.reason is
  'Fixed per-action reason shown in the Approval Center; never LLM text.';
comment on column public.approvals.decision_comment is
  'User decision comment, max 500 chars (Approval Center).';
comment on column public.approvals.execution_status is
  'ok|failed result of the approved side effect (Approval Center).';
comment on column public.approvals.execution_error is
  'Short, secret-free execution error (Approval Center).';
