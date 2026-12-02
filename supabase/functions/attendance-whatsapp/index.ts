// attendance-whatsapp: attendance nudges to staff, as plain WhatsApp text
// (Whapi), the in-app bell, and push where the person has the app.
//
//   {"mode": "weekly", "from"?: "2026-11-16"}  weekly summary (default last Mon–Sun)
//   {"mode": "streak", "on"?: "2026-11-28"}    3-days-in-a-row alerts, staff + outlet managers
//                                              (default yesterday)
//   {"mode": "hr_summary", "from"?: ...}       weekly top irregularities to the HR group
//                                              (H&B - HR ADMIN; WHAPI_HR_ADMIN_GROUP overrides)
// Schedule (public.attendance_nudges_run via pg_cron): weekly + hr_summary
// Monday 10:00 IST, streak alerts daily 11:00 IST.
// Options: "dry_run": true returns the texts only ·
//          "test_to": "98xxxxxxxx" sends every message to that one number instead
//          (no bell, no push, nothing recorded) · "limit": n per call (default 12).
//
// Sends are spaced out and recorded in core.attendance_nudges_log, so a cron
// can call this repeatedly until "remaining" is 0 without double-sending.
// Secrets: WHAPI_TOKEN (shared with training-weekly-whatsapp).

import 'jsr:@supabase/functions-js/edge-runtime.d.ts'
import { createClient } from 'jsr:@supabase/supabase-js@2'
import { encodeBase64 } from 'jsr:@std/encoding@1/base64'
import { buildReport, rangeOf, type RStreak } from './report.ts'

const WHAPI = 'https://gate.whapi.cloud'
const TOKEN = Deno.env.get('WHAPI_TOKEN') ?? ''
const URL_ = Deno.env.get('SUPABASE_URL')!
const KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
const LINK = 'hr.flaxfoods.in/me/regularise'
const GAP_MS = 8000
// HR group for the weekly summary. Default "H&B - HR ADMIN"; the secret
// WHAPI_HR_ADMIN_GROUP overrides it.
const HR_GROUP = Deno.env.get('WHAPI_HR_ADMIN_GROUP') || '120363399550217645@g.us'
// Weekly review PDF by email (Resend). Default hr@flaxitup.com; the secret
// HR_REPORT_EMAILS (comma-separated) overrides it.
const RESEND_API_KEY = Deno.env.get('RESEND_API_KEY') ?? ''
const RESEND_FROM = Deno.env.get('RESEND_FROM') ?? 'Flax HR <hr@flaxfoods.in>'
const REPORT_TO = (Deno.env.get('HR_REPORT_EMAILS') || 'hr@flaxitup.com')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean)

const admin = createClient(URL_, KEY, { auth: { persistSession: false } })
const json = (b: unknown, s = 200) =>
  new Response(JSON.stringify(b), { status: s, headers: { 'Content-Type': 'application/json' } })
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

type Issue = { kind: 'missed' | 'late' | 'short'; label: string; minutes: number | null }
type DayIssue = Issue & { d: string }

// ---------- formatting ----------
const dt = (iso: string) => new Date(iso + 'T00:00:00Z')
const dow = (iso: string) => new Intl.DateTimeFormat('en-IN', { weekday: 'short', timeZone: 'UTC' }).format(dt(iso))
const dnum = (iso: string) => String(dt(iso).getUTCDate())
const mon = (iso: string) => new Intl.DateTimeFormat('en-IN', { month: 'short', timeZone: 'UTC' }).format(dt(iso))
const monthLong = (iso: string) =>
  new Intl.DateTimeFormat('en-IN', { month: 'long', timeZone: 'UTC' }).format(dt(iso))
const range = (a: string, b: string) =>
  mon(a) === mon(b) ? `${dnum(a)}–${dnum(b)} ${mon(b)}` : `${dnum(a)} ${mon(a)}–${dnum(b)} ${mon(b)}`
const hm = (min: number) => {
  const h = Math.floor(min / 60)
  const m = Math.round(min % 60)
  return h ? (m ? `${h}h${String(m).padStart(2, '0')}` : `${h}h`) : `${m}m`
}
const issueText = (i: Issue) =>
  i.kind === 'missed' ? i.label : i.kind === 'late' ? `late ${hm(i.minutes ?? 0)}` : `short ${hm(i.minutes ?? 0)}`

