import {battle} from './battle.ts'
import {previewHit} from './damage.ts'
import {weaponLabel} from './equipment.ts'
import {ids,type Conditions,type Profile} from './battleRules.ts'
import type {Link} from './gems.ts'
import {minionAttack,partsOf} from './mechanics.ts'

// Store UI selection separately from the build. Skill IDs can repeat.
export type Focus={id:string,index:number,choice:number,variants:string[]}
// Preserve the saved signature for unbound groups, but distinguish I from II.
const variants=(groups:Link[],id:string)=>groups.filter(g=>g.id===id).map(g=>
  JSON.stringify([g.level,g.quality,g.supports,g.count,g.enabled,g.override,...(g.weaponSet?[g.weaponSet]:[]),
    ...(g.autoCount===undefined?[]:[g.autoCount])]))
export function captureFocus(groups:Link[],g:Link,choice:number):Focus{
  return {id:g.id,index:groups.indexOf(g),choice,variants:variants(groups,g.id)}
}
export function restoreFocus(groups:Link[],focus?:Focus){
  const none={group:undefined,choice:0,notice:''}
  if(!focus)return none
  const {id,index,choice}=focus
  const matches=groups.filter(g=>g.id===id)
  const current=variants(groups,id)
  // A unique skill can move during sync. Ambiguous reordered duplicates need reselection.
  const group=matches.length===1&&focus.variants?.length===1?matches[0]:
    groups[index]?.id===id&&JSON.stringify(current)===JSON.stringify(focus.variants)?groups[index]:undefined
  if(!group)return {...none,notice:'技能组已移除或无法唯一匹配，请重新选择输出技能。'}
  if(!Number.isInteger(choice)||choice<0||choice>0&&!partsOf(id)[choice])
    return {...none,group,notice:'已选形态不可用，请重新选择。'}
  return {group,choice,notice:''}
}

export function encounter(p:Profile,c:Conditions,group?:Link,choice=0,continuous=false){
  const results=p.loadout.groups.flatMap((g,index)=>{
    if(!g.enabled||c.simple&&g.id===ids.cry)return []
    const selected=g===group?choice:0
    const sim=battle(g,p,c,selected,continuous)
    if(sim.base)return [{g,index,sim,selected}]
    const fallback=selected?battle(g,p,c,0,continuous):null
    return fallback?.base?[{g,index,sim:fallback,selected:0}]:[]
  })
  const match=results.find(r=>r.g===group)
  if(group?.enabled&&!match&&!(c.simple&&group.id===ids.cry)){
    const hit=previewHit(group,p,choice)
    if(hit?.attack&&hit.reason)return {results,active:undefined,notice:'武器组 '+weaponLabel(group.weaponSet??p.loadout.mode)+' · '+hit.reason}
  }
  const active=match??results.find(r=>!minionAttack(r.g.id))??results[0]
  const notice=group&&active&&(active.g!==group||active.selected!==choice)?
    '已选技能或形态没有可用循环，当前显示可计算的默认结果。':''
  return {results,active,notice}
}
