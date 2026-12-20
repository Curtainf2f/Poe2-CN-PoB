import {test} from 'node:test'
import assert from 'node:assert/strict'
import {emptyLoadout,link,skills} from '../src/gems.ts'
import {parseItem} from '../src/parser.ts'
import {emptyRoute} from '../src/passives.ts'
import {character} from '../src/character.ts'
import {defaults,buffed,enemy,ids} from '../src/battleRules.ts'
import {armourAndAilments,battle} from '../src/battle.ts'
import {skillRotation,parryDuration,parryMore} from '../src/skillRotation.ts'
import {simulateCombo} from '../src/combo.ts'
import {comboHits} from '../src/comboHits.ts'
import {makeStep} from '../src/comboSteps.ts'
import {eviscerateBurst} from '../src/frenzy.ts'
import {buffExpiryRate,secondaryMetrics} from '../src/passiveMechanics.ts'

const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,a+' ≠ '+b)
const sword=extra=>parseItem('物品类别: 单手剑\n稀有度: 普通\n庇护之剑\n--------\n物理伤害: 100-100\n暴击率: 5.00%\n每秒攻击次数: 1.5\n--------\n物品等级: 1'+extra)
const greentusk=sword('\n{ 基底词缀 }\n被招架额外持续 +2 秒\n{ 显式词缀 }\n副手装备时，迅猛突刺击中时会施加被招架\n主手装备时，击中时不会移除被招架减益')
const gem=(id,weaponSet,supports)=>({...link(skills.get(id)),level:16,weaponSet,supports})
function setup(tip=[],blade=[],nodes=[],second=[]){
  const groups=[gem('EngagePlayer',2,tip),gem('EvisceratePlayer',1,blade)]
  const plan={name:'两键',gear:{主手:0},route:{...emptyRoute(),ids:nodes},weapon2:{主手:1,副手:2},route2:{...emptyRoute(),ids:second},
    skills:{...emptyLoadout(),level:76,groups}}
  const p=character({items:[sword(''),greentusk,greentusk],plans:[plan],active:0})
  const steps=groups.map(g=>makeStep(groups,g))
  const run=(c={})=>simulateCombo(p,{...defaults,evasion:0,armour:0,targets:1,rounds:1,...c},{enabled:true,steps})
  return {groups,p,steps,run}
}
test('手动被招架只增加起手伤害，剔骨使用二组 83% 强度，过期不回退到手动值',()=>{
  const {p,run,groups,steps}=setup([],[],[32805],[46444,57039,11037,14572,41770,33080,43254,33400])
  const trigger=p.alternate(2)
  near(parryDuration(trigger),8.05)
  near(parryMore(trigger),83)
  const a=run({targets:5,rounds:10}),b=run({targets:5,rounds:10,parry:true})
  assert.equal(b.error,'')
  assert.ok(b.rows[0].damage>a.rows[0].damage)
  for(const key of ['damage','mainDamage','casts','elapsed'])near(a.rows[1][key],b.rows[1][key])
  near(b.rows[1].casts,10)
  const c={...defaults,parry:true,level:1,armour:0,evasion:0,targets:5}
  const log=[]
  const state=comboHits(p,c,(_,main,_i,_g,_o,pack)=>log.push({main,other:pack-main}))
  const jab=skillRotation(groups[0],trigger,c,0,true).streams
  const cached=skillRotation(groups[1],p,c,0,true).streams
  state.strike(1,cached,p)
  state.strike(0,jab,trigger)
  state.advance(7)
  state.strike(0,jab,trigger)
  state.advance(9)
  state.strike(1,cached,p)
  state.advance(16)
  state.strike(1,cached,p)
  near(log[0].main,log[4].main*1.5)
  near(log[3].main,log[4].main*1.83)
  near(log[3].other,log[4].other)
  assert.equal(state.parried,false)
  const combo={enabled:true,steps}
  const cycles=parry=>simulateCombo(p,{...c,parry,rounds:10},combo,'cycles')
  near(cycles(true).dps,cycles(false).dps)
})

test('击败威吓与手动威吓取有效的最高值，超出存在范围保留手动比例',()=>{
  const {p,groups}=setup([],[],[46444])
  const all=[...groups,gem(ids.cry,1,[])]
  const q={...p,loadout:{...p.loadout,groups:all}}
  const combo={enabled:true,steps:[makeStep(all,groups[1])]}
  const calc=(opts={})=>{
    const c={...defaults,level:1,targets:1,recent:true,armour:0,evasion:0,rounds:3,...opts}
    return simulateCombo(q,c,combo).dps
  }
  const raw=calc({recent:false}),full=calc()
  near(full,1.1*raw)
  for(const intimidateEffect of [0,50,100])near(calc({intimidate:true,intimidateEffect}),full)
  near(calc({intimidate:true,intimidateEffect:50,distance:12}),raw*1.05)
})

test('手动致盲不会消除沙暴斩自身反射，外部致盲也不凭空触发反射',()=>{
  const sand=gem(ids.sand,1,[]),blade=gem('EvisceratePlayer',1,[])
  const {p}=setup([],[],[32721,25619])
  const safe=setup([],[],[32721]).p
  const check=(g,enemyBlinded,q=p,highAlert=false)=>
    battle(g,q,{...defaults,enemyBlinded,evasion:2400,grade:3,highAlert}).base
  near(check(sand,false).accuracy,check(sand,true).accuracy)
  assert.ok(check(sand,true).accuracy<check(sand,true,safe).accuracy)
  near(check(blade,true).accuracy,check(blade,true,safe).accuracy)
  near(check(sand,true,p,true).blind,0)
})

