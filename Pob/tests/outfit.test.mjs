import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {JSDOM} from 'jsdom'
import {trade} from '../assistant/trade.ts'
import {baseline} from '../src/assessment.ts'
import {defaults} from '../src/battleRules.ts'
import {makeStep} from '../src/comboSteps.ts'
import {emptyLoadout} from '../src/gems.ts'
import {allocate,emptyRoute} from '../src/passives.ts'
import {parseItem} from '../src/parser.ts'
import {ratingDefaults} from '../src/rating.ts'
import {encode,decode} from '../src/plans.ts'
import {exalted,optimizeOutfit,outfitNeeds,outfitSave,outfitChoices} from '../src/outfit.ts'
import {character} from '../src/character.ts'
import {collectOutfit,outfitRounds} from '../src/outfitSearch.ts'
import {shoppingLink,readShoppingList,locateListing,locateQuery} from '../src/purchase.ts'

const offer=(category,name,cost,mods=[],req=[])=>{
  const weapon=category.endsWith('剑')
  const raw=['物品类别: '+category,'稀有度: 稀有',name,weapon?'双手巨剑':category==='戒指'?'红玉戒指':'生皮腰带','--------',
    ...weapon?['物理伤害: 10-20','每秒攻击次数: 1.2','暴击率: 5%']:[],'物品等级: 80','等级: 73',...req,'{ 显式词缀 }',...mods].join('\n')
  return {item:parseItem(raw),price:cost+' 崇高石'}
}
const sword=(name,cost,req=[])=>offer('双手剑',name,cost,['+10 命中值'],req)
const ring=offer('戒指','红环',10,['+50 敏捷','火焰抗性 +30%'])
const belt=offer('腰带','皮带',20,['+20 力量','闪电抗性 +35%'])
const build=(giant=true)=>({items:[],active:0,plans:[{name:'样本',gear:{},weapon2:{},route:giant?allocate(emptyRoute(),32349):emptyRoute(),
  skills:{...emptyLoadout(),level:76}}]})
const minimum={火焰:0,冰霜:0,闪电:0,混沌:0}
const opts={slots:['主手','副手'],rate:380,budget:100,minimum}
const run=(lib,items,options={})=>optimizeOutfit(baseline(lib.items,lib.plans[0],defaults,undefined,0,1,undefined,'cycles',lib),
  ratingDefaults,items,{...opts,...options})

test('石拳之道的手套免属性需求同时作用于整套穿戴顺序和锁定槽缺口，仍需满足等级',()=>{
  const lib=build(false),plan=lib.plans[0]
  const gloves=offer('手套','石拳',3,[],['力量: 500'])
  const options={slots:['手套'],lockAttributes:true}
  assert.equal(run(lib,[gloves],options).rows.length,0)
  plan.route.ids=[39595]
  const result=run(lib,[gloves],options)
  assert.deepEqual(result.rows[0].order,[{slot:'手套',mode:1}])
  assert.equal(run(lib,[{...gloves,item:{...gloves.item,requiredLevel:80}}],options).rows.length,0)
  plan.gear={手套:0}
  assert.equal(outfitNeeds([gloves.item],plan,{...opts,slots:['腰带']}).need[0],0)
})

test('生命护甲偏好保留常规轮次，多轮另按成品护甲和高生命混抗取样',()=>{
  const lib=build()
  const search={league:'永久',deep:true,status:'securable',options:{...opts,slots:['胸甲','左戒','右戒','鞋子'],
    minimum:undefined,speed:30,lifeArmour:true}}
  const rounds=outfitRounds(lib,search)
  const extra=rounds.filter(r=>r.name.includes('高生命'))
  assert.equal(extra.length,3)
  assert.equal(rounds.filter(r=>r.name.includes('固有混抗')).length,1)
  const [body,ring,boots]=extra.map(r=>r.query)
  assert.ok(body.filters.equipment_filters.filters.ar.min>1000)
  assert.equal(ring.filters.equipment_filters,undefined)
  assert.deepEqual(ring.stats.find(g=>g.type==='and').filters.map(x=>x.id).sort(),['explicit.stat_2923486259','explicit.stat_3299347043'])
  assert.ok(boots.stats.some(g=>g.type==='and'&&g.filters.some(x=>x.id==='explicit.stat_2250533757'&&x.value.min===30)))
  assert.ok(rounds.some(r=>r.part==='护甲'&&!r.query.filters.equipment_filters))
  assert.ok(!outfitRounds(lib,{...search,deep:false}).some(r=>r.name.includes('高生命')))
  assert.ok(!outfitRounds(lib,{...search,options:{...search.options,lifeArmour:false}}).some(r=>r.name.includes('高生命')))
})

test('已购双剑保留在原位，按剩余预算为四个空位分担属性和抗性',()=>{
  const lib=build(),plan=lib.plans[0]
  lib.items=[sword('主剑',1,['敏捷: 50']).item,sword('副剑',1,['敏捷: 50']).item]
  plan.gear={主手:0,副手:1}
  const options={...opts,slots:['项链','右戒','胸甲','鞋子'],budget:385,lifeArmour:true,lockAttributes:true,minimum:undefined}
  const rounds=outfitRounds(lib,{league:'永久',options,deep:true,status:'securable'})
  assert.deepEqual([...new Set(rounds.map(r=>r.part))],['项链','戒指','护甲','鞋子'])
  assert.ok(rounds.some(r=>r.name.includes('近战等级与属性')))
  const attr=rounds.filter(r=>r.name.includes('分担敏捷'))
  assert.equal(attr.length,2)
  for(const r of attr)assert.ok(r.query.stats.find(g=>g.type==='and').filters.some(f=>f.id==='explicit.stat_3261801346'&&f.value.min<=20))
  assert.ok(rounds.every(r=>r.query.filters.trade_filters.filters.price.max<=385))
  assert.deepEqual(plan.gear,{主手:0,副手:1})
})

