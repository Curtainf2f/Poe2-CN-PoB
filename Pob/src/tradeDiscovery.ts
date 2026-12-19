import type {Item} from './equipment.ts'
import {addRoll,marketStats,type Goal} from './tradeGains.ts'
import type {Listing} from './tradeListings.ts'
import {effectOf,trialItem} from './tradeScoring.ts'
import {capacity,tradeQuery,type Filters} from './tradeSearch.ts'
import type {Round,Scored} from './tradeRounds.ts'

export type Discovery={
  filters:Filters,part:string,goal:Goal,anchor:Item,byDps:boolean,skip:string[],minResists?:Record<string,number>,
  prior?:Record<string,number>,multipliers?:Record<string,number>
}
export type Measure=(items:Listing[],probe?:boolean)=>Scored[]|Promise<Scored[]>
type Feature={id:string,text:string,effect:string,unit:number,family:string}
type Values=Map<string,number>
type Probe={listing:Listing,effect:string,amount:number,from:number}
export const discoveryBudget=5

// Scale a probe to a meaningful roll, not a tier claim or a market constraint.
// Measured changes on actual items subsequently replace this initial estimate.
function feature(id:string,text:string):Feature{
  const unit=/技能等级/.test(text)?1:/命中值|点闪避值|^\+# 护甲/.test(text)?100:
    /生命上限$|能量护盾上限$/.test(text)?70:/提高 #%|抗性/.test(text)?20:12
  const family=/抗性/.test(text)?'抗性':/生命|能量护盾|闪避|偏转|护甲|力量/.test(text)?'生存':
    /移动速度/.test(text)?'移速':/速度/.test(text)?'速度':/暴击|技能等级/.test(text)?'暴击与等级':
    /物理伤害/.test(text)?'物理':/火焰|冰霜|闪电|元素/.test(text)?'元素':'其他'
  return {id,text,unit,family,effect:effectOf(text)}
}
function rolls(item:Item){
  const amounts:Values=new Map()
  for(const mod of item.mods)for(const s of mod.stats){
    const v=s.value??((s.low?.value??0)+(s.high?.value??0))/2
    if(s.statId&&v>0)amounts.set(s.statId,(amounts.get(s.statId)??0)+v)
  }
  return amounts
}

function value(row:Scored,goal:Goal){
  const n=row.rating?.[goal]??row.gain
  return n!=null&&Number.isFinite(n)?n:undefined
}
async function measured(probes:Probe[],score:Measure,goal:Goal){
  const rows=await score(probes.map(p=>p.listing),true)
  const trials=new Map(rows.map(r=>[r.listing,value(r,goal)]))
  return probes.flatMap(p=>{
    const n=trials.get(p.listing)
    return n==null?[]:[{...p,delta:n-p.from}]
  })
}

