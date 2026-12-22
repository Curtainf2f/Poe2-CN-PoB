import {test} from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {readFileSync} from 'node:fs'
import {JSDOM} from 'jsdom'
import {app} from '../server.mjs'
import {createExchangeRates} from '../src/exchangeRates.ts'
import {trade} from '../assistant/trade.ts'
import {rateLeague as league,rateSeason,hour,ratePath,resolveRates} from '../src/tradeRates.ts'
import {defaultRate} from '../src/tradePrices.ts'
import {storageKey} from '../src/plans.ts'

const run=args=>trade.run(trade.inputSchema.parse(args))
const file='Pob/examples/双持测试.json'
const sample=(now=Date.now())=>({league,fetchedAt:now,nextUpdate:now+hour,
  divine:{buy:441,at:now-hour},chaos:{buy:24.5,at:now-2*hour}})
const fixture=(item_name,buy1)=>({item_name,category_label:'通货仓库',currency_unit:'e',
  datetime:'2026-12-21 03:00:00',buy1,buy1_vol:2,sell1:buy1-1,sell1_vol:3})
const clock=Date.parse('2026-12-21T04:10:00+08:00')

test('公开汇率接口只接受同源空 POST，市集未登录也能查，多个调用共用在途请求和缓存',async t=>{
  const service=app().listen(0,'127.0.0.1')
  await once(service,'listening')
  t.after(()=>service.close())
  const origin='http://127.0.0.1:'+service.address().port,send=fetch
  const post=(from=origin,body)=>send(origin+ratePath,{method:'POST',headers:{origin:from,'Content-Type':'application/json'},body})
  const calls=[]
  t.mock.method(globalThis,'fetch',async (url,opts)=>{
    const u=new URL(url)
    calls.push({u,opts})
    if(u.hostname==='poe.game.qq.com')return Response.json({result:[{realm:'poe2',id:league}]})
    if(u.pathname==='/api/season_list')return Response.json([rateSeason])
    const name=u.searchParams.get('item_name')
    const row=fixture(name,name==='神圣石'?441:24.5)
    row.datetime=new Date(Date.now()+7*hour).toISOString().slice(0,19).replace('T',' ')
    return Response.json([row])
  })
  assert.equal((await post('https://example.org')).status,403)
  assert.equal((await post(origin,'{}')).status,400)
  assert.equal(calls.length,0)
  const [a,b]=await Promise.all([post(),post()].map(async p=>(await p).json()))
  assert.deepEqual(a,b)
  assert.equal(a.divine.buy,441)
  assert.equal(a.chaos.buy,24.5)
  assert.equal(a.nextUpdate-a.fetchedAt,hour)
  assert.deepEqual(await (await post()).json(),a)
  assert.equal(calls.length,5)
  for(const {u,opts} of calls){
    assert.equal(opts.redirect,'error')
    assert.equal(new Headers(opts.headers).has('cookie'),false)
    assert.equal(opts.body,undefined)
    if(u.hostname==='poe.game.qq.com')continue
    assert.equal(u.origin,'https://poecurrency.top')
    assert.equal(opts.credentials,'omit')
    assert.equal(u.searchParams.get('version'),u.pathname==='/api/season_list'?'poe2':'2')
  }
})

test('时钟推进一小时自动刷新，异常币种单独回退，赛季变化清除旧行情，关闭后停止',async t=>{
  t.mock.timers.enable({apis:['Date','setTimeout'],now:clock})
  const rates=createExchangeRates(async()=>[league])
  let generation=0
  const requests=t.mock.method(globalThis,'fetch',async url=>{
    if(url.includes('season_list'))return Response.json([generation===2?'next':rateSeason])
    const name=new URL(url).searchParams.get('item_name')
    const row=fixture(name,name==='神圣石'?441+generation:24.5)
    if(name==='富豪石')Object.assign(row,{buy1:0.33,sell1:0.25})
    if(generation&&name==='混沌石')row.currency_unit='d'
    return Response.json([row])
  })
  const first=await rates.get()
  assert.equal(first.divine.at,Date.parse('2026-12-21T03:00:00+08:00'))
  assert.equal(first.chaos.buy,24.5)
  assert.equal(first.regal.buy,0.33)
  generation++
  t.mock.timers.tick(hour-1)
  assert.equal(await rates.get(),first)
  assert.equal(requests.mock.callCount(),4)
  t.mock.timers.tick(1)
  assert.equal(requests.mock.callCount(),5)
  const next=await rates.get()
  assert.equal(next.divine.buy,442)
  assert.equal(next.chaos,undefined)
  assert.match(next.warning,/混沌石/)
  generation++
  t.mock.timers.tick(hour)
  const changed=await rates.get()
  assert.equal(changed.divine,undefined)
  assert.match(changed.warning,/赛季/)
  rates.close()
  t.mock.timers.tick(2*hour)
  assert.equal(requests.mock.callCount(),9)
})

