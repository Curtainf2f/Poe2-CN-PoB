import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {baseline} from '../src/assessment.ts'
import {levelColdHit} from '../src/damage.ts'
import {readCandidate} from '../src/rating.ts'
import {defaults} from '../src/battleRules.ts'
import {defaultCombo} from '../src/comboSteps.ts'
import {decode,encode} from '../src/plans.ts'
import {affixLabels} from '../src/affixWeights.ts'
import {measures,preferences,rate,rateSwap,trials} from '../src/rating.ts'
import {tradeGains,tradePolicy} from '../src/tradeGains.ts'
import {importListings} from '../src/tradeListings.ts'
import {capacity,ranked,tradeLink,tradeQuery} from '../src/tradeSearch.ts'
import {panelDps,rankTrials as rankWeapons,scoredTrials,tradeTrials as weaponTrials} from '../src/tradeWeapons.ts'
import {speedId,trialItem} from '../src/tradeScoring.ts'
import {makeSearch} from '../src/tradeStrategy.ts'
import {baseRound,searchRounds} from '../src/tradeRounds.ts'
import {weaponComparison,comparisonText} from '../src/weaponComparison.ts'

const example=()=>decode(readFileSync('examples/双持测试.json','utf8'))
test('市集试穿按玩家等级仅给击中武器附加冰伤，保留挂牌面板',()=>{
  const lib=example(),plan=lib.plans[lib.active],index=plan.gear.主手
  const raw=lib.items[index].raw+'\n{ 显式词缀 }\n使用该武器击中时，每有一级玩家等级，附加 4 - 7 的冰霜伤害'
  const item=readCandidate(raw)
  assert.deepEqual(levelColdHit(item,91),{min:364,max:637})
  assert.equal(levelColdHit(lib.items[plan.gear.副手],91),undefined)
  const start=baseline(lib.items,plan,defaults)
  const level=start.before.loadout.level
  const fixed=structuredClone(lib.items[index])
  fixed.damage.冰霜={min:4*level,max:7*level,augmented:true}
  const gain=item=>weaponTrials(start,'主手',[{item,price:'1 崇高石'}],preferences({}))[0].rating.dps
  assert.ok(gain(item)>0)
  assert.equal(gain(item),gain(fixed))
  assert.equal(item.damage.冰霜,undefined)
})
test('只看装备对照两手的最大缺口，未达需求仍能比较原件物理面板',()=>{
  const lib=example(),[main,off]=lib.items
  main.requirements={敏捷:500}
  off.requirements={敏捷:400,力量:600}
  const saved=encode(lib),check=weaponComparison(lib,'主手')
  const result=check({...main,requirements:{敏捷:300},attacksPerSecond:main.attacksPerSecond*0.95})
  assert.equal(result.previousGaps.敏捷-result.gaps.敏捷,100)
  assert.equal(result.previousGaps.力量,result.gaps.力量)
  assert.match(comparisonText(result),/-5.00%/)
  const mixed=check({...main,damage:{...main.damage,冰霜:{min:18,max:18,augmented:true}}})
  assert.equal(mixed.pdpsChangePct,0)
  assert.equal(mixed.dpsChangePct,100)
  assert.match(comparisonText(mixed),/单把总 DPS \+100.00%/)
  assert.ok(mixed.gapsBeforeShift.敏捷>0)
  assert.equal(check(off).matchesOtherHand,true)
  assert.deepEqual(encode(lib),saved)
})
const opts=preferences({})
const dagger={category:'weapon.dagger',level:50,status:'securable',price:1,currency:'exalted'}

test('角色试穿按潜力重算抗性并保留挂牌原件',()=>{
  const lib=example(),start=baseline(lib.items,lib.plans[lib.active],defaults)
  const {listings}=importListings('物品类别: 鞋子\n稀有度: 稀有\n兽语 行靴\n沙誓鞋履\n--------\n物品等级: 81\n{ 显式词缀 }\n移动速度提高 30%','鞋子')
  const trial=potential=>scoredTrials(start,'鞋子',listings,opts,{effects:new Set(),potential},undefined,'score')[0]
  const original=trial(),boosted=trial({rune:'冰川'})
  assert.equal(boosted.listing,listings[0])
  assert.notDeepEqual(boosted.resists,original.resists)
  assert.deepEqual(trial().resists,original.resists)
})

