import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { addDays, format } from 'date-fns'
import { formatInTimeZone } from 'date-fns-tz'
import { supabase } from '@/lib/supabase'
import { PageHeader } from '@/components/layout/AppShell'
import { Card, CardContent, CardDescription, CardTitle } from '@/components/ui/Card'
import { Input } from '@/components/ui/Input'
import { Button } from '@/components/ui/Button'
import {
  REG_CATEGORY_LABEL,
  regWhen,
  useCreateRegularisation,
  useMyRegularisations,
  type RegCategory,
  type Regularisation,
} from '@/lib/regularisations'

const HINT: Record<RegCategory, string> = {
  missed_punch: 'Forgot to punch in or out? Add only the punch you missed, at the time you actually came in or left.',
  week_off: 'Your weekly off. One a week (Monday to Sunday), up to 4 a month. Paid once approved.',
  sick_leave: 'Off sick for the whole day. Paid leave once approved.',
  casual_leave: 'A personal day off. Unpaid leave once approved.',
}

const PLACEHOLDER: Record<RegCategory, string> = {
  missed_punch: 'Why was the original punch missed?',
  week_off: 'Optional note, e.g. swapped with a colleague',
  sick_leave: 'What happened? e.g. fever',
  casual_leave: 'Why do you need the day off?',
}

