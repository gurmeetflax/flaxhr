// birthday-whatsapp: daily birthday run (09:00 IST, pg_cron → public.birthday_whatsapp_run).
//  1. public.birthday_daily(): today's birthdays get the in-app wish and a
//     company-wide announcement (bell for everyone); we push those.
//  2. WhatsApp to the HR group: who has a birthday today, and who has one in
//     3 days (time to arrange a gift). Marked sent only once WhatsApp accepts
//     it, so the 09:30 retry picks up a failed send.
//
// Body: {} run · {"test_to": "98xxxxxxxx", "on"?: "2026-12-02"} send the HR
// message for that day to one number, with no wishes, announcements or marks.
// Secrets: WHAPI_TOKEN (shared). WHAPI_HR_ADMIN_GROUP overrides the group.

import 'jsr:@supabase/functions-js/edge-runtime.d.ts'
import { createClient } from 'jsr:@supabase/supabase-js@2'

const WHAPI = 'https://gate.whapi.cloud'
const TOKEN = Deno.env.get('WHAPI_TOKEN') ?? ''
const HR_GROUP = Deno.env.get('WHAPI_HR_ADMIN_GROUP') || '120363399550217645@g.us' // H&B - HR ADMIN
const URL_ = Deno.env.get('SUPABASE_URL')!
const KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
const admin = createClient(URL_, KEY, { auth: { persistSession: false } })

const json = (b: unknown, s = 200) =>
  new Response(JSON.stringify(b), { status: s, headers: { 'Content-Type': 'application/json' } })

type Hr = {
  employee_id: string
  full_name: string
  outlet: string | null
  designation: string | null
  birthday: string
  turning: number
  kind: 'today' | 'heads_up'
}

const word = (w: string) =>
  w === w.toUpperCase() || w === w.toLowerCase() ? w.charAt(0).toUpperCase() + w.slice(1).toLowerCase() : w
const tidy = (s: string) => (s ?? '').trim().split(/\s+/).map(word).join(' ')
const day = (iso: string) =>
  new Intl.DateTimeFormat('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(
    new Date(iso + 'T00:00:00Z'),
  )

function hrText(items: Hr[]) {
  const line = (h: Hr) =>
    `• ${tidy(h.full_name)}${h.outlet ? ` (${h.outlet}${h.designation ? `, ${h.designation}` : ''})` : ''}, turns ${h.turning}`
  const today = items.filter((h) => h.kind === 'today')
  const soon = items.filter((h) => h.kind === 'heads_up')
  const L = ['🎂 *Birthdays*']
  if (today.length) L.push('', `*Today, ${day(today[0].birthday)}*`, ...today.map(line))
  if (soon.length) L.push('', `*In 3 days, ${day(soon[0].birthday)}*: please arrange a gift`, ...soon.map(line))
  L.push('', 'Upcoming birthdays: hr.flaxfoods.in/admin')
  return L.join('\n')
}

const toChat = (to: string) => {
  if (to.includes('@')) return to
  const d = to.replace(/\D/g, '')
  return d.length === 10 ? '91' + d : d
}
async function sendText(to: string, body: string) {
  const r = await fetch(WHAPI + '/messages/text', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + TOKEN, 'Content-Type': 'application/json' },
    body: JSON.stringify({ to: toChat(to), body }),
  })
  if (!r.ok) throw new Error('Whapi ' + r.status + ': ' + (await r.text()).slice(0, 200))
}

async function push(userIds: string[], title: string, body: string) {
  for (let i = 0; i < userIds.length; i += 400) {
    try {
      await fetch(URL_ + '/functions/v1/push-send', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify({ user_ids: userIds.slice(i, i + 400), title, body, data: { url: '/me/announcements' } }),
      })
    } catch (e) {
      console.error('push', e)
    }
  }
}

// Only the server (service role) may run this: verify_jwt also lets the
// app's public anon key through. The signature is already verified by the
// platform, so reading the role claim is enough.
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
  let body: Record<string, unknown> = {}
  try {
    body = await req.json()
  } catch {
    /* empty */
  }

  if (body.test_to) {
    const on = String(body.on ?? new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10))
    const { data, error } = await admin.rpc('birthday_hr_preview', { p_on: on })
    if (error) return json({ ok: false, error: error.message }, 500)
    const items = (data ?? []) as Hr[]
    if (!items.length) return json({ ok: true, test: true, sent: false, note: 'no birthdays today or in 3 days' })
    try {
      await sendText(String(body.test_to), hrText(items))
    } catch (e) {
      return json({ ok: false, error: e instanceof Error ? e.message : String(e) }, 502)
    }
    return json({ ok: true, test: true, sent: true, items: items.length })
  }

  const { data, error } = await admin.rpc('birthday_daily')
  if (error) return json({ ok: false, error: error.message }, 500)
  const d = data as { announcements: { user_ids: string[]; title: string }[]; hr: Hr[] }

  for (const a of d.announcements ?? []) await push(a.user_ids ?? [], a.title, 'Tap to wish them.')

  const result: Record<string, unknown> = { ok: true, announcements: (d.announcements ?? []).length, hr: (d.hr ?? []).length }
  if (d.hr?.length) {
    if (!TOKEN) return json({ ok: false, error: 'WHAPI_TOKEN secret not set' }, 500)
    try {
      await sendText(HR_GROUP, hrText(d.hr))
      await admin.rpc('birthday_hr_mark', { p_items: d.hr })
      result.whatsapp = 'hr_group'
    } catch (e) {
      // Not marked: the 09:30 run retries.
      result.ok = false
      result.whatsapp_error = e instanceof Error ? e.message : String(e)
      return json(result, 502)
    }
  }
  return json(result)
})
