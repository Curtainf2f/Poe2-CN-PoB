import {z} from 'zod'
import {validUnique,mergeUnique,uniqueBases,type MarketData} from './uniqueFilter.ts'
import {validWhite,whiteKey,whiteBases} from './whiteFilter.ts'
import {mergeMaterials,mergeFilterRates} from './filterPrices.ts'
import {hour,rateLeague} from './tradeRates.ts'
import {lifetime,priceGroups} from './valuation.ts'

const text=z.string(),num=z.number(),positive=num.positive(),count=z.int().nonnegative()
const offer=z.object({unit:text,amount:positive,seller:count})
const sample=z.object({league:text,base:text,at:num,sampledE:positive.optional()})
const unique=sample.extend({lowestE:positive.optional(),identifiedFloor:z.boolean().optional(),complete:z.boolean(),variants:z.boolean().optional(),offers:offer.extend({name:text}).array().max(60)})
const white=sample.extend({lower:z.literal(true).optional(),exact:z.never().optional(),minLevel:z.int().min(1).max(100),
  excluded:z.object({quality:count,sockets:count,mods:count,other:count}).optional(),
  offers:offer.extend({indexed:num,level:z.int().min(1).max(100).optional()}).array().max(10)})
const quote=z.object({buy:positive,at:num})
const feed=z.object({league:z.literal(rateLeague),fetchedAt:num,nextUpdate:num})
const currencies=z.object({divine:quote.optional(),chaos:quote.optional(),regal:quote.optional()})
const rates=feed.extend({...currencies.shape,previous:currencies.optional()})
const book=z.object({unit:z.enum(['e','d']),raw:positive,rawSell:positive.optional(),at:positive})
const materials=feed.extend({history:z.record(text,book).optional(),
  prices:z.record(text,quote.extend({...book.shape,name:text,category:text,quotedAt:num.optional(),ceiling:num.optional(),active:z.boolean().optional()}))})
const online=z.object({league:text,relaxed:z.boolean(),total:count,requested:count,collected:num,
  queryId:text.optional(),floor:z.object({price:positive,queryId:text,requested:count}).nullish().catch(undefined),
  excluded:z.record(text,count),groups:z.object({unit:text,currency:text,byListing:count,
    samples:z.object({price:positive,at:num}).array()}).array()})
const bases=new Map(uniqueBases.map(({base})=>[base.name,base.en]))
export type Cache=Pick<MarketData,'quotes'|'white'|'rates'|'materials'>&{online?:Record<string,z.infer<typeof online>>}

// Never retain request bodies, seller names, credentials or travel handles.
export function mergeCache(target:Cache,league:string,source:unknown,now=Date.now()){
  if(!source||typeof source!=='object')return
  const data=source as Partial<Cache>
  for(const [key,value] of Object.entries(data.quotes??{})){
    const p=unique.safeParse(value).data
    if(p&&bases.get(p.base)===key&&validUnique(p,league,p.base,now))target.quotes[key]=mergeUnique(p,target.quotes[key])
  }
  for(const [key,value] of Object.entries(data.white??{})){
    const p=white.safeParse(value).data,base=p&&whiteBases.get(p.base)
    if(p&&base&&key===whiteKey(base,p)&&validWhite(p,{base,minLevel:p.minLevel,lower:p.lower},league,now)&&
      p.at>(target.white?.[key]?.at??0))(target.white??={})[key]=p
  }
  if(league===rateLeague){
    const r=rates.safeParse(data.rates).data,m=materials.safeParse(data.materials).data
    const valid=(f:z.infer<typeof feed>)=>f.fetchedAt>0&&f.fetchedAt<=now&&f.nextUpdate>=f.fetchedAt&&f.nextUpdate<=f.fetchedAt+hour
    if(r&&valid(r))target.rates=mergeFilterRates(target.rates,r,now)
    if(m&&valid(m))target.materials=mergeMaterials(target.materials,m,now)
  }
  for(const [key,value] of Object.entries(data.online??{})){
    const q=online.safeParse(value).data
    if(!q||league!==q.league||!key.startsWith('[')||!currentQuote(q,now))continue
    const entries=target.online??={}
    if(q.collected>(entries[key]?.collected??0))entries[key]=q
    if(Object.keys(entries).length>32)delete entries[Object.keys(entries)[0]]
  }
}

function currentQuote(q:z.infer<typeof online>,now:number){
  return q.collected<=now&&now-q.collected<120000&&q.groups.every(g=>g.samples.length&&
    g.samples.every(s=>s.at<=now&&now-s.at<lifetime))
}
export function cachedQuote(cache:Cache|undefined,key:string,league:string,relaxed:boolean,now=Date.now()){
  const q=cache?.online?.[JSON.stringify([key,relaxed])]
  if(!q||q.relaxed!==relaxed||q.league!==league||!currentQuote(q,now))return
  return {...q,cached:true,groups:q.groups.map(g=>({...g,...priceGroups(new Map([[g.currency,g.samples]]))[0]}))}
}

export type MarketArchive=Record<string,Cache>
export function addCache(archive:MarketArchive,league:string,source:unknown){
  if(!league||Object.hasOwn(Object.prototype,league))return
  const target=archive[league]??{quotes:{}}
  mergeCache(target,league,source)
  if(Object.keys(target.quotes).length||target.white||target.rates||target.materials||target.online)archive[league]=target
}
export function readArchive(value:unknown){
  const archive:MarketArchive={}
  if(value&&typeof value==='object')for(const [league,data] of Object.entries(value))addCache(archive,league,data)
  return archive
}
