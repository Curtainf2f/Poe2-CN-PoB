import reference from '../data/filterReference.json' with {type:'json'}
import {hour} from './tradeRates.ts'
import {filterRates,marketBases,type MarketData,type gradeUniques} from './uniqueFilter.ts'
import {priceGroups} from './valuation.ts'
import type {FilterBase} from './filterBuild.ts'
import {styles,type Rule} from './filterRules.ts'

export const whiteCacheHours=[1,6,24] as const
export type WhitePrefs={enabled:boolean,watchOnly:boolean,stopBelow:number,high:number,top:number,cacheHours:typeof whiteCacheHours[number]}
export function whitePrefs(v?:Partial<WhitePrefs>):WhitePrefs{
  const amount=(n:number|undefined,fallback:number)=>n!=null&&Number.isFinite(n)&&n>=0.01?n:fallback
  const high=amount(v?.high,10)
  const cacheHours=whiteCacheHours.find(n=>n===v?.cacheHours)??6
  return {enabled:v?.enabled!==false,watchOnly:v?.watchOnly===true,stopBelow:v?.stopBelow===0?0:amount(v?.stopBelow,10),high,top:Math.max(high,amount(v?.top,50)),cacheHours}
}

export const whiteBases=new Map(marketBases.filter(b=>!b.cls.endsWith('Flasks')).map(b=>[b.name,b]))
const byEn=new Map([...whiteBases.values()].map(b=>[b.en,b]))
export type WhiteTarget={base:FilterBase,minLevel:number,key:string,watched:boolean}
export type WhitePrices={base:string,minLevel:number,at:number,league:string,sampledE?:number,
  offers:{seller:number,amount:number,unit:string,indexed:number}[]}
export type WhiteBook=Record<string,WhitePrices>

// Keep separate floors for the same base when the reference names multiple crafting tiers.
export function whiteTargets(prefs:WhitePrefs,watch:FilterBase[],levelFor:(b:FilterBase)=>number,grades?:ReturnType<typeof gradeUniques>){
  const targets=new Map<string,WhiteTarget>()
  function add(en:string,minLevel=1,watched=false){
    const base=byEn.get(en),key=en+'@'+minLevel
    if(base&&!targets.has(key))targets.set(key,{key,base,minLevel,watched})
  }
  if(prefs.enabled){
    for(const b of watch)add(b.en,levelFor(b),true)
    if(!prefs.watchOnly){
      for(const en of reference.chance)add(en)
      for(const r of grades?.rows??[])if(r.tier==='S'||r.tier==='A')add(r.base.en)
      for(const {bases,level} of reference.craft)for(const en of bases)add(en,level)
      for(const en of reference.exotic)add(en)
    }
  }
  return [...targets.values()]
}

export function freshWhite(p:WhitePrices|undefined,t:Pick<WhiteTarget,'base'|'minLevel'>,league:string,now:number,cacheHours=1):p is WhitePrices{
  return !!p&&p.league===league&&p.base===t.base.name&&p.minLevel===t.minLevel&&
    Number.isFinite(p.at)&&p.at<=now&&now-p.at<cacheHours*hour&&Array.isArray(p.offers)&&p.offers.length<=10&&
    p.offers.every(o=>o&&Number.isInteger(o.seller)&&o.seller>=0&&typeof o.unit==='string'&&
      Number.isFinite(o.amount)&&o.amount>0&&Number.isFinite(o.indexed)&&o.indexed<=p.at&&now-o.indexed<=24*hour)
}

export function whiteEstimate(p?:WhitePrices,scale:ReturnType<typeof filterRates>['scale']=unit=>unit==='exalted'?1:undefined){
  const sellers=new Map<number,number>()
  let missing=false
  for(const o of p?.offers??[]){
    const rate=scale(o.unit)
    if(!rate||!Number.isFinite(rate*o.amount)){missing=true;continue}
    sellers.set(o.seller,Math.min(sellers.get(o.seller)??Infinity,rate*o.amount))
  }
  const rows=[...sellers.values()].map(price=>({price,at:p?.at??0}))
  const group=priceGroups(new Map([['E',rows]]))[0]
  const price=missing?undefined:group.estimate?.median
  return {price,group,missing}
}

// A historical median may suppress a search, but never promote an expired drop.
export function whiteStopped(p:WhitePrices|undefined,t:Pick<WhiteTarget,'base'|'minLevel'>,league:string,now:number,stopBelow:number){
  if(!stopBelow||!p||p.at>now||!freshWhite(p,t,league,p.at))return false
  const price=p.sampledE??whiteEstimate(p).price
  return price!=null&&Number.isFinite(price)&&price>0&&price<stopBelow
}

// When a partial run has aged out, cover the missing bases before refreshing its prefix.
export function whiteQueue(targets:WhiteTarget[],book:WhiteBook,league:string,now:number,cacheHours:number,stopBelow=whitePrefs().stopBelow){
  const ageKey=(t:WhiteTarget)=>book[t.key]?.at??0
  const pending=targets.filter(t=>!freshWhite(book[t.key],t,league,now,cacheHours)&&!whiteStopped(book[t.key],t,league,now,stopBelow))
  pending.sort((a,b)=>Number(b.watched)-Number(a.watched)||ageKey(a)-ageKey(b))
  // A complete lower-level search can also answer stricter floors on the local service.
  const groups=new Map<string,WhiteTarget[]>()
  for(const t of pending){
    const key=t.watched||ageKey(t)?t.key:t.base.en
    if(!groups.has(key))groups.set(key,[])
    groups.get(key)!.push(t)
  }
  return [...groups.values()].flatMap(group=>group.sort((a,b)=>a.minLevel-b.minLevel))
}

export function gradeWhites(targets:WhiteTarget[],prefs:WhitePrefs,data?:MarketData){
  const scale=data&&filterRates(data).scale
  return targets.map(t=>{
    const sample=data?.white?.[t.key]
    const p=data&&freshWhite(sample,t,data.league,data.now,prefs.cacheHours)?sample:undefined
    const {price,group,missing}=whiteEstimate(p,scale)
    const stopped=whiteStopped(sample,t,data?.league??'',data?.now??0,prefs.stopBelow)
    const reason=stopped?'低价停查':!p?'待查':missing?'缺少汇率':group.noisy?'报价分散':price==null?'可比卖家不足':price<prefs.high?'沿用原规则':''
    const tier=price==null||price<prefs.high?0:price>=prefs.top?2:1
    return {...t,price,tier,stopped,reason,count:group.count,at:p?.at}
  }).sort((a,b)=>b.tier-a.tier||b.minLevel-a.minLevel||(b.price??0)-(a.price??0))
}

export function whiteRules(rules:Rule[],rows:ReturnType<typeof gradeWhites>){
  for(const r of rows){
    if(!r.tier)continue
    rules.push({name:r.tier===2?'国服高价白底':'国服重点白底',bases:[r.base.en],rarity:'普通',
      minLevel:r.minLevel>1?r.minLevel:undefined,when:[['mirrored',false],['corrupted',false]],
      style:r.tier===2?styles.top:styles.pin,
      reason:'物等 ≥ '+r.minLevel+' 的普通白底，'+r.count+' 位卖家低价挂牌中位数 '+Number(r.price!.toFixed(2))+' E。'})
  }
}
