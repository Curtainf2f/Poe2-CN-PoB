import {weaponTypes} from './equipment.ts'
import type {Library} from './plans.ts'
import {marketStats,tradeTarget} from './tradeGains.ts'
import {tradeQuery,validLeague,type Query} from './tradeSearch.ts'
import {readCandidate,unidentified} from './rating.ts'
import {effectOf} from './tradeScoring.ts'
import {tradeRequest,type Page} from './tradeAuto.ts'
import type {Listing} from './tradeListings.ts'
import {dimensions,exalted,outfitNeeds,type OutfitOptions} from './outfit.ts'
import {summarize} from './totals.ts'

export type OutfitRound={name:string,part:string,query:Query,sort:'sum'|'dps'|'pdps'|'price',limit:10|30}
export type OutfitSearch={league:string,options:OutfitOptions,deep:boolean,status:'any'|'securable'}
export type OutfitProgress={name:string,read:number,total?:number,queryId?:string}
export function outfitRounds(library:Library,{league,options:o,deep,status}:OutfitSearch){
  if(!validLeague(league))throw Error('请核对国服交易区。')
  const plan=library.plans[library.active]
  const {need,room,spare}=outfitNeeds(library.items,plan,o)
  if(o.keepWeapons&&o.slots.length>2){
    const shared=o.slots.filter(s=>s!=='主手'&&s!=='副手')
    const locked=outfitNeeds(library.items,plan,{...o,keepWeapons:false,slots:shared})
    for(let i=0;i<3;i++)need[i]=Math.max(need[i],locked.need[i])
  }
  const parts=new Map<string,string>()
  for(const slot of o.slots){
    const {category,part}=tradeTarget(library,slot)
    if(!category)throw Error('请先配置'+slot+'类型。')
    parts.set(part,category)
  }
  const rounds:OutfitRound[]=[]
  const limit=deep?30:10
  const cap=Math.min(o.budget,o.perItem??Infinity),share=Math.ceil(o.budget/o.slots.length)
  const scarce=need[6]>0
  // Chaos rolls are smaller and rarer. The second pass can spend more
  // on a single slot. Only the final sum is allowed to consume the budget.
  for(const supplement of deep?[false,true]:[false])for(const [part,category] of parts){
    const attack=Object.hasOwn(weaponTypes,part)
    if(attack){
      if(supplement)continue
      const max=Math.min(o.weaponBudget??cap,cap)
      const tiers=deep?[Math.ceil(max/5),Math.ceil(max/2),max]:[max]
      for(const price of new Set(tiers.map(n=>Math.min(n,max)))){
        const query=tradeQuery({category,status,level:plan.skills!.level,currency:'exalted',price},null)
        rounds.push({name:part+' · '+price+'E 物理 DPS',part,query,sort:'pdps',limit})
      }
      if(deep){
        const filters={category,status,level:plan.skills!.level,currency:'exalted',price:max}
        const hit=marketStats(part).flatMap(s=>{
          const weight=({'物理伤害提高 #%':1,'附加 # - # 物理伤害':3,'所有近战技能等级 +#':20} as Record<string,number>)[s.text]
          return weight?[{id:s.id,weight}]:[]
        })
        if(hit.length)rounds.push({part,name:part+' · 物理单击与技能等级',query:tradeQuery(filters,hit),sort:'sum',limit})
        rounds.push({part,name:part+' · 总 DPS',query:tradeQuery(filters,null),sort:'dps',limit})
        const melee=marketStats(part).find(s=>s.id.startsWith('explicit.')&&s.text==='所有近战技能等级 +#')
        if(melee)for(const price of new Set([Math.min(max,Math.ceil(max/2)),max])){
          rounds.push({part,name:part+' · 近战等级与总 DPS · '+price+'E',
            query:tradeQuery({...filters,price,required:{[melee.id]:3}},null),sort:'dps',limit})
        }
      }
      continue
    }
    const price=Math.min(cap,supplement?share*2:share)
    const currency=supplement&&cap>=o.rate?'exalted_divine':'exalted'
    const filters={category,status,level:plan.skills!.level,currency,price,
      required:part==='鞋子'&&o.speed?{'explicit.stat_2250533757':o.speed}:undefined}
    const a=need.map((v,i)=>v<=0?0:i<3?Math.min(1.35,0.5+v/120):i===6?(supplement?2.7:1.68):i===7?2:1)
    const w:Record<string,number>={maximum_life:supplement?0.23:0.165,movement_speed_increased:1,
      strength:a[0],dexterity:a[1],intelligence:a[2],all_attributes:a[0]+a[1]+a[2],
      fire_resistance:a[3],cold_resistance:a[4],lightning_resistance:a[5],chaos_resistance:a[6],
      all_elemental_resistances:a[3]+a[4]+a[5],spirit:a[7]}
    const main=library.items[plan.gear.主手!]
    if(main&&Object.hasOwn(weaponTypes,main.category)){
      w.attack_physical_damage=supplement?1.5:0.88
      w['level:近战']=/剑|锤|斧|匕首|爪|节杖|战矛|连枷|魔符/.test(main.category)?(supplement?14:5):0
    }
    const weights=marketStats(part).flatMap(s=>{
      const pair=s.text.match(/(力量|敏捷|智慧|火焰|冰霜|闪电|混沌)[和与](力量|敏捷|智慧|火焰|冰霜|闪电|混沌)/)
      const weight=pair?a[dimensions.indexOf(pair[1])]+a[dimensions.indexOf(pair[2])]:w[effectOf(s.text)]
      return weight>0?[{id:s.id,weight:Number(weight.toFixed(3))}]:[]
    }).sort((x,y)=>y.weight-x.weight)
    // Favor wearable bases during the first pass only, never as a final gate.
    const floors=!supplement&&!spare.some(Boolean)&&category.startsWith('armour.')&&room[0]+need[0]>2*(room[2]+need[2])?{ar:1}:undefined
    const query=tradeQuery({...filters,floors},weights.length?weights:null)
    if(rounds.some(r=>JSON.stringify(r.query)===JSON.stringify(query)))continue
    rounds.push({part,name:part+' · '+(supplement?scarce?'补混抗与生命':'加价补搜':'属性与抗性'),query,
      sort:weights.length?'sum':'price',limit})
  }
  return rounds
}