test('近战项链按低价分别取生命和混抗，保留加权搜索和每件限价',()=>{
  const lib=build()
  lib.items=[sword('主剑',1).item]
  lib.plans[0].gear={主手:0}
  lib.plans[0].skills.level=90
  const options={...opts,slots:['项链'],lifeArmour:true,perItem:65,equivalent:true,minimum:{...minimum,混沌:75}}
  const search={league:'永久',options,deep:true,status:'securable'}
  const low=s=>outfitRounds(lib,s).filter(r=>r.name.includes('低价近战'))
  const rows=low(search)
  assert.equal(rows.length,2)
  for(const [i,{sort,limit,query}] of rows.entries()){
    assert.equal(sort,'price')
    assert.equal(limit,10)
    assert.deepEqual(query.filters.trade_filters.filters.price,{max:65})
    assert.deepEqual(query.stats,[{type:'and',filters:[
      {id:'explicit.stat_9187492',value:{min:2}},
      {id:i?'explicit.stat_2923486259':'explicit.stat_3299347043',value:{min:i?15:90}}]}])
  }
  assert.ok(outfitRounds(lib,search).some(r=>r.sort==='sum'))
  assert.equal(low({...search,deep:false}).length,0)
  assert.equal(low({...search,options:{...options,minimum}}).length,1)
  assert.equal(low({...search,options:{...options,lifeArmour:false}}).length,0)
})

test('整套按近战核心和低价补抗分开取样，原币 1C 折算后再验价',async()=>{
  const lib=build()
  lib.items=[sword('主剑',1).item]
  lib.plans[0].gear={主手:0}
  lib.plans[0].skills.level=91
  const options={...opts,slots:['手套','项链','腰带','左戒','右戒'],lifeArmour:true,budget:1800,
    equivalent:true,chaosRate:35,perItem:850,minimum:{...minimum,混沌:75}}
  const search={league:'永久',options,deep:true,status:'securable'}
  const rounds=outfitRounds(lib,search)
  const premium=rounds.filter(r=>r.name.includes('近战核心'))
  assert.deepEqual(premium.map(r=>r.part),['手套','项链'])
  for(const {part,query} of premium){
    assert.deepEqual(query.filters.trade_filters.filters.price,{max:850})
    assert.deepEqual(query.stats.find(g=>g.type==='and').filters,
      [{id:'explicit.stat_9187492',value:{min:part==='手套'?2:3}}])
  }
  const low=s=>outfitRounds(lib,s).filter(r=>r.name.includes('1C 生命补抗'))
  assert.deepEqual(low(search).map(r=>r.part),['腰带','戒指'])
  assert.deepEqual(low(search)[0].query.filters.trade_filters.filters.price,{option:'chaos',max:1})
  const raw=offer('腰带','试算',10,['+163 生命上限','混沌抗性 +19%']).item.raw
  const result=await collectOutfit(search,[low(search)[0]],new AbortController().signal,()=>{},async()=>({
    requested:2,total:2,items:['1 混沌石','2 混沌石'].map(price=>({raw,price}))
  }))
  assert.deepEqual(result.items.map(v=>v.price),['1 混沌石'])
  for(const change of [{perItem:30},{equivalent:false},{chaosRate:undefined},{minimum}]){
    assert.equal(low({...search,options:{...options,...change}}).length,0)
  }
  assert.equal(low({...search,deep:false}).length,0)
})

test('耗尽护盾只影响整套评分，保留面板与属性，混合底仍然可穿',()=>{
  const lib=build(false)
  const make=(name,panel)=>({price:'5 崇高石',item:parseItem(['物品类别: 护甲','稀有度: 稀有',name,'皮革背心','--------',
    ...panel,'物品等级: 76','等级: 1','{ 显式词缀 }','+100 生命上限'].join('\n'))})
  const offers=[make('甲',['护甲: 1200','闪避值: 260']),make('盾',['能量护盾: 700'])]
  const options={slots:['胸甲']}
  const normal=run(lib,offers,options),life=run(lib,offers,{...options,lifeArmour:true})
  assert.equal(normal.rows[0].purchases[0].listing.item.name,'盾')
  assert.equal(life.rows.length,2)
  const [a,b]=life.rows
  assert.equal(a.purchases[0].listing.item.name,'甲')
  assert.ok(a.defenceModel.evade>0)
  assert.ok(a.defenceModel.physicalLimit>b.defenceModel.physicalLimit)
  assert.ok(b.modes[0].stats.能量护盾上限>=700)
  assert.equal(b.defenceModel.physicalLimit,b.modes[0].stats.生命上限)
  assert.equal(normal.rows[0].defenceModel,undefined)
})

