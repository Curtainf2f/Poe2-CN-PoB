import type {Item} from './equipment.ts'
import {readCandidate,unidentified} from './rating.ts'

export const marketURL='https://poe.game.qq.com/trade2/search/poe2/'
export const lifetime=48*3600_000
export type Market={league:string,mode:string}
type Fingerprint={key:string,values:number[]}
export type Listing=Market&{id:string,currency:string,price:number,at:number,match:Fingerprint}

// Keep only comparable features in memory. An unknown line must match literally.
export function fingerprint(item:Item):Fingerprint|null{
  if(unidentified(item)||item.unknownElements.length)return null
  if(item.rarity==='传奇'&&!item.name)return null
  const features:[string,number[]][]=[]
  for(const [key,n] of Object.entries(item.defences))features.push([key,[n]])
  for(const [key,r] of Object.entries(item.damage))features.push([key,[r.min,r.max]])
  for(const [key,n] of [['攻速',item.attacksPerSecond],['暴击',item.criticalChance],['品质',item.quality]] as const)
    if(n!=null)features.push([key,[n]])
  for(const mod of item.mods){
    for(const s of mod.stats){
      const values=s.low&&s.high?[s.low.value,s.high.value]:s.value!=null?[s.value]:s.values?.map(v=>v.value)??[]
      features.push([s.statId??s.raw.trim(),values])
    }
  }
  features.sort(([a,x],[b,y])=>a.localeCompare(b)||(x[0]??0)-(y[0]??0))
  const key=JSON.stringify([item.category,item.rarity,item.base||item.name,item.rarity==='传奇'?item.name:'',
    item.unmatched.map(v=>v.trim()).sort(),item.skills,Object.entries(item.panel).sort(),
    features.map(([name,values])=>[name,values.length])])
  const values=features.flatMap(([,numbers])=>numbers)
  return values.every(Number.isFinite)?{key,values}:null
}

export function importListings(data:unknown):Listing[]{
  if(!Array.isArray(data)||data.length>5000)throw Error('请导入不超过 5000 条的国服挂牌数组。')
  return data.flatMap(v=>{
    if(!v||v.server!=='国服'||!['league','mode','id','currency','raw','at'].every(k=>typeof v[k]==='string'&&v[k].trim())||
      !Number.isFinite(v.price)||v.price<=0||!/(Z|[+-]\d{2}:\d{2})$/.test(v.at)||!Number.isFinite(Date.parse(v.at)))return []
    const item=readCandidate(v.raw)
    const match=item&&fingerprint(item)
    return match?[{id:v.id.trim(),league:v.league.trim(),mode:v.mode.trim(),at:Date.parse(v.at),
      currency:v.currency.trim(),price:v.price,match}]:[]
  })
}

function comparable(match:Fingerprint,candidate:Fingerprint){
  return candidate.key===match.key&&match.values.every((v,i)=>Math.abs(v-candidate.values[i])<=0.2*Math.abs(v))
}

// Manual entry is a replacement snapshot, never an append of the same search.
export function manualQuotes(previous:Listing[],market:Market,match:Fingerprint,currency:string,input:string,now:number){
  const prices=input.trim().split(/[\s,，、]+/).map(Number)
  if(!market.league||!market.mode||!currency||prices.length>500||prices.some(n=>!Number.isFinite(n)||n<=0))
    throw Error('请填赛季、模式、通货和正数价格，最多 500 个。')
  const same=(q:Listing)=>q.league===market.league&&q.mode===market.mode&&q.currency===currency&&comparable(match,q.match)
  return [...previous.filter(q=>!same(q)),...prices.map((price,i)=>({
    ...market,currency,match,price,at:now,id:'manual-'+currency+'-'+now+'-'+i
  }))]
}
function quantile(sorted:number[],fraction:number){
  const index=(sorted.length-1)*fraction,low=Math.floor(index)
  return sorted[low]+(sorted[Math.ceil(index)]-sorted[low])*(index-low)
}

export function valuation(listings:Listing[],market:Market,match:Fingerprint,now:number){
  const byID=new Map<string,Listing>()
  for(const q of listings){
    if(q.league!==market.league||q.mode!==market.mode||q.at>now)continue
    if(!byID.has(q.id)||byID.get(q.id)!.at<q.at)byID.set(q.id,q)
  }
  const byCurrency=new Map<string,Listing[]>()
  let expired=0
  for(const q of byID.values()){
    if(!comparable(match,q.match))continue
    if(now-q.at>lifetime){expired++;continue}
    const group=byCurrency.get(q.currency)??[]
    group.push(q)
    byCurrency.set(q.currency,group)
  }
  return {groups:priceGroups(byCurrency),expired}
}

export function priceGroups(byCurrency:Map<string,{price:number,at:number}[]>){
  return [...byCurrency].map(([currency,rows])=>{
    const mid=quantile(rows.map(r=>r.price).sort((a,b)=>a-b),0.5)
    const used=rows.filter(r=>r.price>=mid/3&&r.price<=mid*3)
    const values=used.map(r=>r.price).sort((a,b)=>a-b)
    const count=values.length
    const noisy=count>=3&&quantile(values,0.75)>3*quantile(values,0.25)
    const estimate=count<3||noisy?null:{median:quantile(values,0.5),low:quantile(values,0.25),high:quantile(values,0.75)}
    return {currency,count,noisy,estimate,excluded:rows.length-count,at:count?Math.max(...used.map(r=>r.at)):0}
  })
}
