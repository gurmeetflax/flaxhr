-- Web Push for staff who use Flax HR in their phone's browser (Chrome on
-- Android; iPhone only once added to the Home Screen). The VAPID key pair is
-- generated inside the push-send edge function ({"setup_web_push": true}) and
-- kept in Vault; only the public key goes to app_settings, where the site
-- reads it to subscribe. Browser subscriptions are stored in
-- core.device_tokens with platform 'web' (the JSON subscription as token).

create or replace function public.web_push_keys()
returns jsonb
language sql
stable
security definer
set search_path = vault, public
as $$
  select decrypted_secret::jsonb from vault.decrypted_secrets where name = 'web_push_vapid' limit 1
$$;
revoke all on function public.web_push_keys() from public, anon, authenticated;
grant execute on function public.web_push_keys() to service_role;

create or replace function public.web_push_save_keys(p_keys jsonb, p_public text)
returns boolean
language plpgsql
security definer
set search_path = vault, core, public
as $$
begin
  if exists (select 1 from vault.secrets where name = 'web_push_vapid') then
    return false;  -- never overwrite: existing browser subscriptions depend on it
  end if;
  perform vault.create_secret(p_keys::text, 'web_push_vapid', 'VAPID key pair for Web Push (push-send)');
  insert into core.app_settings (key, value) values ('web_push_public_key', to_jsonb(p_public))
    on conflict (key) do update set value = excluded.value, updated_at = now();
  return true;
end;
$$;
revoke all on function public.web_push_save_keys(jsonb, text) from public, anon, authenticated;
grant execute on function public.web_push_save_keys(jsonb, text) to service_role;
