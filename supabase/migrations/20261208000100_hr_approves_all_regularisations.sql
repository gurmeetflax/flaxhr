-- Regularisation approval sits with HR (founder's call, 8 Dec 2026): HR
-- approves everyone's regularisations, head-office leadership included.
-- Outlet managers can still see their outlet's requests but no longer
-- decide them, and the Settings switch for HR approval is retired. Nobody
-- decides their own request; the founder (Admin) can still decide any.

do $$
declare
  def text := pg_get_functiondef('public.decide_regularisation(uuid,text,text)'::regprocedure);
  s int;
  e int;
  tail text := '  if not is_authorised then';
begin
  if position('HR approves everyone' in def) > 0 then
    raise notice 'already patched';
    return;
  end if;
  s := position('  v_senior := core.is_senior_employee(reg.employee_id);' in def);
  e := position(tail in def);
  if s = 0 or e = 0 or e < s then
    raise exception 'decide_regularisation: markers not found';
  end if;
  def := substr(def, 1, s - 1)
    || '  -- HR approves everyone''s regularisations (8 Dec 2026); the founder can decide any.' || chr(10)
    || '  is_authorised := core.is_admin() or core.has_role(''hr'');' || chr(10)
    || substr(def, e);
  execute def;
end $$;

notify pgrst, 'reload schema';
