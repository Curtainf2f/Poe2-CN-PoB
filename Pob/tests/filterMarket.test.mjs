import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync,mkdtempSync,rmSync,writeFileSync} from 'node:fs'
import {uniqueBases} from '../src/uniqueFilter.ts'
import {marketLimits} from '../marketLimits.mjs'
import {filterMarket} from '../filterMarket.mjs'
import {hour,rateLeague as league} from '../src/tradeRates.ts'

test('传奇底子按区保留历次最高挂牌中的低值，重启、空样本和涨价不覆盖',async t=>{
  const {open,state,advance}=setup(t)
  const query={action:'uniqueBase',league,base:'玻璃利片'}
  state.name='寒冬噬咬'
  const search=async(prices,region=league)=>{
    advance(8*24*hour)
    state.prices=prices
    return (await open().handle({...query,league:region}))[1]
  }
  assert.equal((await search([1,2,70])).lowestE,undefined)
  assert.equal((await search([60,65,70])).lowestE,70)
  assert.equal((await search([25,28,30])).lowestE,30)
  assert.equal((await search([])).lowestE,30)
  assert.equal((await search([1,2])).lowestE,30)
  const latest=await search([72,76,80])
  assert.equal(latest.lowestE,30)
  assert.equal(latest.offers[2].amount,80)
  assert.equal((await search([72,76,80],'永久')).lowestE,80)
})

const cache={action:'filterCache',league}
test('空闲补查每种白底仅一个有依据的低物等，低价停查、重启、关闭和仅关注均生效',async t=>{
  const {open,calls,state,advance}=setup(t)
  let service=open()
  const plan={unique:false,hours:6,targets:[['巨型护手',82,false],['帝金项链',82,false]],probe:'all'}
  await service.handle({...cache,plan})
  const tick=async price=>{
    state.prices=[price,price,price]
    advance(hour)
    await service.tick()
  }
  await tick(20)
  await tick(5)
  await tick(9)
  assert.deepEqual(calls.map(q=>[q.base,q.minLevel,q.lower]),[['巨型护手',82,undefined],['帝金项链',82,undefined],['巨型护手',79,true]])
  service=open()
  await tick(20)
  const [,book]=await service.handle(cache)
  assert.equal(book.white['Massive Mitts@>=79'].offers[0].amount,9)
  assert.equal(book.white['Massive Mitts@82'].offers[0].amount,20)
  assert.equal(calls.length,3)
  const input={action:'whiteBase',league,base:'时序权杖',lower:true,minLevel:79}
  await service.handle(input)
  await service.handle({...cache,plan:{...plan,targets:[],probe:'watched'}})
  advance(7*hour)
  await tick(20)
  assert.equal(calls.length,4)
  await service.handle({...cache,plan:{...plan,targets:[]}})
  await tick(20)
  assert.deepEqual(calls.slice(3),[input,input])
  await service.handle({...cache,plan:{...plan,targets:[],probe:undefined}})
  advance(7*hour)
  await tick(20)
  assert.equal(calls.length,5)
})
test('复查同底取覆盖最广的达标下限，更高物等有便宜替代时暂停补查',async t=>{
  const {open,advance,state,calls}=setup(t)
  const service=open()
  await service.handle({...cache,plan:{unique:false,hours:6,targets:[],probe:'all'}})
  const q={action:'whiteBase',league,base:'时序权杖',lower:true}
  state.prices=[30,30,30]
  for(const minLevel of [79,80,81])await service.handle({...q,minLevel})
  advance(5*hour)
  await service.tick()
  assert.deepEqual(calls.map(r=>r.minLevel),[79,80,81,79])
  advance(5*hour)
  state.prices=[3,4,5]
  await service.handle({action:'whiteBase',league,base:q.base,minLevel:82})
  advance(2*60000)
  await service.tick()
  assert.equal(calls.length,5)
})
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
    return [200,{...q,at:now,offers:(state.prices??[]).map((amount,seller)=>({amount,seller,indexed:now,unit:state.unit??"exalted",name:state.name})),complete:!!state.name,identifiedFloor:q.action==='uniqueBase'}]
  }
  const open=separate=>filterMarket(run,dir+'/cache.json',()=>now,separate,async()=>({league,nextUpdate:now+hour,chaos:{buy:3,at:now}}))
  return {open,state,calls,file:dir+'/cache.json',advance:ms=>now+=ms}
}
test('白装和传奇超过一周的样本重启后仍可分档，后台按刷新周期补查',async t=>{
  const {open,file,advance,calls}=setup(t)
  const at=advance(hour)
  const plan={league,unique:false,hours:6,targets:[['双手巨剑',82,true]]}
  const offers=[0,1,2].map(seller=>({seller,unit:'exalted',amount:50,indexed:at}))
  const samples=[{league,base:'双手巨剑',minLevel:82,at,offers},
    {league,base:'玻璃利片',at,offers:offers.map(o=>({...o,name:'寒冬噬咬'})),identifiedFloor:true,complete:true}]
  writeFileSync(file,JSON.stringify({plan,samples,attempts:[]}))
  advance(30*24*hour)
  const service=open()
  const [,saved]=await service.handle(cache)
  assert.equal(saved.white['Greatsword@82'].at,at)
  assert.equal(saved.quotes['Glass Shank'].at,at)
  advance(60000)
  await service.tick()
  assert.equal(calls[0].base,'双手巨剑')
})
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
  assert.equal(calls[0].chance,true)
  assert.equal(minLevel,1)
  const plan={unique:false,hours:6,targets:[],chance:[base]}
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
  await service.handle({...cache,plan:{...plan,chance:[]}})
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
test('只有市集全局档位控制后台轮换，仍按长窗口降速，不受旧方案的高频开关影响',async t=>{
  const {open,state,calls,advance}=setup(t)
  const service=open()
  const plan={unique:true,hours:6,targets:[],highFrequency:false}
  state.traffic={mode:'fast'}
  await service.handle({...cache,plan})
  advance(30000)
  await service.tick()
  advance(4999)
  await service.tick()
  assert.equal(calls.length,1)
  state.pacing={search:{wait:0,windows:[{max:600,seconds:10800,used:1}]}}
  advance(1)
  await service.tick()
  assert.equal(calls.length,2)
  state.pacing={}
  state.traffic.mode='normal'
  await service.handle({...cache,plan:{...plan,highFrequency:true}})
  advance(44999)
  await service.tick()
  assert.equal(calls.length,2)
  advance(1)
  await service.tick()
  advance(29000)
  await service.tick()
  assert.equal(calls.length,3)
  advance(1000)
  await service.tick()
  assert.equal(calls.length,4)
})

