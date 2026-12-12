import { Link, useParams, useSearchParams } from 'react-router-dom'
import { ArrowLeft, Printer } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import PayslipDocument, { type PayslipData } from '@/components/PayslipDocument'
import { usePayrollLines, usePayrollRun, type PayrollLine } from '@/lib/payroll'

// Admin / HR: payslips of one payroll run, ready to print or save as PDF.
// ?employee=<id> shows one person; without it, everyone in the run, one
// payslip per page. Outside the app shell so the PDF is just the payslips.
export default function PayslipsPrintPage() {
  const { id } = useParams<{ id: string }>()
  const [params] = useSearchParams()
  const employeeId = params.get('employee')
  const { data: run } = usePayrollRun(id)
  const { data: lines = [], isLoading } = usePayrollLines(id)

  const shown = employeeId ? lines.filter((l) => l.employee_id === employeeId) : lines
  const toSlip = (l: PayrollLine): PayslipData => ({
    ...l,
    outlet_name: run?.outlet_name ?? null,
    finalised_at: run?.finalised_at ?? null,
    draft: run?.status !== 'finalised',
  })
  const month = run?.period_month?.slice(0, 7) ?? ''
  const title = employeeId
    ? `Payslip ${month} · ${shown[0]?.full_name ?? ''}`
    : `Payslips ${month} · ${run?.outlet_name ?? run?.outlet_id ?? ''}`

  return (
    <div className="min-h-screen bg-background">
      <title>{title}</title>
      <div className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-2 border-b border-border bg-background px-4 py-3 print:hidden">
        <div className="flex items-center gap-2">
          <Link
            to={`/admin/payroll/runs/${id}`}
            className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-sm hover:bg-muted"
          >
            <ArrowLeft className="h-4 w-4" /> Back
          </Link>
          <span className="text-sm font-medium">{title}</span>
          {run && run.status !== 'finalised' ? (
            <span className="rounded bg-amber-500/15 px-2 py-0.5 text-xs text-amber-800">Draft</span>
          ) : null}
        </div>
        <Button size="sm" onClick={() => window.print()} disabled={!shown.length}>
          <Printer className="h-4 w-4" /> Print / PDF
        </Button>
      </div>

      <div className="mx-auto flex max-w-2xl flex-col gap-6 p-4 print:max-w-none print:gap-0 print:p-0">
        {isLoading ? (
          <p className="text-sm text-muted-foreground">Loading…</p>
        ) : shown.length === 0 ? (
          <p className="text-sm text-muted-foreground">No payslips in this run. Compute it first.</p>
        ) : (
          shown.map((l) => (
            <div key={l.id} className="break-inside-avoid print:break-after-page">
              <PayslipDocument slip={toSlip(l)} />
            </div>
          ))
        )}
      </div>
    </div>
  )
}
