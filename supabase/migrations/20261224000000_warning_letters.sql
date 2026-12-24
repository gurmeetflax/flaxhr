-- Warning letters (24 Dec 2026). HR issues a warning from the employee's
-- page: pick an offence template, add what happened, edit the letter if
-- needed, issue. The letter goes to the employee's Documents to
-- acknowledge (in the app, like other documents); core.warnings records it.
-- Levels: verbal = first warning, written = second, final = final.

create table if not exists core.warning_templates (
  id uuid primary key default gen_random_uuid(),
  offence text not null unique,
  title text not null,
  body text not null,
  is_active boolean not null default true,
  display_order int not null default 100,
  updated_at timestamptz not null default now()
);
alter table core.warning_templates enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'core' and tablename = 'warning_templates' and policyname = 'warning_templates_admin_hr') then
    create policy warning_templates_admin_hr on core.warning_templates for all to authenticated
      using (core.is_admin() or core.has_role('hr')) with check (core.is_admin() or core.has_role('hr'));
  end if;
end $$;
grant select, insert, update on core.warning_templates to authenticated;

alter table core.warnings add column if not exists offence text;
alter table core.warnings add column if not exists title text;
alter table core.warnings add column if not exists incident_date date;
alter table core.warnings add column if not exists template_id uuid references core.warning_templates(id) on delete set null;
alter table core.warnings add column if not exists sign_request_id uuid references core.sign_requests(id) on delete set null;

-- Shared wording; each offence adds its own "why it matters" and "what we
-- expect". Placeholders are filled in the app (values escaped).
do $$
declare
  head text := '<p>Dear {{name}},</p><p>This is a <b>{{warning_level}}</b> about <b>%s</b>, issued to you as {{designation}} at {{outlet}} (employee code {{employee_code}}).</p><h3>What happened</h3><p>{{details}}</p><p>Date of the incident: {{incident_date}}.</p>';
  tail text := '<h3>What happens next</h3><p>{{consequence}}</p><p>If you want to give your side, write to HR within 3 days of receiving this letter. You can also speak to your manager or HR in person.</p><p>Please acknowledge this letter in the Flax HR app. Acknowledging confirms that you have received and read it; it does not mean you agree with it.</p>';
begin
  insert into core.warning_templates (offence, title, body, display_order) values
  ('late_coming', 'Warning: repeated late coming', format(head, 'repeated late coming') ||
    '<h3>Why this matters</h3><p>When you arrive late, your team runs short and our guests wait. Shift times are agreed in advance so every outlet opens and serves on time.</p><h3>What we expect</h3><ul><li>Punch in at or before your shift start time.</li><li>If you will be late for a genuine reason, tell your manager before the shift starts.</li><li>Every 3 late arrivals in a month already cost half a day''s pay under the attendance policy.</li></ul>' || tail, 10),
  ('absence', 'Warning: unauthorised absence', format(head, 'absence from work without approval') ||
    '<h3>Why this matters</h3><p>An unplanned absence leaves the outlet short-staffed and puts extra load on your colleagues.</p><h3>What we expect</h3><ul><li>Apply for leave or a week off in the app in advance.</li><li>If you are unwell or have an emergency, inform your manager before your shift and regularise the day in the app.</li><li>Absence without approval is unpaid.</li></ul>' || tail, 20),
  ('attendance_misuse', 'Warning: misuse of attendance punching', format(head, 'misuse of attendance punching') ||
    '<h3>Why this matters</h3><p>Attendance in the app decides pay. Punches must show the real time you started and finished work at your outlet.</p><h3>What we expect</h3><ul><li>Punch in only when you start work and punch out only when you finish.</li><li>Do not punch in and out without working, punch for anyone else, or share your login.</li><li>Fix a genuinely missed punch through Regularise, with the real time.</li></ul>' || tail, 30),
  ('uniform_grooming', 'Warning: uniform and grooming', format(head, 'not following the uniform and grooming standard') ||
    '<h3>Why this matters</h3><p>A clean, complete uniform and neat grooming are part of how guests trust our food and service.</p><h3>What we expect</h3><ul><li>Wear the full, clean uniform on every shift, including cap or hairnet and name badge where required.</li><li>Keep hair tied, nails short and clean, and no jewellery in food areas.</li></ul>' || tail, 40),
  ('hygiene', 'Warning: food safety and hygiene', format(head, 'not following food safety and hygiene standards') ||
    '<h3>Why this matters</h3><p>Food safety lapses can make guests ill and put the outlet''s licence at risk. We treat them seriously.</p><h3>What we expect</h3><ul><li>Wash hands and wear gloves as per the kitchen SOP.</li><li>Follow labelling, storage temperatures and FIFO for all items.</li><li>Report any spoilage, pest sighting or equipment fault to your manager immediately.</li></ul>' || tail, 50),
  ('misconduct', 'Warning: misbehaviour', format(head, 'misbehaviour with a guest or colleague') ||
    '<h3>Why this matters</h3><p>Everyone at Flax, guests and team alike, should be treated with respect. Rude, abusive or threatening behaviour is not acceptable.</p><h3>What we expect</h3><ul><li>Speak to guests and colleagues politely at all times.</li><li>Raise any disagreement with your manager or HR, not on the floor.</li></ul>' || tail, 60),
  ('insubordination', 'Warning: not following instructions', format(head, 'not following reasonable instructions from your manager') ||
    '<h3>Why this matters</h3><p>Outlets run on clear roles and instructions. Refusing or ignoring reasonable instructions affects the whole team.</p><h3>What we expect</h3><ul><li>Follow your manager''s reasonable instructions during your shift.</li><li>If you disagree with an instruction, carry it out and then raise it with HR.</li></ul>' || tail, 70),
  ('phone_on_duty', 'Warning: mobile phone use on duty', format(head, 'using your mobile phone during work') ||
    '<h3>Why this matters</h3><p>Phone use on the floor or in the kitchen distracts from guests and is a hygiene risk.</p><h3>What we expect</h3><ul><li>Keep your phone away during your shift, except for the Flax HR app and work calls.</li><li>Use your phone during breaks, away from food areas.</li></ul>' || tail, 80),
  ('leaving_early', 'Warning: leaving the shift without permission', format(head, 'leaving your shift without permission') ||
    '<h3>Why this matters</h3><p>Leaving early without approval leaves the outlet short-staffed during service.</p><h3>What we expect</h3><ul><li>Stay until the end of your shift, or until your manager releases you.</li><li>If you must leave early, get your manager''s approval first.</li><li>Hours short of the shift are cut from pay under the attendance policy.</li></ul>' || tail, 90),
  ('cash_stock', 'Warning: cash or stock discrepancy', format(head, 'a cash or stock discrepancy') ||
    '<h3>Why this matters</h3><p>Cash and stock must always match the records. Discrepancies are investigated and can be recovered from salary where the employee is responsible.</p><h3>What we expect</h3><ul><li>Follow the billing, cash handover and stock count procedures exactly.</li><li>Report any shortage or excess to your manager immediately, the same day.</li></ul>' || tail, 100)
  on conflict (offence) do nothing;
