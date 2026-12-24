import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createMarket} from '../market.mjs'
import {parseItem} from '../src/parser.ts'
import {priceDraft,removalGaps,selectConditions,comparableItem} from '../src/priceDraft.ts'
import {readTradeLink,tradeLink} from '../src/tradeSearch.ts'
import {lifetime} from '../src/valuation.ts'
import {emptyLoadout} from '../src/gems.ts'
import {marketURL} from '../src/valuation.ts'

const raw="物品类别: 戒指\n稀有度: 稀有\n比价样本\n红玉戒指\n--------\n{ 前缀 (等阶: 3) }\n+90 生命上限\n{ 后缀 (等阶: 4) }\n火焰抗性 +30%"
const unique="物品类别: 项链\n稀有度: 传奇\n恩吉尔的和谐\n碧蓝项链\n--------\n物品等级: 80\n等级: 25\n{ 基底词缀 }\n魔力再生率提高 24%\n{ 显式词缀 }\n+43 生命上限\n{ 显式词缀 }\n+43 魔力上限\n{ 显式词缀 }\n暴击率提高 174%\n{ 显式词缀 }\n+71 晕眩阈值\n{ 显式词缀 }\n你没有暴击伤害加成"
const ring=parseItem(raw),league='测试（专家）'
const input={action:'quote',raw,league,relaxed:false}
const now=Date.now()
function listing(id,seller,amount,price='exalted',at=now){
  return {id,listing:{account:seller?{name:seller}:undefined,price:{amount,currency:price},indexed:new Date(at).toISOString(),
    hideout_token:'private_token',whisper:'private_whisper'},
    item:{league,identified:true,ilvl:82,frameType:2,name:'另一件',baseType:'红玉戒指',explicitMods:['+90 生命上限','火焰抗性 +30%']}}
}
const example=()=>[listing('a','private_a',1),listing('b','private_a',2),listing('c','private_b',10),
  listing('d','private_c',11),listing('e','private_d',12)]
