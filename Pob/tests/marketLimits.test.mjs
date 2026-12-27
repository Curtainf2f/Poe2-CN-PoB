import assert from 'node:assert/strict'
import {test} from 'node:test'
import {marketLimits} from '../marketLimits.mjs'
import {createMarket} from '../market.mjs'
import {MarketFailure,readPage} from '../src/tradeAuto.ts'
import {tradeQuery} from '../src/tradeSearch.ts'
import {uniqueBases} from '../src/uniqueFilter.ts'

const league='测试区'
const connect={action:'connect',session:'z'.repeat(30)}
const query=tradeQuery({category:'armour.boots',status:'securable',currency:'exalted'},null)
const search={action:'search',query,league,sort:'price',limit:30}
const response=(headers,status=200)=>new Response(null,{status,headers})

test('多个窗口按周期匹配状态，同策略共享，独立策略不受额外等待影响',()=>{
  const clock=marketLimits(2200)
  const headers={'X-Rate-Limit-Policy':'group','X-Rate-Limit-Rules':'Ip, Account',
    'X-Rate-Limit-Ip':'10:5:30, 0:2:5, broken','X-Rate-Limit-Account':'4:20:60, 10:90:90',
    'X-Rate-Limit-Account-State':'1:90:0, 1:20:0'}
  clock.sent(0)
  clock.observe('search/poe2/test',response(headers),0)
  assert.equal(clock.delay('search/',0),9100)
  clock.observe('fetch/id',response({...headers,'X-Rate-Limit-Account-State':'4:90:0, 4:20:0'}),10000)
  assert.equal(clock.delay('search/',10000),20100)
  assert.equal(clock.delay('fetch/other',10000),20100)
  clock.observe('whisper',response({'x-rate-limit-policy':'travel','x-rate-limit-ip':'5:5:7'}),10000)
  assert.equal(clock.delay('whisper',10000),1100)
  assert.equal(clock.delay('search/',30100),0)
})

test('国服长窗口有余量时首批详情沿用最小间隔，半满后渐进降速，同周期计数分别匹配',()=>{
  const clock=marketLimits(2200)
  const query=used=>response({'x-rate-limit-policy':'query','x-rate-limit-ip':'15:60:60,60:300:60,600:10800:600',
    'x-rate-limit-ip-state':'2:60:0,2:300:0,'+used+':10800:0'})
  clock.sent(0)
  clock.observe('search/poe2',query(207),0)
  assert.equal(clock.delay('fetch/id',0),2200)
  assert.equal(clock.delay('search/poe2',0),5100)
  clock.observe('fetch/id',response({'x-rate-limit-policy':'details',
    'x-rate-limit-ip':'6:4:5,12:4:5,100:300:60,1000:10800:300','x-rate-limit-ip-state':'1:4:0,2:4:0,1:300:0,220:10800:0'}),2200)
  assert.deepEqual(clock.status(2200).fetch.windows.map(w=>w.used),[1,2,1,220])
  assert.equal(clock.delay('fetch/id',2200),3100)
  clock.observe('search/poe2',query(450),5100)
  assert.equal(clock.delay('search/poe2',5100),18100)
  assert.equal(clock.delay('fetch/id',5100),200)
})

test('长窗口已满且服务端明确给出解禁时间，不在倒计时后再等整个窗口',()=>{
  for(const [retry,ban] of [[45,0],[0,45],[45,30],[30,45]]){
    const clock=marketLimits(2200)
    clock.sent(0)
    clock.observe('search/poe2',response({
      'retry-after':String(retry),'x-rate-limit-ip':'60:300:60,600:10800:300',
      'x-rate-limit-ip-state':'57:300:0,600:10800:'+ban
    },429),0)
    assert.equal(clock.retryAfter(0),45)
    assert.equal(clock.delay('search/poe2',44999),1)
    assert.equal(clock.delay('search/poe2',45000),0)
    assert.equal(clock.delay('fetch/id',45000),0)
  }
})

test('白底详情限流后续查仅重读详情，不重新提交筛选',async t=>{
  t.mock.timers.enable({apis:['Date'],now:100000})
  const input={action:'whiteBase',league,base:'重革腰带',minLevel:82}
  const calls=[]
  const market=createMarket(async url=>{
    calls.push(url)
    if(url.includes('/search/'))return Response.json({id:'code',total:1,result:['a']})
    return calls.length===2?response({'retry-after':'30'},429):Response.json({result:[]})
  },0)
  await market(connect)
  assert.equal((await market(input))[0],429)
  t.mock.timers.tick(30000)
  assert.equal((await market(input))[0],200)
  assert.equal(calls.length,3)
  assert.equal(calls[1],calls[2])
})

