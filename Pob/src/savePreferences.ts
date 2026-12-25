import {options,comparison,listing,type Options} from './savedOptions.ts'
import type {Comparison} from './comparisonSnapshot.ts'
import {settings,type FilterSettings} from './filterSettings.ts'
import {marketURL,type Market,type Listing} from './valuation.ts'
import {searchCurrencies} from './tradePrices.ts'

export type TradeSettings={required?:Record<string,number>,ids:string[],effects:string[],fixed:boolean,excluded:string[],multipliers:Record<string,number>}
export type PlanPreferences={options?:Options,filter?:FilterSettings,trade?:Record<string,TradeSettings>}
export type RateEdit={rate?:string,chaosRate?:string}
export type Preferences={
  comparisons?:Comparison[],listings?:Listing[],stars?:string[],templates?:{name:string,url:string}[],market?:Market,league?:string,
  paused?:boolean,rates?:Record<string,RateEdit>,currency?:string,filterMinPrice?:number,filterMinStack?:number
}

const strings=(values:unknown)=>Array.isArray(values)?values.filter((v):v is string=>typeof v==='string'):[]
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v)
function numbers(value:unknown,multiplier=false){
  return Object.fromEntries(Object.entries(record(value)?value:{}).filter((v):v is [string,number]=>
    typeof v[1]==='number'&&Number.isFinite(v[1])&&(!multiplier||v[1]>0&&v[1]<=10)))
}
export function readTrade(value:unknown):TradeSettings|undefined{
  if(Array.isArray(value))value={ids:value,effects:[]}
  if(!record(value)||!Array.isArray(value.ids)||!Array.isArray(value.effects))return
  return {required:record(value.required)?numbers(value.required):undefined,ids:strings(value.ids),
    effects:strings(value.effects),fixed:value.fixed===true,excluded:strings(value.excluded),multipliers:numbers(value.multipliers,true)}
}
export function readPlanPreferences(value:unknown):PlanPreferences|undefined{
  if(!record(value))return
  const result:PlanPreferences={}
  const saved=options.safeParse(value.options).data
  if(saved)result.options=saved
  if(record(value.filter))result.filter=settings(value.filter)
  if(record(value.trade)){
    result.trade={}
    for(const [key,data] of Object.entries(value.trade)){
      let pair
      try{pair=JSON.parse(key)}catch{continue}
      const rule=readTrade(data)
      if(rule&&Array.isArray(pair)&&pair.length===2&&strings(pair).length===2)result.trade[JSON.stringify(pair)]=rule
    }
  }
  return result
}

export function readPreferences(value:unknown):Preferences|undefined{
  if(!record(value))return
  const result:Preferences={}
  if(Array.isArray(value.comparisons))result.comparisons=value.comparisons.flatMap(v=>comparison.safeParse(v).data??[])
  if(Array.isArray(value.listings))result.listings=value.listings.flatMap(v=>listing.safeParse(v).data??[])
  if(Array.isArray(value.stars))result.stars=strings(value.stars)
  if(Array.isArray(value.templates))result.templates=value.templates.flatMap(t=>
    typeof t?.name==='string'&&typeof t.url==='string'&&t.url.startsWith(marketURL)?[{name:t.name,url:t.url}]:[])
  const m=value.market
  if(record(m)&&typeof m.league==='string'&&typeof m.mode==='string')result.market={league:m.league,mode:m.mode}
  if(typeof value.league==='string')result.league=value.league
  if(typeof value.paused==='boolean')result.paused=value.paused
  if(typeof value.filterMinPrice==='number'&&Number.isFinite(value.filterMinPrice)&&value.filterMinPrice>=0)
    result.filterMinPrice=value.filterMinPrice
  if(typeof value.filterMinStack==='number'&&Number.isFinite(value.filterMinStack)&&value.filterMinStack>=0)
    result.filterMinStack=value.filterMinStack
  if(record(value.rates)){
    result.rates=Object.fromEntries(Object.entries(value.rates).flatMap(([league,edit])=>{
      if(!record(edit))return []
      const rates:RateEdit={}
      for(const key of ['rate','chaosRate'] as const){
        const v=edit[key]
        if(typeof v==='string'&&Number.isFinite(+v))rates[key]=v
      }
      return [[league,rates]]
    }))
  }
  if(typeof value.currency==='string'&&searchCurrencies.some(c=>c.id===value.currency))result.currency=value.currency
  return result
}
