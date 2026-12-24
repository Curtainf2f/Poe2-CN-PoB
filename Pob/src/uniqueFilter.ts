import equipment from '../data/equipmentLibrary.json' with {type:'json'}
import catalog from '../data/filterBases.json' with {type:'json'}
import reference from '../data/filterReference.json' with {type:'json'}
import type {FilterPrices} from './filterPrices.ts'
import type {WhiteBook} from './whiteFilter.ts'
import {hour,rateLeague,validQuote,type Exchange} from './tradeRates.ts'

export const lifetime=6*hour
export type Prices={league:string,base:string,at:number,complete:boolean,sampledE?:number,variants?:boolean,offers:{name:string,unit:string,amount:number,seller:number}[]}
export const tiers=['S','A','B','C','低于 C'] as const
export const premium=new Set([...reference.unique.t1,...reference.unique.multispecialhigh])
export const noteworthy=new Set([...reference.unique.t2,...reference.unique.multispecial])
export const priority=(en:string)=>premium.has(en)?2:noteworthy.has(en)?1:0
export type Limits={enabled:boolean,automatic:boolean,stopBelow:number,hidden:Record<typeof tiers[number],boolean>,c:number,b:number,a:number,s:number,divine:boolean}
export function limits(v?:Partial<Limits>&{hide?:boolean}):Limits{
  const num=(n:number|undefined,f:number)=>typeof n==='number'&&Number.isFinite(n)&&n>0?n:f
  const h=v?.hidden
  return {enabled:v?.enabled===true,automatic:v?.automatic===true||v?.enabled==null,hidden:{S:h?.S===true,A:h?.A===true,B:h?.B===true,
    C:(h?.C??v?.hide)===true,'低于 C':h?.['低于 C']===true},
    stopBelow:v?.stopBelow===0?0:num(v?.stopBelow,10),c:num(v?.c,0),b:num(v?.b,10),a:num(v?.a,50),s:num(v?.s,1),divine:v?.divine!==false}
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
export function filterRates({league,rates,now}:Pick<MarketData,'league'|'rates'|'now'>){
  const feed=league===rateLeague&&rates?.league===league&&rates.nextUpdate>now?rates:undefined
  const d=feed?.divine&&validQuote(feed.divine,now)?feed.divine.buy:undefined
  const c=feed?.chaos&&validQuote(feed.chaos,now)?feed.chaos.buy:undefined
  const regal=feed?.regal&&validQuote(feed.regal,now)?feed.regal.buy:undefined
  const scale=(unit:string)=>unit==='exalted'?1:unit==='divine'?d:unit==='chaos'?c:unit==='regal'?regal:undefined
  return {d,c,regal,scale}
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
    return {name,count:values.length,peak:values[0],price:values[2]}
  })
  const peak=variants.map(v=>v.peak).filter(Boolean).sort((a,b)=>b-a)[0]
  const price=variants.map(v=>v.price).filter(Boolean).sort((a,b)=>b-a)[0]
  const covered=variants.every(v=>v.count>=3)
  return {sellers,variants,peak,price,covered,uncertain}
}

// Stop only when every catalogued unique on this base has a comparable price.
export function uniqueStopPrice(p:Prices,scale:ReturnType<typeof filterRates>['scale']=unit=>unit==='exalted'?1:undefined){
  const target=byBase.get(p.base)
  if(!target||!p.complete||p.offers.length<3*target.names.length)return
  const {price,covered,uncertain}=uniqueEstimate(p,target.names,scale)
  if(covered&&!uncertain)return price
}
export function uniqueStopped(p:Prices|undefined,league:string,base:string,now:number,stopBelow:number){
  if(!stopBelow||!p||p.at>now||!fresh(p,league,base,p.at))return false
  const price=p.sampledE??uniqueStopPrice(p)
  return price!=null&&Number.isFinite(price)&&price>0&&price<stopBelow
}

export function gradeUniques(config:Limits,watch:string[],data:MarketData,worn:string[]=[]){
  const {league,quotes,now}=data
  const {d,c,regal,scale:unitRate}=filterRates(data)
  const top=config.divine?d&&config.s*d:config.s
  const invalid=config.c>config.b||config.b>config.a||top!==undefined&&top<config.a
  const rows=uniqueBases.map(({base,names,random})=>{
    const p=quotes[base.en]
    const known=fresh(p,league,base.name,now)
    const variable=random||p?.variants
    const {sellers,variants,peak,price,covered,uncertain}=uniqueEstimate(known?p:undefined,names,unitRate)
    const stopped=uniqueStopped(p,league,base.name,now,config.stopBelow)
    const protection=invalid?'门槛顺序有误':worn.includes(base.en)?'当前 BD 已装备':watch.includes(base.en)?'手动关注':
      !known?'待更新':uncertain?'样本或汇率不完整':
      !covered?'部分传奇不足三位卖家':variable?'随机或不同词条保护':
      priority(base.en)?'稀有或高价值候选保护':
      top===undefined&&peak>=config.a?'缺少 S 档汇率':''
    const tier=invalid?'未知':top!==undefined&&price>=top?'S':price>=config.a?'A':
      !protection&&peak<config.b?(price>=config.c?'C':'低于 C'):
      !uncertain&&covered&&price>=config.b?'B':'未知'
    const ceiling=tier==='S'?Infinity:tier==='A'?top:tier==='B'?config.a:tier==='C'?config.b:config.c
    const reason=protection|| (tier==='未知'||peak>=(ceiling??Infinity)?'存在更高档报价':'')
    const hide=tier!=='未知'&&config.hidden[tier]&&!reason
    return {base,names,stopped,variants,tier,price,peak,reason:reason||(hide?'按设置隐藏':'按设置显示'),hide,known,at:known?p.at:undefined,count:sellers.size}
  })
  return {rows,invalid,d,c,regal,top,high:config.a}
}
