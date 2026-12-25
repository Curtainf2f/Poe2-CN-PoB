import assert from 'node:assert/strict'
import {test} from 'node:test'
import {mkdirSync,mkdtempSync,readFileSync,renameSync,rmSync} from 'node:fs'
import {saveMarketFile} from '../marketFile.mjs'
import {setImmediate as turn} from 'node:timers/promises'
import {createMarket} from '../market.mjs'
import {marketLimits,frequencyStore} from '../marketLimits.mjs'
import {tradeQuery} from '../src/tradeSearch.ts'
import {tradeRequest} from '../src/tradeAuto.ts'

const connect={action:'connect',session:'q'.repeat(30)}
const status={action:'status'}
const query=tradeQuery({category:'armour.boots',status:'securable',currency:'exalted'},null)
const search={action:'search',league:'测试区',query,sort:'price',limit:30}
const white={action:'whiteBase',base:'重革腰带',minLevel:82,league:search.league}
const leagues={action:'leagues'}
const mode=value=>({action:'frequency',mode:value})
const list=()=>Response.json({result:[{realm:'poe2',id:'测试区'}]})
const page=id=>Response.json({id,result:Array.from({length:11},(_,i)=>id+i)})
const empty=()=>Response.json({result:[]})

test('频率与行情文件替换被短暂占用时重试，持续失败保留旧值',t=>{
  mkdirSync('../.tmp',{recursive:true})
  const dir=mkdtempSync('../.tmp/market-swap-'),file=dir+'/frequency.txt'
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const store=frequencyStore(file)
  store.save('normal')
  let attempts=0
  const busy=()=>{throw Object.assign(Error('busy'),{code:'EPERM'})}
  saveMarketFile(file,'paused',(a,b)=>{
    assert.equal(store.load(),'normal')
    if(++attempts<3)busy()
    renameSync(a,b)
  })
  assert.equal(store.load(),'paused')
  assert.throws(()=>saveMarketFile(file,'fast',busy),{code:'EPERM'})
  assert.equal(store.load(),'paused')
})

test('同时打开的工具栏和功能页只读一次本机状态，退出一个页面不影响另一个',async t=>{
  const calls=t.mock.method(globalThis,'fetch',async(url,{body})=>{
    assert.equal(url,'/api/trade')
    assert.equal(JSON.parse(body).action,'status')
    return Response.json({connected:true,verified:true})
  })
  const c=new AbortController()
  const first=tradeRequest(status,c.signal),second=tradeRequest(status)
  c.abort()
  await assert.rejects(first,{name:'AbortError'})
  assert.equal((await second).connected,true)
  assert.equal(calls.mock.callCount(),1)
  await tradeRequest(status)
  assert.equal(calls.mock.callCount(),2)
})

test('多个模块同时查询，搜索、每批详情和公开交易区共用一个间隔，交叉翻页互不覆盖',async()=>{
  const calls=[]
  const market=createMarket(async(url,options)=>{
    calls.push({url,at:Date.now()})
    if(url.includes('/data/')){
      assert.equal(options.headers.Cookie,undefined)
      return list()
    }
    if(url.includes('/search/'))return page(url.endsWith(encodeURIComponent('测试区'))?'a':'b')
    return empty()
  },15)
  await market(connect)
  const first=market(search),second=market({...search,league:'永久'}),third=market(leagues)
  const [,snapshot]=await market(status)
  assert.equal(snapshot.traffic.active,true)
  assert.equal(snapshot.traffic.queued,2)
  const [[a,one],[b,two],[c,data]]=await Promise.all([first,second,third])
  assert.deepEqual([a,b,c],[200,200,200])
  assert.deepEqual(data.leagues,['测试区'])
  const next=cursor=>market({action:'next',cursor})
  const pages=await Promise.all([next(two.cursor),next(one.cursor),next(two.cursor)])
  assert.deepEqual(pages.map(([code,p])=>[code,p.queryId]),[[200,'b'],[200,'a'],[409,undefined]])
  assert.equal(calls.length,7)
  assert.match(calls[5].url,/fetch\/b10\?query=b$/)
  assert.match(calls[6].url,/fetch\/a10\?query=a$/)
  for(let i=1;i<calls.length;i++)assert.ok(calls[i].at-calls[i-1].at>=15)
})