async function setup(rows,response){
  let calls=0,query
  const service=createMarket(async(url,options)=>{
    calls++
    if(response)return response()
    if(url.includes('/search/')){
      query=JSON.parse(options.body).query
      return Response.json({id:'ref',total:rows.length,result:rows.map(r=>r.id)})
    }
    const ids=url.split('/fetch/')[1].split('?')[0].split(',')
    return Response.json({result:ids.map(id=>rows.find(r=>r.id===id))})
  },0)
  const send=body=>service(body,new AbortController().signal)
  const connect=()=>send({action:'connect',session:'local-session-placeholder-000001'})
  await connect()
  return {send,connect,calls:()=>calls,query:()=>query}
}
test('在线挂牌先同卖家取最低，再剔除离群值。切换会话清除缓存',async()=>{
  const m=await setup(example())
  const [status,q]=await m.send(input)
  assert.equal(status,200)
  assert.equal(m.query().filters.type_filters.filters.rarity.option,'rare')
  assert.equal(q.groups[0].count,3)
  assert.deepEqual(q.groups[0].estimate,{low:10.5,median:11,high:11.5})
  assert.deepEqual(q.excluded,{'同卖家同币种':1,'异常价格':1})
  assert.doesNotMatch(JSON.stringify(q),/private|account|token|whisper|session|raw/)
  assert.equal((await m.send(input))[1].cached,true)
  assert.equal(m.calls(),2)
  await m.connect()
  await m.send(input)
  assert.equal(m.calls(),4)
  const missing=await setup(example().slice(0,-1))
  assert.equal((await missing.send(input))[1].groups[0].estimate,null)
})
test('线上分币种排除过期、跨区、重复、时钟异常、无价、腐化和不匹配的样本',async()=>{
  const rows=example()
  const bad=listing('other','other',10)
  bad.item.league='测试'
  const state=listing('c1','state',11)
  state.item.corrupted=true
  rows.push(rows[3],bad,state,listing('old','old',10,'exalted',now-lifetime-1),listing('new','new',7,'exalted',now+1e6),
    listing('zero','zero',0),listing('d1','private_a',8,'divine'),listing('d2',null,9,'divine'),listing('d3',null,10,'divine'))
  const m=await setup(rows)
  const [,q]=await m.send(input)
  assert.deepEqual(q.groups.map(g=>[g.unit,g.count,g.byListing,g.estimate.median]),[['exalted',3,0,11],['divine',3,2,9]])
  assert.equal(q.excluded['重复挂牌'],1)
  assert.equal(q.excluded['超过 48 小时'],1)
  assert.equal(q.excluded['交易区不符或缺失'],1)
  assert.equal(q.excluded['挂牌时间无效'],1)
  assert.equal(q.excluded['腐化、镜像、分裂或品质不同'],1)
  const spread=await setup([1,1,3,8,8].map((p,i)=>listing('s'+i,'s'+i,p)))
  const group=(await spread.send(input))[1].groups[0]
  assert.equal(group.noisy,true)
  assert.equal(group.estimate,null)
})
test('严格与放宽独立，未知词缀原文保留，特殊来源和点伤不套用单值',async()=>{
  const rows=example()
  for(const r of rows)r.item.explicitMods.pop()
  const m=await setup(rows)
  assert.equal((await m.send(input))[1].groups.length,0)
  assert.equal((await m.send({...input,relaxed:true}))[1].groups[0].estimate.median,11)
  assert.equal(m.query().stats[0].filters.length,1)
  const extra=priceDraft(parseItem(raw+'\n攻击附加 1 - 2 物理伤害\n未收录效果\n{ 符文 }\n+60 生命上限'))
  assert.equal(extra.review.length,3)
  assert.equal(extra.used[0].tier,3)
  assert.equal(extra.used[1].tier,4)
  assert.equal(extra.query().filters.req_filters,undefined)
  assert.equal(extra.query().filters.trade_filters,undefined)
  assert.deepEqual(selectConditions(extra.used,1).dropped,extra.optional)
  assert.throws(()=>selectConditions([{required:true,id:''}],1),/必选/)
  assert.throws(()=>selectConditions(extra.used,0),/容量/)
})
test('传奇逐条比对名称、数值、基底、变体和状态，买入查询仍不能请求传奇',async()=>{
  const target=parseItem(unique),draft=priceDraft(target)
  assert.equal(comparableItem(target,target,draft,false),'')
  for(const mod of [unique.replace('和谐','异名'),unique.replace('碧蓝','异种'),unique.replace('+43 生命','+12 生命'),
    unique.replace('你没有暴击伤害加成','不再造成暴击'),unique+'\n--------\n已腐化'])
    assert.ok(comparableItem(target,parseItem(mod),draft,false))
  const rows=example()
  for(const r of rows)Object.assign(r.item,{frameType:3,name:target.name,baseType:target.base,
    implicitMods:['魔力再生率提高 24%'],explicitMods:['+43 生命上限','+43 魔力上限','暴击率提高 174%','+71 晕眩阈值','你没有暴击伤害加成']})
  const m=await setup(rows)
  assert.equal((await m.send({...input,raw:unique}))[1].groups[0].count,3)
  assert.equal(m.query().name,target.name)
  assert.equal(m.query().filters.type_filters.filters.rarity.option,'unique')
  assert.equal((await m.send({action:'search',league,query:m.query(),sort:'price',limit:10}))[0],400)
  assert.equal((await m.send({...input,raw:unique,relaxed:true}))[0],400)
})
test('传奇即时低价独立于严格估价，排除异名、未鉴定和其他币种',async()=>{
  const rows=example()
  for(const r of rows)Object.assign(r.item,{frameType:3,name:'恩吉尔的和谐',baseType:'碧蓝项链'})
  rows[0].item.identified=false
  rows[1].item.name='另一件'
  rows[2].listing.price.currency='divine'
  const m=await setup(rows)
  const [status,q]=await m.send({...input,raw:unique})
  assert.equal(status,200)
  assert.deepEqual(q.groups,[])
  assert.equal(q.floor.price,11)
  assert.equal(m.query().status.option,'securable')
  assert.equal(m.query().filters.trade_filters.filters.price.option,'exalted')
  assert.deepEqual(m.query().stats,[])
})
test('翠绿獠牙的多行招架效果与游戏文本保持一致',async()=>{
  const lines=['副手装备时，迅猛突刺击中时会施加被招架','主手装备时，击中时不会移除被招架减益','主手装备时，所有击中均视作消耗了被招架减益']
  const raw=['物品类别: 单手剑','稀有度: 传奇','翠绿獠牙','庇护之剑','--------','{ 显式词缀 }','+20 敏捷','{ 显式词缀 }',...lines].join('\n')
  const row=listing('a','seller',15)
  Object.assign(row.item,{frameType:3,name:'翠绿獠牙',baseType:'庇护之剑',explicitMods:['+20 敏捷',lines.join('\r\n')]})
  const m=await setup([row])
  const [,q]=await m.send({...input,raw})
  assert.equal(q.groups[0].count,1)
  const request={action:'uniqueOffers',league,raw,budget:15}
  const [status,result]=await m.send(request)
  assert.equal(status,200)
  assert.equal(result.offers.length,1)
  assert.equal(result.offers[0].price,15)
  assert.ok(result.offers[0].raw.includes(lines.join('\n')))
  assert.doesNotMatch(JSON.stringify(result),/private|seller|account|token|whisper|travelId/)
  assert.deepEqual(m.query().filters.trade_filters.filters.price,{option:'exalted',max:15})
  assert.deepEqual((await m.send({...request,budget:14}))[1].offers,[])
  assert.equal((await m.send({...request,budget:0}))[0],400)
  assert.equal((await m.send({...request,raw:input.raw}))[0],400)
})
test('估价请求只接受本机物品草案，失效和限流均不产生报价',async()=>{
  const m=await setup([],()=>new Response(null,{status:429,headers:{'retry-after':'23'}}))
  assert.equal((await m.send({...input,query:{}}))[0],400)
  assert.equal((await m.send({...input,raw:'无关内容'}))[0],400)
  assert.equal((await m.send(input))[0],429)
  assert.equal((await m.send(input))[0],429)
  assert.equal(m.calls(),1)
  await m.send({action:'disconnect'})
  assert.equal((await m.send(input))[0],401)
})
test('分别卸下左右戒，以生命损失与抗性上限缺口生成不同条件，不改原件',()=>{
  const lib={plans:[{name:'双戒',gear:{左戒:0,右戒:1},skills:{...emptyLoadout(),level:45}}],active:0,
    items:[ring,parseItem(raw.replace('+90','+60').replace('+30%','+15%'))]}
  const before=JSON.stringify(lib)
  const q=slot=>priceDraft(ring,removalGaps(lib,slot),45).query().stats[0].filters.map(f=>f.value.min)
  assert.deepEqual(q('左戒'),[90,60])
  assert.deepEqual(q('右戒'),[60,45])
  assert.equal(JSON.stringify(lib),before)
})
test('读回国服急迅便鞋实用链接，保留移速、生命和预算，拒绝未知必选项',async()=>{
  const link=marketURL+encodeURIComponent('瓦尔克拉斯征服者')+'/H4sIAAAAAAAACnWQQWrDMBBF7_LXIriWjYmuUkJQ7GkRyJIrj4qDEXSTVe7QXa_RXKaU9hZFDQWbtrOa4c_jz58ZI2uOI9QMP7DxDgojtTHogyUkAT4OBIX3p5ePy-nt9fL5fIb4pkao2_lH166DwJ2xTOEqmA4KNA3WtIY3GdiXZV3UUjZ1A4FHbSNl3944KFmkJP6EZLndyqopKvkLupFVSru0WxhfD9ov5kXbaqZ7H46rtDr0PobNwXsec-Cgg-H1ivMuOvMQCSnllwTd_WcxBNPSCqZJW6b8nV5PUGWRcn0B2HLhonkBAAA'
  const data=await readTradeLink(link)
  assert.equal(data.query.type,'急迅便鞋')
  assert.equal(data.query.filters.trade_filters.filters.price.max,20)
  assert.deepEqual(data.query.stats[0].filters.map(f=>f.value.min),[30,134])
  assert.deepEqual(await readTradeLink(await tradeLink(data.league,data.query)),data)
  data.query.stats[0].filters[0].id='unknown'
  await assert.rejects(readTradeLink(await tradeLink(data.league,data.query)),/未知/)
  await assert.rejects(readTradeLink(marketURL+'测试/short'),/短查询/)
})

