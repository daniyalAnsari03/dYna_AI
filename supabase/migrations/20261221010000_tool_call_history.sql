-- Tool call history (plan "dYna Agents and Database Connector" v1, A5.6).
-- Approved by the owner on 2026-12-21. Additive only: three nullable columns
-- on the existing public.tool_calls table. Old rows keep NULL in them.
--   agent_name     : the agent that called the tool (Manager, Researcher, ...)
--   input_summary  : short input summary, max 500 characters, secrets and
--                    email bodies removed by the backend before insert
--   result_summary : short result summary, max 500 characters, same redaction
-- No data is changed or deleted. RLS and grants on public.tool_calls are
-- unchanged (service role from the backend only).
begin;
set local lock_timeout = '5s';

alter table public.tool_calls
  add column if not exists agent_name text,
  add column if not exists input_summary text,
  add column if not exists result_summary text;

alter table public.tool_calls
  add constraint tool_calls_agent_name_length
    check (agent_name is null or char_length(agent_name) <= 120),
  add constraint tool_calls_input_summary_length
    check (input_summary is null or char_length(input_summary) <= 500),
  add constraint tool_calls_result_summary_length
    check (result_summary is null or char_length(result_summary) <= 500);

comment on column public.tool_calls.agent_name is
  'Agent that called the tool (A5.6). NULL for rows written before 2026-12-21.';
comment on column public.tool_calls.input_summary is
  'Short redacted input summary, max 500 chars, never an email body (A5.6).';
comment on column public.tool_calls.result_summary is
  'Short redacted result summary, max 500 chars (A5.6).';

commit;
