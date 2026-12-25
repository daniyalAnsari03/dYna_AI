-- dYna Business: an Excel file can bring products with sizes and colours.
-- One function gets wider; a file without sizes and colours is saved as before.
begin;

create or replace function public.biz_save_import(p_shop uuid, p_user uuid, p_draft uuid, p_data jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_item jsonb;
  v_count integer := 0;
begin
  if not public.biz_allowed(p_shop, p_user, array['owner', 'manager']) then
    perform public.biz_stop('not_allowed');
  end if;
  for v_item in select i from jsonb_array_elements(p_data -> 'items') i loop
    perform public.biz_save_product(p_shop, p_user, p_draft, v_item, false);
    v_count := v_count + 1;
  end loop;
  -- products in sizes and colours, always in the same order; those that are there get the new ones
  for v_item in select s from jsonb_array_elements(coalesce(p_data -> 'styles', '[]'::jsonb)) s order by s ->> 'id' nulls last, s ->> 'name' loop
    perform public.biz_save_style(p_shop, p_user, p_draft, v_item);
    v_count := v_count + 1;
  end loop;
  insert into public.biz_changes (shop_id, actor_id, action, details)
    values (p_shop, p_user, 'products.imported',
      jsonb_build_object('count', v_count, 'file', p_data ->> 'file', 'draft_id', p_draft));
  return jsonb_build_object('count', v_count);
end $$;

revoke all on function public.biz_save_import(uuid, uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.biz_save_import(uuid, uuid, uuid, jsonb) to service_role;

notify pgrst, 'reload schema';
commit;
