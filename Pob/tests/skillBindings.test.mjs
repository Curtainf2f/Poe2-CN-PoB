import {test} from 'node:test'
import assert from 'node:assert/strict'
import {baseline,assessSwap,damagePreview} from '../src/assessment.ts'
import {defaults,mappingDefaults} from '../src/battleRules.ts'
import {character} from '../src/character.ts'
import {makeStep,resolveStep} from '../src/comboSteps.ts'
import {captureFocus,encounter,restoreFocus} from '../src/encounter.ts'
import {emptyLoadout,link,skills} from '../src/gems.ts'
import {decode,encode} from '../src/plans.ts'
import {changeLoadout} from '../src/skillBindings.ts'

const arc=()=>link(skills.get('ArcPlayer'))
const library=plan=>({items:[],plans:[plan],active:0})
const make=groups=>({name:'测试',gear:{},skills:{...emptyLoadout(),groups,level:80}})
const change=(plan,groups)=>({...plan,...changeLoadout(plan,{...plan.skills,groups})})
const roundTrip=plan=>decode(encode(library(plan))).plans[0]

test('自动选择时提示缺少主手的具体武器组，仍有有效输出时不误报',()=>{
  const ammo=link(skills.get('FragmentationRoundsAmmoPlayer'))
  const noWeapon=character(library(make([ammo])),0,2)
  const missing=damagePreview(noWeapon,defaults)
  assert.equal(missing.dps,null)
  assert.match(missing.notice,/武器组 (II|Ⅱ).*主手武器/)
  const mixed=character(library(make([ammo,arc()])),0,2)
  const ready=damagePreview(mixed,defaults)
  assert.ok(ready.dps>0)
  assert.equal(ready.notice,'')
})

test('增删同名组和在词条库原位改组时，两个场景、隐藏连招和位移绑定都指向原组',()=>{
  const groups=[link(skills.get('RendingDashPlayer')),arc(),arc()]
  const p=make(groups)
  p.attackSkill='0-RendingDashPlayer'
  p.combat={
    boss:{focus:captureFocus(groups,groups[2],0),combo:{enabled:false,steps:[makeStep(groups,groups[1])]}},
    mapping:{combo:{enabled:true,steps:[makeStep(groups,groups[2])]}}
  }
  const appended=change(p,[...groups,arc()])
  const edited=change(appended,appended.skills.groups.map((g,i)=>i===2?{...g,level:18}:g))
  const result=roundTrip(change(edited,edited.skills.groups.slice(1)))
  const next=result.skills.groups
  assert.equal(restoreFocus(next,result.combat.boss.focus).group,next[1])
  assert.equal(resolveStep(next,result.combat.mapping.combo.steps[0]).group,next[1])
  assert.equal(resolveStep(next,result.combat.boss.combo.steps[0]).group,next[0])
  assert.equal(next[1].level,18)
  assert.equal(result.attackSkill,undefined)
  assert.equal(p.combat.boss.focus.index,2)
  const movement=change({...make([groups[1],groups[0]]),attackSkill:'1-RendingDashPlayer'},[groups[0]])
  assert.equal(movement.attackSkill,'0-RendingDashPlayer')
})

test('移除指定输出再添加相同宝石不会误接旧组，另一场景仍能试算，存档重开可重新选择',()=>{
  const groups=[arc(),arc()],p=make(groups)
  p.combat={boss:{focus:captureFocus(groups,groups[1],0)},mapping:{focus:captureFocus(groups,groups[0],0)}}
  const removed=change(p,[groups[0]])
  const plan=roundTrip(change(removed,[groups[0],arc()]))
  const lib=library(plan),next=plan.skills.groups
  const {group,choice,notice}=restoreFocus(next,plan.combat.boss.focus)
  assert.match(notice,/重新选择/)
  const profile=character(lib)
  assert.equal(damagePreview(profile,defaults,group,choice,undefined,'rounds',notice).dps,null)
  const report=encounter(profile,defaults,group,choice,false,notice)
  assert.equal(report.active,undefined)
  assert.equal(report.results.length,2)
  const base=baseline([],plan,defaults,group,choice,1,undefined,'cycles',lib)
  assert.equal(base.dps,null)
  assert.ok(base.other.dps>0)
  const result=assessSwap(base,{})
  assert.equal(result.damage,undefined)
  assert.equal(result.dual.alternate.percent,0)
  assert.ok(encounter(profile,defaults,next[0]).active.sim.total>0)
  assert.equal(baseline([],plan,mappingDefaults,next[0],0,1,undefined,'cycles',lib).other.dps,null)
})

test('停用明确选中的技能时不借用另一组秒伤，自动模式仍能正常选取',()=>{
  const groups=[{...arc(),enabled:false},arc()],profile=character(library(make(groups)))
  const missing=damagePreview(profile,defaults,groups[0])
  assert.match(missing.notice,/未启用/)
  assert.equal(missing.dps,null)
  assert.deepEqual(missing.available,[1])
  assert.ok(damagePreview(profile,defaults).dps>0)
})
