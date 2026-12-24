import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync,mkdtempSync,rmSync,writeFileSync} from 'node:fs'
import {uniqueBases} from '../src/uniqueFilter.ts'
import {marketLimits} from '../marketLimits.mjs'
import {filterMarket} from '../filterMarket.mjs'
import {hour,rateLeague as league} from '../src/tradeRates.ts'

const cache={action:'filterCache',league}
function setup(t){
  mkdirSync('../.tmp',{recursive:true})
  const dir=mkdtempSync('../.tmp/filter-market-')
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  let now=Date.now()
  const calls=[],state={connected:true}
  const run=async(q,signal)=>{
    if(q.action==='status')return [200,state]
    calls.push(q)
    if(state.busy&&q.action==='whiteBase')return new Promise(resolve=>
      signal.addEventListener('abort',()=>resolve([502,{}])))
    if(state.error)return [429,{retryAfter:1800}]
    return [200,{...q,at:now,offers:(state.prices??[]).map((amount,seller)=>({amount,seller,indexed:now,unit:state.unit??"exalted"})),complete:false}]
  }
  const open=separate=>filterMarket(run,dir+'/cache.json',()=>now,separate,async()=>({league,nextUpdate:now+hour,chaos:{buy:3,at:now}}))
  return {open,state,calls,file:dir+'/cache.json',advance:ms=>now+=ms}
}
test('无页面时轮流采样，重启保留空结果、采样时间和选择的物等，关闭后停更',async t=>{
  const {open,calls,advance}=setup(t)
  let service=open()
  await service.tick()
  assert.equal(calls.length,0)
  const at=advance(30000)
  await Promise.all([service.tick(),service.tick()])
  assert.equal(calls.length,1)
  advance(30000)
  await service.tick()
  assert.deepEqual(calls.map(q=>q.action),['whiteBase','uniqueBase'])
  const {base,minLevel}=calls[0]
  const plan={unique:false,hours:6,targets:[[base,minLevel,true]]}
  await service.handle({...cache,plan})
  service=open()
  advance(4*hour)
  await service.tick()
  assert.equal(calls.length,2)
  const [,data]=await service.handle(cache)
  assert.equal(Object.values(data.white)[0].at,at)
  assert.equal(Object.keys(data.quotes).length,1)
  assert.deepEqual((await service.handle({...cache,league:'永久'}))[1].white,{})
  advance(hour)
  await service.tick()
  assert.deepEqual(calls[2],calls[0])
  await service.handle({...cache,plan:{...plan,targets:[]}})
  advance(24*hour)
  await service.tick()
  assert.equal(calls.length,3)
})
test('前台请求抢占后台，空闲一分钟才继续，冷却跨重启',async t=>{
  const {open,state,calls,advance}=setup(t)
  let service=open()
  state.busy=true
  advance(30000)
  const bg=service.tick()
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(calls.length,1)
  assert.equal((await service.handle({action:'search'}))[0],200)
  await bg
  state.busy=false
  advance(59000)
  await service.tick()
  assert.equal(calls.length,2)
  state.error=true
  advance(1000)
  await service.tick()
  assert.equal(calls.length,3)
  service=open()
  advance(1799000)
  await service.tick()
  assert.equal(calls.length,3)
  advance(1000)
  await service.tick()
  assert.equal(calls.length,4)
})
test('未连接、共享冷却和市集长窗口下不抢额度',async t=>{
  const {open,state,calls,advance}=setup(t)
  const service=open()
  state.connected=false
  advance(hour)
  await service.tick()
  state.connected=true
  state.retryAfter=180
  await service.tick()
  state.retryAfter=0
  advance(179000)
  await service.tick()
  assert.equal(calls.length,0)
  state.pacing={search:{wait:0,windows:[{max:100,seconds:3600,used:75}]}}
  advance(1000)
  await service.tick()
  advance(240000)
  await service.tick()
  assert.equal(calls.length,1)
})

test('搜索和详情独立限额时按各自窗口留出一半，不重复扣减',async t=>{
  const limits=marketLimits(2200)
  const observe=(route,name)=>limits.observe(route,{status:200,headers:new Headers({
    'x-rate-limit-policy':name,'x-rate-limit-ip':'600:10800:60','x-rate-limit-ip-state':'1:10800:0'
  })},0)
  observe('search','both')
  observe('fetch','both')
  assert.equal(limits.separateTradeQuotas(),false)
  observe('fetch','details')
  assert.equal(limits.separateTradeQuotas(),true)
  const {open,state,calls,advance}=setup(t)
  state.pacing=limits.status(60000)
  const service=open(limits.separateTradeQuotas)
  advance(30000)
  await service.tick()
  advance(35000)
  await service.tick()
  assert.equal(calls.length,1)
  advance(1000)
  await service.tick()
  assert.equal(calls.length,2)
})

test('低价白底跨重启停查，同底其他物等照查，等于门槛恢复',async t=>{
  const {open,state,calls,advance}=setup(t)
  let service=open()
  const plan={unique:false,hours:1,targets:[['双手巨剑',79,true],['双手巨剑',80,false]]}
  state.prices=[2,3,4]
  state.unit='chaos'
  await service.handle({...cache,plan})
  advance(hour)
  await service.tick()
  advance(8*24*hour)
  service=open()
  advance(hour)
  await service.tick()
  assert.deepEqual(calls.map(q=>q.minLevel),[79,80])
  advance(2*hour)
  await service.tick()
  assert.equal(calls.length,2)
  await service.handle({...cache,plan:{...plan,stopBelow:9}})
  await service.tick()
  assert.equal(calls[2].minLevel,79)
})

test('传奇低价跨重启跳过，旧方案默认 10 E，关闭停查后恢复',async t=>{
  const {open,advance,file,calls}=setup(t)
  const at=advance(9*24*hour)
  const plan={league,unique:true,hours:6,targets:[]}
  const samples=uniqueBases.map(({base})=>({base:base.name,league,at,offers:[],complete:false}))
  const low=samples.find(p=>p.base==='玻璃利片')
  Object.assign(low,{at:at-8*24*hour,complete:true,offers:[1,2,3].map((amount,seller)=>({amount,seller,name:'寒冬噬咬',unit:'exalted'}))})
  writeFileSync(file,JSON.stringify({plan,samples,attempts:[]}))
  const service=open()
  advance(hour)
  await service.tick()
  assert.equal(calls.length,0)
  assert.ok((await service.handle(cache))[1].quotes['Glass Shank'])
  await service.handle({...cache,plan:{...plan,uniqueStopBelow:0}})
  await service.tick()
  assert.equal(calls[0].base,low.base)
})

test('旧传奇混合通货缓存补算后直接停查，不续期',async t=>{
  const {open,advance,file,calls}=setup(t)
  const now=advance(6*hour),at=now-5*hour
  const plan={league,unique:true,hours:6,targets:[]}
  const samples=uniqueBases.map(({base})=>({base:base.name,league,at:now,offers:[],complete:false}))
  const low=samples.find(p=>p.base==='玻璃利片')
  Object.assign(low,{at,complete:true,offers:[1,2,3].map((amount,seller)=>({amount,seller,name:'寒冬噬咬',unit:'chaos'}))})
  writeFileSync(file,JSON.stringify({plan,samples,attempts:[]}))
  const service=open()
  advance(30000)
  await service.tick()
  assert.equal(calls.length,0)
  const cached=(await open().handle(cache))[1].quotes['Glass Shank']
  assert.equal(cached.at,at)
  assert.equal(cached.sampledE,3)
})
