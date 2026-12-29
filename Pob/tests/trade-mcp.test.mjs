import {test} from 'node:test'
import assert from 'node:assert/strict'
import {trade} from '../assistant/trade.ts'
import {marketURL} from '../src/valuation.ts'
import {createDiscovery} from '../src/tradeDiscovery.ts'
import {readCandidate} from '../src/rating.ts'
import {rankTrials} from '../src/tradeWeapons.ts'
import {autoSearch} from '../src/tradeAuto.ts'

const file='Pob/examples/双持测试.json'
const origin='http://127.0.0.1:18742'
const league='测试区'
const run=(args,signal)=>trade.run(trade.inputSchema.parse(args),signal)
test('助手可读取本机全局档位，暂停时在发出筛选前停止，状态不透出会话',async t=>{
  const actions=[]
  const traffic={mode:'paused',active:false,queued:0,wait:7}
  t.mock.method(globalThis,'fetch',async(url,{body})=>{
    if(url===origin+'/api/trade-leagues')return Response.json({leagues:[league]})
    assert.equal(url,origin+'/api/trade')
    actions.push(JSON.parse(body).action)
    return Response.json({connected:true,verified:true,traffic:{...traffic,session:'private'}})
  })
  const state=await run({action:'status'})
  assert.deepEqual(state.traffic,traffic)
  await assert.rejects(run({...ring,action:'search'}),/全局暂停/)
  assert.deepEqual(actions,['status','status'])
})
test('已收录的材料无报价时与请求失败分开提示，均不计入快售',async t=>{
  const {rateSeason}=await import('../src/tradeRates.ts')
  t.mock.method(globalThis,'fetch',async url=>{
    const u=new URL(url)
    if(u.pathname==='/api/season_list')return Response.json([rateSeason])
    return new Response('no data found\n',{status:u.searchParams.get('item_name')==='卓越维金'?503:404})
  })
  for(const [category,name] of [['合金通货','维金'],['先驱徽记','沃拉娜的镰刀徽记']]){
    const {quotes,quickSell}=await run({action:'bulk',bulk:{category,names:[name]}})
    assert.match(quotes[0].warning,/已收录.*暂无报价/)
    assert.equal(quotes[0].buy,undefined)
    assert.deepEqual(quickSell,[])
  }
  const failed=await run({action:'bulk',bulk:{category:'合金通货',names:['卓越维金']}})
  assert.match(failed.quotes[0].warning,/请求失败/)
})
test('批量行情区分买入卖出，排除空盘和过期报价',async t=>{
  const {rateSeason}=await import('../src/tradeRates.ts')
  t.mock.method(globalThis,'fetch',async url=>{
    const u=new URL(url)
    if(u.pathname==='/api/season_list')return Response.json([rateSeason])
    assert.equal(u.pathname,'/api/db/latest')
    const name=u.searchParams.get('item_name')
    if(name==='缺')return new Response('no data found',{status:404})
    const datetime=new Date(Date.now()+(name==='旧'?4:8)*3600000).toISOString().slice(0,19).replace('T',' ')
    return Response.json({item_name:name,category_label:'符文',datetime,currency_unit:'e',
      error_info:name==='异常'?'OCR':undefined,buy1:60,buy1_vol:3,sell1:name==='乙'?18:15,sell1_vol:name==='空'?0:20})
  })
  const {quotes,quickSell}=await run({action:'bulk',bulk:{category:'符文',names:['甲','空','旧','缺','乙','异常','甲']}})
  assert.deepEqual(quickSell.map(q=>[q.name,q.price,q.volume]),[['乙',18,20],['甲',15,20]])
  assert.deepEqual(quotes[0].sell,{price:15,volume:20})
  assert.equal(quotes[0].buy.price,60)
  assert.equal(quotes[1].sell,null)
  assert.match(quotes[2].warning,/超过 3 小时/)
  assert.ok(quotes[2].time)
  assert.equal(quotes[2].buy,undefined)
  assert.match(quotes[3].warning,/未取得报价/)
})
test('助手读取腐化防具实际孔数，只在选择替换时重算潜力，保留挂牌文本',async t=>{
  const raw=['物品类别: 鞋子','稀有度: 稀有','兽语 行靴','沙誓鞋履','--------','品质: +10%','护甲: 110','物品等级: 81',
    '{ 符文 }','冰霜抗性 +18%','{ 显式词缀 }','移动速度提高 35%','--------','已腐化'].join('\n')
  t.mock.method(globalThis,'fetch',async(url,{body})=>{
    if(url.endsWith('trade-leagues'))return Response.json({leagues:[league]})
    if(JSON.parse(body).action==='status')return Response.json({connected:true,verified:true})
    return Response.json({total:1,requested:1,items:[{raw,price:'1 崇高石',socketCount:2,occupied:1}]})
  })
  const params={searchMode:'item',slot:'鞋子',scope:'quick',raw:true,potential:'身躯'}
  const keep=await run(params),swap=await run({...params,replaceRunes:true})
  assert.match(swap.rows[0].potential.note,/完美身躯符文 × 2/)
  assert.equal(swap.rows[0].potential.quality,10)
  assert.equal(swap.rows[0].raw,raw)
  assert.ok(swap.rows[0].itemScore>keep.rows[0].itemScore)
  await assert.rejects(run({...params,replaceRunes:true,potential:false}),/防具潜力/)
})
const ring={file,slot:'左戒',price:1,scope:'quick'}
const item=(name,level=15)=>({price:'1 崇高石',raw:['物品类别: 戒指','稀有度: 稀有',name,'红玉戒指','--------',
  '物品等级: 20','等级: '+level,'{ 显式词缀 }','+90 生命上限','火焰抗性 +30%'].join('\n')})

