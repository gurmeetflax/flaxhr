-- Payslips: per-employee edits, revisions, staff visibility, bulk create.
--
-- 1. Staff see their own FINALISED payslips (they couldn't: the payslip view
--    joins core.payroll_runs, which had no staff read policy). Drafts and
--    edits in progress are never visible to staff: the run policy and the
--    view both require status = 'finalised'.
-- 2. HR/Admin can edit one person's payslip:
--      * adjustments: named earnings (bonus, arrears…) and deductions
--        (advance, damage, TDS…), each with a note;
--      * overrides: payable days and/or overtime minutes, with a reason
--        (the calculated values are kept in calc).
--    Edits live in their own tables keyed by (run, employee), so a Compute,
--    which rebuilds every line, keeps them: compute_payroll_run now ends by
--    re-applying them (core.payroll_apply_edits).
-- 3. On a finalised run an edit is a revision: the line is snapshotted to
--    core.payroll_line_revisions (who, when, why), revision_no goes up, and
--    the employee is notified. Nobody else's payslip is touched.
-- 4. public.payroll_create_month(month): one draft run per outlet with
--    salaried staff, computed, skipping runs that already exist.

-- ---------------------------------------------------------------- columns
alter table core.payroll_run_lines
  add column if not exists adjustments jsonb not null default '[]'::jsonb,
  add column if not exists adjustments_earnings numeric(12,2) not null default 0,
  add column if not exists adjustments_deductions numeric(12,2) not null default 0,
  add column if not exists override jsonb,
  add column if not exists revision_no int not null default 0,
  add column if not exists revised_at timestamptz;

-- ---------------------------------------------------------------- tables
create table if not exists core.payroll_adjustments (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references core.payroll_runs(id) on delete cascade,
  employee_id uuid not null references core.employees(id) on delete cascade,
  kind text not null check (kind in ('earning', 'deduction')),
  label text not null check (length(btrim(label)) > 0),
  amount numeric(12,2) not null check (amount > 0),
  note text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists payroll_adjustments_run_emp on core.payroll_adjustments (run_id, employee_id);

create table if not exists core.payroll_overrides (
  run_id uuid not null references core.payroll_runs(id) on delete cascade,
  employee_id uuid not null references core.employees(id) on delete cascade,
  days_payable numeric(6,2) check (days_payable is null or days_payable >= 0),
  ot_minutes int check (ot_minutes is null or ot_minutes >= 0),
  reason text not null,
  set_by uuid default auth.uid(),
  set_at timestamptz not null default now(),
  primary key (run_id, employee_id)
);

create table if not exists core.payroll_line_revisions (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references core.payroll_runs(id) on delete cascade,
  employee_id uuid not null references core.employees(id) on delete cascade,
  revision_no int not null,
  snapshot jsonb not null,
  reason text not null,
  revised_by uuid default auth.uid(),
  revised_at timestamptz not null default now()
);

do $$
declare t text;
begin
  foreach t in array array['payroll_adjustments', 'payroll_overrides', 'payroll_line_revisions'] loop
    execute format('alter table core.%I enable row level security', t);
    if not exists (select 1 from pg_policies where schemaname = 'core' and tablename = t and policyname = t || '_admin_hr') then
      execute format('create policy %I on core.%I for select using (core.is_admin() or core.has_role(''hr''))', t || '_admin_hr', t);
    end if;
  end loop;
end $$;

-- ---------------------------------------------------------------- staff visibility
create or replace function core.my_finalised_payroll_run_ids()
returns setof uuid
language sql
stable
security definer
set search_path = core, public
as $$
  select distinct r.id
  from core.payroll_runs r
  join core.payroll_run_lines l on l.run_id = r.id
  join core.employees e on e.id = l.employee_id
  where r.status = 'finalised' and e.user_id = auth.uid()
$$;
revoke all on function core.my_finalised_payroll_run_ids() from public, anon;
grant execute on function core.my_finalised_payroll_run_ids() to authenticated;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'core' and tablename = 'payroll_runs' and policyname = 'payroll_runs_self_select') then
    create policy payroll_runs_self_select on core.payroll_runs
      for select using (status = 'finalised' and id in (select core.my_finalised_payroll_run_ids()));
  end if;
end $$;