// Only send category-specific, known market IDs. Baseline gear and simulated
// items stay local. Aggregate implicit/explicit copies of the same effect.
export function createDiscovery(config:Discovery,score:Measure){
  const {part,goal,filters,anchor,byDps,skip}=config
  const features=marketStats(part).filter(s=>!skip.includes(s.id)&&!filters.exclude?.includes(s.id))
    .map(s=>feature(s.id,s.text)).filter(f=>f.effect)
  const effects=new Map(features.map(f=>[f.effect,f]))
  const prior:Values=new Map()
  let reference:Scored|undefined
  async function initialize(){
    reference=(await score([{item:anchor,price:''}],true))[0]
    // The page already measured these marginal gains while preparing the slot.
    if(config.prior&&Object.keys(config.prior).length){
      for(const [effect,n] of Object.entries(config.prior))if(effects.has(effect)&&n>0)prior.set(effect,n)
      return
    }
    const from=reference&&value(reference,goal)
    if(from==null)return
    const probes=[...effects.values()].flatMap(({effect,text,unit})=>{
      const item=addRoll(anchor,text,unit)
      return item?[{listing:{item,price:''},from,effect,amount:unit}]:[]
    })
    for(const {effect,amount,delta} of await measured(probes,score,goal))prior.set(effect,Math.max(0,delta/amount))
  }

  const tested=new Set<Listing>()
  const observed=new Map<string,{points:number,delta:number}>()
  const history:{values:Values,floor:number}[]=[]
  const used=new Set<string>()
  let attempts=0,stable=0
  let leaders:Listing[]=[]
  async function next(items:Listing[]):Promise<Round|undefined>{
    if(attempts++>=discoveryBudget)return
    if(attempts===1&&byDps)return {name:'总伤取样',query:tradeQuery(filters,null),sort:'dps'}
    if(attempts===(byDps?2:1))await initialize()
    const ranked=items.length?await score(items):[]
    const sample=ranked.filter(r=>r.gain!=null)
    const top=sample.filter(r=>r.gain!>0).slice(0,10).map(r=>r.listing)
    stable=top.length===10&&top.every((l,i)=>l===leaders[i])?stable+1:0
    leaders=top
    if(stable>=2)return
    const usable=sample.length?sample:ranked.filter(r=>value(r,goal)!=null)
      .sort((a,b)=>value(b,goal)!-value(a,goal)!)
    // Remove each observed effect from complete, high-scoring listings.
    // Keep other rolls in place to capture breakpoints and interactions.
    const probes:Probe[]=[]
    for(const row of usable.slice(0,3)){
      const l=row.listing
      if(tested.has(l))continue
      tested.add(l)
      for(const [effect,amount] of rolls(l.item)){
        if(!effects.has(effect)||probes.length>=12)continue
        const item=trialItem(l.item,{effects:new Set([effect])})
        probes.push({listing:{item,price:''},from:value(row,goal)!,effect,amount})
      }
    }
    if(probes.length)for(const {effect,amount,delta} of await measured(probes,score,goal)){
      const rec=observed.get(effect)??{points:0,delta:0}
      rec.points+=amount
      rec.delta-=delta
      observed.set(effect,rec)
    }
    const weights:Values=new Map()
    for(const [effect,f] of effects){
      const base=prior.get(effect)??0,obs=observed.get(effect)
      const rate=obs?(obs.delta+base*f.unit*2)/(obs.points+f.unit*2):base
      if(rate>0)weights.set(effect,rate*(config.multipliers?.[effect]??1))
    }
    const samples=(sample.length?ranked:usable).map((r,index)=>({rolls:rolls(r.listing.item),dps:r.listing.marketDps,
      merit:r.gain==null&&sample.length?0:1-Math.min(1,index/Math.max(1,usable.length))}))
    const proposals:{name:string,values:Values,floor:number}[]=[]
    function propose(name:string,values:Values,floor=0){
      if(!used.has(name)&&values.size)proposals.push({name,values,floor})
    }
    // Sample complementary rolls even if a required stat dominates the weighted sum.
    const fixed=new Set(features.filter(f=>Object.hasOwn(filters.required??{},f.id)).map(f=>f.effect))
    if(fixed.size)propose('其他词条组合',new Map([...weights].filter(([effect])=>!fixed.has(effect))))
    if(fixed.size&&items.length&&(goal==='score'||goal==='defence')&&reference?.resists){
      const weak=Object.entries(reference.resists).filter(([k,n])=>k!=='混沌'&&n<75)
        .sort((a,b)=>a[1]-b[1]).slice(0,2).map(([k])=>k)
      const pair:Values=new Map()
      for(const [effect,f] of effects){
        if(fixed.has(effect)||!weights.has(effect)||f.family!=='抗性')continue
        const count=weak.filter(k=>f.text.includes(k)||f.text.includes('所有元素')).length
        if(count)pair.set(effect,count*(config.multipliers?.[effect]??1))
      }
      propose('补弱项元素抗性',pair)
    }
    propose(items.length?'实物组合':'整件取样',weights)
    // A hard resistance requirement may have no value under a pure DPS
    // objective. Give it a dedicated pass when the existing shortlist is thin.
    if(config.minResists&&top.length<10&&!used.has('抗性缺口')){
      const missing=Object.entries(config.minResists).filter(([k,min])=>{
        const rows=items.length?ranked:[reference]
        return rows.some(r=>r?.resists?.[k]!=null&&r.resists[k]<min)
      })
      const priority=new Map<string,number>()
      for(const f of features){
        const n=missing.filter(([k])=>f.text.includes('抗性')&&(f.text.includes(k)||k!=='混沌'&&f.text.includes('所有元素'))).length
        if(n)priority.set(f.effect,n*(config.multipliers?.[f.effect]??1))
      }
      propose('抗性缺口',priority)
    }
    if(items.length){
      const families=new Set([...weights.keys()].map(key=>effects.get(key)!.family))
      const group=(predicate:(f:Feature)=>boolean)=>new Map([...weights].filter(([k])=>predicate(effects.get(k)!)))
      for(const family of families){
        propose(family+'侧重',new Map([...weights].map(([k,n])=>[k,n*(effects.get(k)!.family===family?2.5:1)])))
        propose('替代'+family,group(f=>f.family!==family))
      }
      // Pair a data-derived damage floor with non-damage rolls. Do not
      // impose that floor on the other searches or relax a user's minimum.
      if(byDps){
        const panels=usable.slice(0,10).flatMap(r=>r.listing.marketDps?[r.listing.marketDps]:[]).sort((a,b)=>a-b)
        if(panels.length){
          const floor=Math.floor(panels[Math.floor(panels.length/4)]*0.8)
          propose('面板与附加属性',group(f=>!f.effect.startsWith('added_')&&f.effect!=='mod:物理伤害提高#%'),floor)
        }
      }
    }
    // Replay candidate queries locally. Reward retrieval of actual leaders
    // while penalising the same predicted top set as a previous search.
    const replay=(values:Values,floor:number)=>samples.map(s=>{
      let sum=0
      if(!floor||s.dps!=null&&s.dps>=floor)for(const [effect,n] of s.rolls)sum+=n*(values.get(effect)??0)
      return {s,sum}
    }).filter(v=>v.sum>0).sort((a,b)=>b.sum-a.sum).slice(0,10).map(v=>v.s)
    const previous=history.map(h=>new Set(replay(h.values,h.floor)))
    const choices=proposals.flatMap(({name,values,floor})=>{
      const tuned=floor?{...filters,floors:{...filters.floors,dps:Math.max(floor,filters.floors?.dps??0)}}:filters
      const rows=features.filter(f=>values.has(f.effect)).map(f=>({...f,weight:Math.max(0.001,Math.round(values.get(f.effect)!*1e6)/1000)}))
        .sort((a,b)=>b.weight*b.unit-a.weight*a.unit||a.id.localeCompare(b.id)).slice(0,capacity(tuned))
      const vector=new Map(rows.map(r=>[r.effect,r.weight]))
      const top=replay(vector,floor)
      const quality=top.reduce((n,s)=>n+s.merit,0)/Math.max(1,Math.min(10,samples.length))
      const overlap=Math.max(0,...previous.map(set=>top.filter(s=>set.has(s)).length/Math.max(1,top.length)))
      const query=tradeQuery(tuned,rows)
      if(used.has(JSON.stringify(query)))return []
      const preferSpeed=name==='移速侧重'&&features.some(f=>fixed.has(f.effect)&&f.family==='移速')
      const priority=name==='抗性缺口'?2:name==='其他词条组合'?1.5:name==='补弱项元素抗性'?1.25:preferSpeed?1.1:0
      return [{name,values:vector,floor,query,utility:priority||quality-0.45*overlap}]
    })
    const best=choices.sort((a,b)=>b.utility-a.utility)[0]
    if(!best){
      if(attempts===1)return {name:'基础取样',query:tradeQuery(filters,null)}
      return
    }
    used.add(best.name)
    used.add(JSON.stringify(best.query))
    history.push(best)
    return {name:best.name,sort:'sum',query:best.query,note:'已拆分试穿 '+tested.size+' 件，比较 '+choices.length+' 组筛选条件'}
  }
  return next
}