test('整套按预览轮次补搜，保留原编号、顺序、预算与部位',async t=>{
  const sent=[]
  t.mock.method(globalThis,'fetch',async(url,{body})=>{
    if(url.endsWith('trade-leagues'))return Response.json({leagues:[league]})
    const req=JSON.parse(body)
    if(req.action==='status')return Response.json({connected:true,verified:true})
    sent.push(req)
    return Response.json({total:0,requested:0,items:[]})
  })
  const args={file,action:'preview',searchMode:'outfit',slots:['副手'],weaponType:'单手剑',
    price:2,currency:'divine',equivalent:true,rate:400,chaosRate:null,mode:1}
  const all=await run(args)
  assert.deepEqual(all.rounds.map(r=>r.number),all.rounds.map((_,i)=>i+1))
  const selected={...args,roundNumbers:[all.rounds.length,2]}
  const preview=await run(selected)
  assert.deepEqual(preview.rounds,[all.rounds[1],all.rounds.at(-1)])
  assert.equal(preview.options.budget,800)
  assert.deepEqual(preview.options.slots,['副手'])
  for(const roundNumbers of [[1,1],[all.rounds.length+1]])
    await assert.rejects(run({...args,roundNumbers}),/编号/)
  for(const roundNumbers of [[],[0],[1.5]])
    assert.throws(()=>trade.inputSchema.parse({...args,roundNumbers}))
  await assert.rejects(run({...args,slots:['副手','左戒'],roundNumbers:[1]}),/至少选一轮/)
  await assert.rejects(run({...ring,action:'preview',roundNumbers:[1]}),/仅用于整套/)
  assert.equal(sent.length,0)
  const result=await run({...selected,action:'search'})
  assert.deepEqual(result.rounds.map(r=>r.number),preview.rounds.map(r=>r.number))
  assert.deepEqual(sent,preview.rounds.map(({query,sort,limit})=>({action:'search',league,query,sort,limit})))
})