-- ---------------------------------------------------------------- re-apply edits
-- Recalculate one line (or every line of a run) from its calculated figures
-- plus overrides and adjustments. PF / ESIC follow the (possibly overridden)
-- prorated salary; other deductions are unchanged.
create or replace function core.payroll_apply_edits(p_run_id uuid, p_employee_id uuid default null)
returns void
language plpgsql
security definer
set search_path = core, public
as $$
declare
  l record;
  ov core.payroll_overrides%rowtype;
  v_calc jsonb;
  v_days numeric(6,2);
  v_ot int;
  v_prorated numeric(12,2);
  v_ot_amt numeric(12,2);
  v_breakdown jsonb;
  v_ded numeric(12,2);
  v_earn numeric(12,2);
  v_adj_ded numeric(12,2);
  v_adj jsonb;
begin
  for l in select * from core.payroll_run_lines
           where run_id = p_run_id and (p_employee_id is null or employee_id = p_employee_id) loop
    v_calc := coalesce(l.calc, '{}'::jsonb);
    -- First time: remember the calculated values.
    if not (v_calc ? 'days_payable_calc') then
      v_calc := v_calc || jsonb_build_object('days_payable_calc', l.days_payable, 'ot_minutes_calc', l.ot_minutes);
    end if;
    select * into ov from core.payroll_overrides where run_id = l.run_id and employee_id = l.employee_id;
    v_days := coalesce(ov.days_payable, (v_calc->>'days_payable_calc')::numeric);
    v_ot := coalesce(ov.ot_minutes, (v_calc->>'ot_minutes_calc')::int);
    v_prorated := round(l.gross * v_days / l.days_in_month, 2);
    v_ot_amt := round(l.gross / l.days_in_month / 9.0 * v_ot / 60.0, 2);

    select coalesce(jsonb_agg(
             case when x->>'kind' in ('pf', 'esic') and x ? 'rate_pct'
                  then x || jsonb_build_object('amount', round(v_prorated * (x->>'rate_pct')::numeric / 100.0, 2))
                  else x end), '[]'::jsonb)
      into v_breakdown
      from jsonb_array_elements(coalesce(l.deductions_breakdown, '[]'::jsonb)) x;
    select coalesce(sum((x->>'amount')::numeric), 0) into v_ded from jsonb_array_elements(v_breakdown) x;

    select coalesce(sum(amount) filter (where kind = 'earning'), 0),
           coalesce(sum(amount) filter (where kind = 'deduction'), 0),
           coalesce(jsonb_agg(jsonb_build_object('id', id, 'kind', kind, 'label', label, 'amount', amount, 'note', note)
                              order by created_at), '[]'::jsonb)
      into v_earn, v_adj_ded, v_adj
      from core.payroll_adjustments where run_id = l.run_id and employee_id = l.employee_id;

    update core.payroll_run_lines set
      calc = v_calc,
      days_payable = v_days,
      prorated_gross = v_prorated,
      ot_minutes = v_ot,
      ot_amount = v_ot_amt,
      deductions_breakdown = v_breakdown,
      deductions_total = v_ded,
      adjustments = v_adj,
      adjustments_earnings = v_earn,
      adjustments_deductions = v_adj_ded,
      override = case when ov.run_id is null then null else jsonb_build_object(
                   'days_payable', ov.days_payable, 'ot_minutes', ov.ot_minutes, 'reason', ov.reason) end,
      net_pay = greatest(v_prorated + v_ot_amt - coalesce(l.short_amount, 0) - v_ded + v_earn - v_adj_ded, 0)
    where id = l.id;
  end loop;
end;
$$;
revoke all on function core.payroll_apply_edits(uuid, uuid) from public, anon, authenticated;

-- Compute keeps edits: re-apply them at the end.
do $$
declare
  def text := pg_get_functiondef('public.compute_payroll_run(uuid)'::regprocedure);
begin
  if position('payroll_apply_edits' in def) > 0 then return; end if;
  def := regexp_replace(def, 'end loop;\s*end;\s*\$function\$\s*$',
    'end loop;' || chr(10) || '  -- Keep per-employee edits (adjustments, overrides) across recomputes.' || chr(10) ||
    '  perform core.payroll_apply_edits(r.id, null);' || chr(10) || 'end; $function$' || chr(10));
  if position('payroll_apply_edits' in def) = 0 then raise exception 'compute_payroll_run: end not found'; end if;
  execute def;
