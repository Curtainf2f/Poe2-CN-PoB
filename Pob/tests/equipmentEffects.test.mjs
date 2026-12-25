import {test} from 'node:test'
import assert from 'node:assert/strict'
import {parseItem} from '../src/parser.ts'
import {character,resistanceCap} from '../src/character.ts'
import {link,skills,emptyLoadout} from '../src/gems.ts'
import {emptyRoute} from '../src/passives.ts'
import {battle,hitRecovery} from '../src/battle.ts'
import {defaults,ids,withPassives,supplies,row,rageBonus} from '../src/battleRules.ts'
import {previewHit} from '../src/damage.ts'
import {gearRequirements} from '../src/assessment.ts'
import {survival,ratingDefaults} from '../src/rating.ts'
import {equipmentGains} from '../src/monsterGains.ts'
import {makeStep,dagger} from '../src/comboSteps.ts'
import {simulateCombo} from '../src/combo.ts'
import {combat} from '../src/mechanics.ts'
import {cooldownRecovery} from '../src/battleRules.ts'

const near=(v,n)=>assert.ok(Math.abs(v-n)<1e-6,v+' ≠ '+n)
const item=(category,...lines)=>parseItem(['物品类别: '+category,'稀有度: 传奇','样本','基底','--------',...lines].join('\n'))
const weapon=(category,...lines)=>item(category,'物理伤害: 40-60','暴击率: 10%','每秒攻击次数: 1.5','{ 传奇属性 }',...lines)
const sword=(...mods)=>weapon('单手剑',...mods)
const amulet=(...mods)=>item('项链','{ 传奇属性 }',...mods)
function setup(items,id=ids.sand,nodes=[]){
  const g=link(skills.get(id)),groups=[g]
  const plan={name:'试算',gear:Object.fromEntries(Object.keys(items).map((k,i)=>[k,i])),
    route:{...emptyRoute(),ids:nodes},skills:{...emptyLoadout(),level:36,groups}}
  const lib={items:Object.values(items),active:0,plans:[plan]}
  const p=character(lib)
  const settings={...defaults,armour:0,evasion:0,level:36,life:1000000}
  return {p,g,lib,plan,panel:previewHit(g,p),settings,run:(c={})=>battle(g,p,{...settings,...c}),
    combo:(c={})=>simulateCombo(p,{...settings,rounds:5,...c},{enabled:true,steps:[makeStep(groups,g)]},'cycles')}
}

test('白弩地炼快速射击按面板攻速算秒伤，弹药仍按 64 毫秒发射',()=>{
  const bow=item('战弩','物理伤害: 33-86','火焰伤害: 11-24','暴击率: 5%','每秒攻击次数: 1.65')
  const {g,p}=setup({主手:bow},'RapidShotAmmoPlayer')
  g.level=9
  g.supports=['SupportRapidAttacksPlayer','SupportElementalFocusPlayer','SupportStreamlinedRoundsPlayer']
  p.skillStats.set('攻击伤害%',143).set('火焰伤害%',44)
  p.skillStats.set('攻击附加火焰下限',22).set('攻击附加火焰上限',42)
  const h=previewHit(g,p)
  assert.deepEqual(h.hands[0].ranges.map(r=>[r.element,r.min,r.max]),[['物理',8,20],['火焰',46,103]])
  assert.equal(h.average,92.93)
  assert.equal(h.time,0.064)
  assert.equal(h.panelRate,1/h.time)
  assert.equal(h.rate,15.63)
  assert.equal(h.dps,1452.5)
})

