import snapshot from '../data/crafting.json' with {type:'json'}
import baseData from '../data/filterBases.json' with {type:'json'}
import {basePool} from './baseTiers.ts'
import {special} from './affixes.ts'
import type {FilterBase} from './filterSettings.ts'
import type {Item} from './equipment.ts'
import {activePrices,type FilterPrices} from './filterPrices.ts'
import {rateLeague,validQuote} from './tradeRates.ts'

export const craftSource=snapshot.source,craftDate=snapshot.date
export type Material={slug?:string,kind:string,min?:number,max?:number,category?:string}
export const materials=new Map<string,Material>(Object.entries(snapshot.materials))
export const sourceOf=(name:string)=>craftSource+(materials.get(name)?.slug??'Modifiers')
export const kinds=['normal','essence','perfect_essence','desecrated','bloodmark','Rune','UniqueRune','SoulCore','Idol','AbyssalEye'] as const
export type Kind=typeof kinds[number]
export type Side='前缀'|'后缀'|'插槽'
export type CraftMod={id:number,name:string,text:string,side:Side,level:number,groups:string[],tags:string[],weight:number,kind:Kind,tier?:number}
export const craftBases=baseData.bases as FilterBase[]
const gems:Record<string,string>={红玉:'Ruby',翡翠:'Emerald',蓝玉:'Sapphire',宝钻:'Diamond'}
const aliases:Record<string,string>={胸甲:'护甲',弓:'弓类',短杖:'权杖',爪:'爪类'}
const pools:Record<string,Partial<Record<Kind,number[]>>>=snapshot.pools
const duplicates=new Set(craftBases.filter((b,i)=>craftBases.findIndex(x=>x.name===b.name&&x.category===b.category)!==i).map(b=>b.name))
export const startingBases=craftBases.filter(b=>!duplicates.has(b.name)&&Object.hasOwn(pools,basePool(b)))
const implicit=new Map<string,Set<string>>()
for(const m of special)if(m.kind==='固有'){
  if(!implicit.has(m.name))implicit.set(m.name,new Set())
  implicit.get(m.name)!.add(m.text)
}
export const implicitOf=(name:string)=>[...implicit.get(name)??[]]
export function whiteCraftRaw(name:string,level:number){
  const b=startingBases.find(x=>x.name===name)
  if(!b||!Number.isInteger(level)||level<1||level>100)throw Error('请指定无歧义的白底名称与物等 1–100。')
  return ['物品类别: '+b.category,'稀有度: 普通',b.name,'--------','物品等级: '+level].join('\n')
}
export function resolveBase(item:Item){
  const category=Object.hasOwn(aliases,item.category)?aliases[item.category]:item.category
  const matches=(n:string)=>item.base===n||!item.base&&(item.name===n||item.rarity==='魔法'&&item.name.endsWith(' '+n))
  const options=craftBases.filter(b=>b.category===category&&matches(b.name))
  const base=options.length===1?options[0]:options.find(b=>b.level===item.requiredLevel&&options.filter(x=>x.level===b.level).length===1)
  const gem=category==='珠宝'?Object.keys(gems).find(matches):undefined
  const key=base?basePool(base):gem?gems[gem]:''
  return {name:base?.name??gem??(item.base||item.name),category,key,base,gem,known:Object.hasOwn(pools,key)}
}
// Group by family for blocking, by family AND text for tiers. Several distinct
// effects can share a single exclusion group (notably on jewels).
export const shape=(s:string)=>s.replace(/[\s·+\d().%％—–-]/gu,'').replaceAll('，',',')
const cache=new Map<string,CraftMod[]>()
export function craftPool(key:string){
  if(!Object.hasOwn(pools,key))return []
  const saved=cache.get(key)
  if(saved)return saved
  const all:CraftMod[]=[]
  for(const kind of kinds)for(const id of pools[key][kind]??[]){
    const [name,text,side,level,groups,weight,tags]=snapshot.records[id] as [string,string,number,number,string[],number,string[]]
    all.push({id,name,text,side:side===1?'前缀':side===2?'后缀':'插槽',level,groups,weight,tags,kind})
  }
  const tiers=new Map<string,Set<number>>()
  const family=(r:CraftMod)=>[r.side,r.groups.join(),shape(r.text)].join('/')
  for(const r of all)if(r.kind==='normal'){
    const k=family(r)
    if(!tiers.has(k))tiers.set(k,new Set())
    tiers.get(k)!.add(r.level)
  }
  for(const r of all)if(r.kind==='normal')r.tier=1+[...tiers.get(family(r))!].filter(n=>n>r.level).length
  cache.set(key,all)
  return all
}
export type CraftPrices=Record<string,number>
export function craftPrices(feed:FilterPrices,now=Date.now()){
  const prices:CraftPrices={},times:Record<string,number>={}
  for(const q of activePrices(feed,rateLeague,now).values()){
    // The filter tolerates older quotes and cached D conversions. Only use
    // current, confirmed E books here, where a stale quote could justify a craft.
    if(!validQuote(q,now)||q.unit!=='e'||(!q.active&&!q.ceiling)||materials.get(q.name)?.category!==q.category)continue
    prices[q.name]=q.raw
    times[q.name]=q.at
  }
  return {prices,times}
}
export function materialLookup(query:string){
  return [...materials].filter(([name,m])=>name.includes(query)||m.category?.includes(query)||m.slug?.toLowerCase().includes(query.toLowerCase()))
    .map(([name,m])=>({name,...m,url:sourceOf(name)}))
}
