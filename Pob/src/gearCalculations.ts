import {planTree,type TreeRequest} from './treePlanning.ts'
import {baseline,currentRequirements} from './assessment.ts'
import type {Conditions} from './battleRules.ts'
import type {Combo} from './comboSteps.ts'
import type {WeaponSet} from './equipment.ts'
import type {Link} from './gems.ts'
import type {Library} from './plans.ts'
import {removalRatings,type Preferences} from './rating.ts'
import {supportRatings,type SupportTarget} from './supportRatings.ts'
import {tradeGains,type Goal,type TradeSlot} from './tradeGains.ts'
import type {Listing} from './tradeListings.ts'
import type {TrialRules} from './tradeScoring.ts'
import {probeBases} from './tradeStrategy.ts'
import {scoredTrials} from './tradeWeapons.ts'
import {optimizeOutfit,outfitChoices,type OutfitOptions} from './outfit.ts'

type Setup={library:Library,c:Conditions,group?:Link,choice:number,combo:Combo,opts:Preferences}
type Market=Setup&{slot:TradeSlot,rules:TrialRules}
function start({library,c,group,choice,combo}:Setup,mode?:WeaponSet){
  return baseline(library.items,library.plans[library.active],c,group,choice,mode,combo,'cycles',library)
}

// Send plain inputs together so the selected skill keeps its identity within
// the loadout. Profiles have lazy alternate() functions and stay in the worker.
export const calculations={
  outfit(input:Setup&{options:OutfitOptions,listings:Listing[]}){
    const {rows,...stats}=optimizeOutfit(start(input),input.opts,input.listings,input.options,input)
    return {...stats,rows:outfitChoices(rows),feasible:rows.length}
  },
  supports(input:Setup&SupportTarget&{mode:WeaponSet}){
    return supportRatings(start(input,input.mode),input.opts,input)
  },
  tree({library,c,group,choice,options}:{library:Library,c:Conditions,group?:Link,choice:number,options:TreeRequest}){
    return planTree(library,c,options,group,choice)
  },
  removals(input:Setup){
    const base=start(input),current=currentRequirements(base)
    return {ratings:removalRatings(base,input.opts,current),issues:current.map(d=>d.message)}
  },
  prepare(input:Market&{weaponType:string,level?:number}){
    const {library,slot,level,opts,rules}=input
    const {part,blocked,rows,trialRows,gaps,resists,removedOffhand,start:base,attributeShift}=tradeGains(library,slot,input)
    const references=part&&!blocked?probeBases(start(input),slot,part,level,opts,rules):[]
    const {target,before,active,rotation,notice,dps}=base
    return {rows,trialRows,gaps,resists,blocked,removedOffhand,references,attributeShift,
      summary:{target,mode:before.loadout.mode,active:active&&{id:active.g.id,selected:active.selected},rotation:!!rotation,notice,dps}}
  },
  trials(input:Market&{items:Listing[],goal?:Goal}){
    return scoredTrials(start(input),input.slot,input.items,input.opts,input.rules,undefined,input.goal)
  }
}
export type Calculation=typeof calculations
export type Job=keyof Calculation
export type Input<K extends Job>=Parameters<Calculation[K]>[0]
export type Output<K extends Job>=ReturnType<Calculation[K]>
export function calculate<K extends Job>(job:K,input:Input<K>){
  return (calculations[job] as (arg:Input<K>)=>Output<K>)(input)
}