test('60 精魂地炼，燃烧射击逐元素取整，榴弹修正只作用于榴弹',()=>{
  const bow=item('战弩','物理伤害: 33-86','火焰伤害: 11-24','暴击率: 5%','每秒攻击次数: 1.65')
  const {lib,plan,g}=setup({主手:bow},'IncendiaryShotAmmoPlayer',[52274,23373,17303,58714,60191,39884])
  g.level=10
  g.supports=['SupportElementalArmamentPlayerTwo','SupportIgnitePlayer','SupportDeadlyIgnitesPlayerTwo']
  plan.skills.spirit=60
  for(const id of ['WitheringPresencePlayer','ScrapCollectorPlayer'])
    plan.skills.groups.push({...link(skills.get(id)),level:4})
  const p=character(lib)
  assert.equal(p.spirit.used,60)
  assert.equal(p.spirit.left,0)
  assert.equal(p.skillStats.get('弩箭速度%'),8)
  assert.equal(p.skillStats.get('点燃加速%'),10)
  assert.equal(p.skillStats.get('榴弹冷却使用次数'),1)
  p.skillStats.set('攻击伤害%',103).set('火焰伤害%',44)
  for(const [el,min,max] of [['物理',2,5],['火焰',21,39],['闪电',1,20]])
    p.skillStats.set('攻击附加'+el+'下限',min).set('攻击附加'+el+'上限',max)
  const hit=previewHit(g,p)
  assert.deepEqual(hit.hands[0].ranges.map(r=>[r.element,r.min,r.max]),[['物理',3,7],['火焰',33,74],['闪电',0,9]])
  assert.equal(hit.average,66.15)
  assert.equal(hit.time,0.606)
  const rapid=previewHit({...link(skills.get('RapidShotAmmoPlayer')),level:9,supports:['SupportRapidAttacksPlayer']},p)
  assert.equal(rapid.time,0.096)
  assert.equal(Math.round(rapid.dps),1515)
  assert.deepEqual(hit.igniteMods,{more:1.75,chance:1.3,faster:20})
  const grenade={...link(skills.get('OilGrenadePlayer')),level:10}
  assert.equal(previewHit(grenade,p).average,427.35)
  assert.equal(cooldownRecovery(grenade,p),1.4)
  assert.equal(cooldownRecovery(g,p),1)
})

test('固定暴伤、无暴伤、无法暴击彼此独立，局部限制只影响对应手，换组不残留',()=>{
  const {p,g,plan,lib,panel}=setup({主手:sword('使用该武器击中没有暴击伤害加成 — 数值不可调整'),
    副手:sword(),手套:item('手套','你的暴击伤害加成为 250%'),项链:amulet('暴击率提高 100%','暴击伤害加成提高 50%')})
  assert.deepEqual(panel.hands.map(h=>[h.crit,h.criticalBonus]),[[20,0],[20,250]])
  plan.weapon2={主手:1}
  assert.equal(previewHit(g,p.alternate()).hands[0].criticalBonus,250)
  lib.items[3]=amulet('你没有暴击伤害加成（数值不可调整）')
  assert.deepEqual(previewHit(g,character(lib)).hands.map(h=>h.criticalBonus),[0,0])
  const spell=setup({项链:amulet('你没有暴击伤害加成')},'ArcPlayer')
  assert.ok(spell.panel.hands[0].crit>0)
  assert.equal(spell.panel.hands[0].criticalBonus,0)
  const resolute=setup({主手:sword()},ids.sand,[44017])
  assert.equal(resolute.panel.hands[0].crit,0)
  assert.equal(resolute.panel.hands[0].accuracy.rating,2*setup({主手:sword()}).panel.hands[0].accuracy.rating)
})

test('铁驭只免除距离衰减，单次、单技能、连招及词条反推使用同一命中规则',()=>{
  const helm=item('头盔','{ 传奇属性 }','你不受远距离命中惩罚 — 数值不可调整')
  const {p,g,lib,run,combo,settings,panel}=setup({主手:sword(),头盔:helm})
  const far={distance:9,evasion:2500},close={...far,distance:0}
  const normal=setup({主手:sword()})
  const result=run(far)
  assert.equal(panel.hands[0].accuracy.ignoreDistance,true)
  near(result.accuracy,run(close).accuracy)
  near(combo(far).dps,combo(close).dps)
  assert.ok(result.accuracy<1&&result.accuracy>normal.run(far).accuracy)
  const gains=equipmentGains(lib,g,p,{...settings,...far},0,result)
  assert.ok(gains.rows.some(r=>r.label.includes('远距离')&&r.delta>0))
  near(setup({主手:sword('必定命中')}).run(far).accuracy,1)
})

test('低血和视为低血不叠加，未激活条件、羁绊和未知文本不计入常驻伤害',()=>{
  const main=sword('若你在过去20秒内曾达到低血，则仍被视为处于低血','伤害在低血时提高100%',
    '{ runeMods }','羁绊： 伤害提高 500%','当今天是星期一时，伤害提高500%')
  const {run,combo,p}=setup({主手:main})
  assert.deepEqual(p.excluded.map(e=>e.code),['bonded','unknown'])
  const low=run({lowLife:true})
  assert.equal(low.base.hit.increased-run().base.hit.increased,100)
  near(low.total,run({lowLife20s:true}).total)
  near(low.total,run({lowLife20s:true,lowLife:true}).total)
  assert.ok(combo({lowLife20s:true}).dps>combo().dps)
  const other=setup({主手:sword('伤害在低血时提高100%')})
  near(other.run({lowLife20s:true}).total,other.run().total)
})

