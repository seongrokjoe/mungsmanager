import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

// 병렬 작업자는 환경변수 MUNGS_API로 자기 전용 API 서버를 지정한다. 기본값은 체험 서버다.
export default defineConfig(({ mode }) => {
  const server = loadEnv(mode, '.', 'MUNGS_').MUNGS_API || 'http://127.0.0.1:5188'
  return {
    plugins: [react()],
    server: { proxy: { '/api': server, '/phone': server } },
  }
})