test('过期、倒挂、无库存和 OCR 异常不参与自动折价，失联时标注参考值',async t=>{
  t.mock.timers.enable({apis:['Date'],now:clock})
  let bad
  t.mock.method(globalThis,'fetch',async url=>{
    if(bad===null)throw Error('offline')
    if(url.includes('season_list'))return Response.json([rateSeason])
    return Response.json([{...fixture(new URL(url).searchParams.get('item_name'),80),...bad}])
  })
  for(bad of [{datetime:'2026-12-20 23:00:00'},{datetime:'2026-12-21 05:00:00'},{sell1:81},
    {sell1:2},{sell2:80},{buy1_vol:0},{error:true},{item_name:'其他'},{category_label:'其他'},null]){
    const rates=createExchangeRates(async()=>[league])
    const data=await rates.get()
    rates.close()
    const out=resolveRates(league,{},data)
    assert.equal(out.rates.rate,defaultRate)
    assert.equal(out.rates.chaosRate,undefined)
    assert.ok(out.rateWarning)
    assert.match(out.rateSource,/非实时/)
  }
})

test('MCP 可独立查价，四模式自动预算，单币覆盖、显式排除、原币和交易区隔离',async t=>{
  const requests=t.mock.method(globalThis,'fetch',async()=>Response.json(sample()))
  const info=await run({action:'rates'})
  assert.deepEqual(info.rates,{rate:441,chaosRate:24.5})
  assert.match(info.rateSource,/poecurrency.top/)
  assert.ok(info.rateTimes.chaos)
  const preview={file,action:'preview',price:2,equivalent:true,scope:'quick'}
  const outfit=await run({...preview,searchMode:'outfit',currency:'divine',slots:['左戒']})
  assert.equal(outfit.options.budget,882)
  assert.equal(outfit.options.chaosRate,24.5)
  for(const mode of ['character','item','jewel']){
    const p=await run({...preview,searchMode:mode,...mode!=='jewel'&&{slot:'左戒'}})
    assert.deepEqual(p.rates,info.rates)
    if(p.filters)assert.deepEqual(p.filters.rates,info.rates)
  }
  assert.deepEqual((await run({action:'rates',rate:410})).rates,{rate:410,chaosRate:24.5})
  assert.deepEqual((await run({action:'rates',chaosRate:23})).rates,{rate:441,chaosRate:23})
  assert.equal((await run({action:'rates',chaosRate:null})).rates.chaosRate,undefined)
  const count=requests.mock.callCount()
  for(const call of requests.mock.calls)assert.equal(call.arguments[0],'http://127.0.0.1:18742'+ratePath)
  assert.deepEqual((await run({action:'rates',rate:400,chaosRate:22})).rates,{rate:400,chaosRate:22})
  assert.equal((await run({action:'preview',searchMode:'item',slot:'鞋子'})).rates,undefined)
  for(const region of ['永久',league+'（专家）']){
    const p=await run({action:'rates',league:region})
    assert.equal(p.rates.rate,defaultRate)
    assert.equal(p.rates.chaosRate,undefined)
    assert.match(p.rateWarning,/交易区/)
  }
  assert.equal(requests.mock.callCount(),count)
})

test('MCP 在线搜索实际按自动汇率过滤与排名，一轮搜索只取一次汇率',async t=>{
  let reads=0
  t.mock.method(globalThis,'fetch',async(url,{body})=>{
    if(url.endsWith(ratePath)){reads++;return Response.json(sample())}
    if(url.endsWith('trade-leagues'))return Response.json({leagues:[league]})
    const request=JSON.parse(body)
    if(request.action==='status')return Response.json({connected:true,verified:true})
    assert.deepEqual(request.query.filters.trade_filters.filters.price,{max:441})
    const items=['1 神圣石','19 混沌石','10 混沌石'].map((price,i)=>({price,
      raw:['物品类别: 戒指','稀有度: 稀有','候选'+i,'红玉戒指','--------','物品等级: 20','{ 显式词缀 }','+90 生命上限'].join('\n')}))
    return Response.json({items,total:3,requested:3})
  })
  const result=await run({searchMode:'item',slot:'左戒',scope:'quick',price:441,equivalent:true})
  assert.equal(reads,1)
  assert.deepEqual(result.rows.map(r=>r.cost),[245,441])
})

