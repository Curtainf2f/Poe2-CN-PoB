import reference from '../data/filterReference.json' with {type:'json'}
import {hour,rateLeague} from './tradeRates.ts'
import {filterRates,marketBases,uniqueBases,type MarketData,uniqueStopPrice,validUnique,type Prices} from './uniqueFilter.ts'
import {craftTier} from './baseTiers.ts'
import {priceGroups} from './valuation.ts'
import type {FilterBase} from './filterBuild.ts'
import {activePrices,filterQuote} from './filterPrices.ts'
import {dropBands,dropStyle,presentation} from './filterPresentation.ts'
import {categoryStyle} from './filterHighlights.ts'
import type {Rule} from './filterRules.ts'

export const whiteCacheHours=[1,6,24] as const
export type WhitePrefs={enabled:boolean,watchOnly:boolean,stopBelow:number,cacheHours:typeof whiteCacheHours[number]}
export function whitePrefs(v?:Partial<WhitePrefs>):WhitePrefs{
  const cacheHours=whiteCacheHours.find(n=>n===v?.cacheHours)??6
  return {enabled:v?.enabled!==false,watchOnly:v?.watchOnly===true,stopBelow:v?.stopBelow!=null&&Number.isFinite(v.stopBelow)&&v.stopBelow>=0?v.stopBelow:10,cacheHours}
}

export const whiteBases=new Map(marketBases.filter(b=>!b.cls.endsWith('Flasks')).map(b=>[b.name,b]))
const byEn=new Map([...whiteBases.values()].map(b=>[b.en,b]))
type Level={minLevel:number,lower?:true}
export type WhiteTarget=Level&{base:FilterBase,key:string,watched:boolean}
export type WhitePrices=Level&{base:string,at:number,league:string,sampledE?:number,
  excluded?:{quality:number,sockets:number,mods:number,other:number},
  offers:{seller:number,amount:number,unit:string,indexed:number,level?:number}[]}
export type WhiteBook=Record<string,WhitePrices>
export const whiteKey=(base:FilterBase,t:Level)=>base.en+(t.lower?'@>=':'@')+t.minLevel
export const whiteLevel=(t:Level)=>'物等 ≥ '+t.minLevel
export function lowerWhite(base:FilterBase,minLevel:number):WhiteTarget|undefined{
  if(!Number.isInteger(minLevel)||minLevel<1||minLevel>=(minimumWhiteLevel(base.name)??0)||whiteBases.get(base.name)?.en!==base.en)return
  return {base,minLevel,lower:true,key:whiteKey(base,{minLevel,lower:true}),watched:false}
}

export const craftingNames=new Set([...reference.craft.flatMap(r=>r.bases),...reference.exotic])
// Only a reference listing below the full pool's threshold justifies a blind probe.
const probeLevels=new Map<string,number>()
for(const {bases,level} of reference.craft)for(const en of bases){
  if(level<(probeLevels.get(en)??Infinity))probeLevels.set(en,level)
}
export function referenceProbe(base:FilterBase){
  const level=probeLevels.get(base.en)
  return level&&lowerWhite(base,level)
}
export const chanceBases=new Set(uniqueBases.filter(r=>whiteBases.has(r.base.name)).map(r=>r.base.name))
export const chanceCatalog=uniqueBases.filter(r=>chanceBases.has(r.base.name))
export const chanceTarget=(base:FilterBase):WhiteTarget=>({base,key:base.en+'@1',minLevel:1,watched:false})
type OrbCost={buy:number,at:number}
// Even a guaranteed success must cover one orb. Never infer success odds.
export function belowOrb(orb:OrbCost|undefined,p:Prices|undefined,league:string,now:number,scale?:ReturnType<typeof filterRates>['scale']){
  if(!orb||league!==rateLeague||!filterQuote(orb,now)||
    !p?.identifiedFloor||!validUnique(p,league,p.base,now)||p.variants)return false
  const peak=uniqueStopPrice(p,scale)
  return peak!=null&&peak>0&&peak<orb.buy
}
export function chanceItems(data?:MarketData){
  const q=data&&activePrices(data.materials,data.league,data.now).get('Orb of Chance')
  const orb=q?.ceiling?{buy:q.buy,at:q.at}:undefined
  const scale=data&&filterRates(data).scale
  const rows=chanceCatalog.filter(r=>reference.chance.includes(r.base.en)).map(({base,names})=>{
    const sample=data?.quotes[base.en]
    const skip=!!data&&sample?.base===base.name&&belowOrb(orb,sample,data.league,data.now,scale)
    return {base,names,skip}
  })
  return {rows,orb,targets:rows.filter(r=>!r.skip).map(r=>chanceTarget(r.base))}
}
export function minimumWhiteLevel(name:string){
  const base=whiteBases.get(name)
  return base&&craftTier(base)?.level
}
export function whiteTargets(prefs:WhitePrefs,watch:FilterBase[],levelFor:(b:FilterBase)=>number){
  const targets=new Map<string,WhiteTarget>()
  function add(en:string,watched=false){
    const base=byEn.get(en)
    if(!base||targets.has(en))return
    const tier=craftTier(base)
    if(!tier)return
    const minLevel=Math.max(tier.level,levelFor(base))
    targets.set(en,{key:en+'@'+minLevel,base,minLevel,watched})
  }
  if(prefs.enabled){
    for(const b of watch)add(b.en,true)
    if(!prefs.watchOnly)for(const en of craftingNames)add(en)
  }
  return [...targets.values()]
}

