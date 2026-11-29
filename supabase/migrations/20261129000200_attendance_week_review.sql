-- Weekly attendance review for Admin → Attendance → Weekly review. Same data
-- as the Monday HR summary (public.attendance_week_digest). Admin and HR
-- only; phone numbers and delivery flags are left out. (The page works out
-- "3+ days in a row" from the week itself; the per-day alert lookups the PDF
-- does are too slow for a browser request.)

create or replace function public.attendance_week_review(p_from date default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = core, public
as $$
declare
  v jsonb;
begin
  if not (core.is_admin() or core.has_role('hr')) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  v := public.attendance_week_digest(p_from);
  return jsonb_set(
    v,
    '{staff}',
    coalesce((select jsonb_agg(x - 'phone' - 'user_id' - 'sent') from jsonb_array_elements(v->'staff') x), '[]'::jsonb)
  );
end;
$$;
revoke all on function public.attendance_week_review(date) from public, anon;
grant execute on function public.attendance_week_review(date) to authenticated;
