import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { format } from 'date-fns'
import { AlertTriangle, Download, Eye, Pencil, Send, X } from 'lucide-react'
import { toast } from 'sonner'
import { Label } from '@/components/ui/Label'
import { Input } from '@/components/ui/Input'
import { Button } from '@/components/ui/Button'
import { openSignedPdf, useCancelRequest } from '@/lib/documents'
import {
  LEVEL_LABEL,
  renderWarningBody,
  suggestLevel,
  useIssueWarning,
  useWarningTemplates,
  useWarnings,
  warningLetterHtml,
  type WarningDraft,
  type WarningLevel,
  type WarningRow,
} from '@/lib/warnings'
import LetterPreview from './LetterPreview'
import RichTextEditor from './RichTextEditor'

const LEVEL_STYLE: Record<WarningLevel, string> = {
  verbal: 'bg-amber-500/10 text-amber-800',
  written: 'bg-orange-500/15 text-orange-800',
  final: 'bg-destructive/10 text-destructive',
}

function letterStatus(w: WarningRow): { label: string; style: string } {
  if (w.acknowledged_at || w.letter_status === 'signed')
    return { label: 'Acknowledged', style: 'bg-primary/10 text-primary' }
  if (w.letter_status === 'cancelled') return { label: 'Cancelled', style: 'bg-muted text-muted-foreground' }
  if (w.letter_status === 'viewed') return { label: 'Read, not acknowledged', style: 'bg-blue-500/10 text-blue-700' }
  if (w.letter_status === 'sent') return { label: 'Pending', style: 'bg-amber-500/10 text-amber-700' }
  return { label: 'Recorded', style: 'bg-muted text-muted-foreground' }
}

