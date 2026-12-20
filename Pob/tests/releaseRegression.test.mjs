import {test} from 'node:test'
import assert from 'node:assert/strict'
import {baseline,assessSwap} from '../src/assessment.ts'
import {defaults} from '../src/battleRules.ts'
import {character} from '../src/character.ts'
import {simulateCombo} from '../src/combo.ts'
import {makeStep,resolveStep} from '../src/comboSteps.ts'
import {diagnostics} from '../src/diagnostics.ts'
import {captureFocus,restoreFocus} from '../src/encounter.ts'
import {frenzyPool,eviscerateBurst} from '../src/frenzy.ts'
import {emptyLoadout,link,skills,readLoadout} from '../src/gems.ts'
import {effectiveQuality,groupReservation} from '../src/mechanics.ts'
import {parseItem} from '../src/parser.ts'
import {emptyRoute} from '../src/passives.ts'
import {measures,preferences,survival} from '../src/rating.ts'
import {secondaryMetrics} from '../src/passiveMechanics.ts'

const route=(...ids)=>({...emptyRoute(),ids})
const gem=(id,opts)=>({...link(skills.get(id)),level:17,...opts})
const sword=parseItem('物品类别: 单手剑\n稀有度: 普通\n庇护之剑\n--------\n物理伤害: 100-100\n暴击率: 5.00%\n每秒攻击次数: 1.5\n--------\n物品等级: 1')
function build(groups=[],ids=[]){
  const plan={name:'测试',gear:{主手:0},skills:{...emptyLoadout(),groups,level:76},route:route(...ids)}
  return {plans:[plan],active:0,items:[sword]}
}
const near=(x,y)=>assert.ok(Math.abs(x-y)<1e-6,x+' ≠ '+y)

test('品质天赋只在施放组生效，切换武器和改精魂不污染存档或同名技能签名',()=>{
  const g=gem('EvisceratePlayer',{quality:18,weaponSet:2})
  const banner=gem('WarBannerReservationPlayer',{quality:20,weaponSet:2})
  const groups=[gem('EvisceratePlayer'),g,banner]
  const lib=build(groups,[55582]),plan=lib.plans[0]
  plan.route2=route(55582,45248,14429)
  const step=makeStep(groups,g),focus=captureFocus(groups,g,0)
  const p=character(lib),q=p.alternate(2)
  assert.equal(effectiveQuality(g,p.skillStats),20)
  assert.equal(effectiveQuality(g,q.skillStats),22)
  assert.equal(resolveStep(q.loadout.groups,step).group,g)
  assert.equal(restoreFocus(p.loadout.groups,focus).group,g)
  assert.equal(q.reservations.get(banner).efficiency,12)
  assert.equal(groupReservation(banner,p.skillStats).efficiency,11)
  assert.ok(secondaryMetrics(q).some(x=>x.name.includes('额外品质')))
  assert.equal(baseline(lib.items,plan,defaults,g).active.index,1)
  assert.deepEqual(readLoadout({...q.loadout,spirit:120}).groups,groups)
  assert.equal(g.quality,18)
})

test('剔骨保留概率沿用原球的到期时间，额外品质只看消耗组',()=>{
  const g=gem('EvisceratePlayer',{quality:18})
  const p=character(build([g],[55582,14429]))
  const {keep}=eviscerateBurst(g,17,1,1,0,undefined,undefined,0,p.skillStats)
  near(keep,0.1)
  const f=frenzyPool()
  f.gain(0,2,0.8,new Map())
  f.spend(keep)
  near(f.read(14).chance,0.08)
  f.gain(14,1,0.5,new Map())
  near(f.read(14).chance,0.54)
  near(f.read(15).chance,0.5)
  near(f.read(15).weights.get(3),0.08)
  assert.equal(f.read(29).chance,0)
})

test('剔骨重复至位移冷却时，耗尽狂怒球就结束该步',()=>{
  const groups=[gem('RendingDashPlayer'),gem('EngagePlayer'),gem('EvisceratePlayer')]
  const steps=groups.map(g=>makeStep(groups,g))
  steps[2].untilReady=groups[0].id
  const result=simulateCombo(character(build(groups)),{...defaults,parry:true,evasion:0,rounds:1},{enabled:true,steps})
  assert.equal(result.error,'')
  assert.equal(result.rows[2].casts,1)
  assert.equal(result.rows[2].skipped,1)
})

test('转伤只扣物理部分的固定减伤，屏障只拦截可保护部分且共用一次',()=>{
  const p=character(build())
  for(const r of p.rows)if(r.name.endsWith('抗性'))r.value=0
  const set=(k,n)=>p.skillStats.set(k,n)
  set('承伤转移',1)
  set('承受物理转火焰%',50)
  set('受物理击中减伤值%',150)
  const physical=hit=>survival(p,undefined,76,preferences({hit})).lines.find(x=>x.type==='物理')
  near(physical(200).taken,100)
  near(physical(1000).taken,850)
  const life=p.rows.find(r=>r.name==='生命上限').value
  near(physical(1000).limit,life+150)
  set('巫术屏障%',100)
  p.rows.find(r=>r.name==='闪避值').value=1000
  near(physical(200).instantLife,0)
  near(physical(1000).instantLife,550)
  near(physical(1000).limit,life+150+300)
  set('承受物理转火焰%',100)
  near(physical(1000).limit,life+300)
  near(physical(100).pool,life+300)
})

test('跑图位移绑定副武器组时也读取刷图条件，主武器组没有条件天赋也不丢失',()=>{
  const g=gem('RendingDashPlayer',{weaponSet:2})
  const lib=build([g]),plan=lib.plans[0],o=preferences({attackSkill:'0-'+g.id})
  lib.mappingConditions={...defaults,scene:'mapping',lowLife:true}
  const start=baseline(lib.items,plan,{...defaults,lowLife:false},g,0,1,undefined,'cycles',lib)
  const p=start.before
  const dash=()=>measures(p,p.gear,lib.items,start,o).travel.dash
  const normal=dash()
  assert.ok(normal>0)
  for(const stat of ['攻击速度','冷却回复速度'])
    p.alternate(2).conditional.push({id:0,name:'低血加速',key:'lowLife',stat,value:50})
  assert.ok(dash()>normal)
})

test('计分核对同时列出两场景中的独立天赋试算',()=>{
  const lib=build([],[41010,4981,23935,27096])
  const start=baseline(lib.items,lib.plans[0],defaults,undefined,0,1,undefined,'cycles',lib)
  const report=diagnostics(start,assessSwap(start,start.before.gear))
  assert.equal(report.length,2)
  for(const {findings} of report)assert.ok(findings.some(r=>r.reason.includes('独立试算')))
})
