import pkg from '../package.json' with {type:'json'}
import manifest from '../data/manifest.json' with {type:'json'}
import {baseline} from './assessment.ts'
import {defaultCombo} from './comboSteps.ts'
import {sourceVersion} from './craft.ts'
import {diagnostics} from './diagnostics.ts'
import {restoreFocus} from './encounter.ts'
import {type Item,type Slot} from './equipment.ts'
import {emptyLoadout} from './gems.ts'
import {treeVersion} from './passives.ts'
import {decode,encode,readWeights,sceneConditions,trialLibrary,type Library} from './plans.ts'
import {measures,movementKey,rateSwap,scenePreferences,trials,type Preferences} from './rating.ts'

export const modelVersion=['对照 1','v'+pkg.version,manifest.commit.slice(0,10),treeVersion,emptyLoadout().version,sourceVersion].join(' / ')
export const evidence=[
  ['双持单手伤害','16 级充能挥砍 · 国服面板样本','extended.test.mjs'],
  ['沙暴斩打击时间与暴击伤害限制','9 级沙暴斩、恩吉尔的和谐 · 国服面板样本','extended.test.mjs'],
  ['战弩装填与点燃','燃烧射击与黏油榴弹 · 模型回归','crossbow.test.mjs'],
  ['条件天赋','条件开关、武器组 · 模型回归','passiveConditions.test.mjs'],
  ['武器大师免费专精','三个武器组计点 · 模型回归','passivePoints.test.mjs']
]

export type Comparison={name:string,at:number,version:string,source:string,id?:number,slot?:Slot}
export function captureComparison(name:string,library:Library,item?:Item,slot?:Slot):Comparison{
  if(!name.trim()||name.length>80)throw Error('请为比较填写 1 至 80 字的名称。')
  const compact=trialLibrary(library)
  const {wegame,previousFor,...plan}=compact.plans[0]
  const items=[...compact.items]
  const id=item?(items.includes(item)?items.indexOf(item):items.push(item)-1):undefined
  const groups=plan.skills?.groups??[]
  // Materialize defaults for both scenes, including automatic rotations.
  const choice=(scene:'boss'|'mapping')=>({focus:plan.combat?.[scene]?.focus,combo:plan.combat?.[scene]?.combo??defaultCombo(groups)})
  const source=encode({active:0,items,plans:[{...plan,combat:{boss:choice('boss'),mapping:choice('mapping')}}],
    scene:library.scene??'boss',conditions:sceneConditions(library,'boss'),mappingConditions:sceneConditions(library,'mapping'),
    weights:readWeights(library.weights)})
  return {name:name.trim(),at:Date.now(),version:modelVersion,source,id,slot}
}
type Start=ReturnType<typeof baseline>
type Trial=ReturnType<typeof trials>[number]
export function comparisonReport(start:Start,o:Preferences,trial?:Trial){
  const {before:p,items}=start,r=trial?.result
  const before=measures(p,p.gear,items,start,o)
  const after=r&&measures(r.after,trial.next,items,start,o)
  const rating=after&&rateSwap(start,trial.next,before,after,r,o)
  return {name:start.plan.name,slot:trial?.slot,blocked:trial?.blocked,issues:r?.issues??[],weights:o,
    score:rating?.score,output:rating?.output,defence:rating?.defence,travel:rating?.travel,
    limit:[before.survival.weakest.limit,after?.survival.weakest.limit],mean:[before.survival.mean,after?.survival.mean],
    scenes:diagnostics(start,r)}
}
export function replayComparison(snapshot:Comparison){
  const {id,slot}=snapshot
  if(snapshot.version!==modelVersion)throw Error('计算或数据版本已变更，无法按原版本重放。')
  const library=decode(snapshot.source)
  const {items,plans:[plan],scene='boss'}=library
  const choice=plan.combat?.[scene]
  const focus=restoreFocus(plan.skills?.groups??[],choice?.focus)
  const start=baseline(items,plan,sceneConditions(library),focus.group,focus.choice,undefined,choice?.combo,'cycles',library)
  const trial=id!=null&&items[id]?trials(start,id).find(t=>t.slot===slot):undefined
  if(slot&&!trial)throw Error('快照中的装备或槽位无效。')
  const attackSkill=plan.skills?movementKey(plan.skills,plan.attackSkill):''
  return comparisonReport(start,scenePreferences({...library.weights,attackSkill},scene),trial)
}
