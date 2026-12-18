import { networkInterfaces } from 'node:os'
import { resolve } from 'node:path'
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'

const port = 5188
const addresses = []
if (!process.argv.includes('--local')) {
  for (const [adapter,entries] of Object.entries(networkInterfaces())) {
    if (/virtual|vEthernet|docker|VMware|WSL|Bluetooth/i.test(adapter)) continue
    for (const entry of entries ?? []) {
      if (entry.family !== 'IPv4' || entry.internal) continue
      const [a,b]=entry.address.split('.').map(Number)
      if (a===10 || a===192&&b===168 || a===172&&b>=16&&b<=31 || a===100&&b>=64&&b<=127&&/tailscale/i.test(adapter))
        addresses.push(entry.address)
    }
  }
}
addresses.sort((a,b)=>Number(a.startsWith('100.'))-Number(b.startsWith('100.')))
const urls=['127.0.0.1',...new Set(addresses)].map(ip=>'http://'+ip+':'+port)
const probe=createServer()
probe.on('error',()=>{
  console.error('5188 포트를 이미 사용 중입니다. 실행 중인 Mungs 창을 확인해 주세요.')
  process.exitCode=1
})
probe.listen(port,'127.0.0.1',()=>probe.close(()=>{
  const server=spawn('dotnet',['bin/Release/net10.0/Mungs.dll'],{
    cwd:resolve('server'),stdio:'inherit',
    env:{...process.env,ASPNETCORE_URLS:urls.join(';'),ASPNETCORE_WEBROOT:resolve('web/dist'),
      MUNGS_PHONE_IPS:addresses.join(','),Logging__LogLevel__Default:'Warning'}
  })
  console.log('MungsManager  ·  가상 데이터 체험\nPC  '+urls[0]+'\n휴대폰 연결  '+urls[0]+'/phone\n종료  Ctrl+C')
  process.on('SIGINT',()=>{ if(server.exitCode===null) server.kill('SIGINT') })
  server.on('exit',code=>{ process.exitCode=code??0 })
}))
