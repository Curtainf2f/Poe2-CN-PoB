import {test} from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {mkdirSync,mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {mergeCache,readArchive} from '../src/portableMarket.ts'
import {resolveRates} from '../src/tradeRates.ts'
import {app} from '../server.mjs'
import {createExchangeRates,createFilterPrices} from '../src/exchangeRates.ts'
import {decode} from '../src/plans.ts'
import {filterBuild} from '../src/filterBuild.ts'
import {generateFilter,inspectDrop} from '../src/itemFilter.ts'
import {filterPricePath,parseMaterials,marketItems,materialBook} from '../src/filterPrices.ts'
import {styles} from '../src/filterRules.ts'
import {bands,steps,dropBands,dropStyle,presentation} from '../src/filterPresentation.ts'
import {filterRates,gradeUniques,limits} from '../src/uniqueFilter.ts'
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
  assert.equal(parse({latest_datetime:stamp(now-90*hour),currency_unit:'d'}).buy,125)
  for(const patch of [{latest_datetime:stamp(now+1000)},{latest_datetime:'bad'},
    {error:true},{error_info:'异常'},{latest_buy1:0},
    {latest_buy1:Infinity},{currency_unit:'unknown'}])assert.equal(parse(patch),undefined)
  assert.equal(parse({}, {...rates,league:'永久'}),undefined)
  assert.equal(parse({currency_unit:'d'},{...rates,divine:undefined}),undefined)
  assert.deepEqual(parseMaterials(summary(item,item,{...item,engname:'x"\r\nHide'}),rates,now),{})
})

test('行情物品按满堆决定显示，按地上数量分档，等于门槛也保留单个掉落',()=>{
  const make=(patch={},data={},opts={})=>generateFilter(b,{profile:6,minPrice:100,...opts},
    {league,now,rates,quotes:{},materials:{...rates,prices:parseMaterials(summary({...item,...patch}),rates,now)},...data})
  const hit=(f,stack=1,en=item.engname)=>inspectDrop(f,{en,rarity:'普通',stack})
  const f=make()
  assert.equal(f.plan.minStack,5)
  assert.equal(hit(f).rule.style.band,'D')
  assert.equal(hit(f,4).rule.style.band,'C')
  assert.ok(hit(f,20).rule.style.size>hit(f,4).rule.style.size)
  assert.match(f.blocks[hit(f,4).index],/StackSize >= 4/)
  assert.match(hit(f,4).reason,/0.25 E × 4.*满堆 20 件 ≈ 5 E/)
  const exact=make({latest_buy1:.29,latest_sell1:.29,buy_avg:.29,buy_avg_12h:.29,prev_buy1:.29},{},{minStack:5.8})
  assert.ok(!hit(exact).rule.hide)
  const low=make({},{},{minStack:5.01})
  for(const count of [1,20])assert.equal(hit(low,count).rule.hide,true)
  assert.doesNotMatch(low.blocks[hit(low).index],/StackSize/)
  assert.equal(hit(make({latest_buy1:.2,latest_sell1:.19,buy_avg:.2,buy_avg_12h:.2,prev_buy1:.2})).rule.hide,true)
  for(const filter of [make({prev_buy1:10},{},{minStack:10}),make({latest_sell1:0},{},{minStack:10}),
    make({anomaly_count:1},{},{minStack:10}),make({error:true}),make({},{now:now+hour}),make({},{league:'永久'}),
    make({},{},{prices:false}),make({},{},{minStack:0})])assert.ok(!hit(filter).rule.hide)
  assert.ok(hit(make({latest_buy1:65,item_name:'"\nHide'})).rule.style.unpriced)
})

test('各币种各取较新有效报价，D 计价材料、C 档边界和导出说明随汇率重算，过期继续按最后报价分档',()=>{
  const make=(en,buy,at=now)=>({...marketItems.get(en),buy,at,unit:'e',raw:buy,active:true})
  const prices={'Divine Orb':make('Divine Orb',450,now-hour),'Chaos Orb':make('Chaos Orb',32),
    'Mirror of Kalandra':{...make('Mirror of Kalandra',900,now-hour),unit:'d',raw:2},
    'Adept Rune':make('Adept Rune',28)}
  const data={league,now,quotes:{},rates:{...rates,chaos:{buy:20,at:now-hour}},materials:{...rates,prices}}
  const f=generateFilter(b,{},data)
  const grade=f=>inspectDrop(f,{en:'Adept Rune',rarity:'普通'}).rule.style.band
  assert.equal(grade(f),'C')
  assert.equal(f.prices.get('Divine Orb').at,now)
  assert.equal(f.prices.get('Mirror of Kalandra').buy,1000)
  assert.match(f.text,/1 D ≈ 500 E（12-23 12:00）.*1 C ≈ 32 E（12-23 12:00）/)
  prices['Chaos Orb'].active=false
  assert.equal(grade(generateFilter(b,{},data)),'B')
  const expired=generateFilter(b,{},{...data,now:now+hour})
  assert.match(expired.text,/1 D ≈ 500 E.*1 C ≈ 20 E/)
  assert.equal(expired.prices.size,4)
  assert.equal(grade(expired),'B')
  assert.equal(expired.prices.get('Mirror of Kalandra').buy,1000)
})