test('等价物跨模式按 E 搜索，原币保留，按手填汇率过滤和同分排序',async t=>{
  const rates={rate:415,chaosRate:25},params={...ring,price:415,...rates,equivalent:true}
  const items=['1 神圣石','17 混沌石','10 混沌石','120 崇高石','1 富豪石',''].map((price,i)=>({...item('候选'+i),price}))
  t.mock.method(globalThis,'fetch',async(url,{body})=>{
    if(url.endsWith('trade-leagues'))return Response.json({leagues:[league]})
    const request=JSON.parse(body)
    if(request.action==='status')return Response.json({connected:true,verified:true})
    assert.deepEqual(request.query.filters.trade_filters.filters.price,{max:415})
    assert.ok(!JSON.stringify(request.query).includes('chaosRate'))
    return Response.json({total:items.length,requested:items.length,items})
  })
  assert.ok((await run({action:'status'})).currencies.some(v=>v.id==='equivalent'))
  for(const args of [{searchMode:'item'},{searchMode:'character'},{scope:'adaptive'}]){
    const result=await run({...params,...args})
    assert.deepEqual(result.filters.rates,rates)
    // Adaptive probes can read the same six offers again in later rounds.
    assert.equal(result.outside,result.readTotal/2)
    assert.deepEqual(result.rows.map(x=>[x.price,x.cost]),[['120 崇高石',120],['10 混沌石',250],['1 神圣石',415]])
  }
  const byName=await run({...ring,price:415,searchMode:'item',currency:'崇高石等价物',rate:415})
  assert.deepEqual(byName.rows.map(x=>x.cost),[120,415])
  const jewel=await run({file,action:'preview',searchMode:'jewel',currency:'equivalent',...rates})
  assert.deepEqual(jewel.rounds[0].query.filters.trade_filters.filters.price,{max:30})
  assert.deepEqual(jewel.rates,rates)
  await assert.rejects(run({...params,currency:'divine',action:'preview'}),/崇高石/)
  await assert.rejects(run({...params,equivalent:false,action:'preview'}),/汇率/)
})

test('市集 MCP 不接收会话、URL、游标或写操作，预览独立于本机服务，参数不能静默放宽',async t=>{
  const calls=t.mock.method(globalThis,'fetch',()=>{throw Error('unexpected')})
  for(const input of [{action:'connect'},{action:'disconnect'},{session:'private'},{url:'https://example.com'},{cursor:'abc'},{price:0},{minResists:{力量:12}}])
    assert.throws(()=>trade.inputSchema.parse({...ring,...input}))
  const params={file,slot:'主手',action:'preview',goal:'dps',scope:'normal',price:2,currency:'崇高石',
    target:'剧情 亚曼拉',skill:'充能挥砍',part:'投射物',conditions:{seconds:25},floors:{dps:25,pdps:8}}
  const result=await run(params)
  assert.equal(result.skill.part,params.part)
  assert.equal(result.conditions.seconds,25)
  assert.match(result.target.name,/亚曼拉/)
  assert.equal(result.source.level,25)
  for(const r of result.rounds.filter(r=>r.query)){
    assert.ok(r.url.startsWith(marketURL))
    assert.equal(r.query.filters.trade_filters.filters.price.max,2)
    assert.equal(r.query.filters.req_filters.filters.lvl.max,25)
    assert.ok(r.query.filters.equipment_filters.filters.dps.min>=25)
    assert.equal(r.query.filters.equipment_filters.filters.pdps.min,8)
  }
  const preview={...ring,action:'preview'}
  await assert.rejects(run({...preview,floors:{dps:3}}),/不支持/)
  await assert.rejects(run({...preview,base:'未知戒指'}),/基底/)
  await assert.rejects(run({...preview,currency:'未知'}),/通货/)
  await assert.rejects(run({...preview,weaponType:'匕首'}),/主手/)
  const pinned=await run({...preview,base:'红玉戒指',scope:'deep',price:null})
  assert.ok(pinned.rounds.every(r=>r.query.type==='红玉戒指'&&!r.query.filters.trade_filters))
  assert.equal(calls.mock.callCount(),0)
})

test('市集 MCP 将调点后可穿的挂牌纳入排名，并告知调整方向及节点',async t=>{
  const items=[17,33].map(v=>{
    const listing=item('智慧 '+v)
    listing.raw=listing.raw.replace('等级: 15','等级: 15\n智慧: '+v)
    return listing
  })
  t.mock.method(globalThis,'fetch',async(url,{body})=>{
    if(url.endsWith('trade-leagues'))return Response.json({leagues:[league]})
    if(JSON.parse(body).action==='status')return Response.json({connected:true,verified:true})
    return Response.json({total:items.length,requested:items.length,items})
  })
  const result=await run({...ring,action:'search'})
  assert.equal(result.rows.length,1)
  const [row]=result.rows
  assert.equal(row.attributeShift.count,1)
  assert.equal(row.attributeShift.changes[0].to,'智慧')
  assert.equal(row.attributeShift.changes[0].ids.length,1)
  assert.ok(row.notes.includes(row.attributeShift.note))
})

