// Web Push for staff using Flax HR in their phone's browser. Loaded into the
// PWA service worker (vite.config.ts → workbox.importScripts), so it works
// even when the browser tab is closed. Payload: { title, body, data: { url } }.
self.addEventListener('push', (event) => {
  let d = {}
  try {
    d = event.data ? event.data.json() : {}
  } catch {
    d = { body: event.data ? event.data.text() : '' }
  }
  const url = (d.data && (d.data.url || d.data.path)) || '/me'
  event.waitUntil(
    self.registration.showNotification(d.title || 'Flax HR', {
      body: d.body || '',
      icon: '/flax-logo.png',
      badge: '/flax-logo.png',
      data: { url },
    }),
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = (event.notification.data && event.notification.data.url) || '/me'
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const c of list) {
        if ('focus' in c) {
          if ('navigate' in c) c.navigate(url).catch(() => {})
          return c.focus()
        }
      }
      return self.clients.openWindow(url)
    }),
  )
})
