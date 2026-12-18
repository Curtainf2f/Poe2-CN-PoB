import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {JSDOM} from 'jsdom'
import regular from '../data/references.json' with {type:'json'}
import {parseStat,special} from '../src/affixes.ts'
import {parseItem} from '../src/parser.ts'
import {elementalSocket} from '../src/runes.ts'
import {character,round,movementSpeed,displayMovement} from '../src/character.ts'
import {comboHits} from '../src/comboHits.ts'
import {skillRotation} from '../src/skillRotation.ts'
import {battle} from '../src/battle.ts'
import {defaults,ids,flagStats,supplies,warcry} from '../src/battleRules.ts'
import {skills,link,emptyLoadout} from '../src/gems.ts'
import {mechanics,partsOf} from '../src/mechanics.ts'
import {previewHit} from '../src/damage.ts'
import {decode,encode,storageKey} from '../src/plans.ts'
import {emptyRoute} from '../src/passives.ts'
import {fresh,searchEntries} from '../src/reference.ts'
import {copyDraft,preview} from '../src/craft.ts'
import {weaponTypes} from '../src/equipment.ts'

const item=(type,lines)=>parseItem('物品类别: '+type+'\n稀有度: 普通\n样本\n--------\n'+lines.join('\n'))
function example(){
  const main=item('单手剑',['物理伤害: 11-16 (augmented)','元素伤害: 4-9, 1-17','暴击率: 5.65%','每秒攻击次数: 1.59',
    '需求：等级 6，力量 8，敏捷 9','{ 显式词缀 }','附加 1 - 17 闪电伤害','附加 2 - 4 物理伤害','附加 4 - 9 火焰伤害',
    '攻击速度提高 6%','造成的晕眩积蓄值提高 21%','暴击率提高 13%'])
  const off=item('单手剑',['物理伤害: 10-17','火焰伤害: 13-29','暴击率: 5.55%','每秒攻击次数: 1.45','{ 显式词缀 }',
    '附加 13 - 29 火焰伤害','暴击率提高 11%','{ 基底词缀 }','被招架减益额外持续 +1 秒'])
  const gloves=item('手套',['护甲: 24','能量护盾: 12','{ 显式词缀 }','+11 护甲','+6 能量护盾上限',
    '攻击附加 1 - 10 基础闪电伤害','物品稀有度提高 6%','所有近战技能等级 +1','暴击率提高 12%'])
  const ring=item('戒指',['{ 显式词缀 }','攻击附加 1 - 3 物理伤害'])
  const route={...emptyRoute(),ids:[2455,4377,8092,11916,13081,28370,41210,43578,44605,45488,
    47893,48588,49657,50273,50609,57774,59028,59915,63526],choices:{28370:1,49657:1,63526:1}}
  const g={...link(skills.get('ChargedSlashPlayer')),level:5,supports:['SupportAddedLightningDamagePlayer','SupportElementalArmamentPlayer']}
  const plan={name:'双持样本',route,skills:{...emptyLoadout(),level:16,groups:[g]},gear:{主手:0,副手:1,手套:2,左戒:3}}
  return {items:[main,off,gloves,ring],active:0,plans:[plan]}
}

