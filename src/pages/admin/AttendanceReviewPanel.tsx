import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { endOfMonth, format, parseISO, startOfMonth, startOfWeek, subDays, subMonths, subWeeks } from 'date-fns'
import { ChevronRight, FileText, X } from 'lucide-react'
import { toast } from 'sonner'
import { Card, CardContent } from '@/components/ui/Card'
import { Input } from '@/components/ui/Input'
import { Button } from '@/components/ui/Button'
import MyMonthCard from '@/pages/me/MyMonthCard'
import {
  byDay,
  daysLabel,
  downloadReviewPdf,
  hm,
  loadReview,
  periodLabel,
  summarise,
  tidyName,
  type ReviewRow,
} from '@/lib/attendanceReview'

type Preset = 'this_month' | 'last_month' | 'this_week' | 'last_week' | 'custom'
const PRESETS: [Preset, string][] = [
  ['this_month', 'This month'],
  ['last_month', 'Last month'],
  ['this_week', 'This week'],
  ['last_week', 'Last week'],
  ['custom', 'Custom'],
]
const ymd = (d: Date) => format(d, 'yyyy-MM-dd')

// Days end at yesterday: today is still going, so its punch-outs would look
// missing.
function rangeFor(p: Preset): [string, string] {
  const last = subDays(new Date(), 1)
  switch (p) {
    case 'last_month': {
      const m = subMonths(last, 1)
      return [ymd(startOfMonth(m)), ymd(endOfMonth(m))]
    }
    case 'this_week':
      return [ymd(startOfWeek(last, { weekStartsOn: 1 })), ymd(last)]
    case 'last_week': {
      const w = startOfWeek(subWeeks(last, 1), { weekStartsOn: 1 })
      return [ymd(w), ymd(subDays(startOfWeek(last, { weekStartsOn: 1 }), 1))]
    }
    default:
      return [ymd(startOfMonth(last)), ymd(last)]
  }
}

interface OutletOption {
  id: string
  display_name: string | null
}

