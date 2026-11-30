import { PushNotifications } from '@capacitor/push-notifications'
import { App as CapApp } from '@capacitor/app'
import { supabase } from '@/lib/supabase'
import { IS_NATIVE, NATIVE_PLATFORM } from '@/lib/native'

// Register with Firebase Cloud Messaging (Android) or APNs (iOS), send
// the resulting token to the DB so backend workers can push to this
// device. Idempotent — safe to call on every launch.
//
// Called from AuthProvider after a session is established.

let registered = false

export async function registerPushIfPossible(): Promise<void> {
  if (!IS_NATIVE) {
    // Browser: keep the subscription fresh once notifications are allowed.
    if (webSupported() && Notification.permission === 'granted') await subscribeWeb().catch(() => {})
    return
  }
  if (registered) return
  if (NATIVE_PLATFORM !== 'android' && NATIVE_PLATFORM !== 'ios') return

  const perm = await PushNotifications.checkPermissions()
  if (perm.receive === 'denied') return
  if (perm.receive !== 'granted') {
    const req = await PushNotifications.requestPermissions()
    if (req.receive !== 'granted') return
  }

  return new Promise((resolve) => {
    const unsubReg = PushNotifications.addListener('registration', async (token) => {
      registered = true
      try {
        const appInfo = await CapApp.getInfo().catch(() => null)
        await supabase.rpc('register_device_token', {
          p_token: token.value,
          p_platform: NATIVE_PLATFORM,
          p_device_model: null,
          p_app_version: appInfo?.version ?? null,
        })
      } catch (e) {
        console.warn('[push] failed to save device token', e)
      } finally {
        unsubReg.then((h) => h.remove())
        resolve()
      }
    })
    PushNotifications.addListener('registrationError', (err) => {
      console.warn('[push] registration error', err)
      unsubReg.then((h) => h.remove())
      resolve()
    })
    PushNotifications.register().catch(() => resolve())
  })
}

export type PushPermission = 'granted' | 'denied' | 'prompt' | 'unsupported'

// Where push stands on this device. Browsers (hr.flaxfoods.in in Chrome) get
// 'unsupported': push only works in the installed app.
export async function getPushPermission(): Promise<PushPermission> {
  if (!IS_NATIVE) {
    if (!webSupported()) return 'unsupported'
    const p = Notification.permission
    return p === 'granted' ? 'granted' : p === 'denied' ? 'denied' : 'prompt'
  }
  if (NATIVE_PLATFORM !== 'android' && NATIVE_PLATFORM !== 'ios') return 'unsupported'
  try {
    const p = await PushNotifications.checkPermissions()
    if (p.receive === 'granted') return 'granted'
    if (p.receive === 'denied') return 'denied'
    return 'prompt'
  } catch {
    return 'unsupported'
  }
}

// Ask (again) and register the device. Android only shows its dialog while
// the person hasn't blocked notifications; after that it must be switched on
// in the phone's settings, and this returns 'denied'.
export async function enablePush(): Promise<PushPermission> {
  if (!IS_NATIVE) {
    if (!webSupported()) return 'unsupported'
    const p = await Notification.requestPermission().catch(() => 'default' as NotificationPermission)
    if (p !== 'granted') return p === 'denied' ? 'denied' : 'prompt'
    await subscribeWeb()
    return 'granted'
  }
  const now = await getPushPermission()
  if (now === 'unsupported' || now === 'denied') return now
  if (now === 'prompt') {
    const req = await PushNotifications.requestPermissions().catch(() => null)
    if (req?.receive !== 'granted') return req?.receive === 'denied' ? 'denied' : 'prompt'
  }
  registered = false
  await registerPushIfPossible()
  return 'granted'
}

// ---------- Web Push (staff using hr.flaxfoods.in in their phone's browser) ----------
// Chrome on Android supports it; an iPhone only once the site is added to
// the Home Screen. The service worker shows the notification (public/push-sw.js).
export function webSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  )
}

function b64urlToBytes(s: string): Uint8Array<ArrayBuffer> {
  const pad = '='.repeat((4 - (s.length % 4)) % 4)
  const bin = atob((s + pad).replace(/-/g, '+').replace(/_/g, '/'))
  const out = new Uint8Array(new ArrayBuffer(bin.length))
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

async function subscribeWeb(): Promise<void> {
  const { data } = await supabase.from('v_app_settings').select('value').eq('key', 'web_push_public_key').maybeSingle()
  const key = typeof data?.value === 'string' ? data.value : null
  if (!key) return
  const reg = await navigator.serviceWorker.ready
  const sub =
    (await reg.pushManager.getSubscription()) ??
    (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64urlToBytes(key) }))
  await supabase.rpc('register_device_token', {
    p_token: JSON.stringify(sub),
    p_platform: 'web',
    p_device_model: null,
    p_app_version: null,
  })
}
