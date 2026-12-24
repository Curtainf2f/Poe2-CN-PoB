import {test} from 'node:test'
import assert from 'node:assert/strict'
import {character,resistanceCap} from '../src/character.ts'
import {hitRecovery,battle,cullThreshold,killEfficiency} from '../src/battle.ts'
import {parseItem} from '../src/parser.ts'
import {emptyRoute,counts,bonuses,paths,readRoute,refund,tree} from '../src/passives.ts'
import {giantsBloodNode} from '../src/passiveRules.ts'
import {emptyLoadout,link,skills} from '../src/gems.ts'
import {groupReservation,qualityStat,effectiveLevel} from '../src/mechanics.ts'
import {defaults,usage,warcryRecovery,row,withPassives,enemy,buffed} from '../src/battleRules.ts'
import {simulateCombo} from '../src/combo.ts'
import {makeStep} from '../src/comboSteps.ts'
import {secondaryMetrics,thresholdStats,recoup,arenaPreview,penaltyMultiplier,durationOfCharge} from '../src/passiveMechanics.ts'
import {trialFor,evaluateTrials} from '../src/passiveTrials.ts'
import {frenzyPool,eviscerateBurst} from '../src/frenzy.ts'
import {previewHit} from '../src/damage.ts'
import {skillRotation,parryDuration,parryMore} from '../src/skillRotation.ts'
import {comboHits} from '../src/comboHits.ts'
import {nodeScorer} from '../src/treePlanning.ts'
import {preferences,survival} from '../src/rating.ts'
import {audit} from '../scripts/audit-passives.mjs'
import {grantParams} from '../src/passiveExpansion.ts'
import {hollowPalm} from '../src/passiveEvents.ts'
import {comboRage,rageRegen} from '../src/comboRage.ts'
import radii from '../data/passiveRadius.json' with {type:'json'}

const route=(...ids)=>({...emptyRoute(),ids})
const item=(category,required=0,defences={})=>({
  ...parseItem('物品类别: '+category+'\n稀有度: 普通\n测试\n--------\n物品等级: 1'),
  category,requirements:{力量:required},defences
})
const sword=(category='单手剑',extra='')=>parseItem('物品类别: '+category+'\n稀有度: 普通\n庇护之剑\n--------\n物理伤害: 100-100\n暴击率: 5.00%\n每秒攻击次数: 1.5\n--------\n物品等级: 1'+extra)
const lib=(r,items=[],gear={})=>({items,plans:[{name:'测试',gear,route:r,skills:{...emptyLoadout(),level:76}}],active:0})
const skill=id=>link(skills.get(id))
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,a+' ≠ '+b)

test('瘫痪只降低最终闪避，按基础闪避额外获得的护甲保持不变',()=>{
  const p=character(lib(route(17150),[item('手套',0,{闪避值:1000})],{手套:0}))
  p.skillStats.set('护甲获得偏转%',50)
  const q=withPassives(p,{...defaults,maimed:true})
  const armour=Math.floor(1007*0.08)
  assert.equal(row(q,'护甲'),armour)
  assert.equal(row(q,'偏转值'),Math.floor(armour/2))
  assert.ok(row(q,'闪避值')<row(p,'闪避值'))
  assert.equal(armour,row(p,'护甲'))
  assert.equal(row(withPassives(q,defaults),'护甲'),row(p,'护甲'))
})

test('单独点凋零强度也按层数生效，损失魔力不变时切换秘术增强会刷新加成',()=>{
  const p=character(lib(route(26762)))
  const q=withPassives(p,{...defaults,witheredStacks:5})
  close(q.skillStats.get('凋零持续承伤%'),27.5)
  close(withPassives(q,{...defaults,witheredStacks:2}).skillStats.get('凋零持续承伤%'),11)
  const c={...defaults,manaMissingPct:50,arcaneSurge:false}
  const base=withPassives(character(lib(route(39204))),c)
  const surge=withPassives(base,{...c,arcaneSurge:true})
  assert.equal(surge.skillStats.get('施法速度%'),30)
  assert.equal(withPassives(surge,c).skillStats.has('施法速度%'),false)
})

test('神圣仪式只取当前护盾，按耗尽评价时移除防御护甲但保留护盾上限',()=>{
  const p=withPassives(character(lib(route(56857),[item('手套',0,{能量护盾:500})],{手套:0})),{...defaults,fullShield:true})
  const line=empty=>survival(p,undefined,75,preferences(),empty).lines.find(l=>l.type==='物理')
  assert.equal(line(false).applied,300)
  assert.equal(line(true).applied,0)
  assert.equal(row(p,'能量护盾上限'),500)
})

