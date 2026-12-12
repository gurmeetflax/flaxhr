import { useState } from 'react'
import { Printer } from 'lucide-react'
import { PageHeader } from '@/components/layout/AppShell'
import { Card, CardContent } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { useMyPayslips, type MyPayslip } from '@/lib/payroll'
import PayslipDocument from '@/components/PayslipDocument'

export default function PayslipPage() {
  const { data = [], isLoading } = useMyPayslips()
  const [activeId, setActiveId] = useState<string | null>(null)
  const active = data.find((p) => p.id === activeId) ?? data[0] ?? null

  return (
    <>
      <PageHeader title="My payslips" description="Available after each monthly payroll is finalised." />
      <div className="grid gap-4 md:grid-cols-[260px_1fr]">
        <Card>
          <CardContent className="p-0">
            <ul className="divide-y divide-border text-sm">
              {isLoading ? (
                <li className="px-4 py-3 text-muted-foreground">Loading…</li>
              ) : data.length === 0 ? (
                <li className="px-4 py-3 text-muted-foreground">No payslips yet.</li>
              ) : (
                data.map((p) => (
                  <li key={p.id}>
                    <button
                      type="button"
                      onClick={() => setActiveId(p.id)}
                      className={
                        'flex w-full items-center justify-between px-4 py-3 text-left hover:bg-muted/30 ' +
                        ((active?.id ?? null) === p.id ? 'bg-primary/5' : '')
                      }
                    >
                      <span className="font-mono">{p.period_month?.slice(0, 7)}</span>
                      <span className="text-xs font-mono text-muted-foreground">₹{Number(p.net_pay).toFixed(0)}</span>
                    </button>
                  </li>
                ))
              )}
            </ul>
          </CardContent>
        </Card>

        {active ? <Payslip slip={active} /> : null}
      </div>
    </>
  )
}

function Payslip({ slip }: { slip: MyPayslip }) {
  return (
    <Card>
      <CardContent className="flex flex-col gap-3 p-6">
        <div className="flex items-start justify-between gap-3 print:hidden">
          <div>
            <h2 className="text-lg font-semibold">Payslip</h2>
            <p className="text-sm text-muted-foreground">
              {slip.period_month?.slice(0, 7)} · {slip.outlet_name ?? slip.outlet_id}
            </p>
          </div>
          <Button size="sm" variant="outline" onClick={() => window.print()}>
            <Printer className="h-4 w-4" /> Print / PDF
          </Button>
        </div>

        <PayslipDocument slip={slip} />
      </CardContent>
    </Card>
  )
}
