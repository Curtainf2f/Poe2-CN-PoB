import {test} from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {readFileSync} from 'node:fs'
import {app} from '../server.mjs'
import {createExchangeRates,createFilterPrices} from '../src/exchangeRates.ts'
import {decode} from '../src/plans.ts'
import {filterBuild} from '../src/filterBuild.ts'
import {generateFilter,inspectDrop} from '../src/itemFilter.ts'
import {filterPricePath,parseMaterials,marketItems} from '../src/filterPrices.ts'
import {dropBands,dropStyle,presentation} from '../src/filterPresentation.ts'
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

test('各币种各取较新有效报价，D 计价材料、C 档边界和导出说明随汇率重算，过期不套用固定值',()=>{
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
  assert.match(expired.text,/暂无 D 汇率 · 暂无 C 汇率/)
  assert.equal(expired.prices.size,0)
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
  for(const patch of [{eng_name:'unrecognized'},{category_label:'通货仓库'},{latest_datetime:stamp(now-4*hour)},{currency_unit:'x'}])
    assert.deepEqual(parseMaterials([{...rows[0],...patch}],rates,now,true),{})
})

test('暂无估价使用浅底深字和白菱形，C 档四级均保持深底浅字和蓝圆点',()=>{
  const config=presentation()
  const pending=dropStyle('未知',config)
  const channels=rgb=>rgb.split(' ').map(Number)
  assert.equal(pending.icon,'1 White Diamond')
  assert.ok(Math.min(...channels(pending.bg))>200)
  assert.ok(Math.max(...channels(pending.text))<50)
  for(const step of [0,1,2,3]){
    const c=dropStyle('C',config,step)
    assert.equal(c.icon,'2 Blue Circle')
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

test('汇率全失效和材料空表均在五分钟后重试，恢复后沿用汇率刷新时间',async t=>{
  t.mock.timers.enable({apis:['Date'],now})
  let summaries=0
  t.mock.method(globalThis,'fetch',async url=>{
    const u=new URL(url)
    if(u.pathname==='/api/season_list')return Response.json([rateSeason])
    if(u.pathname==='/api/summary')return Response.json(++summaries===1?[]:summary(item))
    return Response.json([{item_name:u.searchParams.get('item_name'),datetime:stamp(now),
      category_label:'通货仓库',currency_unit:'e',buy1:500,sell1:490,buy1_vol:2,sell1_vol:5,error:Date.now()===now}])
  })
  const exchange=createExchangeRates(async()=>[league],false)
  const get=createFilterPrices(exchange)
  const failed=await get()
  assert.match(failed.warning,/神圣石、混沌石/)
  assert.equal(failed.nextUpdate,now+300000)
  assert.equal(summaries,0)
  t.mock.timers.tick(299999)
  assert.equal(await get(),failed)
  t.mock.timers.tick(1)
  const empty=await get()
  assert.equal(empty.nextUpdate,now+600000)
  assert.deepEqual(empty.prices,{})
  t.mock.timers.tick(300000)
  const recovered=await get()
  assert.equal(recovered.prices[item.engname].buy,0.25)
  assert.equal(recovered.nextUpdate,now+hour)
  assert.equal(recovered.warning,undefined)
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

test('共享底子按最高价提示，样本不足仍保护，当前 BD 和特殊传奇永不随档隐藏',()=>{
  const config=limits({enabled:true,hidden:{S:true,A:true,B:true,C:true}})
  const quote=(base,names)=>({league,base,at:now,complete:true,offers:names.map((name,seller)=>({seller,name,unit:'exalted',amount:600}))})
  const data={league,now,rates,quotes:{'Heavy Belt':quote('重革腰带',['猎首','猎首','腰际之门']),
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
