// Attendance review (Admin → Attendance → Review): who had punch issues over a
// period, from public.attendance_review (same rules as payroll and the
// Monday WhatsApp messages: core.attendance_days).
import { format, parseISO } from 'date-fns'
import { supabase } from '@/lib/supabase'

export type IssueKind = 'missed' | 'late' | 'short'
export interface ReviewIssue {
  d: string
  kind: IssueKind
  label: string
  minutes: number | null
}
export interface ReviewRow {
  employee_id: string
  name: string
  full_name: string
  outlet_id: string | null
  outlet: string | null
  counts: { punched: number; P: number; HD: number; A: number; WO: number; L: number; worked: number }
  issues: ReviewIssue[]
  month_lates: number
}
export interface Review {
  from: string
  to: string
  month: string
  staff: ReviewRow[]
}

export async function loadReview(from: string, to: string): Promise<Review> {
  const { data, error } = await supabase.rpc('attendance_review', { p_from: from, p_to: to })
  if (error) throw new Error(error.message === 'BAD_RANGE' ? 'Pick a period of up to two months.' : error.message)
  return data as Review
}

export const hm = (min: number) => {
  const h = Math.floor(min / 60)
  const m = Math.round(min % 60)
  return h ? (m ? `${h}h${String(m).padStart(2, '0')}` : `${h}h`) : `${m}m`
}
export const issueText = (i: ReviewIssue) =>
  i.kind === 'missed' ? i.label : i.kind === 'late' ? `late ${hm(i.minutes ?? 0)}` : `short ${hm(i.minutes ?? 0)}`

// "BIREN SINGH" → "Biren Singh"; mixed case is left alone.
export const tidyName = (s: string) =>
  (s ?? '')
    .trim()
    .split(/\s+/)
    .map((w) =>
      w === w.toUpperCase() || w === w.toLowerCase() ? w.charAt(0).toUpperCase() + w.slice(1).toLowerCase() : w,
    )
    .join(' ')

export function byDay(issues: ReviewIssue[]): { d: string; text: string }[] {
  const m = new Map<string, string[]>()
  for (const i of issues) m.set(i.d, [...(m.get(i.d) ?? []), issueText(i)])
  return [...m.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([d, t]) => ({ d, text: `${format(parseISO(d), 'EEE d')}: ${t.join(', ')}` }))
}

// Longest run of issue days on consecutive dates.
export function longestRun(issues: ReviewIssue[]): number {
  const days = [...new Set(issues.map((i) => i.d))].sort()
  let best = 0
  let run = 0
  let prev: number | null = null
  for (const d of days) {
    const t = Date.parse(d + 'T00:00:00Z')
    run = prev !== null && t - prev === 86400000 ? run + 1 : 1
    best = Math.max(best, run)
    prev = t
  }
  return best
}

export interface Ranked {
  r: ReviewRow
  days: number
  run: number
  c: Record<IssueKind, number>
}

export function summarise(staff: ReviewRow[]) {
  const punched = staff.filter((r) => r.counts.punched > 0)
  const none = staff.filter((r) => r.counts.punched === 0)
  const withIssues = punched.filter((r) => r.issues.length)
  const clean = punched.filter((r) => !r.issues.length)
  const count = (k: IssueKind) => punched.reduce((a, r) => a + r.issues.filter((i) => i.kind === k).length, 0)
  const ranked: Ranked[] = withIssues
    .map((r) => {
      const c = { missed: 0, late: 0, short: 0 }
      r.issues.forEach((i) => c[i.kind]++)
      return { r, days: new Set(r.issues.map((i) => i.d)).size, run: longestRun(r.issues), c }
    })
    .sort((a, b) => b.days - a.days || b.r.issues.length - a.r.issues.length || a.r.full_name.localeCompare(b.r.full_name))
  return {
    punched,
    none,
    clean,
    ranked,
    totals: { missed: count('missed'), late: count('late'), short: count('short') },
    lateCuts: punched.filter((r) => r.month_lates >= 3).sort((a, b) => b.month_lates - a.month_lates),
  }
}

export const daysLabel = (k: ReviewRow['counts']) =>
  [`${k.P}P`, k.HD && `${k.HD}HD`, k.A && `${k.A}A`, k.WO && `${k.WO}WO`, k.L && `${k.L}L`].filter(Boolean).join(' ')

export const periodLabel = (from: string, to: string) => {
  const a = parseISO(from)
  const b = parseISO(to)
  return format(a, 'MMM yyyy') === format(b, 'MMM yyyy')
    ? `${format(a, 'd')}–${format(b, 'd MMM yyyy')}`
    : `${format(a, 'd MMM')}–${format(b, 'd MMM yyyy')}`
}