test('全副武装只读取有效头手鞋，先应用非武器需求减免，再逐件取整，最后叠全局护甲',()=>{
  const l=lib(route(59589,18146,3084,44952),[item('头盔',9),item('手套',3),item('鞋子',6),item('胸甲',6)],
    {头盔:0,手套:1,鞋子:2,胸甲:3})
  const p=character(l)
  const flat=[9,3,6].reduce((s,v)=>s+Math.ceil(Math.floor(v*0.92)*1.5),0)
  assert.equal(p.totals.get('护甲'),flat)
  assert.equal(row(p,'护甲'),Math.floor(flat*1.3))
  assert.equal(p.extra.some(t=>t.id===59589),false)
  l.items[0].requirements.力量=999
  const q=character(l)
  assert.equal(q.activeGear.头盔,undefined)
  assert.equal(q.totals.get('护甲'),11)
  assert.equal(l.plans[0].gear.头盔,0)
  delete l.plans[0].gear.鞋子
  assert.equal(character(l).totals.get('护甲'),3)
  assert.equal(character(lib(route(59589))).totals.get('护甲'),undefined)
})

test('武器组分别结算需求与单点评分，未点的全副武装有护甲行与正收益',()=>{
  const l=lib(route(18146,3084),[item('头盔',9,{护甲:60}),item('鞋子',7,{护甲:30})],{头盔:0,鞋子:1})
  const plan=l.plans[0]
  plan.route2=route(59589)
  const p=character(l)
  assert.equal(row(p,'护甲'),90)
  assert.equal(row(p.alternate(2),'护甲'),90+14+11)
  plan.route=emptyRoute()
  plan.route2=emptyRoute()
  const change=nodeScorer(l,defaults,preferences({defence:100,dps:0,travel:0}))(59589).single
  assert.ok(change.score>0)
  assert.equal(change.rows.find(r=>r.name==='护甲').delta,25)
  assert.deepEqual(change.omitted,[])
})

test('部位属性按物品原始防御换算，精魂与召唤保留效率区分并叠加',()=>{
  const items=[item('胸甲',0,{护甲:100,能量护盾:25,闪避值:61}),item('头盔',0,{护甲:17,能量护盾:5})]
  const gear={胸甲:0,头盔:1}
  const base=character(lib(route(),items,gear))
  const p=character(lib(route(5728,18959,34324,55193,31223,8143,37778),items,gear))
  assert.equal(row(p,'生命上限')-row(base,'生命上限'),25)
  assert.equal(row(p,'护甲')-row(base,'护甲'),60)
  assert.equal(row(p,'闪避值')-row(base,'闪避值'),5)
  assert.equal(row(p,'能量护盾上限')-row(base,'能量护盾上限'),15+2+5)
  assert.equal(p.autoSpirit-base.autoSpirit,6)
  assert.equal(groupReservation(skill('HeraldOfAshPlayer'),p.skillStats).each,38)
  assert.equal(groupReservation(skill('SummonSkeletalSnipersPlayer'),p.skillStats).efficiency,20)
})

test('赤炼将剔骨魔力消耗转为生命，卡鲁神器据此提供附加物理伤害',()=>{
  const p=character(lib(route(49874),[sword()],{主手:0}))
  const g={...skill('EvisceratePlayer'),level:20,supports:[]}
  const linked={...g,supports:['SupportBloodMagicPlayer']}
  const use=usage(linked,p,defaults,1)
  assert.equal(use.cost,0)
  assert.equal(use.lifeCost,usage(g,p,defaults,1).cost)
  assert.equal(usage(g,p,defaults,1).lifeCost,0)
  const hit=previewHit(linked,p)
  assert.deepEqual(hit.ignored,[])
  assert.ok(hit.hands[0].ranges[0].min>previewHit(g,p).hands[0].ranges[0].min)
})