test('双持同时校验每把与合计限价、互换、去重、等级和巨人之血',()=>{
  const a=sword('精魂 锐刃',50),b=sword('咒缚 锐刃',20)
  assert.equal(run(build(),[a,b],{perItem:50}).rows.length,2)
  assert.equal(run(build(),[a,b],{perItem:49}).rows.length,0)
  assert.equal(run(build(),[a,b],{budget:50}).rows.length,0)
  assert.equal(run(build(),[a,b],{weaponBudget:69}).rows.length,0)
  assert.equal(run(build(),[a,{...a,price:'45 崇高石'}]).rows.length,0)
  assert.equal(run(build(false),[a,b]).rows.length,0)
  assert.equal(run(build(),[a,{...b,item:{...b.item,requiredLevel:77}}]).rows.length,0)
  assert.equal(run(build(),[a,b],{minimum:undefined}).rows.length,0)
  const lib=build()
  lib.items=[a.item,b.item]
  lib.plans[0].gear={主手:0,副手:1}
  const rows=run(lib,[sword('第三把',90)],{keepWeapons:true}).rows
  assert.deepEqual(rows.map(r=>r.cost).sort((a,b)=>a-b),[0,0,90,90,90,90])
  const copy=decode(encode(outfitSave(lib,rows.find(r=>r.cost).purchases,'独立方案')))
  assert.equal(copy.items.length,3)
  assert.equal(lib.items.length,2)
  assert.equal(lib.plans[0].name,'样本')
})

test('武器、戒指和腰带联动，先补敏捷再穿剑，锁定副手且不允许自撑',()=>{
  const lib=build()
  lib.items=[sword('保留',40).item]
  lib.plans[0].gear={副手:0}
  const chosen=[sword('新剑',55,['敏捷: 16']),ring,belt]
  const config={slots:['主手','左戒','腰带'],minimum:{...minimum,火焰:30,闪电:35}}
  const out=run(lib,chosen,config)
  assert.equal(out.rows.length,1,JSON.stringify(out.problems))
  const [r]=out.rows
  assert.equal(r.cost,85)
  assert.equal(r.order[0].slot,'左戒')
  assert.equal(outfitSave(lib,r.purchases,'新').plans[0].gear.副手,0)
  assert.equal(run(lib,chosen,{...config,budget:84}).rows.length,0)
  assert.equal(run(lib,chosen,{...config,minimum:{...minimum,闪电:36}}).rows.length,0)
  const self=offer('戒指','自撑',10,['+50 敏捷','火焰抗性 +30%'],['敏捷: 50'])
  const shifted=run(lib,[chosen[0],self,belt],config).rows[0]
  assert.equal(shifted.attributeShift.count,8)
  assert.ok(shifted.modes.every(m=>m.stats.敏捷===101))
  const copy=decode(encode(outfitSave(lib,shifted.purchases,'调点',shifted.attributeShift)))
  assert.deepEqual(character(copy).failures,[])
  assert.equal(Object.values(copy.plans[0].route.choices).filter(v=>v===1).length,8)
  assert.ok(Object.values(lib.plans[0].route.choices).every(v=>v===0))
  const tooHigh=offer('戒指','不能自撑',10,['+50 敏捷','火焰抗性 +30%'],['敏捷: 92'])
  assert.equal(run(lib,[chosen[0],tooHigh,belt],config).rows.length,0)
  lib.plans[0].weapon2={主手:lib.items.push(sword('另一组',10,['智慧: 100']).item)-1}
  assert.match(run(lib,chosen,config).problems.join(' '),/Ⅱ.*智慧/)
})

test('整套预估和穿戴顺序共用调点后的属性，双组相冲突时不能各花一次共享点',()=>{
  const lib=build(false),plan=lib.plans[0]
  plan.route=allocate(emptyRoute(),42350)
  lib.items=[sword('既有武器',1,['敏捷: 16']).item,sword('另一组',1,['智慧: 12']).item]
  plan.gear={主手:0}
  const config={...opts,slots:['左戒']}
  const listing=offer('戒指','不带属性',5,['+20 生命上限'])
  const estimate=outfitNeeds(lib.items,plan,config)
  assert.equal(estimate.need[1],0)
  assert.equal(estimate.attributeShift.count,1)
  const [result]=run(lib,[listing],config).rows
  assert.equal(result.attributeShift.count,1)
  assert.ok(result.modes.every(m=>m.stats.敏捷===16&&m.stats.力量===11))
  plan.weapon2={主手:1}
  assert.equal(run(lib,[listing],config).rows.length,0)
  plan.route2=allocate(emptyRoute(),61438)
  const [ok]=run(lib,[listing],config).rows
  assert.equal(ok.attributeShift.count,2)
  assert.deepEqual(ok.modes.map(m=>[m.stats.敏捷,m.stats.智慧]),[[16,7],[16,12]])
})

test('过路点只能补部分缺口时按剩余需求取样，最终试穿不能重复抵扣',()=>{
  const lib=build(false),plan=lib.plans[0]
  plan.route=allocate(emptyRoute(),42350)
  lib.items=[sword('武器',1,['敏捷: 20','智慧: 9']).item]
  plan.gear={主手:0}
  const config={...opts,slots:['左戒']}
  assert.deepEqual(outfitNeeds(lib.items,plan,config).need.slice(0,3),[0,4,2])
  const fill=dex=>offer('戒指','补属性',5,['+'+dex+' 敏捷','+2 智慧'])
  assert.equal(run(lib,[fill(3)],config).rows.length,0)
  assert.equal(run(lib,[fill(4)],config).rows[0].attributeShift.count,1)
})

