import {test} from 'node:test'
import assert from 'node:assert/strict'
import {parseItem} from '../src/parser.ts'
import {character} from '../src/character.ts'
import {link,skills,emptyLoadout} from '../src/gems.ts'
import {emptyRoute} from '../src/passives.ts'
import {battle,armourAndAilments,mitigatedPhysical} from '../src/battle.ts'
import {defaults,mod,withPassives} from '../src/battleRules.ts'
import {skillRotation} from '../src/skillRotation.ts'
import {defaultCombo,makeStep} from '../src/comboSteps.ts'
import {simulateCombo} from '../src/combo.ts'
import {nodeScorer} from '../src/treePlanning.ts'
import {comboRage} from '../src/comboRage.ts'
import {preferences} from '../src/rating.ts'
import {ignites} from '../src/ignite.ts'
import {incendiary,rapid,oil} from '../src/crossbow.ts'

const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-7,a+' ≠ '+b)
const settings={...defaults,distance:2,seconds:15,rounds:12,evasion:0,armour:500,threshold:1000}
function setup({mods=[],nodes=[],reload=true,crit=0,lightning=false}={}){
  const main=parseItem(['物品类别: 战弩','稀有度: 稀有','样本','合金战弩','--------','物理伤害: 33-86',
    '火焰伤害: 11-24',...lightning?['闪电伤害: 1-9']:[],'暴击率: '+crit+'%','每秒攻击次数: 1.65',
    ...reload?['装填时间: 0.70']:[],'--------','{ 传奇属性 }',...mods].join('\n'))
  const groups=[incendiary,oil,rapid].map(id=>({...link(skills.get(id)),level:10}))
  const [shot,grenade,fast]=groups
  const plan={name:'地炼',gear:{主手:0},route:{...emptyRoute(),ids:nodes},skills:{...emptyLoadout(),level:43,groups}}
  const p=character({active:0,items:[main],plans:[plan]})
  const fire=(c={},g=shot)=>battle(g,p,{...settings,...c})
  const combo=(steps,c={},timing='rounds')=>simulateCombo(p,{...settings,...c},
    {enabled:true,steps:steps.map(([g,repeat=1])=>({...makeStep(groups,g),repeat}))},timing)
  return {p,shot,grenade,fast,fire,combo,groups,library:{active:0,items:[main],plans:[plan]}}
}

test('燃烧射击按融合后的一次击中计算护甲、易燃、点燃强度和时长，保留单碎片面板',()=>{
  const {p,shot,fire}=setup()
  shot.supports=['SupportElementalArmamentPlayerTwo','SupportIgnitePlayer','SupportDeadlyIgnitesPlayerTwo']
  p.skillStats.set('点燃加速%',32).set('伤害型异常持续时间%',15).set('点燃强度%',24).set('易燃强度%',165)
  const r=skillRotation(shot,p,settings,0,true)
  assert.equal(r.streams.length,1)
  const s=r.streams[0]
  assert.equal(s.attempts,1)
  assert.equal(s.pellets,10)
  const mean=el=>{const v=s.hand.ranges.find(r=>r.element===el);return (v.min+v.max)/2}
  const h=armourAndAilments(s,p,settings,r.target,0)
  near(h.byType.get('物理').dealt,mitigatedPhysical(mean('物理')*10,500))
  near(h.flammable,mean('火焰')*10/1000*0.2*4*1.3*2.65)
  near(h.ignite,mean('火焰')*10*0.2*1.24*1.75*3*1.52)
  near(h.igniteSeconds,5*1.15*4/(3*1.52))
  const half=fire({['hits:'+shot.id]:5}).base
  assert.equal(half.hit.average,r.hit.average)
  near(half.ammo.igniteSeconds,5*1.15*2.5/(3*1.52))
  assert.equal(fire({['hits:'+shot.id]:42}).base.ammo.pellets,10)
  shot.quality=20
  near(fire().base.ammo.igniteSeconds,5*(1.15+1.5)*4/(3*1.52))
  shot.supports=['SupportElementalFocusPlayer']
  assert.equal(fire().ignite,0)
})

