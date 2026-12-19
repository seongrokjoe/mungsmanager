// 검토용 정적 서버: 디자인 시안(web/public/concepts)만 127.0.0.1에서 읽기 전용으로 제공한다.
// 앱, API, DB는 노출하지 않는다. 외부 링크는 cloudflared 임시 터널이 이 포트를 가리킨다.
// 사용: node scripts/review-share.mjs [포트=5199]
import { createServer } from 'node:http'
import { createReadStream, statSync } from 'node:fs'
import { join, normalize, extname, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = normalize(join(fileURLToPath(new URL('.', import.meta.url)), '..', 'web', 'public', 'concepts'))
const port = Number(process.argv[2] || 5199)
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.json': 'application/json; charset=utf-8' }

createServer((req, res) => {
  const headers = { 'X-Robots-Tag': 'noindex, nofollow', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' }
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, headers).end(); return }
  let path
  try { path = decodeURIComponent(new URL(req.url, 'http://x').pathname) } catch { res.writeHead(400, headers).end(); return }
  if (path === '/robots.txt') { res.writeHead(200, { ...headers, 'Content-Type': 'text/plain' }).end('User-agent: *\nDisallow: /\n'); return }
  let file = normalize(join(root, path))
  if (file !== root && !file.startsWith(root + sep)) { res.writeHead(403, headers).end(); return }
  try {
    let st = statSync(file)
    if (st.isDirectory()) {
      if (!path.endsWith('/')) { res.writeHead(301, { ...headers, Location: path + '/' }).end(); return }
      file = join(file, 'index.html'); st = statSync(file)
    }
    res.writeHead(200, { ...headers, 'Content-Type': types[extname(file)] || 'application/octet-stream', 'Content-Length': st.size })
    if (req.method === 'HEAD') res.end(); else createReadStream(file).pipe(res)
  } catch {
    res.writeHead(404, { ...headers, 'Content-Type': 'text/html; charset=utf-8' }).end('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><p style="font:16px sans-serif;padding:24px">아직 준비되지 않은 시안입니다. <a href="/">비교 첫 화면으로</a></p>')
  }
}).listen(port, '127.0.0.1', () => console.log(`review-share: http://127.0.0.1:${port}/ -> ${root}`))
