-- Employees can read their own finalised payslips.
--
-- public.v_my_payslips is security_invoker, so it only returns rows the
-- signed-in employee can read in core.payroll_runs and core.payroll_run_lines.
-- core.payroll_runs had no read policy for ordinary employees (only admin/HR,
-- auditor and outlet managers), and the line policy checked payroll_runs
-- through RLS too. So employees saw nothing in "My payslips", not even
-- finalised ones.
--
-- Two security-definer helpers answer "which of my finalised runs / lines"
-- without going through RLS. Using them in both policies avoids the two
-- tables' policies referring to each other (which Postgres rejects as
-- infinite recursion). Only finalised runs are visible; drafts stay hidden.

create or replace function core.my_finalised_payroll_run_ids()
returns setof uuid
language sql
stable
security definer
set search_path = core, public
as $$
  select distinct l.run_id
  from core.payroll_run_lines l
  join core.payroll_runs r on r.id = l.run_id and r.status = 'finalised'
  join core.employees e on e.id = l.employee_id
  where e.user_id = auth.uid()
$$;

create or replace function core.my_finalised_payroll_line_ids()
returns setof uuid
language sql
stable
security definer
set search_path = core, public
as $$
  select l.id
  from core.payroll_run_lines l
  join core.payroll_runs r on r.id = l.run_id and r.status = 'finalised'
  join core.employees e on e.id = l.employee_id
  where e.user_id = auth.uid()
$$;

revoke all on function core.my_finalised_payroll_run_ids() from public, anon;
revoke all on function core.my_finalised_payroll_line_ids() from public, anon;
grant execute on function core.my_finalised_payroll_run_ids() to authenticated;
grant execute on function core.my_finalised_payroll_line_ids() to authenticated;

-- An employee may read the finalised runs that contain their own payslip.
drop policy if exists payroll_runs_self_select on core.payroll_runs;
create policy payroll_runs_self_select on core.payroll_runs
  for select
  using (id in (select core.my_finalised_payroll_run_ids()));

-- And their own lines in those runs (replaces the old policy, which checked
-- payroll_runs through RLS and so always came back empty).
drop policy if exists payroll_run_lines_self_select on core.payroll_run_lines;
create policy payroll_run_lines_self_select on core.payroll_run_lines
  for select
  using (id in (select core.my_finalised_payroll_line_ids()));