test('全局暂停、有前台请求、正在等待间隔时不提交后台任务，读状态不触发查价',async t=>{
  const {open,state,calls,advance}=setup(t)
  const service=open()
  for(const traffic of [{mode:'paused'},{mode:'fast',active:true},{mode:'normal',queued:1},{mode:'slow',wait:2}]){
    state.traffic=traffic
    advance(60000)
    await service.tick()
    await service.handle({action:'status'})
  }
  assert.equal(calls.length,0)
  state.traffic={mode:'slow'}
  await service.tick()
  advance(59999)
  await service.tick()
  assert.equal(calls.length,1)
  advance(1)
  await service.tick()
  assert.equal(calls.length,2)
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

test('旧后台计划合并做装档位，去掉不限物等的同底任务，只查机会石名单中的白装',async t=>{
  const {open,file,calls,advance}=setup(t)
  const plan={league,unique:false,hours:6,targets:[['双手巨剑',79,false],['双手巨剑',81,false],
    ['重革腰带',1,false],['握扣权杖',1,true]]}
  writeFileSync(file,JSON.stringify({plan,samples:[],attempts:[]}))
  const service=open()
  for(let i=0;i<3;i++){advance(60000);await service.tick()}
  assert.deepEqual(calls.map(q=>[q.base,q.minLevel]),[['握扣权杖',82],['双手巨剑',82]])
  await service.handle({...cache,plan:{...plan,chance:['重革腰带']}})
  advance(60000)
  await service.tick()
  assert.deepEqual(calls[2],{action:'whiteBase',league,base:'重革腰带',minLevel:1,chance:true})
})

test('后台用现有传奇报价跳过低于机会石成本的白装，成本更新后解除，旧 S/A 额外候选不再自动查',async t=>{
  const {open,file,calls,advance}=setup(t)
  const at=advance(hour)
  const plan={league,unique:false,hours:6,targets:[],chance:['真银咒符','玻璃利片'],orb:{at,buy:4,until:at+hour}}
  const samples=[{base:'真银咒符',league,at,identifiedFloor:true,complete:true,
    offers:[0,1,2].map(seller=>({name:'落刃时刻',seller,unit:'exalted',amount:3}))}]
  writeFileSync(file,JSON.stringify({plan,samples,attempts:[]}))
  const service=open()
  advance(60000)
  await service.tick()
  assert.equal(calls.length,0)
  advance(hour)
  await service.tick()
  assert.equal(calls.length,0)
  await service.handle({...cache,plan:{...plan,orb:{...plan.orb,buy:2}}})
  advance(60000)
  await service.tick()
  assert.deepEqual(calls,[{action:'whiteBase',league,base:'真银咒符',minLevel:1,chance:true}])
})
test('机会石白装按通用门槛跨重启停查，同底 82 做装价单独查询，降低门槛恢复',async t=>{
  const {open,state,calls,advance}=setup(t)
  let service=open()
  const plan={unique:false,hours:1,chance:['重革腰带'],targets:[['重革腰带',82,false]],stopBelow:15}
  state.prices=[11,12,13]
  await service.handle({...cache,plan})
  advance(hour)
  await service.tick()
  state.prices=[15,15,15]
  advance(hour)
  await service.tick()
  service=open()
  advance(2*hour)
  await service.tick()
  assert.deepEqual(calls.map(q=>q.minLevel),[1,82,82])
  await service.handle({...cache,plan:{...plan,stopBelow:12}})
  advance(60000)
  await service.tick()
  assert.deepEqual(calls[3],{action:'whiteBase',league,base:'重革腰带',minLevel:1,chance:true})
})
test('低价白底跨重启停查，同底其他物等照查，等于门槛恢复',async t=>{
  const {open,state,calls,advance}=setup(t)
  let service=open()
  const plan={unique:false,hours:1,targets:[['双手巨剑',82,true]]}
  state.prices=[2,3,4]
  state.unit='chaos'
  await service.handle({...cache,plan})
  advance(hour)
  await service.tick()
  advance(8*24*hour)
  service=open()
  await service.handle({...cache,plan:{...plan,targets:[['双手巨剑',83,true]]}})
  advance(hour)
  await service.tick()
  assert.deepEqual(calls.map(q=>q.minLevel),[82,83])
  advance(2*hour)
  await service.tick()
  assert.equal(calls.length,2)
  await service.handle({...cache,plan:{...plan,stopBelow:9}})
  await service.tick()
  assert.equal(calls[2].minLevel,82)
})

test('旧版最高价缓存不会阻止按低价重查',async t=>{
  const {open,advance,file,calls}=setup(t)
  const at=advance(hour)
  const plan={league,unique:true,hours:6,targets:[]}
  const samples=uniqueBases.map(({base})=>({base:base.name,league,at,identifiedFloor:true,offers:[],complete:false}))
  const old=samples.find(p=>p.base==='玻璃利片')
  delete old.identifiedFloor
  old.identifiedPeak=true
  Object.assign(old,{complete:true,sampledE:1,offers:[1,2,3].map((amount,seller)=>({amount,seller,name:'寒冬噬咬',unit:'exalted'}))})
  writeFileSync(file,JSON.stringify({plan,samples,attempts:[]}))
  const service=open()
  advance(30000)
  await service.tick()
  assert.equal(calls[0].base,old.base)
})

test('传奇低价跨重启跳过，旧方案默认 10 E，关闭停查后恢复',async t=>{
  const {open,advance,file,calls}=setup(t)
  const at=advance(9*24*hour)
  const plan={league,unique:true,hours:6,targets:[]}
  const samples=uniqueBases.map(({base})=>({base:base.name,league,identifiedFloor:true,at,offers:[],complete:false}))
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

test('传奇混合通货缓存补算后直接停查，不续期',async t=>{
  const {open,advance,file,calls}=setup(t)
  const now=advance(6*hour),at=now-5*hour
  const plan={league,unique:true,hours:6,targets:[]}
  const samples=uniqueBases.map(({base})=>({base:base.name,league,identifiedFloor:true,at:now,offers:[],complete:false}))
  const low=samples.find(p=>p.base==='玻璃利片')
  Object.assign(low,{at,complete:true,offers:[1,2,3].map((amount,seller)=>({amount,seller,name:'寒冬噬咬',unit:'chaos'}))})
  writeFileSync(file,JSON.stringify({plan,samples,attempts:[]}))
  const service=open()
  advance(30000)
  await service.tick()
  assert.equal(calls.length,0)
  const cached=(await open().handle(cache))[1].quotes['Glass Shank']
  assert.equal(cached.at,at)
  assert.equal(cached.sampledE,9)
})