test('市集默认按综合提升排主副手，攻速权重为零时各轮跳过攻速和自动 DPS 筛选',async()=>{
  const params={file,action:'preview',weights:{attackSpeedAffix:0}}
  for(const slot of ['主手','副手']){
    for(const scope of ['adaptive','quick','normal','deep']){
      const result=await run({...params,slot,scope})
      assert.equal(result.goal,'score')
      assert.ok(result.rounds[0].query)
      for(const {query,sort} of result.rounds.filter(r=>r.query)){
        assert.equal(sort,'sum')
        assert.equal(query.filters.equipment_filters,undefined)
        assert.deepEqual(query.stats.map(s=>s.type),['weight'])
        assert.ok(!query.stats[0].filters.some(s=>s.id.endsWith('stat_210067635')))
      }
    }
  }
  const gloves=await run({...params,slot:'手套',scope:'normal',goal:'output'})
  assert.ok(!gloves.weightsByStat.some(s=>s.id.endsWith('stat_681332047')))
  const manual=await run({...params,slot:'主手',goal:'dps',floors:{pdps:15}})
  assert.equal(manual.goal,'dps')
  assert.equal(manual.rounds[0].sort,'sum')
  assert.equal(manual.rounds[0].query.filters.equipment_filters.filters.pdps.min,15)
})

test('攻速词条不加分也不排除整件，保留基础攻速和实际秒伤，综合提升可高于纯伤害提升',async t=>{
  const weapon=(name,damage,mod='',rate=1.35)=>({price:'1 崇高石',raw:[
    '物品类别: 单手剑','稀有度: 稀有',name,'练习剑','--------','物理伤害: '+damage,
    '每秒攻击次数: '+rate,'暴击率: 5%','--------','{ 显式词缀 }',mod
  ].join('\n')})
  const items=[weapon('纯攻速','12-24','攻击速度提高 20%',1.62),weapon('基础快','12-24','',1.62),
    weapon('带攻速','15-30','攻击速度提高 20%',1.62),weapon('无攻速','15-30'),weapon('高伤','17-34'),
    weapon('生命','12-24','+180 生命上限')]
  t.mock.method(globalThis,'fetch',async(url,{body})=>{
    if(url.endsWith('trade-leagues'))return Response.json({leagues:[league]})
    if(JSON.parse(body).action==='status')return Response.json({connected:true,verified:true})
    return Response.json({total:items.length,requested:items.length,items})
  })
  const params={file,slot:'主手',scope:'quick',limit:10,weights:{attackSpeedAffix:0}}
  const {rows}=await run(params)
  const find=name=>rows.find(r=>r.name===name)
  assert.ok(rows.every((r,i)=>r.gain===r.rating.score&&(!i||r.gain<=rows[i-1].gain)))
  assert.equal(rows[0].name,'生命')
  assert.ok(rows[0].dps<find('高伤').dps)
  assert.ok(!find('纯攻速')&&find('基础快').gain>0)
  assert.equal(find('带攻速').gain,find('无攻速').gain)
  assert.ok(find('带攻速').dps>find('无攻速').dps)
  const single=await run({...params,goal:'dps'})
  assert.equal(single.rows[0].name,'高伤')
  assert.ok(!single.rows.some(r=>r.name==='纯攻速'))
  const withSpeed=single.rows.find(r=>r.name==='带攻速')
  assert.equal(withSpeed.gain,single.rows.find(r=>r.name==='无攻速').gain)
  assert.ok(withSpeed.actualDps>withSpeed.dps)
  const restored=await run({...params,weights:{attackSpeedAffix:100}})
  assert.ok(restored.rows.some(r=>r.name==='纯攻速'))
})