end $$;

-- Before changing a finalised payslip: snapshot it, bump the revision,
-- tell the employee. Draft runs: nothing to do.
create or replace function core.payroll_before_edit(p_run_id uuid, p_employee_id uuid, p_reason text)
returns text
language plpgsql
security definer
set search_path = core, public
as $$
declare
  r core.payroll_runs%rowtype;
  l core.payroll_run_lines%rowtype;
begin
  if not (core.is_admin() or core.has_role('hr')) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select * into r from core.payroll_runs where id = p_run_id;
  if r.id is null then raise exception 'RUN_NOT_FOUND' using errcode = 'P0001'; end if;
  select * into l from core.payroll_run_lines where run_id = p_run_id and employee_id = p_employee_id;
  if l.id is null then raise exception 'NOT_ON_THIS_RUN' using errcode = 'P0001'; end if;
  if r.status = 'finalised' then
    if p_reason is null or length(btrim(p_reason)) = 0 then
      raise exception 'REASON_REQUIRED' using errcode = 'P0001';
    end if;
    insert into core.payroll_line_revisions (run_id, employee_id, revision_no, snapshot, reason)
    values (p_run_id, p_employee_id, l.revision_no, to_jsonb(l), btrim(p_reason));
    update core.payroll_run_lines set revision_no = revision_no + 1, revised_at = now() where id = l.id;
  end if;
  return r.status;
end;
$$;
revoke all on function core.payroll_before_edit(uuid, uuid, text) from public, anon, authenticated;

create or replace function core.payroll_after_edit(p_run_id uuid, p_employee_id uuid, p_status text)
returns void
language plpgsql
security definer
set search_path = core, public
as $$
declare r core.payroll_runs%rowtype;
begin
  perform core.payroll_apply_edits(p_run_id, p_employee_id);
  if p_status = 'finalised' then
    select * into r from core.payroll_runs where id = p_run_id;
    perform core.notify(p_employee_id, 'payroll_revised', 'Payslip updated',
      'Your payslip for ' || to_char(r.period_month, 'Mon YYYY') || ' was revised. Open Payslips to see the change.',
      jsonb_build_object('run_id', p_run_id, 'url', '/me/payslips'));
  end if;
end;
$$;
revoke all on function core.payroll_after_edit(uuid, uuid, text) from public, anon, authenticated;

-- ---------------------------------------------------------------- edit RPCs (Admin / HR)
create or replace function public.payroll_add_adjustment(
  p_run_id uuid, p_employee_id uuid, p_kind text, p_label text, p_amount numeric,
  p_note text default null, p_reason text default null
)
returns uuid
language plpgsql
security definer
set search_path = core, public
as $$
declare v_status text; v_id uuid;
begin
  v_status := core.payroll_before_edit(p_run_id, p_employee_id, coalesce(p_reason, p_note));
  insert into core.payroll_adjustments (run_id, employee_id, kind, label, amount, note)
  values (p_run_id, p_employee_id, p_kind, btrim(p_label), p_amount, nullif(btrim(coalesce(p_note, '')), ''))
  returning id into v_id;
  perform core.payroll_after_edit(p_run_id, p_employee_id, v_status);
  return v_id;
end;
$$;