function byDay(issues: DayIssue[]) {
  const m = new Map<string, Issue[]>()
  for (const i of issues) m.set(i.d, [...(m.get(i.d) ?? []), i])
  return [...m.entries()].sort(([a], [b]) => a.localeCompare(b))
}

function policy(kinds: Set<string>, monthLates?: { n: number; month: string }) {
  const L: string[] = []
  if (kinds.has('missed')) L.push('⚠️ Missed punch = half day')
  if (kinds.has('late'))
    L.push(`⏰ Every 3rd late = ½ day cut${monthLates ? ` (${monthLates.n} in ${monthLates.month})` : ''}`)
  if (kinds.has('short')) L.push('⏳ Under 9 hrs = pay cut')
  return L
}

type WeekRow = {
  employee_id: string
  user_id: string | null
  name: string
  full_name: string
  phone: string | null
  outlet: string | null
  sent: boolean
  counts: { punched: number; P: number; HD: number; A: number; WO: number; L: number; worked: number }
  issues: DayIssue[]
  month_lates: number
}

// "BIREN" → "Biren", "dhiraj" → "Dhiraj", "Kulsum Shaikh" → "Kulsum".
const first = (s: string) => {
  const w = (s ?? '').trim().split(/\s+/)[0] ?? ''
  return w === w.toUpperCase() || w === w.toLowerCase() ? w.charAt(0).toUpperCase() + w.slice(1).toLowerCase() : w
}
const tidy = (s: string) => (s ?? '').trim().split(/\s+/).map(first).join(' ')

function weeklyText(r: WeekRow, from: string, to: string, month: string) {
  const c = r.counts
  const parts = [`${c.P}P`]
  if (c.HD) parts.push(`${c.HD}HD`)
  if (c.A) parts.push(`${c.A}A`)
  if (c.WO) parts.push(`${c.WO}WO`)
  if (c.L) parts.push(`${c.L} leave`)
  const L = [`Hi ${first(r.name)}, your week (${range(from, to)}):`, `✅ ${parts.join(' · ')} · ⏱ ${hm(c.worked)}`]
  if (!r.issues.length) {
    L.push(c.A ? `Absent ${c.A} day${c.A === 1 ? '' : 's'}. Wrong? Speak to your manager.` : 'No issues. Well done! 👏')
    return L.join('\n')
  }
  L.push('', 'To fix:')
  for (const [d, is] of byDay(r.issues)) L.push(`• ${dow(d)} ${dnum(d)}: ${is.map(issueText).join(', ')}`)
  L.push('', ...policy(new Set(r.issues.map((i) => i.kind)), { n: r.month_lates, month: monthLong(month) }))
  L.push('', `Regularise: ${LINK}`)
  return L.join('\n')
}

function weeklyPush(r: WeekRow) {
  if (!r.issues.length) return { title: 'Your week: all clear', body: r.counts.A ? 'Tap to see your week.' : 'Well done!' }
  const n = byDay(r.issues).length
  const kinds = new Set(r.issues.map((i) => i.kind))
  return {
    title: `Your week: ${n} to fix`,
    body: kinds.has('missed') ? 'Missed punch = half day. Tap to fix.' : 'Tap to see your week.',
  }
}

type StreakRow = {
  employee_id: string
  user_id: string | null
  name: string
  full_name: string
  phone: string | null
  outlet: string
  len: number
  sent: boolean
  days: { d: string; issues: Issue[] }[]
}
type MgrRow = {
  employee_id: string
  user_id: string | null
  name: string
  phone: string | null
  outlet: string
  sent: boolean
  team: StreakRow[]
}

function streakText(s: StreakRow) {
  const L = [`Hi ${first(s.name)}, punch issues ${s.len} days in a row:`]
  for (const d of s.days) L.push(`• ${dow(d.d)} ${dnum(d.d)}: ${d.issues.map(issueText).join(', ')}`)
  L.push('', ...policy(new Set(s.days.flatMap((d) => d.issues.map((i) => i.kind)))))
  L.push('', `Fix it: ${LINK}`)
  return L.join('\n')
}