test('消球附伤使用同一原始池，剔骨必耗，沙暴斩按当次动作，迅猛突刺不受益',()=>{
  const l=lib(route(53835,29530,24344),[sword()],{主手:0})
  const p=character(l)
  const ranges=(id,spend=false)=>previewHit(skill(id),p,0,false,'normal',spend).hands[0].ranges.map(t=>t.min)
  assert.deepEqual(ranges('EvisceratePlayer'),[142,21,21,21])
  assert.deepEqual(ranges('EvisceratePlayer',true),[142,21,21,21])
  assert.deepEqual(ranges('EngagePlayer',true),[60])
  assert.deepEqual(ranges('ChannelledSandScourPlayer'),[60])
  assert.deepEqual(ranges('ChannelledSandScourPlayer',true),[60,9,9,9])
  const sand=skill('ChannelledSandScourPlayer')
  const run=frenzy=>skillRotation(sand,p,{...defaults,frenzy,frenzy8s:true},0,true).hit.hands[0].ranges.length
  assert.equal(run(false),1)
  assert.equal(run(true),4)
})

test('混持单手与双手武器按实际命中手分配伤害和暴击，交换主副手也成立',()=>{
  for(const reverse of [false,true]){
    const l=lib(route(giantsBloodNode,41210,16084),[sword(),sword('双手剑')],{主手:reverse?1:0,副手:reverse?0:1})
    const p=character(l)
    const hands=previewHit(skill('EngagePlayer'),p).hands
    const [one,two]=reverse?hands.reverse():hands
    assert.ok(one.min>two.min)
    assert.equal(one.crit,5.75)
    assert.equal(two.crit,5)
    assert.equal(p.totals.has('攻击伤害%'),false)
  }
})

test('双翠绿獠牙的被招架在切组后使用施加组数值，超时失效，手动状态不重复叠加',()=>{
  const weapon=sword('单手剑','\n{ 基底词缀 }\n被招架额外持续 +2 秒\n{ 显式词缀 }\n副手装备时，迅猛突刺击中时会施加被招架\n主手装备时，击中时不会移除被招架减益')
  const trigger=character(lib(route(33400,46444),[weapon,weapon],{主手:0,副手:1}))
  const strike=character(lib(route(),[sword()],{主手:0}))
  assert.equal(trigger.skillStats.get('保留被招架'),1)
  assert.equal(trigger.skillStats.get('迅猛突刺施加被招架'),1)
  assert.equal(trigger.skillStats.get('被招架减益额外持续（秒）'),5)
  close(parryMore(trigger),57.5)
  const run=(time,manual=false,apply=true)=>{
    const c={...defaults,parry:manual,evasion:0,targets:1,level:1}
    let damage=0
    const hits=comboHits(strike,c,(owner,value)=>{if(owner===1)damage+=value})
    if(apply)hits.strike(0,skillRotation(skill('EngagePlayer'),trigger,c,0,true).streams,trigger)
    hits.advance(time)
    hits.strike(1,skillRotation(skill('EvisceratePlayer'),strike,c,0,true).streams,strike)
    return damage
  }
  const base=run(0,false,false)
  assert.ok(run(1)>base)
  close(run(parryDuration(trigger)+1),base)
  // Manual parry is effective before Engage. Afterwards the applying
  // weapon set replaces it, and its timer must also govern the checked case.
  close(run(1,true,false),base*1.5)
  close(run(1),base*1.575)
  close(run(1,true),run(1))
  close(run(parryDuration(trigger)+1,true),base)
})

test('攻击消耗效能不减法术费用，战吼回复按当前上限，额外天赋点计入预算',()=>{
  const before=character(lib(route())),after=character(lib(route(44836,1169,34463)))
  const cost=(id,p)=>usage(skill(id),p,defaults,1).cost
  assert.ok(cost('EvisceratePlayer',after)<cost('EvisceratePlayer',before))
  assert.equal(cost('SparkPlayer',after),cost('SparkPlayer',before))
  close(warcryRecovery(after).mana,row(after,'魔力上限')*0.02)
  close(warcryRecovery(after).life,row(after,'生命上限')*0.02)
  assert.equal(counts(after.route).granted,1)
  assert.equal(after.extra.length,0)
})

test('晕眩与元素异常阈值先加属性再乘百分比，充能提前除以速度',()=>{
  const p=character(lib(route(934,9825,60332)))
  const t=thresholdStats(p),life=row(p,'生命上限')
  assert.equal(t.stun,Math.floor((life+row(p,'力量')*2)*110/100))
  assert.equal(t.ailment,Math.floor((Math.ceil(life/2)+row(p,'敏捷')*2)*110/100))
  assert.equal(t.freeze,t.ailment)
  assert.equal(secondaryMetrics(p).find(x=>x.name==='护盾充能延迟').value,Number((4/1.06).toFixed(4)))
})

