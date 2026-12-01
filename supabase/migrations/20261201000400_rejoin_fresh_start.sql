-- Rejoin: choose what starts fresh. HR ticks, on the Rejoin box:
--   * Fresh leave balances (default on): old balances go to 0 and the person
--     gets the same opening balance a new hire gets (core.grant_opening_leave_balance
--     only runs on a brand-new record, so it's done here). Every change is a
--     leave_balance_adjustments row, so the old balance stays traceable.
--   * Clear old warning cards (default on): active / acknowledged cards from
--     the previous stint are marked expired, so they don't count again.
-- Late counts, week offs and short hours are monthly, so they always start
-- fresh; training keeps modules already passed.

-- The two-argument version from 20261201000300 stays (nothing calls it any
-- more); this four-argument version is what the app uses.

create or replace function public.rejoin_employee(
  p_employee_id uuid,
  p_rejoin_date date,
  p_fresh_leave boolean default true,
  p_clear_cards boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path = core, public
as $$
declare
  e core.employees%rowtype;
  b record;
  lt record;
  opening numeric(6,2);
  v_cards int := 0;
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

  if p_fresh_leave then
    for b in select * from core.leave_balances where employee_id = e.id and balance <> 0 loop
      perform core.apply_leave_balance_delta(e.id, b.leave_type_id, -b.balance, 'manual_adjust',
        'Rejoined ' || p_rejoin_date || ': previous balance cleared', p_rejoin_date, null);
    end loop;
    for lt in select * from core.leave_types where is_active and is_paid and accrual_per_month > 0 loop
      opening := lt.accrual_per_month * 12;
      if lt.max_balance is not null and opening > lt.max_balance then opening := lt.max_balance; end if;
      perform core.apply_leave_balance_delta(e.id, lt.id, opening, 'opening',
        'Opening balance on rejoining', p_rejoin_date, null);
    end loop;
  end if;

  if p_clear_cards then
    update core.cards set status = 'expired', updated_at = now(),
           notes = coalesce(notes || E'\n', '') || 'Expired on rejoining (' || p_rejoin_date || ')'
     where employee_id = e.id and status in ('active', 'acknowledged');
    get diagnostics v_cards = row_count;
  end if;

  return jsonb_build_object('id', e.id, 'employee_code', e.employee_code,
                            'fresh_leave', p_fresh_leave, 'cards_cleared', v_cards);
end;
$$;
revoke all on function public.rejoin_employee(uuid, date, boolean, boolean) from public, anon;
grant execute on function public.rejoin_employee(uuid, date, boolean, boolean) to authenticated;

notify pgrst, 'reload schema';
