import {assessPlan,baseline,checkRequirements} from './assessment.ts'
import {applyAttributeShift,attributePoints,fitAttributes,type AttributeShift} from './attributePoints.ts'
import {attributeStep} from './passives.ts'
import {row} from './battleRules.ts'
import {character,requiredFlatAttribute,resistanceCap,round,wearRequirement} from './character.ts'
import {simulateCombo} from './combo.ts'
import {gearFor,giantsBlood,targets,tryEquip,weaponLabel,weaponTypes,withGear,type Gear,type Item,type WeaponSet} from './equipment.ts'
import {enabledIn,skillRequirements,skills} from './gems.ts'
import type {Link} from './gems.ts'
import {copyPlan,trialLibrary,type Library,type Plan} from './plans.ts'
import {combinedOutput,measures,rateSwap,unidentified,type Preferences} from './rating.ts'
import {summarize} from './totals.ts'
import {tradeSlots,type TradeSlot} from './tradeGains.ts'
import type {Listing} from './tradeListings.ts'
import {exalted} from './tradePrices.ts'
export {defaultRate,exalted} from './tradePrices.ts'
import {itemPanel} from './tradeStrategy.ts'

export const resistTypes=['火焰','冰霜','闪电','混沌'] as const
const attributes=['力量','敏捷','智慧'] as const
const keys=['strength','dexterity','intelligence','fire_resistance','cold_resistance','lightning_resistance','chaos_resistance'] as const
export const dimensions=[...attributes,...resistTypes,'精魂']
export type OutfitOptions={
  slots:TradeSlot[],budget:number,rate:number,perItem?:number,speed?:number,weaponBudget?:number,keepWeapons?:boolean,
  lockAttributes?:boolean,weaponType?:string,chaosRate?:number,equivalent?:boolean,dualLeech?:boolean,lifeArmour?:boolean,
  minimum?:Partial<Record<typeof resistTypes[number],number>>
}
type Base=ReturnType<typeof baseline>
type Profile=ReturnType<typeof character>
export const emptySlots=(plan:Plan)=>tradeSlots.filter(s=>s!=='主手'&&s!=='副手'&&plan.gear[s]==null)
export function validateOutfit(o:OutfitOptions){
  if(!o.slots.length||new Set(o.slots).size!==o.slots.length)throw Error('请选取不重复的购买部位。')
  if(![o.budget,o.rate,o.chaosRate??1,o.perItem??1,o.weaponBudget??1].every(n=>n>0&&Number.isFinite(n)))throw Error('预算与汇率须为正数。')
  if(o.keepWeapons&&(!o.slots.includes('主手')||!o.slots.includes('副手')))throw Error('保留武器比较需要同时选择主副手。')
  if(o.dualLeech&&!o.slots.includes('手套'))throw Error('要求手套双偷取时请选中手套。')
  if(o.speed!=null&&(!Number.isFinite(o.speed)||o.speed<0))throw Error('移速下限无效。')
}
const total=(values:number[])=>values.reduce((a,b)=>a+b,0)
const minRes=(p:Profile,key:typeof resistTypes[number],o:OutfitOptions)=>o.minimum?.[key]??resistanceCap(p,key)
const profile=(items:Item[],plan:Plan)=>character({items,plans:[plan],active:0})
function stripped(plan:Plan,slots:TradeSlot[]){
  const gear={...gearFor(plan)}
  for(const slot of slots)delete gear[slot]
  return withGear(plan,gear)
}

