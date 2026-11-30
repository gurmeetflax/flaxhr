-- Punch selfies are kept for 45 days (founder's call, 30 Nov 2026), then
-- deleted. Files live in the private attendance-selfies storage bucket; the
-- database can't delete storage files itself, so the edge function
-- selfie-cleanup removes them through the Storage API and then clears the
-- punch's selfie_path. Runs daily at 02:30 IST.

-- Up to p_limit selfie files older than 45 days (service role only).
create or replace function public.selfies_to_delete(p_limit int default 500)
returns setof text
language sql
stable
security definer
set search_path = storage, public
as $$
  select o.name from storage.objects o
  where o.bucket_id = 'attendance-selfies'
    and o.created_at < now() - interval '45 days'
  order by o.created_at
  limit greatest(least(coalesce(p_limit, 500), 1000), 1)
$$;
revoke all on function public.selfies_to_delete(int) from public, anon, authenticated;
grant execute on function public.selfies_to_delete(int) to service_role;

-- After the files are gone: forget them on the punches (service role only).
create or replace function public.selfies_forget(p_paths text[])
returns int
language sql
security definer
set search_path = attendance, public
as $$
  with u as (
    update attendance.logs set selfie_path = null where selfie_path = any(p_paths) returning 1
  )
  select count(*)::int from u
$$;
revoke all on function public.selfies_forget(text[]) from public, anon, authenticated;
grant execute on function public.selfies_forget(text[]) to service_role;

create or replace function public.selfie_cleanup_run()
returns void language plpgsql security definer set search_path = public as $$
declare k text := (select decrypted_secret from vault.decrypted_secrets where name = 'fp_sync_service_role_key');
begin
  perform net.http_post(
    url := 'https://fcrwxuyyixozudwyhkcz.supabase.co/functions/v1/selfie-cleanup',
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || k),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000);
end $$;
revoke all on function public.selfie_cleanup_run() from public, anon, authenticated;

do $$
begin
  perform cron.unschedule('selfie-cleanup') where exists (select 1 from cron.job where jobname = 'selfie-cleanup');
  perform cron.schedule('selfie-cleanup', '0 21 * * *', $c$select public.selfie_cleanup_run()$c$);
end $$;
