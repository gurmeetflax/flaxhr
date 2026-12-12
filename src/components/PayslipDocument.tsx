import type { MyPayslip } from '@/lib/payroll'

// One payslip, as staff see it (Me > Payslips) and as admin / HR print it
// (Payroll > run > View payslip / All payslips). A draft is marked as such.
export type PayslipData = Omit<MyPayslip, 'finalised_at'> & {
  finalised_at: string | null
  draft?: boolean
}

export default function PayslipDocument({ slip }: { slip: PayslipData }) {
  return (
    <div className="rounded-lg border border-border p-6 print:border-0 print:p-0">
      {slip.draft ? (
        <div className="mb-3 rounded bg-amber-500/15 px-3 py-1.5 text-center text-xs font-semibold uppercase tracking-wide text-amber-800">
          Draft: not finalised, figures may change
        </div>
      ) : null}
      <div className="mb-4 flex items-baseline justify-between border-b border-border pb-3">
        <div>
          <h3 className="text-xl font-bold">Flax HR — Payslip</h3>
          <p className="text-sm text-muted-foreground">
            {slip.period_month?.slice(0, 7)} · {slip.outlet_name ?? ''}
          </p>
        </div>
        <p className="font-mono text-xs text-muted-foreground">{slip.employee_code}</p>
      </div>

      <dl className="mb-4 grid grid-cols-2 gap-y-2 text-sm">
        <dt className="text-muted-foreground">Employee</dt>
        <dd className="text-right font-medium">{slip.full_name}</dd>
        <dt className="text-muted-foreground">Gross (CTC)</dt>
        <dd className="text-right font-mono">₹{Number(slip.gross).toFixed(2)}</dd>
        <dt className="text-muted-foreground">Days in month</dt>
        <dd className="text-right font-mono">{slip.days_in_month}</dd>
        {slip.calc ? (
          <>
            <dt className="text-muted-foreground">Full days / half days</dt>
            <dd className="text-right font-mono">
              {slip.calc.full_days} / {slip.calc.half_days}
            </dd>
            <dt className="text-muted-foreground">Paid week offs</dt>
            <dd className="text-right font-mono">{slip.calc.week_offs}</dd>
            {slip.calc.late_cut_days > 0 ? (
              <>
                <dt className="text-muted-foreground">Late cut ({slip.calc.lates} lates)</dt>
                <dd className="text-right font-mono">−{slip.calc.late_cut_days}</dd>
              </>
            ) : null}
          </>
        ) : (
          <>
            <dt className="text-muted-foreground">Days present</dt>
            <dd className="text-right font-mono">{Number(slip.days_present).toFixed(1)}</dd>
          </>
        )}
        <dt className="text-muted-foreground">Paid leave</dt>
        <dd className="text-right font-mono">{Number(slip.days_paid_leave).toFixed(1)}</dd>
        <dt className="text-muted-foreground">Days payable</dt>
        <dd className="text-right font-mono">{Number(slip.days_payable).toFixed(1)}</dd>
        <dt className="text-muted-foreground">Prorated gross</dt>
        <dd className="text-right font-mono">₹{Number(slip.prorated_gross).toFixed(2)}</dd>
        {Number(slip.ot_amount ?? 0) > 0 ? (
          <>
            <dt className="text-muted-foreground">Overtime ({(Number(slip.ot_minutes) / 60).toFixed(1)} h)</dt>
            <dd className="text-right font-mono">₹{Number(slip.ot_amount).toFixed(2)}</dd>
          </>
        ) : null}
        {Number(slip.short_amount ?? 0) > 0 ? (
          <>
            <dt className="text-muted-foreground">Short hours ({(Number(slip.short_minutes) / 60).toFixed(1)} h)</dt>
            <dd className="text-right font-mono">−₹{Number(slip.short_amount).toFixed(2)}</dd>
          </>
        ) : null}
      </dl>

      {slip.deductions_breakdown.length > 0 ? (
        <div className="mb-4 rounded border border-border p-3">
          <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Deductions</div>
          <ul className="text-sm">
            {slip.deductions_breakdown.map((d, i) => (
              <li key={d.id ?? `${d.kind}-${i}`} className="flex items-center justify-between py-1">
                <span className="capitalize">
                  {d.kind} {d.notes ? `· ${d.notes}` : ''}
                </span>
                <span className="font-mono">₹{Number(d.amount).toFixed(2)}</span>
              </li>
            ))}
          </ul>
          <div className="mt-2 flex items-center justify-between border-t border-border pt-2 text-sm font-medium">
            <span>Total deductions</span>
            <span className="font-mono">₹{Number(slip.deductions_total).toFixed(2)}</span>
          </div>
        </div>
      ) : null}

      {slip.adjustments?.length ? (
        <div className="mb-4 rounded border border-border p-3">
          <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Other earnings & deductions
          </div>
          <ul className="text-sm">
            {slip.adjustments.map((a) => (
              <li key={a.id} className="flex items-center justify-between py-1">
                <span>
                  {a.label}
                  {a.note ? <span className="text-muted-foreground"> · {a.note}</span> : null}
                </span>
                <span className="font-mono">
                  {a.kind === 'earning' ? '+' : '−'}₹{Number(a.amount).toFixed(2)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="flex items-center justify-between rounded bg-primary/10 px-4 py-3 text-base font-bold">
        <span>Net pay</span>
        <span className="font-mono">₹{Number(slip.net_pay).toFixed(2)}</span>
      </div>

      <p className="mt-4 text-xs text-muted-foreground">
        {slip.finalised_at ? `Finalised ${new Date(slip.finalised_at).toLocaleDateString()}.` : 'Not finalised yet.'}
        {slip.revision_no > 0 && slip.revised_at ? ` Revised ${new Date(slip.revised_at).toLocaleDateString()}.` : ''}
      </p>
    </div>
  )
}
