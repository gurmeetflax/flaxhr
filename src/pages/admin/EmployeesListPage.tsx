import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Plus, Search, Upload, UserX } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { PageHeader } from '@/components/layout/AppShell'
import { Card, CardContent } from '@/components/ui/Card'
import { Input } from '@/components/ui/Input'
import { Button } from '@/components/ui/Button'
import { cn } from '@/lib/utils'

function kycPillClasses(status: string): string {
  switch (status) {
    case 'verified':  return 'bg-primary/10 text-primary'
    case 'submitted': return 'bg-warning/10 text-warning'
    case 'rejected':  return 'bg-destructive/10 text-destructive'
    default:          return 'bg-muted text-muted-foreground'
  }
}

interface EmployeeRow {
  id: string
  employee_code: string
  full_name: string
  phone: string | null
  personal_email: string | null
  outlet_id: string | null
  outlet_name: string | null
  outlet_city: string | null
  is_active: boolean
  kyc_status: 'pending' | 'submitted' | 'verified' | 'rejected'
}

interface OutletOption {
  id: string
  display_name: string | null
}

export default function EmployeesListPage() {
  const [q, setQ] = useState('')
  const [outletFilter, setOutletFilter] = useState<string>('')
  const [inactiveVisible, setInactiveVisible] = useState(false)
  const [show, setShow] = useState<
    '' | 'unmapped' | 'no_login' | 'never_used' | 'offer_pending' | 'appointment_pending' | 'warned'
  >('')

  const outletsQ = useQuery<OutletOption[]>({
    queryKey: ['outlets-filter'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('flax_outlets')
        .select('id, display_name')
        .eq('active', true)
        .order('display_name')
      if (error) throw error
      return data ?? []
    },
  })

  const employeesQ = useQuery<EmployeeRow[]>({
    queryKey: ['employees-list'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('v_employees')
        .select(
          'id, employee_code, full_name, phone, personal_email, outlet_id, outlet_name, outlet_city, is_active, kyc_status',
        )
        .order('employee_code', { ascending: true })
      if (error) throw error
      return (data as unknown as EmployeeRow[]) ?? []
    },
  })

  // Login + last app punch per active employee, for the app-usage filters.
  const usageQ = useQuery<{ employee_id: string; has_login: boolean; last_punch_at: string | null }[]>({
    queryKey: ['employees-app-usage'],
    enabled: show === 'no_login' || show === 'never_used',
    queryFn: async () => {
      const { data, error } = await supabase.rpc('attendance_app_usage', {})
      if (error) throw error
      return data ?? []
    },
  })
  const usage = useMemo(
    () => new Map((usageQ.data ?? []).map((u) => [u.employee_id, u])),
    [usageQ.data],
  )

  // Latest offer / appointment letter per employee, and warnings on record.
  const lettersQ = useQuery({
    queryKey: ['employees-letters'],
    queryFn: async () => {
      const [req, warn] = await Promise.all([
        supabase
          .from('v_sign_requests')
          .select('employee_id, kind, status, sent_at')
          .in('kind', ['offer_letter', 'appointment_letter'])
          .neq('status', 'cancelled')
          .order('sent_at', { ascending: true }),
        supabase.from('v_warnings').select('employee_id'),
      ])
      if (req.error) throw req.error
      if (warn.error) throw warn.error
      const letters = new Map<string, { offer_letter?: string; appointment_letter?: string }>()
      for (const r of (req.data ?? []) as { employee_id: string; kind: string; status: string }[]) {
        const m = letters.get(r.employee_id) ?? {}
        m[r.kind as 'offer_letter' | 'appointment_letter'] = r.status
        letters.set(r.employee_id, m)
      }
      const warnings = new Map<string, number>()
      for (const w of (warn.data ?? []) as { employee_id: string }[])
        warnings.set(w.employee_id, (warnings.get(w.employee_id) ?? 0) + 1)
      return { letters, warnings }
    },
  })
  const letterOf = (id: string, kind: 'offer_letter' | 'appointment_letter') =>
    lettersQ.data?.letters.get(id)?.[kind]

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase()
    return (employeesQ.data ?? []).filter((e) => {
      if (!inactiveVisible && !e.is_active) return false
      if (outletFilter && e.outlet_id !== outletFilter) return false
      if (show === 'unmapped' && e.outlet_id) return false
      if (show === 'no_login' && usage.get(e.id)?.has_login !== false) return false
      if (show === 'offer_pending' && letterOf(e.id, 'offer_letter') === 'signed') return false
      if (show === 'appointment_pending' && letterOf(e.id, 'appointment_letter') === 'signed') return false
      if (show === 'warned' && !lettersQ.data?.warnings.get(e.id)) return false
      if (show === 'never_used') {
        const u = usage.get(e.id)
        if (!u || u.last_punch_at) return false
      }
      if (!needle) return true
      return (
        e.employee_code.toLowerCase().includes(needle) ||
        e.full_name.toLowerCase().includes(needle) ||
        (e.phone ?? '').toLowerCase().includes(needle) ||
        (e.personal_email ?? '').toLowerCase().includes(needle)
      )
    })
    // letterOf reads lettersQ.data.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [employeesQ.data, q, outletFilter, inactiveVisible, show, usage, lettersQ.data])

  return (
    <>
      <PageHeader
        title="Employees"
        description={
          employeesQ.data
            ? `${filtered.length} of ${employeesQ.data.length} shown`
            : 'Loading…'
        }
        actions={
          <div className="flex items-center gap-2">
            <Link to="/admin/employees/deleted">
              <Button size="sm" variant="ghost" className="text-muted-foreground">
                Deleted
              </Button>
            </Link>
            <Link to="/admin/employees/bulk">
              <Button size="sm" variant="secondary">
                <Upload className="h-4 w-4" /> Bulk upload
              </Button>
            </Link>
            <Link to="/admin/employees/new">
              <Button size="sm">
                <Plus className="h-4 w-4" /> New employee
              </Button>
            </Link>
          </div>
        }
      />

      <div className="mb-4 grid gap-3 sm:grid-cols-[1fr_200px_200px_auto]">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Search by code, name, phone, email"
            className="pl-9"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
        <select
          value={outletFilter}
          onChange={(e) => setOutletFilter(e.target.value)}
          className="flex h-10 w-full rounded-lg border border-input bg-surface px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <option value="">All outlets</option>
          {(outletsQ.data ?? []).map((o) => (
            <option key={o.id} value={o.id}>
              {o.display_name ?? o.id}
            </option>
          ))}
        </select>
        <select
          value={show}
          onChange={(e) => setShow(e.target.value as typeof show)}
          className="flex h-10 w-full rounded-lg border border-input bg-surface px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <option value="">All employees</option>
          <option value="unmapped">Unmapped (no outlet)</option>
          <option value="no_login">No app login</option>
          <option value="never_used">Never used the app</option>
          <option value="offer_pending">Offer letter not signed</option>
          <option value="appointment_pending">Appointment letter not signed</option>
          <option value="warned">Has warnings</option>
        </select>
        <label className="flex h-10 items-center gap-2 rounded-lg border border-border bg-surface px-3 text-xs text-muted-foreground">
          <input
            type="checkbox"
            checked={inactiveVisible}
            onChange={(e) => setInactiveVisible(e.target.checked)}
            className="h-4 w-4 rounded border-border text-primary"
          />
          Show inactive
        </label>
      </div>

      <Card>
        <CardContent className="p-0">
          {employeesQ.isLoading ? (
            <div className="p-6 text-sm text-muted-foreground">Loading employees…</div>
          ) : filtered.length === 0 ? (
            <div className="flex flex-col items-center gap-2 p-10 text-center">
              <span className="grid h-10 w-10 place-items-center rounded-full bg-muted text-muted-foreground">
                <UserX className="h-5 w-5" />
              </span>
              <p className="text-sm text-muted-foreground">
                {employeesQ.data && employeesQ.data.length === 0
                  ? 'No employees yet. Create the first one.'
                  : 'No employees match this filter.'}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="border-b border-border bg-muted/50 text-left text-xs uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">Code</th>
                    <th className="px-4 py-2.5 font-medium">Name</th>
                    <th className="px-4 py-2.5 font-medium">Outlet</th>
                    <th className="px-4 py-2.5 font-medium">Phone</th>
                    <th className="px-4 py-2.5 font-medium">Email</th>
                    <th className="px-4 py-2.5 font-medium">KYC</th>
                    <th className="px-4 py-2.5 font-medium">Letters</th>
                    <th className="px-4 py-2.5 font-medium">Status</th>
                    <th className="px-4 py-2.5" />
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((e) => (
                    <tr key={e.id} className="border-t border-border hover:bg-muted/30">
                      <td className="px-4 py-3 font-mono text-xs">{e.employee_code}</td>
                      <td className="px-4 py-3 font-medium">{e.full_name}</td>
                      <td className="px-4 py-3 text-muted-foreground">
                        {e.outlet_name ?? (
                          <span className="italic">Unassigned</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-muted-foreground">{e.phone ?? '—'}</td>
                      <td className="px-4 py-3 text-muted-foreground">{e.personal_email ?? '—'}</td>
                      <td className="px-4 py-3">
                        <span
                          className={cn(
                            'rounded-md px-2 py-0.5 text-xs font-medium capitalize',
                            kycPillClasses(e.kyc_status),
                          )}
                        >
                          {e.kyc_status}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap gap-1">
                          <LetterPill label="Offer" status={letterOf(e.id, 'offer_letter')} />
                          <LetterPill label="Appointment" status={letterOf(e.id, 'appointment_letter')} />
                          {lettersQ.data?.warnings.get(e.id) ? (
                            <span className="rounded-md bg-destructive/10 px-2 py-0.5 text-xs font-medium text-destructive">
                              ⚠ {lettersQ.data.warnings.get(e.id)} warning
                              {lettersQ.data.warnings.get(e.id) === 1 ? '' : 's'}
                            </span>
                          ) : null}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={cn(
                            'rounded-md px-2 py-0.5 text-xs font-medium',
                            e.is_active
                              ? 'bg-primary/10 text-primary'
                              : 'bg-muted text-muted-foreground',
                          )}
                        >
                          {e.is_active ? 'Active' : 'Inactive'}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="flex justify-end gap-1">
                          <Link to={`/admin/employees/${e.id}/snapshot`}>
                            <Button variant="ghost" size="sm">
                              Snapshot
                            </Button>
                          </Link>
                          <Link to={`/admin/employees/${e.id}`}>
                            <Button variant="ghost" size="sm">
                              Edit
                            </Button>
                          </Link>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </>
  )
}

// Offer / appointment letter status: not sent, sent (pending), read, signed.
function LetterPill({ label, status }: { label: string; status?: string }) {
  const [text, cls] =
    status === 'signed'
      ? ['signed', 'bg-primary/10 text-primary']
      : status === 'viewed'
        ? ['read, not signed', 'bg-blue-500/10 text-blue-700']
        : status === 'sent'
          ? ['pending', 'bg-amber-500/10 text-amber-700']
          : status === 'declined'
            ? ['declined', 'bg-destructive/10 text-destructive']
            : ['not sent', 'bg-muted text-muted-foreground']
  return (
    <span className={cn('whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-medium', cls)}>
      {label}: {text}
    </span>
  )
}
