-- Attendance nudges: a weekly summary to every staff member (Monday, for last
-- Mon–Sun) and an alert when someone has 3 working days in a row with punch
-- issues (staff + their outlet manager). The edge function
-- attendance-whatsapp renders and sends them (WhatsApp text via Whapi, the
-- in-app bell, and push where a device is registered).
--
-- An issue day is a working day (any punch) with a missed punch, a late, or
-- 15+ minutes short of 9 hours. Same numbers as core.attendance_days, so the
-- messages match the attendance report and payroll.

-- What has been sent, so a cron re-run never double-sends.
create table if not exists core.attendance_nudges_log (
  employee_id uuid not null references core.employees(id) on delete cascade,
  kind text not null check (kind in ('weekly', 'streak', 'manager')),
  period date not null,
  sent_at timestamptz not null default now(),
  error text,
  primary key (employee_id, kind, period)
);
alter table core.attendance_nudges_log enable row level security;
-- No policies: only the service role (edge function) reads or writes it.

-- One row per issue on a day (a day can be late and short).
create or replace function core.attendance_issues(p_employee uuid, p_from date, p_to date)
returns table (d date, status text, worked integer, is_working boolean, kind text, label text, minutes integer)
language sql
stable
security definer
set search_path = core, public
as $$
  with a as (
    select x.*, (x.pairs is not null and jsonb_array_length(x.pairs) > 0) as working
    from core.attendance_days(p_employee, p_from, p_to) x
  )
  select a.d, a.status, a.worked_minutes, a.working, i.kind, i.label, i.minutes
  from a
  left join lateral (
    select 'missed'::text kind,
           case a.reason when 'No punch-out' then 'no punch-out'
                         when 'No punch-in' then 'no punch-in'
                         else 'single punch' end label,
           null::int minutes
     where a.reason in ('No punch-out', 'No punch-in', 'Single tap - no start time')
    union all
    select 'late', 'late', a.late_minutes where a.is_late
    union all
    select 'short', 'short',
           greatest(coalesce(a.short_minutes, 0),
                    case when a.reason = 'Worked under 4h 30m' then 540 - coalesce(a.worked_minutes, 0) else 0 end)
     where coalesce(a.short_minutes, 0) >= 15 or a.reason = 'Worked under 4h 30m'
  ) i on a.working
$$;
revoke all on function core.attendance_issues(uuid, date, date) from public, anon, authenticated;

-- Staff who get messages: active, employed through the period, with a phone.
create or replace function core.attendance_nudge_staff(p_on date)
returns setof core.employees
language sql
stable
security definer
set search_path = core, public
as $$
  select e.* from core.employees e
  where e.is_active and e.deleted_at is null
    and (e.exit_date is null or e.exit_date > p_on)
    and (e.hired_on is null or e.hired_on <= p_on)
$$;
revoke all on function core.attendance_nudge_staff(date) from public, anon, authenticated;

-- Weekly summary for every staff member. Default week: last Mon–Sun (IST).
create or replace function public.attendance_week_digest(p_from date default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = core, public
as $$
declare
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
  v_from date := coalesce(p_from, date_trunc('week', v_today - 7)::date);
  v_to date := v_from + 6;
  v_month date := date_trunc('month', v_to)::date;
begin
  return jsonb_build_object(
    'from', v_from, 'to', v_to, 'month', v_month,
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
                          where l.employee_id = e.id and l.kind = 'weekly' and l.period = v_from and l.error is null),
          'counts', (select jsonb_build_object(
                       'punched', count(*) filter (where is_working),
                       'P', count(*) filter (where status = 'P'),
                       'HD', count(*) filter (where status = 'HD'),
                       'A', count(*) filter (where status = 'A'),
                       'WO', count(*) filter (where status = 'WO'),
                       'L', count(*) filter (where status in ('PL', 'UPL')),
                       'worked', coalesce(sum(worked), 0))
                     from (select distinct on (d) d, status, worked, is_working
                           from core.attendance_issues(e.id, v_from, v_to)) dd),
          'issues', coalesce((select jsonb_agg(jsonb_build_object('d', d, 'kind', kind, 'label', label, 'minutes', minutes) order by d, kind)
                              from core.attendance_issues(e.id, v_from, v_to) where kind is not null), '[]'::jsonb),
          'month_lates', (select count(distinct d) from core.attendance_issues(e.id, v_month, v_to) where kind = 'late')
        ) row
        from core.attendance_nudge_staff(v_to) e
        where e.phone is not null or e.user_id is not null
      ) s
    ), '[]'::jsonb)
  );
end;
$$;
revoke all on function public.attendance_week_digest(date) from public, anon, authenticated;
grant execute on function public.attendance_week_digest(date) to service_role;