// Estimate the missing flat rolls with all purchased slots vacant. Count a
// disabled weapon's attributes for other slots only. The engine checks the
// actual gear, rounding, caps and skill requirements again after assembly.
export function outfitNeeds(items:Item[],plan:Plan,o:OutfitOptions){
  validateOutfit(o)
  if(!plan.skills)throw Error('请先设置角色等级。')
  const bare=stripped(plan,o.slots),vacant=profile(items,bare)
  const fit=o.lockAttributes?{profile:vacant,shift:undefined}:fitAttributes(items,bare,vacant,{modes:vacant.sets})
  const base=fit.profile
  const need=dimensions.map(()=>0),room=attributes.map(()=>Infinity),spare=attributes.map(()=>Infinity)
  for(const mode of base.sets){
    const p=base.alternate(mode)
    const {totals:t,sources}=summarize(items,p.gear,p.equipment.bonded)
    for(const [i,name] of attributes.entries()){
      const stat=p.rows.find(r=>r.name===name)!
      const ratio=Math.max(0.01,(1+(stat.inc+stat.storyInc)/100)*(1+(p.skillStats.get(name+'总增%')??0)/100))
      const flat=stat.base+stat.flat+stat.story+stat.penalty+t[keys[i]]
      room[i]=Math.min(room[i],Math.round(flat*ratio))
      let target=0
      for(const [slot,id] of Object.entries(p.gear)){
        const req=wearRequirement(items[id],name,p)
        const own=sources.reduce((n,s)=>s.slot===slot&&s.key===keys[i]?n+s.value:n,0)
        if(req)target=Math.max(target,requiredFlatAttribute(req,ratio)+own)
      }
      for(const g of p.loadout.groups)if(enabledIn(g,mode)){
        for(const req of skillRequirements(skills.get(g.id)!,g.level,p.skillStats)){
          if(req.name===name)target=Math.max(target,requiredFlatAttribute(req.value,ratio))
        }
      }
      need[i]=Math.max(need[i],target-flat)
      const count=o.lockAttributes?0:attributePoints(p.route,mode).filter(id=>p.route.choices[id]===i).length
      spare[i]=Math.min(spare[i],count,Math.max(0,Math.floor((flat-target)/attributeStep)))
    }
    for(const [i,k] of resistTypes.entries()){
      const scale=k==='混沌'&&p.skillStats.has('混沌抗性翻倍')?2:1
      const key=keys[3+i]
      need[3+i]=Math.max(need[3+i],Math.ceil((minRes(p,k,o)-row(p,k+'抗性'))/scale)+p.equipment.totals[key]-t[key])
    }
    need[7]=Math.max(need[7],-p.spirit.left)
  }
  // A partial fit is useful for picking market weights even though it cannot
  // enable the locked gear yet. Spend each spare node once on the largest gap.
  // The shortlist starts from the unspent budget so it can choose differently.
  const unadjusted=need.slice()
  for(let left=total(spare);left>0;left--){
    const gap=Math.max(need[0],need[1],need[2])
    if(!gap)break
    need[need.indexOf(gap)]=Math.max(0,gap-attributeStep)
  }
  return {need,unadjusted,room,spare,bare,base,vacant,attributeShift:fit.shift}
}

