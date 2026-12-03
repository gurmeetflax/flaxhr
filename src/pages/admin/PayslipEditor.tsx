import { useState } from 'react'
import { Trash2, X } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import {
  useAddAdjustment,
  useRemoveAdjustment,
  useSetOverride,
  type PayrollLine,
} from '@/lib/payroll'

const inr = (n: number) => `₹${Number(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

// Side panel to edit one person's payslip: named earnings / deductions and
// overrides of payable days or overtime. On a finalised run every change is
// a revision (reason required) and the employee is told; drafts stay hidden
// from staff.
export default function PayslipEditor({ line, onClose }: { line: PayrollLine; onClose: () => void }) {
  const finalised = line.status === 'finalised'
  const add = useAddAdjustment()
  const remove = useRemoveAdjustment()
  const override = useSetOverride()

  const [kind, setKind] = useState<'earning' | 'deduction'>('earning')
  const [label, setLabel] = useState('')
  const [amount, setAmount] = useState('')
  const [note, setNote] = useState('')
  const [reason, setReason] = useState('')

  const calcDays = Number((line.calc as unknown as Record<string, number> | null)?.days_payable_calc ?? line.days_payable)
  const calcOt = Number((line.calc as unknown as Record<string, number> | null)?.ot_minutes_calc ?? line.ot_minutes)
  const [days, setDays] = useState(line.override?.days_payable != null ? String(line.override.days_payable) : '')
  const [otHours, setOtHours] = useState(
    line.override?.ot_minutes != null ? String(Math.round((line.override.ot_minutes / 60) * 100) / 100) : '',
  )
  const [ovReason, setOvReason] = useState(line.override?.reason ?? '')

  const needReason = () => {
    if (finalised && !reason.trim()) {
      toast.error('This payslip is finalised: give a reason for the revision.')
      return true
    }
    return false
  }

  const onAdd = async () => {
    const n = Number(amount)
    if (!label.trim() || !(n > 0)) {
      toast.error('Enter a name and an amount above 0.')
      return
    }
    if (needReason()) return
    try {
      await add.mutateAsync({
        runId: line.run_id,
        employeeId: line.employee_id,
        kind,
        label: label.trim(),
        amount: n,
        note: note.trim() || undefined,
        reason: reason.trim() || undefined,
      })
      setLabel('')
      setAmount('')
      setNote('')
      toast.success(finalised ? 'Payslip revised; the employee was notified' : 'Added')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not add')
    }
  }

  const onRemove = async (id: string) => {
    if (needReason()) return
    try {
      await remove.mutateAsync({ runId: line.run_id, id, reason: reason.trim() || undefined })
      toast.success(finalised ? 'Payslip revised; the employee was notified' : 'Removed')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not remove')
    }
  }

  const onOverride = async (clear = false) => {
    const d = clear || days.trim() === '' ? null : Number(days)
    const o = clear || otHours.trim() === '' ? null : Math.round(Number(otHours) * 60)
    if ((d !== null && !(d >= 0)) || (o !== null && !(o >= 0))) {
      toast.error('Days and overtime hours must be 0 or more.')
      return
    }
    const why = (finalised ? reason : ovReason).trim() || ovReason.trim()
    if (!why) {
      toast.error('Give a reason for the change.')
      return
    }
    try {
      await override.mutateAsync({ runId: line.run_id, employeeId: line.employee_id, daysPayable: d, otMinutes: o, reason: why })
      if (clear) {
        setDays('')
        setOtHours('')
      }
      toast.success(finalised ? 'Payslip revised; the employee was notified' : clear ? 'Back to calculated values' : 'Saved')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not save')
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/40" onClick={onClose}>
      <div
        className="h-full w-full max-w-lg overflow-y-auto bg-background p-5 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-start justify-between gap-2">
          <div>
            <div className="text-lg font-semibold">{line.full_name}</div>
            <div className="text-sm text-muted-foreground">
              {line.employee_code} · {line.period_month?.slice(0, 7)}
              {line.revision_no > 0 ? ` · revised ${line.revision_no}×` : ''}
            </div>
          </div>
          <button type="button" onClick={onClose} className="rounded p-1 hover:bg-muted" aria-label="Close">
            <X className="h-5 w-5" />
          </button>
        </div>

        {finalised ? (
          <div className="mb-4 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
            This payslip is <b>finalised</b>. Any change issues a <b>revised payslip</b>: the old version is kept,
            and the employee is notified.
            <Input
              className="mt-2"
              placeholder="Reason for the revision (required)"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </div>
        ) : (
          <p className="mb-4 text-xs text-muted-foreground">
            Draft: changes are hidden from the employee until the run is finalised, and they stay if you Compute
            again.
          </p>
        )}

        <div className="mb-4 rounded-lg border border-border p-3 text-sm">
          <Row k="Prorated salary" v={inr(line.prorated_gross)} />
          {Number(line.ot_amount) > 0 ? <Row k={`Overtime (${(line.ot_minutes / 60).toFixed(1)} h)`} v={inr(line.ot_amount)} /> : null}
          {Number(line.short_amount) > 0 ? <Row k="Short hours" v={`−${inr(line.short_amount)}`} /> : null}
          <Row k="Deductions (PF, PT, loans…)" v={`−${inr(line.deductions_total)}`} />
          {Number(line.adjustments_earnings) > 0 ? <Row k="Extra earnings" v={`+${inr(line.adjustments_earnings)}`} /> : null}
          {Number(line.adjustments_deductions) > 0 ? <Row k="Extra deductions" v={`−${inr(line.adjustments_deductions)}`} /> : null}
          <div className="mt-1 border-t border-border pt-1">
            <Row k={<b>Net pay</b>} v={<b>{inr(line.net_pay)}</b>} />
          </div>
        </div>

        <h3 className="mb-2 text-sm font-semibold">Earnings & deductions</h3>
        {line.adjustments?.length ? (
          <ul className="mb-3 divide-y divide-border rounded-lg border border-border text-sm">
            {line.adjustments.map((a) => (
              <li key={a.id} className="flex items-center justify-between gap-2 px-3 py-2">
                <div className="min-w-0">
                  <div className="font-medium">{a.label}</div>
                  {a.note ? <div className="truncate text-xs text-muted-foreground">{a.note}</div> : null}
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <span className={a.kind === 'earning' ? 'text-emerald-700' : 'text-destructive'}>
                    {a.kind === 'earning' ? '+' : '−'}
                    {inr(a.amount)}
                  </span>
                  <button
                    type="button"
                    onClick={() => onRemove(a.id)}
                    className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-destructive"
                    aria-label="Remove"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mb-3 text-xs text-muted-foreground">None yet.</p>
        )}
        <div className="mb-6 grid gap-2 rounded-lg border border-border p-3">
          <div className="flex gap-1 rounded-lg border border-border p-1 text-sm">
            {(['earning', 'deduction'] as const).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setKind(k)}
                className={`flex-1 rounded-md px-3 py-1.5 ${kind === k ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted'}`}
              >
                {k === 'earning' ? '+ Earning' : '− Deduction'}
              </button>
            ))}
          </div>
          <Input
            placeholder={kind === 'earning' ? 'e.g. Diwali bonus, Arrears for Oct' : 'e.g. Advance, Damage recovery, TDS'}
            value={label}
            onChange={(e) => setLabel(e.target.value)}
          />
          <div className="flex gap-2">
            <Input type="number" min="0" step="0.01" placeholder="Amount (₹)" value={amount} onChange={(e) => setAmount(e.target.value)} />
            <Input placeholder="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
          <Button size="sm" onClick={onAdd} loading={add.isPending}>
            Add {kind}
          </Button>
        </div>

        <h3 className="mb-2 text-sm font-semibold">Correct a figure</h3>
        <div className="grid gap-2 rounded-lg border border-border p-3 text-sm">
          <label className="flex items-center justify-between gap-2">
            <span>
              Payable days <span className="text-xs text-muted-foreground">(calculated {calcDays})</span>
            </span>
            <Input className="w-28" type="number" min="0" step="0.5" placeholder={String(calcDays)} value={days} onChange={(e) => setDays(e.target.value)} />
          </label>
          <label className="flex items-center justify-between gap-2">
            <span>
              Overtime hours <span className="text-xs text-muted-foreground">(calculated {(calcOt / 60).toFixed(2)})</span>
            </span>
            <Input className="w-28" type="number" min="0" step="0.25" placeholder={(calcOt / 60).toFixed(2)} value={otHours} onChange={(e) => setOtHours(e.target.value)} />
          </label>
          {!finalised ? (
            <Input placeholder="Reason (required), e.g. approved by founder" value={ovReason} onChange={(e) => setOvReason(e.target.value)} />
          ) : null}
          <div className="flex gap-2">
            <Button size="sm" onClick={() => onOverride(false)} loading={override.isPending}>
              Save
            </Button>
            {line.override ? (
              <Button size="sm" variant="ghost" onClick={() => onOverride(true)}>
                Use calculated values
              </Button>
            ) : null}
          </div>
          {line.override ? (
            <p className="text-xs text-muted-foreground">Currently overridden: {line.override.reason}</p>
          ) : null}
        </div>
      </div>
    </div>
  )
}

function Row({ k, v }: { k: React.ReactNode; v: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between py-0.5">
      <span className="text-muted-foreground">{k}</span>
      <span className="font-mono">{v}</span>
    </div>
  )
}
