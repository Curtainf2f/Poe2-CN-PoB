import pkg from '../package.json' with {type:'json'}
import manifest from '../data/manifest.json' with {type:'json'}
import {baseline} from './assessment.ts'
import {defaultCombo} from './comboSteps.ts'
import {sourceVersion} from './craft.ts'
import {diagnostics} from './diagnostics.ts'
import {restoreFocus} from './encounter.ts'
import {type Item,type Slot} from './equipment.ts'
import {emptyLoadout} from './gems.ts'
import {jewelTarget,rateJewel} from './jewelRating.ts'
import {treeVersion} from './passives.ts'
import {decode,encode,readWeights,sceneConditions,trialLibrary,type Library} from './plans.ts'
import {measures,movementKey,rateSwap,scenePreferences,trials,unidentified,type Preferences} from './rating.ts'

export const modelVersion=['对照 1','v'+pkg.version,manifest.commit.slice(0,10),treeVersion,emptyLoadout().version,sourceVersion].join(' / ')
export const evidence=[
  ['双持单手伤害','16 级充能挥砍 · 国服面板样本','extended.test.mjs'],
  ['沙暴斩打击时间与暴击伤害限制','9 级沙暴斩、恩吉尔的和谐 · 国服面板样本','extended.test.mjs'],
  ['战弩装填与点燃','燃烧射击与黏油榴弹 · 模型回归','crossbow.test.mjs'],
  ['条件天赋','条件开关、武器组 · 模型回归','passiveConditions.test.mjs'],
  ['武器大师免费专精','三个武器组计点 · 模型回归','passivePoints.test.mjs']
]

export type Comparison={name:string,at:number,version:string,source:string,id?:number,slot?:Slot,hole?:number}
export function captureComparison(name:string,library:Library,item?:Item,slot?:Slot,hole?:number):Comparison{
  if(!name.trim()||name.length>80)throw Error('请为比较填写 1 至 80 字的名称。')
  const compact=trialLibrary(library)
  const {wegame,previousFor,preferences,...plan}=compact.plans[0]
  const items=[...compact.items]
  const id=item?(items.includes(item)?items.indexOf(item):items.push(item)-1):undefined
  const groups=plan.skills?.groups??[]
  // Materialize defaults for both scenes, including automatic rotations.
  const choice=(scene:'boss'|'mapping')=>({focus:plan.combat?.[scene]?.focus,combo:plan.combat?.[scene]?.combo??defaultCombo(groups)})
  const source=encode({active:0,items,plans:[{...plan,combat:{boss:choice('boss'),mapping:choice('mapping')}}],
    scene:library.scene??'boss',conditions:sceneConditions(library,'boss'),mappingConditions:sceneConditions(library,'mapping'),
    weights:readWeights(library.weights)})
  return {name:name.trim(),at:Date.now(),version:modelVersion,source,id,slot,hole}
}
type Start=ReturnType<typeof baseline>
type Trial=ReturnType<typeof trials>[number]
export function comparisonReport(start:Start,o:Preferences,trial?:Trial,jewel?:ReturnType<typeof rateJewel>){
  const {before:p,items}=start,r=jewel?.result??trial?.result
  const before=measures(p,p.gear,items,start,o)
  const after=jewel?.after??(trial&&r&&measures(r.after,trial.next,items,start,o))
  const rating=jewel?.summary.rating??(trial&&r&&after&&rateSwap(start,trial.next,before,after,r,o))
  const slot=jewel?(jewel.summary.hole==null?'':'珠宝孔 #'+jewel.summary.hole+' · ')+jewel.summary.action:trial?.slot
  return {name:start.plan.name,slot,blocked:trial?.blocked,issues:r?.issues??[],weights:o,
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
  const opts=scenePreferences({...library.weights,attackSkill},scene)
  if(id!=null&&items[id]?.category==='珠宝'&&!unidentified(items[id])){
    const socket=jewelTarget(start.before.route,id,snapshot.hole)
    if(socket.id!==snapshot.hole)throw Error('快照中的珠宝孔无效。')
    return comparisonReport(start,opts,undefined,rateJewel(start,opts,socket.id,socket.item))
  }
  return comparisonReport(start,opts,trial)
}