test('狂怒 III 只在关联的突刺命中时回怒，跨组保留，满怒取消加速',()=>{
  const {run,groups,p}=setup(['SupportRagePlayerThree'])
  const c={...defaults,evasion:0,rageEnabled:true,dynamicRage:true,rage:0}
  const speed=rage=>skillRotation(groups[0],buffed(p.alternate(2),{...c,rage}),c,0,true).hit.speed
  near(speed(29)-speed(30),10)
  const first=run(c)
  assert.equal(first.error,'')
  near(first.rage.end,5)
  near(first.rage.average,2.5)
  const miss=run({...c,evasion:100000})
  assert.ok(miss.rage.end>0&&miss.rage.end<5)
  near(run({...c,rounds:9}).rage.end,30)
  near(setup().run(c).rage.gains,0)
  assert.ok(first.rows[1].damage>setup().run(c).rows[1].damage)
})

test('近战 II 在护甲前逐次计算，1 米内全额，3.5 米外归零',()=>{
  const {groups,p}=setup([],['SupportCloseCombatPlayerTwo'])
  function raw(distance){
    const c={...defaults,distance}
    const stream=skillRotation(groups[1],p,c,0,true).streams[0]
    return armourAndAilments(stream,p,c,enemy(p,c),0).byType.get('物理').raw
  }
  near(raw(0)/raw(4),1.3)
  near(raw(1)/raw(3.5),1.3)
  near(raw(2.25)/raw(4),1.15)
})

test('先祖召唤 II 按三秒间隔触发，独立半伤，单目标与怪群分别结算',()=>{
  const {run,groups,p}=setup(['SupportAncestralCallPlayerTwo'])
  const single=run(),off=run({ancestorHits:0}),pack=run({targets:5})
  near(single.rows[0].damage,2*off.rows[0].damage)
  near(pack.rows[0].mainDamage,off.rows[0].damage)
  near(pack.rows[0].damage,2*off.rows[0].damage)
  near(single.rows[1].damage,off.rows[1].damage)
  const check=run({rounds:9})
  let next=0
  for(const x of check.timeline.filter(x=>x.index===0)){
    const ready=x.start+1e-8>=next
    assert.equal(x.label.includes('先祖召唤'),ready)
    if(ready)next=x.start+3
  }
  const action=skillRotation(groups[0],p.alternate(2),defaults,0)
  assert.ok(action.streams.some(s=>s.strikeScale===0.5))
})

test('剔骨按本次击杀稀有度追加，不受近期击杀或强化能量球翻倍影响',()=>{
  const {run,groups}=setup([],['SupportHeightenedChargesPlayer'])
  const kills={eviscerateNormal:4,eviscerateMagic:1,eviscerateRare:1}
  const b=eviscerateBurst(groups[1],16,3,3,0,kills)
  near(b.strikes,11.25+9)
  near(b.radius,9.6)
  near(b.scale*b.strikes,0.75*18*1.425+0.25*27*1.65)
  near(eviscerateBurst(groups[1],16,3,3,0,{...kills,eviscerateNormal:20}).radius,12)
  const base=run({killsRecently:9,kills:12}),more=run(kills)
  assert.match(base.timeline[1].label,/11\.25 次/)
  assert.match(more.timeline[1].label,/20\.25 次/)
  assert.ok(more.rows[1].elapsed>base.rows[1].elapsed)
  assert.ok(more.rows[1].damage>base.rows[1].damage)
  assert.doesNotMatch(run({...kills,'hits:EvisceratePlayer':2}).timeline[1].label,/击杀追加/)
})

test('鏖战不息按所在组减慢自身增益消减，不延长旗帜、敌方减益或已过去的时间',()=>{
  const {p}=setup([],[],[19442])
  assert.equal(p.extra.some(e=>e.id===19442),false)
  near(buffExpiryRate(p.skillStats),0.9)
  near(secondaryMetrics(p).find(m=>m.name==='自身限时增益持续时间比例').value,111.1111)
  const h=comboHits(p,defaults,()=>{})
  for(const kind of ['战旗','伤害总增','敌人承伤提高'])h.apply(0,kind,10,9)
  h.advance(5,p)
  h.advance(9,p.alternate(2))
  assert.ok(h.has('伤害总增'))
  assert.equal(h.has('战旗'),false)
  assert.equal(h.has('敌人承伤提高'),false)
  h.advance(9.5,p.alternate(2))
  assert.equal(h.has('伤害总增'),false)
})

test('剔骨按供球组额外球、消耗组翻倍计算，达到球上限后不会虚增伤害',()=>{
  const use=(a,b,supports=[])=>setup([],supports,a,b).run().rows[1]
  const ordinary=use([],[])
  near(use([],[63255]).damage,ordinary.damage)
  near(use([63255],[21537]).damage,ordinary.damage)
  const more=use([],[21537,63255])
  assert.ok(more.damage>ordinary.damage)
  assert.ok(more.elapsed>ordinary.elapsed)
  near(use([],[23508]).damage,ordinary.damage)
  const double=use([23508],[])
  assert.ok(double.damage>ordinary.damage)
  const both=use([23508],[],['SupportHeightenedChargesPlayer'])
  assert.ok(both.damage>double.damage)
  const run=setup([],['SupportHeightenedChargesPlayer'],[23508],[21537,63255]).run({eviscerateNormal:1})
  assert.match(run.timeline[1].label,/3 或 4 球/)
  // 3.2 charges × 3 strikes × (1 + 50% + 25%), plus one normal kill.
  assert.match(run.timeline[1].label,/17\.8 次期望打击/)
})