test('吸纳区分已阻挡物理和实际承伤，速度只改变回收时长',()=>{
  const p=character(lib(route(44952,41105)))
  const a=recoup(p.skillStats,'物理',1000,600)
  close(a.life,32)
  close(a.seconds,8/1.05)
  close(recoup(p.skillStats,'火焰',1000,600).life,12)
  close(recoup(p.skillStats,'物理',1000,1000).life,20)
  assert.deepEqual(arenaPreview(76,500,100,200),{gemLevel:17,loss:100,usePct:19,killPct:33,leech:85})
})

test('武器组切换保留供球时的时长，再次获得刷新，到期清空',()=>{
  const p=character(lib(route(34747,151)))
  close(durationOfCharge(p.skillStats),21)
  close(durationOfCharge(p.skillStats,'耐力'),15)
  const f=frenzyPool()
  f.gain(0,1,1,p.skillStats)
  assert.equal(f.read(20).count,1)
  f.gain(20,3,1,new Map())
  assert.equal(f.read(34.999).count,3)
  assert.equal(f.read(35).count,0)
  f.gain(36,3,0.7,p.skillStats)
  close(f.read(40).chance,0.7)
  f.spend()
  assert.equal(f.read(40).count,0)
})

test('移动施放乘区与缓速、瘫痪免疫单独生效且不污染原面板',()=>{
  const p=character(lib(route(49122,27240,58827,3608,20749,55131)))
  close(penaltyMultiplier(p.skillStats),0.768)
  const debuffs={...defaults,hindered:true,maimed:true}
  const q=withPassives(p,debuffs)
  close(q.movement.value,p.movement.value)
  const adjusted=withPassives(q,{...debuffs,skillMovePenalty:50})
  assert.ok(Math.abs((100+p.movement.value)*0.616-(100+adjusted.movement.value))<=0.5)
  close(withPassives(adjusted,defaults).movement.value,p.movement.value)
  const naked=character(lib(route()))
  assert.ok(withPassives(naked,debuffs).movement.value<naked.movement.value)
})

test('强化能量球分支各算追击增幅，溅射不重复命中主目标',()=>{
  const g={...skill('EvisceratePlayer'),level:17,supports:['SupportHeightenedChargesPlayer']}
  const burst=eviscerateBurst(g,17,3)
  assert.equal(burst.count,9)
  close(burst.double,0.25)
  close(burst.strikes,11.25)
  close(burst.intervals,1+10.25/5.8)
  close(burst.scale*burst.strikes,0.75*9*1.2+0.25*18*1.425)
  const stream=r=>skillRotation(g,character(lib(r,[sword()],{主手:0})),{...defaults,targets:5},0,true).streams[0]
  const normal=stream(route()),splash=stream(route(32805))
  close(normal.attempts,normal.pack)
  close(normal.attempts,splash.attempts)
  close(splash.pack,normal.pack*5)
})

test('双翠绿獠牙跨组供球，剔骨消球后不能重复释放，手动覆盖独立',()=>{
  const weapon=sword('单手剑','\n{ 基底词缀 }\n被招架额外持续 +2 秒\n{ 显式词缀 }\n副手装备时，迅猛突刺击中时会施加被招架\n主手装备时，击中时不会移除被招架减益')
  const l=lib(route(32805),[sword(),weapon,weapon],{主手:0}),plan=l.plans[0]
  plan.route2=route(46444,34747,151)
  plan.weapon2={主手:1,副手:2}
  const groups=plan.skills.groups=[{...skill('EngagePlayer'),level:16,weaponSet:2},
    {...skill('EvisceratePlayer'),weaponSet:1,level:17,supports:['SupportHeightenedChargesPlayer']}]
  const steps=groups.map(g=>makeStep(groups,g))
  const run=(extra={})=>simulateCombo(character(l),{...defaults,rounds:2,...extra},{enabled:true,steps})
  const first=run()
  assert.equal(first.error,'')
  assert.ok(first.timeline.some(x=>x.label.includes('11.25 次期望打击')))
  assert.ok(first.timeline.some(x=>x.label.includes('吸血强化')))
  assert.ok(!run({'hits:EvisceratePlayer':4}).timeline.some(x=>x.label.includes('11.25')))
  steps[1].repeat=2
  const twice=run()
  assert.equal(twice.rows[1].casts,first.rows[1].casts)
  assert.equal(twice.rows[1].skipped,twice.rows[1].casts)
})