const teamLine = (s: StreakRow) =>
  `• ${tidy(s.full_name)}: ${s.days.map((d) => `${dnum(d.d)} ${d.issues.map(issueText).join(' + ')}`).join(' · ')}`

function managerText(m: MgrRow, team: StreakRow[]) {
  return [`Team alert, ${m.outlet}:`, ...team.map(teamLine), 'Please check in today.'].join('\n')
}

// Weekly HR group summary: totals, the most irregular staff, and who didn't
// punch at all (left, on long leave, or not using the app).
function hrSummaryText(staff: WeekRow[], from: string, to: string, top = 10) {
  const punched = staff.filter((r) => r.counts.punched > 0)
  const none = staff.filter((r) => r.counts.punched === 0)
  const withIssues = punched.filter((r) => r.issues.length)
  const n = (k: string) => punched.reduce((a, r) => a + r.issues.filter((i) => i.kind === k).length, 0)
  const rank = withIssues
    .map((r) => {
      const c = { missed: 0, late: 0, short: 0 } as Record<string, number>
      r.issues.forEach((i) => c[i.kind]++)
      return { r, days: new Set(r.issues.map((i) => i.d)).size, total: r.issues.length, c }
    })
    .sort((a, b) => b.days - a.days || b.total - a.total)
    .slice(0, top)
  const L = [
    `*Attendance · ${range(from, to)}*`,
    `${punched.length} staff punched · ${punched.length - withIssues.length} clean · ${withIssues.length} with issues`,
    `⚠️ ${n('missed')} missed punches · ⏰ ${n('late')} lates · ⏳ ${n('short')} short days`,
    '',
    '*Most irregular*',
  ]
  rank.forEach(({ r, days, c }, i) => {
    const bits = [c.missed && `${c.missed} missed`, c.late && `${c.late} late`, c.short && `${c.short} short`]
      .filter(Boolean)
      .join(', ')
    L.push(`${i + 1}. ${tidy(r.full_name)}${r.outlet ? ` (${r.outlet})` : ''}: ${days} days · ${bits}`)
  })
  if (none.length) {
    L.push('', `*No punches all week (${none.length})*`, none.map((r) => tidy(r.full_name)).join(', '))
  }
  L.push('', 'Details: hr.flaxfoods.in/admin/attendance')
  return L.join('\n')
}

// ---------- delivery ----------
// Group ids ("...@g.us") pass through; phone numbers get the 91 prefix.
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

async function sendDocument(to: string, file: Uint8Array, filename: string, caption: string) {
  const r = await fetch(WHAPI + '/messages/document', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + TOKEN, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      to: toChat(to),
      media: `data:application/pdf;name=${filename};base64,` + encodeBase64(file),
      filename,
      caption,
    }),
  })
  if (!r.ok) throw new Error('Whapi ' + r.status + ': ' + (await r.text()).slice(0, 200))
}

async function sendEmail(to: string[], subject: string, html: string, file: Uint8Array, filename: string) {
  if (!RESEND_API_KEY) throw new Error('RESEND_API_KEY secret not set')
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + RESEND_API_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: RESEND_FROM,
      to,
      subject,
      html,
      attachments: [{ filename, content: encodeBase64(file) }],
    }),
  })
  if (!r.ok) throw new Error('Resend ' + r.status + ': ' + (await r.text()).slice(0, 200))
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const emailHtml = (text: string) =>
  `<div style="font-family:system-ui,sans-serif;font-size:14px;line-height:1.5;color:#14201b">` +
  esc(text)
    .replace(/\*([^*\n]+)\*/g, '<b>$1</b>')
    .replace(/\n/g, '<br>') +
  `<p style="color:#6b7a73;font-size:12px">The full review is attached as a PDF.</p></div>`

const nowIST = () =>
  new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date())

// 3-in-a-row alerts for each day of the week (what the daily run sent).
async function weekStreaks(from: string): Promise<RStreak[]> {
  const out: RStreak[] = []
  for (let i = 0; i < 7; i++) {
    const on = new Date(Date.parse(from + 'T00:00:00Z') + i * 86400000).toISOString().slice(0, 10)
    const { data } = await admin.rpc('attendance_streak_alerts', { p_on: on })
    for (const s of ((data as { staff?: StreakRow[] })?.staff ?? []))
      out.push({ on, full_name: s.full_name, outlet: s.outlet, len: s.len })
  }
  return out
}