test('MCP 分轮排除攻速，倍率与全局评分权重独立，实际返回再次过滤',async t=>{
  const params={file,slot:'主手',action:'preview',goal:'score',scope:'normal'}
  const result=await run({...params,excludeAffixes:['攻速']})
  const speed=['explicit.stat_210067635','rune.stat_210067635']
  for(const {query} of result.rounds.filter(r=>r.query)){
    assert.deepEqual(query.stats.at(-1),{type:'not',filters:speed.map(id=>({id}))})
    assert.ok(!query.stats.find(g=>g.type==='weight')?.filters.some(f=>speed.includes(f.id)))
  }
  const zero=await run({...params,weights:{attackSpeedAffix:0}})
  assert.equal(zero.weights.attackSpeedAffix,0)
  assert.ok(!zero.weightsByStat.some(r=>speed.includes(r.id)))
  assert.throws(()=>trade.inputSchema.parse({...params,action:'travel'}))
  await assert.rejects(run({...params,excludeAffixes:['未知词条']}),/无法唯一匹配/)
  await assert.rejects(run({...params,excludeAffixes:['攻速'],affixWeights:{攻速:2}}),/冲突/)
  const preview=async (scope,amount)=>run({...ring,action:'preview',scope,affixWeights:{生命上限:amount}})
  for(const scope of ['adaptive','normal']){
    const get=async n=>(await preview(scope,n)).rounds[0].query.stats[0].filters.find(f=>f.id==='explicit.stat_3299347043')?.value.weight
    const value=await get(1)
    assert.ok(value>0)
    assert.ok(Math.abs((await get(2))-2*value)<0.002)
  }
  t.mock.method(globalThis,'fetch',async(url,{body})=>{
    if(url.endsWith('trade-leagues'))return Response.json({leagues:[league]})
    if(JSON.parse(body).action==='status')return Response.json({connected:true,verified:true})
    const ignored=item('排除')
    ignored.raw+='\n攻击速度提高 20%'
    return Response.json({total:2,requested:2,items:[ignored,{...item('保留'),travelId:'private'}]})
  })
  const found=await run({...ring,excludeAffixes:['攻速']})
  assert.equal(found.excluded['排除词条'],1)
  assert.equal(found.rows.length,1)
  assert.doesNotMatch(JSON.stringify(found),/private|travelId/)
})

test('MCP 市集只向固定本机服务发送筛选和分页，按当前穿戴排名，限流保留部分结果并隐藏额外字段',async t=>{
  const requests=[]
  const cursor='938abf84-9a81-4582-8dce-15031c4807a4'
  t.mock.method(globalThis,'fetch',async(url,{method,headers,redirect,body})=>{
    assert.equal(headers.origin,origin)
    assert.equal(method,'POST')
    assert.equal(redirect,'error')
    assert.equal(headers.Cookie,undefined)
    if(url===origin+'/api/trade-leagues')return Response.json({leagues:[league]})
    assert.equal(url,origin+'/api/trade')
    const arg=JSON.parse(body)
    requests.push(arg)
    switch(arg.action){
      case 'status':return Response.json({connected:true,verified:true,session:'private'})
      case 'search':return Response.json({total:20,requested:4,cursor,queryId:'first',
        items:[item('候选'),item('候选'),item('穿不上',60),item('另一件')],seller:'private'})
      case 'next':return Response.json({error:'private 12 秒'},{status:429})
      default:throw Error('unexpected')
    }
  })
  const state=await run({action:'status'})
  assert.ok(state.connected)
  assert.doesNotMatch(JSON.stringify(state),/private/)
  const result=await run({...ring,raw:true,scope:'normal',limit:1,minResists:{火焰:10}})
  assert.equal(result.league,league)
  assert.deepEqual(requests.map(r=>r.action),['status','status','search','next'])
  assert.deepEqual(requests.at(-1),{action:'next',cursor})
  assert.doesNotMatch(JSON.stringify(requests),/双持测试|private|session|combo|items/)
  assert.doesNotMatch(JSON.stringify(result),/private|session|seller/)
  assert.equal(result.unique,3)
  assert.equal(result.duplicates,1)
  assert.equal(result.upgrades,2)
  assert.equal(result.rows.length,1)
  assert.match(result.partial,/12 秒/)
  assert.ok(result.rows[0].gain>0)
  assert.equal(result.rows[0].requiredLevel,15)
  assert.match(result.rows[0].raw,/生命上限/)
  assert.equal(result.rounds[0].url,marketURL+encodeURIComponent(league)+'/first')
  const strict=await run({...ring,minGain:9999})
  assert.equal(strict.upgrades,0)
  assert.deepEqual(strict.rows,[])
})

test('会话缺失时不发搜索，用户取消能停止市集请求',async t=>{
  const mock=t.mock.method(globalThis,'fetch',async()=>Response.json({connected:false,verified:false}))
  await assert.rejects(run(ring),/POESESSID 设置/)
  assert.equal(mock.mock.callCount(),1)
  const controller=new AbortController()
  mock.mock.mockImplementation(async(_url,opts)=>{
    controller.abort()
    opts.signal.throwIfAborted()
  })
  await assert.rejects(run(ring,controller.signal),e=>e.name==='AbortError')
})