test('伤害转移使用目标抗性，混沌免疫与魔力先承伤分别结算',()=>{
  const check=(id,type)=>{
    const p=character(lib(route(id)))
    for(const r of p.rows)if(r.name.endsWith('抗性'))r.value=r.name==='火焰抗性'?50:0
    return survival(p,undefined,76,preferences({hit:1000})).lines.find(r=>r.type===type)
  }
  close(check(18348,'物理').taken,925)
  close(check(18348,'冰霜').taken,900)
  close(check(62122,'物理').manaLoss,40)
  close(check(56349,'混沌').taken,0)
})

test('独立试算合并同类召唤物词条，普通几率封顶，超额几率保留',()=>{
  const p=character(lib(route(30554,3363)))
  assert.equal(evaluateTrials(p.trials,1000)[0].result,1200)
  assert.equal(p.extra.length,0)
  assert.equal(withPassives(p,{...defaults,minionBaseLife:1000}).skillStats.get('召唤生物实际生命%'),1200)
  const project=kind=>{
    const t=trialFor(1,'触发','75% '+kind+'chance to inflict Bleeding')
    return evaluateTrials([t,t],100)[0].result
  }
  close(project(''),100)
  close(project('Surpassing '),150)
  assert.equal(trialFor(1,'未完成','10% increased Damage per 5 Strength'),undefined)
})

test('药剂条件跨语言分行只应用一次，攻击魔耗效能不减法术费用',()=>{
  const p=character(lib(route(8607,37787,29875,38545,6695)))
  const q=withPassives(p,{...defaults,manaFlask8s:true})
  assert.equal(p.extra.length,0)
  assert.equal(q.skillStats.get('魔力先于生命%'),26)
  const cost=(id,p)=>usage(skill(id),p,defaults,1).cost
  assert.ok(cost('EvisceratePlayer',q)<cost('EvisceratePlayer',p))
  assert.equal(cost('SparkPlayer',q),cost('SparkPlayer',p))
  assert.equal(withPassives(q,defaults).skillStats.has('魔力先于生命%'),false)
})

test('跨行最大球几率与强化能量球分别加权，不将期望球数先取整',()=>{
  const p=character(lib(route(39102,43486,13228,54289,4681,25058,48828,26228)))
  assert.equal(p.extra.length,0)
  for(const name of ['狂怒','暴击'])assert.equal(p.skillStats.get(name+'球获得上限几率%'),16)
  const pool=frenzyPool()
  pool.gain(0,1,1,p.skillStats)
  close(pool.read(0).full,0.16)
  const g={...skill('EvisceratePlayer'),level:17,supports:['SupportHeightenedChargesPlayer']}
  const a=eviscerateBurst(g,17,1),b=eviscerateBurst(g,17,3),mean=eviscerateBurst(g,17,1,3,pool.read(0).full)
  close(mean.strikes,0.84*a.strikes+0.16*b.strikes)
  close(mean.scale*mean.strikes,0.84*a.strikes*a.scale+0.16*b.strikes*b.scale)
})

test('变形和敌方异常条件仅改变对应抗性，条件解除恢复原值',()=>{
  const p=character(lib(route(49214,41935,60619,24721,54911,34617)))
  const q=withPassives(p,{...defaults,shapeshifted:true,maimed:true})
  for(const el of ['冰霜','火焰','闪电'])assert.equal(resistanceCap(q,el),resistanceCap(p,el)+1)
  close(q.movement.value,p.movement.value)
  const c={...defaults,cold:80,fire:40,exposeCold:false,exposeFire:false}
  const t=enemy(p,{...c,enemyFrozen:true,enemyIgnited:true})
  close(t.resist.冰霜,72)
  close(t.resist.火焰,35)
  close(enemy(p,c).resist.冰霜,75)
  close(enemy(p,c).resist.火焰,40)
})

test('魔力偷取加快缩短时长，单次总量和武器限定保持不变',()=>{
  const a=character(lib(route())),b=character(lib(route(43720)))
  for(const p of [a,b])p.skillStats.set('物理魔力偷取%',10)
  const x=hitRecovery(a,50,'主手',200,200),y=hitRecovery(b,50,'主手',200,200)
  assert.ok(x.manaRate>0)
  close(y.manaRate,x.manaRate*1.08)
  close(y.manaRate*y.manaSeconds,x.manaRate*x.manaSeconds)
  const off=character(lib(route(9762,10783,11037),[sword('双手剑')],{主手:0}))
  close(off.skillStats.get('近战打击额外距离'),0.2)
  assert.ok(off.inactive.some(t=>t.id===11037))
})

