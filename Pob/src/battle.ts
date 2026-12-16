import {at,combat,mechanics,partsOf,skillValue} from './mechanics.ts'
import {skillRotation,type Stream} from './skillRotation.ts'
import {hitChance} from './damage.ts'
import {elements,type Element} from './affixes.ts'
import {hitResistance,timeToKill} from './monster.ts'
import type {Link} from './gems.ts'
import {buffed,clamp,defaults,enemy,equipped,factor,flagStats,ids,mod,skillProfile,viperStrike,type Conditions,type Profile} from './battleRules.ts'

type Target=ReturnType<typeof enemy>
type Exposure={element:'火焰'|'冰霜'|'闪电',uptime:number,exposed:number}
export function effectiveResist(target:Target,element:keyof Target['resist'],pen:number,exposures:Exposure[]){
  const base=hitResistance(target.resist[element],pen)
  const e=exposures.find(entry=>entry.element===element)
  return e?base+(hitResistance(e.exposed,pen)-base)*e.uptime:base
}
const coverage=(chance:number,hits:number)=>hits>0?1-(1-clamp(chance))**hits:0
const average=(low:number,high:number)=>(low+high)/2

export function mitigatedPhysical(amount:number,armour:number,extra=0,cap=0.75){
  if(amount<=0)return 0
  return amount*(1-Math.min(cap,extra/100+armour/(armour+10*amount)))
}

export function armourAndAilments(stream:Stream,p:Profile,c:Conditions,target:Target,blind:number,exposures:Exposure[]=[],electrocuted=0){
  const {hand,hit,g,index,parried}=stream
  const set=partsOf(g.id)[index].set
  const val=(key:string)=>skillValue(g,set,hit.level,key)
  const unblinded=hand.accuracy?hitChance(hand.accuracy.rating,c.distance,target.evasion)/100:1
  const blinded=hand.accuracy?hitChance(hand.accuracy.rating,c.distance,target.evasion*0.8)/100:1
  const accuracy=parried||set.flags.includes('global_always_hit')?1:unblinded*(1-blind)+blinded*blind
  const landed=stream.attempts*accuracy
  const crit=hand.crit/100,critical=factor(hand.criticalBonus)
  const criticalMean=1+crit*(critical-1)
  let stun=0,physicalStun=0,freeze=0,fire=0,physical=0,lightning=0
  const byType=new Map<Element,{raw:number,dealt:number,pen:number}>()
  for(const [i,r] of hand.ranges.entries()){
    const base=average(r.min,r.max)
    const raw=base*criticalMean
    const pen=hand.penetration[r.element]
    const dealt=(r.element==='物理'?
      mitigatedPhysical(base,target.armour,c.extraPhysical)*(1-crit)+mitigatedPhysical(base*critical,target.armour,c.extraPhysical)*crit:
      raw*factor(-effectiveResist(target,r.element,pen,exposures)))*factor(-c.lessDamage)
    byType.set(r.element,{raw,dealt,pen})
    const buildup=dealt*hand.stun[i].mult*combat.stunScale/target.poise
    stun+=buildup
    if(r.element==='物理')physicalStun=buildup
    if(r.element==='物理')physical=raw
    if(r.element==='火焰'&&hit.canIgnite)fire=raw
    if(r.element==='闪电'&&!hit.noShock)lightning=dealt
    if(r.element==='冰霜'&&!hit.noAilments)freeze=dealt*combat.freezeScale/target.poise*
      factor(mod(p,'冻结积累%')+(hit.attack?mod(p,'攻击冻结积累%'):0))*factor(val('active_skill_hit_damage_freeze_multiplier_+%_final'))
  }
  // Only unconditioned damage can start a new electrocution.
  const electrocute=hit.canElectrocute?(byType.get('闪电')?.dealt??0)*combat.electrocuteScale/target.poise*
    factor(mod(p,'触电积蓄%'))*factor(val('active_skill_electrocutes_as_though_dealt_damage_+%_final')):0
  const electrocuteSeconds=combat.electrocuteSeconds*factor(mod(p,'触电持续时间%'))*hit.electrocuteDuration
  if(electrocuted&&hand.extraLightning){
    const pen=hand.penetration.闪电
    const previous=byType.get('闪电')
    const raw=hand.extraLightning*criticalMean*electrocuted
    const dealt=raw*factor(-effectiveResist(target,'闪电',pen,exposures))*factor(-c.lessDamage)
    byType.set('闪电',{raw:raw+(previous?.raw??0),dealt:dealt+(previous?.dealt??0),pen})
    if(!hit.noShock)lightning+=dealt
    stun+=dealt*(hit.melee?1.5:1)*factor(hit.stunInc+hand.localStun)*hit.stunMore*combat.stunScale/target.poise
  }
  const shock=clamp(lightning/target.threshold*combat.shockChance/100*factor(val('active_skill_shock_chance_+%_final'))*
    factor(mod(p,'异常几率%')+mod(p,'感电几率%')))
  const magnitude=mod(p,'异常状态强度%'),damageMagnitude=magnitude+mod(p,'伤害型异常强度%')
  const damageDuration=mod(p,'异常状态持续时间%')+mod(p,'伤害型异常持续时间%')
  const shockEffect=combat.shockEffect*factor(val('shock_effect_+%')+mod(p,'感电强度%')+magnitude)
  const flammable=fire/target.threshold*combat.igniteChance/100*factor(val('active_skill_ignite_chance_+%_final'))*
    factor(mod(p,'异常几率%'))*factor(mod(p,'易燃强度%'))
  const ignite=fire*combat.ignitePercentPerMinute/6000*factor(-effectiveResist(target,'火焰',0,exposures))*
    factor(val('active_skill_ignite_effect_+%_final'))*factor(mod(p,'点燃强度%')+damageMagnitude)
  const bleed=set.flags.includes('attacks_inflict_bleeding_on_hit')?
    physical*combat.bleedPercentPerMinute/6000*factor(val('active_skill_bleeding_effect_+%_final'))*
      factor(mod(p,'流血强度%')+damageMagnitude)*(c.moving?combat.movingBleed:1):0
  // Shared per-hit poison, before monster mitigation. Poison ignores hit penetration.
  const poison=g.id===viperStrike&&set.flags.includes('global_poison_on_hit')?
    (physical+(byType.get('混沌')?.raw??0))*0.2*factor(val('active_skill_poison_effect_+%_final'))*factor(damageMagnitude):0
  const parryBonus=parried?factor(combat.parryMore):1
  const packHits=landed+Math.max(0,stream.pack-stream.attempts)*(unblinded*(1-blind)+blinded*blind)
  return {poison,poisonSeconds:4*factor(damageDuration),electrocute,electrocuteSeconds,name:stream.name,hand:hand.name,accuracy,attempts:stream.attempts,landed,packHits,byType,parryBonus,
    stun:stun*parryBonus,physicalStun:physicalStun*parryBonus,freeze,shock,shockEffect,flammable,ignite,bleed,blind:val('global_chance_to_blind_on_hit_%')/100,
    bleedSeconds:combat.bleedSeconds*factor(damageDuration+mod(p,'流血持续时间%')),
    shockSeconds:combat.shockSeconds*factor(mod(p,'异常状态持续时间%')),
    igniteSeconds:combat.igniteSeconds*factor(val('active_skill_ignite_duration_+%_final'))*factor(damageDuration+mod(p,'点燃持续时间%'))}
}