type Comparable=Level&{base:FilterBase}
// Check the 24-hour listing window at sampling. Age since sampling only
// determines when the next search should run.
export function validWhite(p:WhitePrices|undefined,t:Comparable,league:string,now:number):p is WhitePrices{
  return !!p&&typeof p==='object'&&!('exact' in p)&&p.league===league&&p.base===t.base.name&&p.minLevel===t.minLevel&&p.lower===t.lower&&
    (p.lower===undefined||p.lower===true&&!!lowerWhite(t.base,t.minLevel))&&
    Number.isFinite(p.at)&&p.at>0&&p.at<=now&&Array.isArray(p.offers)&&p.offers.length<=10&&
    p.offers.every(o=>o&&Number.isInteger(o.seller)&&o.seller>=0&&
      (o.level===undefined||Number.isInteger(o.level)&&o.level>=p.minLevel&&o.level<=100)&&typeof o.unit==='string'&&
      Number.isFinite(o.amount)&&o.amount>0&&Number.isFinite(o.indexed)&&o.indexed<=p.at&&p.at-o.indexed<=24*hour)
}

export function freshWhite(p:WhitePrices|undefined,t:Comparable,league:string,now:number,cacheHours=1):p is WhitePrices{
  return validWhite(p,t,league,now)&&now-p.at<cacheHours*hour&&p.offers.every(o=>now-o.indexed<=24*hour)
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
  const median=missing?undefined:group.estimate?.median
  const sorted=[...sellers.values()].sort((a,b)=>a-b)
  // Three independent cheaper substitutes cap a crafting base's asking price.
  // Keep the standalone Orb of Chance market on its existing median.
  const price=median==null||p?.minLevel===1&&!p.lower?median:Math.min(median,sorted[2])
  const lowest=missing?undefined:sorted[0]
  return {price,median,group,missing,indicative:rows.length<3?lowest:undefined,lowest}
}

function emptyReason(p:WhitePrices){
  const x=p.excluded
  if(!x)return '暂无符合物等的挂牌'
  const desc=[x.quality&&x.quality+' 件带品质',x.sockets&&x.sockets+' 件有孔',x.mods&&x.mods+' 件带词缀',x.other&&x.other+' 件不可比'].filter(Boolean)
  return desc.length?'已排除 '+desc.join('、'):'近 24 小时暂无符合物等的挂牌'
}

