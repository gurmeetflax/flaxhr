import { useState } from 'react'
import { toast } from 'sonner'
import {
  Bell,
  Briefcase,
  Camera,
  MapPin,
  MessageCircle,
  Pencil,
  Plus,
  ShieldCheck,
  Smartphone,
  Trash2,
} from 'lucide-react'
import { useCities, useUpsertCity } from '@/lib/cities'
import { PageHeader } from '@/components/layout/AppShell'
import { Card, CardContent, CardDescription, CardTitle } from '@/components/ui/Card'
import { Input } from '@/components/ui/Input'
import { Label } from '@/components/ui/Label'
import { Button } from '@/components/ui/Button'
import { useAppSetting, useSetAppSetting } from '@/lib/appSettings'
import { useHasRole } from '@/lib/auth'
import {
  useDesignations,
  useUpsertDesignation,
  useDeleteDesignation,
  type Designation,
} from '@/lib/designations'
import { GROUP_LABEL, type RosterGroup } from '@/lib/autoRoster'

export default function SettingsPage() {
  return (
    <>
      <PageHeader title="Settings" description="App-wide toggles and master lists." />
      <div className="flex flex-col gap-4">
        <SelfieRequiredCard />
        <AppOnlyCard />
        <PunchAccuracyCard />
        <HrRegularisationCard />
        <NotificationEmailCard />
        <HrWhatsAppCard />
        <CitiesCard />
        <StatutoryCard />
        <DesignationsCard />
      </div>
    </>
  )
}

function HrRegularisationCard() {
  const isAdmin = useHasRole('admin')
  const { data: enabled = true, isLoading } = useAppSetting<boolean>('hr_can_approve_regularisations', true)
  const setting = useSetAppSetting()

  // Admin-only: this governs HR's own power, so HR can't see or change it.
  if (!isAdmin) return null

  const onToggle = async (next: boolean) => {
    try {
      await setting.mutateAsync({ key: 'hr_can_approve_regularisations', value: next })
      toast.success(next ? 'HR can approve regularisations' : 'HR can no longer approve regularisations')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not save')
    }
  }

  return (
    <Card>
      <CardContent className="flex items-start gap-4 p-6">
        <span className="grid h-10 w-10 place-items-center rounded-lg bg-primary/10 text-primary">
          <ShieldCheck className="h-5 w-5" />
        </span>
        <div className="flex-1">
          <CardTitle>HR can approve regularisations</CardTitle>
          <CardDescription className="mt-1">
            When on, HR approves regularisations for regular staff. When off, only you and outlet managers
            can. Either way, regularisations from senior-level employees (managers, chefs and leadership) can
            only be approved by you.
          </CardDescription>
        </div>
        <Toggle
          checked={!!enabled}
          disabled={isLoading || setting.isPending}
          onChange={onToggle}
          ariaLabel="Toggle HR regularisation approval"
        />
      </CardContent>
    </Card>
  )
}

