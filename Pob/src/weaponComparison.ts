import {character} from './character.ts'
import {fitAttributes} from './attributePoints.ts'
import {gearFor,giantsBlood,tryEquip,withGear,type Item} from './equipment.ts'
import type {Library} from './plans.ts'
import {panelDps} from './tradeWeapons.ts'

function gaps(profile:ReturnType<typeof character>){
  const result:Record<string,number>={}
  for(const f of profile.failures)if(f.attribute&&f.gap)
    result[f.attribute]=Math.max(result[f.attribute]??0,f.gap)
  return result
}

// Compare the saved panels even when missing attributes disable both weapons.
export function weaponComparison(library:Library,slot:'主手'|'副手'){
  const plan=library.plans[library.active],gear=gearFor(plan)
  const current=library.items[gear[slot]!],other=library.items[gear[slot==='主手'?'副手':'主手']!]
  const original=panelDps(current),before=original?.pdps
  const previous=plan.skills&&fitAttributes(library.items,plan,character(library))
  const previousGaps=previous&&gaps(previous.profile)
  return (item:Item)=>{
    const items=[...library.items,item]
    const {next,blocked}=tryEquip(gear,items,slot,items.length-1,giantsBlood(plan))
    const candidate=panelDps(item),after=candidate?.pdps
    const removedOffhand=slot==='主手'&&gear.副手!=null&&next.副手==null
    const matchesOtherHand=!!other&&!removedOffhand&&other.raw.trim()===item.raw.trim()
    const trial=withGear(plan,next)
    const unadjusted=!blocked&&plan.skills?character({items,plans:[trial],active:0}):undefined
    const fit=unadjusted&&fitAttributes(items,trial,unadjusted)
    const profile=fit?.profile
    return {before,after,pdpsChangePct:before&&after!=null?100*(after/before-1):undefined,
      dpsChangePct:original?.dps&&candidate?100*(candidate.dps/original.dps-1):undefined,
      gapsBeforeShift:unadjusted&&gaps(unadjusted),
      previousGaps,gaps:profile&&gaps(profile),issues:blocked?[blocked]:profile?.failures.map(f=>f.message),
      removedOffhand,matchesOtherHand,attributeShift:fit?.shift}
  }
}

export function comparisonText(c:ReturnType<ReturnType<typeof weaponComparison>>){
  const parts:string[]=[]
  if(c.dpsChangePct!=null)parts.push('单把总 DPS '+(c.dpsChangePct>0?'+':'')+c.dpsChangePct.toFixed(2)+'%')
  if(c.pdpsChangePct!=null)parts.push('单把物理 DPS '+(c.pdpsChangePct>0?'+':'')+c.pdpsChangePct.toFixed(2)+'%')
  const before=c.previousGaps,after=c.gaps
  if(before&&after){
    const keys=new Set([...Object.keys(before),...Object.keys(after)])
    parts.push(keys.size?'整套装备缺口 '+[...keys].map(k=>k+' '+(before[k]??0)+'→'+(after[k]??0)).join(' / '):'装备属性满足')
  }
  if(c.matchesOtherHand)parts.push('与另一手装备原文相同，请核对是否为同一件')
  if(c.attributeShift){
    const missing=Object.entries(c.gapsBeforeShift??{}).map(([key,value])=>key+' '+value)
    if(missing.length)parts.push('调点前缺 '+missing.join(' / '))
    parts.push(c.attributeShift.note)
  }
  if(c.removedOffhand)parts.push('会卸下副手')
  if(c.issues?.length&&!Object.keys(after??{}).length)parts.push(c.issues[0])
  return parts.join(' · ')
}
