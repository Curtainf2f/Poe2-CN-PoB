import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {JSDOM} from 'jsdom'
import {trade} from '../assistant/trade.ts'
import {createMarket,marketItem} from '../market.mjs'
import {decode,encode,storageKey} from '../src/plans.ts'
import {assessPlan} from '../src/assessment.ts'
import {trialJewel} from '../src/character.ts'
import {tradeGains} from '../src/tradeGains.ts'
import {jewelEffects,jewelStats} from '../src/jewelStats.ts'
import {jewelTrial,jewelNotice} from '../src/jewelTrade.ts'
import {allocate,emptyRoute,refund} from '../src/passives.ts'
import {preferences} from '../src/rating.ts'
import {importListings} from '../src/tradeListings.ts'
import {tradeQuery,readTradeLink} from '../src/tradeSearch.ts'

const league='测试区'
const file='Pob/examples/双持测试.json'
const example=()=>decode(readFileSync('examples/双持测试.json','utf8'))
const query=tradeQuery({category:'jewel',level:76,status:'securable',price:30,currency:'exalted'},
  [{id:'explicit.stat_1002362373',weight:1}])
const fixture=(price,name='劲风精华')=>({item:{league,frameType:2,ilvl:80,name,baseType:'红玉',identified:true,
  explicitMods:['护甲提高 17%','暴击伤害加成提高 16%','晕眩阈值提高 10%','近战伤害提高 10%','击退距离提高 10%']},
  listing:{price:{currency:'exalted',amount:price}}})
const run=args=>trade.run(trade.inputSchema.parse({file,searchMode:'jewel',...args}))

test('翡翠招架和幽影生命可按国服显式词条同时筛选',async()=>{
  const p=await run({action:'preview',base:'翡翠',requiredAffixes:{招架伤害:22,幽影生命上限:13}})
  const {query:q}=await readTradeLink(p.rounds[0].url)
  assert.equal(q.type,'翡翠')
  assert.deepEqual(q.stats.find(g=>g.type==='and').filters,[
    {id:'explicit.stat_1569159338',value:{min:22}},{id:'explicit.stat_3725547027',value:{min:13}}])
})

test('珠宝的锤类伤害和怒火上限分别使用国服对应编号',async()=>{
  assert.equal(new Set(jewelStats.map(s=>s.id)).size,jewelStats.length)
  const p=await run({action:'preview',requiredAffixes:{锤类的伤害:10,怒火上限:2}})
  const {query:q}=await readTradeLink(p.rounds[0].url)
  assert.deepEqual(q.stats.find(g=>g.type==='and').filters,[
    {id:'explicit.stat_1181419800',value:{min:10}},{id:'explicit.stat_1181501418',value:{min:2}}])
})

test('珠宝深搜按原币补齐等价物遗漏，即使首轮已读完也继续，合并去重并按 E 复核',async t=>{
  const opts={scope:'deep',price:420,equivalent:true,rate:420,chaosRate:null}
  const preview=extra=>run({...opts,action:'preview',...extra})
  const {rounds}=await preview()
  assert.equal(rounds.length,2)
  const [one,two]=rounds.map(r=>r.query)
  assert.deepEqual(one.filters.trade_filters.filters.price,{max:420})
  assert.deepEqual(two.filters.trade_filters.filters.price,{option:'divine',max:1})
  assert.deepEqual(two.stats,one.stats)
  assert.equal(two.stats.some(g=>g.type==='and'),false)
  assert.equal((await preview({scope:'normal'})).rounds.length,1)
  assert.equal((await preview({price:419})).rounds.length,1)
  const queries=[]
  t.mock.method(globalThis,'fetch',async(url,init)=>{
    if(url.endsWith('trade-leagues'))return Response.json({leagues:[league]})
    const body=JSON.parse(init.body)
    if(body.action==='status')return Response.json({connected:true,verified:true})
    queries.push(body.query)
    const item=name=>({...marketItem(fixture(20,name),league,one),price:'1 神圣石'})
    const items=[item('劲风精华')]
    if(queries.length===2)items.push(item('蛇牙流银'),{...item('超预算'),price:'2 神圣石'})
    return Response.json({total:items.length,requested:items.length,items})
  })
  const result=await run({...opts,league})
  assert.deepEqual(queries,[one,two])
  assert.equal(result.duplicates,1)
  assert.equal(result.outside,1)
  assert.deepEqual(result.rows.map(r=>r.cost),[420,420])
})