test('全局攻速词条权重只改变综合评分，基础攻速、真实输出与原装备均保留',()=>{
  const lib=example(),plan=lib.plans[lib.active],raw=lib.items[plan.gear.主手].raw
  const base=raw.replace('1.35','1.62')
  const {listings}=importListings([base+'\n攻击速度提高 20%',base].join('\n'),'单手剑')
  const start=baseline(lib.items,plan,defaults)
  const saved=JSON.stringify(listings)
  const compare=n=>weaponTrials(start,'主手',listings,preferences({attackSpeedAffix:n}))
  const normal=compare(100)[0].rating
  assert.ok(normal.score>0)
  for(const n of [0,50,100,200]){
    const [affix,base]=compare(n)
    assert.equal(affix.rating.dps,normal.dps)
    assert.equal(affix.rating.output,normal.output)
    assert.equal(affix.rating.score,normal.score*n/100)
    assert.equal(base.rating.score,normal.score)
    assert.equal(base.rating.speedAdjustment,0)
  }
  assert.equal(preferences({attackSpeedAffix:-1}).attackSpeedAffix,100)
  assert.equal(preferences({attackSpeedAffix:201}).attackSpeedAffix,100)
  assert.equal(decode(encode({...lib,weights:preferences({attackSpeedAffix:0})})).weights.attackSpeedAffix,0)
  assert.equal(JSON.stringify(listings),saved)
  const ring=lib.items[plan.gear.左戒]
  const other=importListings(ring.raw.replace('10%','40%'),'戒指').listings
  const [zero]=weaponTrials(start,'左戒',other,preferences({attackSpeedAffix:0}))
  assert.ok(zero.rating.dps>0)
  assert.equal(zero.rating.score,0)
})

test('倍率只对偏好分和市集权重生效，保留每件实际增幅',()=>{
  const lib=example(),plan=lib.plans[lib.active],raw=lib.items[plan.gear.主手].raw
  const {listings}=importListings([raw.replace('1.35','1.62')+'\n攻击速度提高 20%',raw.replace('1.35','1.62')].join('\n'),'单手剑')
  const start=baseline(lib.items,plan,defaults)
  for(const value of [0.25,2]){
    const rules={effects:new Set(),multipliers:{[speedId]:value}}
    const rows=scoredTrials(start,'主手',listings,opts,rules,undefined,'dps')
    assert.equal(rows[0].rating.dps,rows[1].rating.dps)
    assert.ok(Math.abs(rows[0].preference-rows[0].rating.dps*value)<1e-9)
    assert.equal(rankWeapons(rows,'dps')[0].listing,listings[value>1?0:1])
  }
})

test('实际、仅忽略攻速词缀、统一攻速三档按同一规则试穿，原件与穿戴限制不变',()=>{
  const lib=example(),plan=lib.plans[lib.active],raw=lib.items[plan.gear.主手].raw
  const boosted=raw.replace('1.35','1.62')+'\n攻击速度提高 20%'
  const fast=raw.replace('1.35','1.90')
  const {listings}=importListings([raw,boosted,fast,fast+'\n需求: 等级 99'].join('\n'),'单手剑')
  lib.items[plan.gear.主手]=listings[1].item
  const saved=JSON.stringify(listings)
  const start=baseline(lib.items,plan,defaults)
  const actual=scoredTrials(start,'主手',listings,opts)
  assert.ok(actual[0].dps<actual[1].dps&&actual[1].dps<actual[2].dps)
  const rules={effects:new Set([speedId])}
  const affix=scoredTrials(start,'主手',listings,opts,rules)
  assert.equal(affix[0].dps,affix[1].dps)
  assert.equal(affix[0].rating.dps,0)
  assert.ok(affix[2].dps>affix[1].dps)
  const fixed=scoredTrials(start,'主手',listings,opts,{...rules,fixedRate:1.62})
  assert.equal(new Set(fixed.slice(0,3).map(r=>r.dps)).size,1)
  assert.equal(fixed[3].dps,null)
  assert.match(fixed[3].issues.join(),/需要等级 99/)
  assert.equal(new Set(fixed.map(r=>r.panel.dps)).size,1)
  assert.deepEqual(fixed.map(r=>r.actualDps),actual.map(r=>r.dps))
  assert.equal(rankWeapons(fixed,'dps').at(-1).gain,null)
  assert.equal(JSON.stringify(listings),saved)
})

