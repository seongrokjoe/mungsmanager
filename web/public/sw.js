// Never cache authenticated content, user activity or API responses.
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()))
self.addEventListener('fetch', event => {
  if (event.request.mode !== 'navigate') return
  event.respondWith(fetch(event.request).catch(() => new Response(
    '<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="theme-color" content="#F7F7F5"><title>MungsManager</title><body style="margin:0;min-height:100dvh;display:grid;place-items:center;background:#F7F7F5;color:#161817;font:15px/1.6 -apple-system,BlinkMacSystemFont,sans-serif;padding:calc(24px + env(safe-area-inset-top)) 20px calc(24px + env(safe-area-inset-bottom))"><main style="width:100%;max-width:360px;background:#FFFFFF;border:1px solid #E4E5E0;border-radius:14px;padding:28px 24px;text-align:center"><h1 style="margin:0 0 8px;font-size:22px;letter-spacing:-0.03em;color:#161817">Mungs<span style="font-weight:300;color:#5A605C;margin-left:3px">Manager</span></h1><p style="margin:0 0 20px;font-size:14px;color:#5A605C">공방 서버와의 연결을 확인해 주세요.<br>같은 Wi-Fi와 PC 서버 실행 상태를 확인한 뒤 다시 시도해 주세요.</p><a href="/" style="display:inline-flex;align-items:center;justify-content:center;min-height:44px;padding:10px 22px;background:#1B4332;color:#FFFFFF;text-decoration:none;border-radius:12px;font-weight:600;font-size:14px">다시 시도</a></main></body></html>',
    { headers: { 'Content-Type': 'text/html; charset=utf-8' } }
  )))
})

self.addEventListener('push', event => {
  let payload = {}
  if (event.data) {
    try {
      payload = event.data.json()
    } catch {
      payload = { title: 'MungsManager 알림', body: event.data.text() }
    }
  }
  const title = payload.title || 'MungsManager 알림'
  const body = payload.body || ''
  const data = {
    id: payload.id || '',
    screen: payload.screen || 'notifications',
    relatedId: payload.relatedId || '',
  }
  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      tag: data.id || undefined,
      data,
    })
  )
})

self.addEventListener('notificationclick', event => {
  event.notification.close()
  const data = event.notification.data || {}
  const screen = data.screen || 'notifications'
  const id = data.relatedId || ''
  const params = new URLSearchParams()
  if (screen) params.set('screen', screen)
  if (id) params.set('id', id)
  const targetUrl = '/?' + params.toString()

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(clientList => {
      for (const client of clientList) {
        if (client.url.startsWith(self.location.origin)) {
          client.postMessage({ type: 'mungs:navigate', screen, id })
          return client.focus()
        }
      }
      return self.clients.openWindow(targetUrl)
    })
  )
})