test('常规词缀和特殊词条逐行识别数据库原文、上下限和高级词缀格式',()=>{
  const records=regular.mods.flatMap(m=>m.tables.flatMap(t=>t.rows))
  assert.equal(special.length,5742)
  for(const {text} of [...records,...special])for(const line of text.split('\n')){
    if(!line.trim())continue
    for(const replacement of ['$1','$2','$1 ($1-$2)']){
      const sample=line.replace(/\(([+-]?[\d.]+)[-–—]([+-]?[\d.]+)\)/g,replacement)
      const parsed=parseStat(sample)
      assert.ok(parsed.statId,sample)
      assert.equal(parsed.raw,sample)
    }
    assert.ok(parseStat(line).statId,line)
  }
  assert.equal(parseStat('若你刚刚丢失 3 根羽毛，攻击速度提高 10%').statId,null)
  const stat=parseStat('攻击附加 1（1—2）–10（8—11）基础闪电伤害')
  assert.deepEqual(stat.high,{value:10,min:8,max:11})
  assert.equal(stat.statId,'attack_lightning_damage')
  assert.deepEqual(parseStat('若你在过去 4 秒内造成过近战击中，投射物伤害提高 26%').values.map(v=>v.value),[4,26])
  assert.equal(parseStat('当你受到击中火焰伤害时使用').unit,'text')
  assert.equal(parseStat('具有 1 个咒符栏').value,1)
})
test('两份测试样本全识别，药剂、咒符、局部属性不会重复加到常驻面板',()=>{
  for(const path of ['examples/手套对比示例.json','examples/双持测试.json']){
    const lib=decode(readFileSync(path,'utf8'))
    for(const i of lib.items){
      assert.deepEqual(i.unmatched,[])
      for(const m of i.mods)for(const s of m.stats)assert.ok(s.statId,s.raw)
    }
    assert.deepEqual(decode(encode(lib)),lib)
  }
  const lib=example()
  lib.items.push(item('咒符',['持续 4 秒','目前有 40 充能次数','{ utilityMods }','火焰抗性 +25%']))
  lib.plans[0].gear.咒符一=4
  const p=character(lib)
  assert.equal(p.equipment.totals.fire_resistance,0)
  assert.equal(p.equipment.totals.energy_shield,12)
  assert.equal(p.equipment.totals.armour,24)
  assert.equal(lib.items[4].flask.seconds,4)
  assert.equal(p.skillStats.get('暴击率%'),12)
  assert.equal(p.skillStats.get('攻击速度%'),6)
})
test('额外面板在做装副本中保留，同值双元素不凭顺序推断',()=>{
  const source=parseItem('物品类别: 单手剑\n稀有度: 普通\n短剑\n--------\n物理伤害: 6-9\n品质: +9%\n需求: 力量 8\n元素伤害: 1-8, 1-8\n暴击率: 5%\n每秒攻击次数: 1.55\n--------\n{ 显式词缀 }\n附加 1-8 火焰伤害\n附加 1-8 冰霜伤害')
  assert.equal(source.unknownElements.length,2)
  const copy=preview(copyDraft(source))
  assert.deepEqual(copy.properties,source.properties)
  assert.equal(copy.quality,9)
  assert.equal(copy.requirements.力量,8)
  const lib=example()
  lib.items[0]=copy
  const p=character(lib)
  assert.match(previewHit(p.loadout.groups[0],p).reason,/区分/)
})
test('充能挥砍对照国服双持面板，卸副手、换辅助、摘手套会重新计算',()=>{
  const lib=decode(encode(example())),p=character(lib),g=p.loadout.groups[0]
  const h=previewHit(g,p)
  assert.equal(h.average,80.88)
  assert.equal(h.level,6)
  assert.equal(h.increased,116)
  assert.equal(round(h.time),0.54)
  assert.deepEqual(h.hands.map(w=>[w.min,w.max,w.crit,w.criticalBonus]),[[37,115,7.18,100],[44,106,7.05,100]])
  assert.deepEqual(h.hands.map(w=>w.ranges.map(d=>[d.element,d.min,d.max])),[
    [['物理',5,7],['火焰',4,8],['闪电',28,100]],[['物理',4,8],['火焰',12,26],['闪电',28,72]]])
  assert.deepEqual(previewHit({...g,supports:[...g.supports].reverse()},p),h)
  assert.notEqual(previewHit({...g,supports:[]},p).average,h.average)
  assert.equal(previewHit(g,p,1).dualDamage,-20)
  assert.ok(!previewHit(g,p,2).hands[0].ranges.some(d=>d.element==='物理'))
  delete lib.plans[0].gear.副手
  const single=previewHit(g,character(lib))
  assert.equal(single.hands.length,1)
  assert.equal(single.dualDamage,0)
  assert.equal(single.increased,96)
  assert.equal(single.speed,0)
  delete lib.plans[0].gear.手套
  assert.equal(previewHit(g,character(lib)).level,5)
  delete lib.plans[0].gear.主手
  assert.match(previewHit(g,character(lib)).reason,/主手/)
})
function panelExample(){
  const lib=example()
  const necklace=item('项链',['{ 显式词缀 }','+17 敏捷','+54 命中值','物品稀有度提高 10%'])
  lib.plans[0].gear.项链=lib.items.push(necklace)-1
  lib.plans[0].gear.头盔=lib.items.push(item('头盔',['{ 显式词缀 }','物品稀有度提高 18%']))-1
  lib.plans[0].gear.鞋子=lib.items.push(item('鞋子',['{ 显式词缀 }','移动速度提高 15%']))-1
  lib.plans[0].gear.胸甲=lib.items.push(item('护甲',['护甲: 83','需求: 力量 10']))-1
  const groups=lib.plans[0].skills.groups
  groups.push(link(skills.get('ChannelledBloodiedBladePlayer')),{...link(skills.get('EarthrendPlayer')),level:3})
  return lib
}
test('移动速度按胸甲和盾牌的基础惩罚、鞋子与双持天赋重新计算',()=>{
  const lib=panelExample(),plan=lib.plans[0],p=character(lib)
  assert.equal(p.movement.raw,12.1)
  assert.equal(displayMovement(p.rows.find(r=>r.name==='移动速度修正').value),'+12.0%')
  assert.equal(p.skillStats.get('移动速度%'),12)
  assert.equal(movementSpeed({...lib.items[0],base:'覆皮之铠'},undefined,18).chest,5)
  delete plan.gear.胸甲
  assert.equal(character(lib).movement.value,18)
  delete plan.gear.副手
  assert.equal(character(lib).movement.value,15)
  const shield=item('纹章盾',['护甲: 18','能量护盾: 8'])
  const hybrid=item('护甲',['需求: 力量 10，敏捷 10'])
  assert.equal(movementSpeed(hybrid,shield,0).penalty,5.5)
  assert.equal(movementSpeed(hybrid,shield,15,true).value,15)
  assert.equal(movementSpeed(item('胸甲',['闪避值: 55']),item('塔盾',['护甲: 10']),0).penalty,6)
})
test('装备上的减速、负稀有度、免除移速惩罚和限制稀有度应用到最终面板',()=>{
  const lib=panelExample(),gear=lib.plans[0].gear
  gear.右戒=lib.items.push(item('戒指',['{ 显式词缀 }','移动速度降低 10%','物品稀有度降低 15%']))-1
  const before=character(lib)
  assert.equal(before.movement.increased,8)
  assert.equal(previewHit(before.loadout.groups[0],before).rarity,19)
  gear.胸甲=lib.items.push(item('护甲',['闪避值: 123','{ 显式词缀 }','无视护甲所带来的移动速度降低效果','你无法提高物品稀有度']))-1
  const after=character(lib)
  assert.equal(after.movement.chest,3)
  assert.equal(after.movement.value,8)
  assert.equal(previewHit(after.loadout.groups[0],after).rarity,0)
})
test('国服击中与击败分项，晕眩积蓄只作用于对应武器，投射物排除近战倍率',()=>{
  const lib=panelExample(),p=character(lib),g=p.loadout.groups[1]
  const stuns=h=>h.hands.map(w=>w.stun.map(s=>s.modifier))
  const h=previewHit(g,p)
  assert.deepEqual(stuns(h),[[172,82,82],[125,50,50]])
  assert.equal(h.rarity,34)
  assert.equal(previewHit(p.loadout.groups[0],p,2).hands[1].stun[0].modifier,0)
  assert.equal(previewHit({...g,supports:['SupportStunPlayer']},p).hands[1].stun[0].modifier,238)
  Object.assign(lib.plans[0].gear,{主手:1,副手:0})
  delete lib.plans[0].gear.项链
  const swapped=previewHit(g,character(lib))
  assert.equal(swapped.rarity,24)
  assert.deepEqual(stuns(swapped),[[125,50,50],[172,82,82]])
})
test('电击曝露只在触电期增加闪电伤害，感电不触发，战斗面板保持原值',()=>{
  const lib=panelExample(),plan=lib.plans[0],g=plan.skills.groups[1]
  const normal=battle(g,character(lib)).base
  plan.route.ids.push(7275,8875,43090)
  const p=character(lib)
  assert.equal(p.skillStats.get('对触电敌人物理额外闪电%'),25)
  assert.equal(p.skillStats.get('触电积蓄%'),45)
  assert.equal(p.skillStats.get('触电持续时间%'),20)
  const run=(conditions={},skill=g)=>battle(skill,p,{...defaults,...conditions}).base
  assert.ok(normal.shock>0)
  assert.equal(run().total,normal.total)
  const full=run({electrocuted:true})
  assert.equal(full.hit.dps,normal.hit.dps)
  assert.equal(full.byType.get('物理').raw,normal.byType.get('物理').raw)
  assert.ok(full.byType.get('闪电').raw>normal.byType.get('闪电').raw)
  const supported={...g,supports:['SupportElectrocutePlayer']}
  const partial=run({poise:1},supported)
  assert.ok(partial.electrocuted>0&&partial.electrocuted<1)
  assert.ok(partial.total>normal.total&&partial.total<full.total)
  assert.equal(run({poise:1e8},supported).total,normal.total)
  plan.route.ids.push(36364)
  assert.ok(battle(g,character(lib),{...defaults,electrocuted:true}).total>full.total)
})