create or replace function public.payroll_remove_adjustment(p_id uuid, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = core, public
as $$
declare a core.payroll_adjustments%rowtype; v_status text;
begin
  select * into a from core.payroll_adjustments where id = p_id;
  if a.id is null then raise exception 'NOT_FOUND' using errcode = 'P0001'; end if;
  v_status := core.payroll_before_edit(a.run_id, a.employee_id, p_reason);
  delete from core.payroll_adjustments where id = p_id;
  perform core.payroll_after_edit(a.run_id, a.employee_id, v_status);
end;
$$;

-- Null days and null OT clears the override.
create or replace function public.payroll_set_override(
  p_run_id uuid, p_employee_id uuid, p_days_payable numeric, p_ot_minutes int, p_reason text
)
returns void
language plpgsql
security definer
set search_path = core, public
as $$
declare v_status text;
begin
  if p_reason is null or length(btrim(p_reason)) = 0 then
    raise exception 'REASON_REQUIRED' using errcode = 'P0001';
  end if;
  v_status := core.payroll_before_edit(p_run_id, p_employee_id, p_reason);
  if p_days_payable is null and p_ot_minutes is null then
    delete from core.payroll_overrides where run_id = p_run_id and employee_id = p_employee_id;
  else
    insert into core.payroll_overrides (run_id, employee_id, days_payable, ot_minutes, reason)
    values (p_run_id, p_employee_id, p_days_payable, p_ot_minutes, btrim(p_reason))
    on conflict (run_id, employee_id) do update
      set days_payable = excluded.days_payable, ot_minutes = excluded.ot_minutes,
          reason = excluded.reason, set_by = auth.uid(), set_at = now();
  end if;
  perform core.payroll_after_edit(p_run_id, p_employee_id, v_status);
end;
$$;

-- One draft run per outlet with salaried staff for the month, computed.
-- Existing runs (draft or finalised) are left alone.
create or replace function public.payroll_create_month(p_month date)
returns jsonb
language plpgsql
security definer
set search_path = core, public
as $$
declare
  v_first date := date_trunc('month', p_month)::date;
  v_last date := (date_trunc('month', p_month) + interval '1 month - 1 day')::date;
  o record;
  v_id uuid;
  v_created int := 0;
  v_skipped int := 0;
begin
  if not (core.is_admin() or core.has_role('hr')) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  for o in
    select distinct e.outlet_id from core.employees e
    where e.deleted_at is null and e.outlet_id is not null and coalesce(e.monthly_salary, 0) > 0
      and (e.hired_on is null or e.hired_on <= v_last)
      and (e.exit_date is null or e.exit_date >= v_first)
  loop
    if exists (select 1 from core.payroll_runs where outlet_id = o.outlet_id and period_month = v_first) then
      v_skipped := v_skipped + 1;
      continue;
    end if;
    v_id := public.create_payroll_run(o.outlet_id, v_first);
    perform public.compute_payroll_run(v_id);
    v_created := v_created + 1;
  end loop;
  return jsonb_build_object('created', v_created, 'skipped', v_skipped);
end;
$$;

do $$
declare f text;
begin
  foreach f in array array[
    'public.payroll_add_adjustment(uuid,uuid,text,text,numeric,text,text)',
    'public.payroll_remove_adjustment(uuid,text)',
    'public.payroll_set_override(uuid,uuid,numeric,integer,text)',
    'public.payroll_create_month(date)'
  ] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

-- ---------------------------------------------------------------- views (new columns at the end)
create or replace view public.v_payroll_run_lines with (security_invoker = true) as
  select l.id, l.run_id, l.employee_id, e.employee_code, e.full_name, l.gross, l.days_in_month,
         l.days_present, l.days_paid_leave, l.days_payable, l.prorated_gross, l.deductions_total,
         l.deductions_breakdown, l.net_pay, l.notes, l.created_at, r.period_month, r.status, r.outlet_id,
         l.ot_minutes, l.ot_amount, l.calc, l.short_minutes, l.short_amount,
         l.adjustments, l.adjustments_earnings, l.adjustments_deductions, l.override, l.revision_no, l.revised_at
  from core.payroll_run_lines l
  join core.payroll_runs r on r.id = l.run_id
  join core.employees e on e.id = l.employee_id;

create or replace view public.v_my_payslips with (security_invoker = true) as
  select l.id, l.run_id, l.employee_id, l.gross, l.days_in_month, l.days_present, l.days_paid_leave,
         l.days_payable, l.prorated_gross, l.deductions_total, l.deductions_breakdown, l.net_pay,
         r.period_month, r.outlet_id, r.finalised_at, o.display_name as outlet_name, e.employee_code,
         e.full_name, l.ot_minutes, l.ot_amount, l.calc, l.short_minutes, l.short_amount,
         l.adjustments, l.adjustments_earnings, l.adjustments_deductions, l.revision_no, l.revised_at
  from core.payroll_run_lines l
  join core.payroll_runs r on r.id = l.run_id
  join core.employees e on e.id = l.employee_id
  left join public.flax_outlets o on o.id = r.outlet_id
  where r.status = 'finalised' and e.user_id = auth.uid();

notify pgrst, 'reload schema';
