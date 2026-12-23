begin;
set local lock_timeout = '3s';
alter table public.projects add column workspace jsonb, add column workspace_revision integer not null default 0;

create function public.save_workspace(owner_id uuid, target_id uuid, expected integer, document jsonb, changes jsonb)
returns boolean language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  update public.projects set workspace = document, workspace_revision = expected + 1,
    name = document->>'name', updated_at = now()
  where id = target_id and user_id = owner_id and workspace_revision = expected and workspace is not null;
  if not found then return false; end if;
  insert into public.project_files(project_id,path,content,size_bytes)
    select target_id, entry.key, entry.value, octet_length(entry.value) from jsonb_each_text(changes) entry
    on conflict (project_id,path) do update set content = excluded.content, size_bytes = excluded.size_bytes, updated_at = now();
  if (select count(*) > 40 or sum(size_bytes) > 1048576 from public.project_files where project_id = target_id) then
    raise exception 'Project too large';
  end if;
  return true;
end;
$$;
revoke execute on function public.save_workspace(uuid,uuid,integer,jsonb,jsonb) from public, anon, authenticated;
grant execute on function public.save_workspace(uuid,uuid,integer,jsonb,jsonb) to service_role;
commit;
