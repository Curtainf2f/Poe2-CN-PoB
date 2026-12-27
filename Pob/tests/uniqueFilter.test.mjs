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
const quote={league,base,at:now,identifiedFloor:true,complete:true,offers:offers([1,2,3])}
const market={league,now,quotes:{[en]:quote},rates:{league,nextUpdate:now+hour,fetchedAt:now,divine:{buy:425,at:now},chaos:{buy:10,at:now}}}
const unique=limits({enabled:true,hide:true})
const raw=readFileSync('examples/双持测试.json','utf8')
test('传奇分级与导出共用规则，白蓝黄不受影响，手动关注保护 C',()=>{
  const build=filterBuild(decode(raw))
  const generate=opts=>generateFilter(build,{preset:'开荒',unique,...opts},market)
  const f=generate(),hit=(f,rarity='传奇')=>inspectDrop(f,{en,name:base,rarity}).rule
  assert.equal(hit(f).hide,true)
  assert.match(f.text,/Hide\r\n    BaseType == "Glass Shank"\r\n    Rarity Unique/)
  assert.equal(hit(generate({watch:[en]})).name,'传奇 C')
  assert.equal(hit(generate({unique:limits({enabled:true})})).hide,true)
  assert.ok(!hit(generate({unique:limits({enabled:true}),minPrice:0})).hide)
  const old=generate({unique:limits()})
  for(const r of ['普通','魔法','稀有'])assert.deepEqual(hit(f,r),hit(old,r))
  assert.equal(hit(old).name,'传奇优先')
})
test('旧隐藏开关失效，SS 至 D 档样式不会改变低价判断，导出使用所选音效',()=>{
  const build=filterBuild(decode(raw))
  const values={SS:3400,S:425,A:212.5,B:10,C:1,D:0.99}
  assert.equal(unique.hidden,undefined)
  const styles=new Set()
  for(const [t,n] of Object.entries(values)){
    const config=limits({enabled:true,hidden:{[t]:true},sounds:{A:11}})
    const run=(minPrice,overrides={})=>generateFilter(build,{preset:'开荒',unique:{...config,...overrides},minPrice,sound:true},
      {...market,quotes:{[en]:{...quote,offers:offers([n,n,n])}}})
    const hit=f=>inspectDrop(f,{en,name:base,rarity:'传奇'})
    const f=run(n),r=hit(f)
    assert.equal(r.rule.name,'传奇 '+t)
    assert.ok(!r.rule.hide)
    styles.add(r.rule.style.bg)
    const sound={SS:8,S:6,A:11,B:3}[t]
    assert.equal(r.rule.style.sound,sound)
    if(sound)assert.ok(f.blocks[r.index].includes('PlayAlertSound '+sound+' 180'))
    else assert.ok(!f.blocks[r.index].includes('PlayAlertSound'))
    assert.equal(hit(run(n+1)).rule.name,'隐藏低价传奇')
    assert.ok(hit(run(n+1,{b:99})).rule.hide)
    assert.ok(!hit(run(n,{b:99})).rule.hide)
  }
  assert.equal(styles.size,6)
  const config=limits({enabled:true,hidden:{B:true}})
  const row=gradeUniques(config,[],{...market,quotes:{[en]:{...quote,offers:offers([10,11,12,80])}}}).rows.find(r=>r.base.en===en)
  assert.equal(row.tier,'B')
  assert.equal(row.hide,false)
  const capped=gradeUniques(config,[],{...market,quotes:{[en]:{...quote,lowestE:20,offers:offers([10,11,12,80])}}}).rows.find(r=>r.base.en===en)
  assert.equal(capped.price,11)
  assert.equal(capped.peak,80)
  assert.equal(capped.hide,false)
  assert.equal(gradeUniques({...config,c:11},[],market).invalid,true)
})
test('报价时间在未来、缺币种、缺样本、离群高价、重复卖家、交易区变化均不允许隐藏',()=>{
  const tier=(patch={},opts=unique)=>gradeUniques(opts,[],{...market,quotes:{[en]:{...quote,...patch}}}).rows.find(r=>r.base.en===en).tier
  for(const patch of [{league:'永久'},{at:now+1},{complete:false},{variants:true},{offers:offers([1,2])},
    {offers:offers([1,2,3],'')},{offers:offers([1,2,3],name,'regal')},
    {offers:offers([1,2,3]).map(x=>({...x,seller:0}))}])assert.equal(tier(patch),'未知')
  assert.equal(tier({offers:offers([1,2,1000])}),'未知')
  assert.equal(tier({}, {...unique,b:55}),'C')
  assert.equal(tier({offers:offers([10,10,10])}),'B')
  assert.equal(tier({offers:offers([210,211,213])}),'B')
  assert.equal(tier({offers:offers([1,1,1],name,'divine')}),'S')
  assert.equal(tier({offers:offers([2,2,2])},{...unique,b:0.2}),'B')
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
      assert.equal(query.name,name)
      assert.equal(query.filters.misc_filters.filters.corrupted.option,'false')
      assert.equal(query.filters.trade_filters,undefined)
      assert.deepEqual(sort,{price:'asc'})
      assert.equal(query.filters.misc_filters.filters.identified.option,'true')
      assert.equal(query.filters.type_filters.filters.rarity.option,'unique')
      return Response.json({id:'test',result:['a','b','c','d']})
    }
    return Response.json({result:['a','b','c','d'].map(id=>({id,item:{identified:id!=='d',frameType:3,baseType:base,name,explicitMods:[id+' +5'],league:id==='c'?'永久':league},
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

  let queried=false,mode='normal',plan
  w.fetch=async(url,opts)=>{
    if(url==='/api/trade-leagues')return Response.json({leagues:[league]})
    if(url==='/api/trade-rates')return Response.json(market.rates)
    if(url==='/api/filter-prices')return Response.json({league,fetchedAt:now,nextUpdate:now+hour,prices:{
      'Regal Orb':{name:'富豪石',category:'通货仓库',unit:'e',buy:.25,raw:.25,at:now,active:true}
    }})
    if(url==='/api/trade'&&['status','frequency'].includes(JSON.parse(opts.body).action)){
      const body=JSON.parse(opts.body)
      if(body.action==='frequency')mode=body.mode
      return Response.json({connected:false,traffic:{mode,active:false,queued:0,wait:0}})
    }
    if(url==='/api/trade'&&JSON.parse(opts.body).action==='filterCache'){
      queried=true
      plan=JSON.parse(opts.body).plan??plan
      const white={'Heavy Belt@1':{league,base:'重革腰带',minLevel:1,at:now,
        offers:offers([3,3,3]).map(o=>({...o,indexed:now}))}}
      return Response.json({league,quotes:market.quotes,white})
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
  el('.quoteTabs button:nth-child(2)').click()
  el('.uniquePrices input').click()
  await wait(()=>queried&&el('.uniquePrices')?.textContent.includes('C · 1'))
  const speed=el('[aria-label="全局市集频率"]')
  assert.equal(speed.value,'normal')
  speed.value='fast'
  speed.dispatchEvent(new w.Event('change',{bubbles:true}))
  await wait(()=>mode==='fast'&&speed.value==='fast'&&!speed.disabled)
  await wait(()=>el('.uniquePrices').textContent.includes('隐藏 1'))
  await wait(()=>el('.chancePrices').textContent.includes('低于通用门槛'))
  assert.equal(plan.stopBelow,10)
  assert.ok(plan.chance.includes('重革腰带'))
  const floor=el('[aria-label="通用低价门槛"]')
  assert.equal(floor.value,'10')
  floor.focus();floor.value='3';floor.blur()
  await wait(()=>el('.uniquePrices').textContent.includes('隐藏 0'))
  await wait(()=>plan.stopBelow===3&&el('.chancePrices').textContent.includes('位卖家 · 达标'))
  assert.match(el('.chancePrices').textContent,/白装 3 E · 3 位卖家 · 达标/)
  assert.equal(el('[aria-label="隐藏 C 档"]'),null)
  el('.lootBandSettings').open=true
  const b=el('[aria-label="B 档起价"]')
  b.focus();b.value='0.2';b.blur()
  await wait(()=>el('.uniquePrices').textContent.includes('B · 玻璃利片'))
  assert.match(el('.uniquePrices').textContent,/隐藏 0/)
  const sound=el('[aria-label="B 档音效"]')
  sound.value='9'
  sound.dispatchEvent(new w.Event('change',{bubbles:true}))
  const key=Object.keys(w.localStorage).find(k=>k.startsWith('pob.cn.filter.1.'))
  const saved=()=>JSON.parse(w.localStorage.getItem(key)).unique
  await wait(()=>saved().sounds.B===9)
  assert.equal(saved().b,0.2)
  assert.equal(saved().hidden,undefined)
  assert.equal(el('[aria-label="暂无估价起价"]'),null)
  const pending=el('[aria-label="暂无估价音效"]')
  assert.equal(pending.value,'0')
  pending.value='4'
  pending.dispatchEvent(new w.Event('change',{bubbles:true}))
  await wait(()=>saved().sounds.未知===4)
  assert.equal(saved().sounds.B,9)
  assert.equal(el('[aria-label="暂无估价音效"]').disabled,!el('.filterToolbar input[type=checkbox]').checked)
  assert.equal(plan.stopBelow,3)
  el('.quoteTabs button:last-child').click()
  await wait(()=>el('.lootPrices input[type=search]'))
  const search=el('.lootPrices input[type=search]')
  Object.getOwnPropertyDescriptor(w.HTMLInputElement.prototype,'value').set.call(search,'Regal Orb')
  search.dispatchEvent(new w.Event('input',{bubbles:true}))
  const label=()=>[...w.document.querySelectorAll('.lootPrices .dropLabel')].find(e=>e.textContent.includes('富豪石'))
  await wait(()=>label()?.textContent==='D · 富豪石')
  assert.ok(label().querySelector('.dropMeter'))
  el('[aria-label="行情掉落样式"] button:last-child').click()
  // Custom B threshold above is 0.2 C = 2 E. The 5 E stack inherits it and its sound.
  await wait(()=>label()?.textContent==='B · 富豪石')
  assert.match(label().closest('button').textContent,/音效 9/)
  label().closest('button').click()
  await wait(()=>el('.dropInspect .dropLabel').textContent==='B · 富豪石')
  assert.match(el('.dropResult').textContent,/0.25 E × 20 ≈ 5 E/)
})

test('传奇低价停查要求同底各款均有三位卖家，刷新到期后保留分级和隐藏',()=>{
  const target=uniqueBases.find(t=>t.names.length===2)
  const [a,b]=target.names
  const row=(list,patch={},stopBelow=10)=>gradeUniques({...unique,stopBelow},[],{...market,
    quotes:{[target.base.en]:{...quote,base:target.base.name,offers:list,...patch}}}).rows.find(r=>r.base.en===target.base.en)
  const low=[...offers([1,2,3],a),...offers([7,8,9],b)]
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
  assert.equal(expired.hide,true)
  assert.equal(expired.tier,'C')
  assert.equal(expired.due,false)
  const high={...quote,offers:offers([1,1,1],name,'divine')}
  const due=gradeUniques(unique,[],{...market,quotes:{[en]:high},now:now+60*24*hour}).rows.find(r=>r.base.en===en)
  assert.equal(due.tier,'S')
  assert.equal(due.due,true)
  assert.equal(due.at,now)
})

test('全目录按款分开估价，单个天价和同一卖家重复报价不抬档，旧峰值不参与',()=>{
  const quotes={},old={}
  for(const {base,names} of uniqueBases){
    quotes[base.en]={...quote,base:base.name,offers:names.flatMap((n,index)=>[
      ...offers(Array(5).fill(index+1),n),{name:n,unit:'exalted',seller:0,amount:216666645},
      {name:n,unit:'exalted',seller:5,amount:27720}
    ])}
    old[base.en]={...quotes[base.en],identifiedFloor:undefined,identifiedPeak:true,sampledE:13860,lowestE:13860}
  }
  for(const r of gradeUniques(unique,[],{...market,quotes}).rows){
    assert.equal(r.price,r.names.length,r.base.name)
    assert.equal(r.hide,false)
    assert.equal(r.stopped,false)
  }
  for(const r of gradeUniques(unique,[],{...market,quotes:old}).rows){
    assert.equal(r.tier,'未知')
    assert.ok(!r.known&&r.due&&!r.hide)
  }
})

test('国服盾、头冠和长杖的富豪石挂牌保留原币，缺汇率不报高价，关键成品底子单独保护',()=>{
  for(const base of ['合板轻盾','密教头冠','雷霆长杖','毒蝰帽','吸血长剑','粗制弓']){
    const t=uniqueBases.find(x=>x.base.name===base)
    const quotes={[t.base.en]:{...quote,base,offers:t.names.flatMap(n=>offers(Array(10).fill(1),n,'regal'))}}
    const row=rates=>gradeUniques(unique,[],{...market,quotes,rates}).rows.find(x=>x.base.name===base)
    const missing=row(market.rates)
    assert.equal(missing.tier,'未知')
    assert.equal(missing.variants[0].native,'1 富豪石')
    assert.equal(missing.hide,false)
    const priced=row({...market.rates,regal:{buy:0.11,at:now}})
    assert.equal(priced.price,0.11)
    assert.equal(priced.hide,!['毒蝰帽','吸血长剑','粗制弓'].includes(base))
  }
})

test('同底逐款查询，过滤错名、已瓦，专查冰剑核对两端且不会写入底价缓存',async()=>{
  const {uniqueChecks}=await import('../src/uniqueChecks.ts')
  const searches=[]
  let q
  const m=createMarket(async(url,options)=>{
    if(options.body){
      q=JSON.parse(options.body).query
      searches.push(q.name)
      return Response.json({id:'test',result:['a','b','c','d']})
    }
    const sword=q.name==='阿格纳'
    return Response.json({result:['a','b','c','d'].map(id=>({id,item:{
      league,identified:true,frameType:3,name:id==='b'?'错名':q.name,baseType:q.type,corrupted:id==='c'?!sword:sword,
      explicitMods:['使用该武器击中时，每有一级玩家等级，附加 '+(id==='d'?'5 - 7':'4 - 8')+' 的冰霜伤害']},
      listing:{indexed:new Date().toISOString(),account:{name:id},price:{amount:1,currency:'divine'}}}))})
  },0)
  await m({action:'connect',session:'a'.repeat(30)})
  const target=uniqueBases.find(x=>x.base.name==='重革腰带')
  const [,data]=await m({action:'uniqueBase',league,base:target.base.name})
  assert.deepEqual(searches,target.names)
  assert.equal(data.offers.length,target.names.length*2)
  assert.equal(data.complete,false)
  const [,high]=await m({action:'uniqueCheck',league,index:uniqueChecks.findIndex(c=>c.name==='阿格纳'&&c.corrupted)})
  assert.equal(high.offers.length,1)
  assert.equal(q.filters.misc_filters.filters.corrupted.option,'true')
  assert.equal(q.stats[0].filters[0].value.min,6)
  const [,regular]=await m({action:'uniqueBase',league,base:'吸血长剑'})
  assert.equal(regular.identifiedFloor,true)
  assert.equal(q.filters.misc_filters.filters.corrupted.option,'false')
})
