-- Rehiring an ex-employee: bring their old record back instead of creating a
-- duplicate (the phone number and login already belong to the old record, so
-- a new one can't be created anyway). The previous stint is kept in
-- core.employment_history; the record gets the new joining date, so
-- attendance and payroll start fresh from that day.

create table if not exists core.employment_history (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references core.employees(id) on delete cascade,
  hired_on date,
  exit_date date,
  exit_reason text,
  outlet_id text,
  designation_code text,
  monthly_salary numeric,
  recorded_at timestamptz not null default now(),
  recorded_by uuid default auth.uid()
);
alter table core.employment_history enable row level security;
drop policy if exists employment_history_admin_hr on core.employment_history;
create policy employment_history_admin_hr on core.employment_history
  for select using (core.is_admin() or core.has_role('hr'));

create or replace function public.rejoin_employee(p_employee_id uuid, p_rejoin_date date)
returns jsonb
language plpgsql
security definer
set search_path = core, public
as $$
declare
  e core.employees%rowtype;
begin
  if not (core.is_admin() or core.has_role('hr')) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select * into e from core.employees where id = p_employee_id and deleted_at is null for update;
  if e.id is null then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if e.is_active and e.exit_date is null then
    raise exception 'ALREADY_ACTIVE' using errcode = 'P0001';
  end if;
  if p_rejoin_date is null or (e.exit_date is not null and p_rejoin_date <= e.exit_date) then
    raise exception 'REJOIN_BEFORE_EXIT' using errcode = 'P0001';
  end if;

  insert into core.employment_history (employee_id, hired_on, exit_date, exit_reason, outlet_id, designation_code, monthly_salary)
  values (e.id, e.hired_on, e.exit_date, e.exit_reason, e.outlet_id, e.designation_code, e.monthly_salary);

  update core.employees
     set is_active = true, exit_date = null, exit_reason = null,
         hired_on = p_rejoin_date, updated_at = now()
   where id = e.id;

  return jsonb_build_object('id', e.id, 'employee_code', e.employee_code);
end;
$$;
revoke all on function public.rejoin_employee(uuid, date) from public, anon;
grant execute on function public.rejoin_employee(uuid, date) to authenticated;
