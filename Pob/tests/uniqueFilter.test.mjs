import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {JSDOM} from 'jsdom'
import {createMarket} from '../market.mjs'
import {decode,storageKey} from '../src/plans.ts'
import {filterBuild} from '../src/filterBuild.ts'
import {generateFilter,inspectDrop} from '../src/itemFilter.ts'
import {gradeUniques,limits,lifetime,uniqueBases} from '../src/uniqueFilter.ts'
import {rateLeague as league,hour} from '../src/tradeRates.ts'

const now=Date.now(),en='Glass Shank',base='玻璃利片',name='寒冬噬咬'
const offers=(prices,title=name,unit='exalted')=>prices.map((amount,seller)=>({name:title,seller,amount,unit}))
const quote={league,base,at:now,complete:true,offers:offers([1,2,3])}
const market={league,now,quotes:{[en]:quote},rates:{league,nextUpdate:now+hour,fetchedAt:now,divine:{buy:425,at:now}}}
const unique=limits({enabled:true,hide:true})
const raw=readFileSync('examples/双持测试.json','utf8')
test('传奇分级与导出共用规则，白蓝黄不受影响，手动关注保护 C',()=>{
  const build=filterBuild(decode(raw))
  const generate=opts=>generateFilter(build,{preset:'开荒',unique,...opts},market)
  const f=generate(),hit=(f,rarity='传奇')=>inspectDrop(f,{en,name:base,rarity}).rule
  assert.equal(hit(f).hide,true)
  assert.match(f.text,/Hide\r\n    BaseType == "Glass Shank"\r\n    Rarity Unique/)
  assert.equal(hit(generate({watch:[en]})).name,'传奇优先')
  assert.equal(hit(generate({unique:limits({enabled:true})})).hide,false)
  const old=generate({unique:limits()})
  for(const r of ['普通','魔法','稀有'])assert.deepEqual(hit(f,r),hit(old,r))
  assert.equal(hit(old).name,'传奇优先')
})
test('四档和低于 C 均可独立隐藏，边界归入本档，旧偏好只隐藏 C',()=>{
  const build=filterBuild(decode(raw))
  const values={S:425,A:50,B:10,C:5,'低于 C':4}
  assert.deepEqual(Object.keys(unique.hidden).filter(k=>unique.hidden[k]),['C'])
  for(const [t,n] of Object.entries(values)){
    const config=limits({enabled:true,c:5,hidden:{[t]:true}})
    const run=(amount,watch=[])=>generateFilter(build,{preset:'开荒',unique:config,watch},
      {...market,quotes:{[en]:{...quote,offers:offers([amount,amount,amount])}}})
    const hit=f=>inspectDrop(f,{en,name:base,rarity:'传奇'}).rule
    const f=run(n)
    assert.equal(hit(f).name,'隐藏传奇 '+t)
    assert.match(f.text,/Hide\r\n    BaseType == "Glass Shank"\r\n    Rarity Unique/)
    assert.ok(!hit(run(n,[en])).hide)
    for(const [other,v] of Object.entries(values))if(other!==t)assert.ok(!hit(run(v)).hide)
  }
  const config=limits({enabled:true,c:5,hidden:{B:true}})
  const row=gradeUniques(config,[],{...market,quotes:{[en]:{...quote,offers:offers([10,11,80])}}}).rows.find(r=>r.base.en===en)
  assert.equal(row.tier,'B')
  assert.equal(row.hide,false)
  assert.equal(gradeUniques({...config,c:11},[],market).invalid,true)
})
test('报价过期、缺币种、缺样本、离群高价、重复卖家、交易区变化均不允许隐藏',()=>{
  const tier=(patch={},opts=unique)=>gradeUniques(opts,[],{...market,quotes:{[en]:{...quote,...patch}}}).rows.find(r=>r.base.en===en).tier
  for(const patch of [{league:'永久'},{at:now-lifetime},{complete:false},{variants:true},{offers:offers([1,2])},
    {offers:offers([1,2,1000])},{offers:offers([1,2,3],'')},{offers:offers([1,2,3],name,'regal')},
    {offers:offers([1,2,3]).map(x=>({...x,seller:0}))}])assert.equal(tier(patch),'未知')
  assert.equal(tier({}, {...unique,b:55}),'未知')
  assert.equal(tier({offers:offers([10,10,10])}),'B')
  assert.equal(tier({offers:offers([50,55,60])}),'A')
  assert.equal(tier({offers:offers([1,1,1],name,'divine')}),'S')
  assert.equal(tier({offers:offers([2,2,2])},{...unique,b:2}),'B')
})
test('重革腰带缺猎首报价保留，三位卖家报高价时整组 S',()=>{
  const tier=list=>gradeUniques(unique,[],{...market,quotes:{'Heavy Belt':{...quote,base:'重革腰带',offers:list}}}).rows.find(r=>r.base.en==='Heavy Belt').tier
  assert.equal(tier(offers([1,1,1],'腰际之门')),'未知')
  assert.equal(tier(offers([500,600,700],'猎首')),'S')
})
test('国服查询只接受目录底子，不回传卖家，错区挂牌令样本不完整',async()=>{
  const m=createMarket(async(url,options)=>{
    if(options.body){
      const {query,sort}=JSON.parse(options.body)
      assert.equal(query.type,base)
      assert.deepEqual(sort,{indexed:'desc'})
      assert.equal(query.filters.type_filters.filters.rarity.option,'unique')
      return Response.json({id:'test',result:['a','b','c']})
    }
    return Response.json({result:['a','b','c'].map(id=>({id,item:{frameType:3,baseType:base,name,explicitMods:[id+' +5'],league:id==='c'?'永久':league},
      listing:{indexed:new Date().toISOString(),account:{name:'someone'},price:{amount:2,currency:'exalted'}}}))})
  },0)
  const run=b=>m({action:'uniqueBase',league,base:b},new AbortController().signal)
  assert.equal((await run(base))[0],401)
  await m({action:'connect',session:'a'.repeat(30)})
  assert.equal((await run('伪造底子'))[0],400)
  const [code,data]=await run(base)
  assert.equal(code,200)
  assert.equal(data.complete,false)
  assert.equal(data.variants,true)
  assert.deepEqual(data.offers.map(o=>o.seller),[0,0])
  assert.ok(!JSON.stringify(data).includes('someone'))
})
test('过滤器网页开启后自动更新，调整门槛写入方案偏好并影响隐藏',async t=>{
  const {window:w}=new JSDOM(readFileSync('装备解析器.html','utf8'),{url:'http://127.0.0.1:18742/#filter',runScripts:'outside-only'})
  t.after(()=>w.close())
  w.localStorage.setItem(storageKey,raw)

  let queried=false
  w.fetch=async(url,opts)=>{
    if(url==='/api/trade-leagues')return Response.json({leagues:[league]})
    if(url==='/api/trade-rates')return Response.json(market.rates)
    if(url==='/api/trade'&&JSON.parse(opts.body).action==='filterCache'){
      queried=true
      return Response.json({league,quotes:market.quotes,white:{}})
    }
    return Response.json({})
  }
  const el=s=>w.document.querySelector(s)
  async function wait(fn){
    for(let i=0;i<200;i++){if(fn())return;await new Promise(r=>setTimeout(r,25))}
    assert.fail(String(fn))
  }
  w.eval(el('script').textContent)
  await wait(()=>el('.uniquePrices input'))
  el('.uniquePrices input').click()
  await wait(()=>queried&&el('.uniquePrices summary')?.textContent.includes('C 1'))
  el('[aria-label="隐藏 C 档"]').click()
  await wait(()=>el('.uniquePrices summary').textContent.includes('隐藏 1'))
  const b=el('[aria-label="传奇 B 门槛"]')
  b.focus();b.value='2';b.blur()
  await wait(()=>el('.uniquePrices summary').textContent.includes('隐藏 0'))
  const key=Object.keys(w.localStorage).find(k=>k.startsWith('pob.cn.filter.1.'))
  assert.equal(JSON.parse(w.localStorage.getItem(key)).unique.b,2)
  const c=el('[aria-label="传奇 C 门槛"]')
  c.focus();c.value='1.5';c.blur()
  await wait(()=>el('[aria-label="隐藏 低于 C 档"]'))
  for(const t of ['S','A','B']){
    el('[aria-label="隐藏 '+t+' 档"]').click()
    await wait(()=>JSON.parse(w.localStorage.getItem(key)).unique.hidden[t])
  }
  assert.equal(JSON.parse(w.localStorage.getItem(key)).unique.c,1.5)
})