-- Streak alerts for one day (default yesterday, IST). A staff member is
-- alerted when their run of consecutive issue days (working days only; week
-- offs, leave and absent days are skipped, not breaks) reaches 3, 6, 9… and
-- that run ends on p_on. Managers (MG, RM, Cafe Manager, Kitchen Manager at
-- the same outlet) get one combined list per outlet.
create or replace function public.attendance_streak_alerts(p_on date default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = core, public
as $$
declare
  v_on date := coalesce(p_on, (now() at time zone 'Asia/Kolkata')::date - 1);
  v_staff jsonb;
begin
  with e as (
    select * from core.attendance_nudge_staff(v_on)
  ),
  days as (
    select e.id eid, i.d,
           bool_or(i.kind is not null) bad,
           jsonb_agg(jsonb_build_object('kind', i.kind, 'label', i.label, 'minutes', i.minutes) order by i.kind)
             filter (where i.kind is not null) issues
    from e, lateral core.attendance_issues(e.id, v_on - 40, v_on) i
    where i.is_working
    group by e.id, i.d
  ),
  ranked as (
    select *, row_number() over (partition by eid order by d desc) rn from days
  ),
  runs as (
    select eid,
           coalesce(min(rn) filter (where not bad), max(rn) + 1) - 1 as len,
           max(d) filter (where rn = 1) as last_day
    from ranked group by eid
  ),
  hit as (
    select r.eid, r.len from runs r
    where r.last_day = v_on and r.len >= 3 and r.len % 3 = 0
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'employee_id', e.id,
           'user_id', e.user_id,
           'name', coalesce(nullif(e.first_name, ''), split_part(e.full_name, ' ', 1)),
           'full_name', e.full_name,
           'phone', e.phone,
           'outlet_id', e.outlet_id,
           'outlet', coalesce(o.display_name, o.name, e.outlet_id),
           'len', h.len,
           'sent', exists (select 1 from core.attendance_nudges_log l
                           where l.employee_id = e.id and l.kind = 'streak' and l.period = v_on and l.error is null),
           'days', (select jsonb_agg(jsonb_build_object('d', k.d, 'issues', k.issues) order by k.d)
                    from ranked k where k.eid = e.id and k.rn <= 3)
         ) order by e.outlet_id, e.full_name), '[]'::jsonb)
    into v_staff
  from hit h
  join e on e.id = h.eid
  left join public.flax_outlets o on o.id = e.outlet_id;

  return jsonb_build_object(
    'on', v_on,
    'staff', v_staff,
    'managers', coalesce((
      select jsonb_agg(jsonb_build_object(
               'employee_id', m.id,
               'user_id', m.user_id,
               'name', coalesce(nullif(m.first_name, ''), split_part(m.full_name, ' ', 1)),
               'phone', m.phone,
               'outlet', s.outlet,
               'sent', exists (select 1 from core.attendance_nudges_log l
                               where l.employee_id = m.id and l.kind = 'manager' and l.period = v_on and l.error is null),
               'team', s.team))
      from (
        select x->>'outlet_id' outlet_id, min(x->>'outlet') outlet, jsonb_agg(x) team
        from jsonb_array_elements(v_staff) x group by 1
      ) s
      join core.attendance_nudge_staff(v_on) m
        on m.outlet_id = s.outlet_id and m.designation_code in ('mg', 'rm', 'cm', 'km')
    ), '[]'::jsonb)
  );
end;
$$;
revoke all on function public.attendance_streak_alerts(date) from public, anon, authenticated;
grant execute on function public.attendance_streak_alerts(date) to service_role;

-- Record a send (or a failure) from the edge function.
create or replace function public.attendance_nudge_mark(p_employee uuid, p_kind text, p_period date, p_error text default null)
returns void
language sql
security definer
set search_path = core, public
as $$
  insert into core.attendance_nudges_log (employee_id, kind, period, error)
  values (p_employee, p_kind, p_period, p_error)
  on conflict (employee_id, kind, period)
    do update set sent_at = now(), error = excluded.error
$$;
revoke all on function public.attendance_nudge_mark(uuid, text, date, text) from public, anon, authenticated;
grant execute on function public.attendance_nudge_mark(uuid, text, date, text) to service_role;

-- In-app bell notification from the edge function (service role only).
create or replace function public.attendance_nudge_notify(p_employee uuid, p_title text, p_body text, p_data jsonb default '{}'::jsonb)
returns void
language plpgsql
security definer
set search_path = core, public
as $$
begin
  perform core.notify(p_employee, 'attendance', p_title, p_body, p_data);
  -- Bell + WhatsApp only: keep these out of the email queue.
  update core.notifications set email_sent_at = now()
   where recipient_id = p_employee and type = 'attendance' and email_sent_at is null;
end;
$$;
revoke all on function public.attendance_nudge_notify(uuid, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.attendance_nudge_notify(uuid, text, text, jsonb) to service_role;