async function appNotify(employee: string, user: string | null, title: string, body: string) {
  const data = { url: '/me/history' }
  const { error } = await admin.rpc('attendance_nudge_notify', {
    p_employee: employee,
    p_title: title,
    p_body: body,
    p_data: data,
  })
  if (error) console.error('notify', error.message)
  if (!user) return
  try {
    await fetch(URL_ + '/functions/v1/push-send', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ user_ids: [user], title, body, data }),
    })
  } catch (e) {
    console.error('push', e)
  }
}

type Job = {
  employee_id: string
  user_id: string | null
  phone: string | null
  kind: 'weekly' | 'streak' | 'manager'
  period: string
  who: string
  text: string
  push: { title: string; body: string }
}

async function deliver(jobs: Job[], body: Record<string, unknown>, remainingBefore: number) {
  const test = body.test_to ? String(body.test_to) : null
  const out: Record<string, unknown>[] = []
  if (body.dry_run) return json({ ok: true, dry_run: true, count: jobs.length, messages: jobs })
  if (!TOKEN) return json({ ok: false, error: 'WHAPI_TOKEN secret not set' }, 500)
  let channelDown: string | null = null
  for (const [i, j] of jobs.entries()) {
    if (i) await sleep(test ? 1500 : GAP_MS)
    try {
      if (test) {
        await sendText(test, j.text)
      } else {
        if (j.phone) await sendText(j.phone, j.text)
        await appNotify(j.employee_id, j.user_id, j.push.title, j.push.body)
        await admin.rpc('attendance_nudge_mark', { p_employee: j.employee_id, p_kind: j.kind, p_period: j.period })
      }
      out.push({ who: j.who, kind: j.kind, sent: true })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      // The WhatsApp channel itself is down (logged out, unauthorised,
      // "Channel not found" while it's being re-linked, rate limited, Whapi
      // error): stop the whole batch, record nothing and send no bell note,
      // so the next run retries everyone cleanly.
      if (/^Whapi (401|403|429|5\d\d)/.test(msg) || /channel not found/i.test(msg) || !/^Whapi \d/.test(msg)) {
        channelDown = msg
        out.push({ who: j.who, kind: j.kind, sent: false, error: msg })
        break
      }
      // This one number is bad (other 4xx): it won't work next time either.
      // Drop the bell note once and record it, so it isn't retried.
      if (!test) {
        await appNotify(j.employee_id, j.user_id, j.push.title, j.push.body)
        await admin.rpc('attendance_nudge_mark', {
          p_employee: j.employee_id,
          p_kind: j.kind,
          p_period: j.period,
          p_error: msg,
        })
      }
      out.push({ who: j.who, kind: j.kind, sent: false, error: msg })
    }
  }
  const done = out.filter((o) => o.sent || !channelDown).length
  return json(
    {
      ok: !channelDown,
      test: !!test,
      channel_error: channelDown,
      results: out,
      remaining: test ? 0 : Math.max(remainingBefore - done, 0),
    },
    channelDown ? 503 : 200,
  )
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
  const limit = Number(body.limit ?? 12)
  const only = Array.isArray(body.employee_ids) ? (body.employee_ids as string[]) : null
  const pick = <T extends { employee_id: string; sent: boolean }>(rows: T[]) =>
    rows.filter((r) => (only ? only.includes(r.employee_id) : true) && (body.test_to || body.dry_run ? true : !r.sent))

  if (body.mode === 'weekly') {
    const { data, error } = await admin.rpc('attendance_week_digest', { p_from: body.from ?? null })
    if (error) return json({ ok: false, error: error.message }, 500)
    const { from, to, month, staff } = data as { from: string; to: string; month: string; staff: WeekRow[] }
    // No punch at all this week: not sent (left, long leave, or doesn't punch).
    // They're listed in the HR summary instead.
    const todo = pick(staff.filter((r) => r.counts.punched > 0))
    const jobs: Job[] = todo.slice(0, limit).map((r) => ({
      employee_id: r.employee_id,
      user_id: r.user_id,
      phone: r.phone,
      kind: 'weekly',
      period: from,
      who: r.full_name,
      text: weeklyText(r, from, to, month),
      push: weeklyPush(r),
    }))
    return await deliver(jobs, body, todo.length)
  }

  if (body.mode === 'streak') {
    const { data, error } = await admin.rpc('attendance_streak_alerts', { p_on: body.on ?? null })
    if (error) return json({ ok: false, error: error.message }, 500)
    const { on, staff, managers } = data as { on: string; staff: StreakRow[]; managers: MgrRow[] }
    const jobs: Job[] = []
    for (const s of pick(staff)) {
      jobs.push({
        employee_id: s.employee_id,
        user_id: s.user_id,
        phone: s.phone,
        kind: 'streak',
        period: on,
        who: s.full_name,
        text: streakText(s),
        push: { title: `${s.len} days of punch issues`, body: 'Tap to fix.' },
      })
    }
    for (const m of pick(managers)) {
      const team = m.team.filter((t) => t.employee_id !== m.employee_id)
      if (!team.length) continue
      jobs.push({
        employee_id: m.employee_id,
        user_id: m.user_id,
        phone: m.phone,
        kind: 'manager',
        period: on,
        who: `${m.name} (manager, ${m.outlet})`,
        text: managerText(m, team),
        push: {
          title: `Team alert: ${team.length} staff`,
          body: `${team.map((t) => first(t.name)).join(', ')}: punch issues 3+ days in a row.`,
        },
      })
    }
    return await deliver(jobs.slice(0, limit), body, jobs.length)
  }

  // HR: WhatsApp summary + review PDF to the HR group, and the PDF by email.
  // "pdf_only": true saves the PDF to the private hr-reports bucket and returns
  // a 1-hour link, sending nothing.
  // "email_to": ["a@b.c"] emails only those (a test); "test_to" as elsewhere.
  if (body.mode === 'hr_summary') {
    const { data, error } = await admin.rpc('attendance_week_digest', { p_from: body.from ?? null })
    if (error) return json({ ok: false, error: error.message }, 500)
    const { from, to, month, staff } = data as { from: string; to: string; month: string; staff: WeekRow[] }
    const text = hrSummaryText(staff, from, to)
    const pdf = await buildReport({ from, to, month, staff, streaks: await weekStreaks(from), generated: nowIST() })
    const filename = `attendance-review-${from}.pdf`
    if (body.pdf_only) {
      // Private bucket; a 1-hour signed link to look at it.
      const path = `attendance/${filename.replace('.pdf', '')}-${Date.now()}.pdf`
      const up = await admin.storage.from('hr-reports').upload(path, pdf, { contentType: 'application/pdf' })
      if (up.error) return json({ ok: false, error: up.error.message }, 500)
      const { data: s } = await admin.storage.from('hr-reports').createSignedUrl(path, 3600)
      return json({ ok: true, filename, url: s?.signedUrl, bytes: pdf.length })
    }
    if (body.dry_run) return json({ ok: true, dry_run: true, text, pdf_bytes: pdf.length })

    const result: Record<string, unknown> = { ok: true }
    const emails = Array.isArray(body.email_to) ? (body.email_to as string[]) : body.test_to ? [] : REPORT_TO
    const chat = body.email_to && !body.test_to ? null : body.test_to ? String(body.test_to) : HR_GROUP
    if (chat) {
      if (!TOKEN) return json({ ok: false, error: 'WHAPI_TOKEN secret not set' }, 500)
      try {
        await sendText(chat, text)
        await sendDocument(chat, pdf, filename, `Attendance review ${rangeOf(from, to)}: full list`)
        result.whatsapp = body.test_to ? 'test' : 'hr_group'
      } catch (e) {
        result.whatsapp_error = e instanceof Error ? e.message : String(e)
      }
    }
    if (emails.length) {
      try {
        await sendEmail(emails, `Attendance review · ${rangeOf(from, to)}`, emailHtml(text), pdf, filename)
        result.emailed = emails.length
      } catch (e) {
        result.email_error = e instanceof Error ? e.message : String(e)
      }
    }
    return json(result, result.whatsapp_error || result.email_error ? 502 : 200)
  }

  return json({ ok: false, error: 'mode must be "weekly", "streak" or "hr_summary"' }, 400)
})
