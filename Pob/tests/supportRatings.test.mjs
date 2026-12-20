import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {JSDOM} from 'jsdom'
import {decode,encode,sceneConditions,storageKey,trialLibrary} from '../src/plans.ts'
import {defaultCombo,makeStep,resolveStep} from '../src/comboSteps.ts'
import {captureFocus,restoreFocus} from '../src/encounter.ts'
import {calculate} from '../src/gearCalculations.ts'
import {scenePreferences} from '../src/rating.ts'
import {link,skills,supports,supportChange,readLoadout} from '../src/gems.ts'
import {editSkillGroup} from '../src/supportRatings.ts'

const example=()=>decode(readFileSync('examples/技能对比示例.json','utf8'))
const speed='SupportRapidCastingPlayer',upgrade=speed+'Two'
function preview(library,options={}){
  const plan=library.plans[library.active],c=sceneConditions(library)
  const {groups,mode}=plan.skills,view=plan.combat?.[c.scene]
  const {group,choice}=restoreFocus(groups,view?.focus)
  return calculate('supports',structuredClone({library:trialLibrary(library),group,choice,c,mode,
    combo:view?.combo??defaultCombo(groups),opts:scenePreferences(library.weights,c.scene),index:0,...options}))
}

test('辅助试算与原组比较，区分新增、同系列升级、移除和未完整计入，满孔也可原位替换',()=>{
  const l=example(),original=encode(l)
  const add=preview(l)
  assert.ok(!add.candidates.has(upgrade))
  assert.ok(add.candidates.get('SupportControlledDestructionPlayer').recommended)
  assert.ok(add.removals[0].rating.score<0)
  const swap=preview(l,{replace:0})
  const r=swap.candidates.get(upgrade)
  assert.ok(r.recommended&&r.score>0)
  assert.equal(r.boss.from,add.removals[0].rating.boss.from)
  assert.ok(r.boss.to>r.boss.from)
  assert.equal(swap.candidates.get('SupportChainPlayer').recommended,false)
  assert.match(swap.candidates.get('SupportChainPlayer').warnings.join(''),/未完整计入/)
  assert.equal(encode(l),original)
  const skills=l.plans[0].skills,g=skills.groups[0]
  g.supports.push('SupportAddedLightningDamagePlayer','SupportControlledDestructionPlayer','SupportElementalPenetrationPlayer','SupportLightningMasteryPlayer')
  assert.equal(preview(l).candidates.size,0)
  assert.ok(preview(l,{replace:0}).candidates.has(upgrade))
  const {next}=supportChange(g,supports.get(upgrade),0)
  assert.deepEqual(next.supports,[upgrade,...g.supports.slice(1)])
  assert.doesNotThrow(()=>readLoadout({...skills,groups:[next]}))
})

test('原位替换保留依赖，禁止失效组合，精魂不足不推荐',()=>{
  const l=example(),loadout=l.plans[0].skills,g=loadout.groups[0]
  g.supports=['SupportIceBitePlayer','CompressedDurationSupportPlayer']
  assert.match(supportChange(g,supports.get(speed),0).reason,/失效/)
  const {next}=supportChange(g,supports.get('SupportLightningExposurePlayer'),0)
  assert.deepEqual(next.supports,['SupportLightningExposurePlayer','CompressedDurationSupportPlayer'])
  assert.doesNotThrow(()=>readLoadout({...loadout,groups:[next]}))
  const r=preview(l,{index:1}).candidates.get('SupportClarityPlayerTwo')
  assert.deepEqual(r.spirit,{from:10,to:-10})
  assert.match(r.issues.join(''),/精魂不足/)
  assert.equal(r.recommended,false)
})

test('同名组按原下标保留两场景的连招和单技能，评分跟随权重，与查看场景无关',()=>{
  const l=example(),p=l.plans[0],groups=p.skills.groups
  groups.push(link(skills.get('ArcPlayer')))
  p.combat={boss:{focus:captureFocus(groups,groups[2],0)},
    mapping:{combo:{enabled:true,steps:[makeStep(groups,groups[0])]}}}
  l.weights={...l.weights,mappingShare:30}
  const r=preview(l,{replace:0}).candidates.get(upgrade)
  assert.ok(r.scenes.mapping>0)
  assert.equal(r.scenes.boss,0)
  assert.ok(Math.abs(r.score-r.scenes.mapping*0.3*0.5)<1e-6)
  l.scene='mapping'
  assert.deepEqual(preview(l,{replace:0}).candidates.get(upgrade),r)
  l.weights.mappingShare=0
  assert.equal(preview(l,{replace:0}).candidates.get(upgrade).score,0)
  const {skills:next,combat}=editSkillGroup(p,0,supportChange(groups[0],supports.get(upgrade),0).next)
  assert.equal(restoreFocus(next.groups,combat.boss.focus).group,next.groups[2])
  assert.equal(resolveStep(next.groups,combat.mapping.combo.steps[0]).group,next.groups[0])
  assert.equal(groups[0].supports[0],speed)
})

test('离线技能页推荐、筛选、收益明细和原位替换，浏览不改当前方案',async t=>{
  const l=example()
  const {window:w}=new JSDOM(readFileSync('装备解析器.html','utf8'),{url:'https://test.local/#skills',runScripts:'outside-only'})
  t.after(()=>w.close())
  const d=w.document,get=q=>d.querySelector(q),label=name=>get('[aria-label="'+name+'"]')
  const saved=()=>decode(w.localStorage.getItem(storageKey)).plans[0].skills.groups[0].supports
  const until=async f=>{
    for(let i=0;i<250;i++){
      if(f())return
      await new Promise(resolve=>setTimeout(resolve,20))
    }
    assert.fail(String(f))
  }
  w.localStorage.setItem(storageKey,encode(l))
  w.eval(get('script').textContent)
  await until(()=>get('.supportRow[data-recommended=true]'))
  assert.match(get('.linkedSupport').textContent,/移除后综合分 -/)
  label('替换快速施法 I').click()
  await until(()=>label('用快速施法 II替换快速施法 I')&&label('快速施法 II收益明细'))
  assert.equal(label('辅助孔位').value,'0')
  get('.supportRank input').click()
  await until(()=>!get('.supportRow[data-recommended=false]'))
  const ranks=Array.from(d.querySelectorAll('.supportRow strong'),s=>parseFloat(s.textContent))
  assert.ok(ranks.length>1&&ranks.every((n,i)=>n>0&&(!i||n<=ranks[i-1])))
  const tier=label('辅助最高阶')
  tier.value='1'
  tier.dispatchEvent(new w.Event('change',{bubbles:true}))
  await until(()=>!label('快速施法 II收益明细'))
  tier.value='4'
  tier.dispatchEvent(new w.Event('change',{bubbles:true}))
  await until(()=>label('快速施法 II收益明细'))
  label('快速施法 II收益明细').click()
  await until(()=>get('.supportBreakdown'))
  assert.match(get('.supportBreakdown').textContent,/刷图输出.*秒伤.*→.*首领输出.*生存.*跑图/)
  assert.deepEqual(saved(),[speed])
  label('用快速施法 II替换快速施法 I').click()
  await until(()=>saved()[0]===upgrade&&label('辅助孔位').value==='')
  assert.deepEqual(saved(),[upgrade])
  assert.ok(label('替换快速施法 II'))
  assert.match(get('.supportApplied').textContent,/快速施法 I → 快速施法 II.*综合分 \+/)
  get('.supportApplied button').click()
  await until(()=>saved()[0]===speed&&!get('.supportApplied'))
  assert.deepEqual(saved(),[speed])
})
