// selfie-cleanup: deletes punch selfies older than 45 days (daily, 02:30 IST,
// pg_cron → public.selfie_cleanup_run). Removes the files from the private
// attendance-selfies bucket through the Storage API, then clears
// selfie_path on those punches. Up to 20 batches of 500 a run.

import 'jsr:@supabase/functions-js/edge-runtime.d.ts'
import { createClient } from 'jsr:@supabase/supabase-js@2'

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false },
})
const json = (b: unknown, s = 200) =>
  new Response(JSON.stringify(b), { status: s, headers: { 'Content-Type': 'application/json' } })

// Only the server (service role) may run this.
function isService(req: Request): boolean {
  const t = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
  try {
    const p = JSON.parse(atob(t.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')))
    return p.role === 'service_role'
  } catch {
    return false
  }
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ ok: false, error: 'method_not_allowed' }, 405)
  if (!isService(req)) return json({ ok: false, error: 'forbidden' }, 403)

  let files = 0
  let punches = 0
  for (let batch = 0; batch < 20; batch++) {
    const { data, error } = await admin.rpc('selfies_to_delete', { p_limit: 500 })
    if (error) return json({ ok: false, error: error.message, files, punches }, 500)
    const paths = (data ?? []) as string[]
    if (!paths.length) break
    const { error: rmErr } = await admin.storage.from('attendance-selfies').remove(paths)
    if (rmErr) return json({ ok: false, error: rmErr.message, files, punches }, 500)
    files += paths.length
    const { data: n, error: fErr } = await admin.rpc('selfies_forget', { p_paths: paths })
    if (fErr) return json({ ok: false, error: fErr.message, files, punches }, 500)
    punches += (n as number) ?? 0
  }
  return json({ ok: true, files, punches })
})