test('全站行情包含非通货分类，单件也走行情门槛，未报价不能隐藏，满堆上限按具体物品读取',()=>{
  const gem="Ahn's Citadel",rune='Adept Rune',splinter='Breach Splinter'
  const names=[gem,rune,splinter,'Bat Idol','Expedition Logbook','Vaal Siphoner','Call of the Shadows']
  assert.deepEqual(names.map(n=>marketItems.get(n).cap),[1,10,300,1,10,10,5])
  const rows=names.map((eng_name,i)=>({...marketItems.get(eng_name),eng_name,category_label:marketItems.get(eng_name).category,
    currency_unit:'e',latest_buy1:[4,.5,.02,5,.4,.5,1][i],latest_buy1_vol:10,latest_datetime:stamp(now)}))
  const prices=parseMaterials(rows,rates,now,true)
  const make=opts=>generateFilter(b,opts,{league,now,rates,quotes:{},materials:{...rates,prices}})
  const f=make({minPrice:0})
  const hit=(f,en,stack=1,extra={})=>inspectDrop(f,{en,rarity:'普通',stack,...extra}).rule
  assert.ok(hit(f,gem).hide)
  assert.ok(hit(f,'Expedition Logbook',1,{cls:'Expedition Logbook'}).hide)
  assert.ok(!hit(f,'Bat Idol',1,{rarity:'传奇'}).hide)
  assert.ok(!hit(make({minPrice:100,minStack:0}),gem).hide)
  assert.equal(hit(f,rune).style.band,'D')
  assert.equal(hit(f,rune,2).style.band,'C')
  assert.equal(hit(f,splinter,300).style.band,'C')
  assert.ok(hit(f,'Regal Orb').style.unpriced)
  assert.equal(hit(f,'Regal Orb').style.icon,'1 White Diamond')
  const thin=parseMaterials([{...rows[0],latest_buy1_vol:0}],rates,now,true)
  const uncertain=generateFilter(b,{}, {league,now,rates,quotes:{},materials:{...rates,prices:thin}})
  assert.ok(!hit(uncertain,gem).hide)
  assert.match(inspectDrop(uncertain,{en:gem,rarity:'普通'}).reason,/报价待核实/)
  for(const patch of [{eng_name:'unrecognized'},{category_label:'通货仓库'},{latest_datetime:stamp(now+hour)},{currency_unit:'x'}])
    assert.deepEqual(parseMaterials([{...rows[0],...patch}],rates,now,true),{})
})

test('功能提示与价值分档、暂无估价的底色和地图标记分开',()=>{
  const config=presentation()
  const priced=bands.flatMap(t=>steps.map(n=>dropStyle(t,config,n)))
  const market=[...priced,dropStyle('未知',config)]
  for(const [key,s] of Object.entries(styles)){
    if(s.unpriced)continue
    assert.equal(s.bg,'0 0 0 0',key)
    assert.ok(!market.some(m=>m.bg===s.bg),key)
    if(s.icon)assert.match(s.icon,/^[012] (Cyan|Pink|Yellow) (Square|Cross)$/,key)
    if(s.beam)assert.equal(s.beam,s.icon.split(' ')[1]+' Temp',key)
  }
  for(const s of market){
    assert.doesNotMatch(s.icon??'',/Cyan|Pink|Yellow|Square|Cross/)
    assert.doesNotMatch(s.beam??'',/Cyan|Pink|Yellow/)
  }
})

