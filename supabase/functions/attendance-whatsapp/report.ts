// Weekly attendance review PDF for HR (A4 portrait, pdf-lib standard fonts:
// keep text to WinAnsi characters, no emoji).
import { PDFDocument, PDFFont, PDFPage, rgb, StandardFonts } from 'npm:pdf-lib@1.17.1'

export type RIssue = { d: string; kind: 'missed' | 'late' | 'short'; label: string; minutes: number | null }
export type RRow = {
  full_name: string
  outlet: string | null
  counts: { punched: number; P: number; HD: number; A: number; WO: number; L: number; worked: number }
  issues: RIssue[]
  month_lates: number
}
export type RStreak = { on: string; full_name: string; outlet: string; len: number }

const INK = rgb(0.08, 0.13, 0.11)
const SUB = rgb(0.42, 0.48, 0.45)
const LINE = rgb(0.88, 0.91, 0.89)
const HEAD = rgb(0.08, 0.13, 0.11)
const RED = rgb(0.71, 0.14, 0.09)
const AMBER = rgb(0.71, 0.33, 0.04)
const GREEN = rgb(0.08, 0.5, 0.24)
const ZEBRA = rgb(0.97, 0.98, 0.97)

const W = 595.28
const H = 841.89
const M = 36

const dt = (iso: string) => new Date(iso + 'T00:00:00Z')
const dow = (iso: string) => new Intl.DateTimeFormat('en-IN', { weekday: 'short', timeZone: 'UTC' }).format(dt(iso))
const dnum = (iso: string) => String(dt(iso).getUTCDate())
const mon = (iso: string) => new Intl.DateTimeFormat('en-IN', { month: 'short', timeZone: 'UTC' }).format(dt(iso))
const monthLong = (iso: string) =>
  new Intl.DateTimeFormat('en-IN', { month: 'long', timeZone: 'UTC' }).format(dt(iso))
export const rangeOf = (a: string, b: string) =>
  mon(a) === mon(b) ? `${dnum(a)}–${dnum(b)} ${mon(b)} ${dt(b).getUTCFullYear()}` : `${dnum(a)} ${mon(a)}–${dnum(b)} ${mon(b)} ${dt(b).getUTCFullYear()}`
const hm = (min: number) => {
  const h = Math.floor(min / 60)
  const m = Math.round(min % 60)
  return h ? (m ? `${h}h${String(m).padStart(2, '0')}` : `${h}h`) : `${m}m`
}
const word = (w: string) =>
  w === w.toUpperCase() || w === w.toLowerCase() ? w.charAt(0).toUpperCase() + w.slice(1).toLowerCase() : w
const tidy = (s: string) => (s ?? '').trim().split(/\s+/).map(word).join(' ')
// Strip anything outside WinAnsi so the standard fonts never throw.
const safe = (s: string) => (s ?? '').replace(/[^\x20-\x7E\u00A0-\u00FF\u2013\u2014\u2018\u2019\u201C\u201D\u2022\u00B7]/g, '')
const issueText = (i: RIssue) =>
  i.kind === 'missed' ? i.label : i.kind === 'late' ? `late ${hm(i.minutes ?? 0)}` : `short ${hm(i.minutes ?? 0)}`

class Doc {
  page!: PDFPage
  y = 0
  pageNo = 0
  constructor(
    public pdf: PDFDocument,
    public f: PDFFont,
    public b: PDFFont,
    public footer: string,
  ) {
    this.newPage()
  }
  newPage() {
    this.page = this.pdf.addPage([W, H])
    this.pageNo++
    this.y = H - M
    this.page.drawText(safe(this.footer), { x: M, y: 20, size: 7.5, font: this.f, color: SUB })
    const p = `Page ${this.pageNo}`
    this.page.drawText(p, { x: W - M - this.f.widthOfTextAtSize(p, 7.5), y: 20, size: 7.5, font: this.f, color: SUB })
  }
  need(h: number) {
    if (this.y - h < M + 10) this.newPage()
  }
  text(s: string, x: number, size: number, opts: { bold?: boolean; color?: ReturnType<typeof rgb> } = {}) {
    this.page.drawText(safe(s), { x, y: this.y, size, font: opts.bold ? this.b : this.f, color: opts.color ?? INK })
  }
  wrap(s: string, width: number, size: number, bold = false): string[] {
    const font = bold ? this.b : this.f
    const out: string[] = []
    let line = ''
    for (const w of safe(s).split(' ')) {
      const t = line ? line + ' ' + w : w
      if (font.widthOfTextAtSize(t, size) > width && line) {
        out.push(line)
        line = w
      } else line = t
    }
    if (line) out.push(line)
    return out.length ? out : ['']
  }
  section(title: string, note?: string) {
    this.need(40)
    this.y -= 18
    this.text(title.toUpperCase(), M, 9, { bold: true, color: SUB })
    if (note) {
      const nx = M + this.b.widthOfTextAtSize(title.toUpperCase(), 9) + 8
      this.text(note, nx, 8, { color: SUB })
    }
    this.y -= 6
    this.page.drawLine({ start: { x: M, y: this.y }, end: { x: W - M, y: this.y }, thickness: 0.6, color: LINE })
    this.y -= 4
  }
}

