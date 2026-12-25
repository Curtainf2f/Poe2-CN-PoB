import data from '../data/references.json' with {type:'json'}
import {parts} from './affixes.ts'
import type {FilterBase} from './filterSettings.ts'

const types:Record<string,string>={护甲:'str',闪避:'dex',护盾:'int'}
export function basePool(base:FilterBase){
  return base.cls.replaceAll(' ','_')+(base.kind?'_'+base.kind.split('/').map(k=>types[k]).join('_'):'')
}

// Crafting stock is independent of the current build and its stat weights.
// All families must be unlocked, so take the latest top tier in this pool.
type Tier={level:number,affixes:string[],source:'全部常规词缀'|'按同类最高物等保守估计'}
const pools=new Map<string,Tier>()
for(const mod of data.mods)for(const table of mod.tables){
  const top=table.rows.reduce((a,b)=>a.level>b.level?a:b)
  for(const pool of table.pools){
    const old=pools.get(pool)
    if(old&&old.level>top.level)continue
    const tier:Tier=old?.level===top.level?old:{level:top.level,affixes:[],source:'全部常规词缀'}
    tier.affixes.push(top.text.replaceAll('\n',' · '))
    pools.set(pool,tier)
  }
}
export function craftTier(base:FilterBase){
  if(base.cls.endsWith('Flasks'))return
  const exact=pools.get(basePool(base))
  if(exact)return exact
  // Some three-defence items lack their own table.
  const level=Math.max(0,...[...pools].filter(([k])=>parts[k]===base.category).map(([,v])=>v.level))
  if(level)return {level,affixes:[],source:'按同类最高物等保守估计'} as Tier
}