test('同步准备和发出请求占用的时间不会缩短下一次市集请求的间隔',async t=>{
  let now=Date.now()
  t.mock.method(Date,'now',()=>now)
  const clock=marketLimits(15)
  const market=createMarket(async()=>{
    now+=12
    return list()
  },15,undefined,clock)
  assert.equal((await market(leagues))[0],200)
  assert.equal(clock.snapshot().last,now)
  assert.equal(clock.delay('search',now),15)
})

test('取消排队、暂停等待中的详情并清空队列，恢复后不补发，旧会话不会复用',async()=>{
  let calls=0
  const market=createMarket(async()=>{calls++;return page('a')})
  await market(connect)
  const active=market(search),controller=new AbortController()
  const cancelled=market(white,controller.signal),queued=market(leagues)
  controller.abort()
  assert.equal((await cancelled)[0],499)
  await turn()
  assert.equal((await market(status))[1].traffic.queued,1)
  assert.equal((await market(mode('paused')))[1].traffic.mode,'paused')
  assert.deepEqual((await Promise.all([active,queued,market(search),market(leagues)])).map(r=>r[0]),[423,423,423,423])
  assert.equal((await market(mode('unlimited')))[0],400)
  assert.equal((await market({...mode('fast'),interval:1}))[0],400)
  await market({action:'disconnect'})
  await market(connect)
  assert.equal((await market(white))[0],423)
  await market(mode('normal'))
  const one=market(search),two=market(white)
  await market({...connect,session:connect.session+'2'})
  assert.deepEqual((await Promise.all([one,two])).map(r=>r[0]),[401,401])
  assert.equal(calls,1)
})

test('同一白底并发只发一次，暂停后可读缓存，不消耗额度',async()=>{
  let calls=0
  const market=createMarket(async()=>{calls++;return empty()},0)
  await market(connect)
  const [a,b]=await Promise.all([market(white),market(white)])
  assert.equal(a[0],200)
  assert.deepEqual(a,b)
  await market(mode('paused'))
  assert.deepEqual(await market(white),a)
  assert.equal((await market({...white,minLevel:83}))[0],423)
  assert.equal(calls,1)
})

test('第一项触发限流后，已排队的其他模块也等待冷却，切档和重载不能绕过',async()=>{
  let calls=0
  const limits=marketLimits()
  const market=createMarket(async()=>{calls++;return new Response(null,{status:429,headers:{'Retry-After':'90'}})},undefined,undefined,limits)
  await market(connect)
  const results=await Promise.all([market(search),market(white),market(leagues)])
  assert.deepEqual(results.map(r=>r[0]),[429,429,429])
  assert.equal(calls,1)
  await market(mode('paused'))
  const [,state]=await market(mode('fast'))
  assert.ok(state.retryAfter>=89)
  const restored=marketLimits(undefined,structuredClone(limits.snapshot()))
  assert.equal(restored.mode,'fast')
  assert.ok(restored.delay('search',Date.now())>=88000)
})

test('档位按本机服务保存，调慢立即延长间隔，暂停重启不自动恢复',t=>{
  mkdirSync('../.tmp',{recursive:true})
  const dir=mkdtempSync('../.tmp/market-frequency-')
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const file=dir+'/frequency.txt',store=frequencyStore(file)
  const clock=marketLimits(undefined,undefined,store)
  clock.sent(1000)
  assert.equal(clock.delay('search',1000),4000)
  clock.configure('slow')
  assert.equal(clock.delay('fetch',2000),7000)
  clock.configure('fast')
  assert.equal(clock.delay('fetch',2000),7000)
  clock.sent(9000)
  assert.equal(clock.delay('fetch',9000),2200)
  clock.configure('paused')
  assert.equal(readFileSync(file,'utf8'),'paused')
  assert.equal(marketLimits(undefined,undefined,store).mode,'paused')
})