type Picked={slot:TradeSlot,listing:Listing,cost:number}
type Choice=Picked&{id:number,values:number[],requires:number[],quality:number,ringManaLeech:number}
type State={picks:Choice[],cost:number,values:number[],requires:number[],quality:number,priority:number}
function option(slot:TradeSlot,listing:Listing,id:number,cost:number,room:number[],base:Profile,o:OutfitOptions){
  const {item}=listing
  const {totals:t,bonuses}=summarize([item],{[slot]:0})
  if(slot==='鞋子'&&o.speed&&t.movement_speed_increased<o.speed)return
  if(slot==='手套'&&o.dualLeech&&!['生命','魔力'].every(k=>(bonuses.get('物理攻击'+k+'偷取%')??0)>0))return
  const values=[...keys.map(k=>t[k]),bonuses.get('精魂')??0]
  const martial=Object.hasOwn(weaponTypes,item.category)
  const requires=attributes.map((name,i)=>{
    const n=wearRequirement(item,name,base)
    const stat=base.rows.find(r=>r.name===name)!
    return n?Math.ceil((n-room[i])/Math.max(0.01,1+(stat.inc+stat.storyInc)/100))+values[i]:-Infinity
  })
  // Tie breakers for the bounded search only. Never substitute these for a trial.
  const defence=o.lifeArmour?0.10*t.armour+0.015*t.evasion+2*(bonuses.get('护甲%')??0)+
    2*(bonuses.get('护甲作用于元素%')??0):0.055*(t.armour+t.evasion)+t.energy_shield
  const quality=t.maximum_life+defence+8*t.movement_speed_increased+
    (itemPanel(item).dps??0)+item.mods.flatMap(m=>m.stats).reduce((n,s)=>n+
      (s.statId?.startsWith('attack_')&&s.low&&s.high?(s.low.value+s.high.value)*2:
        s.statId?.startsWith('level:')?(s.value??0)*(martial?90:35):
        s.statId==='mod:攻击技能的元素伤害提高#%'?(s.value??0)*1.5:0),0)
  const phys=item.physicalDamage
  const hit=phys?(phys.min+phys.max)/2:0
  const ringManaLeech=slot==='左戒'||slot==='右戒'?bonuses.get('物理攻击魔力偷取%')??0:0
  return {slot,listing,id,cost,values,requires,quality:quality+hit,ringManaLeech}
}