type Col = { h: string; w: number; align?: 'r' | 'l' }

function table(d: Doc, cols: Col[], rows: { cells: string[]; colors?: (ReturnType<typeof rgb> | undefined)[] }[], size = 8) {
  const head = () => {
    d.need(18)
    d.y -= 12
    let x = M
    for (const c of cols) {
      const tw = d.b.widthOfTextAtSize(c.h, 7.5)
      d.text(c.h, c.align === 'r' ? x + c.w - tw - 3 : x + 3, 7.5, { bold: true, color: SUB })
      x += c.w
    }
    d.y -= 5
    d.page.drawLine({ start: { x: M, y: d.y }, end: { x: W - M, y: d.y }, thickness: 0.6, color: LINE })
  }
  head()
  rows.forEach((r, ri) => {
    const lines = r.cells.map((c, i) => d.wrap(c, cols[i].w - 6, size))
    const n = Math.max(...lines.map((l) => l.length))
    const h = n * (size + 2.5) + 5
    if (d.y - h < M + 10) {
      d.newPage()
      head()
    }
    if (ri % 2 === 1)
      d.page.drawRectangle({ x: M, y: d.y - h, width: W - 2 * M, height: h, color: ZEBRA })
    let x = M
    lines.forEach((ls, i) => {
      const c = cols[i]
      ls.forEach((l, li) => {
        const tw = d.f.widthOfTextAtSize(l, size)
        d.page.drawText(l, {
          x: c.align === 'r' ? x + c.w - tw - 3 : x + 3,
          y: d.y - 9 - li * (size + 2.5),
          size,
          font: i === 0 ? d.b : d.f,
          color: r.colors?.[i] ?? INK,
        })
      })
      x += c.w
    })
    d.y -= h
  })
}