test('传奇低价停查要求同底各款均有三位卖家，停查独立于过期分级和隐藏',()=>{
  const target=uniqueBases.find(t=>t.names.length===2)
  const [a,b]=target.names
  const row=(list,patch={},stopBelow=10)=>gradeUniques({...unique,stopBelow},[],{...market,
    quotes:{[target.base.en]:{...quote,base:target.base.name,offers:list,...patch}}}).rows.find(r=>r.base.en===target.base.en)
  const low=[...offers([1,2,3],a),...offers([9,10,11],b)]
  assert.equal(unique.stopBelow,10)
  assert.equal(row(low).stopped,true)
  assert.equal(row(low,{},9).stopped,false)
  assert.equal(row(low,{},0).stopped,false)
  assert.equal(row(low.slice(1)).stopped,false)
  assert.equal(row(low,{complete:false}).stopped,false)
  assert.equal(row(low,{league:'永久'}).stopped,false)
  assert.equal(row([...low,{...low[0],unit:'unknown'}]).stopped,false)
  assert.equal(row([...offers([1,2,3],a),...offers([10,10,11],b)]).stopped,false)
  const expired=gradeUniques(unique,[],{...market,now:now+lifetime}).rows.find(r=>r.base.en===en)
  assert.equal(expired.stopped,true)
  assert.equal(expired.hide,false)
  assert.equal(expired.tier,'未知')
})