test('锁定属性点按真实缺口选装，空手可指定双手剑，用原天赋验证每一组',()=>{
  const lib=build(),p=lib.plans[0]
  const options={...opts,lockAttributes:true,weaponType:'双手剑'}
  const search={league:'永久',options,deep:true,status:'securable'}
  const rounds=outfitRounds(lib,search)
  assert.ok(rounds.length&&rounds.every(r=>r.query.filters.type_filters.filters.category.option==='weapon.twosword'))
  const need=sword('需求',4,['敏捷: 16']),other=sword('另一把',5)
  assert.equal(run(lib,[need,other],options).rows.length,0)
  assert.ok(run(lib,[need,other]).rows[0].attributeShift.count>0)
  p.gear={主手:0}
  lib.items=[need.item]
  const single={...options,slots:['左戒']}
  assert.ok(outfitNeeds(lib.items,p,single).need[1]>0)
  assert.equal(run(lib,[ring],single).rows[0].attributeShift,undefined)
})

test('空双手剑配巨人之血补搜力量敏捷首饰，保留常规轮次',()=>{
  const options={...opts,slots:['主手','副手','左戒','右戒','项链'],weaponType:'双手剑'}
  const rounds=(giant,deep)=>outfitRounds(build(giant),{league:'永久',options,deep,status:'securable'})
  const extra=r=>r.name.includes('巨人之血')
  const added=rounds(true,true).filter(extra)
  assert.deepEqual(added.map(r=>r.part),['戒指','项链'])
  for(const r of added)for(const id of [3261801346,4080418644]){
    assert.ok(r.query.stats.some(g=>g.type==='weight'&&g.filters.some(f=>f.id==='explicit.stat_'+id&&f.value.weight>=2)))
  }
  assert.ok(rounds(true,true).some(r=>r.part==='戒指'&&!extra(r)))
  assert.throws(()=>rounds(false,true),/副手类型/)
  const single={...options,slots:options.slots.filter(s=>s!=='副手')}
  assert.ok(!outfitRounds(build(false),{league:'永久',options:single,deep:true,status:'securable'}).some(extra))
  assert.ok(!rounds(true,false).some(extra))
})

test('手套双偷取可设为硬条件，快速与补搜都要求两条，导入时排除只有偷取量的手套',()=>{
  const options={...opts,slots:['手套'],dualLeech:true}
  for(const deep of [true,false]){
    const rounds=outfitRounds(build(),{league:'永久',options,deep,status:'securable'})
    assert.equal(rounds.length,deep?2:1)
    for(const r of rounds)assert.deepEqual(r.query.stats.find(g=>g.type==='and').filters.map(f=>f.id),
      ['explicit.stat_2557965901','explicit.stat_707457662'])
  }
  const glove=(name,line)=>offer('手套',name,4,['物理攻击伤害的 8.48% 转化为魔力偷取',line])
  const a=glove('单偷','生命偷取量提高 18%'),b=glove('双偷','物理攻击伤害的 9% 转化为生命偷取')
  const r=run(build(),[a,b],options)
  assert.equal(r.counts.手套,1)
  assert.equal(r.rows[0].purchases[0].listing.item.name,'双偷')
  assert.throws(()=>run(build(),[a],{dualLeech:true}),/选中手套/)
})

