-- HR can approve a missed punch with no real punch in the shift (9 Dec 2026).
-- Staff still ask for one punch per shift, but older requests cover both
-- punches of a day (new joiners without the app, GPS errors, split
-- shifts), and HR could not approve them at all. HR now sees a warning on
-- such a request and can approve it anyway once they have checked it.
--
-- decide_regularisation(id, status, note, override): override lets HR /
-- the founder approve without a real partner punch. The 3-argument form
-- keeps the strict rule. v_regularisations gets real_partner (pending
-- missed punches only) so the page can warn before approving.

do $$
declare
  def text := pg_get_functiondef('public.decide_regularisation(uuid,text,text)'::regprocedure);
  hdr_old text := 'public.decide_regularisation(p_id uuid, p_status text, p_note text DEFAULT NULL::text)';
  cond_old text := '     and not core.reg_has_real_partner(reg.employee_id, reg.type, reg.requested_for) then';
begin
  if to_regprocedure('public.decide_regularisation(uuid,text,text,boolean)') is not null then
    raise notice 'override form already exists';
    return;
  end if;
  if position(hdr_old in def) = 0 then
    hdr_old := 'public.decide_regularisation(p_id uuid, p_status text, p_note text)';
  end if;
  if position(hdr_old in def) = 0 or position(cond_old in def) = 0 then
    raise exception 'decide_regularisation: markers not found';
  end if;
  def := replace(def, hdr_old,
    'public.decide_regularisation(p_id uuid, p_status text, p_note text, p_override boolean)');
  def := replace(def, cond_old,
    '     and not coalesce(p_override, false)' || chr(10) || cond_old);
  execute def;
end $$;
revoke all on function public.decide_regularisation(uuid, text, text, boolean) from public, anon;
grant execute on function public.decide_regularisation(uuid, text, text, boolean) to authenticated;

-- The 3-argument form: same checks, no override.
create or replace function public.decide_regularisation(p_id uuid, p_status text, p_note text default null)
returns jsonb
language sql
security invoker
set search_path = public
as $$
  select public.decide_regularisation(p_id, p_status, p_note, false)
$$;

-- Lets the page warn before approving (a yes/no about the shift only).
grant execute on function core.reg_has_real_partner(uuid, text, timestamptz) to authenticated;

create or replace view public.v_regularisations with (security_invoker = true) as
 SELECT r.id,
    r.employee_id,
    r.outlet_id,
    r.requested_for,
    r.type,
    r.reason,
    r.evidence_path,
    r.status,
    r.decided_by,
    r.decided_at,
    r.decision_note,
    r.created_at,
    r.updated_at,
    e.employee_code,
    e.full_name AS employee_name,
    o.display_name AS outlet_name,
    o.timezone AS outlet_timezone,
    r.category,
    CASE WHEN r.status = 'pending' AND COALESCE(r.category, 'missed_punch') = 'missed_punch'
         THEN core.reg_has_real_partner(r.employee_id, r.type, r.requested_for) END AS real_partner
   FROM attendance.regularisations r
     JOIN core.employees e ON e.id = r.employee_id
     LEFT JOIN flax_outlets o ON o.id = r.outlet_id
  ORDER BY r.created_at DESC;

notify pgrst, 'reload schema';