test('响应给出日期时抵消时钟偏差，实际封禁采用最久等待，服务重载保留计时',()=>{
  const clock=marketLimits(2200)
  clock.observe('search/',response({date:'Wed, 01 Jan 2025 00:00:00 GMT',
    'Retry-After':'Wed, 01 Jan 2025 00:00:40 GMT','X-Rate-Limit-Ip-State':'6:8:26'},429),1200)
  assert.equal(clock.retryAfter(1200),40)
  const reloaded=marketLimits(2200,structuredClone(clock.snapshot()))
  assert.equal(reloaded.delay('fetch/',1201),39999)
  reloaded.sent(41200)
  assert.equal(reloaded.delay('search/',41200),4400)
  reloaded.observe('fetch/',response({'Retry-After':'8','x-rate-limit-account-state':'11:60:90'},429),42000)
  assert.equal(reloaded.retryAfter(42000),90)
  reloaded.observe('fetch/',response({'Retry-After':'invalid'},429),150000)
  assert.equal(reloaded.retryAfter(150000),60)
})

test('首批和后续详情遇限流保留原分页，同一批只推进一次，不重新搜索',async t=>{
  t.mock.timers.enable({apis:['Date'],now:100000})
  const ids=Array.from({length:11},(_,i)=>'item'+i)
  let searches=0
  const details=[]
  const market=createMarket(async url=>{
    if(url.includes('/search/')){
      searches++
      return Response.json({id:'query',result:ids})
    }
    details.push(url)
    return details.length%2?response({'Retry-After':'12'},429):Response.json({result:[]})
  },0)
  await market(connect)
  let input=search
  for(const requested of [10,1]){
    const [status,error]=await market(input)
    assert.equal(status,429)
    assert.equal(error.retryAfter,12)
    assert.equal((await market({action:'status'}))[1].retryAfter,12)
    const retry={action:'next',cursor:error.cursor}
    assert.equal((await market(retry))[0],429)
    t.mock.timers.tick(12000)
    const [ok,page]=await market(retry)
    assert.equal(ok,200)
    assert.equal(page.requested,requested)
    assert.equal((await market(retry))[0],409)
    input={action:'next',cursor:page.cursor}
  }
  assert.equal(searches,1)
  assert.equal(details.length,4)
  assert.equal(details[0],details[1])
  assert.equal(details[2],details[3])
  assert.match(details[3],/fetch\/item10\?query=query$/)
})

test('客户端只续读一次，等待时可取消，过长或无结构的限流直接交还部分结果',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const cursor='22bac029-88a3-4134-91dd-fc7f5952c19b'
  const error=new MarketFailure(429,'限流',{retryAfter:7,cursor})
  const controller=new AbortController()
  const calls=[]
  const request=async body=>{calls.push(body);throw error}
  const read=readPage(request,search,controller.signal)
  await Promise.resolve()
  t.mock.timers.tick(6999)
  assert.equal(calls.length,1)
  t.mock.timers.tick(1)
  await assert.rejects(read,error)
  assert.deepEqual(calls,[search,{action:'next',cursor}])
  const cancel=readPage(request,search,controller.signal)
  await Promise.resolve()
  controller.abort()
  await assert.rejects(cancel,{name:'AbortError'})
  t.mock.timers.tick(7000)
  assert.equal(calls.length,3)
  for(const retryAfter of [undefined,300]){
    const tooLong=new MarketFailure(429,'稍后重试',{retryAfter})
    await assert.rejects(readPage(async()=>{throw tooLong},search,new AbortController().signal),tooLong)
  }
})

test('多页面查同一传奇底子复用样本，限流不挡缓存，更换会话后仍遵守冷却',async()=>{
  const input={action:'uniqueBase',league,base:uniqueBases.find(t=>t.names.length===1).base.name}
  let n=0
  const market=createMarket(async()=>++n===1?Response.json({result:[]}):response({'Retry-After':'60'},429),0)
  await market(connect)
  const first=await market(input)
  assert.equal(first[0],200)
  assert.deepEqual(await market(input),first)
  assert.equal((await market({...input,league:'另一区'}))[0],429)
  assert.deepEqual(await market(input),first)
  await market(connect)
  assert.equal((await market(input))[0],429)
  assert.equal(n,2)
})
