import {assessPlan,type baseline} from './assessment.ts'
import {trialJewel} from './character.ts'
import {jewelEffects,jewelStats,socketJewel} from './jewelStats.ts'
import {node} from './passives.ts'
import {measures,rate,type Preferences} from './rating.ts'
import type {Goal} from './tradeGains.ts'
import {priceAmount,type Listing} from './tradeListings.ts'
import type {Search} from './tradeRounds.ts'
import {tradeQuery,type Filters} from './tradeSearch.ts'

type Start=ReturnType<typeof baseline>
function socketTarget(start:Start){
  const route=start.before.route
  const sockets=route.ids.filter(id=>node(id).kind==='socket')
  const filled=sockets.map(id=>socketJewel(route.jewels[id]))
  const replace=filled.every(Boolean)?filled[0]:undefined
  return {count:sockets.length,replace}
}
export function jewelNotice(start:Start){
  const {count,replace}=socketTarget(start)
  if(replace)return '按替换「'+replace.name+'」试算，已扣除原珠宝的已识别词条。'
  return (count?'已点亮 '+count+' 个珠宝孔。':'尚未点亮珠宝孔。')+
    '按一个空孔试算，所有武器组共享。未扣开孔点数，普通备注不参与计算。'
}

// Each candidate is a fresh trial. The symbol exists only on this shallow copy,
// so weapon swaps see the same jewel without changing equipment or the tree.
export function jewelTrial(start:Start,opts:Preferences,probe=false){
  const original=measures(start.before,start.before.gear,start.items,start,opts)
  const replaced=probe?undefined:socketTarget(start).replace
  return (values:ReadonlyMap<string,number>,plan=start.plan)=>{
    const delta=new Map(values)
    if(replaced)for(const [key,value] of replaced.values)delta.set(key,(delta.get(key)??0)-value)
    const candidate={...plan,[trialJewel]:delta}
    const change=assessPlan(start,candidate)
    const next=measures(change.after,change.after.gear,start.items,start,opts)
    const rating=rate(original,next,change,opts)
    const {damage,dual,issues}=change
    const [mapping,boss]=dual?.mapping?[damage,dual.alternate]:[dual?.alternate,damage]
    return {rating,mapping,boss,issues}
  }
}

// Yield between small batches to allow the UI to cancel expensive rotations.
async function checkpoint(i:number,signal:AbortSignal){
  if(i%4===0)await new Promise(resolve=>setTimeout(resolve,0))
  signal.throwIfAborted()
}
export async function jewelSearch(start:Start,opts:Preferences,filters:Omit<Filters,'category'>,goal:Goal,signal:AbortSignal){
  // Probe marginal gains without subtracting the entire old jewel per affix.
  const trial=jewelTrial(start,opts,true)
  const rows=[]
  const cache=new Map<string,number>()
  for(const [i,s] of jewelStats.entries()){
    await checkpoint(i,signal)
    if(!cache.has(s.key)){
      const {rating}=trial(new Map([[s.key,s.sample]]))
      cache.set(s.key,(rating[goal]??0)/s.sample)
    }
    const gain=cache.get(s.key)!
    if(gain>0)rows.push({...s,weight:Math.max(.001,Math.round(gain*1e6)/1000)})
  }
  rows.sort((a,b)=>b.weight-a.weight)
  const weighted=rows.length>0
  const primary=tradeQuery({...filters,category:'jewel'},weighted?rows:null)
  const search:Search={primary,attack:false,weighted:weighted?primary:undefined}
  return {search,rows}
}

export async function rankJewels(start:Start,opts:Preferences,listings:Listing[],goal:Goal,signal:AbortSignal){
  const trial=jewelTrial(start,opts),results=[]
  const seen=new Map<string,ReturnType<typeof trial>>()
  for(const [i,listing] of listings.entries()){
    await checkpoint(i,signal)
    const {item}=listing
    if(item.category!=='珠宝'||!['普通','魔法','稀有'].includes(item.rarity))continue
    const lines=[...item.mods.flatMap(m=>m.stats.map(s=>s.raw)),...item.unmatched]
      .filter(s=>!/^(?:已腐化|被腐化|已镜像|分裂之物)$/.test(s.trim()))
    const corrupted=/^\s*(?:已腐化|被腐化)\s*$/m.test(item.raw)
    const {values,known,unknown}=jewelEffects(lines)
    const key=JSON.stringify([...values].sort())
    const result=seen.get(key)??trial(values)
    seen.set(key,result)
    results.push({listing,known,unknown,corrupted,...result})
  }
  return results.sort((a,b)=>(b.rating[goal]??-Infinity)-(a.rating[goal]??-Infinity)||
    priceAmount(a.listing.price)-priceAmount(b.listing.price))
}