test('暂无估价使用浅底深字和白菱形，崇高石深绿底和混沌石亮蓝底在四级中保持区分',()=>{
  const config=presentation()
  const pending=dropStyle('未知',config)
  const channels=rgb=>rgb.split(' ').map(Number)
  assert.equal(pending.icon,'1 White Diamond')
  assert.ok(Math.min(...channels(pending.bg))>200)
  assert.ok(Math.max(...channels(pending.text))<50)
  for(const step of [0,1,2,3]){
    const c=dropStyle('C',config,step)
    const b=dropStyle('B',config,step)
    assert.equal(c.icon,'2 Green Circle')
    assert.equal(b.icon,'1 Blue Triangle')
    assert.equal(b.beam,'Blue Temp')
    assert.ok(channels(c.bg)[1]>channels(c.bg)[2])
    assert.ok(channels(b.bg)[2]>channels(b.bg)[1]&&channels(b.bg)[1]>150)
    assert.ok(Math.max(...channels(b.text))<50)
    assert.ok(Math.max(...channels(c.bg))<120)
    assert.ok(Math.min(...channels(c.text))>160)
  }
})

test('按 D、C、E 划分六档，每档在四级中渐亮，兼容旧音效并忽略旧版不同单位的价格',()=>{
  const config=presentation({s:3,a:50,b:10,c:0,divine:false,sounds:{A:15}})
  assert.equal(config.sounds.A,15)
  const levels=dropBands(config,600,40)
  for(const [price,expected] of [[4800,'SS'],[4799,'S'],[600,'S'],[599,'A'],[300,'A'],[299,'B'],
    [40,'B'],[39,'C'],[1,'C'],[.99,'D'],[undefined,'未知']])assert.equal(levels.tier(price),expected)
  for(const [band,low,high] of [['D',.01,1],['C',1,40],['B',40,300],['A',300,600],['S',600,4800],['SS',4800,76800]]){
    const colors=new Set()
    for(let i=0;i<4;i++){
      const price=low*(high/low)**((i+.5)/4)
      const step=levels.step(band,price)
      const style=dropStyle(band,config,step)
      assert.equal(step,i)
      assert.ok(style.size<=45)
      colors.add(style.bg)
    }
    assert.equal(colors.size,4)
  }
})

test('明细缺价时只展示汇总的过期报价，离线保留且不参与过滤',async t=>{
  t.mock.timers.enable({apis:['Date'],now})
  const en='Preserved Vertebrae',category_label='深渊通货'
  const row={engname:en,item_name:'遗存椎骨',error:true,error_info:'数据已过时超过24h',
    latest_datetime:stamp(now-84*hour),currency_unit:'e',latest_buy1:54,latest_sell1:0}
  t.mock.method(globalThis,'fetch',async url=>new URL(url).pathname==='/api/summary'
    ?Response.json([{category_label,items:[row,{...row,engname:'Preserved Rib',item_name:'遗存肋骨',error_info:'OCR错误'}]}])
    :Response.json({page:1,total_pages:1,items:[{eng_name:en},{...item,name:item.item_name,eng_name:item.engname,category_label:'通货仓库'}]}))
  const materials=await createFilterPrices({get:async()=>rates})()
  const cache={quotes:{}}
  mergeCache(cache,league,{materials},now)
  assert.equal(cache.materials.prices['Regal Orb'].buy,.25)
  assert.equal(cache.materials.prices[en],undefined)
  assert.deepEqual(Object.keys(cache.materials.history),[en])
  assert.equal(materialBook(cache.materials.history[en]),'买入 54E / 件')
})

test('公开全分类明细按页批量读取并复用，不为单个物品访问市集',async t=>{
  t.mock.timers.enable({apis:['Date'],now})
  const calls=[]
  t.mock.method(globalThis,'fetch',async url=>{
    const u=new URL(url)
    assert.equal(u.pathname,'/api/db/items')
    assert.equal(u.searchParams.get('version'),'2')
    assert.equal(u.searchParams.has('category_label'),false)
    const page=Number(u.searchParams.get('page'))
    calls.push(page)
    const en=page===1?'Regal Orb':"Ahn's Citadel"
    const {category,name}=marketItems.get(en)
    return Response.json({page,total_pages:2,items:[{eng_name:en,category_label:category,name,latest_buy1:2,
      latest_buy1_vol:1,currency_unit:'e',latest_datetime:stamp(now),history_rows:[
        {item_name:name,category_label:category,currency_unit:'e',datetime:stamp(now-hour),buy1:2,buy1_vol:1}]}]})
  })
  const get=createFilterPrices({get:async()=>rates})
  const [one,two]=await Promise.all([get(),get()])
  assert.equal(one,two)
  assert.equal(await get(),one)
  assert.deepEqual(calls,[1,2])
  assert.equal(one.prices["Ahn's Citadel"].ceiling,2)
  assert.equal(one.prices['Exalted Orb'].buy,1)
  assert.equal(one.prices['Regal Orb'].buy,2)
})

