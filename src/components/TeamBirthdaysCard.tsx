import { format, parseISO } from 'date-fns'
import { Cake } from 'lucide-react'
import { Card, CardContent, CardTitle } from '@/components/ui/Card'
import { useTeamBirthdays } from '@/lib/announcements'

// Upcoming birthdays (next 7 days) on the staff home page. Hidden when
// there are none.
export default function TeamBirthdaysCard() {
  const { data: rows = [] } = useTeamBirthdays(7)
  if (!rows.length) return null
  return (
    <Card className="mt-4">
      <CardContent className="flex flex-col gap-3 p-5">
        <div className="flex items-center gap-2">
          <Cake className="h-5 w-5 text-pink-600" />
          <CardTitle>Upcoming birthdays</CardTitle>
        </div>
        <ul className="flex flex-col divide-y divide-border text-sm">
          {rows.map((b) => (
            <li key={b.employee_id} className="flex items-center justify-between gap-3 py-2">
              <div className="min-w-0">
                <div className="truncate font-medium">{b.full_name}</div>
                {b.outlet ? <div className="truncate text-xs text-muted-foreground">{b.outlet}</div> : null}
              </div>
              <div className="shrink-0 text-right">
                <div
                  className={`text-sm font-medium ${b.days_until === 0 ? 'text-pink-600' : 'text-foreground'}`}
                >
                  {b.days_until === 0 ? 'Today 🎂' : b.days_until === 1 ? 'Tomorrow' : format(parseISO(b.birthday), 'EEE d MMM')}
                </div>
              </div>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  )
}
