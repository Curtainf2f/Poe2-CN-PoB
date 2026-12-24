import data from '../data/filterBases.json' with {type:'json'}
import {limits,type Limits} from './uniqueFilter.ts'
import {whitePrefs,type WhitePrefs} from './whiteFilter.ts'
import {lootOptions,type LootOptions} from './filterLoot.ts'
import type {UpgradePrefs} from './filterBuild.ts'

export const filterBases=data.bases
export type FilterBase=typeof filterBases[number]
export const byEnglish=new Map(filterBases.map(b=>[b.en,b]))
export const upgrades=['自动','找替换','不换'] as const

export type Preset='自动'|'开荒'|'成型'
export const strategies=['自动','基底优先','保留黄装','只留好底','直接换装优先'] as const
export type FilterSettings=LootOptions&{
  unique:Limits
  white:WhitePrefs
  upgrade:UpgradePrefs
  strategy:typeof strategies[number]
  preset:Preset,minLevel?:number,sound:boolean,watch:string[],skip:string[]
}
export function settings(raw?:unknown):FilterSettings{
  const value=raw as Partial<FilterSettings>|undefined
  const level=value?.minLevel
  const list=(v:unknown)=>Array.isArray(v)?[...new Set<string>(v.filter(s=>byEnglish.has(s)))]:[]
  const upgrade:UpgradePrefs={}
  for(const mode of [1,2,3] as const){
    const choice=value?.upgrade?.[mode]
    if(choice&&upgrades.includes(choice)&&choice!=='自动')upgrade[mode]=choice
  }
  return {
    ...lootOptions(value),upgrade,unique:limits(value?.unique),white:whitePrefs(value?.white),
    strategy:value?.strategy&&strategies.includes(value.strategy)?value.strategy:'自动',
    preset:value?.preset==='成型'||value?.preset==='开荒'?value.preset:'自动',
    minLevel:level!==undefined&&Number.isInteger(level)&&level>=1&&level<=100?level:undefined,
    sound:value?.sound!==false,watch:list(value?.watch),skip:list(value?.skip)
  }
}
