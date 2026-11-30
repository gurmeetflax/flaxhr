-- Overtime by the minute (founder's call, 30 Nov 2026). The 9-hour shift plus
-- 1 hour's grace stays unpaid; everything after 10 hours now counts exactly,
-- with no rounding to whole hours (10h 45m = 45 min overtime; it used to be
-- none). Payroll already pays overtime per minute (salary / days / 9 per hour).
-- Finalised payroll runs keep their stored amounts; draft runs pick this up
-- when they are recomputed.

do $$
declare
  def text := pg_get_functiondef('core.attendance_days(uuid,date,date)'::regprocedure);
  old_calc text := 'then (greatest(floor((round(lab.mins) - 600) / 60.0), 0) * 60)::int else 0 end,';
  new_calc text := 'then greatest(round(lab.mins) - 600, 0)::int else 0 end,';
  old_note text := E'-- Overtime: the 9-hour shift plus 1 hour''s grace is unpaid; after\n         -- that, whole hours only (10h 59m = none, 11h = 1h).';
  new_note text := E'-- Overtime: the 9-hour shift plus 1 hour''s grace is unpaid; after\n         -- that, every minute counts (10h 45m = 45 min, 11h = 1h).';
begin
  if position(old_calc in def) = 0 then
    raise exception 'overtime rule not found in core.attendance_days';
  end if;
  def := replace(replace(def, old_calc, new_calc), old_note, new_note);
  execute def;
end $$;