// Admin → Attendance → Review: who had punch issues over a period (same
// layout as the Monday HR PDF). Click a person to see their month.
export default function AttendanceReviewPanel({ outlets }: { outlets: OutletOption[] }) {
  const [preset, setPreset] = useState<Preset>('this_month')
  const [custom, setCustom] = useState<[string, string]>(rangeFor('this_month'))
  const [from, to] = preset === 'custom' ? custom : rangeFor(preset)
  const [outletId, setOutletId] = useState('')
  const [search, setSearch] = useState('')
  const [open, setOpen] = useState<ReviewRow | null>(null)
  const [busy, setBusy] = useState(false)

  const q = useQuery({
    queryKey: ['attendance-review', from, to],
    queryFn: () => loadReview(from, to),
    enabled: !!from && !!to && from <= to,
    staleTime: 60_000,
  })

  const staff = useMemo(() => {
    const needle = search.trim().toLowerCase()
    return (q.data?.staff ?? []).filter(
      (r) => (!outletId || r.outlet_id === outletId) && (!needle || r.full_name.toLowerCase().includes(needle)),
    )
  }, [q.data, outletId, search])
  const s = useMemo(() => summarise(staff), [staff])
  const monthShort = q.data ? format(parseISO(q.data.month), 'MMM') : ''
  const scope = outletId ? (outlets.find((o) => o.id === outletId)?.display_name ?? outletId) : 'All outlets'

  const onPdf = async () => {
    if (!q.data) return
    setBusy(true)
    try {
      await downloadReviewPdf(q.data, staff, scope)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Download failed')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col gap-4">
      {/* Period + filters */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap gap-1 rounded-lg border border-border p-1">
          {PRESETS.map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => setPreset(k)}
              className={`rounded-md px-3 py-1.5 text-sm ${
                preset === k ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        {preset === 'custom' ? (
          <>
            <Input
              type="date"
              className="w-40"
              value={custom[0]}
              onChange={(e) => setCustom([e.target.value, custom[1]])}
            />
            <Input
              type="date"
              className="w-40"
              value={custom[1]}
              onChange={(e) => setCustom([custom[0], e.target.value])}
            />
          </>
        ) : null}
        <select
          className="h-10 rounded-lg border border-border bg-surface px-3 text-sm"
          value={outletId}
          onChange={(e) => setOutletId(e.target.value)}
        >
          <option value="">All outlets</option>
          {outlets.map((o) => (
            <option key={o.id} value={o.id}>
              {o.display_name ?? o.id}
            </option>
          ))}
        </select>
        <Input
          placeholder="Search employee"
          className="w-48"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <div className="ml-auto">
          <Button size="sm" variant="outline" onClick={onPdf} loading={busy} disabled={!q.data}>
            <FileText className="h-4 w-4" /> Download PDF
          </Button>
        </div>
      </div>

      {q.isLoading ? (
        <Card>
          <CardContent className="p-6 text-sm text-muted-foreground">Loading…</CardContent>
        </Card>
      ) : q.error ? (
        <Card>
          <CardContent className="p-6 text-sm text-destructive">
            {q.error instanceof Error ? q.error.message : 'Could not load the review.'}
          </CardContent>
        </Card>
      ) : q.data ? (
        <>
          <div>
            <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Attendance review · {scope}
            </div>
            <div className="text-2xl font-bold">{periodLabel(q.data.from, q.data.to)}</div>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
            <Tile value={s.punched.length} label="staff punched" />
            <Tile value={s.clean.length} label="clean" tone="good" />
            <Tile value={s.ranked.length} label="with issues" tone={s.ranked.length ? 'bad' : undefined} />
            <Tile value={s.totals.missed} label="missed punches" tone={s.totals.missed ? 'bad' : undefined} />
            <Tile value={s.totals.late} label="lates" tone={s.totals.late ? 'warn' : undefined} />
            <Tile value={s.totals.short} label="short days" tone={s.totals.short ? 'warn' : undefined} />
          </div>
          <p className="text-xs text-muted-foreground">
            A missed punch makes the day a half day unless regularised · late = more than 15 min after shift
            start; every 3rd late in a month cuts half a day · short = 15+ min under 9 hours, cut at the hourly
            rate. Click a person to see their month.
          </p>

          <Section title="Staff with issues" note={`${s.ranked.length} people, most irregular first`}>
            <div className="overflow-x-auto">
              <table className="min-w-full text-sm">
                <thead className="bg-muted/40 text-left text-xs uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2 text-right">#</th>
                    <th className="px-3 py-2">Name</th>
                    <th className="px-3 py-2">Outlet</th>
                    <th className="px-3 py-2">Days</th>
                    <th className="px-3 py-2 text-right">Hours</th>
                    <th className="px-3 py-2 text-right">Miss</th>
                    <th className="px-3 py-2 text-right">Late</th>
                    <th className="px-3 py-2 text-right">Short</th>
                    <th className="px-3 py-2 text-right">{monthShort} lates</th>
                    <th className="px-3 py-2">What happened</th>
                    <th />
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {s.ranked.map(({ r, c, run }, i) => (
                    <tr key={r.employee_id} className="cursor-pointer align-top hover:bg-muted/30" onClick={() => setOpen(r)}>
                      <td className="px-3 py-2 text-right text-muted-foreground">{i + 1}</td>
                      <td className="px-3 py-2 font-medium">
                        {tidyName(r.full_name)}
                        {run >= 3 ? (
                          <span className="ml-1.5 whitespace-nowrap rounded-full bg-destructive/10 px-1.5 py-0.5 text-[10px] font-semibold text-destructive">
                            {run} days in a row
                          </span>
                        ) : null}
                      </td>
                      <td className="px-3 py-2 text-muted-foreground">{r.outlet ?? '—'}</td>
                      <td className="whitespace-nowrap px-3 py-2">{daysLabel(r.counts)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{hm(r.counts.worked)}</td>
                      <td className="px-3 py-2 text-right font-semibold text-destructive">{c.missed || ''}</td>
                      <td className="px-3 py-2 text-right font-semibold text-amber-600">{c.late || ''}</td>
                      <td className="px-3 py-2 text-right font-semibold text-amber-600">{c.short || ''}</td>
                      <td
                        className={`px-3 py-2 text-right tabular-nums ${r.month_lates >= 3 ? 'font-semibold text-destructive' : ''}`}
                      >
                        {r.month_lates}
                      </td>
                      <td className="max-w-md px-3 py-2 text-xs text-muted-foreground">
                        {byDay(r.issues)
                          .map((x) => x.text)
                          .join(' · ')}
                      </td>
                      <td className="px-2 py-2 text-muted-foreground">
                        <ChevronRight className="h-4 w-4" />
                      </td>
                    </tr>
                  ))}
                  {!s.ranked.length ? (
                    <tr>
                      <td colSpan={11} className="px-3 py-6 text-center text-muted-foreground">
                        No punch issues in this period.
                      </td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>
          </Section>

          {s.lateCuts.length ? (
            <Section
              title={`Late cuts in ${format(parseISO(q.data.month), 'MMMM')}`}
              note="every 3rd late cuts half a day"
            >
              <table className="min-w-full text-sm">
                <thead className="bg-muted/40 text-left text-xs uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2">Name</th>
                    <th className="px-3 py-2">Outlet</th>
                    <th className="px-3 py-2 text-right">Lates</th>
                    <th className="px-3 py-2 text-right">Days cut</th>
                    <th className="px-3 py-2 text-right">Next cut at</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {s.lateCuts.map((r) => (
                    <tr key={r.employee_id} className="cursor-pointer hover:bg-muted/30" onClick={() => setOpen(r)}>
                      <td className="px-3 py-2 font-medium">{tidyName(r.full_name)}</td>
                      <td className="px-3 py-2 text-muted-foreground">{r.outlet ?? '—'}</td>
                      <td className="px-3 py-2 text-right font-semibold text-destructive">{r.month_lates}</td>
                      <td className="px-3 py-2 text-right">{Math.floor(r.month_lates / 3) * 0.5}</td>
                      <td className="px-3 py-2 text-right text-muted-foreground">
                        late no. {Math.ceil((r.month_lates + 1) / 3) * 3}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Section>
          ) : null}

          <Section
            title="No punches in this period"
            note={`${s.none.length} people: left, long leave, or not punching? Check and mark exits.`}
          >
            {s.none.length ? (
              <table className="min-w-full text-sm">
                <tbody className="divide-y divide-border">
                  {[...s.none]
                    .sort((a, b) => (a.outlet ?? '').localeCompare(b.outlet ?? '') || a.full_name.localeCompare(b.full_name))
                    .map((r) => (
                      <tr key={r.employee_id} className="cursor-pointer hover:bg-muted/30" onClick={() => setOpen(r)}>
                        <td className="px-3 py-2 font-medium">{tidyName(r.full_name)}</td>
                        <td className="px-3 py-2 text-muted-foreground">{r.outlet ?? '—'}</td>
                        <td className="px-3 py-2">{daysLabel(r.counts)}</td>
                        <td className="px-3 py-2 text-right">
                          <Link
                            to={`/admin/employees/${r.employee_id}`}
                            onClick={(e) => e.stopPropagation()}
                            className="text-xs text-primary underline"
                          >
                            Open record
                          </Link>
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            ) : (
              <p className="px-3 py-4 text-sm text-muted-foreground">Everyone punched at least once.</p>
            )}
          </Section>

          <Section title="Clean" note={`${s.clean.length} people, no issues`}>
            <div className="flex flex-wrap gap-1.5 p-3">
              {[...s.clean]
                .sort((a, b) => a.full_name.localeCompare(b.full_name))
                .map((r) => (
                  <button
                    key={r.employee_id}
                    type="button"
                    onClick={() => setOpen(r)}
                    className="rounded-full bg-emerald-500/10 px-2.5 py-1 text-xs text-emerald-700 hover:bg-emerald-500/20"
                  >
                    {tidyName(r.full_name)}
                  </button>
                ))}
            </div>
          </Section>
        </>
      ) : null}

      {open && q.data ? <EmployeeMonth row={open} month={q.data.month} onClose={() => setOpen(null)} /> : null}
    </div>
  )
}

function Tile({ value, label, tone }: { value: number; label: string; tone?: 'good' | 'bad' | 'warn' }) {
  const color =
    tone === 'good' ? 'text-emerald-700' : tone === 'bad' ? 'text-destructive' : tone === 'warn' ? 'text-amber-600' : ''
  return (
    <div className="rounded-lg border border-border bg-muted/20 p-3">
      <div className={`text-2xl font-bold tabular-nums ${color}`}>{value}</div>
      <div className="text-xs text-muted-foreground">{label}</div>
    </div>
  )
}

function Section({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <Card>
      <CardContent className="p-0">
        <div className="flex flex-wrap items-baseline gap-2 border-b border-border px-3 py-2.5">
          <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">{title}</span>
          {note ? <span className="text-xs text-muted-foreground">{note}</span> : null}
        </div>
        {children}
      </CardContent>
    </Card>
  )
}

// Side panel: the person's month calendar (hours under each date, tap a day
// for punches), the same view staff see under My attendance.
function EmployeeMonth({ row, month, onClose }: { row: ReviewRow; month: string; onClose: () => void }) {
  const [m, setM] = useState(month.slice(0, 7))
  const shift = (n: number) => setM(format(subMonths(parseISO(m + '-01'), -n), 'yyyy-MM'))
  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/40" onClick={onClose}>
      <div
        className="h-full w-full max-w-2xl overflow-y-auto bg-background p-4 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-start justify-between gap-2">
          <div>
            <div className="text-lg font-semibold">{tidyName(row.full_name)}</div>
            <div className="text-sm text-muted-foreground">{row.outlet ?? '—'}</div>
          </div>
          <button type="button" onClick={onClose} className="rounded-md p-1 hover:bg-muted" aria-label="Close">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="mb-3 flex items-center gap-2">
          <Button size="sm" variant="outline" onClick={() => shift(-1)}>
            ‹ Prev
          </Button>
          <span className="min-w-28 text-center text-sm font-medium">{format(parseISO(m + '-01'), 'MMMM yyyy')}</span>
          <Button size="sm" variant="outline" onClick={() => shift(1)}>
            Next ›
          </Button>
          <Link
            to={`/admin/employees/${row.employee_id}/report?month=${m}`}
            target="_blank"
            className="ml-auto text-sm text-primary underline"
          >
            Full report
          </Link>
        </div>
        <MyMonthCard
          month={m}
          employeeId={row.employee_id}
          outletId={row.outlet_id}
          title={`${tidyName(row.full_name).split(' ')[0]}'s month`}
        />
      </div>
    </div>
  )
}
