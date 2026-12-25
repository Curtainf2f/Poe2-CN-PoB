import type {Combo} from './comboSteps.ts'
import {captureFocus,restoreFocus,type Focus} from './encounter.ts'
import type {Link,Loadout} from './gems.ts'
import type {Plan} from './plans.ts'

// Local edits preserve object identity for untouched groups. An in-place
// edit replaces a group at the same index. Imports still use restoreFocus
// directly because they don't have this evidence of identity.
export function bindLoadout(plan:Plan,skills:Loadout){
  const old=plan.skills?.groups??[],groups=skills.groups
  function retained(group:Link){
    if(groups.includes(group))return group
    const edited=old.length===groups.length?groups[old.indexOf(group)]:undefined
    return edited?.id===group.id?edited:undefined
  }
  function bind(f:Focus){
    const {group,notice}=restoreFocus(old,f)
    if(!group||notice)return f
    const next=retained(group)
    // A deleted selection stays unresolved even if another copy is added.
    return next?captureFocus(groups,next,f.choice):{...f,index:-1,variants:[]}
  }
  const rebind=(combo:Combo):Combo=>({...combo,steps:combo.steps.map(s=>s.skill?{...s,skill:bind(s.skill)}:s)})
  const combat=plan.combat&&{...plan.combat}
  if(combat)for(const scene of ['boss','mapping'] as const){
    const choice=combat[scene]
    if(choice)combat[scene]={...choice,focus:choice.focus&&bind(choice.focus),combo:choice.combo&&rebind(choice.combo)}
  }
  let attackSkill=plan.attackSkill
  const movement=old.find((g,i)=>attackSkill===i+'-'+g.id)
  if(movement){
    const next=retained(movement)
    attackSkill=next?groups.indexOf(next)+'-'+next.id:undefined
  }
  return {skills,combat,attackSkill,rebind}
}

export function editSkillGroup(plan:Plan,index:number,next:Link){
  const skills=plan.skills!
  return bindLoadout(plan,{...skills,groups:skills.groups.map((g,i)=>index===i?next:g)})
}

export function changeLoadout(plan:Plan,skills:Loadout):Partial<Plan>{
  if(plan.skills?.groups===skills.groups)return {skills}
  const {combat,attackSkill}=bindLoadout(plan,skills)
  return {skills,combat,attackSkill}
}