// Bounded beam. Reserve the cheapest remaining slots, look ahead at their
// actual supply, and keep both inexpensive and high-stat paths in each bucket.
const hand=(s:TradeSlot)=>s==='主手'||s==='副手'
function shortlist(groups:Choice[][],need:number[],spare:number[],{budget,weaponBudget,slots}:OutfitOptions,keepMana:boolean,
  preview?:(g:Choice)=>number){
  const initial=spare.map((n,i)=>need[i]-n*attributeStep)
  let states:State[]=[{picks:[],cost:0,values:need.map(()=>0),requires:initial,quality:0,priority:0}]
  const future=groups.map(group=>({
    min:Math.min(...group.map(g=>g.cost)),
    avg:need.map((_,i)=>total(group.map(g=>g.values[i]))/group.length),
    max:need.map((_,i)=>Math.max(...group.map(g=>g.values[i])))
  }))
  let expanded=0,allPairs=false,trimmed=false
  for(const [index,group] of groups.entries()){
    const rest=future.slice(index+1)
    const reserve=total(rest.map(r=>r.min))
    const avg=need.map((_,i)=>total(rest.map(r=>r.avg[i])))
    const max=need.map((_,i)=>total(rest.map(r=>r.max[i])))
    const next:State[]=[]
    for(const state of states)for(const g of group){
      const cost=state.cost+g.cost
      if(cost+reserve>budget+1e-8||state.picks.some(p=>p.id===g.id))continue
      if(hand(g.slot)&&weaponBudget&&g.cost+total(state.picks.filter(p=>hand(p.slot)).map(p=>p.cost))>weaponBudget+1e-8)continue
      if(g.slot==='右戒'&&state.picks.some(p=>p.slot==='左戒'&&p.id>g.id))continue
      expanded++
      const values=state.values.map((v,i)=>v+g.values[i])
      const requires=state.requires.map((n,i)=>Math.max(n,g.requires[i]))
      // Use one pool across all three deficits. A point spent on dexterity
      // cannot also cover intelligence, or come from a required strength roll.
      let free=0,loss=0
      for(let i=0;i<3;i++)free+=Math.max(0,Math.min(spare[i],Math.floor((values[i]-requires[i])/attributeStep)))
      for(let i=0;i<need.length;i++){
        let left=(requires[i]??need[i])-values[i]
        if(left<=0)continue
        if(i<3&&free){
          const spend=Math.min(free,Math.ceil(left/attributeStep))
          left-=spend*attributeStep
          free-=spend
          if(left<=0)continue
        }
        const excess=Math.max(0,left-avg[i])
        loss+=Math.max(0,left-max[i])*100+excess*excess/(10+avg[i])+0.12*left
      }
      const quality=state.quality+g.quality
      next.push({picks:[...state.picks,g],cost,values,requires,quality,priority:loss-quality*0.025})
    }
    // One unlocked hand has no combinatorial expansion. Trial every sword
    // with its actual partner, including low-panel global damage upgrades.
    if(slots.length===1&&hand(slots[0])){
      states=next
      break
    }
    const order=(a:State,b:State)=>a.priority-b.priority||a.cost-b.cost
    next.sort(order)
    // Only supplement a truncated weapon pool. Each preview changes one
    // hand against the original partner. Final scores always use both items.
    const reserveWeapons=()=>{
      if(!preview)return []
      const ranked=next.map(s=>({s,gain:total(s.picks.map(preview))}))
        .filter(r=>Number.isFinite(r.gain)).sort((a,b)=>b.gain-a.gain||a.s.cost-b.s.cost)
      return ranked.slice(0,32).map(r=>r.s)
    }
    if(!rest.length){
      const best=next.slice(0,80)
      const cheap=next.slice(0,1000).sort((a,b)=>a.cost-b.cost).slice(0,32)
      const pairs=slots.length===2&&slots.every(hand)
      // A lower-panel weapon can win through global skill levels or elemental
      // attack damage. Do not pre-rank ordinary two-weapon pools by panel DPS.
      if(pairs&&next.length<=16000){
        states=next
        allPairs=!trimmed
        break
      }
      const extra:State[]=[]
      if(keepMana){
        for(const state of next){
          if(state.picks.some(p=>p.ringManaLeech>0))extra.push(state)
          if(extra.length>=16)break
        }
      }
      if(pairs){
        extra.push(...reserveWeapons())
        // Retain representatives for keeping either weapon and for buying two.
        // Compare both orientations even if one would fall outside the cut.
        const byHand=new Map<string,State>()
        const counts=new Map<string,number>()
        for(const s of next){
          byHand.set(s.picks.map(g=>g.id).join('/'),s)
          const keep=s.picks.filter(p=>!p.cost).map(p=>p.id).sort().join('/')
          const n=counts.get(keep)??0
          if(n<60)extra.push(s)
          counts.set(keep,n+1)
        }
        for(const s of [...best,...cheap,...extra]){
          const reversed=byHand.get(s.picks.map(g=>g.id).reverse().join('/'))
          if(reversed)extra.push(reversed)
        }
      }
      states=[...new Set([...best,...cheap,...extra])]
    }else{
      if(next.length>220)trimmed=true
      states=next.slice(0,220)
      const seen=new Set(states)
      if(next.length>220)for(const s of reserveWeapons())if(!seen.has(s)){states.push(s);seen.add(s)}
      const buckets=new Set<string>()
      for(const s of next){
        if(states.length>=600)break
        const key=s.values.map((n,i)=>Math.ceil(Math.max(0,(s.requires[i]??need[i])-n)/15)).join('/')
        if(!buckets.has(key)&&!seen.has(s)){buckets.add(key);states.push(s)}
      }
      if(next.length>600){
        const cheap=next.sort((a,b)=>(a.priority-b.priority)+(a.cost-b.cost)*100/budget).slice(0,150)
        states=[...new Set([...states,...cheap])]
      }
    }
  }
  return {states,expanded,allPairs}
}

function checkSets(items:Item[],plan:Plan,base:Profile,o:OutfitOptions){
  const issues:string[]=[],notes=new Set<string>()
  const modes=base.sets.map(mode=>{
    const p=base.alternate(mode),prefix='组 '+weaponLabel(mode)+' · '
    const requirements=checkRequirements(items,plan,p,p)
    issues.push(...requirements.issues.map(s=>prefix+s))
    for(const note of requirements.notes)notes.add(note)
    for(const k of resistTypes){
      const actual=Math.min(row(p,k+'抗性'),resistanceCap(p,k)),gap=minRes(p,k,o)-actual
      if(gap>0)issues.push(prefix+k+'抗性缺 '+gap+'%')
    }
    return {mode,stats:Object.fromEntries(p.rows.map(r=>[r.name,r.value])),caps:resistTypes.map(k=>resistanceCap(p,k)),spirit:p.spirit.left}
  })
  return {issues,modes,notes:[...notes]}
}