test('珠宝限定全局词条、预算、区服和非传奇，不接受武器局部攻速',async()=>{
  const request=createMarket(async()=>{throw Error('不应访问市集')})
  const submit=q=>request({action:'search',league,query:q,sort:'sum',limit:10},new AbortController().signal)
  assert.equal((await submit(query))[0],401)
  const local=structuredClone(query)
  local.stats[0].filters[0].id='explicit.stat_210067635'
  assert.equal((await submit(local))[0],400)
  assert.equal(marketItem(fixture(31),league,query),undefined)
  assert.equal(marketItem(fixture(30),'永久',query),undefined)
  const unique=fixture(1)
  unique.item.frameType=3
  assert.equal(marketItem(unique,league,query),undefined)
  assert.match(marketItem(fixture(30),league,query).raw,/物品类别: 珠宝/)
  assert.deepEqual([...jewelEffects(['攻击速度提高 4%','+1% 冰霜抗性上限','近战击中时获得 1 怒火',
    '若你近期内击中敌人，则攻击速度提高 15%']).values],[['攻击速度%',4],['冰霜抗性上限%',1],['近战击中获得怒火',1]])
})

test('共享珠宝试算对两组各生效一次，不改存档，不把物品等级当需求等级',()=>{
  const lib=example(),before=encode(lib)
  const {start}=tradeGains(lib,'左戒',{})
  const values=new Map([['近战伤害%',10]])
  const {after}=assessPlan(start,{...start.plan,[trialJewel]:values})
  for(const mode of [1,2]){
    const amount=p=>p.alternate(mode).skillStats.get('近战伤害%')??0
    assert.equal(amount(after)-amount(start.before),10)
  }
  assert.equal(encode(lib),before)
  const raw='结果\n劲风精华\n红玉\n珠宝\n物品等级: 80\n近战伤害提高 10%\n~b/o 30 exalted'
  assert.equal(importListings(raw,'珠宝',[],query).added,1)
  assert.equal(importListings(raw.replace('30 exalted','31 exalted'),'珠宝',[],query).outside,1)
})

test('离线等价物导入核对原币、分数、缺价和手填汇率',()=>{
  const q=tradeQuery({category:'jewel',status:'securable',price:25,currency:'equivalent'},null)
  const parse=price=>importListings('结果\n劲风精华\n红玉\n珠宝\n物品等级: 80\n近战伤害提高 10%\n'+price,
    '珠宝',[],q,{rate:415,chaosRate:25})
  assert.equal(parse('~b/o 1 chaos').listings[0].cost,25)
  assert.equal(parse('~b/o 1/2 chaos').listings[0].cost,12.5)
  assert.equal(parse('1×混沌石').listings[0].price,'1×混沌石')
  for(const price of ['~b/o 2 chaos','1×神圣石','~b/o 1 mirror',''])assert.equal(parse(price).outside,1)
})

test('显式计入的珠宝随存档往返，替换同款不叠加，退孔清除效果，普通备注维持原样',()=>{
  const lib=example(),p=lib.plans[lib.active]
  p.route=allocate(emptyRoute(),11753)
  delete p.route2
  const lines=fixture(30).item.explicitMods.slice(0,4)
  const calc=()=>tradeGains(decode(encode(lib)),'左戒',{}).start
  const empty=calc()
  p.route.jewels[11753]=lines.join('｜')
  assert.deepEqual(calc().before.totals,empty.before.totals)
  p.route.jewels[11753]=['计入珠宝','劲风精华',...lines].join('｜')
  const saved=calc(),values=jewelEffects(lines).values
  assert.equal(values.size,4)
  for(const mode of [1,2])for(const [key,value] of values){
    const get=s=>s.before.alternate(mode).skillStats.get(key)??0
    assert.equal(get(saved)-get(empty),value)
  }
  assert.match(jewelNotice(saved),/替换「劲风精华」/)
  assert.equal(jewelTrial(saved,preferences(lib.weights))(values).rating.score,0)
  p.route=refund(p.route,11753)
  assert.deepEqual(p.route.jewels,{})
  assert.deepEqual(calc().before.totals,empty.before.totals)
})

