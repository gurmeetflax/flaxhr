-- Upcoming birthdays on every employee's home page (Punch screen). Any
-- signed-in user can see names, outlet and the day; never the year of birth
-- or age (those stay on the HR dashboard).
create or replace function public.team_birthdays(p_days int default 7)
returns table (employee_id uuid, full_name text, outlet text, birthday date, days_until int)
language sql
stable
security definer
set search_path = core, public
as $$
  with t as (select (now() at time zone 'Asia/Kolkata')::date d)
  select e.id, e.full_name, coalesce(o.display_name, o.name, e.outlet_id), b.nb, (b.nb - t.d)::int
  from t
  cross join core.employees e
  left join public.flax_outlets o on o.id = e.outlet_id
  cross join lateral (select core.next_birthday(e.date_of_birth, t.d) nb) b
  where auth.uid() is not null
    and e.is_active and e.deleted_at is null and e.exit_date is null and e.date_of_birth is not null
    and b.nb <= t.d + greatest(least(coalesce(p_days, 7), 31), 0)
  order by b.nb, e.full_name
$$;
revoke all on function public.team_birthdays(int) from public, anon;
grant execute on function public.team_birthdays(int) to authenticated;
notify pgrst, 'reload schema';
