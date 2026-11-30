-- Announcement centre + birthday alerts.
--
-- Announcements: Admin and HR post a title + message to everyone or chosen
-- outlets, optionally pinned. Every recipient gets a bell notification (and
-- push where the app is installed); staff see them under Announcements.
--
-- Birthdays: the HR dashboard shows the next 14 days; the H&B - HR ADMIN
-- WhatsApp group gets a heads-up 3 days before (to arrange a gift) and a
-- reminder on the day (edge function birthday-whatsapp, 09:00 IST). On the
-- day the person gets the in-app birthday wish (existing
-- core.run_birthday_for_employee) and a company-wide announcement goes out.

-- ---------------------------------------------------------------- tables
create table if not exists core.announcements (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(btrim(title)) > 0),
  body text not null default '',
  outlet_ids text[],                      -- null = everyone
  pinned boolean not null default false,
  kind text not null default 'update' check (kind in ('update', 'birthday')),
  subject_employee_id uuid references core.employees(id) on delete cascade,
  subject_date date,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);
create unique index if not exists announcements_birthday_once
  on core.announcements (subject_employee_id, subject_date) where kind = 'birthday';
create index if not exists announcements_recent on core.announcements (created_at desc) where deleted_at is null;
alter table core.announcements enable row level security;
-- Read through public.list_announcements; writes only through the RPCs.

-- WhatsApp alerts already sent to HR (one per person, birthday and kind).
create table if not exists core.birthday_hr_alerts (
  employee_id uuid not null references core.employees(id) on delete cascade,
  birthday date not null,
  kind text not null check (kind in ('heads_up', 'today')),
  sent_at timestamptz not null default now(),
  primary key (employee_id, birthday, kind)
);
alter table core.birthday_hr_alerts enable row level security;

-- The voucher/wish helper is internal: it assigns a gift code, so nobody
-- signed in should be able to call it for an arbitrary employee.
revoke execute on function core.run_birthday_for_employee(uuid, date) from authenticated, public;

-- ---------------------------------------------------------------- helpers
-- Who an announcement reaches: active employees (all, or in those outlets).
create or replace function core.announcement_recipients(p_outlet_ids text[])
returns table (employee_id uuid, user_id uuid)
language sql
stable
security definer
set search_path = core, public
as $$
  select e.id, e.user_id from core.employees e
  where e.is_active and e.deleted_at is null and e.exit_date is null
    and (p_outlet_ids is null or e.outlet_id = any(p_outlet_ids))
$$;
revoke all on function core.announcement_recipients(text[]) from public, anon, authenticated;

-- Insert + fan out bell notifications. Returns the id and the recipients'
-- login ids (for push). Bell only: these stay out of the email queue.
create or replace function core.announce(
  p_title text, p_body text, p_outlet_ids text[], p_pinned boolean,
  p_kind text default 'update', p_subject uuid default null, p_subject_date date default null
)
returns jsonb
language plpgsql
security definer
set search_path = core, public
as $$
declare
  v_id uuid;
  v_users uuid[];
begin
  insert into core.announcements (title, body, outlet_ids, pinned, kind, subject_employee_id, subject_date)
  values (btrim(p_title), coalesce(btrim(p_body), ''),
          case when p_outlet_ids is null or cardinality(p_outlet_ids) = 0 then null else p_outlet_ids end,
          coalesce(p_pinned, false), p_kind, p_subject, p_subject_date)
  on conflict do nothing
  returning id into v_id;
  if v_id is null then
    return null;  -- a birthday announcement already went out
  end if;

  insert into core.notifications (recipient_id, type, title, body, data, email_sent_at)
  select r.employee_id, 'announcement', btrim(p_title), left(coalesce(btrim(p_body), ''), 300),
         jsonb_build_object('url', '/me/announcements', 'announcement_id', v_id), now()
  from core.announcement_recipients(
    case when p_outlet_ids is null or cardinality(p_outlet_ids) = 0 then null else p_outlet_ids end) r;

  select coalesce(array_agg(r.user_id) filter (where r.user_id is not null), '{}')
    into v_users
  from core.announcement_recipients(
    case when p_outlet_ids is null or cardinality(p_outlet_ids) = 0 then null else p_outlet_ids end) r;

  return jsonb_build_object('id', v_id, 'user_ids', to_jsonb(v_users));
end;
$$;
revoke all on function core.announce(text, text, text[], boolean, text, uuid, date) from public, anon, authenticated;

