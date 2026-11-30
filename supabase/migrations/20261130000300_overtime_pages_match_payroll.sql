-- Overtime pages (Admin → Overtime, My overtime) now read the same numbers
-- payroll pays: overtime minutes from core.attendance_days (worked days only,
-- not field staff, every minute after 10 hours) and the payroll rate,
-- monthly salary ÷ days in the month ÷ 9 per hour. The old views used
-- salary ÷ 26 working days ÷ 9 and their own minute count, so the pages
-- showed different rupees from the payslip.

-- One employee's days in a range, with the payroll rate.
create or replace function core.overtime_days(p_employee uuid, p_from date, p_to date)
returns table (
  work_date date,
  worked_minutes int,
  ot_minutes int,
  monthly_salary numeric,
  hourly_rate numeric,
  ot_amount numeric
)
language sql
stable
security definer
set search_path = core, public
as $$
  select d.d,
         coalesce(d.worked_minutes, 0),
         coalesce(d.ot_minutes, 0),
         e.monthly_salary,
         round(coalesce(e.monthly_salary, 0)
               / extract(day from (date_trunc('month', d.d) + interval '1 month - 1 day'))::numeric / 9.0, 2),
         round(coalesce(e.monthly_salary, 0)
               / extract(day from (date_trunc('month', d.d) + interval '1 month - 1 day'))::numeric / 9.0
               * coalesce(d.ot_minutes, 0) / 60.0, 2)
  from core.employees e
  cross join lateral core.attendance_days(e.id, p_from, p_to) d
  where e.id = p_employee
$$;
revoke all on function core.overtime_days(uuid, date, date) from public, anon, authenticated;

-- Admin → Overtime: everyone employed in the month (admin / HR only).
create or replace function public.overtime_month(p_month date, p_outlet text default null)
returns table (
  employee_id uuid,
  employee_code text,
  employee_name text,
  outlet_id text,
  outlet_name text,
  period_month date,
  worked_minutes_total int,
  worked_hours_total numeric,
  ot_minutes_total int,
  ot_hours_total numeric,
  ot_days int,
  hourly_rate numeric,
  ot_amount_total numeric
)
language plpgsql
stable
security definer
set search_path = core, public
as $$
declare
  v_from date := date_trunc('month', p_month)::date;
  v_to date := (date_trunc('month', p_month) + interval '1 month - 1 day')::date;
  v_dim numeric := extract(day from v_to);
begin
  if not (core.is_admin() or core.has_role('hr')) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return query
  select e.id, e.employee_code, e.full_name, e.outlet_id,
         coalesce(o.display_name, o.name, e.outlet_id),
         v_from,
         a.worked::int, round(a.worked / 60.0, 2),
         a.ot::int, round(a.ot / 60.0, 2),
         a.ot_days::int,
         round(coalesce(e.monthly_salary, 0) / v_dim / 9.0, 2),
         -- Exactly as compute_payroll_run: rate × total overtime hours.
         round(coalesce(e.monthly_salary, 0) / v_dim / 9.0 * a.ot / 60.0, 2)
  from core.employees e
  left join public.flax_outlets o on o.id = e.outlet_id
  cross join lateral (
    select coalesce(sum(d.worked_minutes), 0) worked,
           coalesce(sum(d.ot_minutes), 0) ot,
           count(*) filter (where d.ot_minutes > 0) ot_days
    from core.attendance_days(e.id, v_from, v_to) d
  ) a
  where e.deleted_at is null
    and (e.hired_on is null or e.hired_on <= v_to)
    and (e.exit_date is null or e.exit_date >= v_from)
    and (e.is_active or e.exit_date is not null)
    and (p_outlet is null or e.outlet_id = p_outlet)
  order by a.ot desc, e.full_name;
end;
$$;
revoke all on function public.overtime_month(date, text) from public, anon;
grant execute on function public.overtime_month(date, text) to authenticated;

-- My overtime: my days in a month.
create or replace function public.my_overtime_days(p_month date)
returns table (
  work_date date,
  outlet_name text,
  worked_minutes int,
  worked_hours numeric,
  ot_minutes int,
  ot_hours numeric,
  hourly_rate numeric,
  ot_amount numeric
)
language sql
stable
security definer
set search_path = core, public
as $$
  select x.work_date,
         (select coalesce(o.display_name, o.name) from public.flax_outlets o where o.id = e.outlet_id),
         x.worked_minutes, round(x.worked_minutes / 60.0, 2),
         x.ot_minutes, round(x.ot_minutes / 60.0, 2),
         x.hourly_rate, x.ot_amount
  from core.employees e
  cross join lateral core.overtime_days(
    e.id,
    date_trunc('month', p_month)::date,
    (date_trunc('month', p_month) + interval '1 month - 1 day')::date
  ) x
  where e.user_id = auth.uid() and e.deleted_at is null
  order by x.work_date
$$;
revoke all on function public.my_overtime_days(date) from public, anon;
grant execute on function public.my_overtime_days(date) to authenticated;

-- My overtime: month totals for the last n months (payroll rounding).
create or replace function public.my_overtime_months(p_months int default 12)
returns table (
  period_month date,
  worked_hours_total numeric,
  ot_minutes_total int,
  ot_hours_total numeric,
  ot_days int,
  hourly_rate numeric,
  ot_amount_total numeric
)
language sql
stable
security definer
set search_path = core, public
as $$
  with me as (
    select e.* from core.employees e where e.user_id = auth.uid() and e.deleted_at is null limit 1
  ),
  months as (
    select (date_trunc('month', (now() at time zone 'Asia/Kolkata')::date) - (i || ' month')::interval)::date m
    from generate_series(0, greatest(least(p_months, 24), 1) - 1) i
  )
  select mo.m,
         round(coalesce(sum(d.worked_minutes), 0) / 60.0, 2),
         coalesce(sum(d.ot_minutes), 0)::int,
         round(coalesce(sum(d.ot_minutes), 0) / 60.0, 2),
         (count(*) filter (where d.ot_minutes > 0))::int,
         round(coalesce(me.monthly_salary, 0) / extract(day from (mo.m + interval '1 month - 1 day'))::numeric / 9.0, 2),
         round(coalesce(me.monthly_salary, 0) / extract(day from (mo.m + interval '1 month - 1 day'))::numeric / 9.0
               * coalesce(sum(d.ot_minutes), 0) / 60.0, 2)
  from me
  cross join months mo
  cross join lateral core.attendance_days(me.id, mo.m, (mo.m + interval '1 month - 1 day')::date) d
  where me.hired_on is null or mo.m >= date_trunc('month', me.hired_on)
  group by mo.m, me.monthly_salary
  order by mo.m desc
$$;
revoke all on function public.my_overtime_months(int) from public, anon;
grant execute on function public.my_overtime_months(int) to authenticated;

notify pgrst, 'reload schema';
