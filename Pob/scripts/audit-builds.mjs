// Read-only integration checks for a local library and the compact worker input.
import assert from 'node:assert/strict'
import {existsSync,readdirSync,readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {assessSwap,baseline} from '../src/assessment.ts'
import {defaultCombo} from '../src/comboSteps.ts'
import {restoreFocus} from '../src/encounter.ts'
import {weaponSets} from '../src/equipment.ts'
import {decode,encode,sceneConditions,trialLibrary} from '../src/plans.ts'
import {measures,rateSwap,scenePreferences} from '../src/rating.ts'

const files=process.argv.slice(2)
if(!files.length)for(const folder of ['../examples','../../saves']){
  const dir=resolve(import.meta.dirname,folder)
  if(existsSync(dir))for(const name of readdirSync(dir))if(name.endsWith('.json'))files.push(resolve(dir,name))
}

function preview(library,mode,scene){
  const plan=library.plans[library.active],groups=plan.skills?.groups??[]
  const saved=plan.combat?.[scene],combo=saved?.combo??defaultCombo(groups)
  const {group,choice}=restoreFocus(groups,saved?.focus)
  return baseline(library.items,plan,sceneConditions(library,scene),group,choice,mode,combo,'cycles',library)
}

function outputs(view){
  const {dps,area,notice,before}=view
  const rows=before.rows.map(r=>[r.name,r.value])
  assert.ok(rows.every(([,v])=>Number.isFinite(v)),'面板出现无效数值')
  for(const v of [dps,area])assert.ok(v===null||Number.isFinite(v)&&v>=0,'输出出现无效数值')
  return {dps,area,notice,rows,spirit:before.spirit}
}

let plans=0,profiles=0,missing=0
const reasons=new Map()
for(const file of files){
  const library=decode(readFileSync(file,'utf8')),initial=encode(library)
  const reopened=decode(initial)
  for(const [active,plan] of library.plans.entries()){
    plans++
    const full={...library,active},compact=trialLibrary({...reopened,active})
    for(const mode of weaponSets(plan)){
      profiles++
      for(const scene of ['boss','mapping']){
        const where=[file,plan.name,mode,scene].join(' · ')
        const base=preview(full,mode,scene),other=preview(compact,mode,scene==='boss'?'mapping':'boss')
        assert.deepEqual(outputs(base),outputs(other.other),where+' · 回读、精简或切换场景改变了计算结果')
        if(base.dps==null){
          missing++
          const reason=base.notice||(plan.skills?.groups.length?'没有可计算的已启用输出技能':'未设置技能组')
          reasons.set(reason,(reasons.get(reason)??0)+1)
        }
        const {before,items}=base,gear=before.gear
        const trial=assessSwap(base,gear)
        assert.equal(trial.rows.length,0,where+' · 原样试穿改变了角色属性')
        const opts=scenePreferences({...full.weights,attackSkill:plan.attackSkill},scene)
        const metrics=p=>measures(p,gear,items,base,opts)
        const rating=rateSwap(base,gear,metrics(before),metrics(trial.after),trial,opts)
        for(const key of ['score','output','travel','defence']){
          const change=rating[key]
          assert.ok(change==null||Math.abs(change)<1e-7,where+' · 原样试穿 '+key+' 变化 '+change)
        }
      }
    }
  }
  assert.ok(encode(library)===initial,file+' · 试算修改了存档内容')
}
console.log({files:files.length,plans,profiles,scenes:profiles*2,missing,reasons:Object.fromEntries(reasons)})