export function exposureStats(g:Link,p:Profile,target:Target){
  const stat=(key:string)=>g.supports.reduce((n,id)=>n+at(mechanics[id].sets[0].stats[key],1),0)
  const amount=(30+mod(p,'额外曝露%'))*factor(stat('exposure_effect_+%')+mod(p,'曝露效果%'))*factor(target.exposureMore)
  const entry=(element:Exposure['element'],key:string,raw:number)=>({
    element,seconds:stat(key)/1000,exposed:Math.min(target.resist[element],raw-amount)
  })
  return [entry('火焰','inflict_exposure_for_x_ms_on_ignite',target.fire),
    entry('冰霜','support_apply_exposure_for_X_ms_on_freeze',target.cold),
    entry('闪电','inflict_exposure_for_x_ms_on_shock',target.lightning)].filter(e=>e.seconds>0)
}

// Resolve a prepared rotation against the target, including ailments and sustain.
function rotation(g:Link,p:Profile,c:Conditions,selection:number){
  const prepared=skillRotation(g,p,c,selection)
  if(!prepared)return
  const {hit,target,use,rate,streams,details,detail,intimidation,sand,cry}=prepared
  // A target can have several concurrent applications, but only the strongest
  // ignite and bleed deal damage. Integrate the maximum over uptime bands.
  function strongest(entries:{damage:number,uptime:number}[]){
    let result=0,free=1
    for(const e of entries.sort((a,b)=>b.damage-a.damage)){
      result+=free*e.uptime*e.damage
      free*=1-e.uptime
    }
    return result
  }
  const initial=streams.map(s=>armourAndAilments(s,p,c,target,0))
  const blind=mod(p,'免疫致盲')?0:mod(p,'手动致盲')?1:1-initial.reduce((n,s)=>n*(1-coverage(s.blind,s.landed*4)),1)
  let lines=blind?streams.map(s=>armourAndAilments(s,p,c,target,blind)):initial
  const sum=(f:(s:typeof lines[number])=>number)=>lines.reduce((n,s)=>n+f(s),0)
  const applications=sum(s=>s.flammable>0?s.landed:0)
  const flammable=sum(s=>s.flammable*s.landed)/Math.max(1e-9,applications)*Math.max(1,applications*combat.flammableSeconds)
  const igniteChance=clamp(flammable)
  // Estimate application from the supported skill's own hits before exposure.
  // Weight the exposed and unexposed portions *after* caps and penetration.
  const exposures:Exposure[]=[]
  if(!c.disableAutoExposure&&g.supports.length){
    const own=lines.filter((_,i)=>streams[i].g===g)
    for(const {element,seconds,exposed} of exposureStats(g,p,target)){
      const uptime=element==='冰霜'?clamp(own.reduce((n,s)=>n+s.freeze*s.landed,0)*seconds):
        1-own.reduce((n,s)=>n*(1-coverage(element==='闪电'?s.shock:s.flammable?igniteChance:0,s.landed*seconds)),1)
      exposures.push({element,uptime,exposed})
      detail(element+'曝露覆盖率',uptime*100,'%')
    }
    if(exposures.some(e=>e.uptime))lines=streams.map(s=>armourAndAilments(s,p,c,target,blind,exposures))
  }
  const buildup=sum(s=>Math.min(1,s.electrocute)*s.landed)
  const duration=buildup?sum(s=>Math.min(1,s.electrocute)*s.landed*s.electrocuteSeconds)/buildup:0
  // Integrate complete build-up + active cycles and the last partial cycle.
  let electrocuted=c.electrocuted?1:0
  if(!c.electrocuted&&buildup&&c.seconds>0){
    const delay=1/buildup,cycle=delay+duration
    const cycles=Math.floor(c.seconds/cycle)
    electrocuted=clamp((cycles*duration+Math.max(0,c.seconds-cycles*cycle-delay))/c.seconds)
  }
  if(buildup||c.electrocuted||mod(p,'对触电敌人物理额外闪电%')||mod(p,'触电承伤%')){
    detail('每秒触电积蓄',buildup*100,'%')
    detail(c.electrocuted?'触电覆盖率（手动）':'触电覆盖率',electrocuted*100,'%')
  }
  if(electrocuted&&mod(p,'对触电敌人物理额外闪电%'))
    lines=streams.map(s=>armourAndAilments(s,p,c,target,blind,exposures,electrocuted))
  const shock=1-lines.reduce((n,s)=>n*(1-coverage(s.shock,s.landed*s.shockSeconds)),1)
  const shockEffect=Math.max(0,...lines.filter(s=>s.shock&&s.landed).map(s=>s.shockEffect))
  const amp=factor(shock*shockEffect+intimidation*10+electrocuted*mod(p,'触电承伤%'))
  const attempts=sum(s=>s.attempts),landed=sum(s=>s.landed),packHits=sum(s=>s.packHits)
  const ignite=strongest(lines.map(s=>({damage:s.ignite,uptime:coverage(igniteChance,s.landed*s.igniteSeconds)})))*amp*factor(-c.lessDamage)
  const bleed=strongest(lines.map(s=>({damage:s.bleed,uptime:clamp(s.landed*s.bleedSeconds)})))*amp*factor(-c.lessDamage)*factor(-c.extraPhysical)
  // Continuous casting approximates the active stacks with the strongest
  // expected applications over one poison duration, including repeated hits by one hand.
  let poison=0
  if(g.id===viperStrike){
    let slots=p.hands.dual?2:1
    for(const s of [...lines].sort((a,b)=>b.poison-a.poison)){
      const count=Math.min(slots,s.landed*s.poisonSeconds)
      poison+=count*s.poison
      slots-=count
      if(!slots)break
    }
    poison*=amp*factor(-c.lessDamage)*factor(-target.resist.混沌)
  }
  const broken=c.broken?0.25:0
  const stun=sum(s=>(s.stun*amp+s.physicalStun*broken)*s.landed)
  const freeze=sum(s=>s.freeze*s.landed)*amp
  // Increased physical hit damage taken from a full break is additive with shock.
  const byType=new Map<Element,{raw:number,direct:number,pens:Set<number>}>()
  const sources=lines.map(s=>{
    let damage=0
    for(const [el,v] of s.byType){
      const dealt=v.dealt*(amp+(el==='物理'?broken:0))
      damage+=dealt
      if(!s.attempts)continue
      const b=byType.get(el)??{raw:0,direct:0,pens:new Set<number>()}
      b.raw+=v.raw*s.landed*s.parryBonus
      b.direct+=dealt*s.landed*s.parryBonus
      b.pens.add(v.pen)
      byType.set(el,b)
    }
    const direct=damage*s.landed*s.parryBonus
    return {...s,direct,pack:direct+damage*(s.packHits-s.landed)}
  })
  const direct=sources.reduce((n,s)=>n+s.direct,0)
  const packDirect=sources.reduce((n,s)=>n+s.pack,0)
  const total=direct+ignite+bleed+poison
  const primed=sand&&c.primed&&landed>0
  if(sand){
    detail('致盲覆盖率',blind*100,'%')
    detail('目标平均闪避与命中总降',blind*20,'%')
    detail('结束姿态',!c.hold?'普通':c.frenzy||primed||(rate>0&&stun/rate>=1)?'沙':'就绪')
  }
  if(cry)detail('震波群体直击秒伤',packDirect)
  const lightning=sources.filter(s=>s.name==='充能之刃')
  if(lightning.length){
    const dps=lightning.reduce((n,s)=>n+s.direct,0)
    detail('刀刃电击秒伤',dps)
    detail('观察期电击伤害',dps*c.seconds)
  }
  const lifeOnHit=hit.attack?mod(p,'击中获得生命')*packHits:0
  const lifeOnKill=p.equipment.totals.life_on_kill*c.kills/c.seconds
  const life=lifeOnHit+lifeOnKill+use.supply.life+p.regen
  const breakdown=new Map<string,{hits:number,damage:number,pack:number}>()
  for(const s of sources){
    const b=breakdown.get(s.name)??{hits:0,damage:0,pack:0}
    b.hits+=s.landed
    b.damage+=s.direct
    b.pack+=s.pack
    breakdown.set(s.name,b)
  }
  return {hit,target,use,details,range:prepared.range,breakdown,byType,exposures,attempts,landed,packHits,accuracy:attempts?landed/attempts:0,
    shockSeconds:lines[0]?.shockSeconds??combat.shockSeconds,bleedSeconds:lines[0]?.bleedSeconds??combat.bleedSeconds,
    electrocuted,buildup,shock,shockEffect,shockChance:landed?sum(s=>s.landed*s.shock)/landed:0,flammable,igniteChance,ignite,bleed,poison,
    stun,freeze,primed,blind,life,lifeOnHit,lifeOnKill,packDirect,direct,total,
    firstStun:primed?1/landed:stun?1/stun:null}
}