// Start with the locked slots. Require a legal first equip before allowing
// each new item to contribute. Falling back to the other set is explicit.
function wearOrder(items:Item[],bare:Plan,state:State,vacant:Profile){
  let current=bare
  const pending=state.picks.slice(),order:{slot:TradeSlot,mode:WeaponSet}[]=[]
  while(pending.length){
    const p=order.length?profile(items,current):vacant
    let step
    for(const [i,{slot,id}] of pending.entries()){
      const modes=hand(slot)?[p.loadout.mode]:[p.loadout.mode,...p.sets.filter(m=>m!==p.loadout.mode)]
      const mode=modes.find(m=>{
        const alt=p.alternate(m),item=items[id]
        if(slot==='副手'&&!alt.hands.main)return false
        return attributes.every(k=>row(alt,k)>=wearRequirement(item,k,alt))
      })
      if(mode){step={i,slot,id,mode};break}
    }
    if(!step)return
    const {i,slot,id,mode}=step
    current=withGear(current,{...gearFor(current),[slot]:id})
    pending.splice(i,1)
    order.push({slot,mode})
  }
  return order
}

export function optimizeOutfit(start:Base,opts:Preferences,listings:Listing[],o:OutfitOptions,focus?:{group?:Link,choice:number}){
  if(o.lifeArmour)opts={...opts,emptyShield:true}
  const {need,unadjusted,room,spare,bare,base:estimate,vacant}=outfitNeeds(start.items,start.plan,o)
  const items=start.items.slice(),base=start.before
  const keepMana=o.slots.some(s=>s==='左戒'||s==='右戒')&&
    !!start.plan.skills?.groups.some(g=>g.enabled&&g.id==='EvisceratePlayer')
  const unique=new Map<string,{listing:Listing,cost:number}>()
  for(const listing of listings){
    const {item,price}=listing,cost=exalted(price,o.rate,o.chaosRate)
    if(!Number.isFinite(cost)||cost>Math.min(o.budget,o.perItem??Infinity)||unidentified(item)||
      (item.requiredLevel??0)>base.loadout.level)continue
    const key=item.raw.replaceAll('\r','').trim()
    if((unique.get(key)?.cost??Infinity)>cost)unique.set(key,{listing,cost})
  }
  const choices=[...unique.values()].map(x=>({...x,id:items.push(x.listing.item)-1}))
  if(o.keepWeapons)for(const slot of ['主手','副手'] as const){
    const id=base.gear[slot]
    if(id!=null&&items[id])choices.push({listing:{item:items[id],price:'已装备',source:'原'+slot},id,cost:0})
  }
  const groups=o.slots.map(slot=>choices.flatMap(({listing,id,cost})=>{
    if(hand(slot)&&cost&&o.weaponType&&listing.item.category!==o.weaponType)return []
    if(!targets(listing.item,base.giant).includes(slot))return []
    if(hand(slot)&&cost>0&&o.keepWeapons&&['主手','副手'].some(k=>items[base.gear[k as keyof Gear]!]?.raw===listing.item.raw))return []
    const pick=option(slot,listing,id,cost,room,estimate,o)
    return pick?[pick]:[]
  }))
  const counts=Object.fromEntries(groups.map((g,i)=>[o.slots[i],g.length]))
  const missing=o.slots.filter(k=>!counts[k])
  const header={counts,need,expanded:0,checked:0,allPairs:false,future:undefined as undefined|{purchases:Picked[],cost:number,issues:string[]}}
  const problems=missing.length?['预算、等级或移速范围内缺少'+missing.join('、')+'挂牌']:[]
  // If the original weapons are disabled, encounter() may have fallen back
  // to another skill. Anchor relative gains to the first wearable outfit.
  const rebase=base.sets.some(m=>base.alternate(m).failures.length>0)||o.slots.some(s=>hand(s)&&base.gear[s]==null)
  let ref:Base|undefined=rebase?undefined:{...start,items}
  let referenceCost:number|undefined
  let before=measures(base,base.gear,items,start,opts)
  function score(state:State,plan:Plan,order:NonNullable<ReturnType<typeof wearOrder>>,check:ReturnType<typeof checkSets>,attributeShift?:AttributeShift){
    const gear=gearFor(plan)
    if(!ref){
      ref=baseline(items,plan,start.c,focus?.group,focus?.choice,base.loadout.mode,start.combo,'cycles',start.settings)
      referenceCost=round(state.cost)
      before=measures(ref.before,gear,items,ref,opts)
    }
    const trial=assessPlan(ref,plan)
    const after=measures(trial.after,gear,items,ref,opts)
    const defenceModel=o.lifeArmour?{physicalLimit:Math.floor(after.survival.lines.find(x=>x.type==='物理')!.limit),
      fireArmour:Math.floor(after.survival.lines.find(x=>x.type==='火焰')!.applied),evade:after.survival.evade}:undefined
    const rating=rateSwap(ref,gear,before,after,trial,opts)
    const purchases=state.picks.map(({slot,listing,cost})=>({slot,listing,cost}))
    const {handStats}=trial.after.equipment
    const weaponLifeLeech=o.slots.every(hand)?
      {主手:handStats.主手.get('物理生命偷取%')??0,副手:handStats.副手.get('物理生命偷取%')??0}:undefined
    const ringManaLeech=keepMana?round(total(state.picks.map(p=>p.ringManaLeech))):undefined
    // Keep the configured ranking intact. A separate sustained rotation lets
    // us compare actual recovery, including regeneration and physical damage.
    const rounds=30
    const rotation=keepMana&&ref.combo?.enabled?
      simulateCombo(trial.after,{...ref.c,manaLimited:true,rounds},ref.combo,'cycles'):undefined
    const manaTrial=rotation?.dps!=null?{scene:ref.c.scene,rounds,wait:round(rotation.wait),dps:round(rotation.dps)}:undefined
    if(attributeShift)check.notes.unshift(attributeShift.note)
    return {purchases,cost:round(state.cost),referenceCost,order,attributeShift,modes:check.modes,defenceModel,weaponLifeLeech,ringManaLeech,manaTrial,notes:[...new Set([...check.notes,...trial.notes])],
      score:rating.score,partial:rating.missing,defence:rating.defence,travel:rating.travel,output:rating.output,
      skill:trial.damage?.name,dps:trial.damage?.to}
  }
  const rows:ReturnType<typeof score>[]=[]
  if(problems.length)return {...header,problems,rows}
  const cache=new Map<Choice,number>()
  const preview=!rebase&&base.hands.dual&&o.slots.length===2&&o.slots.every(hand)&&start.dps?
    (g:Choice)=>{
      if(!cache.has(g)){
        const {next,blocked}=tryEquip(base.gear,items,g.slot,g.id,base.giant)
        const trial=blocked?undefined:assessPlan({...start,items},withGear(start.plan,next))
        cache.set(g,trial&&!trial.issues.length?combinedOutput(trial,opts).output??-Infinity:-Infinity)
      }
      return cache.get(g)!
    }:undefined
  const {states,expanded,allPairs}=shortlist(groups,unadjusted,spare,o,keepMana,preview)
  if(!states.length)problems.push('总预算不足或没有足够的不同挂牌。')
  let nearest:string[]|undefined
  for(const state of states){
    let gear:Gear=gearFor(bare)
    const issues:string[]=[]
    for(const {slot,id} of state.picks){
      const {next,blocked}=tryEquip(gear,items,slot,id,giantsBlood(start.plan))
      if(blocked)issues.push(blocked)
      gear=next
    }
    if(state.picks.some(p=>gear[p.slot]!==p.id)||Object.entries(gearFor(bare)).some(([s,id])=>gear[s as keyof Gear]!==id))
      issues.push('武器搭配冲突或会卸下锁定装备。')
    const candidate=withGear(start.plan,gear)
    const equipped=profile(items,candidate)
    let order:ReturnType<typeof wearOrder>
    const accept=(next:Plan)=>{
      const initial=next===candidate?bare:stripped(next,o.slots)
      order=wearOrder(items,initial,state,initial===bare?vacant:profile(items,initial))
      return !!order
    }
    const fit=o.lockAttributes?{plan:candidate,profile:equipped,shift:undefined}:
      fitAttributes(items,candidate,equipped,{modes:base.sets,accept})
    const check=checkSets(items,fit.plan,fit.profile,o)
    issues.push(...check.issues)
    if(o.lockAttributes&&!issues.length)accept(candidate)
    if(!issues.length&&!order)issues.push('未找到可从锁定装备开始的穿戴顺序。')
    if(!nearest||issues.length<nearest.length){
      nearest=issues
      if(o.slots.length===2&&o.slots.every(hand))header.future={issues,cost:round(state.cost),
        purchases:state.picks.map(({slot,listing,cost})=>({slot,listing,cost}))}
    }
    if(order&&!issues.length)rows.push(score(state,fit.plan,order,check,fit.shift))
  }
  if(!rows.length&&nearest)problems.push(...nearest)
  rows.sort((a,b)=>(b.score??-Infinity)-(a.score??-Infinity)||a.cost-b.cost)
  return {...header,problems,rows,expanded,checked:states.length,allPairs,future:rows.length?undefined:header.future}
}

