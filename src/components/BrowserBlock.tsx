import { LogOut, Smartphone } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { Button } from '@/components/ui/Button'
import { useAppSetting } from '@/lib/appSettings'
import { useAuth, useHasRole } from '@/lib/auth'
import { IS_NATIVE } from '@/lib/native'

// Staff punch from their phone (browser or app), never from a computer:
// with "Block computer browsers for staff" on (Admin → Settings), the staff
// area on a computer shows this screen instead. Admin and HR keep their
// computers for the admin side.
//
// A phone in Chrome's "Desktop site" mode reports itself as a Linux PC, so
// the user agent alone isn't trusted: a touchscreen no bigger than a tablet
// also counts as a phone. This is a front-door rule; the selfie on every
// punch is what proves who punched.
function isPhoneOrTablet(): boolean {
  if (typeof navigator === 'undefined') return true
  const ua = navigator.userAgent
  if (/Android|iPhone|iPad|iPod|Mobile/i.test(ua)) return true
  const touch = (navigator.maxTouchPoints ?? 0) > 0
  const shortSide = Math.min(window.screen?.width ?? 0, window.screen?.height ?? 0)
  return touch && shortSide > 0 && shortSide <= 1100
}

export function useBrowserBlocked(): boolean {
  const isStaffOnly = !useHasRole(['admin', 'hr'])
  const { data: blocked = false } = useAppSetting<boolean>('desktop_login_blocked', false)
  return !IS_NATIVE && isStaffOnly && !!blocked && !isPhoneOrTablet()
}

export default function BrowserBlock() {
  const { signOut } = useAuth()
  const navigate = useNavigate()
  return (
    <div className="grid min-h-[100svh] place-items-center bg-background p-6">
      <div className="w-full max-w-md rounded-2xl border border-border bg-surface p-6 text-center shadow-sm">
        <span className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-primary/15 text-primary">
          <Smartphone className="h-7 w-7" />
        </span>
        <h1 className="mt-4 text-xl font-semibold">Please use your phone</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Punching in and your attendance work only on your own phone, with a selfie on every punch. Open
          hr.flaxfoods.in on your phone and log in with the same phone number and password.
        </p>
        <Button
          variant="ghost"
          size="sm"
          className="mt-5"
          onClick={async () => {
            await signOut()
            navigate('/login', { replace: true })
          }}
        >
          <LogOut className="h-4 w-4" /> Sign out
        </Button>
      </div>
    </div>
  )
}
