// Never cache authenticated content, user activity or API responses.
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()))
self.addEventListener('fetch', event => {
  if (event.request.mode !== 'navigate') return
  event.respondWith(fetch(event.request).catch(() => new Response(
    '<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="theme-color" content="#F4F1EA"><title>MungsManager</title><body style="margin:0;min-height:100dvh;display:grid;place-items:center;background:#F4F1EA;color:#1F1D1A;font:15px/1.6 -apple-system,BlinkMacSystemFont,sans-serif;padding:calc(24px + env(safe-area-inset-top)) 20px calc(24px + env(safe-area-inset-bottom))"><main style="width:100%;max-width:380px;background:#F4F1EA;border-top:3px double #1F1D1A;border-bottom:1px solid #CFC8B8;padding:28px 8px;text-align:center"><h1 style="margin:0 0 10px;font-family:\'Noto Serif KR\',AppleMyungjo,Batang,Georgia,serif;font-size:26px;letter-spacing:-0.03em;color:#1F1D1A">Mungs<span style="font-weight:400;color:#5C564D;margin-left:4px;font-size:20px">Manager</span></h1><p style="margin:0 0 22px;font-size:14px;color:#5C564D">공방 서버와의 연결을 확인해 주세요.<br>같은 Wi-Fi와 PC 서버 실행 상태를 확인한 뒤 다시 시도해 주세요.</p><a href="/" style="display:inline-flex;align-items:center;justify-content:center;min-height:44px;padding:10px 24px;background:#1F1D1A;color:#F4F1EA;border:1px solid #1F1D1A;text-decoration:none;border-radius:0;font-weight:600;font-size:14px">다시 시도</a></main></body></html>',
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
