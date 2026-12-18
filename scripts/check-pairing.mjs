// Run against the local demo. Never print or store a QR token or session cookie.
import { createRequire } from 'node:module'
import assert from 'node:assert/strict'
import { networkInterfaces } from 'node:os'
const require=createRequire(new URL('../.tools/qrcheck/package.json',import.meta.url))
const { PNG }=require('pngjs')
const jsQR=require('jsqr')
const local='http://127.0.0.1:5188'
const addresses=Object.values(networkInterfaces()).flat().map(x=>x.address)
const page=await (await fetch(local+'/phone')).text()
const paths=[...page.matchAll(/src="(\/phone\/qr\/\d+)"/g)]
assert.ok(paths.length>0,'Private network required for pairing test')
for(const [,path] of paths){
  const png=PNG.sync.read(Buffer.from(await (await fetch(local+path)).arrayBuffer()))
  const qr=jsQR(new Uint8ClampedArray(png.data),png.width,png.height)
  assert.ok(qr)
  const url=new URL(qr.data)
  assert.ok(addresses.includes(url.hostname))
  assert.equal(url.pathname,'/connect')
  assert.equal(url.port,'5188')
  const base=url.origin
  const request=(path,cookie='',body)=>fetch(base+path,{
    headers:{cookie,origin:base,'content-type':'application/json'},
    method:body?'POST':'GET',body:body?JSON.stringify(body):undefined
  })
  assert.equal((await request('/')).status,403)
  assert.equal((await request('/connect')).status,200)
  const ticket={value:url.hash.slice(1)}
  const paired=await request('/connect','',ticket)
  assert.equal(paired.status,200)
  assert.equal((await request('/connect','',ticket)).status,403)
  const cookie=paired.headers.get('set-cookie').split(';')[0]
  assert.equal((await request('/phone',cookie)).status,403)
  assert.equal((await request('/',cookie)).status,200)
  assert.equal((await request('/api/state',cookie)).status,401)
  const login=await request('/api/login',cookie,{role:'staff',pin:'2222'})
  assert.equal(login.status,200)
  const cookies=cookie+'; '+login.headers.get('set-cookie').split(';')[0]
  const data=await (await request('/api/state',cookies)).json()
  assert.equal(data.plan.cost,0)
  assert.ok(data.workshop.ingredients.length)
  assert.equal((await request('/api/logout',cookies,{})).status,200)
  console.log('Pairing OK: local interface, one-time ticket, access controls, staff login, logout')
}
