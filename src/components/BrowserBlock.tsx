import { Download, LogOut, Smartphone } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { Button } from '@/components/ui/Button'
import { useAppSetting } from '@/lib/appSettings'
import { useAuth, useHasRole } from '@/lib/auth'
import { IS_NATIVE } from '@/lib/native'

// Staff must use the Flax HR app: in a browser the staff area shows this
// screen instead (Admin → Settings → "App-only login for staff"). Admin and HR
// keep the browser for the admin side. iPhones are let through until there is
// an iPhone app. This is a front-door rule, not a security boundary; selfies
// on every punch are what prove who punched.
const IS_IOS = typeof navigator !== 'undefined' && /iPhone|iPad|iPod/i.test(navigator.userAgent)

export function useBrowserBlocked(): boolean {
  const isStaffOnly = !useHasRole(['admin', 'hr'])
  const { data: blocked = false } = useAppSetting<boolean>('browser_login_blocked', false)
  return !IS_NATIVE && !IS_IOS && isStaffOnly && !!blocked
}

export default function BrowserBlock() {
  const { data: url = '' } = useAppSetting<string>('android_app_url', '')
  const { signOut } = useAuth()
  const navigate = useNavigate()
  return (
    <div className="grid min-h-[100svh] place-items-center bg-background p-6">
      <div className="w-full max-w-md rounded-2xl border border-border bg-surface p-6 text-center shadow-sm">
        <span className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-primary/15 text-primary">
          <Smartphone className="h-7 w-7" />
        </span>
        <h1 className="mt-4 text-xl font-semibold">Please use the Flax HR app</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Punching in, attendance and payslips now work only in the Flax HR app on your phone, with a selfie
          on every punch. Install the app and log in with the same phone number and password.
        </p>
        {url ? (
          <a href={url} target="_blank" rel="noreferrer" className="mt-5 block">
            <Button className="w-full">
              <Download className="h-4 w-4" /> Download the Flax HR app
            </Button>
          </a>
        ) : (
          <p className="mt-5 rounded-lg bg-muted/50 p-3 text-sm">Ask your manager or HR for the app.</p>
        )}
        <p className="mt-3 text-xs text-muted-foreground">
          If your phone asks, allow installing apps from this source, then open the downloaded file.
        </p>
        <Button
          variant="ghost"
          size="sm"
          className="mt-4"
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