end $$;

-- Issue a warning: records it and sends the letter for acknowledgement.
-- The letter HTML is rendered (and may be edited) by HR in the app.
create or replace function public.issue_warning(
  p_employee uuid,
  p_template uuid,
  p_severity text,
  p_incident_date date,
  p_details text,
  p_title text,
  p_html text,
  p_sha256 text
)
returns jsonb
language plpgsql
security definer
set search_path = core, public
as $$
declare
  t core.warning_templates%rowtype;
  v_req uuid;
  v_warn uuid;
begin
  if not (core.is_admin() or core.has_role('hr')) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_severity not in ('verbal', 'written', 'final') then
    raise exception 'INVALID_SEVERITY' using errcode = 'P0001';
  end if;
  if coalesce(btrim(p_details), '') = '' then
    raise exception 'DETAILS_REQUIRED' using errcode = 'P0001';
  end if;
  if coalesce(btrim(p_html), '') = '' then
    raise exception 'LETTER_REQUIRED' using errcode = 'P0001';
  end if;
  if not exists (select 1 from core.employees where id = p_employee and deleted_at is null) then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  select * into t from core.warning_templates where id = p_template;
  if exists (select 1 from core.sign_requests where employee_id = p_employee and kind = 'warning_letter' and status in ('sent', 'viewed')) then
    raise exception 'WARNING_OPEN' using errcode = 'P0001';
  end if;

  insert into core.sign_requests (employee_id, kind, title, template_version, rendered_html, merge_data, sign_method, sent_by, content_sha256)
  values (p_employee, 'warning_letter', coalesce(nullif(btrim(p_title), ''), t.title, 'Warning letter'), 1, p_html,
          jsonb_build_object('offence', t.offence, 'severity', p_severity, 'incident_date', p_incident_date),
          'in_app', auth.uid(), p_sha256)
  returning id into v_req;

  insert into core.warnings (employee_id, severity, reason, note, issued_by, issued_at, offence, title, incident_date, template_id, sign_request_id)
  values (p_employee, p_severity, coalesce(t.offence, 'other'), btrim(p_details), auth.uid(), now(), t.offence,
          coalesce(nullif(btrim(p_title), ''), t.title, 'Warning letter'), p_incident_date, t.id, v_req)
  returning id into v_warn;

  return jsonb_build_object('warning_id', v_warn, 'request_id', v_req);
end;
$$;
revoke all on function public.issue_warning(uuid, uuid, text, date, text, text, text, text) from public, anon;
grant execute on function public.issue_warning(uuid, uuid, text, date, text, text, text, text) to authenticated;

-- When the employee acknowledges (signs) the letter, mark the warning.
create or replace function core.warning_acknowledged()
returns trigger
language plpgsql
security definer
set search_path = core, public
as $$
begin
  if new.kind = 'warning_letter' and new.status = 'signed' and old.status is distinct from 'signed' then
    update core.warnings set acknowledged_at = coalesce(new.signed_at, now()) where sign_request_id = new.id;
  end if;
  return new;
end;
$$;
do $$ begin
  if not exists (select 1 from pg_trigger where tgname = 'trg_sign_requests_warning_ack' and tgrelid = 'core.sign_requests'::regclass) then
    create trigger trg_sign_requests_warning_ack after update of status on core.sign_requests
      for each row execute function core.warning_acknowledged();
  end if;
end $$;

-- Warnings with their letter status, for admin / HR.
create or replace view public.v_warnings with (security_invoker = true) as
select w.id, w.employee_id, w.severity, w.offence, w.title, w.note as details, w.incident_date,
       w.issued_at, w.acknowledged_at, w.sign_request_id,
       r.status as letter_status, r.viewed_at, r.signed_pdf_path,
       e.employee_code, e.full_name as employee_name
from core.warnings w
join core.employees e on e.id = w.employee_id
left join core.sign_requests r on r.id = w.sign_request_id;
grant select on public.v_warnings to authenticated;

notify pgrst, 'reload schema';