export function battle(g:Link,p:Profile,c:Conditions=defaults,selection=0){
  if(!Number.isFinite(c.seconds)||c.seconds<=0)throw Error('战斗时长必须大于 0 秒。')
  const start=p.loadout.mode
  p=skillProfile(g,p,c)
  const mode=p.loadout.mode
  const swapTime=start===mode?0:Math.min(c.seconds,c.swapSeconds??0)
  const uptime=1-swapTime/c.seconds
  if(swapTime&&uptime>0)c={...c,seconds:c.seconds-swapTime}
  const banner=g.id===ids.banner?g:equipped(p,ids.banner)
  const base=rotation(g,buffed(p,c),c,selection)
  const landed=base?.hit.attack?base.packHits:g.id===ids.banner?c.driver:0
  const flag=banner?flagStats(banner,p,c,landed):undefined
  const available=!!banner&&banner.enabled&&p.spirit.left>=0
  const active=available&&flag?(c.banner===2?1:c.banner===1?flag.coverage:0):0
  const boosted=base&&flag&&available&&base.hit.attack?rotation(g,buffed(p,c,flag),c,selection):undefined
  const phase=boosted??base
  const weighted=(read:(r:NonNullable<typeof base>)=>number)=>base&&phase?(read(base)*(1-active)+read(phase)*active)*uptime:0
  const total=weighted(r=>r.total)
  const gain=base&&phase?(phase.total-base.total)*uptime:0
  const byType=elements.map(element=>({element,raw:weighted(r=>r.byType.get(element)?.raw??0),
    direct:weighted(r=>r.byType.get(element)?.direct??0),pens:[...base?.byType.get(element)?.pens??[]]})).filter(r=>r.raw>0)
  const bleed=weighted(r=>r.bleed),ignite=weighted(r=>r.ignite),poison=weighted(r=>r.poison)
  const chaos=byType.find(r=>r.element==='混沌')?.direct??0
  const kill=base&&uptime>0?timeToKill(base.target.life,base.target.shield,total/uptime,(bleed+poison)/uptime,chaos/uptime):null
  const ttk=kill===null?null:kill+swapTime
  const attempts=weighted(r=>r.attempts)
  const exposures=base?.exposures.map(e=>({...e,uptime:weighted(r=>r.exposures.find(other=>other.element===e.element)?.uptime??0)}))??[]
  return {base,boosted,flag,mode,swapTime,active,total,gain,available,byType,bleed,ignite,poison,ttk,area:base?.range?.scale??null,
    exposures,accuracy:attempts?weighted(r=>r.landed)/attempts:0}
}