test('图腾承伤和击杀爆炸按指定基数单列，不影响本体生存',()=>{
  const p=character(lib(route(41010,4981,23935,27096)))
  const trials=evaluateTrials(p.trials,1000)
  close(trials.find(x=>x.kind==='intercept').result,150)
  close(trials.find(x=>x.kind==='explosion').result,25)
  assert.ok(trials.some(x=>x.entries[0].line.includes('放置速度')))
  assert.equal(survival(p,undefined,76,preferences({hit:1000})).lines.find(x=>x.type==='物理').taken,1000)
})

test('怒火按层数与整组阈值计算，解除后恢复原始防御，不混入固定加成',()=>{
  const p=character(lib(route(54937,52764,42660,7341,52348)))
  const c={...defaults,rageEnabled:true,rage:14}
  const q=buffed(p,c)
  for(const [k,n] of [['护甲%',14],['晕眩阈值%',28],['召唤生物攻击速度%',4],['召唤生物伤害%',14],['图腾眩晕积累%',14],['法术伤害%',28]]){
    close(q.skillStats.get(k)-(p.skillStats.get(k)??0),n)
  }
  const again=withPassives(q,{...c,rage:15})
  close(again.skillStats.get('晕眩阈值%'),30)
  close(thresholdStats(withPassives(again,defaults)).stun,thresholdStats(p).stun)
  assert.equal(p.trials.length,0)
})

test('全树职业替换、选项、条件数值、武器组隔离及最短路径回读均通过检查',()=>{
  const report=audit()
  assert.deepEqual(report.errors,[])
  assert.equal(new Set(report.rows.map(r=>r.id)).size,report.stats.nodes)
  assert.equal(report.stats.unresolvedLines,0)
  assert.ok(report.rows.filter(t=>t.trials.some(e=>e.kind==='event')).length>100)
  assert.ok(report.rows.filter(t=>t.keys.some(k=>k.startsWith('授予技能·'))).length>=90)
  assert.equal(report.rows.find(x=>x.id===23685).trials.length,2)
  assert.ok(report.rows.find(x=>x.id===23685).keys.includes('低血药剂额外瞬回%'))
  assert.ok(report.stats.routes>40000)
  assert.ok(report.rows.filter(r=>r.id===41210).length>1)
  assert.equal(report.rows.find(r=>r.id===59589).status,'已识别')
  const {statuses,coveredWithTrials,unresolved,definitions}=report.stats
  assert.equal(statuses['已识别']+statuses['起点或插槽']+coveredWithTrials+unresolved,definitions)
  for(const id of [32805,46444,49122,33400,34747,151,55131,934,59589])
    assert.ok(report.rows.some(r=>r.id===id&&r.status==='已识别'),String(id))
})

test('授予技能保留等级、消耗及冷却，不隐式触发，品质加成不写回原宝石',()=>{
  const grant=grantParams('Forge of the Molten One',76)
  assert.equal(grant.level,17)
  assert.equal(grant.values.get('基础魔力消耗'),77)
  assert.equal(grant.values.get('基础冷却（秒）'),6)
  const l=lib(route(14429,55582))
  const g={...skill('EvisceratePlayer'),quality:18}
  l.plans[0].skills.groups=[g]
  const p=character(l)
  const key='base_frenzy_charge_skip_consume_chance_%'
  assert.equal(p.loadout.groups[0],g)
  close(qualityStat(g,key,p.skillStats),10)
  assert.equal(g.quality,18)
  close(qualityStat(g,key),0)
})

test('按辅助颜色分别处理并列最多和唯一最多，不串入另一个技能组',()=>{
  const current={red:3,blue:3,green:1}
  const a=bonuses(route(30996,5332),1,undefined,current).totals
  assert.equal(a.get('禁止受暴击加成'),1)
  assert.equal(a.get('技能消耗总降%'),30)
  assert.ok(!a.has('免疫点燃')&&!a.has('免疫冰缓')&&!a.has('移动施放惩罚总降%'))
  const other=bonuses({...route(30996,5332),weapons:{30996:2}},1,undefined,{...current,green:4}).totals
  assert.equal(other.get('免疫感电%'),100)
  assert.ok(!other.has('技能消耗总降%'))
})

