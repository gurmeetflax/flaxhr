import { useState, type FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'
import { createEphemeralClient, supabase } from '@/lib/supabase'
import { PageHeader } from '@/components/layout/AppShell'
import { Card, CardContent } from '@/components/ui/Card'
import { Label } from '@/components/ui/Label'
import { Input } from '@/components/ui/Input'
import { Button } from '@/components/ui/Button'
import { employeeCodeToEmail, isValidEmail } from '@/lib/identity'
import { useDesignations } from '@/lib/designations'
import { uploadKycFile } from '@/lib/kyc'
import { useAppSetting } from '@/lib/appSettings'

interface Outlet {
  id: string
  display_name: string | null
  name: string
}

export default function CreateEmployeePage() {
  const navigate = useNavigate()
  const qc = useQueryClient()
  // Prefill from Hiring → "Create employee" on a selected candidate.
  const [params] = useSearchParams()
  const candidateId = params.get('candidate')
  const prefillName = (params.get('name') ?? '').trim().split(/\s+/)

  const outletsQ = useQuery<Outlet[]>({
    queryKey: ['outlets'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('flax_outlets')
        .select('id, display_name, name')
        .eq('active', true)
        .order('display_name')
      if (error) throw error
      return data ?? []
    },
  })

  const designationsQ = useDesignations({ activeOnly: true })

  const [firstName, setFirstName] = useState(prefillName[0] ?? '')
  const [lastName, setLastName] = useState(prefillName.slice(1).join(' '))
  const [phone, setPhone] = useState((params.get('phone') ?? '').replace(/\D/g, '').slice(-10))
  const [personalEmail, setPersonalEmail] = useState(params.get('email') ?? '')
  const [outletId, setOutletId] = useState('')
  const [designationCode, setDesignationCode] = useState(params.get('designation') ?? '')
  const [pin, setPin] = useState('')
  const [dob, setDob] = useState('')
  const [hiredOn, setHiredOn] = useState('')
  const [monthlySalary, setMonthlySalary] = useState('')
  const [address, setAddress] = useState('')
  const [emergencyName, setEmergencyName] = useState('')
  const [emergencyPhone, setEmergencyPhone] = useState('')
  const [homeLat, setHomeLat] = useState('')
  const [homeLng, setHomeLng] = useState('')
  const [aadhaarLast4, setAadhaarLast4] = useState('')
  const [pfEnabled, setPfEnabled] = useState(false)
  const [ptEnabled, setPtEnabled] = useState(false)
  const [esicEnabled, setEsicEnabled] = useState(false)
  const [panLast4, setPanLast4] = useState('')
  const [aadhaarFile, setAadhaarFile] = useState<File | null>(null)
  const [panFile, setPanFile] = useState<File | null>(null)
  const [uniformAmount, setUniformAmount] = useState('')
  const { data: defaultUniformMonths = 2 } = useAppSetting<number>(
    'uniform_default_recovery_months',
    2,
  )
  const [uniformMonths, setUniformMonths] = useState('')
  const [err, setErr] = useState<string | null>(null)
  // An ex-employee with the same name/phone/email: offer to bring their old
  // record back (their phone and login already belong to it).
  const [rejoin, setRejoin] = useState<{ id: string; code: string; name: string; exit: string | null } | null>(null)
  const [rejoinDate, setRejoinDate] = useState(new Date().toISOString().slice(0, 10))
  const [rejoining, setRejoining] = useState(false)
  const [freshLeave, setFreshLeave] = useState(true)
  const [clearCards, setClearCards] = useState(true)

  const doRejoin = async () => {
    if (!rejoin) return
    setRejoining(true)
    try {
      const { error } = await supabase.rpc('rejoin_employee', {
        p_employee_id: rejoin.id,
        p_rejoin_date: rejoinDate,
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
      toast.success(`${rejoin.name} (${rejoin.code}) rejoined. Check their outlet, role and salary.`)
      navigate(`/admin/employees/${rejoin.id}`, { replace: true })
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not rejoin')
    } finally {
      setRejoining(false)
    }
  }
  const [busy, setBusy] = useState(false)

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    setErr(null)
    setRejoin(null)

    if (!/^[0-9]{6}$/.test(pin)) {
      setErr('PIN must be exactly 6 digits.')
      return
    }
    if (!firstName.trim()) {
      setErr('First name is required.')
      return
    }
    if (!lastName.trim()) {
      setErr('Last name is required.')
      return
    }
    if (!outletId) {
      setErr('Select an outlet.')
      return
    }

    const cleanEmail = personalEmail.trim().toLowerCase()
    if (cleanEmail && !isValidEmail(cleanEmail)) {
      setErr('Personal email looks invalid.')
      return
    }
    const aClean = aadhaarLast4.trim()
    if (aClean && !/^[0-9]{4}$/.test(aClean)) {
      setErr('Aadhaar last-4 must be 4 digits.')
      return
    }
    const pClean = panLast4.trim().toUpperCase()
    if (pClean && !/^[A-Z0-9]{4}$/.test(pClean)) {
      setErr('PAN last-4 must be 4 alphanumeric chars.')
      return
    }
    const salaryNum = monthlySalary.trim() === '' ? null : Number(monthlySalary)
    if (salaryNum != null && (Number.isNaN(salaryNum) || salaryNum < 0)) {
      setErr('Monthly salary must be a non-negative number.')
      return
    }
    const latNum = homeLat.trim() === '' ? null : Number(homeLat)
    const lngNum = homeLng.trim() === '' ? null : Number(homeLng)
    if ((latNum != null && Number.isNaN(latNum)) || (lngNum != null && Number.isNaN(lngNum))) {
      setErr('Home lat/lng must be numbers.')
      return
    }

    setBusy(true)
    try {
      const cleanFirst = firstName.trim().replace(/\s+/g, ' ')
      const cleanLast = lastName.trim().replace(/\s+/g, ' ')
      const cleanName = `${cleanFirst} ${cleanLast}`.trim()
      const cleanPhone = phone.trim().replace(/\s+/g, '') || null

      // Pre-submit dup check across name, phone, email.
      const filters: string[] = [`full_name.ilike.${cleanName}`]
      if (cleanPhone) filters.push(`phone.eq.${cleanPhone}`)
      if (cleanEmail) filters.push(`personal_email.ilike.${cleanEmail}`)

      const { data: existing, error: lookupErr } = await supabase
        .schema('core' as never)
        .from('employees')
        .select('id, full_name, phone, personal_email, employee_code, is_active, exit_date')
        .or(filters.join(','))
        .is('deleted_at', null)
      if (lookupErr) throw lookupErr

      const dupName = existing?.find(
        (e) => e.full_name?.trim().toLowerCase() === cleanName.toLowerCase(),
      )
      const former = existing?.find(
        (e) =>
          !e.is_active &&
          (e.full_name?.trim().toLowerCase() === cleanName.toLowerCase() ||
            (cleanPhone && e.phone === cleanPhone)),
      )
      if (former) {
        setRejoin({ id: former.id, code: former.employee_code, name: former.full_name, exit: former.exit_date })
        if (hiredOn) setRejoinDate(hiredOn)
        setErr(null)
        setBusy(false)
        return
      }
      if (dupName) {
        setErr(`An employee named "${cleanName}" already exists (${dupName.employee_code}).`)
        setBusy(false)
        return
      }
      const dupPhone = cleanPhone && existing?.find((e) => e.phone === cleanPhone)
      if (dupPhone) {
        setErr(`That phone number is already in use by ${dupPhone.employee_code}.`)
        setBusy(false)
        return
      }
      const dupEmail =
        cleanEmail &&
        existing?.find((e) => (e.personal_email ?? '').toLowerCase() === cleanEmail)
      if (dupEmail) {
        setErr(`That work email is already in use by ${dupEmail.employee_code}.`)
        setBusy(false)
        return
      }

      // 1. Reserve the next sequential employee code.
      const { data: reserved, error: codeErr } = await supabase.rpc('next_employee_code')
      if (codeErr) throw codeErr
      const assignedCode = reserved as string

      // 2. Create auth user on an ephemeral client so the ADMIN's session
      //    isn't replaced with the new employee's.
      const tmp = createEphemeralClient()
      const { data: signUp, error: signUpErr } = await tmp.auth.signUp({
        email: employeeCodeToEmail(assignedCode),
        password: pin,
      })
      if (signUpErr) throw signUpErr
      const userId = signUp.user?.id
      if (!userId) throw new Error('Sign-up returned no user.')

      // 3. Insert employees row linked to this auth user.
      const { data: empRow, error: empErr } = await supabase
        .schema('core' as never)
        .from('employees')
        .insert({
          employee_code: assignedCode,
          user_id: userId,
          first_name: cleanFirst,
          last_name: cleanLast,
          phone: cleanPhone,
          personal_email: cleanEmail || null,
          outlet_id: outletId,
          designation_code: designationCode || null,
          date_of_birth: dob || null,
          hired_on: hiredOn || null,
          monthly_salary: salaryNum,
          address: address.trim() || null,
          emergency_contact_name: emergencyName.trim() || null,
          emergency_contact_phone: emergencyPhone.trim() || null,
          home_lat: latNum,
          home_lng: lngNum,
          aadhaar_last4: aClean || null,
          pan_last4: pClean || null,
          pf_enabled: pfEnabled,
          pt_enabled: ptEnabled,
          esic_enabled: esicEnabled,
        })
        .select('id')
        .single()
      if (empErr) {
        if (empErr.code === '23505') {
          if (empErr.message.includes('phone')) {
            throw new Error('That phone number is already in use.')
          }
          if (empErr.message.includes('personal_email')) {
            throw new Error('That email is already in use.')
          }
        }
        throw empErr
      }

      // 4. Grant the 'employee' role (scoped to outlet).
      const { error: roleErr } = await supabase
        .schema('core' as never)
        .from('user_roles')
        .insert({ user_id: userId, role: 'employee', outlet_id: outletId })
      if (roleErr) throw roleErr

      // 5. Optional uniform deduction. Total amount + months.
      const uniformTotal = uniformAmount.trim() === '' ? null : Number(uniformAmount)
      const monthsParsed = uniformMonths.trim() === '' ? Number(defaultUniformMonths) : Number(uniformMonths)
      if (uniformTotal != null && (Number.isNaN(uniformTotal) || uniformTotal <= 0)) {
        toast.error('Uniform amount must be a positive number')
      } else if (uniformTotal != null && (Number.isNaN(monthsParsed) || monthsParsed < 1)) {
        toast.error('Uniform recovery months must be at least 1')
      } else if (uniformTotal != null && empRow?.id) {
        const monthly = Math.round((uniformTotal / monthsParsed) * 100) / 100
        const { error: dedErr } = await supabase
          .schema('core' as never)
          .from('deductions')
          .insert({
            employee_id: empRow.id,
            kind: 'uniform',
            total_amount: uniformTotal,
            monthly_amount: monthly,
            months_total: monthsParsed,
            months_remaining: monthsParsed,
            notes: 'Uniform recovery',
          })
        if (dedErr) toast.error(`Uniform deduction not saved: ${dedErr.message}`)
      }

      // 6. Best-effort KYC uploads. Failures don't block creation.
      const newId = empRow?.id as string | undefined
      if (candidateId && newId) {
        await supabase
          .schema('core' as never)
          .from('candidates')
          .update({ employee_id: newId, status: 'selected' })
          .eq('id', candidateId)
      }
      const kycErrors: string[] = []
      if (newId && aadhaarFile) {
        try {
          await uploadKycFile(newId, 'aadhaar', aadhaarFile, true)
        } catch (e) {
          kycErrors.push(`Aadhaar: ${e instanceof Error ? e.message : 'upload failed'}`)
        }
      }
      if (newId && panFile) {
        try {
          await uploadKycFile(newId, 'pan', panFile, true)
        } catch (e) {
          kycErrors.push(`PAN: ${e instanceof Error ? e.message : 'upload failed'}`)
        }
      }

      qc.invalidateQueries({ queryKey: ['admin-dashboard-counts'] })
      if (kycErrors.length > 0) {
        toast.error(`Employee created but KYC upload had errors. Finish on Edit. (${kycErrors.join('; ')})`)
      } else {
        toast.success(`Employee created: ${cleanName} (${assignedCode})`)
      }
      navigate('/admin', { replace: true })
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Could not create employee.'
      setErr(msg)
      toast.error(msg)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <PageHeader
        title="New employee"
        description="Minimal test create. Full onboarding form lands with the Employees module."
      />
      <Card>
        <CardContent className="p-6">
          <form onSubmit={onSubmit} className="grid gap-5 sm:grid-cols-2">
            <p className="sm:col-span-2 text-xs text-muted-foreground">
              Employee code (FLAX0001, FLAX0002, …) is assigned automatically
              when you submit.
            </p>
            <Field label="First name" required>
              <Input value={firstName} onChange={(e) => setFirstName(e.target.value)} required />
            </Field>
            <Field label="Last name" required>
              <Input value={lastName} onChange={(e) => setLastName(e.target.value)} required />
            </Field>
            <Field label="Phone" required>
              <Input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+91…"
                required
              />
            </Field>
            <Field label="Personal email" required>
              <Input
                type="email"
                value={personalEmail}
                onChange={(e) => setPersonalEmail(e.target.value)}
                placeholder="firstname@example.com"
                required
              />
            </Field>
            <Field label="Outlet" required>
              <select
                value={outletId}
                onChange={(e) => setOutletId(e.target.value)}
                required
                className="flex h-10 w-full rounded-lg border border-input bg-surface px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <option value="">Select…</option>
                {(outletsQ.data ?? []).map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.display_name ?? o.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Designation" required>
              <select
                value={designationCode}
                onChange={(e) => setDesignationCode(e.target.value)}
                required
                className="flex h-10 w-full rounded-lg border border-input bg-surface px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <option value="">Select…</option>
                {(designationsQ.data ?? []).map((d) => (
                  <option key={d.code} value={d.code}>
                    {d.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="6-digit PIN" required>
              <Input
                inputMode="numeric"
                pattern="[0-9]*"
                maxLength={6}
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
                required
              />
            </Field>
            <Field label="Date of birth" required>
              <Input
                type="date"
                value={dob}
                onChange={(e) => setDob(e.target.value)}
                max={new Date().toISOString().slice(0, 10)}
                required
              />
            </Field>
            <Field label="Hired on" required>
              <Input
                type="date"
                value={hiredOn}
                onChange={(e) => setHiredOn(e.target.value)}
                max={new Date().toISOString().slice(0, 10)}
                required
              />
            </Field>
            <Field label="Monthly salary (₹)" required>
              <Input
                type="number"
                inputMode="decimal"
                min={0}
                step="0.01"
                value={monthlySalary}
                onChange={(e) => setMonthlySalary(e.target.value)}
                placeholder="e.g. 25000"
                required
              />
            </Field>
            <div className="sm:col-span-2">
              <Label className="mb-1 block">Address <span className="text-destructive">*</span></Label>
              <Input
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="Street, area, city"
                required
              />
            </div>
            <Field label="Emergency contact name" required>
              <Input
                value={emergencyName}
                onChange={(e) => setEmergencyName(e.target.value)}
                placeholder="Full name"
                required
              />
            </Field>
            <Field label="Emergency contact phone" required>
              <Input
                type="tel"
                value={emergencyPhone}
                onChange={(e) => setEmergencyPhone(e.target.value)}
                placeholder="+91…"
                required
              />
            </Field>

            <div className="sm:col-span-2 grid gap-2 rounded-lg border border-border bg-muted/30 p-3">
              <div className="flex items-center justify-between gap-2">
                <Label>Home location <span className="text-destructive">*</span></Label>
                <button
                  type="button"
                  onClick={() => {
                    if (!('geolocation' in navigator)) return
                    navigator.geolocation.getCurrentPosition(
                      (pos) => {
                        setHomeLat(pos.coords.latitude.toFixed(6))
                        setHomeLng(pos.coords.longitude.toFixed(6))
                      },
                      () => {},
                      { enableHighAccuracy: true, timeout: 10000 },
                    )
                  }}
                  className="text-xs text-primary hover:underline"
                >
                  📍 Use my current location
                </button>
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                <Input
                  type="number"
                  step="any"
                  inputMode="decimal"
                  value={homeLat}
                  onChange={(e) => setHomeLat(e.target.value)}
                  placeholder="Latitude"
                  required
                />
                <Input
                  type="number"
                  step="any"
                  inputMode="decimal"
                  value={homeLng}
                  onChange={(e) => setHomeLng(e.target.value)}
                  placeholder="Longitude"
                  required
                />
              </div>
            </div>

            <Field label="Aadhaar last-4" required>
              <Input
                inputMode="numeric"
                pattern="[0-9]{4}"
                maxLength={4}
                value={aadhaarLast4}
                onChange={(e) => setAadhaarLast4(e.target.value.replace(/\D/g, ''))}
                placeholder="1234"
                required
              />
            </Field>
            <Field label="PAN last-4" required>
              <Input
                maxLength={4}
                pattern="[A-Z0-9]{4}"
                value={panLast4}
                onChange={(e) => setPanLast4(e.target.value.toUpperCase())}
                placeholder="AB12"
                required
              />
            </Field>
            <div className="sm:col-span-2 grid gap-2 rounded-lg border border-border bg-muted/30 p-3">
              <Label>Uniform deduction <span className="text-xs font-normal text-muted-foreground">(optional, recovers from monthly payroll)</span></Label>
              <div className="grid gap-2 sm:grid-cols-2">
                <div>
                  <Label className="mb-1 block text-xs">Total amount (₹)</Label>
                  <Input
                    type="number"
                    inputMode="decimal"
                    min={0}
                    step="0.01"
                    value={uniformAmount}
                    onChange={(e) => setUniformAmount(e.target.value)}
                    placeholder="e.g. 500"
                  />
                </div>
                <div>
                  <Label className="mb-1 block text-xs">Recover over (months)</Label>
                  <Input
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={12}
                    value={uniformMonths}
                    onChange={(e) => setUniformMonths(e.target.value)}
                    placeholder={String(defaultUniformMonths)}
                  />
                </div>
              </div>
            </div>

            <div className="sm:col-span-2 grid gap-2 rounded-lg border border-border bg-muted/30 p-3">
              <Label>Statutory deductions</Label>
              <p className="text-xs text-muted-foreground">Applied automatically by payroll. Rates live in Settings.</p>
              <div className="flex flex-wrap gap-4 text-sm">
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={pfEnabled} onChange={(e) => setPfEnabled(e.target.checked)} className="h-4 w-4 rounded border-border text-primary" />
                  PF
                </label>
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={ptEnabled} onChange={(e) => setPtEnabled(e.target.checked)} className="h-4 w-4 rounded border-border text-primary" />
                  PT
                </label>
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={esicEnabled} onChange={(e) => setEsicEnabled(e.target.checked)} className="h-4 w-4 rounded border-border text-primary" />
                  ESIC
                </label>
              </div>
            </div>

            <div className="sm:col-span-2 grid gap-2 rounded-lg border border-border bg-muted/30 p-3">
              <Label>KYC documents <span className="text-xs font-normal text-muted-foreground">(optional, can also be added later on Edit)</span></Label>
              <div className="grid gap-2 sm:grid-cols-2">
                <div>
                  <Label className="mb-1 block text-xs">Aadhaar file</Label>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp,application/pdf"
                    onChange={(e) => setAadhaarFile(e.target.files?.[0] ?? null)}
                    className="text-sm"
                  />
                  {aadhaarFile ? (
                    <p className="mt-1 truncate text-xs text-muted-foreground">{aadhaarFile.name}</p>
                  ) : null}
                </div>
                <div>
                  <Label className="mb-1 block text-xs">PAN file</Label>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp,application/pdf"
                    onChange={(e) => setPanFile(e.target.files?.[0] ?? null)}
                    className="text-sm"
                  />
                  {panFile ? (
                    <p className="mt-1 truncate text-xs text-muted-foreground">{panFile.name}</p>
                  ) : null}
                </div>
              </div>
            </div>

            {err ? (
              <p className="sm:col-span-2 text-sm text-destructive">{err}</p>
            ) : null}
            {rejoin ? (
              <div className="sm:col-span-2 rounded-lg border border-primary/40 bg-primary/5 p-4 text-sm">
                <div className="font-medium">
                  {rejoin.name} ({rejoin.code}) worked here before
                  {rejoin.exit ? ` and left on ${rejoin.exit}` : ''}.
                </div>
                <p className="mt-1 text-muted-foreground">
                  Rejoin brings back their old record, with the same employee code, phone number and login, so
                  you don't create a duplicate. Their previous stint is kept on file. Update outlet, role and
                  salary on the next screen.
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
                    <Input type="date" value={rejoinDate} onChange={(e) => setRejoinDate(e.target.value)} />
                  </label>
                  <Button type="button" onClick={doRejoin} loading={rejoining}>
                    Rejoin {rejoin.code}
                  </Button>
                  <Button type="button" variant="ghost" onClick={() => setRejoin(null)}>
                    Cancel
                  </Button>
                </div>
              </div>
            ) : null}

            <div className="sm:col-span-2 flex items-center gap-2 pt-2">
              <Button type="submit" loading={busy}>
                Create employee
              </Button>
              <Button type="button" variant="ghost" onClick={() => navigate('/admin')}>
                Cancel
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </>
  )
}

function Field({
  label,
  required,
  children,
}: {
  label: string
  required?: boolean
  children: React.ReactNode
}) {
  return (
    <div className="space-y-2">
      <Label>
        {label} {required ? <span className="text-destructive">*</span> : null}
      </Label>
      {children}
    </div>
  )
}
