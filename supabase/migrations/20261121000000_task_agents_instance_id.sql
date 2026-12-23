alter table public.task_agents
  add column if not exists instance_id text;

notify pgrst, 'reload schema';