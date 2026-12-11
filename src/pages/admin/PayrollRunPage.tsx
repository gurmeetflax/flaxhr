import { useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Calculator, CheckCircle2, Eye, FileText, Pencil, RotateCcw } from 'lucide-react'
import { toast } from 'sonner'
import { PageHeader } from '@/components/layout/AppShell'
import { Card, CardContent, CardDescription, CardTitle } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import {
  useComputePayrollRun,
  useFinalisePayrollRun,
  usePayrollLines,
  usePayrollRun,
  useReopenPayrollRun,
  type PayrollLine,
} from '@/lib/payroll'
import PayslipEditor from './PayslipEditor'

export default function PayrollRunPage() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const { data: run } = usePayrollRun(id)
  const { data: lines = [], isLoading } = usePayrollLines(id)
  const compute = useComputePayrollRun()
  const finalise = useFinalisePayrollRun()
  const reopen = useReopenPayrollRun()
  const [editing, setEditing] = useState<PayrollLine | null>(null)

  if (!id) return null

  const isDraft = run?.status === 'draft'
  const isEmpty = !isLoading && lines.length === 0

  async function onReopen() {
    if (!confirm('Reopen this run as a draft?')) return
    try {
      await reopen.mutateAsync(id!)
      toast.success('Reopened as draft')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Reopen failed')
    }
  }

  async function onCompute() {
    try {
      await compute.mutateAsync(id!)
      toast.success('Recomputed')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Compute failed')
    }
  }

  async function onFinalise() {
    if (!confirm('Finalise this run? Deductions will decrement and employees will be notified.')) return
    try {
      await finalise.mutateAsync(id!)
      toast.success('Finalised')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Finalise failed')
    }
  }

  const totalGross = lines.reduce((s, l) => s + Number(l.prorated_gross), 0)
  const totalDed = lines.reduce((s, l) => s + Number(l.deductions_total), 0)
  const totalNet = lines.reduce((s, l) => s + Number(l.net_pay), 0)
  const totalOt = lines.reduce((s, l) => s + Number(l.ot_amount ?? 0), 0)
  const totalShort = lines.reduce((s, l) => s + Number(l.short_amount ?? 0), 0)

  return (
    <>
      <PageHeader
        title={`Payroll · ${run?.period_month?.slice(0, 7) ?? ''}`}
        description={`${run?.outlet_name ?? run?.outlet_id ?? ''} · ${run?.status ?? ''}`}
        actions={
          <Button variant="ghost" size="sm" onClick={() => navigate('/admin/payroll')}>
            Back
          </Button>
        }
      />
      <div className="flex flex-col gap-4">
        <Card>
          <CardContent className="flex flex-wrap items-center justify-between gap-3 p-6">
            <div>
              <CardTitle>Totals</CardTitle>
              <CardDescription className="mt-1">
                Gross ₹{totalGross.toFixed(2)} · Overtime ₹{totalOt.toFixed(2)} · Short hours −₹
                {totalShort.toFixed(2)} · Deductions ₹{totalDed.toFixed(2)} · Net ₹{totalNet.toFixed(2)} ·{' '}
                {lines.length} employees
              </CardDescription>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                onClick={() => navigate(`/admin/payroll/runs/${id}/payslips`)}
                disabled={isEmpty}
              >
                <FileText className="h-4 w-4" /> All payslips (PDF)
              </Button>
              {isDraft ? (
                <>
                  <Button variant="outline" onClick={onCompute} loading={compute.isPending}>
                    <Calculator className="h-4 w-4" /> Recompute
                  </Button>
                  <Button
                    onClick={onFinalise}
                    loading={finalise.isPending}
                    disabled={isEmpty}
                    title={isEmpty ? 'Recompute first — this run has no lines.' : undefined}
                  >
                    <CheckCircle2 className="h-4 w-4" /> Finalise
                  </Button>
                </>
              ) : isEmpty ? (
                <Button variant="outline" onClick={onReopen} loading={reopen.isPending}>
                  <RotateCcw className="h-4 w-4" /> Reopen
                </Button>
              ) : null}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-xs uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2.5">Code</th>
                    <th className="px-3 py-2.5">Name</th>
                    <th className="px-3 py-2.5">Gross</th>
                    <th className="px-3 py-2.5" title="Full days / half days worked">
                      Full / Half
                    </th>
                    <th className="px-3 py-2.5" title="Paid week offs earned">
                      Offs
                    </th>
                    <th className="px-3 py-2.5">Leave</th>
                    <th className="px-3 py-2.5" title="Lates over 15 min; every 3 cost half a day">
                      Lates
                    </th>
                    <th className="px-3 py-2.5">Payable</th>
                    <th className="px-3 py-2.5">Prorated</th>
                    <th
                      className="px-3 py-2.5"
                      title="Every minute beyond 10h (9h shift + 1h grace), at salary / days / 9 per hour"
                    >
                      OT
                    </th>
                    <th className="px-3 py-2.5" title="Short of 9h on a full day / 4h 30m on a half day">
                      Short hrs
                    </th>
                    <th className="px-3 py-2.5">Deductions</th>
                    <th className="px-3 py-2.5" title="Bonuses, arrears, advances and other one-off lines">
                      Adj.
                    </th>
                    <th className="px-3 py-2.5">Net</th>
                    <th className="px-3 py-2.5"></th>
                  </tr>
                </thead>
                <tbody>
                  {isLoading ? (
                    <tr>
                      <td colSpan={15} className="px-3 py-6 text-center text-muted-foreground">
                        Loading…
                      </td>
                    </tr>
                  ) : lines.length === 0 ? (
                    <tr>
                      <td colSpan={15} className="px-3 py-6 text-center text-muted-foreground">
                        {isDraft ? 'No lines yet. Click Recompute to populate.' : 'This run has no lines.'}
                      </td>
                    </tr>
                  ) : (
                    lines.map((l) => (
                      <tr key={l.id} className="border-t border-border">
                        <td className="px-3 py-2 font-mono text-xs">{l.employee_code}</td>
                        <td className="px-3 py-2 font-medium">{l.full_name}</td>
                        <td className="px-3 py-2 font-mono">{Number(l.gross).toFixed(0)}</td>
                        <td className="px-3 py-2 font-mono">
                          {l.calc
                            ? `${l.calc.full_days} / ${l.calc.half_days}`
                            : Number(l.days_present).toFixed(1)}
                        </td>
                        <td className="px-3 py-2 font-mono">{l.calc?.week_offs ?? '—'}</td>
                        <td className="px-3 py-2 font-mono">{Number(l.days_paid_leave).toFixed(1)}</td>
                        <td className="px-3 py-2 font-mono">
                          {l.calc ? (l.calc.field_staff ? 'field' : l.calc.lates) : '—'}
                          {l.calc && l.calc.late_cut_days > 0 ? ` (−${l.calc.late_cut_days})` : ''}
                        </td>
                        <td className="px-3 py-2 font-mono">{Number(l.days_payable).toFixed(1)}</td>
                        <td className="px-3 py-2 font-mono">{Number(l.prorated_gross).toFixed(2)}</td>
                        <td className="px-3 py-2 font-mono">
                          {Number(l.ot_amount ?? 0) > 0
                            ? `${Number(l.ot_amount).toFixed(2)} (${(Number(l.ot_minutes) / 60).toFixed(1)}h)`
                            : '—'}
                          {l.calc?.long_shifts ? (
                            <span
                              className="ml-1 text-warning"
                              title={`${l.calc.long_shifts} shift(s) over 14 hours — check before paying OT`}
                            >
                              ⚠
                            </span>
                          ) : null}
                        </td>
                        <td className="px-3 py-2 font-mono text-warning">
                          {Number(l.short_amount ?? 0) > 0
                            ? `−${Number(l.short_amount).toFixed(2)} (${(Number(l.short_minutes) / 60).toFixed(1)}h)`
                            : '—'}
                        </td>
                        <td className="px-3 py-2 font-mono text-warning">
                          {Number(l.deductions_total).toFixed(2)}
                        </td>
                        <td className="px-3 py-2 font-mono">
                          {Number(l.adjustments_earnings) - Number(l.adjustments_deductions) !== 0
                            ? (Number(l.adjustments_earnings) - Number(l.adjustments_deductions) > 0 ? '+' : '') +
                              (Number(l.adjustments_earnings) - Number(l.adjustments_deductions)).toFixed(2)
                            : '—'}
                          {l.override ? (
                            <span className="ml-1 text-warning" title={`Overridden: ${l.override.reason}`}>
                              ✎
                            </span>
                          ) : null}
                        </td>
                        <td className="px-3 py-2 font-mono font-semibold">
                          {Number(l.net_pay).toFixed(2)}
                          {l.revision_no > 0 ? (
                            <span className="ml-1 rounded bg-amber-500/15 px-1 text-[10px] font-medium text-amber-700">
                              Revised
                            </span>
                          ) : null}
                        </td>
                        <td className="whitespace-nowrap px-2 py-2">
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => navigate(`/admin/payroll/runs/${id}/payslips?employee=${l.employee_id}`)}
                            aria-label={`View payslip of ${l.full_name}`}
                            title="View payslip"
                          >
                            <Eye className="h-4 w-4" />
                          </Button>
                          <Button size="sm" variant="ghost" onClick={() => setEditing(l)} aria-label={`Edit ${l.full_name}`}>
                            <Pencil className="h-4 w-4" />
                          </Button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      </div>
      {editing ? (
        <PayslipEditor
          line={lines.find((x) => x.employee_id === editing.employee_id) ?? editing}
          onClose={() => setEditing(null)}
        />
      ) : null}
    </>
  )
}
