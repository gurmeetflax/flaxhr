import { useRef, useState } from 'react'
import { Check, Pencil } from 'lucide-react'
import { toast } from 'sonner'
import { Card, CardContent, CardDescription, CardTitle } from '@/components/ui/Card'
import { Input } from '@/components/ui/Input'
import { Button } from '@/components/ui/Button'
import { LETTER_CSS } from '@/lib/documents'
import {
  WARNING_PLACEHOLDERS,
  useSaveWarningTemplate,
  useWarningTemplates,
  type WarningTemplate,
} from '@/lib/warnings'
import RichTextEditor, { type RichTextEditorHandle } from './RichTextEditor'

// Documents → Warning templates: the wording for each offence. A warning
// is issued from the employee's page; letters already issued keep their
// wording.
export default function WarningTemplatesTab() {
  const { data: templates = [] } = useWarningTemplates()
  const [id, setId] = useState('')
  const tpl = templates.find((t) => t.id === id) ?? templates[0]
  return (
    <div className="grid gap-4 lg:grid-cols-[260px_1fr]">
      <Card className="h-fit">
        <CardContent className="p-2">
          {templates.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setId(t.id)}
              className={`flex w-full flex-col rounded-md px-3 py-2 text-left text-sm ${t.id === tpl?.id ? 'bg-primary/10 text-primary' : 'hover:bg-muted'}`}
            >
              <span className={`font-medium ${t.is_active ? '' : 'line-through opacity-60'}`}>
                {t.title.replace(/^Warning:\s*/i, '')}
              </span>
            </button>
          ))}
        </CardContent>
      </Card>
      {tpl ? <Editor key={tpl.id} tpl={tpl} /> : null}
    </div>
  )
}

function Editor({ tpl }: { tpl: WarningTemplate }) {
  const save = useSaveWarningTemplate()
  const [editing, setEditing] = useState(false)
  const [title, setTitle] = useState(tpl.title)
  const [body, setBody] = useState(tpl.body)
  const [active, setActive] = useState(tpl.is_active)
  const editor = useRef<RichTextEditorHandle>(null)

  return (
    <Card>
      <CardContent className="flex flex-col gap-3 p-4 sm:p-6">
        {editing ? (
          <>
            <div className="grid gap-2 sm:grid-cols-[1fr_auto] sm:items-end">
              <label className="flex flex-col gap-1 text-xs text-muted-foreground">
                Title
                <Input value={title} onChange={(e) => setTitle(e.target.value)} />
              </label>
              <label className="flex h-10 items-center gap-2 text-sm">
                <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} /> In use
              </label>
            </div>
            <div className="flex flex-col gap-1">
              <span className="text-xs text-muted-foreground">
                Click to insert details where the cursor is; they fill in for each warning:
              </span>
              <div className="flex flex-wrap gap-1">
                {WARNING_PLACEHOLDERS.map((p) => (
                  <button
                    key={p.key}
                    type="button"
                    title={`Inserts {{${p.key}}}`}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => editor.current?.insertText(`{{${p.key}}}`)}
                    className="rounded-full border border-border bg-surface px-2 py-0.5 text-xs hover:border-primary"
                  >
                    + {p.label}
                  </button>
                ))}
              </div>
            </div>
            <RichTextEditor ref={editor} initialHtml={tpl.body} onChange={setBody} />
            <div className="flex flex-wrap gap-2">
              <Button
                loading={save.isPending}
                onClick={async () => {
                  try {
                    await save.mutateAsync({ id: tpl.id, title, body, is_active: active })
                    toast.success('Saved')
                    setEditing(false)
                  } catch (e) {
                    toast.error(e instanceof Error ? e.message : 'Save failed')
                  }
                }}
              >
                <Check className="h-4 w-4" /> Save
              </Button>
              <Button
                variant="ghost"
                onClick={() => {
                  setEditing(false)
                  setTitle(tpl.title)
                  setBody(tpl.body)
                  setActive(tpl.is_active)
                }}
              >
                Cancel
              </Button>
            </div>
          </>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle>{tpl.title}</CardTitle>
                <CardDescription>{tpl.is_active ? 'In use' : 'Not in use'}</CardDescription>
              </div>
              <Button variant="outline" onClick={() => setEditing(true)}>
                <Pencil className="h-4 w-4" /> Edit wording
              </Button>
            </div>
            <div className="overflow-x-auto rounded-lg border border-border bg-zinc-100 p-3">
              <style>{LETTER_CSS}</style>
              <div className="letter mx-auto shadow-sm" dangerouslySetInnerHTML={{ __html: tpl.body }} />
            </div>
          </>
        )}
        <p className="text-xs text-muted-foreground">
          Words in {'{{ }}'} fill in when a warning is issued. "What happens next" changes with the level: first,
          second or final warning. Starter wording: have it reviewed by your lawyer before relying on it.
        </p>
      </CardContent>
    </Card>
  )
}
