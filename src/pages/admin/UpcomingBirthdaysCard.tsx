import { format, parseISO } from 'date-fns'
import { Cake } from 'lucide-react'
import { Card, CardContent, CardDescription, CardTitle } from '@/components/ui/Card'
import { useUpcomingBirthdays } from '@/lib/announcements'

// HR dashboard: birthdays in the next 14 days, so a gift can be arranged.
// The HR WhatsApp group also gets a heads-up 3 days before and on the day.
export default function UpcomingBirthdaysCard() {
  const q = useUpcomingBirthdays(14)
  const rows = q.data ?? []
  return (
    <Card>
      <CardContent className="flex flex-col gap-3 p-6">
        <div className="flex items-center gap-2">
          <Cake className="h-5 w-5 text-pink-600" />
          <CardTitle>Upcoming birthdays</CardTitle>
        </div>
        <CardDescription>Next 14 days. Arrange gifts ahead: HR gets a WhatsApp 3 days before.</CardDescription>
        {q.isLoading ? (
          <CardDescription>Loading…</CardDescription>
        ) : rows.length === 0 ? (
          <CardDescription>No birthdays in the next two weeks.</CardDescription>
        ) : (
          <ul className="flex flex-col divide-y divide-border text-sm">
            {rows.map((b) => (
              <li key={b.employee_id} className="flex items-center justify-between gap-3 py-2">
                <div className="min-w-0">
                  <div className="truncate font-medium">{b.full_name}</div>
                  <div className="truncate text-xs text-muted-foreground">
                    {[b.outlet, b.designation].filter(Boolean).join(' · ')} · turns {b.turning}
                  </div>
                </div>
                <div className="shrink-0 text-right">
                  <div className="text-sm">{format(parseISO(b.birthday), 'EEE d MMM')}</div>
                  <div
                    className={`text-xs font-medium ${
                      b.days_until === 0 ? 'text-pink-600' : b.days_until <= 3 ? 'text-amber-600' : 'text-muted-foreground'
                    }`}
                  >
                    {b.days_until === 0 ? 'Today 🎂' : b.days_until === 1 ? 'Tomorrow' : `in ${b.days_until} days`}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}