test('自适应策略独立选择查询，使用整件词缀反馈，限定预算、不修改实物、不重复、最多五轮',async()=>{
  const filters={category:'accessory.ring',status:'securable',currency:'exalted',level:50,price:1}
  const anchor=readCandidate(item('锚点').raw)
  const calls=[],progress=[],history=[]
  const score=items=>items.map(listing=>{
    const stats=listing.item.mods.flatMap(m=>m.stats)
    const stat=id=>stats.filter(s=>s.statId===id).reduce((a,s)=>a+s.value,0)
    const life=stat('maximum_life'),fire=stat('fire_resistance')
    const gain=life+2*fire+(life>80&&fire>25?40:0)
    return {listing,gain,rating:{score:gain}}
  }).sort((a,b)=>b.gain-a.gain)
  const discovery={filters,part:'戒指',goal:'score',anchor,byDps:false,skip:['explicit.stat_3372524247']}
  const raw=JSON.stringify(anchor)
  const count=await autoSearch({discovery,mode:'adaptive',league,part:'戒指',signal:new AbortController().signal,
    score,progress:p=>progress.push(p),update:v=>history.push(v),request:async arg=>{
      calls.push(arg)
      return {total:40,requested:2,items:[item('重复'),item('候选'+calls.length)]}
    }})
  assert.ok(calls.length>=2&&calls.length<=5)
  assert.equal(new Set(calls.map(c=>JSON.stringify(c.query))).size,calls.length)
  assert.equal(count,calls.length+1)
  assert.equal(history.at(-1).length,count)
  assert.ok(progress.some(p=>/已拆分试穿 [1-9]/.test(p.note)))
  assert.ok(calls.every(c=>c.limit===30&&c.query.filters.req_filters.filters.lvl.max===50&&
    c.query.filters.trade_filters.filters.price.max===1&&!JSON.stringify(c.query).includes('explicit.stat_3372524247')))
  assert.equal(JSON.stringify(anchor),raw)
  const next=createDiscovery({...discovery,byDps:true,filters:{...filters,category:'weapon.dagger',floors:{pdps:60}}},score)
  const first=await next([])
  assert.equal(first.sort,'dps')
  assert.equal(first.query.filters.equipment_filters.filters.pdps.min,60)
})

test('首轮取全不再重复搜索，未收到详情时可停止',async()=>{
  const filters={category:'weapon.dagger',status:'securable',currency:'exalted',level:50,price:1}
  const controller=new AbortController()
  let calls=0
  const config={discovery:{filters,part:'匕首',goal:'dps',anchor:readCandidate(item('锚点').raw),byDps:true,skip:[]},
    mode:'adaptive',league,part:'匕首',signal:controller.signal,score:()=>[],update(){},progress(){},
    request:async()=>{calls++;return {total:0,requested:0,items:[]}}}
  assert.equal(await autoSearch(config),0)
  assert.equal(calls,1)
  controller.abort()
  await assert.rejects(autoSearch(config),e=>e.name==='AbortError')
  assert.equal(calls,1)
})

test('自适应搜索按整套抗性缺口定向取样，已有十件正收益且前十连续两轮不变时停止',async()=>{
  const anchor=readCandidate(item('样本').raw)
  const filters={category:'accessory.ring',status:'securable',currency:'exalted',level:25,price:1}
  const score=items=>items.map(listing=>{
    const get=id=>listing.item.mods.flatMap(m=>m.stats).filter(s=>s.statId===id).reduce((n,s)=>n+s.value,0)
    return {listing,gain:get('maximum_life')+get('strength')+get('evasion'),resists:{闪电:0}}
  })
  const next=createDiscovery({filters,part:'戒指',goal:'score',anchor,byDps:false,skip:[],minResists:{闪电:20}},score)
  const first=await next([])
  assert.equal(first.name,'抗性缺口')
  assert.ok(first.query.stats[0].filters.some(f=>f.id==='explicit.stat_1671376347'))
  const items=Array.from({length:10},(_,i)=>({item:readCandidate(item('候选'+i).raw),price:''}))
  assert.ok(await next(items))
  assert.ok(await next(items))
  assert.equal(await next(items),undefined)
})

