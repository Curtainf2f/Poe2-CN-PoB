import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createMarket,marketItem} from '../market.mjs'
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

test('魔法单手锤估价区分固有余震和显式怒火上限',()=>{
  const raw=`物品类别: 单手锤
稀有度: 魔法
毁灭的 狂战之 冠首之锤
--------
物理伤害: 41-84
暴击率: 5.00%
每秒攻击次数: 1.35
--------
需求： 等级 72, 340 (augmented) 力量
--------
物品等级: 81
--------
{ 基底词缀 }
强化猛击有 25 (20-25)% 的溢出几率造成一次余震
--------
{ 前缀属性 "毁灭的" (等阶：1) — 伤害, 元素, 火焰, 冰霜, 闪电 }
攻击技能的元素伤害提高 99 (87-100)%
{ 后缀属性 "狂战之" (等阶：1) }
+9 (9-12) 怒火上限
--------
引路石掉落`
  const target=parseItem(raw),draft=priceDraft(target)
  assert.deepEqual(draft.review,[])
  assert.deepEqual(draft.query().stats[0].filters.map(f=>[f.id,f.value.min]),[
    ['explicit.stat_387439868',87],['explicit.stat_1181501418',9],['implicit.stat_2794334449',20]
  ])
  const listed=raw.replace('25 (20-25)%','24%').replace('99 (87-100)%','90%').replace('+9 (9-12)','+9')
  assert.equal(comparableItem(target,parseItem(listed),draft,false),'')
  assert.ok(comparableItem(target,parseItem(listed.replace('+9 怒火','+8 怒火')),draft,false))
})

test('魔法头盔的本地闪避与能量护盾百分比可以单独估价',()=>{
  const raw=`物品类别: 头盔
稀有度: 魔法
幻觉的 死神之面
--------
闪避值: 294 (augmented)
能量护盾: 90 (augmented)
--------
需求： 等级 61, 44 (augmented) 敏捷, 44 (augmented) 智慧
--------
物品等级: 81
--------
{ 前缀属性 "幻觉的" (等阶：1) — 闪避, 能量护盾 }
闪避与能量护盾提高 92 (92-100)%
--------
引路石掉落`
  const target=parseItem(raw),draft=priceDraft(target)
  assert.ok(!draft.blocked)
  assert.deepEqual(draft.review,[])
  assert.deepEqual(draft.query().stats[0].filters,[{id:'explicit.stat_1999113824',value:{min:92,max:110.4}}])
  assert.equal(comparableItem(target,parseItem(raw.replace('92 (92-100)%','96%')),draft,false),'')
  assert.ok(comparableItem(target,parseItem(raw.replace('92 (92-100)%','89%')),draft,false))
})

test('生命与稀有度魔法手套双实值查询，低于任一实值均排除',()=>{
  const glove=(life,rarity)=>parseItem(`物品类别: 手套
稀有度: 魔法
阳刚的 考古之 巨型护手
--------
物品等级: 80
--------
{ 前缀属性 "阳刚的" (等阶：2) — 生命 }
+${life} (120-139) 生命上限
{ 后缀属性 "考古之" (等阶：1) }
物品稀有度提高 ${rarity} (15-18)%`)
  const item=glove(138,16),draft=priceDraft(item)
  assert.deepEqual(draft.query().stats[0].filters.map(f=>f.value.min),[138,16])
  assert.ok(comparableItem(item,glove(126,16),draft,false))
  assert.ok(comparableItem(item,glove(139,15),draft,false))
  assert.ok(!comparableItem(item,glove(139,18),draft,false))
})

test('单稀有度魔法手套按实值查同物等，保留空前缀',()=>{
  const glove=(n,prefix='')=>parseItem(`物品类别: 手套
稀有度: 魔法
考古之 巨型护手
--------
护甲: 187
物品等级: 80
--------
${prefix}{ 后缀属性 "考古之" (等阶：1) }
物品稀有度提高 ${n} (15-18)%
--------
引路石掉落`)
  const item=glove(16),draft=priceDraft(item)
  assert.equal(draft.query().stats[0].filters[0].value.min,16)
  assert.deepEqual(draft.query().filters.type_filters.filters.ilvl,{min:80,max:80})
  assert.ok(comparableItem(item,glove(15),draft,false))
  assert.ok(!comparableItem(item,glove(18),draft,false))
  assert.equal(comparableItem(item,glove(17,'{ 前缀 (等阶: 3) }\n+80 生命上限\n'),draft,false),'挂牌已占用空前缀')
})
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
  assert.deepEqual(filters.ilvl,{min:80})
  assert.equal(filters.rarity.option,'normal')
  const compare=text=>comparableItem(target,parseItem(text),draft,false)
  assert.equal(compare(raw.replace('引路石掉落','')),'')
  assert.equal(compare(raw.replace('80','81')),'')
  assert.ok(compare(raw.replace('80','79')))
  assert.ok(compare(raw.replace('物品等级','插槽: S S\n物品等级')))
  assert.throws(()=>priceDraft(parseItem(raw.replace('物品等级: 80',''))),/物品等级/)
})

