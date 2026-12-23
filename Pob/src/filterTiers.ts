import data from '../data/references.json' with {type:'json'}
import {parts} from './affixes.ts'
import {affixWeight} from './affixWeights.ts'
import type {Combo} from './comboSteps.ts'
import {gearFor,giantsBlood,targets,type WeaponSet} from './equipment.ts'
import type {FilterBase} from './filterBuild.ts'
import type {Link} from './gems.ts'
import type {Library} from './plans.ts'
import {scenePreferences} from './rating.ts'
import {affixProbe,tradeSlots,type TradeSlot} from './tradeGains.ts'
import {effectOf} from './tradeScoring.ts'
import {whiteItem} from './tradeStrategy.ts'

type Tier={level:number,affixes:string[],source:'正收益'|'做装目标'|'按同类最高物等保守估计'}
type Series={level:number,text:string,lines:{text:string,amount:number}[],ids:string[]}
const pools=new Map<string,Series[]>()
for(const mod of data.mods)for(const {pools:keys,rows} of mod.tables){
  // Each table covers one family and value template in the listed normal pools.
  const top=rows.reduce((a,b)=>a.level>b.level?a:b)
  // Probe a top roll, since a single point can disappear in panel rounding.
  // For flat damage, the two endpoint bonuses contribute their mean.
  const rolls=top.text.split('\n')
  const lines=mod.template.split('\n').map((text,i)=>{
    const values=rolls[i].replace(/\([+-]?[\d.]+—([\d.]+)\)/g,'$1').match(/\d+(?:\.\d+)?/g)?.map(Number)??[]
    return {text,amount:values.length?values.reduce((sum,n)=>sum+n,0)/values.length:1}
  })
  const entry={level:top.level,text:top.text.replaceAll('\n',' · '),lines,
    ids:rows.flatMap(r=>'editor' in r&&r.editor?[r.editor]:[])}
  for(const key of keys){
    if(data.unweighted.includes(key))continue
    if(!pools.has(key))pools.set(key,[])
    pools.get(key)!.push(entry)
  }
}
for(const entries of pools.values())entries.sort((a,b)=>b.level-a.level)
const types:Record<string,string>={护甲:'str',闪避:'dex',护盾:'int'}
const attrs:Record<string,string>={strength:'力量',dexterity:'敏捷',intelligence:'智慧'}

type Setup={group?:Link,combo:Combo,choice:number}
export type TierSetup=Setup&{alternates?:(Setup&{bases:string[],mode:WeaponSet})[]}
export function filterTiers(library:Library,setup:TierSetup){
  const plan=library.plans[library.active]
  const main=tiersForSet(library,setup)
  const lookup=new Map<string,typeof main>()
  if(plan.skills)for(const alt of setup.alternates??[]){
    const other={...plan,skills:{...plan.skills,mode:alt.mode}}
    const resolve=tiersForSet({...library,plans:[other],active:0},alt)
    for(const name of alt.bases)lookup.set(name,resolve)
  }
  return (base:FilterBase)=>(lookup.get(base.en)??main)(base)
}
function tiersForSet(library:Library,{group,combo,choice}:Setup){
  const plan=library.plans[library.active],gear=gearFor(plan)
  const opts=scenePreferences({...library.weights,attackSkill:plan.attackSkill},library.scene)
  const cache=new Map<FilterBase,Tier|undefined>()
  function compute(base:FilterBase):Tier|undefined{
    const pool=base.cls.replaceAll(' ','_')+(base.kind?'_'+base.kind.split('/').map(k=>types[k]).join('_'):'')
    const entries=pools.get(pool)
    if(!entries){
      // A few three-defence bases have no separate PoE2DB pool. Flasks and
      // charms have no positive weights and keep their own rules.
      const levels=[...pools].filter(([key])=>parts[key]===base.category).map(([,rows])=>rows[0].level)
      if(!levels.length)return
      return {level:Math.max(...levels),affixes:[],source:'按同类最高物等保守估计'}
    }
    const item=whiteItem(base)
    const slots=targets(item,giantsBlood(plan)).filter((s):s is TradeSlot=>tradeSlots.some(t=>t===s))
    const planned=new Set(slots.flatMap(s=>{
      const worn=library.items[gear[s]!]
      return worn?.simulation&&(worn.base||worn.name)===base.name?worn.simulation.draft.rolls.map(r=>r.id):[]
    }))
    const goals=entries.filter(e=>e.ids.some(id=>planned.has(id)))
    if(goals.length)return {level:goals[0].level,affixes:goals.filter(e=>e.level===goals[0].level).map(e=>e.text),source:'做装目标'}

    const probes=slots.map(slot=>affixProbe(library,slot,item,{group,combo,choice,opts})).filter(p=>!p.blocked)
    const useful=({text,amount}:Series['lines'][number])=>{
      const id=effectOf(text)
      if(!id||!affixWeight(opts,id))return false
      return probes.some(p=>p.gaps[attrs[id]]>0||id==='all_attributes'&&Object.values(p.gaps).some(n=>n>0)||
        (p.sample(text,amount)?.score??0)>1e-8)
    }
    // Stop once all equally demanding top tiers have been checked. Each
    // independent useful family must be rollable, not just the earliest one.
    let tier:Tier|undefined
    for(const entry of entries){
      if(tier&&entry.level<tier.level)break
      if(!entry.lines.some(useful))continue
      tier??={level:entry.level,affixes:[],source:'正收益'}
      tier.affixes.push(entry.text)
    }
    return tier??{level:entries[0].level,affixes:[],source:'按同类最高物等保守估计'}
  }
  return (base:FilterBase)=>{
    if(!cache.has(base))cache.set(base,compute(base))
    return cache.get(base)
  }
}