export default function RegularisePage() {
  const [category, setCategory] = useState<RegCategory>('missed_punch')
  const [date, setDate] = useState(format(new Date(), 'yyyy-MM-dd'))
  const [inTime, setInTime] = useState('')
  const [outTime, setOutTime] = useState('')
  const [reason, setReason] = useState('')

  const create = useCreateRegularisation()
  const { data: list = [] } = useMyRegularisations()
  const punch = category === 'missed_punch'

  // What's already recorded that day, so only a missing punch can be asked
  // for (the database refuses duplicates too).
  const dayQ = useQuery({
    queryKey: ['my-day-punches', date],
    enabled: punch && !!date,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('my_attendance_month', { p_from: date, p_to: date })
      if (error) throw error
      const pairs = ((data ?? []) as { pairs: [string | null, string | null][] | null }[]).flatMap((r) => r.pairs ?? [])
      return {
        ins: pairs.map((p) => p[0]).filter((x): x is string => !!x),
        outs: pairs.map((p) => p[1]).filter((x): x is string => !!x),
        // A shift with a punch-in and no punch-out, or the other way round.
        openIn: pairs.find((p) => p[0] && !p[1])?.[0] ?? null,
        openOut: pairs.find((p) => p[1] && !p[0])?.[1] ?? null,
      }
    },
  })
  // One punch per shift can be regularised: the other must be a real punch.
  const askedDay = list.some(
    (r) =>
      (r.category ?? 'missed_punch') === 'missed_punch' &&
      (r.status === 'pending' || r.status === 'approved') &&
      formatInTimeZone(r.requested_for, 'Asia/Kolkata', 'yyyy-MM-dd') === date,
  )
  // At most 3 missed-punch requests a month (pending or approved count).
  const MONTHLY_LIMIT = 3
  const shiftMonth = (r: { type: 'in' | 'out'; requested_for: string }) =>
    formatInTimeZone(
      new Date(Date.parse(r.requested_for) - (r.type === 'out' ? 6 * 3600_000 : 0)),
      'Asia/Kolkata',
      'yyyy-MM',
    )
  const usedThisMonth = list.filter(
    (r) =>
      (r.category ?? 'missed_punch') === 'missed_punch' &&
      (r.status === 'pending' || r.status === 'approved') &&
      shiftMonth(r) === date.slice(0, 7),
  ).length
  const limitReached = usedThisMonth >= MONTHLY_LIMIT
  const clock = (iso: string) => formatInTimeZone(iso, 'Asia/Kolkata', 'h:mm a')
  const ins = dayQ.data?.ins ?? []
  const outs = dayQ.data?.outs ?? []
  const hasIn = ins.length > 0
  const hasOut = outs.length > 0
  const openIn = dayQ.data?.openIn ?? null
  const need: 'in' | 'out' | null = askedDay ? null : openIn ? 'out' : dayQ.data?.openOut ? 'in' : null
  const [time, setTime] = [need === 'in' ? inTime : outTime, need === 'in' ? setInTime : setOutTime]

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    try {
      if (!punch) {
        // A day request only needs the date (sent as midday IST so the date
        // can't shift with the phone's time zone).
        if (date > format(new Date(), 'yyyy-MM-dd')) {
          toast.error('That date is in the future. Regularise a day off after it has happened.')
          return
        }
        await create.mutateAsync({
          requested_for: new Date(`${date}T12:00:00+05:30`).toISOString(),
          type: 'in',
          category,
          reason: reason.trim() || REG_CATEGORY_LABEL[category],
        })
        toast.success('Regularisation submitted')
        setReason('')
        return
      }

      if (!need || !time) {
        toast.error('Enter the time of the punch you missed.')
        return
      }
      let day = date
      if (need === 'out') {
        // An out earlier than the recorded in is after midnight (night shift).
        const inClock = formatInTimeZone(openIn!, 'Asia/Kolkata', 'HH:mm')
        if (time < inClock) day = format(addDays(new Date(`${date}T00:00:00`), 1), 'yyyy-MM-dd')
      }
      const at = new Date(`${day}T${time}:00+05:30`)
      if (at.getTime() > Date.now()) {
        toast.error('That time is in the future. Pick the time of the punch you missed.')
        return
      }
      await create.mutateAsync({ requested_for: at.toISOString(), type: need, category, reason: reason.trim() })
      toast.success('Regularisation submitted')
      setReason('')
      setInTime('')
      setOutTime('')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Submit failed')
    }
  }

  return (
    <>
      <PageHeader
        title="Regularise"
        description="Fix a missed punch, or record a week off, sick leave or casual leave"
      />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardContent className="flex flex-col gap-3 p-6">
            <CardTitle>New request</CardTitle>
            <form className="flex flex-col gap-3" onSubmit={submit}>
              <label className="flex flex-col gap-1 text-sm">
                Category
                <select
                  className="h-10 rounded-lg border border-border bg-surface px-3 text-sm"
                  value={category}
                  onChange={(e) => setCategory(e.target.value as RegCategory)}
                >
                  {(Object.keys(REG_CATEGORY_LABEL) as RegCategory[]).map((c) => (
                    <option key={c} value={c}>
                      {REG_CATEGORY_LABEL[c]}
                    </option>
                  ))}
                </select>
                <span className="text-xs text-muted-foreground">{HINT[category]}</span>
              </label>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="flex flex-col gap-1 text-sm">
                  Date
                  <Input
                    type="date"
                    value={date}
                    max={format(new Date(), 'yyyy-MM-dd')}
                    onChange={(e) => setDate(e.target.value)}
                    required
                  />
                </label>
              </div>
              {punch ? (
                <>
                  <div className="rounded-lg bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
                    {dayQ.isLoading
                      ? 'Checking your punches for that day…'
                      : hasIn || hasOut
                        ? `Already recorded that day: ${[
                            ...(dayQ.data?.ins ?? []).map((t) => `in ${clock(t)}`),
                            ...(dayQ.data?.outs ?? []).map((t) => `out ${clock(t)}`),
                          ].join(', ')}`
                        : 'No punches recorded that day.'}
                  </div>
                  <p className={`text-xs ${limitReached ? 'text-destructive' : 'text-muted-foreground'}`}>
                    {limitReached
                      ? `You have used all ${MONTHLY_LIMIT} missed-punch requests for this month. Speak to HR.`
                      : `Missed-punch requests this month: ${usedThisMonth} of ${MONTHLY_LIMIT} used.`}
                  </p>
                  {limitReached ? null : need ? (
                    <>
                      <PunchField
                        label={need === 'in' ? 'Punch-in time you missed' : 'Punch-out time you missed'}
                        value={time}
                        onChange={setTime}
                        blocked={null}
                      />
                      <p className="text-xs text-muted-foreground">
                        Only one punch per shift can be regularised: the other must be a real punch from the app.
                      </p>
                    </>
                  ) : dayQ.isLoading ? null : (
                    <p className="text-xs text-muted-foreground">
                      {askedDay
                        ? 'A punch is already requested for this day. Only one punch per shift can be regularised.'
                        : hasIn || hasOut
                          ? 'Both punches are recorded for this day. Nothing to regularise.'
                          : 'No punch that day, so there is no missed punch to fix: a day with no punch is absent. For a day off, pick Week off, Sick leave or Casual leave.'}
                    </p>
                  )}
                </>
              ) : null}
              <label className="flex flex-col gap-1 text-sm">
                {category === 'week_off' ? 'Note (optional)' : 'Reason'}
                <textarea
                  className="min-h-[80px] rounded-lg border border-border bg-surface p-3 text-sm"
                  placeholder={PLACEHOLDER[category]}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  required={category !== 'week_off'}
                />
              </label>
              <Button
                type="submit"
                loading={create.isPending}
                disabled={
                  (category !== 'week_off' && !reason.trim()) ||
                  (punch && (limitReached || !need || !time))
                }
              >
                Submit request
              </Button>
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="flex flex-col gap-3 p-6">
            <CardTitle>My requests</CardTitle>
            {list.length === 0 ? (
              <CardDescription>No requests yet.</CardDescription>
            ) : (
              <ul className="flex flex-col divide-y divide-border">
                {list.map((r) => (
                  <RegItem key={r.id} reg={r} />
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </>
  )
}

function PunchField({
  label,
  value,
  onChange,
  blocked,
}: {
  label: string
  value: string
  onChange: (v: string) => void
  blocked: string | null
}) {
  return (
    <label className="flex flex-col gap-1 text-sm">
      {label}
      {blocked ? (
        <div className="flex h-10 items-center rounded-lg border border-border bg-muted/40 px-3 text-sm text-muted-foreground">
          {blocked}
        </div>
      ) : (
        <Input type="time" value={value} onChange={(e) => onChange(e.target.value)} />
      )}
    </label>
  )
}

function RegItem({ reg }: { reg: Regularisation }) {
  const tz = reg.outlet_timezone ?? 'Asia/Kolkata'
  return (
    <li className="flex items-start justify-between gap-3 py-3 text-sm">
      <div className="flex flex-col gap-0.5">
        <span className="font-medium">{regWhen(reg, tz)}</span>
        <span className="text-xs text-muted-foreground">{reg.reason}</span>
        {reg.decision_note ? (
          <span className="text-xs text-muted-foreground">Note: {reg.decision_note}</span>
        ) : null}
      </div>
      <StatusPill status={reg.status} />
    </li>
  )
}

function StatusPill({ status }: { status: Regularisation['status'] }) {
  const cls =
    status === 'approved'
      ? 'bg-primary/10 text-primary'
      : status === 'rejected'
        ? 'bg-destructive/10 text-destructive'
        : status === 'cancelled'
          ? 'bg-muted text-muted-foreground'
          : 'bg-amber-500/10 text-amber-600'
  return <span className={`rounded-full px-2 py-0.5 text-xs font-medium capitalize ${cls}`}>{status}</span>
}