test('试穿后按百分比、抗性下限、评分缺失与一击风险筛选，可恢复原排名',()=>{
  const row={issues:[],rating:{dps:5,score:6,defence:-3,travel:null,lethal:[{}]},resists:{火焰:25}}
  for(const constraint of [{minDpsGain:6},{minGain:7},{minDefenceGain:0},{minTravelGain:0},{noLethal:true},
    {minResists:{火焰:26}},{minResists:{闪电:0}}]){
    const [filtered]=rankTrials([row],'score',constraint)
    assert.equal(filtered.gain,null)
    assert.ok(filtered.issues.length)
  }
  assert.equal(rankTrials([row],'score',{minResists:{火焰:25},minDpsGain:5})[0].gain,6)
  assert.equal(row.issues.length,0)
})

test('必选移速和生命每轮同时生效，不能被排除、权重或不匹配部位静默放宽',async()=>{
  const params={file,slot:'鞋子',action:'preview',maxLevel:72,price:30,requiredAffixes:{移速:30,生命上限:100}}
  for(const scope of ['adaptive','deep']){
    const preview=await run({...params,scope})
    assert.ok(preview.rounds[0].query)
    for(const {query} of preview.rounds.filter(r=>r.query)){
      assert.deepEqual(query.stats.find(s=>s.type==='and').filters,[
        {id:'explicit.stat_2250533757',value:{min:30}},{id:'explicit.stat_3299347043',value:{min:100}}])
      assert.equal(query.filters.trade_filters.filters.price.max,30)
    }
  }
  await assert.rejects(run({...params,slot:'左戒'}),/必选词条/)
  await assert.rejects(run({...params,excludeAffixes:['移动速度提高']}),/冲突/)
  await assert.rejects(run({...params,requiredAffixes:{移速:30,移动速度:25}}),/重复/)
})

test('不限等级只放开候选等级，保留真实需求与原角色数值',async t=>{
  const items=[item('高等级',80),item('低等级',15)]
  t.mock.method(globalThis,'fetch',async(url,{body})=>{
    if(url.endsWith('trade-leagues'))return Response.json({leagues:[league]})
    if(JSON.parse(body).action==='status')return Response.json({connected:true,verified:true})
    return Response.json({total:items.length,requested:items.length,items})
  })
  const normal=await run(ring)
  assert.ok(!normal.rows.some(r=>r.name==='高等级'))
  const free=await run({...ring,maxLevel:null})
  assert.equal(free.filters.level,undefined)
  const high=free.rows.find(r=>r.name==='高等级')
  assert.equal(high.requiredLevel,80)
  assert.equal(high.gain,normal.rows.find(r=>r.name==='低等级').gain)
  assert.ok(high.notes.some(s=>s.includes('实际需要等级 80')))
})

test('只看装备不读存档，按装备分排名，保留高等级高需求和符文，价格仅决定同分顺序',async t=>{
  const params={searchMode:'item',file:'不存在的存档.json',slot:'鞋子',price:30,requiredAffixes:{移速:30}}
  const preview=await run({...params,action:'preview'})
  assert.equal(preview.rounds.length,4)
  assert.equal(preview.maxRead,150)
  for(const {query} of preview.rounds){
    assert.equal(query.filters.req_filters,undefined)
    assert.equal(query.filters.trade_filters.filters.price.max,30)
    assert.deepEqual(query.stats.find(s=>s.type==='and').filters,[{id:'explicit.stat_2250533757',value:{min:30}}])
  }
  const boot=(name,price,life)=>({price:price+' 崇高石',raw:['物品类别: 鞋子','稀有度: 稀有',name,'沙誓鞋履','--------',
    '能量护盾: 155','物品等级: 81','等级: 75','智慧: 175','{ 符文 }','冰霜抗性 +18%','{ 显式词缀 }',
    '移动速度提高 30%','+'+life+' 生命上限','冰霜抗性 +39%','混沌抗性 +8%'].join('\n')})
  const items=[boot('次选',1,120),boot('同分',25,133),boot('兽语 行靴',10,133)]
  t.mock.method(globalThis,'fetch',async(url,{body})=>{
    if(url.endsWith('trade-leagues'))return Response.json({leagues:[league]})
    if(JSON.parse(body).action==='status')return Response.json({connected:true,verified:true})
    return Response.json({total:items.length,requested:items.length,items})
  })
  const result=await run(params)
  assert.equal(result.unique,3)
  assert.deepEqual(result.rows.map(x=>x.name),['兽语 行靴','同分','次选'])
  assert.equal(result.rows[0].itemScore,248.85)
  assert.equal(result.rows[0].requiredLevel,75)
  assert.equal(result.rows[0].rating,undefined)
  await assert.rejects(run({...params,minDpsGain:0}),/换装门槛/)
  const weapon=await run({searchMode:'item',action:'preview',slot:'主手',weaponType:'战弩'})
  assert.equal(weapon.rounds[0].sort,'dps')
})

