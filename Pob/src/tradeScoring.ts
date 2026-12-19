import {parseStat} from './affixes.ts'
import {weaponTypes,type Item} from './equipment.ts'

// Market text often omits the source of a roll. Search can distinguish IDs,
// while a trial must apply the same rule to all sources of one attribute.
export const effectOf=(text:string)=>parseStat(text.replaceAll('#','1')).statId!
export const speedId='attack_speed_increased'
export type TrialRules={effects:ReadonlySet<string>,fixedRate?:number,multipliers?:Record<string,number>,excluded?:ReadonlySet<string>,ignoreLevel?:boolean,potential?:import('./tradePotential.ts').Potential}
export const hasEffect=(item:Item,effect:string)=>item.mods.some(m=>m.stats.some(s=>s.statId===effect))
export const customTrial=(rules?:TrialRules)=>!!(rules?.effects.size||rules?.fixedRate)
const defences=[
  ['护甲','armour','mod:护甲提高#%'],
  ['闪避值','evasion','mod:闪避值提高#%'],
  ['能量护盾','energy_shield','energy_shield_increased']
]

// Work from printed totals. Local rolls have already been applied to them.
// Reversing those rolls is approximate because the panel has been rounded.
export function trialItem(item:Item,rules?:TrialRules):Item{
  if(!rules||!customTrial(rules))return item
  const {effects,fixedRate}=rules
  const stats=item.mods.flatMap(m=>m.stats)
  const sum=(id:string)=>stats.reduce((n,s)=>s.statId===id?n+(s.value??0):n,0)
  const factor=(id:string)=>1+sum(id)/100
  const quality=1+(item.quality??0)/100
  const reducePanel=(value:number,flat:number,inc:string)=>{
    const base=value/factor(inc)-flat*quality
    return Math.max(0,Math.round(base*(effects.has(inc)?1:factor(inc))))
  }
  const copy={...item,mods:item.mods.map(mod=>({...mod,
    stats:mod.stats.filter(s=>!s.statId||!effects.has(s.statId))})).filter(mod=>mod.stats.length)}
  if(Object.hasOwn(weaponTypes,item.category)){
    if(item.attacksPerSecond&&fixedRate)copy.attacksPerSecond=fixedRate
    else if(item.attacksPerSecond&&effects.has(speedId))copy.attacksPerSecond=Number((item.attacksPerSecond/factor(speedId)).toFixed(2))
    if(item.criticalChance&&(effects.has('critical_chance_increased')||effects.has('critical_chance_flat'))){
      const inc=factor('critical_chance_increased')
      const base=item.criticalChance/inc-(effects.has('critical_chance_flat')?sum('critical_chance_flat'):0)
      copy.criticalChance=Math.max(0,Number((base*(effects.has('critical_chance_increased')?1:inc)).toFixed(2)))
    }
    copy.damage={...item.damage}
    for(const [element,d] of Object.entries(item.damage)){
      const flat=stats.filter(s=>s.scope==='weapon'&&s.element===element&&s.statId&&effects.has(s.statId))
      const inc='mod:'+element+'伤害提高#%'
      if(!flat.length&&!(element==='物理'&&effects.has(inc)))continue
      const roll=(key:'low'|'high')=>flat.reduce((n,s)=>n+(s[key]?.value??0),0)
      const adjust=(value:number,amount:number)=>element==='物理'?reducePanel(value,amount,inc):Math.max(0,value-amount)
      const min=adjust(d.min,roll('low')),max=Math.max(min,adjust(d.max,roll('high')))
      const key=element as keyof Item['damage']
      copy.damage[key]={...d,min,max}
      if(element==='物理')copy.physicalDamage=copy.damage[key]!
      else if(!max)delete copy.damage[key]
    }
  }
  copy.defences={...item.defences}
  for(const [label,flat,inc] of defences){
    const value=item.defences[label]
    if(value&&(effects.has(flat)||effects.has(inc)))copy.defences[label]=reducePanel(value,effects.has(flat)?sum(flat):0,inc)
  }
  if(effects.has('spirit')&&item.panel.精魂){
    copy.panel={...item.panel,精魂:String(Math.max(0,parseFloat(item.panel.精魂)-sum('spirit')))}
  }
  return copy
}
