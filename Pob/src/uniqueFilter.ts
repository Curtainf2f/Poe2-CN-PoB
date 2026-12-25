import equipment from '../data/equipmentLibrary.json' with {type:'json'}
import catalog from '../data/filterBases.json' with {type:'json'}
import reference from '../data/filterReference.json' with {type:'json'}
import {bookRate,type FilterPrices} from './filterPrices.ts'
import type {WhiteBook} from './whiteFilter.ts'
import {hour,rateLeague,validQuote,type Quote,type Exchange} from './tradeRates.ts'
import {dropBands,presentation,type Presentation} from './filterPresentation.ts'

export const lifetime=6*hour
export type Prices={league:string,base:string,at:number,complete:boolean,sampledE?:number,lowestE?:number,identifiedPeak?:boolean,variants?:boolean,offers:{name:string,unit:string,amount:number,seller:number}[]}
export const premium=new Set([...reference.unique.t1,...reference.unique.multispecialhigh])
export const noteworthy=new Set([...reference.unique.t2,...reference.unique.multispecial])
export const priority=(en:string)=>premium.has(en)?2:noteworthy.has(en)?1:0
export type Limits=Presentation&{enabled:boolean,automatic:boolean,stopBelow:number}
export function limits(v?:Partial<Limits>):Limits{
  return {...presentation(v),enabled:v?.enabled===true,automatic:v?.automatic===true||v?.enabled==null,
    stopBelow:v?.stopBelow!=null&&Number.isFinite(v.stopBelow)&&v.stopBelow>=0?v.stopBelow:10}
}
// Both lookup directions must be unambiguous for white and unique prices.
function unambiguousBases(){
  const names=new Map<string,number>(),english=new Map<string,number>()
  for(const {name,en} of catalog.bases){
    names.set(name,(names.get(name)??0)+1)
    english.set(en,(english.get(en)??0)+1)
  }
  return catalog.bases.filter(b=>names.get(b.name)===1&&english.get(b.en)===1)
}
export const marketBases=unambiguousBases()
const uniquesByBase=new Map<string,typeof equipment.uniques>()
for(const item of equipment.uniques){
  if(!uniquesByBase.has(item.base))uniquesByBase.set(item.base,[])
  uniquesByBase.get(item.base)!.push(item)
}
export const uniqueBases=marketBases.flatMap(base=>{
  const items=uniquesByBase.get(base.name)
  if(!items)return []
  return [{base,names:items.map(i=>i.name),random:items.some(i=>i.explicit.some(m=>/随机|任意一种/.test(m)))}]
}).sort((a,b)=>priority(b.base.en)-priority(a.base.en)||b.names.length-a.names.length)
export type MarketData={league:string,quotes:Record<string,Prices>,rates?:Exchange,now:number,materials?:FilterPrices,white?:WhiteBook}
export function fresh(p:Prices|undefined,league:string,base:string,now:number){
  return !!p&&p.league===league&&p.base===base&&Number.isFinite(p.at)&&p.at<=now&&now-p.at<lifetime&&
    Array.isArray(p.offers)&&p.offers.length<=10&&p.offers.every(o=>o&&typeof o.name==='string'&&
      Number.isFinite(o.amount)&&o.amount>0&&Number.isInteger(o.seller)&&o.seller>=0)
}
export function filterRates({league,rates,now,materials}:Pick<MarketData,'league'|'rates'|'now'|'materials'>){
  const feed=league===rateLeague&&rates?.league===league&&rates.nextUpdate>now?rates:undefined
  function current(rate:Quote|undefined,en:string){
    const direct=rate&&validQuote(rate,now)?rate:undefined
    const other=bookRate(materials,league,now,en)
    return other&&(!direct||other.at>direct.at)?other:direct
  }
  const divine=current(feed?.divine,'Divine Orb'),chaos=current(feed?.chaos,'Chaos Orb')
  const d=divine?.buy,c=chaos?.buy
  const regal=feed?.regal&&validQuote(feed.regal,now)?feed.regal.buy:undefined
  const scale=(unit:string)=>unit==='exalted'?1:unit==='divine'?d:unit==='chaos'?c:unit==='regal'?regal:undefined
  return {d,c,dAt:divine?.at,cAt:chaos?.at,regal,scale}
}