test('全站接口同步较新的汇率，不用较旧的单币报价覆盖较新的全站数据',async t=>{
  t.mock.timers.enable({apis:['Date'],now})
  const exchange={get:async()=>({...rates,chaos:{buy:21,at:now-hour}})}
  const row=(eng_name,latest_buy1,time)=>({eng_name,name:marketItems.get(eng_name).name,
    category_label:'通货仓库',currency_unit:'e',latest_datetime:stamp(time),latest_buy1,latest_buy1_vol:10})
  t.mock.method(globalThis,'fetch',async()=>Response.json({page:1,total_pages:1,items:[
    row('Divine Orb',400,now-hour),row('Chaos Orb',30,now)
  ]}))
  const {prices}=await createFilterPrices(exchange)()
  assert.equal(prices['Divine Orb'].buy,500)
  assert.equal(prices['Divine Orb'].at,now)
  assert.equal(prices['Chaos Orb'].buy,30)
})

test('已确认赛季时，实时汇率缺失不阻止读取材料，空表五分钟后重试',async t=>{
  t.mock.timers.enable({apis:['Date'],now})
  let summaries=0
  t.mock.method(globalThis,'fetch',async url=>{
    const u=new URL(url)
    if(u.pathname==='/api/season_list')return Response.json([rateSeason])
    if(u.pathname==='/api/summary')return Response.json(++summaries===1?summary(item):summaries===2?[]:summary({...item,latest_buy1:2,latest_datetime:stamp(Date.now())}))
    return Response.json([{item_name:u.searchParams.get('item_name'),datetime:stamp(now),
      category_label:'通货仓库',currency_unit:'e',buy1:500,sell1:490,buy1_vol:2,sell1_vol:5,error:Date.now()===now}])
  })
  const exchange=createExchangeRates(async()=>[league],false)
  const get=createFilterPrices(exchange)
  const first=await get()
  assert.equal(first.prices[item.engname].buy,.25)
  assert.equal(first.nextUpdate,now+300000)
  assert.equal(summaries,1)
  t.mock.timers.tick(299999)
  assert.equal(await get(),first)
  t.mock.timers.tick(1)
  const empty=await get()
  assert.equal(empty.nextUpdate,now+600000)
  assert.deepEqual(empty.prices,first.prices)
  assert.ok(empty.warning)
  t.mock.timers.tick(300000)
  const recovered=await get()
  assert.equal(recovered.prices[item.engname].buy,2)
  assert.equal(recovered.nextUpdate,Date.now()+300000)
  assert.equal(recovered.warning,undefined)
})

test('全站行情整点复查，延迟一分钟再查，更新后五分钟复查',async t=>{
  t.mock.timers.enable({apis:['Date'],now:now-10000})
  let at=now-hour
  t.mock.method(globalThis,'fetch',async()=>Response.json({page:1,total_pages:1,items:[
    {...item,name:item.item_name,eng_name:item.engname,category_label:'通货仓库',latest_datetime:stamp(at)}]}))
  const get=createFilterPrices({get:async()=>rates})
  assert.equal((await get()).nextUpdate,now)
  t.mock.timers.tick(10000)
  assert.equal((await get()).nextUpdate,now+60000)
  at=now
  t.mock.timers.tick(60000)
  assert.equal((await get()).nextUpdate,now+360000)
})