test('珠宝 MCP 可预览、回读、按整颗试穿并优先同分低价，列出未计入效果',async t=>{
  const requiredAffixes={近战伤害:10,护甲:17}
  const preview=await run({action:'preview',base:'红玉',requiredAffixes})
  const {query:q}=await readTradeLink(preview.rounds[0].url)
  assert.equal(q.type,'红玉')
  assert.equal(q.filters.trade_filters.filters.price.max,30)
  assert.equal(q.filters.type_filters.filters.category.option,'jewel')
  assert.deepEqual(q.stats.find(g=>g.type==='and').filters.map(f=>f.value.min),[10,17])
  await assert.rejects(run({action:'preview',slot:'主手'}),/不接受/)
  await assert.rejects(run({action:'preview',requiredAffixes:{不存在:1}}),/无法唯一匹配/)
  t.mock.method(globalThis,'fetch',async(url,init)=>{
    if(url.endsWith('trade-leagues'))return Response.json({leagues:[league]})
    const body=JSON.parse(init.body)
    if(body.action==='status')return Response.json({connected:true,verified:true})
    assert.deepEqual(body.query,q)
    const cheaper=fixture(20,'蛇牙流银')
    cheaper.item.corrupted=true
    return Response.json({total:2,requested:2,queryId:'sample',items:[marketItem(fixture(30),league,q),
      marketItem(cheaper,league,q)]})
  })
  const {rows}=await run({league,base:'红玉',requiredAffixes})
  assert.deepEqual(rows.map(r=>r.price),['20 崇高石','30 崇高石'])
  assert.deepEqual(rows.map(r=>r.corrupted),[true,false])
  assert.ok(rows[0].score>0&&rows[0].mappingDps>0&&rows[0].bossDps>0)
  assert.deepEqual(rows[0].unknown,['击退距离提高 10%'])
  assert.equal(rows[0].known.length,4)
})

async function openJewels(t,local=false){
  const url=local?'http://127.0.0.1:18742/#trade':'https://local.test/#trade'
  const {window:w}=new JSDOM(readFileSync('装备解析器.html','utf8'),{url,runScripts:'outside-only'})
  t.after(()=>w.close())
  Object.assign(w,{Blob,Response,CompressionStream})
  w.localStorage.setItem(storageKey,encode(example()))
  const el=s=>w.document.querySelector(s)
  const button=name=>[...w.document.querySelectorAll('button')].find(b=>b.textContent===name)
  const wait=async fn=>{
    for(let i=0;i<300;i++){
      if(fn())return
      await new Promise(resolve=>setTimeout(resolve,20))
    }
    assert.fail(String(fn)+' '+el('.tradePage')?.textContent?.slice(0,320))
  }
  let request
  if(local)w.fetch=async(url,init)=>{
    if(url==='/api/trade-leagues')return Response.json({leagues:[league]})
    const body=JSON.parse(init.body)
    if(body.action==='status')return Response.json({connected:true,verified:true})
    request=body
    return Response.json({total:1,requested:1,queryId:'sample',items:[marketItem(fixture(30),league,query)]})
  }
  w.eval(el('script').textContent)
  await wait(()=>button('珠宝'))
  button('珠宝').click()
  return {w,wait,el,button,request:()=>request}
}

test('本机珠宝市集按角色权重发起查询并显示双场景增幅',async t=>{
  const {wait,button,el,request}=await openJewels(t,true)
  await wait(()=>el('.tradeNotes')?.textContent.includes('空孔')&&button('一键搜索并排名')?.disabled===false)
  button('一键搜索并排名').click()
  await wait(()=>el('.rankItem summary')?.textContent.includes('劲风精华'))
  assert.equal(request().sort,'sum')
  assert.equal(request().query.filters.type_filters.filters.category.option,'jewel')
  assert.match(el('.rankItem summary').textContent,/刷图秒伤.*首领秒伤/)
  assert.match(el('.rankItem a').href,/sample$/)
})

test('离线市集可切到珠宝、生成条件、粘贴试算并切回装备',async t=>{
  const {w,wait,el,button}=await openJewels(t)
  await wait(()=>el('.tradeDirect a')&&el('.tradeNotes')?.textContent.includes('空孔'))
  assert.equal((await readTradeLink(el('.tradeDirect a').href)).query.filters.type_filters.filters.category.option,'jewel')
  const event=new w.Event('paste',{bubbles:true,cancelable:true})
  Object.defineProperty(event,'clipboardData',{value:{getData:()=>marketItem(fixture(30),league,query).raw}})
  el('.tradePaste').dispatchEvent(event)
  await wait(()=>el('.rankItem summary')?.textContent.includes('劲风精华'))
  assert.match(el('.rankDetail').textContent,/未计入 · 击退距离提高 10%/)
  button('加入装备库').click()
  await wait(()=>el('.rankDetail')?.textContent.includes('已在装备库'))
  assert.equal(decode(w.localStorage.getItem(storageKey)).items.at(-1).name,'劲风精华')
  button('角色试穿').click()
  await wait(()=>button('主手'))
})
