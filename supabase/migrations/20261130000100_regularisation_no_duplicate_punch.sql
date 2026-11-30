-- Missed-punch regularisations: refuse a punch that's already there.
--
-- On 30 Nov 2026 one employee filed 15 requests in 15 minutes for 23–30 Nov,
-- every one for a punch-in or punch-out that was already recorded (the same
-- times, give or take a minute), several for the same punch twice. Approving
-- them would only add duplicate punches. The form now asks for the punch-in
-- and punch-out times of one day and shows what's already recorded; this is
-- the matching server check.
--   PUNCH_EXISTS            a punch of that type is already recorded that day
--   PUNCH_ALREADY_REQUESTED a pending or approved request for it already exists
-- The rest of the function is unchanged.

create or replace function public.submit_regularisation(
  p_requested_for timestamp with time zone,
  p_type text,
  p_reason text,
  p_outlet_id text default null::text,
  p_evidence_path text default null::text,
  p_category text default 'missed_punch'::text
)
returns uuid
language plpgsql
security definer
set search_path to 'attendance', 'core', 'public'
as $function$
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
    -- A whole-day request: keep the date (start of the day in IST).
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
    v_day := (v_at at time zone 'Asia/Kolkata')::date;
    if exists (
      select 1 from attendance.logs l
       where l.employee_id = my_emp.id and l.type = v_type
         and (l.punched_at at time zone 'Asia/Kolkata')::date = v_day
    ) then
      raise exception 'PUNCH_EXISTS' using errcode = 'P0001';
    end if;
    if exists (
      select 1 from attendance.regularisations r
       where r.employee_id = my_emp.id and coalesce(r.category, 'missed_punch') = 'missed_punch'
         and r.type = v_type and r.status in ('pending', 'approved')
         and (r.requested_for at time zone 'Asia/Kolkata')::date = v_day
    ) then
      raise exception 'PUNCH_ALREADY_REQUESTED' using errcode = 'P0001';
    end if;
  end if;

  insert into attendance.regularisations
    (employee_id, outlet_id, requested_for, type, reason, evidence_path, category)
    values (my_emp.id, coalesce(p_outlet_id, my_emp.outlet_id), v_at,
            v_type, p_reason, p_evidence_path, v_cat)
    returning id into new_id;
  return new_id;
end $function$;