test('归零按属性处理戒指、物理面板和点伤，试穿不影响原始增幅',()=>{
  const lib=example(),plan=lib.plans[lib.active],start=baseline(lib.items,plan,defaults)
  const ring=lib.items[plan.gear.左戒]
  const rows=importListings(ring.raw.replace('10%','40%'),'戒指').listings
  const [r]=scoredTrials(start,'左戒',rows,opts,{effects:new Set([speedId])})
  assert.ok(r.actualRating.dps>0)
  assert.equal(r.rating.dps,0)
  const sword=lib.items[plan.gear.主手].raw.replace('12-24','24-48')+'\n物理伤害提高 50%\n附加 4 - 8 物理伤害'
  const item=importListings(sword,'单手剑').listings[0].item
  const stripped=trialItem(item,{effects:new Set(['mod:物理伤害提高#%','added_physical_damage'])})
  assert.equal(stripped.physicalDamage.min,12)
  assert.equal(stripped.physicalDamage.max,24)
  assert.equal(item.physicalDamage.min,24)
})

test('武器恢复点伤、攻速和暴击试算，忽略攻速后所有轮次避开自动 DPS 门槛和不确定编号',()=>{
  const lib=example(),{rows,trialRows}=tradeGains(lib,'主手')
  const values=ranked([...rows,...trialRows],'dps',new Set())
  assert.ok(values.some(r=>r.effect===speedId))
  assert.ok(values.some(r=>r.effect==='critical_chance_increased'))
  const filters={...dagger,category:'weapon.onesword'}
  const search=makeSearch({filters,rows:values,field:'dps',attack:true,ignoreSpeed:true,worn:lib.items[lib.plans[lib.active].gear.主手]})
  const rounds=searchRounds(search,'normal')
  assert.deepEqual(rounds.map(r=>r.name),['单次伤害','附加词缀','综合词缀','基底补搜'])
  assert.equal(searchRounds(search,'quick')[0].query,search.weighted)
  const forbidden=new Set(rows.filter(r=>r.effect===speedId||r.id.startsWith('trial.')).map(r=>r.id))
  for(const {query,sort} of [...rounds.slice(0,-1),baseRound(search,'练习剑')]){
    assert.equal(sort,'sum')
    assert.equal(query.filters.equipment_filters,undefined)
    assert.ok(query.stats[0].filters.every(s=>!forbidden.has(s.id)))
  }
  const empty=makeSearch({filters,rows:[],field:'dps',attack:true,ignoreSpeed:true})
  assert.equal(baseRound(empty,'练习剑').sort,undefined)
})