export async function buildReport(opts: {
  from: string
  to: string
  month: string
  staff: RRow[]
  streaks: RStreak[]
  generated: string
}): Promise<Uint8Array> {
  const { from, to, month, staff, streaks } = opts
  const pdf = await PDFDocument.create()
  pdf.setTitle(`Attendance review ${rangeOf(from, to)}`)
  pdf.setAuthor('Flax HR')
  const f = await pdf.embedFont(StandardFonts.Helvetica)
  const b = await pdf.embedFont(StandardFonts.HelveticaBold)
  const d = new Doc(pdf, f, b, `Flax HR · weekly attendance review · generated ${opts.generated} · hr.flaxfoods.in/admin/attendance`)

  const punched = staff.filter((r) => r.counts.punched > 0)
  const none = staff.filter((r) => r.counts.punched === 0)
  const withIssues = punched.filter((r) => r.issues.length)
  const clean = punched.filter((r) => !r.issues.length)
  const n = (k: string) => punched.reduce((a, r) => a + r.issues.filter((i) => i.kind === k).length, 0)
  const cutRisk = punched.filter((r) => r.month_lates >= 3)

  // Header band
  d.page.drawRectangle({ x: 0, y: H - 92, width: W, height: 92, color: HEAD })
  d.page.drawText('FLAX HR · WEEKLY ATTENDANCE REVIEW', { x: M, y: H - 38, size: 9, font: b, color: rgb(0.53, 0.94, 0.67) })
  d.page.drawText(safe(rangeOf(from, to)), { x: M, y: H - 66, size: 24, font: b, color: rgb(1, 1, 1) })
  d.y = H - 92 - 16

  // KPI tiles
  const tiles: [string, string, ReturnType<typeof rgb>][] = [
    [String(punched.length), 'staff punched', INK],
    [String(clean.length), 'clean weeks', GREEN],
    [String(withIssues.length), 'with issues', withIssues.length ? RED : INK],
    [String(n('missed')), 'missed punches', n('missed') ? RED : INK],
    [String(n('late')), 'lates', n('late') ? AMBER : INK],
    [String(n('short')), 'short days', n('short') ? AMBER : INK],
  ]
  const tw = (W - 2 * M - 5 * 8) / 6
  tiles.forEach(([v, l, c], i) => {
    const x = M + i * (tw + 8)
    d.page.drawRectangle({ x, y: d.y - 50, width: tw, height: 50, color: ZEBRA, borderColor: LINE, borderWidth: 0.6 })
    d.page.drawText(v, { x: x + 8, y: d.y - 28, size: 18, font: b, color: c })
    d.page.drawText(l, { x: x + 8, y: d.y - 42, size: 7.5, font: f, color: SUB })
  })
  d.y -= 62

  for (const l of d.wrap(
    `Rules: a missed punch makes the day a half day unless regularised · late = more than 15 min after shift start; every 3rd late in a month cuts half a day · short = 15+ min under 9 hours, cut at the hourly rate.`,
    W - 2 * M,
    7.5,
  )) {
    d.text(l, M, 7.5, { color: SUB })
    d.y -= 10
  }

  // Needs attention
  const ranked = withIssues
    .map((r) => {
      const c = { missed: 0, late: 0, short: 0 } as Record<string, number>
      r.issues.forEach((i) => c[i.kind]++)
      return { r, days: new Set(r.issues.map((i) => i.d)).size, c }
    })
    .sort((a, b) => b.days - a.days || b.r.issues.length - a.r.issues.length || a.r.full_name.localeCompare(b.r.full_name))

  d.section('Staff with issues', `${ranked.length} people, most irregular first`)
  const byDay = (is: RIssue[]) => {
    const m = new Map<string, string[]>()
    is.forEach((i) => m.set(i.d, [...(m.get(i.d) ?? []), issueText(i)]))
    return [...m.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([dd, t]) => `${dow(dd)} ${dnum(dd)}: ${t.join(', ')}`)
  }
  table(
    d,
    [
      { h: '#', w: 18, align: 'r' },
      { h: 'Name', w: 92 },
      { h: 'Outlet', w: 66 },
      { h: 'Days', w: 40 },
      { h: 'Hours', w: 34, align: 'r' },
      { h: 'Miss', w: 26, align: 'r' },
      { h: 'Late', w: 26, align: 'r' },
      { h: 'Short', w: 28, align: 'r' },
      { h: `${mon(month)} lates`, w: 36, align: 'r' },
      { h: 'What happened', w: W - 2 * M - 366 },
    ],
    ranked.map(({ r, c }, i) => {
      const k = r.counts
      const days = [`${k.P}P`, k.HD && `${k.HD}HD`, k.A && `${k.A}A`, k.WO && `${k.WO}WO`, k.L && `${k.L}L`].filter(Boolean).join(' ')
      return {
        cells: [
          String(i + 1),
          tidy(r.full_name),
          r.outlet ?? '',
          days,
          hm(k.worked),
          c.missed ? String(c.missed) : '',
          c.late ? String(c.late) : '',
          c.short ? String(c.short) : '',
          String(r.month_lates),
          byDay(r.issues).join(' · '),
        ],
        colors: [undefined, undefined, SUB, undefined, undefined, RED, AMBER, AMBER, r.month_lates >= 3 ? RED : undefined],
      }
    }),
  )

  // Late cuts this month
  if (cutRisk.length) {
    d.section(`Late cuts in ${monthLong(month)} so far`, 'every 3rd late cuts half a day')
    table(
      d,
      [
        { h: 'Name', w: 150 },
        { h: 'Outlet', w: 120 },
        { h: 'Lates', w: 50, align: 'r' },
        { h: 'Days cut', w: 60, align: 'r' },
        { h: 'Next cut at', w: W - 2 * M - 380, align: 'r' },
      ],
      cutRisk
        .sort((a, b) => b.month_lates - a.month_lates)
        .map((r) => ({
          cells: [
            tidy(r.full_name),
            r.outlet ?? '',
            String(r.month_lates),
            String(Math.floor(r.month_lates / 3) * 0.5),
            `late no. ${Math.ceil((r.month_lates + 1) / 3) * 3}`,
          ],
          colors: [undefined, SUB, RED],
        })),
    )
  }

  // 3-day alerts sent this week
  d.section('3-days-in-a-row alerts this week', streaks.length ? `${streaks.length} alerts` : 'none')
  if (streaks.length) {
    table(
      d,
      [
        { h: 'Day', w: 70 },
        { h: 'Name', w: 160 },
        { h: 'Outlet', w: 140 },
        { h: 'Days in a row', w: W - 2 * M - 370, align: 'r' },
      ],
      streaks.map((s) => ({ cells: [`${dow(s.on)} ${dnum(s.on)} ${mon(s.on)}`, tidy(s.full_name), s.outlet, String(s.len)] })),
    )
  }

  // No punches
  d.section('No punches all week', `${none.length} people: left, long leave, or not punching? Check and mark exits.`)
  if (none.length) {
    table(
      d,
      [
        { h: 'Name', w: 200 },
        { h: 'Outlet', w: 160 },
        { h: 'Week', w: W - 2 * M - 360 },
      ],
      none
        .sort((a, b) => (a.outlet ?? '').localeCompare(b.outlet ?? '') || a.full_name.localeCompare(b.full_name))
        .map((r) => {
          const k = r.counts
          return {
            cells: [tidy(r.full_name), r.outlet ?? '', [k.A && `${k.A} absent`, k.WO && `${k.WO} week off`, k.L && `${k.L} leave`].filter(Boolean).join(', ')],
            colors: [undefined, SUB],
          }
        }),
    )
  }

  // Clean
  d.section('Clean week', `${clean.length} people, no issues`)
  const names = clean.map((r) => tidy(r.full_name)).sort().join(', ')
  for (const l of d.wrap(names, W - 2 * M, 8.5)) {
    d.need(12)
    d.y -= 11
    d.text(l, M, 8.5)
  }

  return await pdf.save()
}
