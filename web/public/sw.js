// Never cache authenticated content, user activity or API responses.
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()))
self.addEventListener('fetch', event => {
  if (event.request.mode !== 'navigate') return
  event.respondWith(fetch(event.request).catch(() => new Response(
    '<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>MungsManager</title><body style="background:#F7F7F5;color:#161817;text-align:center;font:16px/1.6 -apple-system,BlinkMacSystemFont,sans-serif;padding:24vh 20px"><h1 style="margin:0 0 8px;font-size:24px;letter-spacing:-0.03em">Mungs<span style="font-weight:400;color:#5C625E;margin-left:4px">Manager</span></h1><p style="margin:0 0 24px;color:#5C625E">공방 서버와의 연결을 확인해 주세요.</p><a href="/" style="display:inline-block;padding:12px 22px;background:#1B4332;color:#FFFFFF;text-decoration:none;border-radius:12px;font-weight:600">다시 시도</a></body></html>',
    {headers:{'Content-Type':'text/html; charset=utf-8'}}
  )))
})
