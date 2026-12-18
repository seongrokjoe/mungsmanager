// Never cache authenticated content, user activity or API responses.
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()))
self.addEventListener('fetch', event => {
  if (event.request.mode !== 'navigate') return
  event.respondWith(fetch(event.request).catch(() => new Response(
    '<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Mungs</title><body style="background:#f7f8f4;color:#125746;text-align:center;font:16px sans-serif;padding:25vh 15px"><h1>Mungs</h1><p>공방 서버와의 연결을 확인해 주세요.</p><a href="/">다시 시도</a></body></html>',
    {headers:{'Content-Type':'text/html; charset=utf-8'}}
  )))
})