test('单轮自动结算点燃和燃烧油面，重叠时间不重复计入，忽略旧观察设置',()=>{
  const {p,grenade,shot,combo,fire}=setup()
  grenade.supports=['SupportElementalFocusPlayer']
  const run=()=>combo([[grenade],[shot]],{rounds:1,afterSeconds:60},'cycles')
  const tail=run()
  assert.ok(tail.ignite>0)
  assert.deepEqual(tail.rows.map(r=>r.casts),[1,1])
  const actionEnd=tail.timeline.at(-1).end
  const oilEnd=tail.timeline[0].end+skillRotation(grenade,p,settings,0,true).streams[0].oil.seconds
  near(tail.seconds,Math.max(oilEnd,actionEnd+fire().base.ammo.igniteSeconds))
  near(tail.cycle.afterSeconds,tail.seconds-actionEnd)
  near(tail.cycle.averageDamage,tail.damage)
  near(tail.dps,tail.damage/tail.seconds)
  p.skillStats.set('点燃加速%',300)
  near(run().seconds,Math.max(oilEnd,actionEnd+fire().base.ammo.igniteSeconds))
  near(combo([[shot]],{rounds:1}).cycle.afterSeconds,fire().base.ammo.igniteSeconds)
  shot.supports=['SupportElementalFocusPlayer']
  near(run().cycle.afterSeconds,0)
})

test('满匣起手，射击与装填分开计时、消耗射击魔力，空匣后再装填',()=>{
  const {p,shot,fire,combo}=setup({lightning:true,crit:5})
  const r=fire()
  near(r.base.hit.time,0.606)
  near(r.base.use.requested,1/1.306)
  assert.equal(r.base.use.cost,16)
  assert.equal(r.base.ammo.shots,12)
  assert.equal(r.base.ammo.reloads,11)
  near(r.base.attempts,12/15)
  const replay=combo([[shot]],{},'window')
  near(replay.dps,r.total)
  near(replay.ignite,r.ignite)
  near(replay.igniteUptime,r.base.ammo.igniteUptime)
  assert.equal(replay.rows[0].reloads,11)
  // The window ends 28 ms into the next reload. It costs time but grants no bolt.
  near(replay.rows[0].reloadSeconds,11*0.7+0.028)
  assert.match(replay.unfinished,/装填/)
  assert.equal(fire({seconds:0.5}).total,0)
  assert.equal(fire({seconds:1.91}).base.ammo.shots,1)
  assert.equal(fire({seconds:1.912}).base.ammo.shots,2)
  near(combo([[shot]],{},'cycles').seconds,12*1.306)
  near(battle(shot,p,settings,0,true).base.use.rate,1/1.306)
})

test('装填速度叠加攻速，双管、额外弩箭、战弩基底与专精各自生效',()=>{
  const {shot,p,fire}=setup({mods:['装填速度提高 40%','额外装填一支弩箭'],nodes:[64119,49122]})
  p.skillStats.set('攻击速度%',20)
  near(fire().base.ammo.reload,0.7/2)
  near(fire().base.ammo.igniteSeconds,5*4/3*1.2)
  shot.supports=['SupportDoubleBarrelPlayerTwo']
  assert.equal(fire().base.ammo.capacity,3)
  near(fire().base.ammo.reload,0.7/2/0.8)
  const b=setup({reload:false})
  b.shot.supports=['SupportNimbleReloadPlayer']
  near(b.fire().base.ammo.reload,0.7/1.6)
  assert.equal(b.fire().base.ammo.estimated,false)
})

test('切换弹药后才会被动装填，快速射击的射速倍率不影响装填，每 5 发强化一次点燃',()=>{
  const {shot,fast,fire,combo}=setup()
  const rapidFire=fire({},fast)
  assert.equal(rapidFire.base.ammo.capacity,100)
  assert.equal(rapidFire.base.use.cost,4)
  near(rapidFire.base.ammo.reload,0.7)
  assert.ok(fire({seconds:60,manaLimited:true},fast).base.ammo.shots<fire({seconds:60},fast).base.ammo.shots)
  const short=combo([[shot],[fast,5],[shot,2]],{rounds:1})
  assert.equal(short.rows[2].heated,1)
  assert.equal(short.rows[2].reloads,2)
  const long=combo([[shot],[fast,8],[shot]],{rounds:1})
  assert.equal(long.rows[2].reloads,0)
  assert.equal(long.rows[2].heated,1)
})

test('地炼固定辅助禁止快速射击和黏油抢火，保留蓄热、强化点燃及油面附伤',()=>{
  const {shot,fast,grenade,combo}=setup()
  const play=()=>combo([[grenade],[fast,10],[shot,2]],{rounds:1})
  const risky=play()
  assert.equal(risky.notes.filter(n=>n.includes('抢火风险')).length,2)
  for(const g of [fast,grenade])g.supports=['SupportElementalFocusPlayer']
  const safe=play()
  assert.ok(!safe.notes.some(n=>n.includes('抢火风险')))
  assert.equal(safe.rows[1].igniteDamage,0)
  assert.equal(safe.rows[0].igniteDamage,safe.rows[0].oilDamage)
  assert.equal(safe.rows[2].heated,2)
  assert.ok(safe.rows[2].igniteDamage>0&&safe.oilDps>0)
  shot.supports=['SupportElementalFocusPlayer']
  const none=play()
  assert.ok(none.notes.some(n=>n.includes('点火失败')))
  assert.equal(none.ignite,0)
})