export function whiteStopped(p:WhitePrices|undefined,t:Comparable,league:string,now:number,stopBelow:number){
  if(!stopBelow||!validWhite(p,t,league,now))return false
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

export function gradeWhites(targets:WhiteTarget[],prefs:WhitePrefs,data?:MarketData,config=presentation()){
  const rates=data&&filterRates(data),scale=rates?.scale
  const bands=dropBands(config,rates?.d,rates?.c)
  // A bid for ilvl >= n accepts every higher level of the same base. Work
  // downwards so a later page or a thin market can never invert that order.
  const ceilings=new Map<string,{price:number,minLevel:number}>()
  return [...targets].sort((a,b)=>b.minLevel-a.minLevel).map(t=>{
    const sample=data?.white?.[t.key]
    const p=data&&validWhite(sample,t,data.league,data.now)?sample:undefined
    const estimate=whiteEstimate(p,scale)
    const {group,missing,indicative,lowest,median}=estimate
    const craft=t.lower||t.minLevel>1
    const ceiling=craft?ceilings.get(t.base.en):undefined
    const cappedBy=ceiling&&estimate.price!=null&&estimate.price>ceiling.price?ceiling:undefined
    const price=cappedBy?.price??estimate.price
    if(craft&&price!=null&&!cappedBy)ceilings.set(t.base.en,{price,minLevel:t.minLevel})
    const stopped=whiteStopped(sample,t,data?.league??'',data?.now??0,prefs.stopBelow)
    const due=!stopped&&(!data||!freshWhite(p,t,data.league,data.now,prefs.cacheHours))
    const below=price!=null&&price<prefs.stopBelow
    const excluded=price==null?stopped:below
    const reason=below?'低于通用门槛':excluded?'低价停查 · 暂无有效报价':!p?'待查':missing?'缺少汇率':
      group.noisy?'报价分散':t.lower&&!p.offers.length?emptyReason(p):price==null?'可比卖家不足':''
    const tier=bands.tier(price)
    const value=dropStyle(tier,config,bands.step(tier,price))
    const style=price==null?value:categoryStyle(value,craft?'做装白底':'机会石白装')
    const levels=p?.offers.flatMap(o=>o.level==null?[]:[o.level])??[]
    const observed=levels.length?[Math.min(...levels),Math.max(...levels)]:undefined
    const hint=t.lower&&indicative!=null?'最低挂牌 '+Number(indicative.toFixed(2))+' E，卖家不足 3 位':undefined
    const pending=!!hint&&!excluded&&Math.min(indicative!,ceiling?.price??Infinity)>=prefs.stopBelow
    return {...t,price,tier,style,stopped,due,below,excluded,reason,count:group.count,at:p?.at,
      median,lowest,observed,cappedBy:cappedBy?.minLevel,hint,pending}
  }).sort((a,b)=>(b.price??0)-(a.price??0)||b.minLevel-a.minLevel)
}

type WhiteGrade=ReturnType<typeof gradeWhites>[number]
export function gradeCraft(targets:WhiteTarget[],prefs:WhitePrefs,data?:MarketData,config=presentation()){
  const keys=new Set(targets.map(t=>t.key))
  const floors=new Map<string,WhiteTarget>()
  const book=data?.white??{}
  for(const [key,p] of Object.entries(book)){
    if(!p?.lower||p.league!==data?.league)continue
    const base=whiteBases.get(p.base),t=base&&lowerWhite(base,p.minLevel)
    if(!t||key!==t.key||!validWhite(p,t,p.league,data.now))continue
    floors.set(key,t)
    // A manually priced base can have a full-tier quote outside the regular list.
    const minLevel=craftTier(t.base)!.level,fullKey=whiteKey(t.base,{minLevel})
    if(!keys.has(fullKey)&&book[fullKey]&&data&&validWhite(book[fullKey],{base:t.base,minLevel},data.league,data.now))
      floors.set(fullKey,{base:t.base,minLevel,key:fullKey,watched:false})
  }
  const rows=gradeWhites([...targets,...floors.values()],prefs,data,config)
  return {whites:rows.filter(t=>keys.has(t.key)),floors:rows.filter(t=>!keys.has(t.key))}
}

export function whiteBasis(r:WhiteGrade){
  const n=(price:number)=>Number(price.toFixed(2))+' E'
  if(!r.price)return r.hint??r.reason
  const cap=r.cappedBy?'，受物等 ≥ '+r.cappedBy+' 的替代价限制':r.median!>r.price?'，按第三低挂牌价封顶':''
  return r.count+' 位可比卖家，估价 '+n(r.price)+cap
}

export function whiteRules(rules:Rule[],rows:WhiteGrade[],chance=false){
  // Higher thresholds must win before any broader >= rule. Omit duplicate
  // prices where the broader threshold already gives identical protection.
  const last=new Map<string,number>()
  const keep:WhiteGrade[]=[]
  for(const r of [...rows].sort((a,b)=>a.minLevel-b.minLevel)){
    if(r.price==null||r.excluded||last.get(r.base.en)===r.price)continue
    last.set(r.base.en,r.price)
    keep.push(r)
  }
  for(const r of keep.reverse()){
    const name=(chance?'机会石白装 ':'白装基底 ')+r.tier
    rules.push({name,bases:[r.base.en],rarity:'普通',
      minLevel:chance?undefined:r.minLevel,when:[['mirrored',false],['corrupted',false]],
      style:r.style,
      reason:(chance?'机会石候选白装，不限物等':whiteLevel(r)+' 的做装白底')+'，'+whiteBasis(r)+'。'})
  }
}

export function pendingFloorRules(rules:Rule[],floors:WhiteGrade[]){
  for(const r of floors)if(r.pending)rules.push({name:'白装基底 挂牌参考',bases:[r.base.en],rarity:'普通',
    minLevel:r.minLevel,when:[['mirrored',false],['corrupted',false]],style:r.style,
    reason:r.hint+'。仅作参考，不参与价格分档或低价停查。'})
}