test('整套多轮补搜用显式精魂，元素军械双剑与双偷取手套保留普通轮次',()=>{
  const lib=build(),p=lib.plans[0]
  p.skills.groups=[{id:'EvisceratePlayer',level:17,quality:0,count:1,enabled:true,supports:['SupportElementalArmamentPlayerTwo']},
    {id:'HeraldOfAshPlayer',level:14,quality:0,count:1,enabled:true,supports:[],override:120}]
  const options={...opts,slots:['主手','副手','胸甲','项链','手套','左戒'],weaponType:'双手剑'}
  const rounds=outfitRounds(lib,{league:'永久',options,deep:true,status:'securable'})
  const has=(r,id)=>r.query.stats.some(g=>g.type==='and'&&g.filters.some(f=>f.id==='explicit.stat_'+id))
  assert.deepEqual(rounds.filter(r=>has(r,3981240776)).map(r=>r.part),['护甲','项链'])
  assert.ok(rounds.some(r=>r.part==='双手剑'&&has(r,387439868)&&has(r,9187492)))
  const tiers=rounds.filter(r=>r.part==='双手剑'&&has(r,9187492)).map(r=>[
    r.query.filters.trade_filters.filters.price.max,...r.query.stats.find(g=>g.type==='and').filters.map(f=>f.value.min)])
  assert.ok(tiers.some(([price,level,element])=>price===50&&level===4&&element===80))
  assert.ok(tiers.some(([price,level])=>price===100&&level===5))
  assert.ok(tiers.some(([price,level,element])=>price===100&&level===5&&element===80))
  assert.ok(!rounds.some(r=>has(r,55876295)))
  p.skills.groups[0].supports.push('SupportBloodMagicPlayer')
  const dual={league:'永久',options:{...options,weaponBudget:90},deep:true,status:'securable'}
  const rune=r=>r.query.stats.some(g=>g.type==='and'&&g.filters.some(f=>f.id==='rune.stat_387439868'&&f.value.min===40))
  const probe=outfitRounds(lib,dual).find(rune)
  assert.ok(probe&&!has(probe,387439868)&&has(probe,9187492)&&!has(probe,55876295))
  assert.equal(probe.query.filters.trade_filters.filters.price.max,90)
  assert.ok(!outfitRounds(lib,{...dual,deep:false}).some(rune))
  const gain=r=>r.part==='双手剑'&&has(r,9187492)&&r.query.stats.some(g=>g.type==='weight')
  const extra=outfitRounds(lib,dual).find(gain)
  assert.ok(extra&&has(extra,387439868))
  assert.equal(extra.query.filters.trade_filters.filters.price.max,90)
  assert.deepEqual(extra.query.stats[0].filters.map(f=>f.id).sort(),
    ['explicit.stat_2505884597','explicit.stat_3015669065','explicit.stat_3278136794'])
  assert.ok(extra.query.stats[0].value.min>0&&extra.query.stats[0].filters.every(f=>f.value.weight===1))
  assert.ok(!outfitRounds(lib,{...dual,deep:false}).some(gain))
  for(const slot of ['主手','副手']){
    const single=outfitRounds(lib,{...dual,options:{...dual.options,slots:[slot]}})
    assert.ok(single.some(gain)&&single.some(rune))
    const attack=single.find(r=>has(r,3035140377)&&r.query.stats[0]?.type==='weight')
    assert.deepEqual(attack.query.stats[0],extra.query.stats[0])
    assert.deepEqual(attack.query.stats[1].filters,[{id:'explicit.stat_3035140377',value:{min:3}}])
    const sky=single.find(r=>r.query.stats.some(g=>g.filters.some(f=>f.id==='rune.stat_731403740')))
    assert.ok(sky&&has(sky,9187492)&&has(sky,387439868))
    assert.equal(single.find(r=>r.name.endsWith('高元素伤与近战等级')).query.filters.trade_filters.filters.price.max,90)
  }
  assert.ok(rounds.some(r=>r.part==='手套'&&has(r,2557965901)&&has(r,707457662)))
  assert.ok(rounds.some(r=>r.part==='戒指'&&r.query.stats[0].filters.some(f=>f.id==='explicit.stat_1050105434')))
  const supply=rounds.find(r=>r.part==='戒指'&&has(r,707457662))
  assert.ok(supply.query.stats.find(g=>g.type==='weight').filters.some(f=>f.id==='explicit.stat_1050105434'))
  assert.ok(rounds.some(r=>r.part==='戒指'&&!has(r,707457662)))
  assert.ok(rounds.some(r=>r.part==='护甲'&&!has(r,3981240776)))
})

test('双持检查同组限一增幅器，兼容客户端与市集，重复苍空不能作为副手升级',()=>{
  const lib=build(),plan=lib.plans[0]
  const sky='获得等同于5%伤害的额外所有元素伤害'
  const elemental='攻击技能的元素伤害提高 40%'
  const main=offer('双手剑','原主',1,[],[sky+' (rune)',elemental+' (rune)'])
  const other=offer('双手剑','原副',1,[])
  const bad=offer('双手剑','重复',1,['{ 符文 }',sky.replace('5%', ' 5% '),elemental,'{ 后缀 }','所有近战技能等级 +5'])
  const fixed=offer('双手剑','换孔',1,['{ 符文 }',elemental,elemental])
  lib.items=[main.item,other.item,bad.item]
  plan.gear={主手:0,副手:2}
  plan.weapon2={主手:1,副手:2}
  const p=character(lib)
  assert.match(p.failures[0].message,/萨奇沃的苍空符文/)
  assert.deepEqual(p.activeGear,{主手:0})
  assert.equal(p.alternate().failures.length,0)
  assert.equal(p.alternate().activeGear.副手,2)
  plan.gear.副手=1
  plan.weapon2={}
  const result=run(lib,[bad,fixed],{slots:['副手']})
  assert.deepEqual(result.rows.map(r=>r.purchases[0].listing.item.name),['换孔'])
  for(const mod of [sky,'+150 命中值']){
    const mods=mod===sky?[mod]:['{ 符文 }',mod]
    lib.items=[main.item,offer('双手剑','非冲突',1,mods).item]
    if(mod!==sky)lib.items[0]=offer('双手剑','命中',1,mods).item
    assert.equal(character(lib).failures.length,0)
  }
})

test('单换武器按原搭档逐件复核，面板靠后的高收益剑不会被截去',()=>{
  const lib=build(),plan=lib.plans[0]
  lib.items=[sword('原主',1).item,offer('双手剑','原副',1,['物理伤害的 8% 转化为生命偷取']).item]
  plan.gear={主手:0,副手:1}
  plan.skills.groups=[{id:'EvisceratePlayer',level:1,quality:0,count:1,enabled:true,supports:[]}]
  const common=Array.from({length:120},(_,i)=>offer('双手剑','普通剑'+i,2,['+1 生命上限']))
  const special=offer('双手剑','额外伤害',10,['获得等同于32%伤害的额外闪电伤害'])
  const result=run(lib,[...common,special],{slots:['主手'],lockAttributes:true})
  assert.equal(result.checked,121)
  assert.equal(result.rows[0].purchases[0].listing.item.name,'额外伤害')
  assert.deepEqual(result.rows[0].weaponLifeLeech,{主手:0,副手:8})
  assert.equal(result.rows[0].cost,10)
})