// ---------- PDF (same layout as the Monday HR PDF) ----------
export async function downloadReviewPdf(rev: Review, staff: ReviewRow[], scope: string) {
  const { jsPDF } = await import('jspdf')
  const doc = new jsPDF({ unit: 'pt', format: 'a4' })
  const W = 595.28
  const H = 841.89
  const M = 36
  const s = summarise(staff)
  const monthName = format(parseISO(rev.month), 'MMM')
  const title = periodLabel(rev.from, rev.to)
  let page = 1
  let y = 0
  const INK: [number, number, number] = [20, 33, 28]
  const SUB: [number, number, number] = [107, 122, 115]
  const RED: [number, number, number] = [181, 35, 23]
  const AMBER: [number, number, number] = [181, 84, 10]
  const GREEN: [number, number, number] = [20, 128, 61]
  // jsPDF's standard fonts are WinAnsi: drop anything else.
  const safe = (t: string) => (t ?? '').replace(/[^\x20-\x7E\u00A0-\u00FF\u2013\u2014\u2018\u2019\u201C\u201D\u2022\u00B7]/g, '')

  const footer = () => {
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(7.5)
    doc.setTextColor(...SUB)
    doc.text(safe(`Flax HR · attendance review · ${scope} · generated ${format(new Date(), 'd MMM yyyy, HH:mm')}`), M, H - 20)
    doc.text(`Page ${page}`, W - M, H - 20, { align: 'right' })
  }
  const newPage = () => {
    footer()
    doc.addPage()
    page++
    y = M
  }
  const need = (h: number) => {
    if (y + h > H - M - 10) newPage()
  }
  const section = (t: string, note?: string) => {
    need(40)
    y += 18
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(9)
    doc.setTextColor(...SUB)
    doc.text(t.toUpperCase(), M, y)
    if (note) {
      const w = doc.getTextWidth(t.toUpperCase())
      doc.setFont('helvetica', 'normal')
      doc.setFontSize(8)
      doc.text(safe(note), M + w + 8, y)
    }
    y += 6
    doc.setDrawColor(225, 231, 227)
    doc.line(M, y, W - M, y)
    y += 2
  }
  type Col = { h: string; w: number; r?: boolean }
  const table = (cols: Col[], rows: { cells: string[]; colors?: ([number, number, number] | undefined)[] }[]) => {
    const head = () => {
      need(18)
      y += 12
      doc.setFont('helvetica', 'bold')
      doc.setFontSize(7.5)
      doc.setTextColor(...SUB)
      let x = M
      for (const c of cols) {
        doc.text(c.h, c.r ? x + c.w - 3 : x + 3, y, { align: c.r ? 'right' : 'left' })
        x += c.w
      }
      y += 5
      doc.line(M, y, W - M, y)
    }
    head()
    rows.forEach((row, ri) => {
      doc.setFontSize(8)
      const lines = row.cells.map((c, i) => doc.splitTextToSize(safe(c), cols[i].w - 6) as string[])
      const h = Math.max(...lines.map((l) => l.length)) * 10.5 + 5
      if (y + h > H - M - 10) {
        newPage()
        head()
      }
      if (ri % 2) {
        doc.setFillColor(247, 250, 248)
        doc.rect(M, y, W - 2 * M, h, 'F')
      }
      let x = M
      lines.forEach((ls, i) => {
        const c = cols[i]
        doc.setFont('helvetica', i === 0 || (cols[0].h === '#' && i === 1) ? 'bold' : 'normal')
        doc.setTextColor(...(row.colors?.[i] ?? INK))
        ls.forEach((l, li) => doc.text(l, c.r ? x + c.w - 3 : x + 3, y + 9 + li * 10.5, { align: c.r ? 'right' : 'left' }))
        x += c.w
      })
      y += h
    })
  }

  // Header band + tiles
  doc.setFillColor(20, 33, 28)
  doc.rect(0, 0, W, 92, 'F')
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(9)
  doc.setTextColor(135, 239, 172)
  doc.text(safe(`FLAX HR · ATTENDANCE REVIEW · ${scope.toUpperCase()}`), M, 38)
  doc.setFontSize(24)
  doc.setTextColor(255, 255, 255)
  doc.text(safe(title), M, 68)
  y = 108
  const tiles: [string, string, [number, number, number]][] = [
    [String(s.punched.length), 'staff punched', INK],
    [String(s.clean.length), 'clean', GREEN],
    [String(s.ranked.length), 'with issues', s.ranked.length ? RED : INK],
    [String(s.totals.missed), 'missed punches', s.totals.missed ? RED : INK],
    [String(s.totals.late), 'lates', s.totals.late ? AMBER : INK],
    [String(s.totals.short), 'short days', s.totals.short ? AMBER : INK],
  ]
  const tw = (W - 2 * M - 40) / 6
  tiles.forEach(([v, l, c], i) => {
    const x = M + i * (tw + 8)
    doc.setFillColor(247, 250, 248)
    doc.setDrawColor(225, 231, 227)
    doc.rect(x, y, tw, 50, 'FD')
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(18)
    doc.setTextColor(...c)
    doc.text(v, x + 8, y + 26)
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(7.5)
    doc.setTextColor(...SUB)
    doc.text(l, x + 8, y + 41)
  })
  y += 64
  doc.setFontSize(7.5)
  const rules = doc.splitTextToSize(
    safe(
      'Rules: a missed punch makes the day a half day unless regularised · late = more than 15 min after shift start; every 3rd late in a month cuts half a day · short = 15+ min under 9 hours, cut at the hourly rate.',
    ),
    W - 2 * M,
  ) as string[]
  rules.forEach((l) => {
    doc.text(l, M, y)
    y += 10
  })

  section('Staff with issues', `${s.ranked.length} people, most irregular first`)
  table(
    [
      { h: '#', w: 18, r: true },
      { h: 'Name', w: 92 },
      { h: 'Outlet', w: 66 },
      { h: 'Days', w: 44 },
      { h: 'Hours', w: 38, r: true },
      { h: 'Miss', w: 26, r: true },
      { h: 'Late', w: 26, r: true },
      { h: 'Short', w: 28, r: true },
      { h: `${monthName} lates`, w: 38, r: true },
      { h: 'What happened', w: W - 2 * M - 376 },
    ],
    s.ranked.map(({ r, c }, i) => ({
      cells: [
        String(i + 1),
        tidyName(r.full_name),
        r.outlet ?? '',
        daysLabel(r.counts),
        hm(r.counts.worked),
        c.missed ? String(c.missed) : '',
        c.late ? String(c.late) : '',
        c.short ? String(c.short) : '',
        String(r.month_lates),
        byDay(r.issues)
          .map((x) => x.text)
          .join(' · '),
      ],
      colors: [undefined, undefined, SUB, undefined, undefined, RED, AMBER, AMBER, r.month_lates >= 3 ? RED : undefined],
    })),
  )

  if (s.lateCuts.length) {
    section(`Late cuts in ${format(parseISO(rev.month), 'MMMM')}`, 'every 3rd late cuts half a day')
    table(
      [
        { h: 'Name', w: 150 },
        { h: 'Outlet', w: 120 },
        { h: 'Lates', w: 50, r: true },
        { h: 'Days cut', w: 60, r: true },
        { h: 'Next cut at', w: W - 2 * M - 380, r: true },
      ],
      s.lateCuts.map((r) => ({
        cells: [
          tidyName(r.full_name),
          r.outlet ?? '',
          String(r.month_lates),
          String(Math.floor(r.month_lates / 3) * 0.5),
          `late no. ${Math.ceil((r.month_lates + 1) / 3) * 3}`,
        ],
        colors: [undefined, SUB, RED],
      })),
    )
  }

  section('No punches in this period', `${s.none.length} people: left, long leave, or not punching? Check and mark exits.`)
  if (s.none.length)
    table(
      [
        { h: 'Name', w: 200 },
        { h: 'Outlet', w: 160 },
        { h: 'Days', w: W - 2 * M - 360 },
      ],
      [...s.none]
        .sort((a, b) => (a.outlet ?? '').localeCompare(b.outlet ?? '') || a.full_name.localeCompare(b.full_name))
        .map((r) => ({ cells: [tidyName(r.full_name), r.outlet ?? '', daysLabel(r.counts)], colors: [undefined, SUB] })),
    )

  section('Clean', `${s.clean.length} people, no issues`)
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(8.5)
  doc.setTextColor(...INK)
  const names = doc.splitTextToSize(
    safe(
      s.clean
        .map((r) => tidyName(r.full_name))
        .sort()
        .join(', '),
    ),
    W - 2 * M,
  ) as string[]
  names.forEach((l) => {
    need(12)
    y += 11
    doc.text(l, M, y)
  })
  footer()
  doc.save(`attendance-review-${rev.from}-to-${rev.to}.pdf`)
}
