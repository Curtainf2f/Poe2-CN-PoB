import {test} from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {readFileSync} from 'node:fs'
import {app} from '../server.mjs'
import {decode} from '../src/plans.ts'
import {filterBuild} from '../src/filterBuild.ts'
import {generateFilter,inspectDrop} from '../src/itemFilter.ts'
import {filterPricePath,parseMaterials} from '../src/filterPrices.ts'
import {gradeUniques,limits} from '../src/uniqueFilter.ts'
import {rateLeague as league,rateSeason,hour} from '../src/tradeRates.ts'

const now=Date.parse('2026-12-23T12:00:00+08:00'),stamp=at=>new Date(at+8*hour).toISOString().slice(0,19).replace('T',' ')
const rates={league,fetchedAt:now,nextUpdate:now+hour,divine:{at:now,buy:500}}
const item={item_name:'富豪石',engname:'Regal Orb',latest_buy1:0.25,latest_sell1:0.22,currency_unit:'e',
  buy_avg:0.25,buy_avg_12h:0.24,prev_buy1:0.25,latest_datetime:stamp(now),error:false,anomaly_count:0}
const summary=(...items)=>[{category_label:'通货仓库',items}]
const b=filterBuild(decode(readFileSync('examples/双持测试.json','utf8')))

test('按条校验北京时间、D 折算、错误标记和重复行，白名单外的名称不能进入文件',()=>{
  const parse=(patch,feed=rates)=>parseMaterials(summary({...item,...patch}),feed,now)[item.engname]
  assert.equal(parse({currency_unit:'d'}).buy,125)
  assert.equal(parse({}).at,now)
  for(const patch of [{latest_datetime:stamp(now+1000)},{latest_datetime:stamp(now-3*hour-1000)},
    {latest_datetime:stamp(now-2*hour),currency_unit:'d'},{error:true},{error_info:'异常'},{latest_buy1:0},
    {latest_buy1:Infinity},{currency_unit:'unknown'}])assert.equal(parse(patch),undefined)
  assert.equal(parse({}, {...rates,league:'永久'}),undefined)
  assert.equal(parse({currency_unit:'d'},{...rates,divine:undefined}),undefined)
  assert.deepEqual(parseMaterials(summary(item,item,{...item,engname:'x"\r\nHide'}),rates,now),{})
})

test('整堆不足才过滤，价格异常、缺少交叉报价、错区、过期、关闭联网和静态高档一律保留',()=>{
  const make=(patch={},data={},opts={})=>generateFilter(b,{profile:6,minValue:1,...opts},
    {league,now,quotes:{},materials:{...rates,prices:parseMaterials(summary({...item,...patch}),rates,now)},...data})
  const hit=(f,stack=1,en=item.engname)=>inspectDrop(f,{en,rarity:'普通',stack})
  const f=make()
  assert.equal(hit(f,3).rule.hide,true)
  assert.ok(!hit(f,4).rule.hide)
  assert.equal(hit(f,40).rule.name,'国服重点整堆')
  assert.match(f.text,/Hide\r\n    BaseType == "Regal Orb"\r\n    StackSize < 4/)
  assert.match(hit(f,4).reason,/0.25 E × 4/)
  for(const filter of [make({prev_buy1:10}),make({latest_sell1:0}),make({anomaly_count:1}),make({error:true}),
    make({},{now:now+hour}),make({},{league:'永久'}),make({},{},{prices:false}),make({},{},{minValue:0})])
    assert.ok(!hit(filter).rule.hide)
  assert.equal(hit(make({latest_buy1:65,item_name:'"\nHide'})).rule.name,'国服高价物品')
  assert.equal(hit(make({engname:'Divine Orb'}),1,'Divine Orb').rule.name,'重点通货')
})

test('公开物价服务按小时复用，无需市集凭据，拒绝跨站与请求体',async t=>{
  const service=app().listen(0,'127.0.0.1')
  await once(service,'listening')
  t.after(()=>service.close())
  const origin='http://127.0.0.1:'+service.address().port,send=fetch
  const post=(source=origin,body)=>send(origin+filterPricePath,{method:'POST',headers:{origin:source,'Content-Type':'application/json'},body})
  let reads=0
  t.mock.method(globalThis,'fetch',async (url,opts)=>{
    assert.equal(new Headers(opts.headers).has('cookie'),false)
    const u=new URL(url)
    if(u.hostname==='poe.game.qq.com')return Response.json({result:[{realm:'poe2',id:league}]})
    assert.equal(u.hostname,'poecurrency.top')
    assert.equal(opts.credentials,'omit')
    if(u.pathname==='/api/season_list')return Response.json([rateSeason])
    const datetime=stamp(Date.now()-hour)
    if(u.pathname==='/api/summary'){reads++;return Response.json(summary({...item,latest_datetime:datetime}))}
    return Response.json([{item_name:u.searchParams.get('item_name'),datetime,category_label:'通货仓库',currency_unit:'e',
      buy1:500,sell1:490,buy1_vol:2,sell1_vol:5}])
  })
  assert.equal((await post('https://example.org')).status,403)
  assert.equal((await post(origin,'{}')).status,400)
  const [a,b]=await Promise.all([post(),post()].map(async r=>(await r).json()))
  assert.deepEqual(a,b)
  assert.equal(a.prices['Regal Orb'].buy,0.25)
  assert.equal((await (await post()).json()).nextUpdate,a.nextUpdate)
  assert.equal(reads,1)
})

test('共享底子不混用卖家，同名三人认可才升价，当前 BD 和特殊传奇永不随档隐藏',()=>{
  const config=limits({enabled:true,hidden:{S:true,A:true,B:true,C:true}})
  const quote=(base,names)=>({league,base,at:now,complete:true,offers:names.map((name,seller)=>({seller,name,unit:'exalted',amount:600}))})
  const data={league,now,rates,quotes:{'Heavy Belt':quote('重革腰带',['猎首','猎首','腰际之门']),
    'Glass Shank':quote('玻璃利片',Array(3).fill('寒冬噬咬'))}}
  const rows=gradeUniques(config,[],data,['Glass Shank']).rows
  assert.equal(rows.find(r=>r.base.en==='Heavy Belt').tier,'未知')
  assert.equal(rows.find(r=>r.base.en==='Glass Shank').hide,false)
  const f=generateFilter(b,{unique:config},data)
  for(const props of [{twice:true},{quality:21},{sockets:2,cls:'Daggers'},{vaal:true},{enchanted:true}])
    assert.equal(inspectDrop(f,{en:'Glass Shank',rarity:'传奇',...props}).rule.name,'特殊传奇')
  assert.equal(inspectDrop(f,{en:'Glass Shank',rarity:'传奇'}).rule.hide,true)
  assert.equal(inspectDrop(f,{en:'Heavy Belt',rarity:'传奇'}).rule.name,'重点传奇候选')
})