test('双剑大样本保留单手试算高收益，按两把实际组合核算，生命偷取仅在对应手显示',()=>{
  const lib=build(),plan=lib.plans[0]
  lib.items=[sword('原剑甲',1).item,sword('原剑乙',1).item,ring.item]
  plan.gear={主手:0,副手:1,左戒:2}
  plan.skills.groups=[{id:'EvisceratePlayer',level:1,quality:0,count:1,enabled:true,supports:[]}]
  const common=Array.from({length:221},(_,i)=>offer('双手剑','普通剑'+i,2,['+10 生命上限']))
  const critical=(name,crit,mods=[])=>{
    const listing=offer('双手剑',name,10,mods)
    return {...listing,item:parseItem(listing.item.raw.replace('暴击率: 5%', '暴击率: '+crit+'%'))}
  }
  const special=[critical('甲',60),critical('乙',55),critical('丙',40),critical('吸血',25,['物理伤害的 7.5% 转化为生命偷取'])]
  const config={lockAttributes:true,weaponBudget:20}
  const result=run(lib,[...common,...special],config)
  assert.equal(result.allPairs,false)
  assert.ok(result.checked<500)
  const best=run(lib,special,config).rows[0]
  assert.ok(best.dps>0)
  assert.equal(result.rows[0].dps,best.dps)
  assert.equal(result.rows[0].cost,20)
  const [top,second]=outfitChoices(result.rows,2)
  assert.deepEqual(top.weaponLifeLeech,{主手:0,副手:0})
  assert.deepEqual(second.weaponLifeLeech,{主手:0,副手:0})
  const leech=result.rows.find(r=>r.purchases.some(p=>p.listing.item.name==='吸血'))
  const slot=leech.purchases.find(p=>p.listing.item.name==='吸血').slot
  assert.equal(leech.weaponLifeLeech[slot],7.5)
  assert.equal(leech.weaponLifeLeech[slot==='主手'?'副手':'主手'],0)
  assert.ok(leech.dps<top.dps)
  assert.deepEqual(plan.gear,{主手:0,副手:1,左戒:2})
})

test('剔骨多抗缺口补搜固有全抗和魔力偷取，代表方案同时保留高分、续航和低价',()=>{
  const lib=build()
  lib.plans[0].gear.腰带=lib.items.push(offer('腰带','敏捷腰带',1,['+60 敏捷']).item)-1
  lib.plans[0].skills.groups=[{id:'EvisceratePlayer',level:17,quality:0,count:1,enabled:true,supports:[]}]
  const search={league:'永久',status:'securable',deep:true,options:{...opts,slots:['右戒'],equivalent:true,
    minimum:{火焰:25,冰霜:61,闪电:8,混沌:31}}}
  const hasProbe=r=>r.query.stats.some(g=>g.type==='and'&&['implicit.stat_2901986750','explicit.stat_2923486259',
    'explicit.stat_707457662'].every(id=>g.filters.some(f=>f.id===id)))
  const probe=outfitRounds(lib,search).find(hasProbe)
  assert.ok(probe)
  assert.equal(probe.query.filters.trade_filters.filters.price.option,undefined)
  assert.equal(outfitRounds(lib,{...search,deep:false}).some(hasProbe),false)
  const offers=[offer('戒指','偷取',40,['物理攻击伤害的 6.81% 转化为魔力偷取']),
    ...[1,80,90,100].map(n=>offer('戒指','生命'+n,n,['+'+n+' 生命上限']))]
  const {rows}=run(lib,offers,{slots:['右戒']})
  const chosen=outfitChoices(rows,3)
  assert.equal(chosen.length,3)
  assert.equal(chosen[0],rows[0])
  assert.ok(chosen.some(r=>r.cost===1))
  assert.ok(chosen.some(r=>r.ringManaLeech===6.81))
  assert.ok(rows.every(r=>!r.manaTrial))
  const plan=lib.plans[0],groups=plan.skills.groups
  plan.gear.主手=lib.items.push(sword('长剑',1).item)-1
  const combo={enabled:true,steps:[makeStep(groups,groups[0])]}
  const start=baseline(lib.items,plan,defaults,undefined,0,1,combo,'cycles',lib)
  const {rows:limited}=optimizeOutfit(start,ratingDefaults,[...offers,
    offer('戒指','回蓝',50,['物理攻击伤害的 6.4% 转化为魔力偷取','+150 魔力上限','魔力再生率提高 68%'])],
    {...opts,slots:['右戒']})
  const leech=limited.filter(r=>r.ringManaLeech)
  assert.equal(leech.length,2)
  assert.ok(leech.every(r=>r.manaTrial?.rounds===30&&r.manaTrial.wait>=0&&r.manaTrial.dps>0))
  const best=leech.sort((a,b)=>b.manaTrial.dps-a.manaTrial.dps)[0]
  assert.ok(outfitChoices(limited,3).includes(best))
  assert.equal(best.cost,50)
  assert.equal(start.c,defaults)
})