type Request=(body:object,signal:AbortSignal)=>Promise<Page>
export async function collectOutfit(search:OutfitSearch,rounds:OutfitRound[],signal:AbortSignal,
  progress:(p:OutfitProgress)=>void,request:Request=tradeRequest<Page>){
  const {options:o,league}=search
  const history:OutfitProgress[]=[],items:Listing[]=[]
  const at=new Date().toISOString()
  let partial=''
  try{
    for(const {name,part,limit,query,sort} of rounds){
      const step:OutfitProgress={name,read:0}
      history.push(step)
      progress({...step})
      let cursor:string|undefined
      for(let page=0;page<limit/10;page++){
        signal.throwIfAborted()
        const response:Page=await request(cursor?{action:'next',cursor}:{action:'search',league,query,sort,limit},signal)
        signal.throwIfAborted()
        if(response.requested>10||response.items.length>response.requested)throw Error('市集返回数量异常。')
        step.read+=response.requested
        step.total=response.total
        step.queryId=response.queryId
        for(const record of response.items){
          const item=readCandidate(record.raw)
          if(!item||item.category!==part||unidentified(item)||!['普通','魔法','稀有'].includes(item.rarity))continue
          if(Object.hasOwn(weaponTypes,part)&&(!item.attacksPerSecond||item.criticalChance==null||!Object.keys(item.damage).length))continue
          const cost=exalted(record.price,o.rate)
          if(!Number.isFinite(cost)||cost>Math.min(o.perItem??Infinity,o.budget))continue
          if(part==='鞋子'&&o.speed&&summarize([item],{鞋子:0}).totals.movement_speed_increased<o.speed)continue
          items.push({item,price:record.price,queryId:response.queryId,source:name,travelId:record.travelId,travelSupported:response.travelSupported})
        }
        progress({...step})
        cursor=response.cursor
        if(!cursor)break
      }
    }
  }catch(e){
    signal.throwIfAborted()
    if(!items.length)throw e
    partial=e instanceof Error?e.message:'部分市集查询失败'
  }
  return {at,history,items,partial}
}
