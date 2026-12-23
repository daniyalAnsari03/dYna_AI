-- Remove the website-builder feature (Developer Workspace, Developer Preview,
-- project workspace save, Workspace V2). Approved by the owner on 2026-12-21.
-- Old migrations are not edited; this migration undoes their objects.
-- Data was backed up before this ran (D:\TaskForce_Codex_backup_2026-12-21\db_backup.sql).
-- Chat, task, approval-center (public.approvals), memory, cost, analytics and
-- marketplace tables are NOT touched.
begin;
set local lock_timeout = '5s';

-- 1. The only foreign key from a kept table into the dropped tables:
--    public.tasks.project_id -> public.projects (20261126000000_dev_projects.sql).
alter table public.tasks drop constraint if exists tasks_project_id_fkey;
drop index if exists public.idx_tasks_project_id;
alter table public.tasks drop column if exists project_id;

-- 2. Project workspace save function (20261215000000_project_workspace.sql).
drop function if exists public.save_workspace(uuid, uuid, integer, jsonb, jsonb);

-- 3. Developer Workspace + Preview tables (20261126000000, 20261127000000).
--    projects.workspace / workspace_revision go with public.projects.
drop table if exists public.project_previews;
drop table if exists public.project_files;
drop table if exists public.projects;

-- 4. Workspace V2 (20261215010000, 20261215020000): its schema holds users,
--    projects, threads, runs, run_steps, thread_messages, file_revisions,
--    project_instructions, project_context_files, memory_pages,
--    memory_versions, run_scratch_notes, dyna_api_keys, dyna_key_usage,
--    secret_unlock_attempts, project_files, approvals, the
--    guard_approval_update() function, its trigger and RLS policies.
drop schema if exists workspace_v2 cascade;

-- 5. Workspace V2 roles. Their only grants were on the workspace_v2 schema
--    and its tables, which step 4 removed (checked with a read-only query:
--    no other table, schema, function, database or default grants, and no
--    owned objects). Dropping a role also removes its role memberships.
--    dyna_workspace_backend is the login role the Workspace V2 backend used
--    (WORKSPACE_DATABASE_URL); it serves nothing else.
do $roles$
declare
  r text;
begin
  foreach r in array array['dyna_workspace_backend', 'app_writer', 'app_reader']
  loop
    if exists (select 1 from pg_catalog.pg_roles where rolname = r) then
      execute format('drop role %I', r);
    end if;
  end loop;
end
$roles$;

commit;