test('购买清单可跨组并含珠宝、药剂与咒符，按来源定位真实词条',async()=>{
  const make=(category,title,mod,rarity='魔法')=>({item:parseItem(['物品类别: '+category,'稀有度: '+rarity,title,'--------','物品等级: 79',mod].join('\n')),price:'10 崇高石'})
  const green=make('单手剑','翠绿獠牙\n庇护之剑','{ 基底词缀 }\n被招架额外持续 +2 秒\n{ 显式词缀 }\n攻击速度提高 14%','传奇')
  const jewel=make('珠宝','蛇牙流银\n红玉','{ 前缀 “装甲的” (等阶: 1) }\n护甲提高 17%','稀有')
  const flask=make('生命药剂','紧凑的 苍翠之 终极生命药剂','{ 后缀 “苍翠之” (等阶: 2) }\n每秒获得 0.20 次充能')
  const charm=make('咒符','林荫之 融冰咒符','{ 后缀 “林荫之” (等阶: 1) }\n每秒获得 0.25 次充能')
  const lines=[{slot:'二组主手',listing:green},{slot:'珠宝',listing:jewel},{slot:'生命药剂',listing:flask},{slot:'咒符一',listing:charm}]
  const link=await shoppingLink('永久',lines)
  const data=await readShoppingList(new URL(link).hash.slice(5))
  const [u,j,f,c]=data.lines.map(l=>locateQuery(l.listing))
  assert.equal(u.name,'翠绿獠牙')
  assert.equal(u.filters.type_filters.filters.rarity.option,'unique')
  assert.ok(u.stats[0].filters.some(v=>v.id==='implicit.stat_2427429583'))
  assert.equal(j.stats[0].filters[0].id,'explicit.stat_2866361420')
  assert.equal(f.type,'终极生命药剂')
  assert.equal(f.stats[0].filters[0].value.min,.2)
  assert.equal(c.type,'融冰咒符')
  const duplicate=await shoppingLink('永久',[...lines,lines[0]])
  await assert.rejects(()=>readShoppingList(new URL(duplicate).hash.slice(5)),/无效/)
})

test('D 与 E 按输入汇率合并，未知价格、不同通货和同一枚戒指不能补两个位置',()=>{
  assert.equal(exalted('1/2 神圣石',380),190)
  assert.equal(exalted('3 × 崇高石',390),3)
  assert.equal(exalted('1 混沌石',380),Infinity)
  assert.equal(exalted('',380),Infinity)
  const slots=['左戒','右戒'],a={...ring,price:'1 神圣石'},b=offer('戒指','另一枚',20,['+1 力量'])
  assert.equal(run(build(),[a,a],{slots,budget:760}).rows.length,0)
  assert.equal(run(build(),[a,b],{slots,budget:399}).rows.length,0)
  assert.equal(run(build(),[a,b],{slots,budget:400}).rows[0].cost,400)
})

test('等价物按手动汇率复核各轮、单件、武器和整套预算，定位保留混沌石原价',async()=>{
  const options={...opts,rate:420,chaosRate:23,equivalent:true,weaponType:'双手剑',budget:650}
  const a={...sword('双手甲',1),price:'1 神圣石'},b={...sword('双手乙',1),price:'10 混沌石'}
  const lib=build(),search={league:'永久',deep:true,status:'securable',options}
  const rounds=outfitRounds(lib,search)
  assert.ok(rounds.every(r=>!Object.hasOwn(r.query.filters.trade_filters.filters.price,'option')))
  assert.ok(rounds.some(r=>r.query.stats.some(g=>g.type==='and'&&g.filters.some(f=>f.id==='explicit.stat_3035140377'))))
  const middle=rounds.find(r=>r.query.filters.trade_filters.filters.price.max===325)
  const result=await collectOutfit(search,[middle],new AbortController().signal,()=>{},async()=>({
    requested:3,total:3,items:[a,b,{...a,price:'1 富豪石'}].map(v=>({raw:v.item.raw,price:v.price}))
  }))
  assert.deepEqual(result.items.map(x=>x.price),['10 混沌石'])
  assert.equal(exalted('1/2 混沌石',420,23),11.5)
  assert.equal(run(lib,[a,b],options).rows[0].cost,650)
  for(const change of [{budget:649},{weaponBudget:649},{perItem:419},{chaosRate:undefined}]){
    assert.equal(run(lib,[a,b],{...options,...change}).rows.length,0)
  }
  assert.throws(()=>outfitRounds(lib,{...search,options:{...options,chaosRate:0}}),/汇率/)
  const link=await shoppingLink('永久',[{slot:'主手',listing:b}])
  const {lines}=await readShoppingList(new URL(link).hash.slice(5))
  assert.deepEqual(locateQuery(lines[0].listing).filters.trade_filters.filters.price,{option:'chaos',max:10})
  const preview=await trade.run(trade.inputSchema.parse({file:'Pob/examples/双持测试.json',action:'preview',searchMode:'outfit',
    slots:['左戒','右戒'],price:1000,rate:420,chaosRate:23,equivalent:true,scope:'quick'}))
  assert.equal(preview.options.chaosRate,23)
  assert.deepEqual(preview.rounds[0].query.filters.trade_filters.filters.price,{max:500})
})

test('手动汇率预览不联网，市集按类别共用双戒样本，限流后仅保留已读结果',async t=>{
  const calls=t.mock.method(globalThis,'fetch',()=>{throw Error('unexpected')})
  const preview=await trade.run(trade.inputSchema.parse({file:'Pob/examples/双持测试.json',action:'preview',searchMode:'outfit',
    slots:['左戒','右戒'],price:2,currency:'神圣石',rate:380,chaosRate:null,scope:'quick'}))
  assert.equal(calls.mock.callCount(),0)
  assert.equal(preview.options.budget,760)
  assert.equal(preview.rounds.length,1)
  const lib=build(),search={league:'永久',deep:true,status:'securable',options:{...opts,slots:['腰带','左戒']}}
  const rounds=outfitRounds(lib,search)
  const result=await collectOutfit(search,rounds,new AbortController().signal,()=>{},async body=>{
    if(body.action==='next')throw Error('限流')
    return {requested:1,total:100,items:[{raw:belt.item.raw,price:belt.price}],cursor:'more'}
  })
  assert.equal(result.items.length,1)
  assert.match(result.partial,/限流/)
})

