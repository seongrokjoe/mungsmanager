// 검토 인스턴스 앞단 프록시: 외부 터널 → 127.0.0.1:<listen> → 127.0.0.1:<target>(검토용 Mungs 서버).
// 서버의 같은 출처 검사(Origin == scheme://host)를 통과시키기 위해, Origin이 승인된 검토 주소(REVIEW_ORIGIN)와
// 정확히 같을 때만 Origin을 내부 주소로 바꾼다. 다른 Origin은 그대로 넘겨 서버가 403으로 막는다.
// 사용: REVIEW_ORIGIN=https://xxx.trycloudflare.com node scripts/review-proxy.mjs [listen=5390] [target=5392]
import { createServer, request } from 'node:http'

const listen = Number(process.argv[2] || 5390)
const target = Number(process.argv[3] || 5392)
const allowed = (process.env.REVIEW_ORIGIN || '').replace(/\/$/, '').toLowerCase()
const inner = `127.0.0.1:${target}`

createServer((req, res) => {
  const headers = { ...req.headers, host: inner }
  const origin = String(req.headers.origin || '').toLowerCase()
  if (origin && allowed && origin === allowed) headers.origin = `http://${inner}`
  delete headers['x-forwarded-for']
  const up = request({ host: '127.0.0.1', port: target, method: req.method, path: req.url, headers }, r => {
    res.writeHead(r.statusCode || 502, r.headers)
    r.pipe(res)
  })
  up.on('error', () => { if (!res.headersSent) res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('검토 서버에 연결하지 못했어요.') })
  req.pipe(up)
}).listen(listen, '127.0.0.1', () => console.log(`review-proxy: 127.0.0.1:${listen} -> ${inner}, origin ${allowed || '(없음)'}`))
