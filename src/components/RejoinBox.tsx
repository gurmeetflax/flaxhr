import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { UserCheck } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { Input } from '@/components/ui/Input'
import { Button } from '@/components/ui/Button'

// Bring an ex-employee back on their old record (same code, phone, login),
// optionally with fresh leave balances and old warning cards cleared. Used on
// the ex-employee's own page and on Add employee when a match is found.
export default function RejoinBox({
  employeeId,
  code,
  name,
  exitDate,
  defaultDate,
  onCancel,
}: {
  employeeId: string
  code: string
  name: string
  exitDate: string | null
  defaultDate?: string
  onCancel?: () => void
}) {
  const navigate = useNavigate()
  const qc = useQueryClient()
  const [date, setDate] = useState(defaultDate || new Date().toISOString().slice(0, 10))
  const [freshLeave, setFreshLeave] = useState(true)
  const [clearCards, setClearCards] = useState(true)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  const rejoin = async () => {
    setBusy(true)
    setErr(null)
    try {
      const { error } = await supabase.rpc('rejoin_employee', {
        p_employee_id: employeeId,
        p_rejoin_date: date,
        p_fresh_leave: freshLeave,
        p_clear_cards: clearCards,
      })
      if (error) {
        throw new Error(
          error.message.includes('REJOIN_BEFORE_EXIT')
            ? 'The rejoining date must be after their exit date.'
            : error.message.includes('ALREADY_ACTIVE')
              ? 'This employee is already active.'
              : error.message,
        )
      }
      toast.success(`${name} (${code}) rejoined. Check their outlet, role and salary.`)
      await qc.invalidateQueries()
      navigate(`/admin/employees/${employeeId}`, { replace: true })
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not rejoin')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="rounded-lg border border-primary/40 bg-primary/5 p-4 text-sm">
      <div className="flex items-center gap-2 font-medium">
        <UserCheck className="h-4 w-4 text-primary" />
        {name} ({code}) {exitDate ? `left on ${exitDate}` : 'is not active'}. Rejoining?
      </div>
      <p className="mt-1 text-muted-foreground">
        Rejoin brings back their old record, with the same employee code, phone number and login, so you
        don't create a duplicate. Their previous stint is kept on file. Update outlet, role and salary after.
      </p>
      <div className="mt-3 flex flex-col gap-1.5">
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={freshLeave} onChange={(e) => setFreshLeave(e.target.checked)} />
          Start leave balances fresh (old balance cleared, new-joiner opening balance given)
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={clearCards} onChange={(e) => setClearCards(e.target.checked)} />
          Clear warning cards from the previous stint
        </label>
        <span className="text-xs text-muted-foreground">
          Lates, week offs and short hours are counted per month, so they always start fresh.
        </span>
      </div>
      <div className="mt-3 flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-1 text-xs">
          Rejoining date
          <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </label>
        <Button type="button" onClick={rejoin} loading={busy}>
          Rejoin {code}
        </Button>
        {onCancel ? (
          <Button type="button" variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
        ) : null}
      </div>
      {err ? <p className="mt-2 text-destructive">{err}</p> : null}
    </div>
  )
}
