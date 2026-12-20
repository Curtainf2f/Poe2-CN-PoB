import type {WeaponSet} from './equipment.ts'
import {clamp,ids,viperStrike} from './battleRules.ts'
import {captureFocus,restoreFocus,type Focus} from './encounter.ts'
import {skills,type Link} from './gems.ts'
import {mechanics,minionAttack,partsOf} from './mechanics.ts'
import {incendiary,oil} from './crossbow.ts'

export const effects=['伤害总增','攻击速度提高','敌人承伤提高','护甲完全粉碎'] as const
export type Effect=typeof effects[number]
export type ComboStep={
  skill?:Focus,mode?:WeaponSet,followCurrent?:boolean,effect?:Effect,enabled:boolean,repeat:number,every:number,hold:boolean,frenzy:boolean,
  untilReady?:string,resetOnKill?:boolean,shadeHits?:number,
  amount:number,seconds:number,cast:number
}
export type Combo={enabled:boolean,steps:ComboStep[]}
export const maxSteps=16
export const utility=(id?:string)=>id===ids.banner||id===ids.cry
// Only Banner and Intimidate have fixed-effect replacements in simple mode.
export const ferociousRoar='FerociousRoarMetaPlayer'
export const supportStep=(id?:string)=>utility(id)||id===ferociousRoar
export const channel=(id?:string)=>id===ids.sand||id===ids.blood
export const selectable=(g:Link)=>g.enabled&&!minionAttack(g.id)&&(supportStep(g.id)||partsOf(g.id).some(part=>!part.triggered))
export const dagger={shroud:'ShroudPlayer',knives:'EtherealKnivesPlayer',blade:'BladeOfNightPlayer',
  assault:'ShadowAssaultPlayer',viper:viperStrike,edge:'JaggedEdgePlayer'}
export const usesShroud=(steps:ComboStep[])=>steps.some(s=>s.enabled&&s.skill?.id===dagger.shroud)
export const shroudConditions=['ambush','stealth','stealthBroken','highAlert','impale8s','melee8s']

export function makeStep(groups:Link[],action:Link|Effect):ComboStep{
  const source=typeof action==='string'?{effect:action}:{skill:captureFocus(groups,action,0),followCurrent:true}
  return {...source,enabled:true,repeat:1,every:1,hold:typeof action!=='string'&&channel(action.id),
    frenzy:false,amount:10,seconds:4,cast:0}
}

// Cooldown pools are shared by skill ID. The source must run before the
// repeating action on every round where that action is scheduled.
export function cooldownTargets(steps:ComboStep[],index:number,simple:boolean,single=false){
  const current=steps[index],targets=new Set<string>()
  if(!current.skill||supportStep(current.skill.id))return targets
  for(const s of steps.slice(0,index)){
    const id=s.skill?.id
    if(!s.enabled||!id||id===current.skill.id||!single&&current.every%s.every||simple&&utility(id))continue
    const cd=mechanics[id]?.cooldown
    if(Array.isArray(cd)?cd.some(n=>n>0):cd&&cd>0)targets.add(id)
  }
  return targets
}

// First match wins. An optional skill is added only when unambiguous.
const presets=[
  {required:[ids.sand,ids.charged],order:[ids.sand,ids.cry,ids.charged,ids.banner]},
  {required:[oil,incendiary],order:[oil,incendiary]}
]
export function availablePresets(groups:Link[]){
  function unique(id:string){
    const matches=groups.filter(g=>g.enabled&&g.id===id)
    return matches.length===1?matches[0]:undefined
  }
  return presets.flatMap(({required,order})=>{
    if(!required.every(unique))return []
    const steps=order.flatMap(id=>{
      const g=unique(id)
      return g?[makeStep(groups,g)]:[]
    })
    return [{name:required.map(id=>skills.get(id)?.name??id).join(' + '),steps}]
  })
}
export function defaultCombo(groups:Link[]):Combo{
  const preset=availablePresets(groups)[0]
  if(preset)return {enabled:true,steps:preset.steps}
  const attack=groups.find(g=>selectable(g)&&!supportStep(g.id))
  return {enabled:false,steps:attack?[makeStep(groups,attack)]:[]}
}

export function resolveStep(groups:Link[],step:ComboStep){
  const {group,notice}=restoreFocus(groups,step.skill)
  const name=step.effect??skills.get(step.skill?.id??'')?.name??'未知技能'
  const error=step.effect?'':notice||!group?'请重新选择技能组':!group.enabled?'技能组未启用':
    minionAttack(group.id)?'为独立攻击的召唤生物，请在实战效果中开启合计':''
  return {group,name,error,mode:group?.weaponSet??step.mode}
}

// Keep stale references visible
// so a resync cannot silently replace a missing attack with a different one.
export function readCombo(input:unknown,groups:Link[]):Combo{
  const value=input as Combo
  if(typeof value?.enabled!=='boolean'||!Array.isArray(value.steps))return defaultCombo(groups)
  const limit=(v:number,min:number,max:number,fallback:number)=>Number.isFinite(v)?clamp(v,min,max):fallback
  const steps=value.steps.slice(0,maxSteps).map((s):ComboStep=>{
    const effect=effects.find(e=>e===s?.effect)
    const skill=!effect&&typeof s?.skill?.id==='string'&&Number.isInteger(s.skill.index)&&Array.isArray(s.skill.variants)?
      {...s.skill,choice:0}:undefined
    const untilReady=typeof s?.untilReady==='string'?s.untilReady:
      (s as {untilShroud?:boolean})?.untilShroud===true?dagger.shroud:undefined
    return {skill,effect,enabled:s?.enabled!==false,hold:s?.hold===true,frenzy:s?.frenzy===true,
      // Older saved steps implicitly returned to the starting set.
      ...(skill&&s.followCurrent===true?{followCurrent:true}:{}),
      ...(skill&&(s.mode===1||s.mode===2||s.mode===3)?{mode:s.mode}:{}),
      ...(skill&&untilReady?{untilReady}:{}),
      ...(skill?.id===dagger.shroud&&s?.resetOnKill===true?{resetOnKill:true}:{}),
      ...(skill?.id===dagger.assault&&s.shadeHits?{shadeHits:Math.round(limit(s.shadeHits,0,20,0))}:{}),
      repeat:Math.round(limit(s?.repeat,1,20,1)),every:Math.round(limit(s?.every,1,20,1)),
      amount:limit(s?.amount,-99,1000,10),seconds:limit(s?.seconds,0.1,300,4),cast:limit(s?.cast,0,10,0)}
  })
  return {enabled:value.enabled,steps}
}