test('武器面板独立筛选，不强制 Sum，三种 DPS 同时回读，其他类别不携带武器门槛',async()=>{
  const q={...dagger,floors:{dps:110,pdps:40,edps:10}}
  const url=await tradeLink('瓦尔克拉斯征服者',tradeQuery(q,null))
  const {filters,stats}=JSON.parse(gunzipSync(Buffer.from(url.split('/').at(-1),'base64url')))
  assert.deepEqual(stats,[])
  assert.deepEqual(filters.equipment_filters.filters,{dps:{min:110},pdps:{min:40},edps:{min:10}})
  assert.equal(filters.trade_filters.filters.price.max,1)
  assert.equal(filters.req_filters.filters.lvl.max,50)
  assert.ok(capacity(q)<capacity(dagger))
  assert.equal(tradeQuery({...q,category:'armour.shield'},null).filters.equipment_filters,undefined)
  for(const min of [0,-1,NaN,Infinity])assert.throws(()=>tradeQuery({...q,floors:{pdps:min}},null),/物理 DPS/)
  const {rows}=tradeGains(example(),'主手',{extrasOnly:true})
  assert.ok(rows.some(r=>r.text.includes('所有近战技能等级')))
  assert.ok(!rows.some(r=>/附加 #|攻击速度提高|^物理伤害提高/.test(r.text)))
})

// Default CN trade layout. Ranks/tiers and action buttons may be unselectable.
const page=`正在展示100个结果 (173个匹配项)

暴怒 刺针
幻影短剑
匕首
物理伤害: 17-53
元素伤害: 19-30, 3-55
暴击率: 15.00%
每秒攻击次数: 1.75
物品等级: 60
需求： 等级 49, 57 敏捷, 40 智慧
黑暗上限 +5
物理伤害提高 23%
附加 19 - 30 冰霜伤害
附加 3 - 55 闪电伤害
+33 命中值
所有近战技能等级 +1
每击败一名敌人获得 16 点生命
~b/o 1 exalted
每秒造成伤害167.13
每秒物理伤害73.5
每秒元素伤害93.63
询价: 
1×崇高石
费用：  11,346
卖家#1234 上架 2小时前

苦痛 穿体
幻影短剑
匕首
品质: +3%
物理伤害: 14-44
元素伤害: 21-32, 6-10, 6-102
暴击率: 15.00%
每秒攻击次数: 1.75
物品等级: 66
需求： 等级 49, 57 敏捷, 40 智慧
附加 6 - 10 冰霜伤害
羁绊： 冻结积蓄值提高 30%
黑暗上限 +6
附加 21 - 32 火焰伤害
P6
附加 6 - 102 闪电伤害
P4
+59 命中值
S1
+9 敏捷
S7
Sum: 1.112e+4
~b/o 1 exalted
每秒造成伤害215.25
加载更多`

test('国服市集整页还原当前品质和元素，剔除账号、羁绊、Sum 和满品质数字，追加时去重',()=>{
  const batch=importListings(page,'匕首')
  assert.equal(batch.added,2)
  assert.equal(batch.shown,100)
  assert.equal(batch.found,2)
  const [a,b]=batch.listings
  assert.equal(a.item.name,'暴怒 刺针')
  assert.equal(a.item.base,'幻影短剑')
  assert.deepEqual(a.item.requirements,{敏捷:57,智慧:40})
  assert.equal(a.item.requiredLevel,49)
  assert.equal(a.item.itemLevel,60)
  assert.equal(a.item.damage.冰霜.min,19)
  assert.equal(a.item.damage.闪电.max,55)
  assert.equal(a.price,'1 崇高石')
  assert.doesNotMatch(a.item.raw,/卖家|167.13/)
  assert.equal(b.item.quality,3)
  assert.deepEqual(b.item.unknownElements,[])
  assert.doesNotMatch(b.item.raw,/羁绊|Sum|215.25|P6/)
  assert.deepEqual(panelDps(b.item),{pdps:50.75,edps:154.875,dps:205.625})
  assert.equal(importListings(page.replaceAll('\n','\r\n'),'匕首',batch.listings).duplicates,2)
  assert.equal(importListings(page,'单手剑').other,2)
  assert.equal(importListings('不完整','匕首',batch.listings).listings.length,2)
  assert.equal(importListings(page.replace('每秒攻击次数: 1.75',''),'匕首').invalid,1)
})

test('逐把试穿与装备评估的同一槽位一致，冷门高收益在前，需求不足及未确认元素不参与排名',()=>{
  const lib=example(),saved=encode(lib),plan=lib.plans[lib.active]
  const raw=lib.items[plan.gear.主手].raw
  const strong=raw.replace('练习剑','利剑').replace('12-24','60-80')
  const denied=strong.replace('60-80','400-800')+'\n需求：等级 99, 512 智慧'
  const unknown=strong+'\n元素伤害: 4-32, 1-75'
  const {listings}=importListings([denied,raw,unknown,strong].join('\n'),'单手剑')
  assert.equal(listings.length,4)
  const combo=defaultCombo(plan.skills.groups)
  const start=baseline(lib.items,plan,defaults,undefined,0,undefined,combo,'cycles')
  for(const hand of ['主手','副手']){
    const result=weaponTrials(start,hand,listings,opts)
    const ranked=rankWeapons(result,'dps')
    const reference=trials({...start,items:[...lib.items,listings[3].item]},lib.items.length).find(t=>t.slot===hand)
    assert.ok(ranked[0].gain>0)
    assert.equal(ranked[0].listing.item.base,'利剑')
    assert.equal(ranked[0].dps,reference.result.damage.to)
    assert.deepEqual(ranked[0].cycle,reference.result.rotation.cycle)
    assert.equal(ranked[0].cycle.rounds,1)
    assert.equal(ranked[0].cycle.warmup,0)
    assert.equal(ranked[0].gain,reference.result.damage.percent)
    assert.equal(ranked[2].gain,null)
    assert.match(ranked[2].issues.join(),/等级 99/)
    assert.equal(ranked[3].gain,null)
    assert.match(ranked[3].issues.join(),/元素类型/)
    assert.equal(rankWeapons(result,'score')[0].gain,result[3].rating.score)
  }
  assert.equal(encode(lib),saved)
})

test('双手换装显示连带卸下，主手冲突时副手候选不参与排序',()=>{
  const lib=example(),plan=lib.plans[lib.active]
  const raw=lib.items[plan.gear.主手].raw
  const two=importListings(raw.replace('单手剑','双手剑'),'双手剑').listings
  const start=baseline(lib.items,plan,defaults)
  assert.ok(weaponTrials(start,'主手',two,opts)[0].notes.includes('同时卸下副手'))
  const changed={...plan,gear:{主手:lib.items.length}}
  const next=baseline([...lib.items,two[0].item],changed,defaults)
  const off=weaponTrials(next,'副手',importListings(raw,'单手剑').listings,opts)
  assert.match(off[0].issues[0],/无法搭配/)
  assert.equal(rankWeapons(off,'score')[0].gain,null)
})

test('归零只影响评分，换装硬门槛按原属性检查秒伤、生存、一击风险和跑图',()=>{
  const l=example(),plan=l.plans[l.active],raw=l.items[plan.gear.左戒].raw
  const start=baseline(l.items,plan,defaults)
  function trial(text,effect,weights=opts){
    const {listings}=importListings(text,'戒指')
    return scoredTrials(start,'左戒',listings,weights,{effects:new Set([effect])},undefined,'score')[0]
  }
  const speed=trial(raw.replace('攻击速度提高 10%','+50 生命上限'),speedId)
  assert.ok(speed.actualRating.dps<-8)
  assert.equal(speed.rating.dps,0)
  assert.ok(rankWeapons([speed],'score')[0].gain>0)
  assert.equal(rankWeapons([speed],'score',{minDpsGain:0})[0].gain,null)
  const frost=trial(raw.replace('冰霜抗性 +20%','冰霜抗性 +1%').replace('10%','20%'),
    'cold_resistance',preferences({hit:411,element:'冰霜'}))
  assert.ok(frost.actualRating.defence<-19)
  assert.equal(frost.rating.defence,0)
  assert.ok(rankWeapons([frost],'score')[0].gain>0)
  for(const min of [{noLethal:true},{minDefenceGain:0},{minResists:{冰霜:20}}])
    assert.equal(rankWeapons([frost],'score',min)[0].gain,null)
  const travel={...speed,actualRating:{...speed.actualRating,travel:-1}}
  assert.equal(rankWeapons([travel],'score',{minTravelGain:0})[0].gain,null)
})

test('无词条修正与全表显式 100% 都逐项等于原始 rate 评分',()=>{
  const lib=example(),plan=lib.plans[lib.active]
  const ring=lib.items[plan.gear.左戒]
  const {listings}=importListings(ring.raw.replace('10%','25%')+'\n+60 生命上限','戒指')
  const start=baseline([...lib.items,listings[0].item],plan,defaults)
  const all={...opts,affixWeights:Object.fromEntries([...affixLabels.keys()].map(id=>[id,100]))}
  const {attackSpeedAffix,affixWeights,...absent}=opts
  const before=measures(start.before,start.before.gear,start.items,start.target.level,opts)
  let tested=0
  for(const [i] of start.items.entries())for(const {next,result} of trials(start,i)){
    if(!result)continue
    const after=measures(result.after,next,start.items,start.target.level,opts)
    const expected=rate(before,after,result,absent)
    for(const o of [absent,all,preferences(all)])assert.deepEqual(rateSwap(start,next,before,after,result,o),expected)
    tested++
  }
  assert.ok(tested>=5)
  assert.deepEqual(preferences(all),opts)
  assert.deepEqual(tradeGains(lib,'左戒',{opts:all}).rows,tradeGains(lib,'左戒',{opts:absent}).rows)
})

test('词条逐项修正、组合忽略、保存和市集单项排序',()=>{
  const lib=example(),plan=lib.plans[lib.active],ring=lib.items[plan.gear.左戒]
  const start=baseline(lib.items,plan,defaults)
  const {listings}=importListings(ring.raw.replace('10%','30%')+'\n+60 生命上限','戒指')
  const compare=(attackSpeedAffix,maximum_life)=>weaponTrials(start,'左戒',listings,
    preferences({attackSpeedAffix,affixWeights:{maximum_life}}))[0].rating
  const raw=compare(100,100),life=compare(0,100),speed=compare(100,0)
  assert.ok(life.score>0&&speed.score>0)
  assert.equal(compare(0,0).score,0)
  assert.equal(compare(0,200).score,2*life.score)
  assert.equal(compare(50,50).score,raw.score/2)
  assert.equal(compare(0,0).dps,raw.dps)
  assert.equal(compare(0,0).defence,raw.defence)
  const setting=preferences({affixWeights:{maximum_life:0,armour:201,unknown:50}})
  assert.deepEqual(decode(encode({...lib,weights:setting})).weights.affixWeights,{maximum_life:0})
  const local={effects:new Set()}
  const policy=tradePolicy('戒指','defence',setting,local)
  assert.ok(policy.rules.effects.has('maximum_life'))
  const row=tradeGains(lib,'左戒',{opts:setting}).rows.find(r=>r.effect==='maximum_life')
  assert.equal(row.score,0)
  assert.ok(policy.skip.includes(row.id))
})
