import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { format, parseISO, subMonths } from 'date-fns'
import { supabase } from '@/lib/supabase'
import {
  directorSignatureDataUrl,
  fillTemplate,
  letterHtml,
  loadDocContext,
  mergeData,
  type SignStatus,
} from '@/lib/documents'

// Warning letters: offence templates, issuing a warning (recorded in
// core.warnings and sent to the employee to acknowledge in the app) and
// the employee's warning history.

export type WarningLevel = 'verbal' | 'written' | 'final'

export const LEVEL_LABEL: Record<WarningLevel, string> = {
  verbal: 'First warning',
  written: 'Second warning',
  final: 'Final warning',
}

const CONSEQUENCE: Record<WarningLevel, string> = {
  verbal:
    'This first warning stays on your record for 12 months. If this happens again, you will receive a second warning.',
  written:
    'This is your second warning and stays on your record for 12 months. A further repeat will lead to a final warning.',
  final:
    'This is a final warning. Any repeat of this or other misconduct may lead to termination of your employment without further warning.',
}

export interface WarningTemplate {
  id: string
  offence: string
  title: string
  body: string
  is_active: boolean
  display_order: number
}

export interface WarningRow {
  id: string
  employee_id: string
  severity: WarningLevel
  offence: string | null
  title: string | null
  details: string | null
  incident_date: string | null
  issued_at: string
  acknowledged_at: string | null
  sign_request_id: string | null
  letter_status: SignStatus | null
  viewed_at: string | null
  signed_pdf_path: string | null
}

// Placeholders an offence template can use, on top of the usual ones.
export const WARNING_PLACEHOLDERS: { key: string; label: string }[] = [
  { key: 'name', label: 'Full name' },
  { key: 'employee_code', label: 'Employee code' },
  { key: 'designation', label: 'Designation' },
  { key: 'outlet', label: 'Outlet' },
  { key: 'warning_level', label: 'Warning level' },
  { key: 'incident_date', label: 'Incident date' },
  { key: 'details', label: 'What happened' },
  { key: 'consequence', label: 'What happens next' },
  { key: 'company_name', label: 'Company legal name' },
]

export function useWarningTemplates() {
  return useQuery<WarningTemplate[]>({
    queryKey: ['warning-templates'],
    queryFn: async () => {
      const { data, error } = await supabase
        .schema('core')
        .from('warning_templates')
        .select('id, offence, title, body, is_active, display_order')
        .order('display_order')
      if (error) throw error
      return (data ?? []) as WarningTemplate[]
    },
  })
}

export function useSaveWarningTemplate() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (t: Pick<WarningTemplate, 'id' | 'title' | 'body' | 'is_active'>) => {
      const { error } = await supabase
        .schema('core')
        .from('warning_templates')
        .update({ title: t.title, body: t.body, is_active: t.is_active, updated_at: new Date().toISOString() })
        .eq('id', t.id)
      if (error) throw error
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['warning-templates'] }),
  })
}

export function useWarnings(employeeId?: string) {
  return useQuery<WarningRow[]>({
    queryKey: ['warnings', employeeId ?? 'all'],
    queryFn: async () => {
      let q = supabase.from('v_warnings').select('*').order('issued_at', { ascending: false })
      if (employeeId) q = q.eq('employee_id', employeeId)
      const { data, error } = await q
      if (error) throw error
      return (data ?? []) as WarningRow[]
    },
  })
}

// The next level after the warnings of the last 12 months.
export function suggestLevel(history: WarningRow[]): WarningLevel {
  const since = subMonths(new Date(), 12).toISOString()
  const recent = history.filter((w) => w.issued_at >= since)
  if (recent.some((w) => w.severity === 'written' || w.severity === 'final')) return 'final'
  if (recent.length) return 'written'
  return 'verbal'
}

export interface WarningDraft {
  employeeId: string
  template: WarningTemplate
  level: WarningLevel
  incidentDate: string
  details: string
}

// The letter wording for one warning, filled in (no letterhead).
export async function renderWarningBody(d: WarningDraft) {
  const ctx = await loadDocContext(d.employeeId)
  const base = mergeData(ctx)
  const data: Record<string, string> = {
    ...base,
    outlet: ctx.employee.outlet_name ?? base.city,
    warning_level: LEVEL_LABEL[d.level].toLowerCase(),
    incident_date: d.incidentDate ? format(parseISO(d.incidentDate), 'd MMMM yyyy') : '',
    details: d.details.trim(),
    consequence: CONSEQUENCE[d.level],
  }
  return { ...fillTemplate(d.template.body, data), ctx, date: base.date }
}

// The full letter: letterhead, title, wording and signature blocks.
export async function warningLetterHtml(d: WarningDraft, body: string) {
  const ctx = await loadDocContext(d.employeeId)
  const sig = await directorSignatureDataUrl(ctx.entity)
  return letterHtml({
    entity: ctx.entity,
    title: `${d.template.title} (${LEVEL_LABEL[d.level]})`,
    body,
    date: format(new Date(), 'd MMMM yyyy'),
    directorSignatureDataUrl: sig,
    employeeName: ctx.employee.full_name,
    employeeBoxLabel: 'Received and acknowledged',
  })
}

async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

function friendly(message: string): string {
  if (message.includes('WARNING_OPEN'))
    return 'This employee has a warning letter they have not acknowledged yet. Wait for it, or cancel it, before issuing another.'
  if (message.includes('DETAILS_REQUIRED')) return 'Write what happened.'
  if (message.includes('FORBIDDEN')) return 'Only HR or the founder can issue warnings.'
  return message
}

export function useIssueWarning() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ draft, body }: { draft: WarningDraft; body: string }) => {
      const html = await warningLetterHtml(draft, body)
      const title = `${draft.template.title} (${LEVEL_LABEL[draft.level]})`
      const { error } = await supabase.rpc('issue_warning', {
        p_employee: draft.employeeId,
        p_template: draft.template.id,
        p_severity: draft.level,
        p_incident_date: draft.incidentDate || null,
        p_details: draft.details.trim(),
        p_title: title,
        p_html: html,
        p_sha256: await sha256Hex(html),
      })
      if (error) throw new Error(friendly(error.message))
      // Best-effort phone notification; the letter is already issued.
      const { data: u } = await supabase
        .schema('core')
        .from('employees')
        .select('user_id')
        .eq('id', draft.employeeId)
        .single()
      if (u?.user_id) {
        void supabase.functions
          .invoke('push-send', {
            body: {
              user_ids: [u.user_id],
              title: 'A letter from HR',
              body: 'Open Flax HR → Documents to read and acknowledge it.',
              data: { path: '/me/documents' },
            },
          })
          .catch(() => undefined)
      }
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['warnings'] })
      qc.invalidateQueries({ queryKey: ['sign-requests'] })
    },
  })
}