test('苍空符文对两手各提供三种等额元素伤害，和单一元素的额外伤害相加',()=>{
  const both=setup({主手:sword('{ 符文 }','获得等同于5%伤害的额外所有元素伤害'),
    副手:sword('获得等同于26%伤害的额外闪电伤害')})
  const split=setup({主手:sword('获得等同于5%伤害的额外火焰伤害','获得等同于5%伤害的额外冰霜伤害'),
    副手:sword('获得等同于31%伤害的额外闪电伤害')})
  assert.deepEqual(['火焰','冰霜','闪电'].map(k=>both.p.skillStats.get('全部额外'+k+'%')),[5,5,31])
  assert.equal(both.panel.hands.length,2)
  assert.deepEqual(both.panel.hands.map(h=>h.ranges),split.panel.hands.map(h=>h.ranges))
})

test('额外伤害按作用范围计算，装备转化同时发生，禁伤与元素异常限制覆盖后续打击',()=>{
  const attack=sword('获得等同于 50% 物理伤害的额外火焰伤害')
  const plain=setup({主手:attack})
  assert.ok(plain.run().ignite>0)
  const restricted=setup({主手:attack,项链:amulet('无法施加元素异常状态')})
  assert.equal(restricted.run().ignite,0)
  near(restricted.run().base.direct,plain.run().base.direct)
  const forbidden=setup({主手:attack,项链:amulet('无法造成元素伤害')})
  assert.deepEqual(forbidden.run().byType.map(d=>d.element),['物理'])
  const spell=setup({项链:amulet('攻击获得等同于 30% 伤害的额外火焰伤害','100% 的闪电伤害转化为冰霜伤害','冰霜伤害的 100% 转化为闪电伤害')},'ArcPlayer')
  assert.deepEqual(spell.panel.hands[0].ranges.map(r=>r.element),['冰霜'])
  const less=setup({主手:sword(),项链:amulet('攻击伤害总降 40%','攻击和施法速度提高 20%')})
  near(less.panel.more,0.6)
  assert.equal(less.panel.speed,20)
})

test('复合属性、抗性上限、装备限制和成品穿戴需求进入实际换装检查',()=>{
  const chest=item('护甲','护甲: 167 (augmented)','需求：等级 28, 20 (augmented) 力量, 20 (已增强) 敏捷',
    '{ 后缀属性 }','属性需求降低 20%','护甲提高 38%')
  assert.deepEqual(chest.requirements,{力量:20,敏捷:20})
  const {p,lib,plan}=setup({胸甲:chest,项链:amulet('+20 力量和智慧','+120% 火焰与冰霜抗性','+4% 火焰抗性上限',
    '你没有闪电抗性','无法拥有能量护盾','无法格挡','无法闪避敌人攻击'),头盔:item('头盔','能量护盾: 50','不能使用胸甲')})
  assert.equal(row(p,'护甲'),0)
  assert.ok(p.failures.some(f=>f.slot==='胸甲'&&f.attribute==='敏捷'))
  assert.equal(row(p,'能量护盾上限'),0)
  assert.equal(row(p,'闪电抗性'),0)
  assert.equal(p.equipment.totals.intelligence,20)
  assert.equal(resistanceCap(p,'火焰'),79)
  const s=survival(p,item('盾牌','格挡率: 30%'),36,ratingDefaults)
  assert.deepEqual([s.block,s.evade],[0,0])
  assert.deepEqual(s.lines.slice(1,3).map(l=>l.resist),[79,75])
  assert.ok(gearRequirements(lib.items,plan,p).issues.some(s=>s.includes('不能使用胸甲')))
})

test('腐化强化保留实际面板，额外攻速不对武器重复计算',()=>{
  const main=item('单手剑','物理伤害: 22-33 (augmented)','暴击率: 10%','每秒攻击次数: 1.81 (augmented)',
    '{ 腐化强化 — 攻击, 速度 }','攻击速度提高 7 (6-8)%','--------','{ 传奇属性 }','攻击速度提高 10%','--------','被腐化')
  const {p}=setup({主手:main})
  assert.equal(main.panel.状态,'被腐化')
  assert.deepEqual(p.excluded.map(e=>e.code),['weapon','weapon'])
  assert.equal(p.skillStats.get('攻击速度%'),0)
})