test('普通权杖可用更高物等和同名自带技能比价，排除其他技能或额外孔',()=>{
  const target=parseItem('物品类别: 权杖\n稀有度: 普通\n时序权杖\n--------\n物品等级: 79\n获得技能: 等级 17 刹那')
  const draft=priceDraft(target)
  const compare=(name,patch={})=>{
    const item={frameType:0,baseType:'时序权杖',ilvl:81,league,sockets:[],socketedItems:[{frameType:4,baseType:name}],
      grantedSkills:[{values:[['等级 18 '+name,0]]}],...patch}
    const offer=marketItem({item,listing:{price:{amount:20,currency:'exalted'}}},league,draft.query())
    return comparableItem(target,parseItem(offer.raw),draft,false)
  }
  assert.equal(compare('刹那'),'')
  assert.equal(compare('其他'),'自带技能不同')
  assert.ok(compare('刹那',{ilvl:78}))
  assert.ok(compare('刹那',{sockets:[{}]}))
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
  assert.equal(compare(raw.replace('引路石掉落','{ 前缀 }\n+100 命中值')),'挂牌已占用空前缀')
})

test('决斗之铠的基底免晕不占后缀，区分单生命和带后缀挂牌',()=>{
  const raw=`物品类别: 护甲
稀有度: 魔法
全盛的 决斗之铠
--------
护甲: 418
物品等级: 82
{ 基底词缀 }
无法被轻度晕眩
{ 前缀属性 "全盛的" (等阶：1) — 生命 }
+235 (225-250) 生命上限`
  const item=parseItem(raw),draft=priceDraft(item)
  const listing=raw.replace('235 (225-250)','246')
  assert.equal(comparableItem(item,parseItem(listing),draft,false),'')
  assert.equal(comparableItem(item,parseItem(listing+'\n{ 后缀 “泰坦之” (等阶: 1) }\n+32 力量'),draft,false),'挂牌已占用空后缀')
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

test('魔法药剂按成品数值估价，区分瞬回与充能词缀',()=>{
  const flask=(prefix,suffix,kind='生命')=>parseItem(`物品类别: ${kind}药剂
稀有度: 魔法
前 后 终极${kind}药剂
--------
物品等级: 80
{ 前缀属性 "前" (等阶：1) }
${prefix}
{ 后缀属性 "后" (等阶：1) }
${suffix}
--------
引路石掉落`)
  const mana=flask('立即回复30 (28-30)% 回复量','每秒获得 0.25 次充能','魔力')
  const query=priceDraft(mana).query()
  assert.equal(query.filters.type_filters.filters.category.option,'flask.mana')
  assert.equal(query.filters.type_filters.filters.ilvl,undefined)
  assert.deepEqual(query.stats[0].filters.map(f=>f.value.min),[30,0.25])
  const instant=flask('回复量降低 50%\n立即回复 — 数值不可调整','获得的充能提高 47 (47-54)%')
  const draft=priceDraft(instant)
  assert.deepEqual(draft.query().stats[0].filters.map(f=>f.id),['explicit.stat_3196823591','explicit.stat_1526933524'])
  assert.equal(comparableItem(instant,parseItem(instant.raw.replace('80','78').replace(' — 数值不可调整','')),draft,false),'')
  assert.ok(comparableItem(instant,flask('立即回复30% 回复量','获得的充能提高 47%'),draft,false))
  const life=flask('回复量提高 75 (71-75)%','充能上限提高 49 (47-54)%')
  assert.deepEqual(priceDraft(life).used.map(r=>r.value),[75,49])
  assert.ok(comparableItem(life,parseItem(life.raw.replace('75 (','74 (')),priceDraft(life),false))
})

test('稀有戒指合并显式稀有度，保留词阶下限并独立核对固有稀有度',()=>{
  const ring=(x,y)=>parseItem(['物品类别: 戒指','稀有度: 稀有','比价样本','金光戒指','--------','{ 基底词缀 }','物品稀有度提高 14%','{ 前缀 (等阶: 2) }','物品稀有度提高 '+x+' (12-15)%','{ 后缀 (等阶: 2) }','物品稀有度提高 '+y+' (11-14)%'].join('\n'))
  const item=ring(13,12), draft=priceDraft(item)
  const filters=draft.query().stats[0].filters.filter(f=>f.id==='explicit.stat_3917489142')
  assert.deepEqual(filters.map(f=>f.value),[{min:23,max:30}])
  assert.equal(comparableItem(item,ring(12,13),draft,false),'')
  assert.ok(comparableItem(item,ring(11,11),draft,false))
})

test('稀有头盔按纯生命和复合生命合计查询，兼容市集合并行',()=>{
  const raw=`物品类别: 头盔
稀有度: 稀有
疫源 之星
执政官王冠
--------
物品等级: 82
--------
{ 前缀属性 "深蓝的" (等阶：1) — 魔力 }
+143 (125-149) 魔力上限
{ 前缀属性 "健将的" (等阶：2) — 生命 }
+157 (140-159) 生命上限
{ 前缀属性 "先知的" (等阶：1) — 生命, 护甲, 能量护盾 }
护甲与能量护盾提高 41 (39-42)%
+48 (42-49) 生命上限
{ 后缀属性 "大猩猩之" (等阶：4) — 属性 }
+23 (21-24) 力量
--------
引路石掉落`
  const item=parseItem(raw),draft=priceDraft(item)
  for(const relaxed of [false,true]){
    const filters=draft.query(relaxed).stats[0].filters
    assert.deepEqual(filters.filter(f=>f.id==='explicit.stat_3299347043').map(f=>f.value),[{min:182,max:246}])
  }
  const listing=(life)=>parseItem(raw.replace('157 (140-159)',String(life)).replace('+48 (42-49) 生命上限','').replace('引路石掉落',''))
  assert.equal(comparableItem(item,listing(203),draft,false),'')
  assert.ok(comparableItem(item,listing(181),draft,true))
})

test('终极魔力药剂分别按回复速度和充能上限筛选',()=>{
  const raw=`物品类别: 魔力药剂
稀有度: 魔法
浓黏的 充足之 终极魔力药剂
--------
1.90 (augmented) 秒内回复 310 魔力
每次使用会从 116 (augmented) 充能次数中消耗 10 次
目前有 0 充能次数
--------
需求： 等级 60
--------
物品等级: 80
--------
{ 前缀属性 "浓黏的" (等阶：2) }
回复速度提高 62 (61-65)%
{ 后缀属性 "充足之" (等阶：2) }
充能上限提高 56 (55-62)%
--------
点击右键以喝下药剂。只有装备于腰带上时才会充能。可通过水井或击败怪物补充。
--------
引路石掉落`
  const item=parseItem(raw),draft=priceDraft(item)
  assert.equal(item.base,'终极魔力药剂')
  assert.deepEqual(Object.fromEntries(draft.query().stats[0].filters.map(f=>[f.id,f.value.min])),
    {'explicit.stat_173226756':62,'explicit.stat_1366840608':56})
  assert.ok(comparableItem(item,parseItem(raw.replace('回复速度','回复量')),draft,false))
})

test('稀有箭袋按三条点伤均值查询，放宽保留暴伤，回读逐端核对并忽略弓的装备说明',async()=>{
  const raw=`物品类别: 箭袋
稀有度: 稀有
比价样本
穿射箭袋
--------
需求： 等级 55
--------
物品等级: 81
--------
{ 基底词缀 }
穿透目标的溢出几率 +100%
--------
{ 前缀属性 "锻炼的" (等阶：2) — 伤害, 物理, 攻击 }
攻击附加 10 (10-15) - 25 (18-26) 物理伤害
{ 前缀属性 "焚烧的" (等阶：2) — 伤害, 元素, 火焰, 攻击 }
攻击附加 13 (13-19) - 31 (27-32) 基础火焰伤害
{ 前缀属性 "冰河的" (等阶：2) — 伤害, 元素, 冰霜, 攻击 }
攻击附加 15 (14-15) - 24 (22-24) 基础冰霜伤害
{ 后缀属性 "美洲豹之" (等阶：2) — 属性 }
+30 (28-30) 敏捷
{ 后缀属性 "虹吸之" (等阶：1) — 魔力 }
每击败一名敌人获得 21 (21-27) 点魔力
{ 后缀属性 "凶暴之" (等阶：2) — 伤害, 攻击, 暴击 }
攻击伤害的暴击伤害加成提高 32 (30-34)%
--------
只能在使用弓时装备。
--------
引路石掉落`
  const item=parseItem(raw),draft=priceDraft(item)
  assert.deepEqual(draft.review,[])
  assert.deepEqual(draft.optional.map(r=>r.effect).sort(),['dexterity','mana_on_kill'])
  assert.deepEqual(Object.fromEntries(draft.query(true).stats[0].filters.map(f=>[f.id,f.value.min])),{
    'implicit.stat_2321178454':80,'explicit.stat_3032590688':14,'explicit.stat_1573130764':20,
    'explicit.stat_4067062424':18,'explicit.stat_3714003708':30
  })
  const row=listing('a','a',3)
  Object.assign(row.item,{baseType:item.base,implicitMods:['穿透目标的溢出几率 +100%'],
    explicitMods:['攻击附加 10 - 25 物理伤害','攻击附加 13 - 31 基础火焰伤害','攻击附加 15 - 24 基础冰霜伤害',
      '攻击伤害的暴击伤害加成提高 32%','+30 敏捷','每击败一名敌人获得 21 点魔力']})
  const m=await setup([row])
  assert.equal((await m.send({...input,raw}))[1].groups[0].count,1)
  row.item.explicitMods.splice(4)
  const compare=relaxed=>comparableItem(item,parseItem(marketItem(row,league,draft.query()).raw),draft,relaxed)
  assert.ok(compare(false))
  assert.equal(compare(true),'')
  row.item.explicitMods[0]='攻击附加 5 - 30 物理伤害'
  assert.ok(compare(true))
  assert.equal(parseItem(raw.replace('只能在使用弓时装备。','未知说明')).unmatched[0],'未知说明')
})

test('腰带咒符栏数严格匹配，命令伤害只查询显式来源，放宽后可移除',async()=>{
  const raw=`物品类别: 腰带
稀有度: 稀有
比价样本
亚麻腰带
--------
需求： 等级 59
--------
物品等级: 75
--------
{ 基底词缀 — 魔力 }
药剂的魔力回复提高 38 (30-40)%
{ 基底词缀 — 咒符 }
具有 1 (1-2) 个咒符栏
--------
{ 前缀属性 "健硕的" (等阶：5) — 生命 }
+83 (80-99) 生命上限
{ 前缀属性 "靛蓝的" (等阶：1) — 魔力 }
+123 (105-124) 魔力上限
{ 前缀属性 "瞭望的" (等阶：1) — 伤害, 召唤生物 }
召唤生物使用命令技能造成的伤害提高 26 (21-28)%
{ 后缀属性 "泰坦之" (等阶：2) — 属性 }
+33 (31-33) 力量
--------
引路石掉落`
  const item=parseItem(raw),draft=priceDraft(item)
  assert.deepEqual(draft.review,[])
  const filters=relaxed=>Object.fromEntries(draft.query(relaxed).stats[0].filters.map(f=>[f.id,f.value]))
  assert.deepEqual(filters(false)['explicit.stat_3742865955'],{min:21,max:31.2})
  assert.equal(filters(true)['explicit.stat_3742865955'],undefined)
  for(const relaxed of [false,true]){
    assert.deepEqual(filters(relaxed)['implicit.stat_1416292992'],{min:1,max:1})
    assert.ok(comparableItem(item,parseItem(raw.replace('具有 1','具有 2')),draft,relaxed))
  }
  assert.ok(comparableItem(item,parseItem(raw.replace(/\{ 前缀属性 "瞭望的".+/, '{ 符文 }')),draft,false))
  assert.equal(comparableItem(item,parseItem(raw.replace('个咒符栏','个咒符位')),draft,false),'')
  const q=draft.query()
  assert.deepEqual((await readTradeLink(await tradeLink(league,q))).query,q)
})

test('魔法护甲的复合前缀可由两条同名前缀回读，仍排除其他词缀、非同阶拆行和孔数差异',async()=>{
  const raw=`物品类别: 护甲
稀有度: 魔法
山羊的 疾行者背心
--------
闪避值: 515 (augmented)
--------
需求： 等级 54, 79 (augmented) 敏捷
--------
物品等级: 82
--------
{ 基底词缀 }
你的印记技能效果提高 19 (15-20)%
--------
{ 前缀属性 "山羊的" (等阶：2) — 生命, 闪避 }
闪避值提高 36 (33-38)%
+40 (33-41) 生命上限
--------
引路石掉落`
  const item=parseItem(raw),draft=priceDraft(item),query=draft.query()
  assert.deepEqual(draft.review,[])
  assert.deepEqual(Object.fromEntries(query.stats[0].filters.map(f=>[f.id,f.value.min])),
    {'explicit.stat_124859000':33,'explicit.stat_3299347043':33,'implicit.stat_712554801':15.2})
  const row=listing('vest','seller',3)
  const line=(description,tier='P2',name='山羊的')=>({description,mods:[{name,tier}]})
  Object.assign(row.item,{frameType:1,typeLine:item.name,baseType:item.base,properties:[{name:'闪避值',values:[['515',1]]}],
    implicitMods:['你的印记技能效果提高 19%'],explicitMods:[line('闪避值提高 36%'),line('+40 生命上限')]})
  const m=await setup([row])
  assert.equal((await m.send({...input,raw}))[1].groups[0].count,1)
  const compare=patch=>comparableItem(item,parseItem(marketItem({...row,item:{...row.item,...patch}},league,query).raw),draft,false)
  assert.equal(compare({}),'')
  assert.ok(compare({sockets:[{}]}))
  assert.ok(compare({explicitMods:[...row.item.explicitMods,line('+25 敏捷','S3','灵巧之')]}))
  for(const mod of [line('+40 生命上限','P1'),line('+40 生命上限','P2','其他'),line('+25 生命上限')])
    assert.ok(compare({explicitMods:[row.item.explicitMods[0],mod]}))
})

test('即时底材限定基底和有效物等区间，复核返回物等，白底按基底名回读',async()=>{
  const row=listing('vest','seller',1)
  Object.assign(row.item,{frameType:0,baseType:'疾行者背心',typeLine:'优质的 疾行者背心',explicitMods:[]})
  const m=await setup([row])
  const send=(ilvl,patch={})=>m.send({action:'search',league,limit:10,sort:'price',query:{
    status:{option:'securable'},type:'疾行者背心',stats:[],filters:{type_filters:{filters:{
      category:{option:'armour.chest'},rarity:{option:'normal'},ilvl}}},...patch}})
  const range={min:82,max:82}
  const [status,result]=await send(range)
  assert.equal(status,200)
  assert.equal(parseItem(result.items[0].raw).base,'疾行者背心')
  assert.equal((await send({min:83}))[1].items.length,0)
  assert.equal((await send({min:79,max:81}))[1].items.length,0)
  for(const invalid of [undefined,{min:83,max:82},{min:0},{min:1,max:101}])assert.equal((await send(invalid))[0],400)
  assert.equal((await send(range,{type:undefined}))[0],400)
  assert.equal((await send(range,{status:{option:'any'}}))[0],400)
})

test('稀有胸甲按显式护甲与闪避增幅合计回读，排除符文',()=>{
  const raw=`物品类别: 护甲
稀有度: 稀有
鹰翼 避难所
领主锁甲
--------
物品等级: 81
{ 前缀属性 "百夫长的" (等阶：1) — 护甲, 闪避 }
+42 (42-52) 护甲
+50 (40-50) 点闪避值
护甲与闪避提高 42 (39-42)%
{ 前缀属性 "胜利的" (等阶：1) — 护甲, 闪避 }
护甲与闪避提高 108 (101-110)%`
  const item=parseItem(raw),draft=priceDraft(item)
  const listing=raw.slice(0,raw.indexOf('护甲与闪避提高'))
  assert.equal(draft.blocked,'')
  assert.equal(comparableItem(item,parseItem(listing+'护甲与闪避提高 150%'),draft,false),'')
  assert.ok(comparableItem(item,parseItem(listing+'护甲与闪避提高 108%\n{ 符文 }\n护甲与闪避提高 42%'),draft,false))
})

test('亵渎的生命与市集渎灵词缀对应，不要求另有普通生命',()=>{
  const text=raw.replace('{ 前缀 (等阶: 3) }','{ 亵渎的 前缀属性 "全盛的" (等阶：1) — 生命 }')
  const item=parseItem(text),draft=priceDraft(item)
  assert.ok(!draft.used.some(r=>r.effect==='maximum_life'))
  assert.equal(comparableItem(item,parseItem(text.replace(/\{ 亵渎的[^}]+\}/,'{ 渎灵词缀 }')),draft,false),'')
  assert.ok(comparableItem(item,ring,draft,false))
})

test('稀有蓝玉按全局编号估价，放宽保留两条满值词缀',()=>{
  const text="物品类别: 珠宝\n稀有度: 稀有\n日象 护心符\n蓝玉\n--------\n物品等级: 53\n--------\n{ 前缀属性 \"闪光的\" (等阶：1) — 能量护盾 }\n能量护盾上限提高 18 (12-18)%\n{ 前缀属性 \"权威的\" (等阶：1) — 伤害, 召唤生物 }\n召唤生物的伤害提高 9 (8-12)%\n{ 后缀属性 \"咒术之\" (等阶：1) — 施法, 速度 }\n施法速度提高 2 (2-4)%\n{ 后缀属性 \"屏障之\" (等阶：1) }\n最大能量护盾的 12 (8-12)% 加入你的晕眩阈值\n--------\n放置到一个天赋树的珠宝插槽中以产生效果。右键点击以移出插槽。"
  const item=parseItem(text),draft=priceDraft(item)
  assert.equal(draft.category,'jewel')
  assert.deepEqual(draft.review,[])
  assert.equal(draft.blocked,'')
  assert.equal(draft.query().status.option,'securable')
  assert.equal(draft.query().filters.misc_filters.filters.corrupted.option,'false')
  assert.deepEqual(draft.query().stats[0].filters.map(f=>[f.id,f.value.min]),[
    ['explicit.stat_2482852589',18],['explicit.stat_3102607795',12],
    ['explicit.stat_1589917703',8],['explicit.stat_2891184298',2]])
  assert.deepEqual(draft.query(true).stats[0].filters,draft.query().stats[0].filters.slice(0,2))
  const other=parseItem(text.replace('施法速度提高 2 (2-4)%','法术伤害提高 10%'))
  assert.ok(comparableItem(item,other,draft,false))
  assert.equal(comparableItem(item,other,draft,true),'')
  assert.ok(comparableItem(item,parseItem(text.replace('18 (12-18)','17 (12-18)')),draft,true))
})

test('魔法珠宝一前一后按两项实值跨物等查价，单前缀仍按底材查',()=>{
  for(const [base,a,b,x,y] of [
    ['蓝玉','陷阱伤害提高 10 (9-12)%','投掷陷阱冷却回复速度提高 6 (6-10)%',2941585404,3417757416],
    ['红玉','在场范围提高 18 (16-24)%','易燃强度提高 16 (12-18)%',101878827,2968503605],
    ['红玉','图腾伤害提高 12 (12-16)%','暴击伤害加成提高 18 (12-18)%',3851254963,3556824919],
    ['蓝玉','能量护盾上限提高 17 (12-18)%','幽影持续时间提高 14 (10-15)%',2482852589,2401517567],
    ['蓝玉','装备法器的能量护盾提高 42 (32-48)%','暴击伤害加成提高 18 (12-18)%',3174700878,3556824919],
    ['翡翠','弓类伤害提高 11 (9-12)%','攻击速度提高 4 (2-4)%',4188894176,681332047]
  ]){
    const prefix=['物品类别: 珠宝','稀有度: 魔法','测试的 '+base,'--------','物品等级: 80','--------','{ 前缀属性 "测试的" (等阶：1) }',a].join('\n')
    const raw=prefix+'\n{ 后缀属性 "测试之" (等阶：1) }\n'+b
    const item=parseItem(raw),draft=priceDraft(item),q=draft.query()
    assert.equal(q.type,base)
    assert.equal(q.filters.type_filters.filters.ilvl,undefined)
    assert.equal(q.filters.misc_filters.filters.corrupted.option,'false')
    assert.deepEqual(draft.review,[])
    assert.deepEqual(draft.optional,[])
    assert.deepEqual(Object.fromEntries(q.stats[0].filters.map(f=>[f.id,f.value.min])),
      {['explicit.stat_'+x]:Number(a.match(/\d+/)[0]),['explicit.stat_'+y]:Number(b.match(/\d+/)[0])})
    assert.ok(!comparableItem(item,parseItem(raw.replace('80','77')),draft,false))
    assert.ok(comparableItem(item,parseItem(raw.replace(b,b.replace(/\d+/,v=>String(Number(v)-1)))),draft,false))
    assert.deepEqual(priceDraft(parseItem(prefix)).query().filters.type_filters.filters.ilvl,{min:80,max:80})
  }
})

test('三词缀稀有翡翠按实值查，严格保留空位，放宽可比较成品',()=>{
  const raw=`物品类别: 珠宝
稀有度: 稀有
迷途切口
翡翠
--------
物品等级: 81
--------
{ 前缀属性 "凿击的" (等阶：1) — 伤害, 攻击 }
弓类伤害提高 11 (9-12)%
{ 前缀属性 "低鸣的" (等阶：1) — 伤害, 元素, 闪电 }
闪电伤害提高 8 (8-12)%
{ 后缀属性 "迅捷之" (等阶：1) — 攻击, 速度 }
攻击速度提高 4 (2-4)%`
  const item=parseItem(raw),draft=priceDraft(item)
  assert.deepEqual(draft.used.map(r=>r.min),[4,11,8])
  assert.deepEqual(draft.optional.map(r=>r.id),['explicit.stat_2231156303'])
  const full=parseItem(raw+'\n{ 后缀属性 "强力之" (等阶：1) }\n暴击伤害加成提高 18 (12-18)%')
  assert.match(comparableItem(item,full,draft,false),/空后缀/)
  assert.equal(comparableItem(item,full,draft,true),'')
  assert.equal(comparableItem(item,parseItem(raw.replace('8 (8-12)','9 (8-12)')),draft,false),'')
  assert.ok(comparableItem(item,parseItem(raw.replace('11 (9-12)','10 (9-12)')),draft,false))
  const openPrefix=parseItem(raw.replace('前缀属性 "低鸣的"','后缀属性 "强力之"').replace('闪电伤害提高 8 (8-12)%','暴击伤害加成提高 18 (12-18)%'))
  assert.match(comparableItem(openPrefix,full,priceDraft(openPrefix),false),/空前缀/)
})

test('珠宝估价区分异常几率、强度、盾牌防御与沙盘范围',()=>{
  for(const [base,line,id,min,prefix] of [
    ['蓝玉','造成异常状态的几率提高 9 (8-12)%',1772247089,9,false],
    ['翡翠','你造成的异常状态强度提高 8 (8-12)%',1303248024,8,true],
    ['红玉','已装备盾牌获得的护甲，闪避与能量护盾提高 27 (20-30)%',2523933828,27,true],
    ['红玉','沙盘的效果区域提高 4 (4-6)%',1876670776,4,false]
  ]){
    const raw=['物品类别: 珠宝','稀有度: 魔法','测试的 测试之 '+base,'--------','物品等级: 79','--------',
      '{ 前缀属性 "测试的" (等阶：1) }',prefix?line:'火焰伤害提高 9 (8-12)%',
      '{ 后缀属性 "测试之" (等阶：1) }',prefix?'暴击伤害加成提高 12 (12-18)%':line].join('\n')
    const draft=priceDraft(parseItem(raw))
    assert.deepEqual(draft.review,[])
    assert.equal(draft.query().stats[0].filters.find(f=>f.id==='explicit.stat_'+id)?.value.min,min)
  }
})

test('传奇成品严格区分瓦值、同源附魔、双端点伤及插槽',()=>{
  const sword=(roll,extra='')=>parseItem(['物品类别: 双手剑','稀有度: 传奇','阿格纳','吸血长剑','--------','物品等级: 80',extra,
    '{ 显式词缀 }','使用该武器击中时，每有一级玩家等级，附加 '+roll+' 的冰霜伤害','--------','已腐化'].join('\n'))
  const item=sword('4 - 8'),draft=priceDraft(item)
  assert.equal(draft.query().filters.misc_filters.filters.corrupted.option,'true')
  assert.ok(draft.query().stats[0].filters.some(f=>f.id==='explicit.stat_1893592604'&&f.value.min===6))
  assert.equal(comparableItem(item,item,draft,false),'')
  assert.ok(comparableItem(item,sword('4 - 7'),draft,false))
  assert.ok(comparableItem(item,sword('4 - 8','插槽: S'),draft,false))
  const helmet=n=>parseItem(['物品类别: 头盔','稀有度: 传奇','收缩指令','毒蝰帽','--------','物品等级: 80',
    '{ 显式词缀 }','被包围需要的敌人减少 '+n+' 名','--------','已腐化'].join('\n'))
  assert.ok(priceDraft(helmet(5)).query().stats[0].filters.some(f=>f.value.max===-5))
  assert.ok(comparableItem(helmet(5),helmet(4),priceDraft(helmet(5)),false))
  const enchanted=parseItem(unique+'\n{ 附魔属性 }\n+25 精魂\n--------\n已腐化')
  assert.ok(comparableItem(enchanted,parseItem(enchanted.raw.replace('+25 精魂','+23 精魂')),priceDraft(enchanted),false))
})

test('稀有手套与单手剑区分暴击来源，放宽保留点伤并复核两端',()=>{
  const gloves=`物品类别: 手套
稀有度: 稀有
测试 温存
纹饰袖带
--------
{ 前缀属性 "锻炼的" (等阶：2) }
攻击附加 15 (10-15) - 20 (18-26) 物理伤害
{ 后缀属性 "填充之" (等阶：2) }
+35 (32-37)% 的护甲同样作用于元素伤害
{ 后缀属性 "灾害之" (等阶：3) }
暴击率提高 24 (20-24)%`
  const sword=`物品类别: 单手剑
稀有度: 稀有
测试 利勾
骑兵马刀
--------
{ 前缀属性 "冻结的" (等阶：5) }
附加 25 (22-29) - 34 (34-44) 冰霜伤害
{ 前缀属性 "熠熠的" (等阶：5) }
附加 13 (10-15) - 18 (18-26) 物理伤害
{ 后缀属性 "狂怒之" (等阶：1) }
获得狂怒球时有 37 (30-50)% 的几率额外获得一个狂怒球
{ 后缀属性 "灭绝之" (等阶：2) }
暴击率提高 50 (47-56)%`
  for(const [raw,ids,ranges] of [[gloves,[3362812763,587431675],[3032590688]],[sword,[2916861134,2375316951],[1037193709,1940865751]]]){
    const draft=priceDraft(parseItem(raw))
    assert.deepEqual(draft.review,[])
    const keys=relaxed=>draft.query(relaxed).stats[0].filters.map(f=>f.id)
    assert.deepEqual(keys(false).sort(),[...ids,...ranges].map(i=>'explicit.stat_'+i).sort())
    for(const id of ranges)assert.ok(keys(true).includes('explicit.stat_'+id))
  }
  const item=parseItem(gloves),draft=priceDraft(item)
  assert.equal(comparableItem(item,parseItem(gloves.replace('15 (10-15) - 20 (18-26)','14 - 21')),draft,false),'')
  assert.ok(comparableItem(item,parseItem(gloves.replace('15 (10-15) - 20 (18-26)','9 - 26')),draft,true))
})

test('魔法鞋严格按移速档查询和回读，不混入相邻档',()=>{
  const boots=speed=>parseItem(`物品类别: 鞋子
稀有度: 魔法
猎豹的 哈斯特之 嵌刃便鞋
--------
物品等级: 82
--------
{ 前缀属性 "猎豹的" (等阶：2) — 速度 }
移动速度提高 ${speed}%
{ 后缀属性 "哈斯特之" (等阶：1) — 元素, 冰霜, 抗性 }
冰霜抗性 +41 (41-45)%`)
  const item=boots(30),draft=priceDraft(item)
  assert.deepEqual(draft.query().stats[0].filters.find(f=>f.id==='explicit.stat_2250533757').value,{min:30,max:30})
  assert.equal(comparableItem(item,boots(30),draft,false),'')
  for(const speed of [25,35])assert.match(comparableItem(item,boots(speed),draft,false),/数值不同/)
})

test('赌神芬多按精魂和负抗筛选，回读忽略已知风味文字并保留未知行',()=>{
  const raw=`物品类别: 戒指
稀有度: 传奇
赌神芬多
金光戒指
--------
需求： 等级 64
--------
物品等级: 81
--------
{ 基底词缀 }
物品稀有度提高 12 (6-15)%
--------
{ 传奇属性 — 生命 }
+67 (0-80) 生命上限
{ 传奇属性 }
+19 (0-20) 精魂
{ 传奇属性 }
物品稀有度提高 17 (-25-25)%
{ 传奇属性 — 元素, 火焰, 抗性 }
火焰抗性 +36 (-40-+40)%
{ 传奇属性 — 元素, 冰霜, 抗性 }
冰霜抗性 -9 (-40-+40)%
{ 传奇属性 — 元素, 闪电, 抗性 }
闪电抗性 +30 (-40-+40)%
--------
至辉荣耀，劣境克敌
“不败”怪物终遭天谴
芬多取得毕生最后胜绩。
--------
引路石掉落`
  const target=parseItem(raw),draft=priceDraft(target)
  const filters=draft.query().stats[0].filters
  assert.equal(filters.length,7)
  assert.equal(filters.find(f=>f.id==='explicit.stat_3981240776').value.min,19)
  assert.equal(filters.find(f=>f.id==='explicit.stat_4220027924').value.min,-9)
  assert.deepEqual(draft.review,[])
  const listed=raw.split('--------\n至辉')[0].replaceAll(/\{ 传奇属性.*?\}/g,'{ 显式词缀 }').replaceAll(/ \([^)]+\)/g,'')
  const check=text=>comparableItem(target,parseItem(text),draft,false)
  assert.equal(check(listed),'')
  assert.ok(check(listed.replace('-9%','-10%')))
  assert.ok(check(listed.replace('+19 精魂','+18 精魂')))
  assert.ok(check(raw.replace('至辉荣耀，劣境克敌','未知的特殊效果')))
})

test('无移速稀有鞋在严格和放宽估价中排除移速鞋，角色补缺查询不受限',()=>{
  const raw=`物品类别: 鞋子
稀有度: 稀有
幽惧 之途
奢华便鞋
--------
能量护盾: 208 (augmented)
--------
物品等级: 82
--------
{ 前缀属性 (等阶：4) }
能量护盾提高 59 (56-67)%
{ 前缀属性 (等阶：1) }
+58 (48-60) 能量护盾上限
{ 前缀属性 (等阶：2) }
+103 (90-104) 魔力上限
{ 后缀属性 (等阶：1) }
闪电抗性 +42 (41-45)%
{ 后缀属性 (等阶：2) }
+28 (28-30) 智慧`
  const item=parseItem(raw),draft=priceDraft(item)
  const fast=parseItem(raw.replace('+103 (90-104) 魔力上限','移动速度提高 30%'))
  for(const relaxed of [false,true]){
    assert.deepEqual(draft.query(relaxed).stats.at(-1),{type:'not',filters:[{id:'explicit.stat_2250533757'}]})
    assert.match(comparableItem(item,fast,draft,relaxed),/移速/)
    assert.equal(comparableItem(item,item,draft,relaxed),'')
  }
  assert.equal(priceDraft(fast).excludeSpeed,false)
  assert.equal(priceDraft(item,{}).excludeSpeed,false)
})