function AppOnlyCard() {
  const { data: blocked = false, isLoading } = useAppSetting<boolean>('browser_login_blocked', false)
  const { data: url = '', isLoading: urlLoading } = useAppSetting<string>('android_app_url', '')
  const setting = useSetAppSetting()
  const [draft, setDraft] = useState<string | null>(null)
  const link = draft ?? url ?? ''

  const saveLink = async () => {
    const v = link.trim()
    if (v && !/^https:\/\//i.test(v)) {
      toast.error('Paste the full download link, starting with https://')
      return
    }
    try {
      await setting.mutateAsync({ key: 'android_app_url', value: v })
      setDraft(null)
      toast.success('App download link saved')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not save')
    }
  }
  const onToggle = async (next: boolean) => {
    if (next && !url) {
      toast.error('Save the app download link first, so staff can install the app.')
      return
    }
    try {
      await setting.mutateAsync({ key: 'browser_login_blocked', value: next })
      toast.success(next ? 'Staff can now only use the app' : 'Staff can use the browser again')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not save')
    }
  }

  return (
    <Card>
      <CardContent className="flex flex-col gap-3 p-6">
        <div className="flex items-start gap-4">
          <span className="grid h-10 w-10 place-items-center rounded-lg bg-primary/10 text-primary">
            <Smartphone className="h-5 w-5" />
          </span>
          <div className="flex-1">
            <CardTitle>App-only login for staff</CardTitle>
            <CardDescription className="mt-1">
              When on, staff who open hr.flaxfoods.in in a browser see a "Please use the Flax HR app" screen
              with the download link instead of the staff area. Admin and HR keep the browser; iPhones are let
              through until there is an iPhone app.
            </CardDescription>
          </div>
          <Toggle
            checked={!!blocked}
            disabled={isLoading || setting.isPending}
            onChange={onToggle}
            ariaLabel="Toggle app-only login"
          />
        </div>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <Input
            placeholder="App download link (https://…)"
            value={link}
            disabled={urlLoading}
            onChange={(e) => setDraft(e.target.value)}
          />
          <Button size="sm" variant="outline" onClick={saveLink} loading={setting.isPending} disabled={draft === null}>
            Save link
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}

function SelfieRequiredCard() {
  const { data: required = true, isLoading } = useAppSetting<boolean>('selfie_required', true)
  const setting = useSetAppSetting()

  const onToggle = async (next: boolean) => {
    try {
      await setting.mutateAsync({ key: 'selfie_required', value: next })
      toast.success(next ? 'Selfie now required on punch' : 'Selfie no longer required')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not save')
    }
  }

  return (
    <Card>
      <CardContent className="flex items-start gap-4 p-6">
        <span className="grid h-10 w-10 place-items-center rounded-lg bg-primary/10 text-primary">
          <Camera className="h-5 w-5" />
        </span>
        <div className="flex-1">
          <CardTitle>Require selfie on punch in/out</CardTitle>
          <CardDescription className="mt-1">
            When on, every punch must include a selfie. Turn off to let employees punch with just location.
          </CardDescription>
        </div>
        <Toggle
          checked={!!required}
          disabled={isLoading || setting.isPending}
          onChange={onToggle}
          ariaLabel="Toggle selfie requirement"
        />
      </CardContent>
    </Card>
  )
}

function PunchAccuracyCard() {
  const { data: current = 100, isLoading } = useAppSetting<number>('punch_max_accuracy_m', 100)
  const setting = useSetAppSetting()
  const [draft, setDraft] = useState<string>('')

  const effective = draft === '' ? String(current ?? 100) : draft

  const save = async () => {
    const n = Number(effective)
    if (!Number.isFinite(n) || n < 0 || n > 10000) {
      toast.error('Enter a number between 0 and 10000 (0 disables the check).')
      return
    }
    try {
      await setting.mutateAsync({ key: 'punch_max_accuracy_m', value: Math.round(n) })
      toast.success(
        n === 0 ? 'Accuracy check disabled' : `Punches with worse than ±${Math.round(n)} m will be rejected`,
      )
      setDraft('')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not save')
    }
  }

  return (
    <Card>
      <CardContent className="flex items-start gap-4 p-6">
        <span className="grid h-10 w-10 place-items-center rounded-lg bg-primary/10 text-primary">
          <MapPin className="h-5 w-5" />
        </span>
        <div className="flex-1">
          <CardTitle>Punch — max GPS accuracy</CardTitle>
          <CardDescription className="mt-1">
            Reject punches whose GPS fix is wider than this threshold. Default 100 m. Set to <b>0</b> to
            disable the check (not recommended — devices often report ±2000 m wifi-only fixes that let
            employees punch from blocks away).
          </CardDescription>
          <div className="mt-3 flex items-center gap-2">
            <Input
              type="number"
              min={0}
              max={10000}
              value={effective}
              disabled={isLoading}
              onChange={(e) => setDraft(e.target.value)}
              className="w-28"
              aria-label="Max GPS accuracy in metres"
            />
            <span className="text-sm text-muted-foreground">metres</span>
            <Button
              size="sm"
              onClick={save}
              loading={setting.isPending}
              disabled={isLoading || draft === '' || Number(draft) === Number(current)}
            >
              Save
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  )
}

function NotificationEmailCard() {
  const { data: enabled = true, isLoading } = useAppSetting<boolean>('notif_email_enabled', true)
  const setting = useSetAppSetting()

  const onToggle = async (next: boolean) => {
    try {
      await setting.mutateAsync({ key: 'notif_email_enabled', value: next })
      toast.success(next ? 'Email notifications enabled' : 'Email notifications paused')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not save')
    }
  }

  return (
    <Card>
      <CardContent className="flex items-start gap-4 p-6">
        <span className="grid h-10 w-10 place-items-center rounded-lg bg-primary/10 text-primary">
          <Bell className="h-5 w-5" />
        </span>
        <div className="flex-1">
          <CardTitle>Send notification emails</CardTitle>
          <CardDescription className="mt-1">
            Global kill-switch. Off = no outbound emails (in-app bell still works). Each employee can also opt
            out individually.
          </CardDescription>
        </div>
        <Toggle
          checked={!!enabled}
          disabled={isLoading || setting.isPending}
          onChange={onToggle}
          ariaLabel="Toggle notification emails"
        />
      </CardContent>
    </Card>
  )
}

function HrWhatsAppCard() {
  const { data: number = '' } = useAppSetting<string>('hr_whatsapp_number', '')
  const { data: prefill = 'Hi HR, ' } = useAppSetting<string>('hr_whatsapp_default_message', 'Hi HR, ')
  const setting = useSetAppSetting()
  const [num, setNum] = useState(number)
  const [pre, setPre] = useState(prefill)

  // When the queried defaults arrive, mirror them once.
  if (num === '' && number) setNum(number)
  if (pre === 'Hi HR, ' && prefill && prefill !== pre) setPre(prefill)

  async function save() {
    try {
      await setting.mutateAsync({ key: 'hr_whatsapp_number', value: num.trim() })
      await setting.mutateAsync({ key: 'hr_whatsapp_default_message', value: pre })
      toast.success('Saved')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not save')
    }
  }

  return (
    <Card>
      <CardContent className="flex flex-col gap-3 p-6">
        <div className="flex items-start gap-3">
          <span className="grid h-10 w-10 place-items-center rounded-lg bg-primary/10 text-primary">
            <MessageCircle className="h-5 w-5" />
          </span>
          <div className="flex-1">
            <CardTitle>HR WhatsApp</CardTitle>
            <CardDescription className="mt-1">
              Drives the floating chat button on /me. Use full international format, e.g.{' '}
              <span className="font-mono">+919876543210</span>. Leave blank to hide the button.
            </CardDescription>
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <Label className="mb-1 block text-xs">Number</Label>
            <Input type="tel" value={num} onChange={(e) => setNum(e.target.value)} placeholder="+91…" />
          </div>
          <div>
            <Label className="mb-1 block text-xs">Default message</Label>
            <Input value={pre} onChange={(e) => setPre(e.target.value)} placeholder="Hi HR, " />
          </div>
        </div>
        <div>
          <Button size="sm" onClick={save} loading={setting.isPending}>
            Save
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}

function CitiesCard() {
  const { data: cities = [], isLoading } = useCities(false)
  const upsert = useUpsertCity()
  const [adding, setAdding] = useState(false)
  const [draftId, setDraftId] = useState('')
  const [draftName, setDraftName] = useState('')

  async function save() {
    const id = draftId.trim().toLowerCase()
    const name = draftName.trim()
    if (!id || !name) {
      toast.error('Slug and display name are required.')
      return
    }
    if (!/^[a-z0-9_-]+$/.test(id)) {
      toast.error('Slug can only contain lowercase letters, digits, _ and -.')
      return
    }
    try {
      await upsert.mutateAsync({
        id,
        display_name: name,
        is_active: true,
        display_order: (cities.length + 1) * 10,
      })
      toast.success('City added')
      setAdding(false)
      setDraftId('')
      setDraftName('')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not save')
    }
  }

  async function toggleActive(id: string, name: string, active: boolean) {
    try {
      await upsert.mutateAsync({ id, display_name: name, is_active: !active })
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not update')
    }
  }

  async function rename(id: string, current: string) {
    const next = prompt('Display name', current)
    if (!next || !next.trim() || next === current) return
    try {
      await upsert.mutateAsync({ id, display_name: next.trim() })
      toast.success('Renamed')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not rename')
    }
  }

  return (
    <Card>
      <CardContent className="flex flex-col gap-3 p-6">
        <div className="flex items-start gap-3">
          <span className="grid h-10 w-10 place-items-center rounded-lg bg-primary/10 text-primary">
            <MapPin className="h-5 w-5" />
          </span>
          <div className="flex-1">
            <CardTitle>Cities</CardTitle>
            <CardDescription className="mt-1">
              Master list for outlet city dropdowns + dashboard filtering. Outlet city values are normalised
              (lowercased, trimmed) automatically.
            </CardDescription>
          </div>
          <Button size="sm" onClick={() => setAdding(true)}>
            <Plus className="h-4 w-4" /> Add
          </Button>
        </div>
        {isLoading ? (
          <p className="text-sm text-muted-foreground">Loading…</p>
        ) : cities.length === 0 ? (
          <p className="text-sm text-muted-foreground">No cities yet.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-border text-sm">
            {cities.map((c) => (
              <li key={c.id} className="flex items-center gap-3 py-2">
                <div className="flex-1">
                  <div className="font-medium">{c.display_name}</div>
                  <div className="font-mono text-xs text-muted-foreground">{c.id}</div>
                </div>
                <button
                  type="button"
                  onClick={() => toggleActive(c.id, c.display_name, c.is_active)}
                  className={
                    'rounded-full px-2 py-0.5 text-xs font-medium ' +
                    (c.is_active ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground')
                  }
                >
                  {c.is_active ? 'Active' : 'Inactive'}
                </button>
                <Button size="sm" variant="ghost" onClick={() => rename(c.id, c.display_name)}>
                  <Pencil className="h-4 w-4" />
                </Button>
              </li>
            ))}
          </ul>
        )}
        {adding ? (
          <div className="grid gap-3 rounded-lg border border-border bg-muted/30 p-4 sm:grid-cols-[1fr_2fr_auto_auto]">
            <div>
              <Label className="mb-1 block text-xs">Slug</Label>
              <Input value={draftId} onChange={(e) => setDraftId(e.target.value)} placeholder="bangalore" />
            </div>
            <div>
              <Label className="mb-1 block text-xs">Display name</Label>
              <Input
                value={draftName}
                onChange={(e) => setDraftName(e.target.value)}
                placeholder="Bangalore"
              />
            </div>
            <Button onClick={save} loading={upsert.isPending} className="self-end">
              Add
            </Button>
            <Button variant="ghost" onClick={() => setAdding(false)} className="self-end">
              Cancel
            </Button>
          </div>
        ) : null}
      </CardContent>
    </Card>
  )
}

function StatutoryCard() {
  const { data: pfRate = 12 } = useAppSetting<number>('pf_rate_pct', 12)
  const { data: ptAmount = 200 } = useAppSetting<number>('pt_amount', 200)
  const { data: esicRate = 0.75 } = useAppSetting<number>('esic_rate_pct', 0.75)
  const { data: esicMax = 21000 } = useAppSetting<number>('esic_max_gross', 21000)
  const setting = useSetAppSetting()

  const [pf, setPf] = useState(String(pfRate))
  const [pt, setPt] = useState(String(ptAmount))
  const [esic, setEsic] = useState(String(esicRate))
  const [esicMaxStr, setEsicMaxStr] = useState(String(esicMax))

  async function save(key: string, value: number) {
    try {
      await setting.mutateAsync({ key, value })
      toast.success('Saved')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not save')
    }
  }

  return (
    <Card>
      <CardContent className="flex flex-col gap-3 p-6">
        <div>
          <CardTitle>Statutory deductions</CardTitle>
          <CardDescription className="mt-1">
            Default rates applied when an employee has the corresponding flag enabled.
          </CardDescription>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <NumRow
            label="PF rate (%)"
            value={pf}
            setValue={setPf}
            onSave={() => save('pf_rate_pct', Number(pf))}
          />
          <NumRow
            label="PT amount (₹/month)"
            value={pt}
            setValue={setPt}
            onSave={() => save('pt_amount', Number(pt))}
          />
          <NumRow
            label="ESIC rate (%)"
            value={esic}
            setValue={setEsic}
            onSave={() => save('esic_rate_pct', Number(esic))}
          />
          <NumRow
            label="ESIC max gross (₹)"
            value={esicMaxStr}
            setValue={setEsicMaxStr}
            onSave={() => save('esic_max_gross', Number(esicMaxStr))}
          />
        </div>
      </CardContent>
    </Card>
  )
}

function NumRow({
  label,
  value,
  setValue,
  onSave,
}: {
  label: string
  value: string
  setValue: (s: string) => void
  onSave: () => void
}) {
  return (
    <div>
      <Label className="mb-1 block text-xs">{label}</Label>
      <div className="flex gap-2">
        <Input
          type="number"
          inputMode="decimal"
          step="0.01"
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
        <Button size="sm" variant="outline" onClick={onSave}>
          Save
        </Button>
      </div>
    </div>
  )
}

function DesignationsCard() {
  const { data: designations = [], isLoading } = useDesignations()
  const upsert = useUpsertDesignation()
  const remove = useDeleteDesignation()

  const [editing, setEditing] = useState<Designation | null>(null)
  const [draftCode, setDraftCode] = useState('')
  const [draftName, setDraftName] = useState('')
  const [draftPoints, setDraftPoints] = useState('1')
  const [draftGroup, setDraftGroup] = useState<RosterGroup | ''>('')
  const [draftLead, setDraftLead] = useState(false)
  const [adding, setAdding] = useState(false)

  function startAdd() {
    setEditing(null)
    setDraftCode('')
    setDraftName('')
    setDraftPoints('1')
    setDraftGroup('')
    setDraftLead(false)
    setAdding(true)
  }
  function startEdit(d: Designation) {
    setAdding(false)
    setEditing(d)
    setDraftCode(d.code)
    setDraftName(d.name)
    setDraftPoints(String(d.sc_points_per_day ?? 1))
    setDraftGroup(d.roster_group ?? '')
    setDraftLead(d.is_lead)
  }
  function cancel() {
    setAdding(false)
    setEditing(null)
    setDraftCode('')
    setDraftName('')
    setDraftPoints('1')
  }
  async function save() {
    const code = draftCode.trim().toLowerCase()
    const name = draftName.trim()
    if (!code || !name) {
      toast.error('Code and name are required.')
      return
    }
    if (!/^[a-z0-9_-]+$/.test(code)) {
      toast.error('Code can only contain lowercase letters, digits, _ and -.')
      return
    }
    const points = Number(draftPoints)
    if (Number.isNaN(points) || points < 0) {
      toast.error('Points/day must be 0 or more.')
      return
    }
    try {
      await upsert.mutateAsync({
        code,
        name,
        is_active: editing?.is_active ?? true,
        display_order: editing?.display_order ?? designations.length * 10 + 10,
        sc_points_per_day: points,
        roster_group: draftGroup || null,
        is_lead: draftLead,
      })
      toast.success(editing ? 'Designation updated' : 'Designation added')
      cancel()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not save')
    }
  }
  async function toggleActive(d: Designation) {
    try {
      await upsert.mutateAsync({
        code: d.code,
        name: d.name,
        is_active: !d.is_active,
        display_order: d.display_order,
        sc_points_per_day: d.sc_points_per_day,
      })
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not update')
    }
  }
  async function onDelete(d: Designation) {
    if (!confirm(`Delete "${d.name}"? Employees with this designation will have it cleared.`)) return
    try {
      await remove.mutateAsync(d.code)
      toast.success('Designation deleted')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not delete')
    }
  }

  return (
    <Card>
      <CardContent className="flex flex-col gap-4 p-6">
        <div className="flex items-start gap-3">
          <span className="grid h-10 w-10 place-items-center rounded-lg bg-primary/10 text-primary">
            <Briefcase className="h-5 w-5" />
          </span>
          <div className="flex-1">
            <CardTitle>Designations</CardTitle>
            <CardDescription className="mt-1">
              Job titles. Used for the dropdown on every employee. Deactivating hides a designation from the
              dropdown without breaking existing assignments.
            </CardDescription>
          </div>
          <Button size="sm" onClick={startAdd}>
            <Plus className="h-4 w-4" /> Add
          </Button>
        </div>

        {isLoading ? (
          <p className="text-sm text-muted-foreground">Loading…</p>
        ) : designations.length === 0 ? (
          <p className="text-sm text-muted-foreground">No designations yet.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-border text-sm">
            {designations.map((d) => (
              <li key={d.code} className="flex items-center gap-3 py-2">
                <div className="flex-1">
                  <div className="font-medium">{d.name}</div>
                  <div className="font-mono text-xs text-muted-foreground">
                    {d.code}
                    <span className="font-sans">
                      {' · '}
                      {d.roster_group ? GROUP_LABEL[d.roster_group] : 'no roster group'}
                      {d.is_lead ? ' · can lead a shift' : ''}
                    </span>
                  </div>
                </div>
                <span className="hidden text-xs text-muted-foreground sm:inline">
                  SC pts/day: <span className="font-mono">{Number(d.sc_points_per_day ?? 1).toFixed(2)}</span>
                </span>
                <button
                  type="button"
                  onClick={() => toggleActive(d)}
                  className={
                    'rounded-full px-2 py-0.5 text-xs font-medium ' +
                    (d.is_active ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground')
                  }
                >
                  {d.is_active ? 'Active' : 'Inactive'}
                </button>
                <Button size="sm" variant="ghost" onClick={() => startEdit(d)}>
                  <Pencil className="h-4 w-4" />
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => onDelete(d)}
                  className="text-destructive hover:text-destructive"
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </li>
            ))}
          </ul>
        )}

        {adding || editing ? (
          <div className="grid gap-3 rounded-lg border border-border bg-muted/30 p-4 sm:grid-cols-[1fr_2fr_120px_140px_auto_auto_auto]">
            <div>
              <Label className="mb-1 block text-xs">Code</Label>
              <Input
                value={draftCode}
                onChange={(e) => setDraftCode(e.target.value)}
                placeholder="cashier"
                disabled={!!editing}
              />
            </div>
            <div>
              <Label className="mb-1 block text-xs">Name</Label>
              <Input value={draftName} onChange={(e) => setDraftName(e.target.value)} placeholder="Cashier" />
            </div>
            <div>
              <Label className="mb-1 block text-xs">SC pts/day</Label>
              <Input
                type="number"
                inputMode="decimal"
                step="0.01"
                min={0}
                value={draftPoints}
                onChange={(e) => setDraftPoints(e.target.value)}
                placeholder="1.00"
              />
            </div>
            <div>
              <Label className="mb-1 block text-xs">Roster group</Label>
              <select
                className="h-10 w-full rounded-lg border border-border bg-surface px-2 text-sm"
                value={draftGroup}
                onChange={(e) => setDraftGroup(e.target.value as RosterGroup | '')}
              >
                <option value="">None</option>
                {(Object.keys(GROUP_LABEL) as RosterGroup[]).map((g) => (
                  <option key={g} value={g}>
                    {GROUP_LABEL[g]}
                  </option>
                ))}
              </select>
            </div>
            <label className="flex h-10 items-center gap-2 self-end text-sm">
              <input type="checkbox" checked={draftLead} onChange={(e) => setDraftLead(e.target.checked)} />{' '}
              Can lead a shift
            </label>
            <Button onClick={save} loading={upsert.isPending} className="self-end">
              {editing ? 'Save' : 'Add'}
            </Button>
            <Button variant="ghost" onClick={cancel} className="self-end">
              Cancel
            </Button>
          </div>
        ) : null}
      </CardContent>
    </Card>
  )
}

function Toggle({
  checked,
  disabled,
  onChange,
  ariaLabel,
}: {
  checked: boolean
  disabled?: boolean
  onChange: (next: boolean) => void
  ariaLabel?: string
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={
        'relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ' +
        (checked ? 'bg-primary' : 'bg-muted') +
        ' disabled:opacity-50'
      }
    >
      <span
        className={
          'inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ' +
          (checked ? 'translate-x-5' : 'translate-x-0.5')
        }
      />
    </button>
  )
}