test('魔法胸甲的护甲与能量护盾百分比按本地防御词缀和等阶下限查询',()=>{
  const raw=`物品类别: 护甲
稀有度: 魔法
鼓舞的 圣徒长衣
--------
护甲: 374 (augmented)
能量护盾: 109 (augmented)
--------
需求： 等级 52, 38 (augmented) 力量, 38 (augmented) 智慧
--------
物品等级: 82
--------
{ 前缀属性 "鼓舞的" (等阶：2) — 护甲, 能量护盾 }
护甲与能量护盾提高 92 (92-100)%
--------
引路石掉落`
  const item=parseItem(raw),draft=priceDraft(item)
  assert.equal(draft.blocked,'')
  assert.deepEqual(draft.query().stats[0].filters,[{id:'explicit.stat_3321629045',value:{min:92,max:110.4}}])
  assert.ok(comparableItem(item,parseItem(raw.replace('92 (92-100)','91')),draft,false))
})

test('普通白底按物等和孔数比价，忽略引路石掉落来源',()=>{
  const raw=`物品类别: 双手剑
稀有度: 普通
双手巨剑
--------
物理伤害: 81-190
暴击率: 7.50%
每秒攻击次数: 1.00
--------
需求： 等级 73, 260 (augmented) 力量, 93 (augmented) 敏捷
--------
物品等级: 80
--------
{ 基底词缀 — 攻击 }
此武器的近战打击范围提高 25%
--------
引路石掉落`
  const target=parseItem(raw),draft=priceDraft(target)
  assert.equal(draft.blocked,'')
  const filters=draft.query().filters.type_filters.filters
  assert.deepEqual(filters.ilvl,{min:80,max:80})
  assert.equal(filters.rarity.option,'normal')
  const compare=text=>comparableItem(target,parseItem(text),draft,false)
  assert.equal(compare(raw.replace('引路石掉落','')),'')
  assert.ok(compare(raw.replace('80','81')))
  assert.ok(compare(raw.replace('物品等级','插槽: S S\n物品等级')))
  assert.throws(()=>priceDraft(parseItem(raw.replace('物品等级: 80',''))),/物品等级/)
})