test('易燃独立到期，包含本次击中，弱点燃只在强点燃结束后生效',()=>{
  const f=ignites()
  const h={flammable:0.5,igniteSeconds:3,igniteNormal:100,igniteCritical:200,crit:0,critical:2,criticalMean:1,accuracy:1}
  near(f.strike(0,0,h),0.5)
  near(f.strike(1,1,{...h,igniteNormal:40}),1)
  const totals=[0,0]
  near(f.tick(1,5,1,(i,d)=>{totals[i]+=d}),3)
  near(totals[0],100)
  near(totals[1],80)
  near(f.flammability(8),0.5)
  near(f.flammability(9),0)
})

test('油面分项只统计重叠区间，点燃可由油面延续，附伤只算一次',()=>{
  const f=ignites()
  f.strike(0,0,{flammable:1,igniteSeconds:3,igniteNormal:100,igniteCritical:200,crit:0,critical:2,criticalMean:1,accuracy:1})
  const amounts=[0,0,0]
  const add=(_,v,bonus,onOil)=>{amounts[bonus?2:onOil?1:0]+=v}
  f.tick(0,1,1,add)
  f.oil(1,1,4,15)
  f.tick(1,6,1,add)
  assert.deepEqual(amounts,[100,400,60])
  const g=ignites()
  g.oil(0,1,1,15)
  g.strike(0,0,{flammable:1,igniteSeconds:3,igniteNormal:100,igniteCritical:200,crit:0,critical:2,criticalMean:1,accuracy:1})
  g.tick(0,3,1,add)
  assert.deepEqual(amounts,[300,500,75])
})

test('只踩油的假设分支接火刷新、过池保留首火、附伤不滚入下一池、断开后熄灭',()=>{
  const f=ignites()
  const h={flammable:1,igniteSeconds:0.5,igniteNormal:100,igniteCritical:200,crit:0,critical:2,criticalMean:1,accuracy:1}
  f.oil(0,0,3,15)
  f.strike(2,1,h)
  f.strike(2.1,2,{...h,igniteNormal:800})
  f.tick(2,4,0.5,()=>{})
  assert.deepEqual(f.relay.result(2),{sourceRawDps:100,bonusRawDps:15,totalRawDps:115,uptime:1})
  f.relay.reset()
  f.oil(4,0,3,5)
  f.tick(4,7,1,()=>{})
  assert.deepEqual(f.relay.result(3),{sourceRawDps:100,bonusRawDps:5,totalRawDps:105,uptime:1})
  f.relay.reset()
  f.oil(7,0,3,100)
  f.tick(7,8,1,()=>{})
  near(f.relay.result(1).totalRawDps,0)
})

test('先点燃再铺油，暴击与普通点燃互斥，未点燃的概率分支可以补火',()=>{
  const f=ignites()
  const h={flammable:1,igniteSeconds:1,igniteNormal:100,igniteCritical:200,crit:0.5,critical:2,criticalMean:1.5,accuracy:0.5}
  f.strike(0,1,h,1,1)
  f.oil(0.1,0,3,10)
  f.tick(0.1,1.1,1,()=>{})
  near(f.relay.result(1).sourceRawDps,75)
  near(f.relay.result(1).bonusRawDps,5)
  f.relay.reset()
  f.strike(1.1,2,{...h,accuracy:1,crit:0,criticalMean:1})
  f.tick(1.1,2.1,1,()=>{})
  near(f.relay.result(1).totalRawDps,135)
})

test('速效毒素加快点燃，损耗分支增加幅度和持续时间，已有异常才提高击中伤害',()=>{
  const strike=nodes=>{
    const {p,shot}=setup({nodes})
    const r=skillRotation(shot,p,settings,0,true)
    assert.deepEqual(p.extra,[])
    return {p,hit:armourAndAilments(r.streams[0],p,settings,r.target,0)}
  }
  const base=strike([]).hit
  const fast=[36298,8510,13030,55]
  const first=strike(fast).hit
  near(first.ignite/base.ignite,1.1*1.22)
  near(first.igniteSeconds/base.igniteSeconds,1/1.22)
  const {p,hit}=strike([...fast,40918,1773,51213])
  near(hit.ignite/base.ignite,1.2*1.22)
  near(hit.igniteSeconds/base.igniteSeconds,1.25/1.22)
  assert.equal(mod(withPassives(p,settings),'击中伤害%'),0)
  assert.equal(mod(withPassives(p,{...settings,enemyAilment:true}),'击中伤害%'),30)
})