-- ---------------------------------------------------------------- announcement RPCs
create or replace function public.post_announcement(
  p_title text, p_body text, p_outlet_ids text[] default null, p_pinned boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = core, public
as $$
begin
  if not (core.is_admin() or core.has_role('hr')) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_title is null or length(btrim(p_title)) = 0 then
    raise exception 'TITLE_REQUIRED' using errcode = 'P0001';
  end if;
  return core.announce(p_title, p_body, p_outlet_ids, p_pinned);
end;
$$;
revoke all on function public.post_announcement(text, text, text[], boolean) from public, anon;
grant execute on function public.post_announcement(text, text, text[], boolean) to authenticated;

-- Pin/unpin or remove (admin / HR).
create or replace function public.update_announcement(p_id uuid, p_pinned boolean default null, p_delete boolean default false)
returns void
language plpgsql
security definer
set search_path = core, public
as $$
begin
  if not (core.is_admin() or core.has_role('hr')) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  update core.announcements
     set pinned = coalesce(p_pinned, pinned),
         deleted_at = case when p_delete then now() else deleted_at end
   where id = p_id;
end;
$$;
revoke all on function public.update_announcement(uuid, boolean, boolean) from public, anon;
grant execute on function public.update_announcement(uuid, boolean, boolean) to authenticated;

-- What the caller may see: Admin/HR see everything; staff see company-wide
-- ones and their own outlet's. Pinned first, then newest.
create or replace function public.list_announcements(p_limit int default 50)
returns table (
  id uuid, title text, body text, outlet_ids text[], outlet_names text[], pinned boolean,
  kind text, created_at timestamptz, author text
)
language sql
stable
security definer
set search_path = core, public
as $$
  with me as (
    select e.outlet_id from core.employees e where e.user_id = auth.uid() and e.deleted_at is null limit 1
  )
  select a.id, a.title, a.body, a.outlet_ids,
         (select array_agg(coalesce(o.display_name, o.name, o.id) order by 1)
            from public.flax_outlets o where o.id = any(a.outlet_ids)),
         a.pinned, a.kind, a.created_at,
         coalesce((select e.full_name from core.employees e where e.user_id = a.created_by limit 1),
                  case when a.kind = 'birthday' then 'Flax HR' else 'HR' end)
  from core.announcements a
  where a.deleted_at is null
    and (core.is_admin() or core.has_role('hr')
         or a.outlet_ids is null
         or exists (select 1 from me where me.outlet_id = any(a.outlet_ids)))
  order by a.pinned desc, a.created_at desc
  limit greatest(least(coalesce(p_limit, 50), 200), 1)
$$;
revoke all on function public.list_announcements(int) from public, anon;
grant execute on function public.list_announcements(int) to authenticated;

-- ---------------------------------------------------------------- birthdays
create or replace function core.birthday_in_year(p_dob date, p_year int)
returns date
language sql
immutable
as $$
  select make_date(p_year, extract(month from p_dob)::int,
                   least(extract(day from p_dob)::int,
                         extract(day from (make_date(p_year, extract(month from p_dob)::int, 1)
                                           + interval '1 month - 1 day'))::int))
$$;

-- Next birthday on or after p_from (29 Feb falls on 28 Feb in other years).
create or replace function core.next_birthday(p_dob date, p_from date)
returns date
language sql
immutable
as $$
  select case when d >= p_from then d else core.birthday_in_year(p_dob, extract(year from p_from)::int + 1) end
  from (select core.birthday_in_year(p_dob, extract(year from p_from)::int) d) x
$$;

-- HR dashboard: birthdays in the next n days (admin / HR).
create or replace function public.upcoming_birthdays(p_days int default 14)
returns table (
  employee_id uuid, full_name text, outlet text, designation text,
  birthday date, days_until int, turning int
)
language plpgsql
stable
security definer
set search_path = core, public
as $$
declare
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  if not (core.is_admin() or core.has_role('hr')) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return query
  select e.id, e.full_name, coalesce(o.display_name, o.name, e.outlet_id), d.name,
         nb, (nb - v_today)::int,
         (extract(year from nb) - extract(year from e.date_of_birth))::int
  from core.employees e
  left join public.flax_outlets o on o.id = e.outlet_id
  left join core.designations d on d.code = e.designation_code
  cross join lateral (select core.next_birthday(e.date_of_birth, v_today) nb) b
  where e.is_active and e.deleted_at is null and e.exit_date is null and e.date_of_birth is not null
    and nb <= v_today + greatest(least(coalesce(p_days, 14), 60), 0)
  order by nb, e.full_name;
end;
$$;
revoke all on function public.upcoming_birthdays(int) from public, anon;
grant execute on function public.upcoming_birthdays(int) to authenticated;

-- Daily run (service role, from the edge function at 09:00 IST):
--  1. today's birthdays: in-app wish to the person + a company-wide
--     announcement (each once);
--  2. returns who HR still needs telling about: 'today' and 'heads_up'
--     (birthday in 3 days), minus what was already sent.
create or replace function public.birthday_daily()
returns jsonb
language plpgsql
security definer
set search_path = core, public
as $$
declare
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
  r record;
  v_ann jsonb;
  v_pushes jsonb := '[]'::jsonb;
begin
  for r in
    select e.id, e.full_name, e.first_name, coalesce(o.display_name, o.name, e.outlet_id) outlet
    from core.employees e
    left join public.flax_outlets o on o.id = e.outlet_id
    where e.is_active and e.deleted_at is null and e.exit_date is null and e.date_of_birth is not null
      and core.next_birthday(e.date_of_birth, v_today) = v_today
  loop
    perform core.run_birthday_for_employee(r.id, v_today);
    update core.notifications set email_sent_at = now()
     where recipient_id = r.id and type = 'birthday' and email_sent_at is null;
    v_ann := core.announce(
      '🎂 Happy birthday, ' || coalesce(nullif(r.first_name, ''), split_part(r.full_name, ' ', 1)) || '!',
      'Today is ' || r.full_name || coalesce(' (' || r.outlet || ')', '') || '''s birthday. Wish them a great day!',
      null, false, 'birthday', r.id, v_today);
    if v_ann is not null then
      v_pushes := v_pushes || jsonb_build_array(v_ann || jsonb_build_object('title',
        '🎂 Happy birthday, ' || coalesce(nullif(r.first_name, ''), split_part(r.full_name, ' ', 1)) || '!'));
    end if;
  end loop;

  return jsonb_build_object(
    'today', v_today,
    'announcements', v_pushes,
    'hr', coalesce((
      select jsonb_agg(jsonb_build_object(
               'employee_id', e.id, 'full_name', e.full_name,
               'outlet', coalesce(o.display_name, o.name, e.outlet_id),
               'designation', d.name, 'birthday', b.nb,
               'turning', (extract(year from b.nb) - extract(year from e.date_of_birth))::int,
               'kind', case when b.nb = v_today then 'today' else 'heads_up' end)
             order by b.nb, e.full_name)
      from core.employees e
      left join public.flax_outlets o on o.id = e.outlet_id
      left join core.designations d on d.code = e.designation_code
      cross join lateral (select core.next_birthday(e.date_of_birth, v_today) nb) b
      where e.is_active and e.deleted_at is null and e.exit_date is null and e.date_of_birth is not null
        and b.nb in (v_today, v_today + 3)
        and not exists (select 1 from core.birthday_hr_alerts h
                         where h.employee_id = e.id and h.birthday = b.nb
                           and h.kind = case when b.nb = v_today then 'today' else 'heads_up' end)
    ), '[]'::jsonb)
  );
end;
$$;
revoke all on function public.birthday_daily() from public, anon, authenticated;
grant execute on function public.birthday_daily() to service_role;

create or replace function public.birthday_hr_mark(p_items jsonb)
returns void
language sql
security definer
set search_path = core, public
as $$
  insert into core.birthday_hr_alerts (employee_id, birthday, kind)
  select (x->>'employee_id')::uuid, (x->>'birthday')::date, x->>'kind'
  from jsonb_array_elements(p_items) x
  on conflict do nothing
$$;
revoke all on function public.birthday_hr_mark(jsonb) from public, anon, authenticated;
grant execute on function public.birthday_hr_mark(jsonb) to service_role;

-- 09:00 IST daily, with a 09:30 retry (WhatsApp sends are marked once done).
create or replace function public.birthday_whatsapp_run()
returns void language plpgsql security definer set search_path = public as $$
declare k text := (select decrypted_secret from vault.decrypted_secrets where name = 'fp_sync_service_role_key');
begin
  perform net.http_post(
    url := 'https://fcrwxuyyixozudwyhkcz.supabase.co/functions/v1/birthday-whatsapp',
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || k),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000);
end $$;
revoke all on function public.birthday_whatsapp_run() from public, anon, authenticated;

do $$
begin
  perform cron.unschedule('birthday-daily') where exists (select 1 from cron.job where jobname = 'birthday-daily');
  perform cron.unschedule('birthday-daily-retry') where exists (select 1 from cron.job where jobname = 'birthday-daily-retry');
  perform cron.schedule('birthday-daily', '30 3 * * *', $c$select public.birthday_whatsapp_run()$c$);
  perform cron.schedule('birthday-daily-retry', '0 4 * * *', $c$select public.birthday_whatsapp_run()$c$);
end $$;

notify pgrst, 'reload schema';

-- Side-effect-free preview of who HR would be told about on a given day
-- (for testing the WhatsApp message).
create or replace function public.birthday_hr_preview(p_on date)
returns jsonb
language sql
stable
security definer
set search_path = core, public
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'employee_id', e.id, 'full_name', e.full_name,
           'outlet', coalesce(o.display_name, o.name, e.outlet_id),
           'designation', d.name, 'birthday', b.nb,
           'turning', (extract(year from b.nb) - extract(year from e.date_of_birth))::int,
           'kind', case when b.nb = p_on then 'today' else 'heads_up' end)
         order by b.nb, e.full_name), '[]'::jsonb)
  from core.employees e
  left join public.flax_outlets o on o.id = e.outlet_id
  left join core.designations d on d.code = e.designation_code
  cross join lateral (select core.next_birthday(e.date_of_birth, p_on) nb) b
  where e.is_active and e.deleted_at is null and e.exit_date is null and e.date_of_birth is not null
    and b.nb in (p_on, p_on + 3)
$$;
revoke all on function public.birthday_hr_preview(date) from public, anon, authenticated;
grant execute on function public.birthday_hr_preview(date) to service_role;