test('公开物价服务独立复用，无需市集凭据，拒绝跨站与请求体',async t=>{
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

test('过滤器按物品和币种保留报价，错区、回退、缺页和失败不抹除，购物不引用旧汇率',t=>{
  t.mock.timers.enable({apis:['Date'],now})
  const old=now-8*24*hour
  const q=(en,buy,at=old)=>({...marketItems.get(en),buy,raw:buy,unit:'e',at,active:true})
  const first={league,fetchedAt:old,nextUpdate:old+hour}
  const cache={quotes:{}}
  mergeCache(cache,league,{
    rates:{...first,divine:{buy:410,at:old},chaos:{buy:20,at:old}},
    materials:{...first,prices:{'Iron Rune':q('Iron Rune',.5),'Greater Orb of Transmutation':q('Greater Orb of Transmutation',.2),
      'Omen of Abyssal Echoes':{...q('Omen of Abyssal Echoes',410),raw:1,unit:'d',at:old-hour,quotedAt:old}}}
  },now)
  const feed={league,fetchedAt:now,nextUpdate:now+hour}
  mergeCache(cache,league,{rates:{...feed,chaos:{buy:25,at:now}},materials:{...feed,prices:{
    'Iron Rune':q('Iron Rune',.1,old-hour),
    'Omen of Abyssal Echoes':q('Omen of Abyssal Echoes',1,old-1),
    'Greater Orb of Transmutation':q('Greater Orb of Transmutation',.3,now)
  }}},now)
  mergeCache(cache,league,{materials:{...feed,league:'永久',prices:{'Iron Rune':q('Iron Rune',3,now)}}},now)
  mergeCache(cache,league,{materials:{...feed,prices:{'Iron Rune':q('Iron Rune',4,now+hour)}}},now)
  const saved=readArchive(JSON.parse(JSON.stringify({[league]:cache})))[league]
  const data={...saved,league,now}
  assert.equal(saved.materials.prices['Iron Rune'].at,old)
  assert.equal(saved.materials.prices['Iron Rune'].buy,.5)
  assert.equal(saved.materials.prices['Greater Orb of Transmutation'].buy,.3)
  assert.equal(filterRates(data).d,410)
  assert.equal(filterRates(data).c,25)
  assert.equal(resolveRates(league,{},saved.rates,now).rateTimes.divine,undefined)
  const updated=generateFilter(b,{},data)
  assert.equal(updated.prices.get('Omen of Abyssal Echoes').buy,410)
  assert.equal(updated.prices.get('Omen of Abyssal Echoes').at,old)
  mergeCache(saved,league,{rates:{...feed,divine:{buy:600,at:now}}},now)
  assert.equal(generateFilter(b,{},{...saved,league,now}).prices.get('Omen of Abyssal Echoes').buy,600)
  assert.equal(filterRates({...saved,league,now}).c,25)
})

test('过滤器本机服务重启后先复用缓存，到期断网保留原报价并重试，恢复后只更新新采样',async t=>{
  mkdirSync('../.tmp',{recursive:true})
  const dir=mkdtempSync('../.tmp/filter-prices-')
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const send=fetch
  let reads=0,offline=false
  t.mock.timers.enable({apis:['Date'],now})
  t.mock.method(globalThis,'fetch',async url=>{
    const u=new URL(url)
    if(u.hostname==='poe.game.qq.com')return Response.json({result:[{realm:'poe2',id:league}]})
    if(offline)throw Error()
    if(u.pathname==='/api/season_list')return Response.json([rateSeason])
    if(u.pathname==='/api/db/items'){
      reads++
      const en=reads===1?'Iron Rune':'Greater Orb of Transmutation'
      return Response.json({page:1,total_pages:1,items:[{eng_name:en,name:marketItems.get(en).name,
        category_label:marketItems.get(en).category,latest_datetime:stamp(Date.now()),currency_unit:'e',latest_buy1:.5,latest_buy1_vol:8}]})
    }
    return Response.json([])
  })
  const open=async()=>{
    const service=app(undefined,null,undefined,undefined,undefined,dir+'/prices.json').listen(0,'127.0.0.1')
    await once(service,'listening')
    t.after(()=>service.close())
    const origin='http://127.0.0.1:'+service.address().port
    return async()=> (await send(origin+filterPricePath,{method:'POST',headers:{origin,'Content-Type':'application/json'}})).json()
  }
  const first=await open()
  assert.equal((await first()).prices['Iron Rune'].buy,.5)
  const get=await open()
  assert.equal((await get()).prices['Iron Rune'].at,now)
  assert.equal(reads,1)
  t.mock.timers.tick(40*24*hour)
  offline=true
  const fallback=await get()
  assert.ok(fallback.warning)
  assert.equal(fallback.prices['Iron Rune'].at,now)
  assert.equal(fallback.nextUpdate,Date.now()+300000)
  offline=false
  t.mock.timers.tick(300000)
  const recovered=await get()
  assert.equal(recovered.prices['Iron Rune'].at,now)
  assert.equal(recovered.prices['Greater Orb of Transmutation'].at,Date.now())
  assert.equal(reads,2)
})

test('共享底子按最高价提示，样本不足仍保护，当前 BD 和特殊传奇永不随档隐藏',()=>{
  const config=limits({enabled:true,hidden:{S:true,A:true,B:true,C:true}})
  const quote=(base,names)=>({league,base,at:now,identifiedFloor:true,complete:true,offers:names.map((name,seller)=>({seller,name,unit:'exalted',amount:600}))})
  const data={league,now,rates,quotes:{'Heavy Belt':quote('重革腰带',['猎首','猎首','猎首','腰际之门']),
    'Glass Shank':quote('玻璃利片',Array(3).fill('寒冬噬咬'))}}
  const rows=gradeUniques(config,[],data,['Glass Shank']).rows
  assert.equal(rows.find(r=>r.base.en==='Heavy Belt').tier,'S')
  assert.equal(rows.find(r=>r.base.en==='Glass Shank').hide,false)
  const f=generateFilter(b,{unique:config},data)
  for(const props of [{twice:true},{quality:21},{sockets:2,cls:'Daggers'},{vaal:true},{enchanted:true}])
    assert.equal(inspectDrop(f,{en:'Glass Shank',rarity:'传奇',...props}).rule.name,'特殊传奇')
  assert.equal(inspectDrop(f,{en:'Glass Shank',rarity:'传奇'}).rule.name,'传奇 S')
  const low=generateFilter(b,{unique:config,minPrice:601},data)
  assert.ok(inspectDrop(low,{en:'Glass Shank',rarity:'传奇'}).rule.hide)
  assert.ok(!inspectDrop(low,{en:'Heavy Belt',rarity:'传奇'}).rule.hide)
  assert.equal(inspectDrop(f,{en:'Heavy Belt',rarity:'传奇'}).rule.name,'传奇 S')
})

test('缓存跨天后按最后报价分档，过期橙框保留堆叠和音效，停用低价隐藏',()=>{
  const rows=[['Iron Rune',.5,6],['Greater Orb of Transmutation',.2,26],['Omen of Abyssal Echoes',720,1]]
    .map(([eng_name,latest_buy1,age])=>{
      const {name,category}=marketItems.get(eng_name)
      return {name,category_label:category,eng_name,currency_unit:'e',latest_buy1,latest_buy1_vol:10,
        latest_datetime:stamp(now-age*hour)}
    })
  const prices=parseMaterials(rows,rates,now,true)
  const data={league,now,quotes:{},rates:{...rates,divine:{buy:687,at:now}},materials:{...rates,prices}}
  const make=(time,minStack=5)=>generateFilter(b,{profile:6,minStack},{...data,now:time})
  const later=now+60*24*hour
  const f=make(later)
  const hit=(f,en,stack=1)=>inspectDrop(f,{en,rarity:'普通',stack}).rule
  assert.equal(hit(make(now,10),'Iron Rune').hide,true)
  for(const [en,count] of [['Iron Rune',2],['Greater Orb of Transmutation',5]]){
    assert.equal(hit(f,en).style.band,'D')
    assert.equal(hit(f,en,count).style.band,'C')
    assert.equal(hit(make(later,10),en).style.border,'255 128 32')
  }
  assert.equal(hit(f,'Omen of Abyssal Echoes').style.band,'S')
  assert.equal(hit(f,'Omen of Abyssal Echoes',8).style.band,'SS')
  assert.equal(hit(f,'Omen of Abyssal Echoes').style.sound,6)
  assert.ok(hit(generateFilter(b,{},{...data,league:'永久'}),'Iron Rune').style.unpriced)
})

test('左旋消抹预兆按单件显示原币双向价格，缺量或倒挂时不报卖价',()=>{
  const en='Omen of Sinistral Erasure'
  const row={name:'左旋消抹预兆',eng_name:en,category_label:'预兆',currency_unit:'d',latest_datetime:stamp(now),
    latest_buy1:6.75,latest_sell1:6.5,latest_buy1_vol:30,latest_sell1_vol:689}
  const quote=patch=>parseMaterials([{...row,...patch}],rates,now,true)[en]
  assert.equal(quote({}).buy,3375)
  assert.equal(materialBook(quote({})),'买入 6.75D · 卖出 6.5D / 件')
  for(const patch of [{latest_sell1_vol:0},{latest_sell1:7},{latest_sell1:0}])
    assert.equal(materialBook(quote(patch)),'买入 6.75D / 件')
  assert.equal(materialBook(parseMaterials(summary(item),rates,now)[item.engname]),'买入 0.25E · 卖出 0.22E / 件')
})
