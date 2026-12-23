import catalog from '../data/filterBases.json' with {type:'json'}
import reference from '../data/filterReference.json' with {type:'json'}
import {hour} from './tradeRates.ts'
import {filterRates,type MarketData,type gradeUniques} from './uniqueFilter.ts'
import {priceGroups} from './valuation.ts'
import type {FilterBase} from './filterBuild.ts'
import {styles,type Rule} from './filterRules.ts'

export type WhitePrefs={enabled:boolean,watchOnly:boolean,high:number,top:number}
export function whitePrefs(v?:Partial<WhitePrefs>):WhitePrefs{
  const amount=(n:number|undefined,fallback:number)=>n!=null&&Number.isFinite(n)&&n>=0.01?n:fallback
  const high=amount(v?.high,10)
  return {enabled:v?.enabled!==false,watchOnly:v?.watchOnly===true,high,top:Math.max(high,amount(v?.top,50))}
}

export const whiteBases=new Map(catalog.bases.filter(b=>!b.cls.endsWith('Flasks')&&
  !catalog.bases.some(c=>c!==b&&(c.name===b.name||c.en===b.en))).map(b=>[b.name,b]))
const byEn=new Map([...whiteBases.values()].map(b=>[b.en,b]))
export type WhiteTarget={base:FilterBase,minLevel:number,key:string}
export type WhitePrices={base:string,minLevel:number,at:number,league:string,
  offers:{seller:number,amount:number,unit:string,indexed:number}[]}
export type WhiteBook=Record<string,WhitePrices>

// Keep separate floors for the same base when the reference names multiple crafting tiers.
export function whiteTargets(prefs:WhitePrefs,watch:FilterBase[],levelFor:(b:FilterBase)=>number,grades?:ReturnType<typeof gradeUniques>){
  const targets=new Map<string,WhiteTarget>()
  function add(en:string,minLevel=1){
    const base=byEn.get(en),key=en+'@'+minLevel
    if(base)targets.set(key,{key,base,minLevel})
  }
  if(prefs.enabled){
    for(const b of watch)add(b.en,levelFor(b))
    if(!prefs.watchOnly){
      for(const en of reference.chance)add(en)
      for(const r of grades?.rows??[])if(r.tier==='S'||r.tier==='A')add(r.base.en)
      for(const {bases,level} of reference.craft)for(const en of bases)add(en,level)
      for(const en of reference.exotic)add(en)
    }
  }
  return [...targets.values()]
}

export function freshWhite(p:WhitePrices|undefined,t:WhiteTarget,league:string,now:number):p is WhitePrices{
  return !!p&&p.league===league&&p.base===t.base.name&&p.minLevel===t.minLevel&&
    Number.isFinite(p.at)&&p.at<=now&&now-p.at<hour&&Array.isArray(p.offers)&&p.offers.length<=10&&
    p.offers.every(o=>o&&Number.isInteger(o.seller)&&o.seller>=0&&typeof o.unit==='string'&&
      Number.isFinite(o.amount)&&o.amount>0&&Number.isFinite(o.indexed)&&o.indexed<=p.at&&now-o.indexed<=24*hour)
}

export function gradeWhites(targets:WhiteTarget[],prefs:WhitePrefs,data?:MarketData){
  const scale=data&&filterRates(data).scale
  return targets.map(t=>{
    const sample=data?.white?.[t.key]
    const p=data&&freshWhite(sample,t,data.league,data.now)?sample:undefined
    const sellers=new Map<number,number>()
    let missing=false
    for(const o of p?.offers??[]){
      const rate=scale?.(o.unit)
      if(!rate||!Number.isFinite(rate*o.amount)){missing=true;continue}
      sellers.set(o.seller,Math.min(sellers.get(o.seller)??Infinity,rate*o.amount))
    }
    const rows=[...sellers.values()].map(price=>({price,at:p?.at??0}))
    const group=priceGroups(new Map([['E',rows]]))[0]
    const price=missing?undefined:group.estimate?.median
    const reason=!p?'待查':missing?'缺少汇率':group.noisy?'报价分散':price==null?'可比卖家不足':price<prefs.high?'沿用原规则':''
    const tier=price==null||price<prefs.high?0:price>=prefs.top?2:1
    return {...t,price,tier,reason,count:group.count,at:p?.at}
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
