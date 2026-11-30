-- Attendance nudges, after the first live run (30 Nov 2026): the WhatsApp
-- channel was logged out mid-run, every send after that got "Whapi 401", and
-- each 5-minute run recorded the failure and dropped another bell note, so 13
-- people got 2–4 copies of the same notification.
--
-- The edge function now stops a batch on a channel error and records nothing
-- (retried next run). Only a permanently bad number is recorded with an error,
-- and that should count as done, so "sent" no longer requires error is null.

do $$
declare
  f regprocedure;
  def text;
begin
  foreach f in array array[
    'core.attendance_range_digest(date,date)'::regprocedure,
    'public.attendance_streak_alerts(date)'::regprocedure
  ] loop
    def := pg_get_functiondef(f);
    def := replace(def, ' and l.error is null', '');
    execute def;
  end loop;
end $$;

-- Today's channel failures: clear them so they're retried once WhatsApp is
-- reconnected.
delete from core.attendance_nudges_log where error like 'Whapi 401%';

-- Duplicate bell notes from the retries: keep the first of each.
delete from core.notifications n
using (
  select id, row_number() over (partition by recipient_id, title, body order by created_at) rn
  from core.notifications
  where type = 'attendance' and created_at >= '2026-11-30'
) d
where n.id = d.id and d.rn > 1;
