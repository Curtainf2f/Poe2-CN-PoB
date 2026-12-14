import {clamp,ids} from './battleRules.ts'
import {captureFocus,restoreFocus,type Focus} from './encounter.ts'
import {skills,type Link} from './gems.ts'
import {partsOf} from './mechanics.ts'

export const effects=['伤害总增','攻击速度提高','敌人承伤提高','护甲完全粉碎'] as const
export type Effect=typeof effects[number]
export type ComboStep={
  skill?:Focus,effect?:Effect,enabled:boolean,repeat:number,every:number,hold:boolean,frenzy:boolean,
  amount:number,seconds:number,cast:number
}
export type Combo={enabled:boolean,steps:ComboStep[]}
export const maxSteps=16
export const utility=(id?:string)=>id===ids.banner||id===ids.cry
export const channel=(id?:string)=>id===ids.sand||id===ids.blood
export const selectable=(g:Link)=>g.enabled&&(utility(g.id)||partsOf(g.id).some(part=>!part.triggered))

export function makeStep(groups:Link[],action:Link|Effect):ComboStep{
  const source=typeof action==='string'?{effect:action}:{skill:captureFocus(groups,action,0)}
  return {...source,enabled:true,repeat:1,every:1,hold:typeof action!=='string'&&channel(action.id),
    frenzy:false,amount:10,seconds:4,cast:0}
}

export function defaultCombo(groups:Link[]):Combo{
  function unique(id:string){
    const matches=groups.filter(g=>g.enabled&&g.id===id)
    return matches.length===1?matches[0]:undefined
  }
  const sand=unique(ids.sand),charged=unique(ids.charged)
  if(sand&&charged){
    const steps=[sand,unique(ids.cry),charged,unique(ids.banner)].flatMap(g=>g?[makeStep(groups,g)]:[])
    return {enabled:true,steps}
  }
  const attack=groups.find(g=>selectable(g)&&!utility(g.id))
  return {enabled:false,steps:attack?[makeStep(groups,attack)]:[]}
}

export function resolveStep(groups:Link[],step:ComboStep){
  const {group,notice}=restoreFocus(groups,step.skill)
  const name=step.effect??skills.get(step.skill?.id??'')?.name??'未知技能'
  const error=step.effect?'':notice||!group?'请重新选择技能组':!group.enabled?'技能组未启用':''
  return {group,name,error}
}

// Preferences are separate from the imported build. Keep stale references visible
// so a resync cannot silently replace a missing attack with a different one.
export function readCombo(input:unknown,groups:Link[]):Combo{
  const value=input as Combo
  if(typeof value?.enabled!=='boolean'||!Array.isArray(value.steps))return defaultCombo(groups)
  const limit=(v:number,min:number,max:number,fallback:number)=>Number.isFinite(v)?clamp(v,min,max):fallback
  const steps=value.steps.slice(0,maxSteps).map((s):ComboStep=>{
    const effect=effects.find(e=>e===s?.effect)
    const skill=!effect&&typeof s?.skill?.id==='string'&&Number.isInteger(s.skill.index)&&Array.isArray(s.skill.variants)?
      {...s.skill,choice:0}:undefined
    return {skill,effect,enabled:s?.enabled!==false,hold:s?.hold===true,frenzy:s?.frenzy===true,
      repeat:Math.round(limit(s?.repeat,1,20,1)),every:Math.round(limit(s?.every,1,20,1)),
      amount:limit(s?.amount,-99,1000,10),seconds:limit(s?.seconds,0.1,300,4),cast:limit(s?.cast,0,10,0)}
  })
  return {enabled:value.enabled,steps}
}
