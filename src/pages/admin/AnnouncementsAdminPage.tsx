import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Send } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { PageHeader } from '@/components/layout/AppShell'
import { Card, CardContent, CardDescription, CardTitle } from '@/components/ui/Card'
import { Input } from '@/components/ui/Input'
import { Button } from '@/components/ui/Button'
import { useAnnouncements, usePostAnnouncement, useUpdateAnnouncement } from '@/lib/announcements'
import { AnnouncementCard } from '@/pages/me/AnnouncementsPage'

interface OutletOption {
  id: string
  display_name: string | null
}

// Admin → Announcements: post a company update to everyone or chosen
// outlets. Everyone it reaches gets a bell notification and a push (if they
// have the app); it also stays on their Announcements page.
export default function AnnouncementsAdminPage() {
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [everyone, setEveryone] = useState(true)
  const [outlets, setOutlets] = useState<string[]>([])
  const [pinned, setPinned] = useState(false)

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
  const list = useAnnouncements(100)
  const post = usePostAnnouncement()
  const update = useUpdateAnnouncement()

  const toggleOutlet = (id: string) =>
    setOutlets((o) => (o.includes(id) ? o.filter((x) => x !== id) : [...o, id]))

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!everyone && !outlets.length) {
      toast.error('Pick at least one outlet, or send to everyone.')
      return
    }
    try {
      const r = await post.mutateAsync({ title: title.trim(), body: body.trim(), outletIds: everyone ? null : outlets, pinned })
      toast.success(`Sent to ${r.recipients} staff`)
      setTitle('')
      setBody('')
      setPinned(false)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not post')
    }
  }

  return (
    <>
      <PageHeader title="Announcements" description="Send company updates to staff in the app" />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
        <Card className="h-fit">
          <CardContent className="flex flex-col gap-3 p-6">
            <CardTitle>New announcement</CardTitle>
            <form className="flex flex-col gap-3" onSubmit={submit}>
              <label className="flex flex-col gap-1 text-sm">
                Title
                <Input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Diwali bonus with November salary"
                  maxLength={120}
                  required
                />
              </label>
              <label className="flex flex-col gap-1 text-sm">
                Message
                <textarea
                  className="min-h-[120px] rounded-lg border border-border bg-surface p-3 text-sm"
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  placeholder="What do staff need to know?"
                />
              </label>
              <div className="flex flex-col gap-2 text-sm">
                Send to
                <div className="flex gap-2">
                  <AudienceButton active={everyone} onClick={() => setEveryone(true)}>
                    Everyone
                  </AudienceButton>
                  <AudienceButton active={!everyone} onClick={() => setEveryone(false)}>
                    Chosen outlets
                  </AudienceButton>
                </div>
                {!everyone ? (
                  <div className="flex flex-wrap gap-1.5">
                    {(outletsQ.data ?? []).map((o) => (
                      <button
                        key={o.id}
                        type="button"
                        onClick={() => toggleOutlet(o.id)}
                        className={`rounded-full border px-2.5 py-1 text-xs ${
                          outlets.includes(o.id)
                            ? 'border-primary bg-primary text-primary-foreground'
                            : 'border-border text-muted-foreground hover:bg-muted'
                        }`}
                      >
                        {o.display_name ?? o.id}
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={pinned} onChange={(e) => setPinned(e.target.checked)} />
                Pin to the top
              </label>
              <Button type="submit" loading={post.isPending} disabled={!title.trim()}>
                <Send className="h-4 w-4" /> Send
              </Button>
              <p className="text-xs text-muted-foreground">
                Staff get a bell notification, and a push on the phone app if they have it.
              </p>
            </form>
          </CardContent>
        </Card>

        <div className="flex flex-col gap-3">
          <CardDescription>Sent ({list.data?.length ?? 0})</CardDescription>
          {(list.data ?? []).map((a) => (
            <AnnouncementCard
              key={a.id}
              a={a}
              actions={
                <>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => update.mutate({ id: a.id, pinned: !a.pinned })}
                  >
                    {a.pinned ? 'Unpin' : 'Pin'}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      if (window.confirm('Remove this announcement? Staff will no longer see it.'))
                        update.mutate({ id: a.id, remove: true })
                    }}
                  >
                    Remove
                  </Button>
                </>
              }
            />
          ))}
        </div>
      </div>
    </>
  )
}

function AudienceButton({
  active,
  onClick,
  children,
}: {
  active: boolean
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-lg border px-3 py-1.5 text-sm ${
        active ? 'border-primary bg-primary/10 font-medium text-primary' : 'border-border text-muted-foreground'
      }`}
    >
      {children}
    </button>
  )
}