test('购买链接只传原文和标价，重新定位遇到同名不同词条、改价不提供传送',async()=>{
  const listing={...ring,travelId:'hidden-reference',queryId:'irrelevant'}
  const link=await shoppingLink('永久',[{slot:'左戒',listing}])
  const data=await readShoppingList(new URL(link).hash.slice(5))
  assert.equal(data.lines[0].listing.travelId,undefined)
  assert.equal(data.lines[0].listing.queryId,undefined)
  const signal=new AbortController().signal
  const exact={price:ring.price,raw:ring.item.raw,travelId:'ok'}
  const wrong={items:[{...exact,price:'11 崇高石'},{...exact,raw:exact.raw.replace('+50','+49')}]}
  assert.equal(await locateListing(data.league,ring,signal,async()=>wrong),undefined)
  const found=await locateListing(data.league,ring,signal,async body=>body.action==='search'?{...wrong,cursor:'again'}:{items:[exact]})
  assert.equal(found.travelId,'ok')
})

test('独立购买页仅在用户定位后查询，传送还需要再次点击，页面不会同步角色',async t=>{
  const url=await shoppingLink('永久',[{slot:'左戒',listing:ring}])
  const {window:w}=new JSDOM(readFileSync('装备解析器.html','utf8'),{url,runScripts:'outside-only'})
  t.after(()=>w.close())
  Object.assign(w,{Blob,TextDecoder,Response,CompressionStream,DecompressionStream})
  const calls=[]
  w.fetch=async(url,options)=>{
    assert.equal(url,'/api/trade')
    const body=JSON.parse(options.body)
    calls.push(body.action)
    if(body.action==='status')return Response.json({connected:true,verified:true})
    if(body.action==='travel')return Response.json({sent:true})
    return Response.json({requested:1,total:1,travelSupported:true,items:[{price:ring.price,raw:ring.item.raw,travelId:'local'}]})
  }
  const button=name=>[...w.document.querySelectorAll('button')].find(b=>b.textContent===name)
  async function wait(ok){
    for(let i=0;i<150;i++){if(ok())return;await new Promise(r=>setTimeout(r,20))}
    assert.fail(w.document.querySelector('main')?.textContent)
  }
  w.eval(w.document.querySelector('script').textContent)
  await wait(()=>button('重新定位'))
  assert.deepEqual(calls,['status'])
  button('重新定位').click()
  await wait(()=>button('前往藏身处'))
  assert.deepEqual(calls,['status','search'])
  button('前往藏身处').click()
  await wait(()=>calls.includes('travel'))
  assert.deepEqual(calls,['status','search','travel'])
})

test('整单按顺序核对，改价不提供入口，重查时清除旧入口，不自动传送',async t=>{
  const url=await shoppingLink('永久',[{slot:'左戒',listing:ring},{slot:'腰带',listing:belt}])
  const {window:w}=new JSDOM(readFileSync('装备解析器.html','utf8'),{url,runScripts:'outside-only'})
  t.after(()=>w.close())
  Object.assign(w,{Blob,TextDecoder,Response,CompressionStream,DecompressionStream})
  let active=0,concurrent=0,i=0
  const calls=[]
  w.fetch=async(_,options)=>{
    const {action}=JSON.parse(options.body)
    calls.push(action)
    if(action==='status')return Response.json({connected:true,verified:true})
    concurrent=Math.max(concurrent,++active)
    await new Promise(r=>setTimeout(r,10))
    active--
    const l=i++%2?belt:ring
    return Response.json({requested:1,total:1,travelSupported:true,items:[
      {raw:l.item.raw,price:i===3?'99 崇高石':l.price,travelId:'token'+i}]})
  }
  const buttons=name=>[...w.document.querySelectorAll('button')].filter(b=>b.textContent===name)
  async function wait(ok){
    for(let i=0;i<150;i++){if(ok())return;await new Promise(r=>setTimeout(r,20))}
    assert.fail(w.document.querySelector('main')?.textContent)
  }
  w.eval(w.document.querySelector('script').textContent)
  await wait(()=>buttons('复核整单').length&&calls.length)
  assert.deepEqual(calls,['status'])
  buttons('复核整单')[0].click()
  await wait(()=>w.document.body.textContent.includes('全部 2 件均有入口'))
  assert.equal(buttons('前往藏身处').length,2)
  buttons('复核整单')[0].click()
  await wait(()=>w.document.body.textContent.includes('尚未确认入口的部位有 左戒，'))
  assert.equal(buttons('前往藏身处').length,1)
  assert.equal(concurrent,1)
  assert.deepEqual(calls,['status','search','search','search','search'])
  const mark=w.document.querySelector('input[aria-label="腰带已购"]')
  mark.click()
  await wait(()=>buttons('复核待购').length)
  assert.equal(buttons('前往藏身处').length,0)
  assert.match(w.document.body.textContent,/待付合计\s+10 崇高石/)
  buttons('复核待购')[0].click()
  await wait(()=>w.document.body.textContent.includes('全部 1 件均有入口'))
  assert.deepEqual(calls,['status','search','search','search','search','search'])
  mark.click()
  await wait(()=>buttons('复核整单').length)
  assert.equal(buttons('前往藏身处').length,1)
  assert.match(w.document.body.textContent,/待付合计\s+30 崇高石/)
})
