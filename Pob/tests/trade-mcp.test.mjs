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
const ring={file,slot:'左戒',price:1,scope:'quick'}
const item=(name,level=15)=>({price:'1 崇高石',raw:['物品类别: 戒指','稀有度: 稀有',name,'红玉戒指','--------',
  '物品等级: 20','等级: '+level,'{ 显式词缀 }','+90 生命上限','火焰抗性 +30%'].join('\n')})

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
