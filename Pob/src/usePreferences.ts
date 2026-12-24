import type {Library} from './plans'
import type {Options} from './savedOptions'
import type {MarketArchive} from './portableMarket'
import {createContext,useContext,useState,useMemo} from 'react'
import type {Preferences,PlanPreferences} from './savePreferences'

export const SavePreferences=createContext({
  archive:{} as MarketArchive,shared:{} as Preferences,plan:{} as PlanPreferences,home:true,
  change:(_patch:Preferences)=>{},changePlan:(_patch:PlanPreferences|((p:PlanPreferences)=>PlanPreferences))=>{}
})
export const usePreferences=()=>useContext(SavePreferences)

// Persist only explicit edits. Opening a panel must not dirty an old save.
// A functional patch retains sibling changes made by the same preset button.
export function useOption<T=undefined>(section:keyof Options,key:string,initial?:T|(()=>T),preferInitial=false){
  const {plan,changePlan}=usePreferences()
  const [value,set]=useState<T>(()=>{
    const saved=plan.options?.[section] as Record<string,T>|undefined
    if(!preferInitial&&saved?.[key]!==undefined)return saved[key]
    return typeof initial==='function'?(initial as ()=>T)():initial as T
  })
  return [value,(next:T)=>{
    set(next)
    changePlan(p=>({options:{...p.options,[section]:{...p.options?.[section],[key]:next}}}))
  }] as const
}

// Calculation jobs compare their inputs by identity. Editing a search field
// must not unmount the running query or reset a multi-round search.
export function useCalculationLibrary(library:Library):Library{
  const {items,plans,active,weights,conditions,mappingConditions,scene}=library
  const p=plans[active]
  return useMemo(()=>({
    items,plans:[{...p,preferences:undefined}],active:0,weights,conditions,mappingConditions,scene
  }),[items,active,weights,conditions,mappingConditions,scene,p.uid,p.name,p.gear,p.weapon2,p.weapon3,
    p.route,p.route2,p.route3,p.skills,p.campaign,p.combat,p.attackSkill,p.previousFor,p.wegame])
}
