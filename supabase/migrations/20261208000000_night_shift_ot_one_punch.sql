-- Attendance fixes (founder's list, 8 Dec 2026).
--
-- 1. Night shifts: the punch button reset at 4am, so a night shift still
--    open then (in 7pm, out 4:30am) got "Punch in" for its punch-out, and
--    every later punch that day was recorded the wrong way round (fake
--    14-16 hour days with overtime, "No punch-in" half days). The reset is
--    now 6am (of the 4-6am "in" punches in the last 70 days, 67 of 79 were
--    really punch-outs; from 6am they are real starts), and an "in" counts
--    as open for 16 hours at most. Punches already recorded the wrong way
--    round since 1 November are corrected (the audit trail keeps the old
--    value; device_info.type_fixed_from too).
-- 2. Present days: staff home ("Present") counted calendar dates with any
--    punch-in, and the employee snapshot used the old attendance view; both
--    now read core.attendance_days like the report and the review (up to
--    yesterday).
-- 3. A day with a regularised punch earns no overtime: its hours are not a
--    measured shift. HR can still add overtime on the payslip.
-- 4. A missed-punch regularisation fixes one punch only: it needs a real
--    punch of the other kind in the same shift (an "in" up to 16 hours
--    before a requested "out", or an "out" up to 16 hours after a requested
--    "in"). Checked when asked and when approved.

-- ---------------------------------------------------------------------
-- 1. Night shifts
-- ---------------------------------------------------------------------

create or replace function core.flipped_night_punches(p_from timestamptz, p_to timestamptz default now())
returns table (log_id uuid, employee_id uuid, punched_at timestamptz, old_type text, new_type text)
language plpgsql stable security definer set search_path = core, attendance, public
as $$
-- Punches the old 4am reset recorded the wrong way round: a work day
-- (4am to 4am) is flipped when its first punch is an "in" between 4 and
-- 6am while the person was already in (an in under 16 hours earlier, not
-- closed). A punch-in and punch-out within 2 minutes (staff working round
-- it) is left alone. Regularised punches are never changed.
declare
  r record;
  v_emp uuid;
  v_wd date;
  v_flip boolean := false;
  v_type text;
  v_last_in timestamptz;
  v_open boolean := false;
begin
  for r in
    select l.id, l.employee_id emp, l.punched_at t, l.type, l.source,
           ((l.punched_at at time zone 'Asia/Kolkata') - interval '4 hours')::date wd,
           extract(hour from l.punched_at at time zone 'Asia/Kolkata')::int h,
           lead(l.punched_at) over (partition by l.employee_id order by l.punched_at) nt
    from attendance.logs l
    where l.punched_at >= p_from - interval '1 day' and l.punched_at < p_to
    order by l.employee_id, l.punched_at
  loop
    if v_emp is distinct from r.emp then
      v_emp := r.emp; v_wd := null; v_flip := false; v_open := false; v_last_in := null;
    end if;
    if v_wd is distinct from r.wd then
      v_wd := r.wd;
      v_flip := r.source = 'self' and r.type = 'in' and r.h between 4 and 5 and v_open
                and r.t - v_last_in <= interval '16 hours'
                and not (r.nt is not null and r.nt - r.t <= interval '2 minutes');
    end if;
    if r.source <> 'self' then
      v_flip := false;
    end if;
    v_type := case when v_flip then case r.type when 'in' then 'out' else 'in' end else r.type end;
    if v_type = 'in' then v_open := true; v_last_in := r.t; else v_open := false; end if;
    if v_flip and r.t >= p_from then
      log_id := r.id; employee_id := r.emp; punched_at := r.t; old_type := r.type; new_type := v_type;
      return next;
    end if;
  end loop;
end;
$$;
revoke all on function core.flipped_night_punches(timestamptz, timestamptz) from public, anon, authenticated;

-- Correct November onwards (October's few cases are ambiguous; that month
-- had the regularisation grace anyway).
update attendance.logs l
   set type = f.new_type,
       device_info = coalesce(l.device_info, '{}'::jsonb)
         || jsonb_build_object('type_fixed_from', f.old_type, 'type_fixed_at', now(),
                               'type_fixed_reason', 'night shift punch after the 4am reset')
  from core.flipped_night_punches('2026-11-01 00:00+05:30'::timestamptz, now()) f
 where l.id = f.log_id;

-- The work day now starts at 6am (punch button, today's punches).
create or replace function core.work_day_start_at(p_at timestamptz, p_tz text)
returns timestamptz
language sql
immutable
set search_path = public
as $$
  with local_now as (
    select (p_at at time zone coalesce(nullif(p_tz, ''), 'Asia/Kolkata'))::timestamp as ts
  ),
  cutoff as (
    select case
             when extract(hour from ts) < 6
             then (date_trunc('day', ts) - interval '1 day' + interval '6 hours')
             else (date_trunc('day', ts) + interval '6 hours')
           end as local_cutoff
    from local_now
  )
  select (local_cutoff at time zone coalesce(nullif(p_tz, ''), 'Asia/Kolkata'))::timestamptz
  from cutoff;
$$;

-- Punch button: an "in" stays open for 16 hours at most (a stray "in" late
-- at night must not make the next morning's punch a punch-out).
do $$
declare
  fn regprocedure;
  def text;
  marker text := 'and punched_at >= work_start and punched_at <= now()';
begin
  for fn in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
             where n.nspname = 'public' and p.proname = 'punch'
  loop
    def := pg_get_functiondef(fn);
    if position('interval ''16 hours''' in def) > 0 then
      continue;
    end if;
    if position(marker in def) = 0 then
      raise exception 'punch %: marker not found', fn;
    end if;
    def := replace(def, marker, marker || ' and punched_at >= now() - interval ''16 hours''');
    execute def;
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- 3. No overtime on a regularised day (core.attendance_days)
-- ---------------------------------------------------------------------
do $$
declare
  def text := pg_get_functiondef('core.attendance_days(uuid,date,date)'::regprocedure);
  m_lab text := E'  ), lab as (\n    select cls.*,\n';
  m_ot text := E'case when lab.k in (''P'', ''HD'') and not lab.fs\n              then greatest(round(lab.mins) - 600, 0)::int else 0 end';
  m_reason text := E'              else lab.reason end,';
begin
  if position('has_reg' in def) > 0 then
    raise notice 'attendance_days already patched';
    return;
  end if;
  if position(m_lab in def) = 0 or position(m_ot in def) = 0 or position(m_reason in def) = 0 then
    raise exception 'attendance_days: marker not found';
  end if;
  def := replace(def, m_lab, m_lab ||
    E'           -- A regularised punch in the day''s shift: hours not measured.\n' ||
    E'           exists (select 1 from attendance.logs l\n' ||
    E'                    where l.employee_id = p_emp and l.source = ''regularised''\n' ||
    E'                      and l.punched_at between cls.first_in and cls.last_out) has_reg,\n');
  def := replace(def, m_ot,
    E'case when lab.k in (''P'', ''HD'') and not lab.fs and not lab.has_reg\n' ||
    E'              then greatest(round(lab.mins) - 600, 0)::int else 0 end');
  def := replace(def, m_reason,
    E'              when lab.k in (''P'', ''HD'') and not lab.fs and lab.has_reg and round(lab.mins) > 600\n' ||
    E'                then ''Regularised: overtime not counted''\n' || m_reason);
  execute def;
end $$;

-- ---------------------------------------------------------------------
-- 4. One punch per regularisation
-- ---------------------------------------------------------------------

-- Is there a real (self) punch of the other kind in the same shift?
create or replace function core.reg_has_real_partner(p_emp uuid, p_type text, p_at timestamptz)
returns boolean
language sql
stable
security definer
set search_path = core, attendance, public
as $$
  select case p_type
    when 'out' then exists (
      select 1 from attendance.logs l
       where l.employee_id = p_emp and l.source = 'self' and l.type = 'in'
         and l.punched_at < p_at and l.punched_at >= p_at - interval '16 hours'
         and not exists (select 1 from attendance.logs o
                          where o.employee_id = p_emp and o.type = 'out'
                            and o.punched_at > l.punched_at and o.punched_at < p_at))
    when 'in' then exists (
      select 1 from attendance.logs l
       where l.employee_id = p_emp and l.source = 'self' and l.type = 'out'
         and l.punched_at > p_at and l.punched_at <= p_at + interval '16 hours'
         and not exists (select 1 from attendance.logs i
                          where i.employee_id = p_emp and i.type = 'in'
                            and i.punched_at > p_at and i.punched_at < l.punched_at))
    else false end
$$;
revoke all on function core.reg_has_real_partner(uuid, text, timestamptz) from public, anon, authenticated;

create or replace function public.submit_regularisation(
  p_requested_for timestamptz,
  p_type text,
  p_reason text,
  p_outlet_id text default null,
  p_evidence_path text default null,
  p_category text default 'missed_punch'
)
returns uuid
language plpgsql
security definer
set search_path = attendance, core, public
as $$
declare
  my_emp core.employees%rowtype;
  new_id uuid;
  v_cat text := coalesce(p_category, 'missed_punch');
  v_at timestamptz := p_requested_for;
  v_type text := p_type;
  v_day date;
begin
  if v_cat not in ('missed_punch', 'week_off', 'sick_leave', 'casual_leave') then
    raise exception 'INVALID_CATEGORY' using errcode = 'P0001';
  end if;
  if v_cat <> 'missed_punch' then
    v_at := ((p_requested_for at time zone 'Asia/Kolkata')::date)::timestamp at time zone 'Asia/Kolkata';
    v_type := 'in';
  end if;
  if v_type not in ('in','out') then
    raise exception 'INVALID_TYPE' using errcode = 'P0001';
  end if;
  if p_reason is null or length(btrim(p_reason)) = 0 then
    raise exception 'REASON_REQUIRED' using errcode = 'P0001';
  end if;
  if v_at > now() + interval '5 minutes' then
    raise exception 'FUTURE_TIME' using errcode = 'P0001';
  end if;
  select * into my_emp from core.employees
    where user_id = auth.uid() and is_active = true and deleted_at is null limit 1;
  if my_emp.id is null then
    raise exception 'NO_ACTIVE_EMPLOYEE' using errcode = 'P0001';
  end if;
  if v_cat <> 'missed_punch' and exists (
    select 1 from attendance.regularisations r
     where r.employee_id = my_emp.id and r.category <> 'missed_punch'
       and r.status in ('pending', 'approved') and r.requested_for = v_at
  ) then
    raise exception 'DAY_ALREADY_REQUESTED' using errcode = 'P0001';
  end if;

  if v_cat = 'missed_punch' then
    -- The shift's day: an out before 6am belongs to the night before.
    v_day := case when v_type = 'out' then ((v_at at time zone 'Asia/Kolkata') - interval '6 hours')::date
                  else (v_at at time zone 'Asia/Kolkata')::date end;
    if exists (
      select 1 from attendance.regularisations r
       where r.employee_id = my_emp.id and coalesce(r.category, 'missed_punch') = 'missed_punch'
         and r.status in ('pending', 'approved')
         and (case when r.type = 'out' then ((r.requested_for at time zone 'Asia/Kolkata') - interval '6 hours')::date
                   else (r.requested_for at time zone 'Asia/Kolkata')::date end) = v_day
    ) then
      raise exception 'PUNCH_ALREADY_REQUESTED' using errcode = 'P0001';
    end if;
    -- Only one punch of a shift can be regularised: the other must be real.
    if not core.reg_has_real_partner(my_emp.id, v_type, v_at) then
      raise exception 'NEED_REAL_PUNCH' using errcode = 'P0001';
    end if;
  end if;

  insert into attendance.regularisations
    (employee_id, outlet_id, requested_for, type, reason, evidence_path, category)
    values (my_emp.id, coalesce(p_outlet_id, my_emp.outlet_id), v_at,
            v_type, p_reason, p_evidence_path, v_cat)
    returning id into new_id;
  return new_id;
end
$$;

-- Approval checks the same rule (requests asked for under the old form
-- may cover both punches of a day: approve one, reject the other).
do $$
declare
  def text := pg_get_functiondef('public.decide_regularisation(uuid,text,text)'::regprocedure);
  marker text := '  update attendance.regularisations set status = p_status';
begin
  if position('NEED_REAL_PUNCH' in def) > 0 then
    raise notice 'decide_regularisation already patched';
    return;
  end if;
  if position(marker in def) = 0 then
    raise exception 'decide_regularisation: marker not found';
  end if;
  def := replace(def, marker,
    '  if p_status = ''approved'' and coalesce(reg.category, ''missed_punch'') = ''missed_punch''' || chr(10) ||
    '     and not core.reg_has_real_partner(reg.employee_id, reg.type, reg.requested_for) then' || chr(10) ||
    '    raise exception ''NEED_REAL_PUNCH'' using errcode = ''P0001'';' || chr(10) ||
    '  end if;' || chr(10) || marker);
  execute def;
end $$;

-- ---------------------------------------------------------------------
-- 2. Present days everywhere from core.attendance_days
-- ---------------------------------------------------------------------

-- Employee snapshot: the last 30 days up to yesterday.
create or replace function core.attendance_counts_30d(p_emp uuid)
returns table (
  late_count_30d bigint,
  absent_count_30d bigint,
  present_count_30d bigint,
  on_leave_count_30d bigint,
  avg_late_minutes_30d int
)
language sql
stable
security definer
set search_path = core, public
as $$
  select count(*) filter (where a.is_late),
         count(*) filter (where a.status = 'A'),
         count(*) filter (where a.status = 'P'),
         count(*) filter (where a.status in ('PL', 'UPL')),
         round(avg(a.late_minutes) filter (where a.is_late))::int
  from core.attendance_days(
         p_emp,
         (now() at time zone 'Asia/Kolkata')::date - 30,
         (now() at time zone 'Asia/Kolkata')::date - 1) a
  where core.is_admin() or core.has_role('hr') or core.has_role('manager')
     or exists (select 1 from core.employees e where e.id = p_emp and e.user_id = auth.uid())
$$;
revoke all on function core.attendance_counts_30d(uuid) from public, anon;
grant execute on function core.attendance_counts_30d(uuid) to authenticated;

do $$
declare
  def text := pg_get_viewdef('public.v_employee_snapshot'::regclass, true);
  marker text := 'LEFT JOIN attn_30d a ON a.employee_id = e.id';
begin
  if position('attendance_counts_30d' in def) > 0 then
    return;
  end if;
  if position(marker in def) = 0 then
    raise exception 'v_employee_snapshot: marker not found';
  end if;
  def := replace(def, marker, 'LEFT JOIN LATERAL core.attendance_counts_30d(e.id) a ON true');
  execute 'create or replace view public.v_employee_snapshot with (security_invoker = true) as ' || def;
end $$;

-- Staff home: present / absent / late this month, up to yesterday.
do $$
declare
  def text := pg_get_viewdef('public.v_my_dashboard_summary'::regclass, true);
  n int;
begin
  if position('my_attendance_month' in def) > 0 then
    return;
  end if;
  def := regexp_replace(def, '^\s*WITH me AS',
    ' WITH mm AS (' ||
    ' SELECT a.status, a.is_late FROM public.my_attendance_month(' ||
    ' date_trunc(''month'', (now() AT TIME ZONE ''Asia/Kolkata''))::date,' ||
    ' greatest(date_trunc(''month'', (now() AT TIME ZONE ''Asia/Kolkata''))::date, (now() AT TIME ZONE ''Asia/Kolkata'')::date - 1)) a' ||
    ' WHERE a.d < (now() AT TIME ZONE ''Asia/Kolkata'')::date' ||
    ' ), me AS');
  def := regexp_replace(def,
    '\(\(\s*SELECT present\.c\s+FROM present\)\)::integer AS month_present_days',
    '(( SELECT count(*) FILTER (WHERE mm.status = ''P'') FROM mm))::integer AS month_present_days');
  def := regexp_replace(def,
    'GREATEST\(\(\(\s*SELECT rostered\.c\s+FROM rostered\)\)::integer - \(\(\s*SELECT present\.c\s+FROM present\)\)::integer, 0\) AS month_absent_days',
    '(( SELECT count(*) FILTER (WHERE mm.status = ''A'') FROM mm))::integer AS month_absent_days');
  def := regexp_replace(def,
    '\(\(\s*SELECT late\.c\s+FROM late\)\)::integer AS month_late_days',
    '(( SELECT count(*) FILTER (WHERE mm.is_late) FROM mm))::integer AS month_late_days');
  n := (length(def) - length(replace(def, 'FROM mm))', ''))) / length('FROM mm))');
  if n <> 3 or position('WITH mm AS' in def) = 0 then
    raise exception 'v_my_dashboard_summary: patch failed (% of 3)', n;
  end if;
  execute 'create or replace view public.v_my_dashboard_summary with (security_invoker = true) as ' || def;
end $$;

notify pgrst, 'reload schema';
