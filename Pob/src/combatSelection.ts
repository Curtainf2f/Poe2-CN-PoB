import {equipped,ids,skillProfile,type Conditions,type Profile} from './battleRules.ts'
import {dagger,resolveStep,utility,type Combo} from './comboSteps.ts'
import {fragments} from './crossbow.ts'
import {enabledIn,skills,type Link} from './gems.ts'
import {effectiveLevel,isMelee,minionAttack,partsOf} from './mechanics.ts'

// Conditions are keyed by skill ID, even when multiple groups use the same gem.
export function combatSelection(p:Profile,c:Conditions,combo:Combo,active?:Link,choice=0){
  const groups=p.loadout.groups
  const modes=new Set([p.loadout.mode])
  const used=new Set<Link>()
  let sandFrenzy=false
  if(combo.enabled){
    for(const step of combo.steps){
      if(!step.enabled||step.effect||c.simple&&utility(step.skill?.id))continue
      const {group,mode,error}=resolveStep(groups,step)
      if(!group||error||mode&&!p.sets.includes(mode))continue
      if(mode)modes.add(mode)
      used.add(group)
      if(group.id===ids.sand&&step.frenzy)sandFrenzy=true
    }
  }else if(active?.enabled){
    used.add(active)
    sandFrenzy=active.id===ids.sand&&c.frenzy
  }
  const available=groups.filter(g=>g.enabled&&(!g.weaponSet||modes.has(g.weaponSet)))
  const profiles=[...modes].map(mode=>mode===p.loadout.mode?p:p.alternate(mode))
  const has=(id:string)=>profiles.some(base=>!!equipped(base,id))
  const actions=[...used]
  const acts=(id:string)=>actions.some(g=>g.id===id)
  const part=(g:Link)=>partsOf(g.id)[combo.enabled?0:choice]
  const attacks=actions.filter(g=>!utility(g.id)&&part(g)?.attack)
  const melee=attacks.some(g=>isMelee(g.id,part(g).set))
  const ready=actions.some(g=>g.id===ids.earth||g.id===ids.charged&&(combo.enabled||!choice)||
    skills.get(g.id)!.types.includes('ReadiedSkill')&&
    ['就绪暴击伤害加成%','就绪额外物理%','就绪范围效果%'].some(k=>skillProfile(g,p,c).skillStats.has(k)))
  const minions=available.filter(g=>minionAttack(g.id)&&(c.includeMinions||used.has(g)))
  const offering=profiles.map(base=>equipped(base,'PainOfferingPlayer')).find((g,i)=>
    g&&minions.some(m=>enabledIn(m,profiles[i].loadout.mode)))
  const pellets=new Map<string,number>()
  for(const g of actions){
    const hit=part(g)
    if(!hit||!skills.get(g.id)!.tags.includes('融合'))continue
    const {skillStats}=skillProfile(g,p,c)
    const n=fragments(g,hit.set,effectiveLevel(g,skillStats),skillStats)
    if(n>1)pellets.set(g.id,Math.max(n,pellets.get(g.id)??0))
  }
  const manual=[...new Set(available.map(g=>g.id))].flatMap(id=>{
    const more=!!c[`more:${id}`],area=!!c[`area:${id}`]
    const multiplier=acts(id)&&!minionAttack(id)&&!pellets.has(id)&&!Object.values(ids).includes(id)
      &&id!==dagger.knives&&partsOf(id).length>0&&(c[`hits:${id}`]??1)!==1
    return more||area||multiplier?[{id,more,area,multiplier}]:[]
  })
  return {available,acts,has,attacks:!!attacks.length,melee,ready,minions,offering,pellets,manual,sandFrenzy}
}
