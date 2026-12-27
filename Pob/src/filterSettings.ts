import {readHighlights,type Highlights} from './filterHighlights.ts'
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
  highlights:Highlights
  unique:Limits
  white:WhitePrefs
  minPrice:number
  upgrade:UpgradePrefs
  strategy:typeof strategies[number]
  preset:Preset,minLevel?:number,sound:boolean,watch:string[],skip:string[]
}
export function settings(raw?:unknown):FilterSettings{
  const value=raw as Partial<FilterSettings>|undefined
  const white=whitePrefs(value?.white),unique=limits(value?.unique)
  // Older plans had two independent stop prices. Preserve the less
  // restrictive value when both were set and no shared value exists.
  const legacy=value?.white?.stopBelow==null?unique.stopBelow:value.unique?.stopBelow==null?
    white.stopBelow:Math.min(white.stopBelow,unique.stopBelow)
  const minPrice=typeof value?.minPrice==='number'&&Number.isFinite(value.minPrice)&&value.minPrice>=0?value.minPrice:legacy
  const level=value?.minLevel
  const list=(v:unknown)=>Array.isArray(v)?[...new Set<string>(v.filter(s=>byEnglish.has(s)))]:[]
  const upgrade:UpgradePrefs={}
  for(const mode of [1,2,3] as const){
    const choice=value?.upgrade?.[mode]
    if(choice&&upgrades.includes(choice)&&choice!=='自动')upgrade[mode]=choice
  }
  return {
    ...lootOptions(value),highlights:readHighlights(value?.highlights),upgrade,minPrice,unique:{...unique,stopBelow:minPrice},white:{...white,stopBelow:minPrice},
    strategy:value?.strategy&&strategies.includes(value.strategy)?value.strategy:'自动',
    preset:value?.preset==='成型'||value?.preset==='开荒'?value.preset:'自动',
    minLevel:level!==undefined&&Number.isInteger(level)&&level>=1&&level<=100?level:undefined,
    sound:value?.sound!==false,watch:list(value?.watch),skip:list(value?.skip)
  }
}