test('狱火与已有火伤加算，怒火的攻击总增对火种和油面附伤各生效一次',()=>{
  // Run the explicit modifiers through the same per-hit rounding and ignition rolls.
  const actual=setup({nodes:[32932]}),expected=setup()
  actual.p.skillStats.set('火焰伤害%',200)
  expected.p.skillStats.set('火焰伤害%',230).set('攻击伤害总增%',30)
  const burn=({grenade,shot,combo},c)=>combo([[grenade],[shot]],c).oilBurn.connectedFirstIgnite
  const full=burn(actual,{rageEnabled:true,rage:30})
  assert.ok(full.sourceRawDps>0&&full.bonusRawDps>0)
  assert.deepEqual(full,burn(expected,{}))
})

test('地炼连招只计一次油面附加，曝露不与常驻来源叠加，禁止点燃时不凭空起火',()=>{
  const {p,groups,grenade,shot,combo}=setup()
  const preset=defaultCombo(groups)
  assert.deepEqual(preset.steps.map(s=>s.skill.id),[oil,incendiary])
  const play=c=>combo([[grenade],[shot]],c)
  const base=play({})
  assert.equal(base.rows[0].reloads,0)
  assert.equal(base.rows[1].reloads,11)
  assert.ok(base.ignite>base.oilDps&&base.oilDps>0)
  assert.ok(base.oilBurn.sourceDps>0&&base.oilBurn.totalDps<=base.ignite+1e-6)
  near(base.oilBurn.totalDps,base.oilDps+base.rows.reduce((n,r)=>n+r.sourceIgniteOnOil,0)/base.seconds)
  near(base.ignite*base.seconds,base.rows.reduce((n,r)=>n+r.igniteDamage,0))
  near(base.damage,base.rows.reduce((n,r)=>n+r.damage,0))
  assert.ok(play({disableAutoExposure:true}).ignite<base.ignite)
  near(play({exposeFire:true}).ignite,base.ignite)
  assert.ok(play({['hits:'+shot.id]:3}).dps<base.dps)
  p.skillStats.set('无法点燃',1)
  assert.equal(play({}).ignite,0)
  assert.equal(play({}).oilDps,0)
  assert.equal(play({}).oilBurn.connectedFirstIgnite.totalRawDps,0)
})

test('武器组Ⅱ积攒的热度可在首轮切到Ⅰ消耗，切回Ⅱ不能重复消耗',()=>{
  const {fast,grenade,shot,combo,groups}=setup()
  fast.weaponSet=grenade.weaponSet=2
  shot.weaponSet=1
  const second={...shot,weaponSet:2}
  groups.push(second)
  const {rows}=combo([[fast,5],[grenade],[shot],[second]],{rounds:1})
  assert.deepEqual(rows.map(r=>r.mode),[2,2,1,2])
  assert.deepEqual(rows.map(r=>r.heated),[0,0,1,0])
})

test('危险距离只对实际消耗热度的一发附加火焰，影响击中和点燃，不改变后续未蓄热的射击',()=>{
  function play(nodes,repeat){
    const {p,shot,fast,combo}=setup({nodes})
    fast.supports=['SupportElementalFocusPlayer']
    assert.ok(!p.extra.some(e=>e.id===64326))
    return combo([[fast,repeat],[shot],[shot]],{rounds:1}).rows
  }
  const cold=play([],4),low=play([64326],4)
  near(cold[1].damage,low[1].damage)
  const base=play([],5),hot=play([64326],5)
  assert.equal(hot[1].heated,1)
  assert.equal(hot[2].heated,0)
  near(hot[0].damage,base[0].damage)
  assert.ok(hot[1].igniteDamage>base[1].igniteDamage)
  assert.ok(hot[1].damage-hot[1].igniteDamage>base[1].damage-base[1].igniteDamage)
  near(hot[2].damage-hot[2].igniteDamage,base[2].damage-base[2].igniteDamage)
})