export const beijingRateTime=(at:number)=>new Date(at+8*hour).toISOString().slice(5,16).replace('T',' ')
export function filterRateLabel(data:MarketData){
  const {d,c,dAt,cAt}=filterRates(data)
  const show=(unit:string,buy?:number,at?:number)=>buy&&at!=null?
    '1 '+unit+' ≈ '+Number(buy.toFixed(3))+' E（'+beijingRateTime(at)+'）':'暂无 '+unit+' 汇率'
  return [show('D',d,dAt),show('C',c,cAt)].join(' · ')+(d||c?' · 北京时间':'')
}
const byBase=new Map(uniqueBases.map(t=>[t.base.name,t]))
function uniqueEstimate(p:Prices|undefined,names:string[],unitRate:ReturnType<typeof filterRates>['scale']){
  const offers=p?.offers??[]
  const sellers=new Set<number>(),byName=new Map<string,Map<number,number>>()
  let uncertain=p?.complete!==true
  for(const o of offers){
    const scale=unitRate(o.unit)
    if(!scale||!Number.isFinite(scale*o.amount)||!names.includes(o.name)){uncertain=true;continue}
    sellers.add(o.seller)
    if(!byName.has(o.name))byName.set(o.name,new Map())
    const listings=byName.get(o.name)!
    listings.set(o.seller,Math.max(listings.get(o.seller)??0,scale*o.amount))
  }
  // Three sellers of different uniques are not three quotes for one item.
  const variants=names.map(name=>{
    const values=[...(byName.get(name)?.values()??[])].sort((a,b)=>b-a)
    return {name,count:values.length,price:values[0]}
  })
  const price=variants.map(v=>v.price).filter(Boolean).sort((a,b)=>b-a)[0]
  const covered=variants.every(v=>v.count>=3)
  return {sellers,variants,price,covered,uncertain}
}

// Stop only when every catalogued unique on this base has a comparable price.
export function uniqueStopPrice(p:Prices,scale:ReturnType<typeof filterRates>['scale']=unit=>unit==='exalted'?1:undefined){
  const target=byBase.get(p.base)
  if(!target||!p.complete||p.offers.length<3*target.names.length)return
  const {price,covered,uncertain}=uniqueEstimate(p,target.names,scale)
  if(covered&&!uncertain)return price
}
// Retain the newest evidence separately from the lowest complete valuation.
export function mergeUnique(p:Prices,previous?:Prices):Prices{
  const old=previous?.base===p.base&&previous.league===p.league?previous:undefined
  const latest=old&&old.at>p.at?old:p
  const low=(q:Prices)=>q.identifiedPeak?Math.min(q.lowestE??Infinity,q.sampledE??uniqueStopPrice(q)??Infinity):Infinity
  const lowestE=Math.min(low(p),old?low(old):Infinity)
  return Number.isFinite(lowestE)&&lowestE>0?{...latest,lowestE}:latest
}
export function uniqueStopped(p:Prices|undefined,league:string,base:string,now:number,stopBelow:number){
  if(!stopBelow||!p||p.at>now||!fresh(p,league,base,p.at))return false
  const price=p.lowestE??(p.identifiedPeak?p.sampledE:undefined)??uniqueStopPrice(p)
  return price!=null&&Number.isFinite(price)&&price>0&&price<stopBelow
}

export function gradeUniques(config:Limits,watch:string[],data:MarketData,worn:string[]=[]){
  const {league,quotes,now}=data
  const {d,c,regal,scale:unitRate}=filterRates(data)
  const {top,invalid,tier:band,step}=dropBands(config,d,c)
  const rows=uniqueBases.map(({base,names,random})=>{
    const p=quotes[base.en]
    const known=fresh(p,league,base.name,now)
    const variable=random||p?.variants
    const {sellers,variants,price:peak,covered,uncertain}=uniqueEstimate(known?p:undefined,names,unitRate)
    const price=peak&&p?.lowestE?Math.min(peak,p.lowestE):peak
    const stopped=uniqueStopped(p,league,base.name,now,config.stopBelow)
    const protection=worn.includes(base.en)?'当前 BD 已装备':watch.includes(base.en)?'手动关注':
      !known?'待更新':uncertain?'样本或汇率不完整':
      !covered?'部分传奇不足三位卖家':variable?'随机或不同词条保护':''
    const suggested=band(price)
    const tier=(!covered||uncertain||variable)&&suggested!=='SS'&&suggested!=='S'&&suggested!=='A'?'未知':suggested
    // A previous low price may stop updates. Hiding needs a current, complete
    // sample whose highest listing is still below the shared floor.
    const hide=!protection&&peak<config.stopBelow
    return {base,names,stopped,lowestE:p?.lowestE,variants,tier,step:step(tier,price),price,peak,reason:hide?'低于通用门槛':protection||'达到通用门槛',hide,known,at:known?p.at:undefined,count:sellers.size}
  })
  return {rows,invalid,d,c,regal,top,config}
}
