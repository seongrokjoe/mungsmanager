import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

// 병렬 작업자는 환경변수 MUNGS_API로 자기 전용 API 서버를 지정한다. 기본값은 체험 서버다.
// 서버는 Origin과 Host가 같은 요청만 변경을 허용하므로 개발 프록시가 두 값을 대상 서버로 맞춘다.
export default defineConfig(({ mode }) => {
  const target = loadEnv(mode, '.', 'MUNGS_').MUNGS_API || 'http://127.0.0.1:5188'
  const proxy = { target, changeOrigin: true, headers: { origin: target } }
  return {
    plugins: [react()],
    server: { proxy: { '/api': proxy, '/phone': proxy } },
  }
})