test('旧托盘或本机服务未启动时，MCP 仅请求固定公开资源并共用一小时缓存',async t=>{
  t.mock.timers.enable({apis:['Date'],now:clock})
  const publicCalls=[]
  let running=true
  t.mock.method(globalThis,'fetch',async (url,options)=>{
    if(url.endsWith(ratePath)){
      if(!running)throw new TypeError('fetch failed',{cause:{code:'ECONNREFUSED'}})
      return Response.json({},{status:404})
    }
    const u=new URL(url)
    assert.equal(new Headers(options.headers).has('cookie'),false)
    assert.equal(options.body,undefined)
    publicCalls.push(u.hostname)
    if(u.hostname==='poe.game.qq.com')return Response.json({result:[{realm:'poe2',id:league}]})
    if(u.pathname==='/api/season_list')return Response.json([rateSeason])
    const name=u.searchParams.get('item_name')
    return Response.json([fixture(name,name==='神圣石'?422:26)])
  })
  const first=await run({action:'rates'})
  assert.deepEqual(first.rates,{rate:422,chaosRate:26})
  running=false
  assert.deepEqual((await run({action:'rates'})).rates,first.rates)
  assert.deepEqual(publicCalls,['poe.game.qq.com','poecurrency.top','poecurrency.top','poecurrency.top','poecurrency.top'])
  t.mock.timers.tick(hour)
  assert.deepEqual((await run({action:'rates'})).rates,first.rates)
  assert.equal(publicCalls.length,10)
})

test('本机页面按小时更新未锁定币种，跨模式共享手动值，交易区隔离且可恢复自动',async t=>{
  const {window:w}=new JSDOM(readFileSync('装备解析器.html','utf8'),{
    url:'http://127.0.0.1:18742/#trade',runScripts:'outside-only'})
  t.after(()=>w.close())
  Object.assign(w,{Blob,Response,CompressionStream})
  w.localStorage.setItem(storageKey,readFileSync('examples/双持测试.json','utf8'))
  let refresh,reads=0
  const schedule=w.setTimeout.bind(w)
  w.setTimeout=(fn,ms,...rest)=>{
    if(ms>hour-10000&&ms<=hour){refresh=fn;return 0}
    return schedule(fn,ms,...rest)
  }
  w.fetch=async url=>{
    if(url==='/api/trade-leagues')return Response.json({leagues:[league,'永久']})
    if(url===ratePath){
      const data=sample()
      data.divine.buy+=reads
      data.chaos.buy+=reads++
      return Response.json(data)
    }
    return Response.json({connected:false,verified:false})
  }
  const el=s=>w.document.querySelector(s)
  const button=name=>[...w.document.querySelectorAll('button')].find(b=>b.textContent===name)
  const d=()=>el('input[aria-label="1D 折 E"]'),c=()=>el('input[aria-label="1C 折 E"]')
  const select=(field,value)=>{
    field.value=value
    field.dispatchEvent(new w.Event('change',{bubbles:true}))
  }
  function input(field,n){
    Object.getOwnPropertyDescriptor(w.HTMLInputElement.prototype,'value').set.call(field,String(n))
    field.dispatchEvent(new w.Event('input',{bubbles:true}))
  }
  async function wait(check){
    for(let i=0;i<300;i++){if(check())return;await new Promise(r=>setTimeout(r,20))}
    assert.fail(String(check)+' '+el('.tradeFields')?.textContent?.slice(0,400))
  }
  w.eval(el('script').textContent)
  await wait(()=>button('整套选装')&&refresh)
  button('整套选装').click()
  await wait(()=>d()?.value==='441'&&c()?.value==='24.5')
  assert.match(el('.tradeRateNote').textContent,/poecurrency.top/)
  input(d(),415)
  await wait(()=>button('恢复自动汇率'))
  await refresh()
  await wait(()=>c()?.value==='25.5')
  assert.equal(d().value,'415')
  input(c(),'')
  await refresh()
  await wait(()=>reads===3)
  button('只看装备').click()
  await wait(()=>el('option[value=equivalent]'))
  select(el('option[value=equivalent]').parentElement,'equivalent')
  await wait(()=>d()?.value==='415'&&c()?.value==='')
  const region=()=>[...w.document.querySelectorAll('.tradeFields select')].find(s=>s.textContent.includes(league))
  select(region(),'永久')
  await wait(()=>d()?.value===String(defaultRate)&&c()?.value==='')
  assert.match(el('.tradeRateNote').textContent,/此交易区/)
  select(region(),league)
  await wait(()=>button('恢复自动汇率')&&reads===4)
  assert.equal(d().value,'415')
  button('恢复自动汇率').click()
  await wait(()=>d()?.value==='444'&&c()?.value==='27.5')
  button('珠宝').click()
  await wait(()=>el('.tradeNotes')&&el('option[value=equivalent]'))
  select(el('option[value=equivalent]').parentElement,'equivalent')
  await wait(()=>d()?.value==='444'&&c()?.value==='27.5')
})
