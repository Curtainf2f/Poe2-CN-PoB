import equipment from '../data/equipmentLibrary.json' with {type:'json'}
import catalog from '../data/filterBases.json' with {type:'json'}
import {hour,rateLeague,validQuote,type Exchange} from './tradeRates.ts'

export const lifetime=6*hour
export type Prices={league:string,base:string,at:number,complete:boolean,variants?:boolean,offers:{name:string,unit:string,amount:number,seller:number}[]}
export const tiers=['S','A','B','C','低于 C'] as const
export type Limits={enabled:boolean,hidden:Record<typeof tiers[number],boolean>,c:number,b:number,a:number,s:number,divine:boolean}
export function limits(v?:Partial<Limits>&{hide?:boolean}):Limits{
  const num=(n:number|undefined,f:number)=>typeof n==='number'&&Number.isFinite(n)&&n>0?n:f
  const h=v?.hidden
  return {enabled:v?.enabled===true,hidden:{S:h?.S===true,A:h?.A===true,B:h?.B===true,
    C:(h?.C??v?.hide)===true,'低于 C':h?.['低于 C']===true},
    c:num(v?.c,0),b:num(v?.b,10),a:num(v?.a,50),s:num(v?.s,1),divine:v?.divine!==false}
}
// Only ship exact, unambiguous internal base names to the filter.
export const uniqueBases=catalog.bases.flatMap(base=>{
  const items=equipment.uniques.filter(i=>i.base===base.name)
  if(!items.length||catalog.bases.some(b=>b!==base&&(b.name===base.name||b.en===base.en)))return []
  return [{base,names:items.map(i=>i.name),random:items.some(i=>i.explicit.some(m=>/随机|任意一种/.test(m)))}]
}).sort((a,b)=>b.names.length-a.names.length)
export type MarketData={league:string,quotes:Record<string,Prices>,rates?:Exchange,now:number}
export function fresh(p:Prices|undefined,league:string,base:string,now:number){
  return !!p&&p.league===league&&p.base===base&&Number.isFinite(p.at)&&p.at<=now&&now-p.at<lifetime&&
    Array.isArray(p.offers)&&p.offers.length<=10&&p.offers.every(o=>o&&typeof o.name==='string'&&
      Number.isFinite(o.amount)&&o.amount>0&&Number.isInteger(o.seller)&&o.seller>=0)
}
export function gradeUniques(config:Limits,watch:string[],data:MarketData){
  const {league,quotes,rates,now}=data
  const feed=league===rateLeague&&rates?.league===league&&rates.nextUpdate>now?rates:undefined
  const d=feed?.divine&&validQuote(feed.divine,now)?feed.divine.buy:undefined
  const c=feed?.chaos&&validQuote(feed.chaos,now)?feed.chaos.buy:undefined
  const regal=feed?.regal&&validQuote(feed.regal,now)?feed.regal.buy:undefined
  const top=config.divine?d&&config.s*d:config.s
  const invalid=config.c>config.b||config.b>config.a||top!==undefined&&top<config.a
  const rows=uniqueBases.map(({base,names,random})=>{
    const p=quotes[base.en]
    const known=fresh(p,league,base.name,now)
    const variable=random||p?.variants
    const offers=known?p.offers:[]
    const sellers=new Map<number,number>()
    let uncertain=!known||p.complete!==true
    for(const o of offers){
      const scale=o.unit==='exalted'?1:o.unit==='divine'?d:o.unit==='chaos'?c:o.unit==='regal'?regal:undefined
      if(!scale||!names.includes(o.name))uncertain=true
      if(scale)sellers.set(o.seller,Math.max(sellers.get(o.seller)??0,scale*o.amount))
    }
    const sorted=[...sellers.values()].sort((a,b)=>b-a)
    const peak=sorted[0],price=sorted[2]
    const covered=names.every(name=>new Set(offers.filter(o=>o.name===name).map(o=>o.seller)).size>=3)
    const protection=invalid?'门槛顺序有误':!known?'待更新':uncertain?'样本或汇率不完整':
      !covered?'部分传奇不足三位卖家':variable?'随机或不同词条保护':watch.includes(base.en)?'手动关注':
      top===undefined&&peak>=config.a?'缺少 S 档汇率':''
    const tier=invalid?'未知':top!==undefined&&price>=top?'S':price>=config.a?'A':
      !protection&&peak<config.b?(price>=config.c?'C':'低于 C'):
      !uncertain&&covered&&price>=config.b?'B':'未知'
    const ceiling=tier==='S'?Infinity:tier==='A'?top:tier==='B'?config.a:tier==='C'?config.b:config.c
    const reason=protection|| (tier==='未知'||peak>=(ceiling??Infinity)?'存在更高档报价':'')
    const hide=tier!=='未知'&&config.hidden[tier]&&!reason
    return {base,names,tier,price,peak,reason:reason||(hide?'按设置隐藏':'按设置显示'),hide,known,at:known?p.at:undefined,count:sellers.size}
  })
  return {rows,invalid,d,c,regal,top}
}
