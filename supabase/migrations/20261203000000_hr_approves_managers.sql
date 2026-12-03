-- HR approves all managers' regularisations (founder's call, 3 Dec 2026).
-- "Senior" (founder-only approval) used to mean any lead designation or a
-- head-office leadership role: 36 people, including every outlet Manager,
-- Shift Incharge, kitchen lead and Captain. It now means only head-office
-- leadership (roster_group is null: Operation Head, Operations Manager,
-- HR Manager, Area Manager). Outlet managers and leads go to HR (while the
-- HR switch in Settings is on), or to a manager with access to the outlet.
--
-- Also: nobody may approve or reject their own regularisation (a manager
-- with outlet access could, before). The founder (Admin) is exempt.

create or replace function core.is_senior_employee(p_employee_id uuid)
returns boolean
language sql
stable
security definer
set search_path = core, public
as $$
  select exists (
    select 1
    from core.employees e
    join core.designations d on d.code = e.designation_code
    where e.id = p_employee_id
      and d.roster_group is null
  );
$$;

do $$
declare
  def text := pg_get_functiondef('public.decide_regularisation(uuid,text,text)'::regprocedure);
  marker text := '  v_senior := core.is_senior_employee(reg.employee_id);';
begin
  if position('OWN_REQUEST' in def) > 0 then
    raise notice 'already has the own-request guard';
    return;
  end if;
  if position(marker in def) = 0 then
    raise exception 'decide_regularisation: marker not found';
  end if;
  def := replace(def, marker,
    '  -- Nobody decides their own request (the founder excepted).' || chr(10) ||
    '  if not core.is_admin() and exists (select 1 from core.employees e where e.id = reg.employee_id and e.user_id = auth.uid()) then' || chr(10) ||
    '    raise exception ''OWN_REQUEST'' using errcode = ''P0001'';' || chr(10) ||
    '  end if;' || chr(10) || chr(10) || marker);
  execute def;
end $$;
