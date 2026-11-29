-- Attendance review over any period (a week, a full month, custom dates).
-- core.attendance_range_digest does the work once per employee (one
-- core.attendance_issues call covering the month start to the period end);
-- the weekly digest used by the Monday messages is now a thin wrapper.

create or replace function core.attendance_range_digest(p_from date, p_to date)
returns jsonb
language sql
stable
security definer
set search_path = core, public
as $$
  with m as (select date_trunc('month', p_to)::date as month_start)
  select jsonb_build_object(
    'from', p_from, 'to', p_to, 'month', (select month_start from m),
    'staff', coalesce((
      select jsonb_agg(row order by row->>'name')
      from (
        select jsonb_build_object(
          'employee_id', e.id,
          'user_id', e.user_id,
          'name', coalesce(nullif(e.first_name, ''), split_part(e.full_name, ' ', 1)),
          'full_name', e.full_name,
          'phone', e.phone,
          'outlet_id', e.outlet_id,
          'outlet', (select coalesce(o.display_name, o.name) from public.flax_outlets o where o.id = e.outlet_id),
          'sent', exists (select 1 from core.attendance_nudges_log l
                          where l.employee_id = e.id and l.kind = 'weekly' and l.period = p_from and l.error is null),
          'counts', (select jsonb_build_object(
                       'punched', count(*) filter (where is_working),
                       'P', count(*) filter (where status = 'P'),
                       'HD', count(*) filter (where status = 'HD'),
                       'A', count(*) filter (where status = 'A'),
                       'WO', count(*) filter (where status = 'WO'),
                       'L', count(*) filter (where status in ('PL', 'UPL')),
                       'worked', coalesce(sum(worked), 0))
                     from (select distinct on (d) d, status, worked, is_working
                           from jsonb_to_recordset(x.rows) as r(d date, status text, worked int, is_working boolean, kind text, label text, minutes int)
                           where d >= p_from) dd),
          'issues', coalesce((select jsonb_agg(jsonb_build_object('d', d, 'kind', kind, 'label', label, 'minutes', minutes) order by d, kind)
                              from jsonb_to_recordset(x.rows) as r(d date, status text, worked int, is_working boolean, kind text, label text, minutes int)
                              where d >= p_from and kind is not null), '[]'::jsonb),
          'month_lates', (select count(distinct d)
                          from jsonb_to_recordset(x.rows) as r(d date, status text, worked int, is_working boolean, kind text, label text, minutes int)
                          where d >= (select month_start from m) and kind = 'late')
        ) row
        from core.attendance_nudge_staff(p_to) e
        cross join lateral (
          select jsonb_agg(to_jsonb(i)) as rows
          from core.attendance_issues(e.id, least(p_from, (select month_start from m)), p_to) i
        ) x
        where e.phone is not null or e.user_id is not null
      ) s
    ), '[]'::jsonb)
  )
$$;
revoke all on function core.attendance_range_digest(date, date) from public, anon, authenticated;

-- Weekly digest (Monday messages + HR PDF): last Mon–Sun by default.
create or replace function public.attendance_week_digest(p_from date default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = core, public
as $$
declare
  v_from date := coalesce(p_from, date_trunc('week', (now() at time zone 'Asia/Kolkata')::date - 7)::date);
begin
  return core.attendance_range_digest(v_from, v_from + 6);
end;
$$;
revoke all on function public.attendance_week_digest(date) from public, anon, authenticated;
grant execute on function public.attendance_week_digest(date) to service_role;

-- Admin → Attendance → Review. Admin and HR only; no phone numbers.
-- Default: this month up to yesterday. Days end at yesterday (today is still
-- going, so its punch-outs would show as missing). Capped at 62 days.
create or replace function public.attendance_review(p_from date default null, p_to date default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = core, public
as $$
declare
  v_last date := (now() at time zone 'Asia/Kolkata')::date - 1;
  v_from date := coalesce(p_from, date_trunc('month', v_last)::date);
  v_to date := least(coalesce(p_to, v_last), v_last);
  v jsonb;
begin
  if not (core.is_admin() or core.has_role('hr')) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if v_to < v_from or v_to - v_from > 62 then
    raise exception 'BAD_RANGE' using errcode = 'P0001';
  end if;
  v := core.attendance_range_digest(v_from, v_to);
  return jsonb_set(
    v,
    '{staff}',
    coalesce((select jsonb_agg(x - 'phone' - 'user_id' - 'sent') from jsonb_array_elements(v->'staff') x), '[]'::jsonb)
  );
end;
$$;
revoke all on function public.attendance_review(date, date) from public, anon;
grant execute on function public.attendance_review(date, date) to authenticated;

notify pgrst, 'reload schema';