test('药剂读取分散的增强标记，按成品回复并计算低血总增、瞬回、充能和咒符触发',()=>{
  const flask=item('生命药剂','2.80 (augmented) 秒内回复 340 (已增强) 生命','每次使用会从 96 (augmented) 充能次数中消耗 10 次',
    '目前有 96 充能次数','{ 前缀属性 }','回复速度提高 42%','恢复效果在低血状态下使用时总增 50%','立即回复 20% 回复量','充能上限提高28%')
  const charm=item('咒符','持续 4 秒','每次使用会从 40 充能次数中消耗 20 次','当你受到击中闪电伤害时使用','闪电抗性 +25%')
  const {p}=setup({生命药剂:flask,咒符一:charm,腰带:item('腰带','药剂每秒获得 0.5 次充能','使用的药剂充能降低20%')})
  assert.deepEqual(flask.unmatched,[])
  const [life,lightning]=supplies(p,{...defaults,lowLife:true,flasks:true,seconds:1,lightningInterval:0.5}).rows
  assert.deepEqual([life.initial,life.cost,life.recovery,life.gain],[96,8,510,0.5])
  near(life.rate,510*(0.2+0.8/2.8))
  assert.deepEqual([lightning.uses,lightning.resistance],[1,25])
  assert.equal(row(p,'闪电抗性'),0)
})

test('燃印只替换生命再生，使用实际间隔，物理偷取扣除目标抗性且不叠加每秒多次命中',()=>{
  const {p,run}=setup({主手:sword(),项链:amulet('生命每秒再生 2.5','生命回复无效','每隔 4 秒，恢复中每有 0.2 点每秒生命回复，为你回复 4 点生命',
    '物理攻击伤害的 6.15% 转化为生命偷取','每击中一名敌人获得 2 点生命')})
  assert.deepEqual([p.regen,p.pulseLife],[0,48])
  assert.equal(run({seconds:3}).base.lifePulse,0)
  const b=run({seconds:8}).base
  near(b.lifePulse,12)
  assert.ok(b.lifeOnHit>0&&b.lifeLeech>0)
  near(b.life,12+b.lifeLeech+b.lifeOnHit)
  near(hitRecovery(p,36,'主手',100,200).lifeRate,6.15*(1-combat.leechResistance[35]/10000))
  assert.equal(hitRecovery(p,36,'',100,200).lifeRate,0)
  assert.equal(hitRecovery(p,36,'主手',0,200).lifeRate,0)
})

test('双匕首的伏击流血、腐化之血和偷取按手分开，首发不消耗刚施加的腐化之血',()=>{
  const main=weapon('匕首','物理伤害的 6% 转化为魔力偷取','伏击使用此武器击中会在击中时','施加等同于所造成伤害 35% 的腐化之血')
  const off=weapon('匕首','伏击使用该武器击中时，施加流血')
  const {p,run,combo,lib,g,settings}=setup({主手:main,副手:off,鞋子:item('鞋子','敌人进入在场范围时使流血效果变为恶性')},dagger.blade)
  const options={ambush:true}
  const active=withPassives(p,{...defaults,...options})
  assert.equal(active.skillStats.get('主手伏击腐化之血%'),35)
  assert.equal(active.skillStats.get('副手伏击流血%'),100)
  assert.equal(active.skillStats.get('主手伏击流血%'),undefined)
  assert.ok(hitRecovery(p,36,'主手',100,100).manaRate>0)
  assert.equal(hitRecovery(p,36,'副手',100,100).manaRate,0)
  assert.equal(run().bleed,0)
  assert.equal(run().corrupted,0)
  assert.ok(run(options).bleed>0&&run(options).corrupted>0)
  assert.equal(run({...options,shield:500}).corrupted,0)
  near(run({...options,bleedEntered:true}).bleed,run({...options,moving:true}).bleed)
  assert.ok(combo(options).dps>combo({...options,shield:500}).dps)
  const gains=equipmentGains(lib,g,p,{...settings,...options},0,run(options))
  assert.equal(gains.rows.filter(r=>r.label.includes('伏击使用此武器')).length,1)
  assert.equal(gains.rows.filter(r=>r.label.includes('腐化之血')).length,1)
})

