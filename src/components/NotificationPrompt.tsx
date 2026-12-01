import { useCallback, useEffect, useState } from 'react'
import { App as CapApp } from '@capacitor/app'
import { BellRing, X } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { enablePush, getPushPermission, type PushPermission } from '@/lib/push'
import { IS_NATIVE } from '@/lib/native'

// Keeps asking staff (phone app, or Chrome on their phone) to allow
// notifications until they do:
// shown on every open and every return to the app, and "Later" only hides it
// for the rest of the day. Attendance alerts, announcements and birthday
// wishes arrive even when the app is closed, but only once this is on.
const SNOOZE_KEY = 'notif-prompt-snoozed'
const today = () => new Date().toISOString().slice(0, 10)

export default function NotificationPrompt() {
  const [perm, setPerm] = useState<PushPermission>('unsupported')
  const [snoozed, setSnoozed] = useState(() => {
    try {
      return localStorage.getItem(SNOOZE_KEY) === today()
    } catch {
      return false
    }
  })
  const [busy, setBusy] = useState(false)

  const check = useCallback(() => {
    getPushPermission().then(setPerm)
  }, [])

  useEffect(() => {
    check()
    if (!IS_NATIVE) {
      const onVis = () => document.visibilityState === 'visible' && check()
      document.addEventListener('visibilitychange', onVis)
      return () => document.removeEventListener('visibilitychange', onVis)
    }
    const sub = CapApp.addListener('appStateChange', (s) => {
      if (s.isActive) check()
    })
    return () => {
      sub.then((h) => h.remove())
    }
  }, [check])

  if (perm === 'granted' || perm === 'unsupported' || snoozed) return null

  const later = () => {
    try {
      localStorage.setItem(SNOOZE_KEY, today())
    } catch {
      /* storage blocked */
    }
    setSnoozed(true)
  }
  const turnOn = async () => {
    setBusy(true)
    try {
      setPerm(await enablePush())
    } finally {
      setBusy(false)
    }
  }

  return (
    <div
      className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-surface p-3 shadow-[0_-4px_16px_rgba(0,0,0,0.08)] md:left-60"
      style={{ paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}
    >
      <div className="mx-auto flex max-w-3xl items-start gap-3">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-primary/15 text-primary">
          <BellRing className="h-5 w-5" />
        </span>
        <div className="flex-1 text-sm">
          <div className="font-semibold">Turn on notifications</div>
          {perm === 'denied' && !IS_NATIVE ? (
            <p className="text-muted-foreground">
              Notifications are blocked for this site. In Chrome, tap the <b>lock icon</b> next to the address
              → <b>Permissions</b> → <b>Notifications</b> → <b>Allow</b>, then reload. You'll get attendance
              alerts, announcements and birthday wishes even when Chrome is closed.
            </p>
          ) : perm === 'denied' ? (
            <p className="text-muted-foreground">
              Notifications are blocked for Flax HR. Open your phone's <b>Settings → Apps → Flax HR →
              Notifications</b> and switch them on, so you get attendance alerts, announcements and
              birthday wishes even when the app is closed.
            </p>
          ) : (
            <p className="text-muted-foreground">
              Get your attendance alerts, announcements and birthday wishes, even when the app is closed.
            </p>
          )}
          {perm === 'prompt' ? (
            <Button size="sm" className="mt-2" onClick={turnOn} loading={busy}>
              Allow notifications
            </Button>
          ) : null}
        </div>
        <button type="button" onClick={later} className="rounded p-1 text-muted-foreground hover:bg-muted" aria-label="Later">
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  )
}