export type OutfitRow=ReturnType<typeof optimizeOutfit>['rows'][number]
export function outfitChoices(rows:OutfitRow[],limit=5){
  if(rows.length<=limit||limit===1)return rows.slice(0,limit)
  if(rows[0].purchases.length===2&&rows[0].purchases.every(p=>hand(p.slot))){
    const seen=new Set<string>(),kept=new Map<string,OutfitRow>()
    const pairs=rows.filter(r=>{
      const id=r.purchases.map(p=>p.listing.item.raw).sort().join('\n')
      if(seen.has(id))return false
      seen.add(id)
      const key=r.purchases.filter(p=>!p.cost).map(p=>p.listing.source).sort().join('/')
      if(!kept.has(key))kept.set(key,r)
      return true
    })
    return [...new Set([...kept.values(),...pairs])].slice(0,limit).sort((a,b)=>rows.indexOf(a)-rows.indexOf(b))
  }
  const cheapest=rows.reduce((a,b)=>a.cost<=b.cost?a:b)
  const choices=new Set([rows[0],cheapest])
  let sustain:OutfitRow|undefined
  for(const row of rows)if(row.ringManaLeech&&(!sustain||(row.manaTrial?.dps??-1)>(sustain.manaTrial?.dps??-1)))sustain=row
  if(limit>=3&&sustain)choices.add(sustain)
  for(const row of rows){
    if(choices.size>=limit)break
    choices.add(row)
  }
  return rows.filter(r=>choices.has(r))
}
export function outfitSave(library:Library,purchases:Picked[],name:string,attributeShift?:AttributeShift){
  const state=trialLibrary(library),items=state.items.slice()
  const plan=copyPlan(state.plans[0],name),gear={...gearFor(plan)}
  const original={...gear}
  for(const {slot,listing,cost} of purchases)gear[slot]=cost?items.push(listing.item)-1:original[listing.source==='原主手'?'主手':'副手']
  return {...state,items,plans:[applyAttributeShift(withGear(plan,gear),attributeShift)],active:0}
}