test('终结仅改变击杀效率与评分，单次足以击杀或只有护盾时不抬高面板',()=>{
  const l=lib(route(),[sword('双手锤')],{主手:0})
  const g=skill('LeapSlamPlayer')
  l.plans[0].skills.groups=[g]
  const c={...defaults,grade:0,targets:1,evasion:0,armour:0,life:100000,shield:0}
  const base=battle(g,character(l),c)
  const score=nodeScorer(l,c,preferences({dps:100,defence:0,travel:0}),g)(61973).single
  assert.ok(score.score>0)
  l.plans[0].route=route(61973,36341)
  const p=character(l),current=battle(g,p,c)
  close(base.total,current.total)
  assert.ok(current.ttk<base.ttk)
  close(cullThreshold(p,c,true),0.35)
  close(cullThreshold(p,{...c,grade:3},true),0.07)
  close(killEfficiency(1,0,100,1,0,.35),1)
  close(killEfficiency(0,1000,10,1,0,.35),1)
  const combo=simulateCombo(p,c,{enabled:true,steps:[makeStep([g],g)]},'cycles')
  assert.ok(combo.efficiency>1)
})

test('余震只增加自用猛击的尝试与实际伤害，必然暴击按重掷次数折减暴伤',()=>{
  const l=lib(route(),[sword('双手锤')],{主手:0})
  const g=skill('LeapSlamPlayer'),c={...defaults,armour:0,evasion:0}
  l.plans[0].skills.groups=[g]
  const run=(...ids)=>battle(g,character({...l,plans:[{...l.plans[0],route:route(...ids)}]}),c)
  const base=run(),extra=run(42275)
  close(extra.total/base.total,1.35)
  close(extra.base.hit.dps,base.base.hit.dps)
  close(run(12276).total/base.total,1.08)
  const forced=run(55135).base.hit.hands[0]
  close(forced.crit,100)
  close(forced.criticalBonus,100*2*5/105)
})

test('图腾分摊同时受实际存活池与分摊比例限制，两颗生命点只读取一次基数',()=>{
  const p=character(lib(route(41010,4981,48682)))
  const physical=extra=>survival(withPassives(p,{...defaults,...extra}),undefined,76,preferences({hit:1000})).lines[0]
  close(physical({}).taken,1000)
  close(physical({percentTotemLife:4}).taken,960)
  close(physical({totemBaseLife:50}).taken,940)
  close(physical({totemBaseLife:200}).taken,850)
  const actors=withPassives(character(lib(route(30554,3363,46365))),{...defaults,minionBaseLife:1000})
  close(actors.skillStats.get('召唤生物实际生命%'),1440)
})

test('抵御暴击、适应与夜卫仅在各自场景生效，随机转元素按三种实际抗性求期望',()=>{
  const p=character(lib(route(17029),[item('头盔',0,{护甲:1000})],{头盔:0}))
  const line=(profile,stats,hit=1000)=>survival(withPassives(profile,{...defaults,...stats}),undefined,76,preferences({hit})).lines
  close(line(p,{})[0].applied,1000)
  close(line(p,{incomingCrit:true})[0].applied,2000)
  const night=character(lib(route(14793)))
  close(line(night,{nightguardReady:true},850)[0].taken,0)
  close(line(night,{nightguardReady:true},900)[0].taken,900)
  const adapt=character(lib(route(58646,61983)))
  const fire=stats=>line(adapt,stats).find(t=>t.type==='火焰').taken
  close(fire({fireAdapt:2}),fire({})*.6)
  const move=character(lib(route(31433)))
  for(const r of move.rows)if(r.name.endsWith('抗性'))r.value=r.name==='火焰抗性'?60:0
  close(line(move,{})[0].taken,990)
})

test('护盾转魔力、施法消耗、狂怒之源的支付和自然回复',()=>{
  const l=lib(route(),[item('胸甲',0,{能量护盾:100})],{胸甲:0})
  const base=character(l)
  l.plans[0].route=route(57513)
  const p=character(l),g=skill('EvisceratePlayer')
  close(row(p,'能量护盾上限'),0)
  close(row(p,'魔力上限')-row(base,'魔力上限'),100)
  close(usage(g,p,defaults,1).cost,2*usage(g,base,defaults,1).cost)
  const angry=character(lib(route(35762)))
  const rage=comboRage(5,angry)
  rage.spend(0,5)
  close(rageRegen(angry),37*.06)
  close(rage.value(2),4.44)
  close(rage.value(30),37)
})

