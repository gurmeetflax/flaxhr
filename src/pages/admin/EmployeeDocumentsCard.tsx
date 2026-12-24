import { useState } from 'react'
import { format } from 'date-fns'
import { Download, Eye, FileSignature, Pencil, RotateCcw, Send, X } from 'lucide-react'
import { toast } from 'sonner'
import { Label } from '@/components/ui/Label'
import { Input } from '@/components/ui/Input'
import { Button } from '@/components/ui/Button'
import {
  openSignedPdf,
  directorSignatureDataUrl,
  loadDocContext,
  renderBody,
  renderForEmployee,
  useCancelRequest,
  useSendDocuments,
  useSignRequests,
  useTemplates,
  type DocTemplate,
  type SignStatus,
} from '@/lib/documents'
import LetterPreview from './LetterPreview'
import RichTextEditor from './RichTextEditor'

const STATUS_STYLE: Record<SignStatus, string> = {
  sent: 'bg-amber-500/10 text-amber-700',
  viewed: 'bg-blue-500/10 text-blue-700',
  signed: 'bg-primary/10 text-primary',
  declined: 'bg-destructive/10 text-destructive',
  cancelled: 'bg-muted text-muted-foreground',
}

// Send documents to one employee for signing, and see their status.
export default function EmployeeDocumentsCard({ employeeId }: { employeeId: string }) {
  const { data: templates = [] } = useTemplates()
  const { data: requests = [] } = useSignRequests({ employeeId })
  const send = useSendDocuments()
  const cancel = useCancelRequest()
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [joining, setJoining] = useState('')
  const [preview, setPreview] = useState<{
    tpl: DocTemplate
    html: string
    missing: string[]
    body: string
  } | null>(null)
  // Wording HR edited for this person only (template id -> filled body).
  const [edited, setEdited] = useState<Record<string, string>>({})
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')

  const active = templates.filter((t) => t.is_active)
  const open = new Set(
    requests.filter((r) => r.status === 'sent' || r.status === 'viewed').map((r) => r.kind),
  )
  const chosen = active.filter((t) => picked.has(t.id))

  const toggle = (id: string) =>
    setPicked((p) => {
      const n = new Set(p)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })

  const joinFor = (t: DocTemplate) => (t.kind === 'offer_letter' && joining ? joining : undefined)

  const onPreview = async (t: DocTemplate, bodyOverride?: string) => {
    try {
      const ctx = await loadDocContext(employeeId)
      const sig = await directorSignatureDataUrl(ctx.entity)
      const own = bodyOverride ?? edited[t.id]
      const r = renderForEmployee(t, ctx, sig, joinFor(t), own)
      const body = own ?? renderBody(t, ctx, joinFor(t)).body
      setPreview({ tpl: t, html: r.html, missing: r.missing, body })
      setEditing(false)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Preview failed')
    }
  }

  const startEdit = () => {
    if (!preview) return
    setDraft(preview.body)
    setEditing(true)
  }

  const saveEdit = async () => {
    if (!preview) return
    setEdited((m) => ({ ...m, [preview.tpl.id]: draft }))
    setPicked((p) => new Set(p).add(preview.tpl.id))
    await onPreview(preview.tpl, draft)
    toast.success('Saved for this person. The template is unchanged.')
  }

  const resetEdit = async (t: DocTemplate) => {
    setEdited((m) => {
      const n = { ...m }
      delete n[t.id]
      return n
    })
    if (preview?.tpl.id === t.id) {
      try {
        const ctx = await loadDocContext(employeeId)
        const sig = await directorSignatureDataUrl(ctx.entity)
        const r = renderForEmployee(t, ctx, sig, joinFor(t))
        setPreview({ tpl: t, html: r.html, missing: r.missing, body: renderBody(t, ctx, joinFor(t)).body })
        setEditing(false)
      } catch {
        setPreview(null)
      }
    }
  }

  const onSend = async () => {
    try {
      const n = await send.mutateAsync({
        employeeId,
        templates: chosen,
        joiningDate: joining || undefined,
        bodies: edited,
      })
      toast.success(`${n} document${n === 1 ? '' : 's'} sent for signing`)
      setPicked(new Set())
      setEdited({})
      setPreview(null)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Send failed')
    }
  }

  return (
    <div className="sm:col-span-2 grid gap-3 rounded-lg border border-border bg-muted/30 p-3">
      <div className="flex items-center gap-2">
        <FileSignature className="h-4 w-4 text-primary" />
        <Label>Documents to sign</Label>
      </div>

      {requests.length ? (
        <ul className="divide-y divide-border rounded-md border border-border bg-surface text-sm">
          {requests.map((r) => (
            <li key={r.id} className="flex items-center justify-between gap-2 px-3 py-2">
              <span>
                <span className="font-medium">{r.title}</span>
                <span className="block text-xs text-muted-foreground">
                  Sent {format(new Date(r.sent_at), 'd MMM yyyy')}
                  {r.signed_at ? ` · signed ${format(new Date(r.signed_at), 'd MMM yyyy')}` : ''}
                  {r.sign_method === 'aadhaar' ? ' · Aadhaar eSign' : ' · in-app'}
                  {r.declined_reason ? ` · "${r.declined_reason}"` : ''}
                </span>
              </span>
              <span className="flex items-center gap-2">
                <span
                  className={`rounded-full px-2 py-0.5 text-xs font-medium capitalize ${STATUS_STYLE[r.status]}`}
                >
                  {r.status}
                </span>
                {r.signed_pdf_path ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    aria-label="Download signed PDF"
                    onClick={() => openSignedPdf(r.signed_pdf_path!).catch((e) => toast.error(e.message))}
                  >
                    <Download className="h-4 w-4" />
                  </Button>
                ) : null}
                {r.status === 'sent' || r.status === 'viewed' ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    aria-label="Cancel"
                    onClick={() => cancel.mutate(r.id)}
                  >
                    <X className="h-4 w-4" />
                  </Button>
                ) : null}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-xs text-muted-foreground">Nothing sent yet.</p>
      )}

      <div className="grid gap-1.5">
        {active.map((t) => {
          const isOpen = open.has(t.kind)
          return (
            <label
              key={t.id}
              className={`flex items-center justify-between gap-2 text-sm ${isOpen ? 'opacity-50' : ''}`}
            >
              <span className="flex items-center gap-2">
                <input
                  type="checkbox"
                  disabled={isOpen}
                  checked={picked.has(t.id)}
                  onChange={() => toggle(t.id)}
                />
                {t.title}
                <span className="text-xs text-muted-foreground">
                  {t.sign_method === 'aadhaar' ? 'Aadhaar eSign' : 'in-app'}
                  {isOpen ? ' · already waiting' : ''}
                </span>
                {edited[t.id] ? (
                  <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-xs text-amber-800">
                    Edited for this person
                  </span>
                ) : null}
              </span>
              <span className="flex items-center">
                {edited[t.id] ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={(e) => {
                      e.preventDefault()
                      void resetEdit(t)
                    }}
                    title="Use the template wording again"
                  >
                    <RotateCcw className="h-4 w-4" />
                  </Button>
                ) : null}
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={(e) => {
                    e.preventDefault()
                    void onPreview(t)
                  }}
                >
                  <Eye className="h-4 w-4" /> Preview / edit
                </Button>
              </span>
            </label>
          )
        })}
      </div>

      {chosen.some((t) => t.kind === 'offer_letter') ? (
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">
          Joining date for the offer letter
          <Input type="date" value={joining} onChange={(e) => setJoining(e.target.value)} />
        </label>
      ) : null}

      <div>
        <Button type="button" size="sm" disabled={!chosen.length} loading={send.isPending} onClick={onSend}>
          <Send className="h-4 w-4" /> Send {chosen.length || ''} for signing
        </Button>
      </div>

      {preview ? (
        <div className="grid gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm font-medium">
              {editing ? 'Editing' : 'Preview'}: {preview.tpl.title}
              {preview.missing.length ? (
                <span className="ml-2 text-xs text-amber-700">
                  Missing details: {preview.missing.join(', ')}
                </span>
              ) : null}
            </span>
            <span className="flex items-center gap-1">
              {editing ? (
                <>
                  <Button type="button" size="sm" onClick={() => void saveEdit()}>
                    Use this wording
                  </Button>
                  <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(false)}>
                    Cancel
                  </Button>
                </>
              ) : (
                <Button type="button" size="sm" variant="outline" onClick={startEdit}>
                  <Pencil className="h-4 w-4" /> Edit this letter
                </Button>
              )}
              <Button type="button" size="sm" variant="ghost" onClick={() => setPreview(null)} aria-label="Close">
                <X className="h-4 w-4" />
              </Button>
            </span>
          </div>
          {editing ? (
            <>
              <p className="text-xs text-muted-foreground">
                Changes apply to this person's letter only; the template stays as it is. The letterhead and
                signature blocks are added automatically.
              </p>
              <RichTextEditor key={preview.tpl.id} initialHtml={preview.body} onChange={setDraft} />
            </>
          ) : (
            <LetterPreview html={preview.html} />
          )}
        </div>
      ) : null}
    </div>
  )
}
