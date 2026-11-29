-- Schedule the attendance nudges (edge function attendance-whatsapp).
--   Monday 10:00 IST (04:30 UTC): HR summary to "H&B - HR ADMIN".
--   Monday 10:00–10:40 IST: weekly summary to each staff member, 12 per run
--     every 5 minutes (sends are spaced ~8 s apart and logged, so each run
--     picks up where the last stopped; extra runs are no-ops).
--   Daily 11:00 IST (05:30 UTC), with a 11:10 catch-up run: 3-days-in-a-row
--     alerts to staff and their outlet managers.

create or replace function public.attendance_nudges_run(p_mode text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare k text := (select decrypted_secret from vault.decrypted_secrets where name = 'fp_sync_service_role_key');
begin
  if p_mode not in ('weekly', 'streak', 'hr_summary') then
    raise exception 'bad mode %', p_mode;
  end if;
  perform net.http_post(
    url := 'https://fcrwxuyyixozudwyhkcz.supabase.co/functions/v1/attendance-whatsapp',
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || k),
    body := jsonb_build_object('mode', p_mode),
    timeout_milliseconds := 150000);
end $$;
revoke all on function public.attendance_nudges_run(text) from public, anon, authenticated;

do $$
declare j text;
begin
  foreach j in array array['attendance-hr-summary', 'attendance-weekly', 'attendance-weekly-catchup', 'attendance-streak'] loop
    perform cron.unschedule(j) where exists (select 1 from cron.job where jobname = j);
  end loop;
  perform cron.schedule('attendance-hr-summary', '30 4 * * 1', $c$select public.attendance_nudges_run('hr_summary')$c$);
  perform cron.schedule('attendance-weekly', '30-59/5 4 * * 1', $c$select public.attendance_nudges_run('weekly')$c$);
  perform cron.schedule('attendance-weekly-catchup', '0-10/5 5 * * 1', $c$select public.attendance_nudges_run('weekly')$c$);
  perform cron.schedule('attendance-streak', '30,40 5 * * *', $c$select public.attendance_nudges_run('streak')$c$);
end $$;