test('伤口凝结独立放大油面，保留爆炸半径和秒伤，连招按范围权重评分',()=>{
  const a=setup(),b=setup({nodes:[9290]})
  for(const x of [a,b])x.grenade.supports=['SupportMagnifiedAreaPlayerTwo']
  const before=a.fire({},a.grenade),after=b.fire({},b.grenade)
  assert.ok(before.area>1)
  near(after.area,before.area*1.2)
  near(after.base.range.hitScale,before.area)
  assert.ok(after.base.range.radius>before.base.range.radius)
  assert.equal(a.fire().area,b.fire().area)
  const play=x=>x.combo([[x.grenade],[x.shot]])
  near(play(b).dps,play(a).dps)
  near(play(b).area,play(a).area*1.2)
  const score=(x,area)=>nodeScorer(x.library,settings,preferences({dps:100,area,mappingShare:0,travel:0,defence:0}),
    undefined,0,defaultCombo(x.groups))(9290).single.score
  near(score(a,0),0)
  near(score(a,25),5)
  near(score(b,100),100*(1/1.2-1))
})

test('动态怒火仅在产生怒火的击中后生效，同次点燃合并回怒，保留衰减与间隔',()=>{
  const x=setup({nodes:[29372,7720,14205]})
  const tracker=comboRage(0,x.p)
  tracker.hit(0,x.p,1,0)
  near(tracker.value(0),0)
  tracker.hit(1,x.p,0,1)
  tracker.hit(1.49,x.p,0,1)
  near(tracker.value(5),2*.96+30*.04)
  near(tracker.value(5.2),1*.96+29*.04)
  near(tracker.value(12),0)
  const play=(y,rounds)=>y.combo([[y.shot]],{rageEnabled:true,dynamicRage:true,rage:0,rounds})
  const base=setup({nodes:[7720,14205]})
  near(play(x,1).dps,play(base,1).dps)
  assert.ok(play(x,10).dps>play(base,10).dps)
  assert.ok(play(x,10).rage.gains<=10)
  assert.equal(play(setup({nodes:[29372]}),10).rage.average,0)
})

test('旧手感权重不再给掷弹冷却额外加分，未模拟的怒火触发单列提示',()=>{
  const {library,shot}=setup()
  const opts=preferences({comfort:100,grenadeComfort:100})
  assert.deepEqual(opts,preferences({}))
  const score=nodeScorer(library,settings,opts,shot)
  assert.ok(score(17026).single.score>0)
  near(nodeScorer(library,settings,preferences({mappingShare:0}),shot)(17026).single.score,0)
  const run=x=>x.combo([[x.grenade],[x.shot]])
  assert.ok(run(setup({nodes:[17026]})).seconds<run(setup()).seconds)
  assert.match(score(29372).single.omitted.join(),/4%.*怒火/)
  library.plans[0].route.ids=[29372]
  assert.match(nodeScorer(library,settings,opts,shot)(29372).single.omitted.join(),/4%.*怒火/)
})

test('危险距离加点评分只在连招消耗热度时获得额外火伤，退点以加点后为基准',()=>{
  const {library,groups,fast,shot}=setup()
  const opts=preferences({dps:100,area:0,mappingShare:0,travel:0,defence:0})
  const score=(n)=>nodeScorer(library,{...settings,rounds:1},opts,undefined,0,
    {enabled:true,steps:[{...makeStep(groups,fast),repeat:n},makeStep(groups,shot)]})(64326).single.score
  near(score(4),0)
  const gain=score(5)
  assert.ok(gain>0)
  library.plans[0].route.ids=[64326]
  near(score(4),0)
  assert.ok(score(5)<0)
})

test('高爆和集束榴弹消耗热度，技能自带额外火伤与危险距离加算，下一发不重复消耗',()=>{
  for(const id of ['ExplosiveGrenadePlayer','ClusterGrenadePlayer']){
    function play(nodes,n,extra=0){
      const {p,fast,shot,grenade,combo}=setup({nodes})
      p.skillStats.set('全部额外火焰%',extra)
      Object.assign(grenade,link(skills.get(id)),{level:10})
      for(const g of [fast,shot,grenade])g.supports=['SupportElementalFocusPlayer']
      const result=combo([[fast,n],[grenade],[shot]],{rounds:1})
      assert.ok(!result.error,result.error)
      assert.equal(result.rows[1].heated,n===5?1:0)
      assert.equal(result.rows[2].heated,0)
      return result.rows[1].damage
    }
    const cold=play([],4),base=play([],5),hot=play([64326],5)
    assert.ok(base>cold)
    // Attack range endpoints are rounded after all gains are added.
    near(base,play([],4,50))
    near(hot,play([],4,65))
  }
})
