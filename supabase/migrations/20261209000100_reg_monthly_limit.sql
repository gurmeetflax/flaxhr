-- Staff can ask for at most 3 missed-punch regularisations a month
-- (founder's call, 9 Dec 2026). Counted by the shift's month; pending and
-- approved requests count, rejected and cancelled ones don't. Week off,
-- sick and casual leave requests are not limited. HR's decisions are not
-- affected.

do $$
declare
  def text := pg_get_functiondef('public.submit_regularisation(timestamptz,text,text,text,text,text)'::regprocedure);
  marker text := '    -- Only one punch of a shift can be regularised: the other must be real.';
begin
  if position('MONTHLY_LIMIT' in def) > 0 then
    raise notice 'already patched';
    return;
  end if;
  if position(marker in def) = 0 then
    raise exception 'submit_regularisation: marker not found';
  end if;
  def := replace(def, marker,
    '    -- At most 3 missed-punch requests a month (pending or approved).' || chr(10) ||
    '    if (select count(*) from attendance.regularisations r' || chr(10) ||
    '         where r.employee_id = my_emp.id and coalesce(r.category, ''missed_punch'') = ''missed_punch''' || chr(10) ||
    '           and r.status in (''pending'', ''approved'')' || chr(10) ||
    '           and date_trunc(''month'', case when r.type = ''out'' then ((r.requested_for at time zone ''Asia/Kolkata'') - interval ''6 hours'')::date' || chr(10) ||
    '                     else (r.requested_for at time zone ''Asia/Kolkata'')::date end) = date_trunc(''month'', v_day)) >= 3 then' || chr(10) ||
    '      raise exception ''MONTHLY_LIMIT'' using errcode = ''P0001'';' || chr(10) ||
    '    end if;' || chr(10) || marker);
  execute def;
end $$;

notify pgrst, 'reload schema';
