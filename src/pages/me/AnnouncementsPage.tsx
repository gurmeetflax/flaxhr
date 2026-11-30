import { formatDistanceToNow } from 'date-fns'
import { Cake, Megaphone, Pin } from 'lucide-react'
import { PageHeader } from '@/components/layout/AppShell'
import { Card, CardContent, CardDescription } from '@/components/ui/Card'
import { useAnnouncements, type Announcement } from '@/lib/announcements'

// Company updates and birthday wishes, pinned first.
export default function AnnouncementsPage() {
  const q = useAnnouncements(100)
  const items = q.data ?? []
  return (
    <>
      <PageHeader title="Announcements" description="Company updates from Flax HR" />
      {q.isLoading ? (
        <Card>
          <CardContent className="p-6">
            <CardDescription>Loading…</CardDescription>
          </CardContent>
        </Card>
      ) : items.length === 0 ? (
        <Card>
          <CardContent className="p-6">
            <CardDescription>No announcements yet.</CardDescription>
          </CardContent>
        </Card>
      ) : (
        <div className="flex max-w-2xl flex-col gap-3">
          {items.map((a) => (
            <AnnouncementCard key={a.id} a={a} />
          ))}
        </div>
      )}
    </>
  )
}

export function AnnouncementCard({ a, actions }: { a: Announcement; actions?: React.ReactNode }) {
  const birthday = a.kind === 'birthday'
  const Icon = birthday ? Cake : Megaphone
  return (
    <Card className={a.pinned ? 'border-primary/40' : birthday ? 'border-pink-300/60' : undefined}>
      <CardContent className="flex gap-3 p-4">
        <div
          className={`grid h-9 w-9 shrink-0 place-items-center rounded-full ${
            birthday ? 'bg-pink-500/10 text-pink-600' : 'bg-primary/10 text-primary'
          }`}
        >
          <Icon className="h-4 w-4" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold">{a.title}</span>
            {a.pinned ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary">
                <Pin className="h-3 w-3" /> Pinned
              </span>
            ) : null}
          </div>
          {a.body ? <p className="mt-1 whitespace-pre-line text-sm text-foreground/90">{a.body}</p> : null}
          <div className="mt-2 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
            <span>{a.author}</span>
            <span>·</span>
            <span>{formatDistanceToNow(new Date(a.created_at), { addSuffix: true })}</span>
            <span>·</span>
            <span>{a.outlet_names?.length ? a.outlet_names.join(', ') : 'Everyone'}</span>
          </div>
          {actions ? <div className="mt-3 flex gap-2">{actions}</div> : null}
        </div>
      </CardContent>
    </Card>
  )
}
