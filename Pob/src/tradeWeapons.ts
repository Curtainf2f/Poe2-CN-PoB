import {assessSwap,baseline} from './assessment.ts'
import {tryEquip,type Item} from './equipment.ts'
import {measures,rateSwap,type Preferences} from './rating.ts'
import type {Goal,TradeSlot} from './tradeGains.ts'
import {projectListing} from './tradePotential.ts'
import {listingCost,listingKey,type Listing} from './tradeListings.ts'
import {customTrial,hasEffect,trialItem,type TrialRules} from './tradeScoring.ts'

export function panelDps(item?:Item){
  if(!item?.attacksPerSecond||item.unknownElements.length)return
  let pdps=0,edps=0,chaos=0
  for(const [key,d] of Object.entries(item.damage)){
    const value=(d.min+d.max)/2*item.attacksPerSecond
    if(key==='物理')pdps+=value
    else if(key==='混沌')chaos+=value
    else edps+=value
  }
  return {dps:pdps+edps+chaos,pdps,edps}
}

type Start=ReturnType<typeof baseline>

export function scoringBaseline(start:Start,slot:TradeSlot,rules?:TrialRules){
  const index=start.before.gear[slot]
  if(!customTrial(rules)||index==null)return start
  const items=start.items.slice()
  items[index]=trialItem(items[index],rules)
  return baseline(items,start.plan,start.c,start.active?.g,start.active?.selected,start.before.loadout.mode,start.combo,start.timing,start.settings)
}

// Check wearability, requirements and resistance gaps on the actual items.
// Only the comparison uses the optional, symmetric scoring adjustments.
export function scoredTrials(start:Start,slot:TradeSlot,listings:Listing[],opts:Preferences,rules?:TrialRules,
  reference=scoringBaseline(start,slot,rules),goal?:Goal){
  // Relax only the candidate's level requirement. Keep the real character and listing intact.
  const projections=listings.map(l=>projectListing(l,goal?rules?.potential:undefined))
  const candidates=listings.map((l,i)=>{
    const item=projections[i]?.item??l.item
    return {...l,item:rules?.ignoreLevel?{...item,requiredLevel:null}:item}
  })
  const actual=tradeTrials(start,slot,candidates,opts)
  const adjusted=customTrial(rules)?tradeTrials(reference,slot,
    candidates.map(l=>({...l,item:trialItem(l.item,rules)})),opts):undefined
  const views=adjusted??actual
  // Only adjust the sort score. The marginal gain of each requested effect
  // is measured by removing it from both sides of the same swap.
  const bonus=new Map<Listing,number>()
  if(goal&&rules)for(const [effect,weight] of Object.entries(rules.multipliers??{})){
    if(weight===1||rules.effects.has(effect))continue
    const worn=reference.items[reference.before.gear[slot]!]
    const both=worn&&hasEffect(worn,effect)
    const affected=views.filter(row=>row.rating?.[goal]!=null&&(both||hasEffect(row.listing.item,effect)))
    if(!affected.length)continue
    const remove={effects:new Set([effect])}
    const without=tradeTrials(scoringBaseline(reference,slot,remove),slot,
      affected.map(({listing:l})=>({...l,item:trialItem(l.item,remove)})),opts)
    affected.forEach(({listing,rating},i)=>{
      const gain=rating![goal]!,rest=without[i].rating?.[goal]
      if(rest!=null)bonus.set(listing,(bonus.get(listing)??0)+(weight-1)*(gain-rest))
    })
  }
  return actual.map((row,i)=>{
    const view=views[i],gain=goal&&view.rating?.[goal]
    const preference=gain!=null&&rules?.multipliers&&Object.keys(rules.multipliers).length?gain+(bonus.get(view.listing)??0):undefined
    const listing=listings[i],level=listing.item.requiredLevel
    const notes=rules?.ignoreLevel&&level!=null&&level>start.before.loadout.level?
      [...row.notes,'仅模拟试穿，实际需要等级 '+level]:row.notes
    return {...row,listing,projection:projections[i],notes,actualDps:row.dps,actualRating:row.rating,panel:view.panel,dps:view.dps,cycle:view.cycle,rating:view.rating,preference}
  })
}

export function allowedListings(items:Listing[],rules:TrialRules){
  const banned=rules.excluded
  return banned?.size?items.filter(l=>!l.item.mods.some(m=>m.stats.some(s=>s.statId&&banned.has(s.statId)))):items
}

