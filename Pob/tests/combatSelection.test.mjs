import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {character} from '../src/character.ts'
import {defaults,ids} from '../src/battleRules.ts'
import {makeStep} from '../src/comboSteps.ts'
import {combatSelection} from '../src/combatSelection.ts'
import {skills,link} from '../src/gems.ts'
import {partsOf,minionAttack} from '../src/mechanics.ts'
import {decode} from '../src/plans.ts'

const base=character(decode(readFileSync('examples/双持测试.json','utf8')))
const profile=groups=>({...base,loadout:{...base.loadout,groups}})
const single={enabled:false,steps:[]}
const gem=id=>link(skills.get(id))

test('遍历技能库全部形态，单技能按选中形态，连招按启用步骤筛选实战选项',()=>{
  const fusion=new Set()
  let forms=0
  for(const skill of skills.values()){
    const g=link(skill),groups=[g],p=profile(groups)
    const parts=partsOf(g.id)
    forms+=parts.length
    for(let i=0;i<Math.max(1,parts.length);i++){
      const row=combatSelection(p,defaults,single,g,i)
      assert.deepEqual(row.manual,[],g.id)
      assert.equal(row.attacks,!!parts[i]?.attack&&g.id!==ids.cry,g.id)
      assert.equal(row.minions.length,Number(!!minionAttack(g.id)),g.id)
      assert.equal(row.pellets.has(g.id),skill.tags.includes('融合')&&!!parts[i]?.set.flags.includes('projectiles_can_shotgun'),g.id)
      if(row.pellets.size)fusion.add(skill.name)
    }
    const step=makeStep(groups,g)
    const combo={enabled:true,steps:[step]}
    const row=combatSelection(p,{...defaults,simple:false},combo)
    assert.equal(row.acts(g.id),!minionAttack(g.id),g.id)
    step.enabled=false
    const idle=combatSelection(p,defaults,combo,g)
    assert.ok(!idle.attacks&&!idle.melee&&!idle.ready&&!idle.pellets.size&&!idle.acts(g.id),g.id)
  }
  assert.deepEqual(fusion,new Set(['燃烧射击','碎裂弹药','永冻弩箭','震爆弹片']))
  assert.ok(forms>=skills.size)
})

test('按步骤判断沙盘，忽略备用攻击，合并同名技能的手动条件',()=>{
  const sand=gem(ids.sand),spell=gem('ArcPlayer'),copy=gem('ArcPlayer')
  const groups=[sand,spell,copy],p=profile(groups)
  const combo={enabled:true,steps:groups.map(g=>makeStep(groups,g))}
  assert.ok(!combatSelection(p,defaults,combo).sandFrenzy)
  combo.steps[0].frenzy=true
  assert.ok(combatSelection(p,defaults,combo).sandFrenzy)
  combo.steps[0].enabled=false
  const row=combatSelection(p,{...defaults,'area:ArcPlayer':12},combo)
  assert.ok(!row.attacks&&!row.sandFrenzy)
  assert.deepEqual(row.manual,[{id:spell.id,area:true,more:false,multiplier:false}])
})

test('苦痛奉献仅在当前有参战召唤物时可调',()=>{
  const offering=gem('PainOfferingPlayer'),zombie=gem('RaiseZombiePlayer'),spell=gem('ArcPlayer')
  const p=profile([offering,zombie,spell]),off={...defaults,includeMinions:false}
  assert.equal(combatSelection(p,off,single,spell).offering,undefined)
  assert.equal(combatSelection(p,off,single,zombie).offering,offering)
  assert.equal(combatSelection(p,defaults,single,spell).offering,offering)
})
