import { useState } from 'react'
import { toast } from 'sonner'
import { PageHeader } from '@/components/layout/AppShell'
import { Card, CardContent, CardDescription, CardTitle } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import {
  regWhen,
  useDecideRegularisation,
  useRegularisations,
  type RegStatus,
  type Regularisation,
} from '@/lib/regularisations'

export default function RegularisationsPage() {
  const [status, setStatus] = useState<RegStatus | ''>('pending')
  const { data: list = [], isLoading } = useRegularisations({ status: status || null })
  const decide = useDecideRegularisation()

  const act = async (r: Regularisation, action: 'approved' | 'rejected') => {
    let note: string | undefined
    let override = false
    if (action === 'rejected') {
      note = window.prompt('Rejection note (optional)') ?? undefined
    } else if (r.real_partner === false) {
      // Staff can regularise one punch per shift; this one has no real
      // punch to pair with (both punches asked for, or none recorded).
      const why = window.prompt(
        'No real punch for this shift: approving makes the day from regularised punches only (no overtime). ' +
          'Approve only if you have checked it (e.g. new joiner without the app, GPS error). Reason:',
      )
      if (why === null) return
      if (!why.trim()) {
        toast.error('Give a reason to approve without a real punch.')
        return
      }
      note = why.trim()
      override = true
    }
    try {
      await decide.mutateAsync({ id: r.id, status: action, note, override })
      toast.success(action === 'approved' ? 'Approved' : 'Rejected')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed')
    }
  }

  return (
    <>
      <PageHeader title="Regularisations" description={isLoading ? 'Loading…' : `${list.length} requests`} />
      <div className="mb-4 flex flex-wrap gap-2">
        {(['pending', 'approved', 'rejected', 'cancelled', ''] as const).map((s) => (
          <Button
            key={s || 'all'}
            size="sm"
            variant={status === s ? 'primary' : 'outline'}
            onClick={() => setStatus(s)}
          >
            {s === '' ? 'All' : s}
          </Button>
        ))}
      </div>
      {list.length === 0 ? (
        <Card>
          <CardContent className="p-6">
            <CardTitle>No requests</CardTitle>
            <CardDescription className="mt-1">Nothing to review.</CardDescription>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-3">
          {list.map((r) => {
            const tz = r.outlet_timezone ?? 'Asia/Kolkata'
            return (
              <Card key={r.id}>
                <CardContent className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex flex-col gap-0.5">
                    <span className="font-medium">
                      {r.employee_name} · {r.employee_code}
                    </span>
                    <span className="text-sm text-muted-foreground">
                      {r.outlet_name ? `${r.outlet_name} · ` : ''}
                      {regWhen(r, tz)}
                    </span>
                    <span className="text-sm">{r.reason}</span>
                    {r.status === 'pending' && r.real_partner === false ? (
                      <span className="mt-1 w-fit rounded bg-amber-500/15 px-2 py-0.5 text-xs text-amber-800 dark:text-amber-300">
                        No real punch for this shift: check before approving
                      </span>
                    ) : null}
                  </div>
                  {r.status === 'pending' ? (
                    <div className="flex gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => act(r, 'rejected')}
                        loading={decide.isPending}
                      >
                        Reject
                      </Button>
                      <Button size="sm" onClick={() => act(r, 'approved')} loading={decide.isPending}>
                        Approve
                      </Button>
                    </div>
                  ) : (
                    <span className="text-xs capitalize text-muted-foreground">{r.status}</span>
                  )}
                </CardContent>
              </Card>
            )
          })}
        </div>
      )}
    </>
  )
}