test('按最终属性整档计算点伤、攻速及护甲，重复试算不叠加',()=>{
  const {p,run}=setup({主手:sword(),项链:amulet('+50 全属性','每 20 智慧使攻击的附加 1 - 10 闪电伤害',
    '每 20 敏捷使攻击速度提高 1%','每点力量使护甲 +1')})
  const steps=Math.floor(row(p,'智慧')/20)
  assert.equal(row(p,'护甲'),row(p,'力量'))
  assert.equal(p.skillStats.get('攻击附加闪电下限'),steps)
  assert.equal(p.skillStats.get('攻击附加闪电上限'),10*steps)
  assert.equal(p.skillStats.get('攻击速度%'),Math.floor(row(p,'敏捷')/20))
  assert.ok(run().byType.some(e=>e.element==='闪电'&&e.direct>0))
  near(run().total,run().total)
})

test('命中附带流血和中毒受禁止条款约束，无暴伤仍可触发暴击中毒',()=>{
  const dots=['击中时有 100% 的几率造成流血','攻击击中时使目标中毒']
  const active=setup({主手:sword(),副手:sword(),项链:amulet(...dots)})
  const blocked=setup({主手:sword(),副手:sword(),项链:amulet(...dots,'无法施加流血','无法使敌人中毒')})
  assert.ok(active.run().bleed>0&&active.run().poison>0)
  assert.deepEqual([blocked.run().bleed,blocked.run().poison],[0,0])
  assert.ok(active.combo().dps>blocked.combo().dps)
  assert.ok(setup({主手:sword(),项链:amulet('暴击时使敌人中毒','你没有暴击伤害加成')}).run().poison>0)
  assert.equal(setup({主手:sword(),项链:amulet('暴击时使敌人中毒','无法暴击')}).run().poison,0)
})

test('众神之智激活羁绊，护甲完全破损时才提高额外物理承伤，未知效果仍提示',()=>{
  const main=sword('+10 命中值','{ runeMods }','羁绊： 你造成的感电强度提高 30%','羁绊： 护甲完全破损效果提高 20%','羁绊： 未知效果')
  const {p,lib,g,plan,settings}=setup({主手:main})
  assert.equal(p.skillStats.has('感电强度%'),false)
  plan.route={...emptyRoute('Druid'),asc:'Druid2',ids:[42253]}
  const enabled=character(lib)
  assert.equal(enabled.skillStats.get('感电强度%'),30)
  assert.deepEqual(enabled.excluded.map(e=>e.code),['unknown'])
  const before=battle(g,enabled,settings),after=battle(g,enabled,{...settings,broken:true})
  near(after.total,before.total*1.30)
  assert.equal(enabled.extra.length,0)
  assert.equal(character(lib).skillStats.get('感电强度%'),30)
})

test('怒火上限只限制启用的固定值，沙盘范围不改变首次打击',()=>{
  const base=setup({主手:sword()})
  const equipped=setup({主手:sword('+9 怒火上限','沙盘的效果区域提高 100%')})
  for(const [rage,n] of [[15,15],[50,39]])near(rageBonus(equipped.p,{...defaults,rageEnabled:true,rage}),n)
  near(rageBonus(equipped.p,defaults),0)
  const radius=s=>parseFloat(s.run().base.details.find(d=>d.label==='沙盘初始半径').value)
  assert.ok(radius(equipped)>radius(base))
  near(equipped.panel.average,base.panel.average)
})

test('药剂面板已含本地回复加成，同次扣除另一资源，咒符防卫只在触发时计入',()=>{
  const life=item('生命药剂','2 秒内回复 200 生命','每次使用会从 40 充能次数中消耗 10 次',
    '{ 前缀属性 }','生命回复提高 100%','使用时会移除魔力，等同于生命回复值的 15%')
  const charm=item('咒符','持续 4 秒','每次使用会从 40 充能次数中消耗 20 次',
    '当你受到击中闪电伤害时使用','{ 后缀属性 }','同时获得 400 防卫')
  const {p}=setup({生命药剂:life,咒符一:charm})
  assert.deepEqual(supplies(p,defaults).rows[1].guards,[])
  const result=supplies(p,{...defaults,flasks:true,seconds:2,lightningInterval:1})
  assert.equal(result.life,100)
  assert.equal(result.mana,-15)
  assert.deepEqual(result.rows[1].guards,[{amount:400,seconds:4}])
})