test('时间沙漏、冠军姿态、榴弹种类和秘术增强分别换场，不重复叠加',()=>{
  const p=character(lib(route(23537,43370,55483,38570,8867)))
  const q=withPassives(p,{...defaults,arenaMaster:true,bloodChampion:true,sandChampion:true,grenadeTypes8s:3})
  close(q.skillStats.get('技能速度%'),15)
  close(q.skillStats.get('流血加速%'),15)
  close(q.skillStats.get('全部额外火焰%'),12)
  close(q.skillStats.get('施法速度%'),15)
  assert.ok(!withPassives(q,defaults).skillStats.has('技能速度%'))
  const clock=character(lib(route(10731)))
  close(withPassives(clock,defaults).skillStats.get('技能速度%'),60)
  close(withPassives(clock,{...defaults,sandsPhase:10}).skillStats.get('技能速度%'),1)
})

test('跨行、清除、充能和技能等级试算保留上下限及前置条件',()=>{
  const run=(id,n)=>{const p=character(lib(route(id)));return evaluateTrials(p.trials,n,p).find(x=>x.kind==='event').result}
  close(run(51546,35),30)
  close(run(21206,1000),5)
  close(run(46070,11.99),2)
  close(run(46070,20),3)
  close(run(41401,19),1)
  close(run(23685,4),0)
  close(run(60267,32),10)
  close(run(27417,3),66)
  close(run(27417,4),0)
  assert.deepEqual(hollowPalm(20,149,37),{min:180,max:270,speed:1,crit:0.3})
})

test('额外职业起点和中范围基石按实际路线分配，退掉解锁点后隔空节点随之清理',()=>{
  const ranger={...emptyRoute('Ranger'),asc:'Ranger3'}
  const alt=paths(ranger,0,true).extend(16433,0,57253)
  const target=tree.get(47175).links.find(k=>tree.get(k).kind!=='start')
  assert.equal(paths(alt,0).distance.get(target),1)
  assert.ok(!refund(readRoute(paths(alt,0).extend(target)),16433).ids.includes(target))
  const druid={...emptyRoute('Druid'),asc:'Druid1'}
  const unlocked=paths(druid,0,true).extend(32905)
  const normal=paths(unlocked,0)
  const [,ks]=Object.entries(radii).find(([,v])=>normal.distance.has(v[0]))
  const from=normal.extend(ks[0]),all=paths(from,0)
  const k=Number(Object.keys(radii).find(k=>radii[k].includes(ks[0])&&all.distance.get(+k)===1&&
    paths(refund(from,32905),0).distance.get(+k)>1))
  assert.ok(k)
  assert.ok(!refund(readRoute(all.extend(k)),32905).ids.includes(k))
})

test('天赋的代价同时作用于生命、魔力、承伤和保留，单组小型加成按来源只算一次',()=>{
  const plain=character(lib(route())),hybrid=character(lib(route(30904)))
  for(const k of ['生命上限','魔力上限'])close(row(hybrid,k),Math.round(row(plain,k)*.85))
  const fire=p=>survival(p,undefined,76,preferences({hit:1000})).lines.find(r=>r.type==='火焰').taken
  close(fire(character(lib(route(58646)))),fire(plain)*.9)
  close(fire(character(lib(route(28153)))),fire(plain)*.7)
  const together=character(lib(route(30115,30554,3363)))
  close(together.totals.get('召唤生物生命上限%'),30)
  const g=skill('HeraldOfAshPlayer')
  close(groupReservation(g,character(lib(route(15044))).skillStats).total,Math.round(groupReservation(g,plain.skillStats).total/2))
  const e=skill('EvisceratePlayer')
  const levels=tree.get(60287).options.map(t=>effectiveLevel(e,character(lib({...route(60287),choices:{60287:t.id}})).skillStats)-e.level)
  assert.deepEqual(levels.sort(),[0,2,2])
})

test('额外一球、替代为满球、重复供球与未命中分开计时',()=>{
  const p=character(lib(route(63255,4681,25058,48828,26228,38532,59433)))
  const f=frenzyPool()
  f.gain(0,1,1,p.skillStats)
  const {weights}=f.read(0)
  close(weights.get(1),0.84*0.8)
  close(weights.get(2),0.84*0.2)
  close(weights.get(3),0.16)
  const metric=kind=>secondaryMetrics(p).find(t=>t.name==='从零获得 1 个'+kind+'球时期望数量').value
  close(metric('狂怒'),1.488)
  close(metric('耐力'),1.25)
  close(metric('暴击'),1.25)
  f.gain(10,1,0.5,new Map())
  close(f.read(14).chance,1)
  close(f.read(16).chance,0.5)
  close(f.read(16).weights.get(2),0.84*0.8)
  close(f.read(16).weights.get(3),1-0.84*0.8)
  assert.equal(f.read(25).count,0)
})