test('混防胸甲逐项复核挂牌下限，缺项和仅满品质后达标的装备不入榜',async t=>{
  const params={searchMode:'item',slot:'胸甲',scope:'quick',floors:{ar:850,ev:800}}
  const chest=(name,ar,ev)=>({price:'20 崇高石',raw:['物品类别: 护甲','稀有度: 稀有',name,'死亡锁甲','--------',
    '护甲: '+ar,...(ev?['闪避值: '+ev]:[]),'物品等级: 82','等级: 75','{ 显式词缀 }','+145 生命上限'].join('\n')})
  const items=[chest('两项达标',850,800),chest('缺少护甲',810,810),chest('缺少闪避',900,760),chest('单防',1000)]
  t.mock.method(globalThis,'fetch',async(url,{body})=>{
    if(url.endsWith('trade-leagues'))return Response.json({leagues:[league]})
    if(JSON.parse(body).action==='status')return Response.json({connected:true,verified:true})
    return Response.json({total:items.length,requested:items.length,items})
  })
  const preview=await run({...params,action:'preview',scope:'normal'})
  for(const {query} of preview.rounds)assert.deepEqual(query.filters.equipment_filters.filters,{ar:{min:850},ev:{min:800}})
  for(const potential of [false,true]){
    const result=await run({...params,potential})
    assert.equal(result.belowFloor,3)
    assert.deepEqual(result.rows.map(r=>r.name),['两项达标'])
  }
})

test('双手剑按物理 DPS 取样和排名，挂牌下限先于潜力，同分低价优先',async t=>{
  const params={searchMode:'item',slot:'主手',weaponType:'双手剑',weaponSort:'pdps',price:50,scope:'quick'}
  const sword=(name,price,phys,speed,fire)=>({price:price+' 崇高石',raw:['物品类别: 双手剑','稀有度: 稀有',name,'双手巨剑','--------',
    '物理伤害: '+phys,'火焰伤害: '+fire,'每秒攻击次数: '+speed,'暴击率: 11.4%','物品等级: 81','等级: 77'].join('\n')})
  const items=[sword('高元素',30,'180-420',1.25,'200-300'),sword('精魂 锐刃',50,'202-387',1.36,'4-60'),
    sword('高价',50,'204-479',1.19,'48-64'),sword('咒缚 锐刃',20,'204-479',1.19,'48-64')]
  t.mock.method(globalThis,'fetch',async(url,{body})=>{
    if(url.endsWith('trade-leagues'))return Response.json({leagues:[league]})
    if(JSON.parse(body).action==='status')return Response.json({connected:true,verified:true})
    assert.equal(JSON.parse(body).sort,'pdps')
    return Response.json({total:items.length,requested:items.length,items})
  })
  assert.equal((await run({...params,action:'preview',slot:'副手'})).rounds[0].sort,'pdps')
  const result=await run({...params,floors:{pdps:400}})
  assert.equal(result.belowFloor,1)
  assert.deepEqual(result.rows.map(r=>r.name),['咒缚 锐刃','高价','精魂 锐刃'])
  assert.equal(result.rows[0].criticalChance,11.4)
  assert.equal(result.rows[2].itemScore,400.52)
  const projected=await run({...params,potential:true,floors:{pdps:400}})
  assert.equal(projected.belowFloor,1)
  assert.ok(projected.rows[0].itemScore>result.rows[0].itemScore)
  for(const weaponSort of ['dps','edps','pdps']){
    const preview=await run({...params,action:'preview',scope:'normal',weaponSort})
    assert.equal(preview.rounds[0].sort,weaponSort)
    assert.ok(preview.rounds.every(r=>r.query.filters.trade_filters.filters.price.max===50))
  }
  await assert.rejects(run({...params,action:'preview',slot:'鞋子',weaponType:undefined}),/攻击武器/)
})