test('魔法底材按物等、孔数和词缀数量比价，保留力量等阶下限',()=>{
  const raw=`物品类别: 魔符
稀有度: 魔法
海兽之 荆刺魔符
--------
物理伤害: 61-101
暴击率: 11.00%
每秒攻击次数: 1.25
--------
需求： 等级 67, 196 (augmented) 力量, 148 (augmented) 智慧
--------
物品等级: 81
--------
{ 后缀属性 "海兽之" (等阶：2) — 属性 }
+30 (28-30) 力量
--------
引路石掉落`
  const target=parseItem(raw),draft=priceDraft(target),query=draft.query()
  assert.equal(draft.blocked,'')
  assert.equal(query.type,'荆刺魔符')
  assert.equal(query.filters.type_filters.filters.rarity.option,'magic')
  assert.deepEqual(query.filters.type_filters.filters.ilvl,{min:81,max:81})
  assert.equal(query.stats[0].filters[0].value.min,28)
  const compare=text=>comparableItem(target,parseItem(text),draft,false)
  assert.equal(compare(raw.replace('引路石掉落','').replace('+30 (28-30)','+28')),'')
  assert.equal(compare(raw.replace('物品等级: 81','物品等级: 82')),'基底物品等级不同')
  assert.equal(compare(raw.replace('物品等级','插槽: S\n物品等级')),'基底插槽数量不同')
  assert.equal(compare(raw.replace('引路石掉落','{ 前缀 }\n+100 命中值')),'基底词缀数量不同')
})

test('魔法手套按攻击点伤均值和混抗一起比价，过滤端点异常的挂牌',()=>{
  const input=`物品类别: 手套
稀有度: 魔法
埋葬的 流亡之 海妖之鳞手套
--------
能量护盾: 54
--------
需求： 等级 80, 93 (augmented) 智慧
--------
物品等级: 80
--------
{ 前缀属性 "埋葬的" (等阶：1) — 伤害, 元素, 冰霜, 攻击 }
攻击附加 24 (21-24) - 34 (32-37) 基础冰霜伤害
{ 后缀属性 "流亡之" (等阶：2) — 混沌, 抗性 }
混沌抗性 +21 (20-23)%
--------
引路石掉落`
  const target=parseItem(input),draft=priceDraft(target)
  assert.deepEqual(draft.query().stats[0].filters,[
    {id:'explicit.stat_4067062424',value:{min:26.5,max:34.8}},
    {id:'explicit.stat_2923486259',value:{min:20,max:25.2}}
  ])
  const candidate=roll=>parseItem(input.replace('24 (21-24) - 34 (32-37)',roll))
  assert.equal(comparableItem(target,candidate('22 - 32'),draft,false),'')
  assert.ok(comparableItem(target,candidate('18 - 40'),draft,false))
})
test('魔法武器点伤按均值和等阶下限搜索，回读仍检查两端',()=>{
  const input=`物品类别: 节杖
稀有度: 魔法
埋葬的 月光节杖
--------
物品等级: 80
--------
{ 前缀属性 "埋葬的" (等阶：2) — 伤害, 元素, 冰霜, 攻击 }
附加 95 (77-98) - 123 (115-148) 冰霜伤害`
  const target=parseItem(input),draft=priceDraft(target)
  assert.equal(draft.blocked,'')
  assert.deepEqual(draft.query().stats[0].filters,[{id:'explicit.stat_1037193709',value:{min:96,max:130.8}}])
  const candidate=roll=>parseItem(input.replace('95 (77-98) - 123 (115-148)',roll))
  assert.equal(comparableItem(target,candidate('92 - 125'),draft,false),'')
  assert.ok(comparableItem(target,candidate('65 - 153'),draft,false))
})
