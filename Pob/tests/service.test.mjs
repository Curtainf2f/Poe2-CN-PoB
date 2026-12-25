import test from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {spawn} from 'node:child_process'
import {createServer} from 'node:net'
import {rmSync} from 'node:fs'
import {restartLocal,restartService} from '../assistant/service.ts'
import {serviceControl} from '../serviceControl.ts'

test('本机重启只替换项目服务，保持托盘控制管道，旧请求不能重放',async t=>{
  for(const args of [{port:5173},{pid:1},{command:'anything'}])assert.equal(restartService.inputSchema.safeParse(args).success,false)
  const probe=createServer().listen(0,'127.0.0.1')
  await once(probe,'listening')
  const {port}=probe.address()
  await new Promise(resolve=>probe.close(resolve))
  const control=serviceControl(port)
  const server=spawn(process.execPath,['server.mjs','--tray','--port='+port],{windowsHide:true,timeout:60000})
  const exit=once(server,'exit')
  t.after(()=>{
    server.stdin.end()
    rmSync(control.path,{force:true})
  })
  let log=''
  server.stderr.on('data',chunk=>{log+=chunk})
  assert.ok(await Promise.race([once(server.stdout,'data').then(()=>true),exit.then(()=>false)]),log)
  const health=async()=> (await fetch(control.origin+'/health')).headers.get('x-pob-instance')
  const before=await health()
  assert.ok(before)
  const signal=AbortSignal.timeout(30000)
  await assert.rejects(restartLocal({...control,project:'other'},signal),/另一份/)
  assert.equal(await health(),before)
  const restart=()=>restartLocal(control,signal)
  const request=globalThis.fetch
  let probes=0
  const probeRequest=t.mock.method(globalThis,'fetch',async (...args)=>{
    if(++probes===2)throw new TypeError('fetch failed',{cause:{code:'ECONNRESET'}})
    return request(...args)
  })
  assert.deepEqual(await restart(),{action:'restarted',healthy:true,url:control.origin+'/'})
  probeRequest.mock.restore()
  assert.ok(probes>=3)
  const after=await health()
  assert.notEqual(after,before)
  assert.equal((await fetch(control.origin+'/api/restart',{method:'POST'})).status,404)
  assert.equal((await restart()).healthy,true)
  assert.notEqual(await health(),after)
  server.stdin.end()
  assert.deepEqual(await exit,[0,null],log)
})