// Share the unmodified, fully equipped baseline, never the stripped weight probe.
// Keep only the summary: a full profile + rotation for each listing is expensive.
export function tradeTrials(start:Start,slot:TradeSlot,listings:Listing[],opts:Preferences){
  const {before:{gear},items,target}=start
  const before=measures(start.before,gear,items,start,opts)
  return listings.map(listing=>{
    const {item}=listing
    const pool=[...items,item]
    const {next,blocked}=tryEquip(gear,pool,slot,items.length,start.before.giant)
    const common={listing,panel:panelDps(item)}
    if(blocked)return {...common,issues:[blocked],rating:undefined,dps:undefined,cycle:undefined,notes:[],gaps:[],resists:undefined,attributeShift:undefined}
    const result=assessSwap({...start,items:pool},next)
    const after=measures(result.after,next,pool,start,opts)
    const rating=rateSwap({...start,items:pool},next,before,after,result,opts)
    const issues=[...result.issues]
    if(item.unknownElements.length)issues.push('无法确定面板元素类型，请复制带元素标记的装备原文。')
    if(rating.unavailable.length)issues.push('换装后所选技能或连招无法计算 · '+rating.unavailable.join('、'))
    const notes=new Set(result.notes)
    if(gear.副手!=null&&next.副手==null)notes.add('同时卸下副手')
    if(rating.missing)notes.add('部分评分指标不可用')
    if(rating.lethal.length)notes.add('一击风险 · '+rating.lethal.map(l=>l.type).join('、'))
    for(const e of result.after.excluded){
      if(e.slot===slot&&!['weapon','damage','defence','spirit'].includes(e.code))notes.add(e.raw+'（'+e.reason+'）')
    }
    const gaps=after.survival.lines.flatMap(l=>l.resist!=null&&l.resist<l.maxRes?
      [l.type+' '+(l.maxRes-l.resist)+'%']:[])
    const resists=Object.fromEntries(after.survival.lines.flatMap(l=>l.resist==null?[]:[[l.type,l.resist] as const]))
    return {...common,issues,notes:[...notes],gaps,resists,rating,dps:result.damage?.to,cycle:result.rotation?.cycle,attributeShift:result.attributeShift}
  })
}
export type TradeLimits={
  minGain?:number,minDpsGain?:number,minDefenceGain?:number,minTravelGain?:number,noLethal?:boolean,
  minResists?:Record<string,number>
}
export function rankTrials<T extends {issues:string[],rating?:ReturnType<typeof rateSwap>,actualRating?:ReturnType<typeof rateSwap>,listing:Listing,resists?:Record<string,number>,preference?:number}>(
  trials:T[],goal:Goal,limits:TradeLimits={}){
  return trials.map(row=>{
    const gain=row.rating?.[goal]
    const issues=[...row.issues]
    // Custom affix weights affect ranking only. Hard limits describe the equipped character.
    const actual='actualRating' in row?row.actualRating:row.rating
    if(actual){
      if(limits.minGain!=null&&(gain==null||gain<limits.minGain))issues.push('目标增幅未达 '+limits.minGain+'%')
      for(const [key,min,label] of [['dps',limits.minDpsGain,'秒伤'],['defence',limits.minDefenceGain,'生存'],['travel',limits.minTravelGain,'跑图']] as const){
        const value=actual[key]
        if(min!=null&&(value==null||value<min))issues.push(label+'变化未达 '+min+'%')
      }
      if(limits.noLethal&&actual.lethal.length)issues.push('新增一击风险')
      for(const [element,min] of Object.entries(limits.minResists??{})){
        const value=row.resists?.[element]
        if(value==null||value<min)issues.push(element+'抗性未达 '+min+'%')
      }
    }
    const eligible=!!actual&&!issues.length&&gain!=null&&Number.isFinite(gain)
    return {...row,issues,gain:eligible?gain:null}
  }).sort((a,b)=>a.gain==null?Number(b.gain!=null):b.gain==null?-1:
    Number(b.gain>0)-Number(a.gain>0)||(b.preference??b.gain)-(a.preference??a.gain)||b.gain-a.gain||
    (b.rating?.score??0)-(a.rating?.score??0)||listingCost(a.listing)-listingCost(b.listing)||
    listingKey(a.listing).localeCompare(listingKey(b.listing),'zh-CN'))
}