test('连招触电从下一批击中生效，跨技能共享并在五秒后消失',()=>{
  const lib=panelExample(),plan=lib.plans[0]
  plan.route.ids.push(7275)
  const p=character(lib),c={...defaults,poise:1,evasion:0}
  const [other,g]=plan.skills.groups
  const trigger=skillRotation({...g,supports:['SupportElectrocutePlayer']},p,c,0).streams
  const follow=skillRotation(other,p,c,0).streams
  // Isolate the hit deltas from the longer shock and ignite timers.
  for(const stream of [...trigger,...follow]){
    stream.hit.noShock=true
    stream.hit.canIgnite=false
  }
  const damage=[]
  const hits=comboHits(p,c,(i,n)=>damage[i]=(damage[i]??0)+n)
  hits.strike(0,follow,p)
  hits.strike(1,trigger,p)
  assert.ok(hits.has('触电'))
  hits.advance(1)
  hits.strike(2,follow,p)
  hits.advance(5)
  assert.ok(!hits.has('触电'))
  hits.strike(3,follow,p)
  assert.ok(damage[2]>damage[0])
  assert.equal(damage[3],damage[0])
})

function rotationExample(){
  const lib=panelExample(),l=lib.plans[0].skills
  l.spirit=30
  l.groups.push({...link(skills.get(ids.cry)),level:3},{...link(skills.get(ids.sand)),level:2,supports:['SupportBrutalityPlayer']},
    {...link(skills.get(ids.banner)),level:4})
  const p=character(lib)
  const run=(index,c={},g=l.groups[index])=>battle(g,p,{...defaults,...c})
  return {p,l,run,lib}
}
test('浸血之刃完整循环按两次挥砍和额外主手，招架与狂怒球只触发一次爆炸来源',()=>{
  const {run,l}=rotationExample(),a=run(1).base
  assert.equal(a.hit.dps,49.18)
  assert.equal(a.landed,2.46)
  assert.ok(a.stun>0&&a.ignite>0&&a.shock>0)
  assert.equal(a.bleed,0)
  const b=run(1,{parry:true,frenzy:true,hold:true}).base
  assert.equal(b.breakdown.get('爆炸').hits,0.82)
  assert.ok(b.bleed>0&&b.details.some(d=>d.value==='血'))
  const q=run(1,{parry:true,frenzy:true,moving:true},{...l.groups[1],quality:20}).base
  assert.equal(round(q.bleed/b.bleed),2.4)
  assert.ok(run(1,{recent:true}).total>a.total)
  assert.ok(run(1,{armour:10000,fire:75,lightning:75,evasion:5000,distance:9}).total<a.total)
  assert.equal(run(1,{evasion:5000,distance:9}).base.accuracy,0.05)
  assert.equal(run(1).base.hit.average,59.98)
})
test('裂地斩、充能挥砍与沙盘的数量、持续时间和重叠由条件限制',()=>{
  const {run,l}=rotationExample()
  const earth=run(2,{stance:1,blades:3,overlap:2,charged:2}).base
  assert.equal(earth.breakdown.get('喷发').hits,3.54)
  assert.equal(earth.breakdown.get('充能之刃').hits,1.25)
  assert.equal(earth.packHits,earth.landed)
  assert.equal(earth.packDirect,earth.direct)
  const pair=run(2,{stance:1,blades:7,overlap:1,targets:2}).base
  assert.equal(pair.packHits,pair.landed*2)
  assert.equal(run(2).base.breakdown.has('充能之刃'),false)
  const slash=run(0,{stance:1,projectiles:2,targets:6}).base
  assert.equal(slash.breakdown.get('投射物').hits,1.92)
  assert.equal(slash.shock,0)
  assert.ok(run(0,{stance:1,targets:6},{...l.groups[0],quality:20}).base.packHits>slash.packHits)
  const sand=run(4,{frenzy:true,disks:2,contact:100,primed:true,hold:true}).base
  assert.equal(round(sand.breakdown.get('沙盘').hits/sand.use.rate),18)
  assert.equal(sand.blind,1)
  assert.ok(sand.details.some(d=>d.value==='沙'))
  assert.equal(run(4).base.breakdown.has('沙盘'),false)
})
test('战旗覆盖、技能消耗、威吓跳过冷却与震波覆盖按战斗条件计算',()=>{
  const {run,p,l}=rotationExample()
  const flag=flagStats(l.groups[5],p,{...defaults,grade:0,seconds:30,power:10},1)
  assert.deepEqual([flag.damage,flag.speed,flag.accuracy,flag.first,flag.uses],[25,25,50,10,2])
  assert.equal(flag.coverage,2/3)
  assert.equal(flagStats(l.groups[5],p,{...defaults,grade:3,power:10},1).gain,5)
  const full=run(1,{banner:2})
  assert.ok(full.total>full.base.total)
  assert.equal(full.boosted.hit.hands[0].accuracy.rating,734)
  assert.equal(full.boosted.hit.rate,1.02)
  assert.equal(run(1,{banner:1,glory:100}).active,1)
  assert.equal(run(1,{seconds:300,manaLimited:true}).base.use.rate<0.82,true)
  const cry=warcry(l.groups[3],p,{...defaults,targets:8,power:20})
  assert.deepEqual([cry.empowered,cry.maxHits,cry.use.rate],[5,5,0.125])
  assert.ok(run(3,{skipCooldown:true}).total>run(3).total)
  assert.ok(run(2,{simple:false,intimidate:true}).base.breakdown.has('震波'))
})
test('按成品药剂与充能循环计算，触发咒符不写回角色常驻抗性',()=>{
  const {lib}=rotationExample(),plan=lib.plans[0]
  const put=(slot,type,lines)=>plan.gear[slot]=lib.items.push(item(type,lines))-1
  put('腰带','腰带',['{ 显式词缀 }','药剂的生命回复提高 33%','获得的药剂充能提高 9%'])
  put('生命药剂','生命药剂',['5 秒内回复 131 生命','每次使用会从 65 充能次数中消耗 10 次','目前有 65 充能次数','{ 显式词缀 }','回复量提高 45%','击败敌人时有 21% 的几率获得一个能量球'])
  put('魔力药剂','魔力药剂',['2.50 秒内回复 140 魔力','每次使用会从 70 充能次数中消耗 10 次','目前有 70 充能次数','{ 显式词缀 }','每秒获得 0.15 次充能','回复量提高 43%'])
  put('咒符一','咒符',['持续 4 秒','每次使用会从 40 充能次数中消耗 20 次','目前有 40 充能次数','{ 基底词缀 }','当你受到击中火焰伤害时使用','{ utilityMods }','火焰抗性 +25%'])
  const p=character(lib),s=supplies(p,{...defaults,grade:0,kills:4,flasks:true,fireInterval:1})
  assert.deepEqual(s.rows.map(x=>x.uses),[3,4,2])
  assert.equal(round(s.rows[0].recovery),174.23)
  assert.equal(round(s.rows[0].seconds),3.57)
  assert.equal(s.mana,56)
  assert.equal(s.rows[2].uptime,8)
  assert.equal(s.rows[2].resistance,25)
  assert.equal(s.rows[0].onKill,0.21)
  assert.equal(p.equipment.totals.fire_resistance,0)
  assert.equal(supplies(p,defaults).rows[2].uptime,0)
})
test('国服 9 级沙暴斩：打击先加 0.25 秒，恩吉尔的和谐保留暴击率但取消暴击伤害加成',()=>{
  const main=item('单手剑',['物理伤害: 22-33','闪电伤害: 1-10','暴击率: 10%','每秒攻击次数: 1.71'])
  const off=item('单手剑',['物理伤害: 18-31','火焰伤害: 13-29','暴击率: 5.55%','每秒攻击次数: 1.45'])
  const ring=item('戒指',['{ 显式词缀 }','攻击附加 3 - 9 物理伤害','攻击附加 19 - 34 火焰伤害','攻击附加 1 - 20 闪电伤害'])
  const amulet=parseItem(['物品类别: 项链','稀有度: 传奇','恩吉尔的和谐','碧蓝项链','--------',
    '{ 传奇属性 — 暴击 }','暴击率提高 107 (100-200)%','{ 传奇属性 — 伤害, 暴击 }','你没有暴击伤害加成 — 数值不可调整'].join('\n'))
  const sand={...link(skills.get(ids.sand)),level:9,supports:['SupportRapidAttacksPlayer','SupportRagePlayer']}
  const plan={name:'双剑',gear:{主手:0,副手:1,左戒:2,项链:3},skills:{...emptyLoadout(),level:36,groups:[sand]}}
  const lib={items:[main,off,ring,amulet],plans:[plan],active:0}
  const p=character(lib)
  for(const [key,value] of Object.entries({'攻击伤害%':135,'近战伤害%':80,'火焰伤害%':32,'攻击暴击率%':15,'攻击速度%':17,'额外暴击伤害加成%':40}))
    p.skillStats.set(key,value)
  const h=previewHit(sand,p)
  assert.deepEqual([h.addedTime,h.time,h.average],[0.25,0.67,192.25])
  assert.deepEqual(h.hands.map(w=>[w.min,w.max,w.crit,w.criticalBonus]),[[107,245,22.2,0],[128,289,12.32,0]])
  const disks=previewHit(sand,p,1)
  assert.deepEqual([disks.addedTime,disks.time],[0,null])
  assert.equal(parseStat('你没有暴击伤害加成').statId,amulet.mods.at(-1).stats[0].statId)
  delete plan.gear.项链
  assert.equal(previewHit(sand,character(lib)).hands[0].criticalBonus,100)
})
test('浸血之刃打击面板与国服 16 级双持逐项一致，独立爆炸没有攻击频率',()=>{
  const lib=panelExample(),p=character(lib),g=p.loadout.groups[1]
  const h=previewHit(g,p)
  assert.deepEqual([h.level,h.time,h.rate,h.dps,h.average],[2,1.22,0.82,49.18,59.98])
  assert.deepEqual(h.hands.map(w=>[w.min,w.max,w.crit,w.criticalBonus,w.average]),[[26,78,7.18,100,55.73],[36,84,7.05,100,64.23]])
  assert.deepEqual(h.hands.map(w=>w.ranges.map(d=>[d.element,d.min,d.max])),[
    [['物理',17,27],['火焰',6,13],['闪电',3,38]],[['物理',16,29],['火焰',19,41],['闪电',1,14]]])
  for(const w of h.hands)assert.deepEqual(w.accuracy,{rating:518,chances:[{distance:0,chance:100},{distance:2.3,chance:100}]})
  assert.deepEqual(h.hands.map(w=>w.ignite),[{low:1,high:2,min:1.2,max:2.6},{low:2,high:5,min:3.8,max:8.2}])
  const explosion=previewHit(g,p,1)
  assert.deepEqual([explosion.addedTime,explosion.time,explosion.rate,explosion.dps],[0,null,null,null])
  assert.notEqual(explosion.average,h.average)
  const fast=previewHit({...g,supports:['SupportRapidAttacksPlayer']},p)
  assert.equal(fast.rate,round(1.21*0.9/((1/1.59+1/1.45)/2+0.5)))
  assert.equal(fast.average,h.average)
  assert.ok(fast.dps>h.dps)
  assert.ok(previewHit({...g,supports:['SupportElementalFocusPlayer']},p).hands.every(w=>!w.ignite))
  delete lib.plans[0].gear.副手
  const single=previewHit(g,character(lib))
  assert.equal(single.rate,round(0.9/(1/1.59+0.5)))
  assert.equal(single.hands.length,1)
})
test('裂地斩的裂缝与国服实机一致，喷发、充能不分配独立秒伤',()=>{
  const p=character(panelExample()),g=p.loadout.groups[2]
  const h=previewHit(g,p)
  assert.deepEqual([h.level,h.time,h.rate,h.dps,h.average],[4,0.56,1.77,63.99,36.15])
  assert.deepEqual(h.hands.map(w=>[w.min,w.max,w.crit]),[[15,47,7.18],[22,51,7.05]])
  assert.deepEqual(h.hands.map(w=>w.ranges.map(d=>[d.min,d.max])),[
    [[10,16],[3,8],[2,23]],[[10,17],[11,25],[1,9]]])
  for(const index of [1,2])assert.equal(previewHit(g,p,index).dps,null)
  const charged=previewHit(p.loadout.groups[0],p)
  assert.deepEqual([charged.average,charged.time,charged.dps],[80.88,0.54,null])
})
function uniqueExample(){
  const lib=panelExample()
  lib.items[0]=parseItem(`物品类别: 单手剑
稀有度: 传奇
赤红短刃
短剑
--------
物理伤害: 22-33 (augmented)
闪电伤害: 1-10 (lightning)
暴击率: 10.00% (augmented)
每秒攻击次数: 1.71 (augmented)
--------
插槽: S
--------
物品等级: 8
--------
附加 1 - 10 闪电伤害 (rune)
--------
{ 传奇属性 — 伤害, 物理, 攻击 }
附加 16 (13-16) - 24 (21-24) 物理伤害
{ 传奇属性 — 攻击, 暴击 }
暴击几率 +5%
{ 传奇属性 — 攻击, 速度 }
攻击速度提高 10%
{ 传奇属性 }
若你在过去 20 秒内曾达到低血，则仍被视为处于低血
{ 传奇属性 — 伤害 }
伤害在低血时提高 100%
--------
“第一行
第二行”
— 署名`)
  return decode(encode(lib))
}
test('赤红短刃的符文和传奇局部词缀只计一次，双持对照国服面板',()=>{
  const lib=uniqueExample(),sword=lib.items[0],p=character(lib)
  assert.deepEqual(sword.unmatched,[])
  assert.equal(sword.flavour.length,3)
  assert.deepEqual(sword.mods.map(m=>m.type),['rune',...Array(5).fill('unique')])
  assert.equal(p.excluded.filter(e=>e.slot==='主手'&&e.code==='condition').length,0)
  assert.equal(p.skillStats.get('视为低血持续秒数'),20)
  assert.ok(p.conditional.some(e=>e.slot==='主手'&&e.key==='lowLife'&&e.value===100))
  const normal=battle(p.loadout.groups[0],p)
  const low=battle(p.loadout.groups[0],p,{...defaults,lowLife:true})
  assert.equal(low.base.hit.increased,normal.base.hit.increased+100)
  assert.ok(low.total>normal.total)
  const h=previewHit(p.loadout.groups[2],p),charged=previewHit(p.loadout.groups[0],p)
  assert.deepEqual([h.time,h.rate,h.average,h.dps],[0.55,1.83,39.26,71.85])
  assert.deepEqual(h.hands.map(w=>[w.min,w.max,w.crit]),[[22,48,12.7],[22,51,7.05]])
  assert.deepEqual([charged.time,charged.average,charged.dps],[0.52,90.86,null])
  assert.deepEqual(charged.hands.map(w=>[w.min,w.max]),[[55,125],[44,106]])
  const socket=elementalSocket(sword)
  assert.equal(socket.replace('').damage.闪电,undefined)
  assert.equal(socket.replace('附加 2 - 5 火焰伤害').damage.火焰.max,5)
  assert.equal(socket.replace('攻击速度提高 10%'),undefined)
  assert.equal(sword.damage.闪电.max,10)
  const mixed=item('单手剑',['元素伤害: 1-10 (lightning), 1-10 (fire)','{ runeMods }','附加 1 - 10 闪电伤害'])
  assert.deepEqual(mixed.unknownElements,[])
  assert.equal(mixed.damage.火焰.max,10)
  assert.equal(mixed.mods[0].type,'rune')
})
test('离线传奇装备框和符文试算',async t=>{
  const {window:w}=new JSDOM(readFileSync('装备解析器.html','utf8'),{url:'https://test.local',runScripts:'outside-only'})
  t.after(()=>w.close())
  const d=w.document,wait=()=>new Promise(r=>setTimeout(r,120))
  w.localStorage.setItem(storageKey,encode(uniqueExample()))
  w.eval(d.querySelector('script').textContent)
  await wait()
  for(const selector of ['.row.unique','.slots .unique','article.unique','.mod b.rune'])assert.ok(d.querySelector(selector),selector)
  d.querySelector('.runeTrial summary').click()
  await wait()
  assert.match(d.querySelector('.runeTrial').textContent,/71.85 →/)
  const before=w.localStorage.getItem(storageKey)
  const select=d.querySelector('[aria-label=选择试算符文]')
  assert.equal(select.options.length,13)
  select.value='附加 1 - 10 闪电伤害'
  select.dispatchEvent(new w.Event('change',{bubbles:true}))
  await wait()
  assert.match(d.querySelector('.runeTrial').textContent,/71.85 → 71.85/)
  select.value='附加 1 - 40 闪电伤害'
  select.dispatchEvent(new w.Event('change',{bubbles:true}))
  await wait()
  assert.equal(d.querySelector('[aria-label=符文词缀]').value,select.value)
  assert.match(d.querySelector('.runeTrial em').textContent,/高于当前角色/)
  assert.doesNotMatch(d.querySelector('.runeTrial').textContent,/71.85 → 71.85/)
  d.querySelector('.uniqueLink').click()
  await wait()
  const title=()=>d.querySelector('.refDetail h2').textContent
  assert.equal(title(),'赤红短刃')
  assert.match(d.querySelector('.refBody').textContent,/暴击几率 \+5%/)
  const click=async name=>{
    const button=[...d.querySelectorAll('button')].find(b=>b.textContent===name||b.getAttribute('aria-label')===name)
    assert.ok(button,name)
    button.click()
    await wait()
  }
  await click('赤红短刃之遗产')
  assert.equal(title(),'赤红短刃之遗产')
  assert.match(d.querySelector('.refBody').textContent,/伤害在低血时提高 75%/)
  await click('返回')
  await click('查看单手剑符文')
  assert.equal(d.querySelector('select[aria-label=适用部位]').value,'单手剑')
  assert.equal(title(),'沙漠符文')
  assert.doesNotMatch(d.querySelector('.refBody').textContent,/火焰抗性/)
  await click('查看全部效果')
  assert.match(d.querySelector('.refBody').textContent,/火焰抗性/)
  await click('高级沙漠符文')
  assert.equal(title(),'高级沙漠符文')
  await click('收藏词条')
  assert.equal(w.localStorage.getItem(storageKey),before)
})
test('武器局部命中分手计算，角色等级会影响对同级目标的预期命中',()=>{
  const lib=panelExample(),g=lib.plans[0].skills.groups[1]
  const mod=item('单手剑',['{ 显式词缀 }','+50 命中值']).mods[0]
  lib.items[0].mods.push(mod)
  assert.deepEqual(previewHit(g,character(lib)).hands.map(w=>w.accuracy.rating),[578,518])
  lib.plans[0].skills.level=100
  const [main,off]=previewHit(g,character(lib)).hands
  assert.ok(main.accuracy.chances[0].chance>off.accuracy.chances[1].chance)
  assert.ok(main.accuracy.chances[0].chance<=100)
})
test('离线目录提供特殊效果来源，各级形态可计算或给出具体缺失原因',()=>{
  const found=searchEntries({...fresh('special'),query:'赤红短刃 低血',second:'传奇'},new Set())
  assert.ok(found.rows.some(r=>r.item.text.includes('100%')&&r.item.pools.includes('One_Hand_Swords')))
  assert.equal(Object.keys(mechanics).length,774)
  const base=character(example())
  for(const skill of skills.values()){
    const category=Object.keys(weaponTypes).find(k=>skill.weapon.includes(weaponTypes[k]))??'单手剑'
    const p={...base,hands:{...base.hands,main:{...base.hands.main,category},dual:false,off:undefined}}
    for(const i of partsOf(skill.id).keys())for(const level of [skill.tier,20]){
      const g={...link(skill),level},h=previewHit(g,p,i)
      assert.ok(h.reason||Number.isFinite(h.average)&&h.average>0,skill.name+' '+i)
      const sim=battle(g,p,defaults,i)
      if(sim.base){
        assert.ok(Number.isFinite(sim.total)&&sim.total>=0,skill.name+' '+i)
        assert.equal(sim.base.packHits,sim.base.landed,skill.name+' '+i)
      }else if(!h.reason)assert.equal(h.panelRate,0,skill.name+' '+i)
    }
  }
})
test('单文件提供技能分项、形态切换、面板与特殊词条检索入口',async t=>{
  const {window:w}=new JSDOM(readFileSync('装备解析器.html','utf8'),{url:'https://test.local',runScripts:'outside-only'})
  t.after(()=>w.close())
  const d=w.document,wait=()=>new Promise(r=>setTimeout(r,100))
  w.localStorage.setItem(storageKey,encode(panelExample()))
  w.eval(d.querySelector('script').textContent)
  await wait()
  async function click(label){
    const target=[...d.querySelectorAll('button')].find(b=>b.textContent.trim()===label||b.getAttribute('aria-label')===label)
    assert.ok(target,label)
    target.click()
    await wait()
  }
  await click('技能')
  const list=d.querySelector('.groupList').textContent
  assert.match(list,/浸血之刃等级 2（宝石 1）.*每秒伤害 49.18/)
  assert.match(list,/充能挥砍等级 6（宝石 5）.*平均击中 80.88/)
  assert.match(list,/裂地斩等级 4（宝石 3）.*每秒伤害 63.99/)
  const card=()=>d.querySelector('[data-skill="ChargedSlashPlayer"]').textContent
  assert.match(card(),/每次击中平均伤害80.88/)
  assert.match(card(),/副手暴击几率7.05%/)
  const snapshot=()=>[storageKey,'pob.cn.skillFocus.1','pob.cn.combos.1'].map(k=>w.localStorage.getItem(k))
  const original=snapshot()
  const sel=d.querySelector('[aria-label="充能挥砍伤害形态"]')
  sel.value='1'
  sel.dispatchEvent(new w.Event('change',{bubbles:true}))
  await wait()
  assert.doesNotMatch(card(),/每次击中平均伤害80.88/)
  assert.deepEqual(snapshot(),original)
  await click('设为首领输出')
  await click('面板')
  assert.match(d.querySelector('.damageOverview').textContent,/充能挥砍.*就绪回旋.*综合秒伤/)
  assert.equal(d.querySelectorAll('.damageNumbers').length,1)
  assert.equal(d.querySelectorAll('.hitCard,.skillJump,.battleBox').length,0)
  assert.match(d.querySelector('.movementStat').textContent,/移动速度修正.*\+12\.0%/)
  await click('技能')
  const panelForm=d.querySelector('[aria-label="充能挥砍伤害形态"]')
  assert.equal(panelForm.value,'1')
  assert.match(card(),/主手闪电伤害32 – 114/)
  panelForm.value='0'
  panelForm.dispatchEvent(new w.Event('change',{bubbles:true}))
  await wait()
  assert.match(card(),/主手闪电伤害28 – 100/)
  const selectGroup=async name=>{
    Array.from(d.querySelectorAll('.groupList .gemRow')).find(b=>b.textContent.startsWith(name)).click()
    await wait()
  }
  const applied=snapshot()
  await selectGroup('浸血之刃')
  assert.deepEqual(snapshot(),applied)
  const blood=d.querySelector('[data-skill="ChannelledBloodiedBladePlayer"]')
  assert.match(blood.textContent,/每秒伤害49.18每次击中平均伤害59.98/)
  assert.match(blood.textContent,/主手命中值518副手命中值518/)
  assert.match(blood.textContent,/主手物理晕眩积蓄修正172%主手火焰晕眩积蓄修正82%/)
  assert.match(blood.textContent,/副手物理晕眩积蓄修正125%副手火焰晕眩积蓄修正50%/)
  assert.match(blood.textContent,/击败的怪物掉落物品的稀有度修正34%/)
  assert.ok(blood.querySelector('.battleBox'))
  assert.match(blood.textContent,/副手预期每秒点燃伤害3.8 – 8.2点燃持续时间5 秒/)
  assert.match(blood.textContent,/未计算的条目.*流血持续伤害/)
  assert.match(blood.textContent,/额外攻击时间 0.50 秒/)
  const form=blood.querySelector('select')
  form.value='1'
  form.dispatchEvent(new w.Event('change',{bubbles:true}))
  await wait()
  assert.doesNotMatch(blood.textContent,/每秒伤害|每秒攻击次数/)
  await selectGroup('裂地斩')
  assert.match(d.querySelector('[data-skill="EarthrendPlayer"]').textContent,/每秒伤害63.99/)
  await click('词条库')
  await click('特殊词条库')
  assert.match(d.querySelector('.refBody').textContent,/参考数据/)
})