// Warning history for one employee, and issuing a new warning letter from
// an offence template.
export default function EmployeeWarningsCard({ employeeId }: { employeeId: string }) {
  const { data: history = [] } = useWarnings(employeeId)
  const { data: templates = [] } = useWarningTemplates()
  const issue = useIssueWarning()
  const cancel = useCancelRequest()
  const qc = useQueryClient()
  const active = templates.filter((t) => t.is_active)

  const [open, setOpen] = useState(false)
  const [tplId, setTplId] = useState('')
  const [level, setLevel] = useState<WarningLevel | ''>('')
  const [incident, setIncident] = useState(format(new Date(), 'yyyy-MM-dd'))
  const [details, setDetails] = useState('')
  const [body, setBody] = useState<string | null>(null)
  const [preview, setPreview] = useState<string | null>(null)
  const [editing, setEditing] = useState(false)

  const suggested = suggestLevel(history)
  const lvl: WarningLevel = level || suggested
  const tpl = active.find((t) => t.id === tplId) ?? null
  const draft: WarningDraft | null = tpl
    ? { employeeId, template: tpl, level: lvl, incidentDate: incident, details }
    : null
  const pendingLetter = history.some((w) => w.letter_status === 'sent' || w.letter_status === 'viewed')

  const reset = () => {
    setOpen(false)
    setTplId('')
    setLevel('')
    setDetails('')
    setBody(null)
    setPreview(null)
    setEditing(false)
  }

  // Any change to the form re-fills the letter from the template.
  const changed = <T,>(set: (v: T) => void) => (v: T) => {
    set(v)
    setBody(null)
    setPreview(null)
    setEditing(false)
  }

  const onPreview = async () => {
    if (!draft) return toast.error('Pick the offence.')
    if (!details.trim()) return toast.error('Write what happened.')
    try {
      const b = body ?? (await renderWarningBody(draft)).html
      setBody(b)
      setPreview(await warningLetterHtml(draft, b))
      setEditing(false)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Preview failed')
    }
  }

  const onEditDone = async () => {
    if (!draft || body == null) return
    setPreview(await warningLetterHtml(draft, body))
    setEditing(false)
  }

  const onIssue = async () => {
    if (!draft) return
    if (!details.trim()) return toast.error('Write what happened.')
    if (!confirm(`Issue a ${LEVEL_LABEL[lvl].toLowerCase()} to this employee? They will be notified.`)) return
    try {
      const b = body ?? (await renderWarningBody(draft)).html
      await issue.mutateAsync({ draft, body: b })
      toast.success('Warning issued. The employee will acknowledge it in the app.')
      reset()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not issue the warning')
    }
  }

  return (
    <div className="sm:col-span-2 grid gap-3 rounded-lg border border-border bg-muted/30 p-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 text-warning" />
          <Label>Warnings</Label>
          <span className="text-xs text-muted-foreground">
            {history.length ? `${history.length} on record` : 'None on record'}
          </span>
        </div>
        {!open ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => setOpen(true)}
            disabled={pendingLetter}
            title={pendingLetter ? 'Waiting for the last warning to be acknowledged' : undefined}
          >
            Issue warning
          </Button>
        ) : null}
      </div>

      {history.length ? (
        <ul className="divide-y divide-border rounded-md border border-border bg-surface text-sm">
          {history.map((w) => {
            const st = letterStatus(w)
            return (
              <li key={w.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                <span className="min-w-0">
                  <span className="font-medium">{w.title ?? w.offence ?? 'Warning'}</span>
                  <span className="block text-xs text-muted-foreground">
                    Issued {format(new Date(w.issued_at), 'd MMM yyyy')}
                    {w.incident_date ? ` · incident ${format(new Date(w.incident_date), 'd MMM')}` : ''}
                    {w.acknowledged_at ? ` · acknowledged ${format(new Date(w.acknowledged_at), 'd MMM')}` : ''}
                  </span>
                  {w.details ? <span className="block truncate text-xs">{w.details}</span> : null}
                </span>
                <span className="flex items-center gap-2">
                  <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${LEVEL_STYLE[w.severity]}`}>
                    {LEVEL_LABEL[w.severity]}
                  </span>
                  <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${st.style}`}>{st.label}</span>
                  {w.signed_pdf_path ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      aria-label="Download acknowledged letter"
                      onClick={() => openSignedPdf(w.signed_pdf_path!).catch((e) => toast.error(e.message))}
                    >
                      <Download className="h-4 w-4" />
                    </Button>
                  ) : null}
                  {w.sign_request_id && (w.letter_status === 'sent' || w.letter_status === 'viewed') ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      aria-label="Cancel letter"
                      title="Withdraw the letter (the warning stays on record)"
                      onClick={() => {
                        if (confirm('Withdraw this letter? The warning stays on record.'))
                          cancel.mutate(w.sign_request_id!, {
                            onSuccess: () => qc.invalidateQueries({ queryKey: ['warnings'] }),
                          })
                      }}
                    >
                      <X className="h-4 w-4" />
                    </Button>
                  ) : null}
                </span>
              </li>
            )
          })}
        </ul>
      ) : null}

      {open ? (
        <div className="grid gap-3 rounded-md border border-border bg-surface p-3">
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="flex flex-col gap-1 text-xs text-muted-foreground sm:col-span-2">
              Offence
              <select
                className="h-10 rounded-lg border border-border bg-surface px-2 text-sm text-foreground"
                value={tplId}
                onChange={(e) => changed(setTplId)(e.target.value)}
              >
                <option value="">Pick the offence…</option>
                {active.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title.replace(/^Warning:\s*/i, '')}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-xs text-muted-foreground">
              Level
              <select
                className="h-10 rounded-lg border border-border bg-surface px-2 text-sm text-foreground"
                value={lvl}
                onChange={(e) => changed(setLevel)(e.target.value as WarningLevel)}
              >
                {(['verbal', 'written', 'final'] as const).map((l) => (
                  <option key={l} value={l}>
                    {LEVEL_LABEL[l]}
                    {l === suggested ? ' (suggested)' : ''}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label className="flex flex-col gap-1 text-xs text-muted-foreground sm:w-48">
            Date of the incident
            <Input type="date" value={incident} onChange={(e) => changed(setIncident)(e.target.value)} />
          </label>
          <label className="flex flex-col gap-1 text-xs text-muted-foreground">
            What happened (goes into the letter)
            <textarea
              className="min-h-[80px] rounded-lg border border-border bg-surface p-2 text-sm text-foreground"
              placeholder="e.g. On 6 Dec you punched in and out within seconds at 11:16 PM without working a shift."
              value={details}
              onChange={(e) => changed(setDetails)(e.target.value)}
            />
          </label>
          <p className="text-xs text-muted-foreground">
            Suggested level from the last 12 months: <b>{LEVEL_LABEL[suggested]}</b>. The employee acknowledges the
            letter in the app; acknowledging means they received it, not that they agree.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" variant="outline" onClick={() => void onPreview()} disabled={!tpl}>
              <Eye className="h-4 w-4" /> Preview
            </Button>
            {preview && !editing ? (
              <Button type="button" size="sm" variant="outline" onClick={() => setEditing(true)}>
                <Pencil className="h-4 w-4" /> Edit this letter
              </Button>
            ) : null}
            <Button type="button" size="sm" onClick={() => void onIssue()} loading={issue.isPending} disabled={!tpl}>
              <Send className="h-4 w-4" /> Issue warning
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={reset}>
              Cancel
            </Button>
          </div>
          {editing && body != null ? (
            <div className="grid gap-2">
              <RichTextEditor initialHtml={body} onChange={setBody} />
              <div>
                <Button type="button" size="sm" onClick={() => void onEditDone()}>
                  Done editing
                </Button>
              </div>
            </div>
          ) : preview ? (
            <LetterPreview html={preview} />
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
