import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// 병렬 작업자는 MUNGS_API로 자기 전용 API 서버를 지정한다. 기본값은 체험 서버다.
const server = process.env.MUNGS_API ?? 'http://127.0.0.1:5188'

export default defineConfig({
  plugins: [react()],
  server: { proxy: { '/api': server, '/phone': server } },
})
