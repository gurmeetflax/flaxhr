-- core.run_birthday_for_employee read core.employees.work_email, a column
-- that no longer exists (it's personal_email), so every birthday run failed
-- ("column work_email does not exist") and no birthday was ever wished.
-- The value isn't used for anything but the record variable, so read
-- personal_email under the old name.
do $$
declare
  def text := pg_get_functiondef('core.run_birthday_for_employee(uuid,date)'::regprocedure);
begin
  if position('full_name, work_email' in def) = 0 then
    raise notice 'already fixed';
    return;
  end if;
  execute replace(def, 'full_name, work_email', 'full_name, personal_email as work_email');
end $$;
