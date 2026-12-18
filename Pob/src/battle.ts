import {at,combat,effectiveLevel,mechanics,minionAttack,partsOf,skillValue} from './mechanics.ts'
import {skillRotation,type Stream} from './skillRotation.ts'
import {hitChance,previewHit,rollMean} from './damage.ts'
import {igniteStats,ignitionWindow} from './ignite.ts'
import {importedMinion} from './importedMinions.ts'
import {elements,type Element} from './affixes.ts'
import {hitResistance,timeToKill} from './monster.ts'
import {canReserve,enabledIn,skills,type Link} from './gems.ts'
import {buffed,clamp,defaults,enemy,equipped,factor,flagStats,ids,mod,row,skillProfile,viperStrike,type Conditions,type Profile} from './battleRules.ts'

type Target=ReturnType<typeof enemy>
type Exposure={element:'火焰'|'冰霜'|'闪电',uptime:number,exposed:number}
export function effectiveResist(target:Target,element:keyof Target['resist'],pen:number,exposures:Exposure[]){
  const base=hitResistance(target.resist[element],pen)
  const e=exposures.find(entry=>entry.element===element)
  return e?base+(hitResistance(e.exposed,pen)-base)*e.uptime:base
}
const coverage=(chance:number,hits:number)=>hits>0?1-(1-clamp(chance))**hits:0

export const brokenArmourBonus=(p:Profile)=>0.25*factor(mod(p,'护甲完全破损效果%'))
export function mitigatedPhysical(amount:number,armour:number,extra=0,cap=0.75){
  if(amount<=0)return 0
  return amount*(1-Math.min(cap,extra/100+armour/(armour+10*amount)))
}

type DamageTypes=Map<Element,{raw:number,direct:number,pens:Set<number>}>
// The count describes living attackers, not
// summons cast per second. Never credit their hits to player recovery or procs.
export function minionOutput(p:Profile,c:Conditions,target:Target,focus?:Link,byType?:DamageTypes,exposures:Exposure[]=[],amp=1){
  const rows:{group:number,name:string,level:number,count:number,hits:number,dps:number,reason:string,ignored:string[]}[]=[]
  const offering=c.painOffering&&equipped(p,'PainOfferingPlayer')
  if(offering){
    const level=effectiveLevel(offering,p.skillStats),set=mechanics[offering.id].sets[0]
    const dance='SupportDanseMacabrePlayer'
    const bonus=c.danseMacabre&&offering.supports.includes(dance)?
      at(mechanics[dance].sets[0].stats['offering_spells_effect_+%_if_consumed_additional_skeleton'],1):0
    const skillStats=new Map(p.skillStats)
    for(const [key,stat] of [['召唤生物伤害%','pain_offering_damage_+%'],['召唤生物攻击速度%','pain_offering_attack_and_cast_speed_+%'],['召唤生物施法速度%','pain_offering_attack_and_cast_speed_+%']]){
      skillStats.set(key,mod(p,key)+Math.floor(skillValue(offering,set,level,stat)*factor(bonus))*c.offeringEffect/100)
    }
    p={...p,skillStats}
  }
  let zombies=0
  for(const [i,g] of p.loadout.groups.entries()){
    if(!enabledIn(g,p.loadout.mode)||!minionAttack(g.id)||(!c.includeMinions&&g!==focus))continue
    const hit=previewHit(g,p)
    const reservation=p.reservations.get(g)!
    const row={group:i+1,name:skills.get(g.id)!.name,level:effectiveLevel(g,p.skillStats),count:reservation.count,
      hits:0,dps:0,reason:'',ignored:[] as string[]}
    rows.push(row)
    if(reservation.auto&&!row.count){
      row.reason=reservation.total===null?'精魂保留待核对，未自动召唤':'剩余精魂不足以召唤 1 个'
      continue
    }
    if(!hit||hit.reason!==null){row.reason=hit?.reason??'无法计算攻击';continue}
    if(canReserve(g)&&p.spirit.left<0){row.reason='精魂不足，未计入';continue}
    if(g.id==='RaiseZombiePlayer'){
      const limit=at(mechanics[g.id].sets[0].stats.base_number_of_zombies_allowed,hit.level)
      row.count=Math.min(g.count,Math.max(0,limit-zombies))
      zombies+=row.count
      if(row.count<g.count)row.reason='已按魔卫总上限截断'
    }
    const bombs=g.id==='SummonSkeletalArsonistsPlayer'
    const projectiles=bombs?1+g.supports.reduce((n,id)=>n+at(mechanics[id].sets[0].stats.number_of_additional_projectiles,1),0):1
    const overlap=clamp(c[`hits:${g.id}`]??1,1,projectiles)
    row.hits=hit.panelRate*row.count*overlap
    row.ignored=hit.ignored
    const hand=hit.hands[0],crit=hand.crit/100,critical=factor(hand.criticalBonus)
    for(const range of hand.ranges){
      const el=range.element,base=rollMean(range),pen=hand.penetration[el]
      const raw=base*(1-crit+crit*critical)
      const damage=el==='物理'?
        mitigatedPhysical(base,target.armour,c.extraPhysical)*(1-crit)+mitigatedPhysical(base*critical,target.armour,c.extraPhysical)*crit:
        raw*factor(-effectiveResist(target,el,pen,exposures))
      const direct=damage*factor(-c.lessDamage)*(amp+(c.broken&&el==='物理'?brokenArmourBonus(p):0))*row.hits
      row.dps+=direct
      if(byType&&row.hits){
        const b=byType.get(el)??{raw:0,direct:0,pens:new Set<number>()}
        b.raw+=raw*row.hits
        b.direct+=direct
        b.pens.add(pen)
        byType.set(el,b)
      }
    }
  }
  if(c.includeMinions)for(const [index,ref] of (p.loadout.references??[]).entries()){
    const source=importedMinion(ref,p)
    if(!source)continue
    const {raw,element,...row}=source
    const dps=raw*factor(-effectiveResist(target,element,0,exposures))*factor(-c.lessDamage)*amp
    rows.push({...row,group:p.loadout.groups.length+index+1,dps})
    if(byType&&raw){
      const b=byType.get(element)??{raw:0,direct:0,pens:new Set<number>()}
      b.raw+=raw
      b.direct+=dps
      b.pens.add(0)
      byType.set(element,b)
    }
  }
  return rows
}

export function armourAndAilments(stream:Stream,p:Profile,c:Conditions,target:Target,blind:number,exposures:Exposure[]=[],electrocuted=0){
  const {hand,hit,g,index,parried}=stream
  const local=hand.name?p.equipment.handStats[hand.name]:undefined
  const set=partsOf(g.id)[index].set
  const val=(key:string)=>skillValue(g,set,hit.level,key)
  const unblinded=hand.accuracy?hitChance(hand.accuracy.rating,c.distance,target.evasion,hand.accuracy)/100:1
  const blindEffect=clamp(0.2*factor(mod(p,'致盲效果%')))
  const blinded=hand.accuracy?hitChance(hand.accuracy.rating,c.distance,target.evasion*(1-blindEffect),hand.accuracy)/100:1
  const accuracy=parried||set.flags.includes('global_always_hit')?1:unblinded*(1-blind)+blinded*blind
  const landed=stream.attempts*accuracy
  const crit=hand.crit/100,critical=factor(hand.criticalBonus)
  const criticalMean=1+crit*(critical-1)
  function nonPhysical(element:Exclude<Element,'物理'>,base:number,pen:number){
    const normal=factor(-effectiveResist(target,element,pen,exposures))
    const ignore=element!=='混沌'&&(mod(p,'暴击无视元素抗性')||element==='闪电'&&mod(p,'暴击无视闪电抗性'))
    return base*(ignore?normal*(1-crit)+crit*critical:normal*criticalMean)
  }
  let stun=0,physicalStun=0,freeze=0,fire=0,physical=0,lightning=0
  const byType=new Map<Element,{raw:number,dealt:number,pen:number}>()
  for(const [i,r] of hand.ranges.entries()){
    // All fragments hitting the same target combine before armour and ailments.
    const base=rollMean(r,r.element==='物理'?hand.physicalLucky:hand.lucky)*(stream.pellets??1)
    const raw=base*criticalMean
    const pen=hand.penetration[r.element]
    const dealt=(r.element==='物理'?
      mitigatedPhysical(base,target.armour,c.extraPhysical)*(1-crit)+mitigatedPhysical(base*critical,target.armour,c.extraPhysical)*crit:
      nonPhysical(r.element,base,pen))*factor(-c.lessDamage)
    byType.set(r.element,{raw,dealt,pen})
    const buildup=dealt*hand.stun[i].mult*combat.stunScale/target.poise
    stun+=buildup
    if(r.element==='物理')physicalStun=buildup
    if(r.element==='物理')physical=raw
    if(hit.canIgnite&&(r.element==='火焰'||mod(p,r.element+'点燃')))fire+=raw
    if(!hit.noShock&&(r.element==='闪电'||mod(p,r.element+'感电')))lightning+=dealt
    if(!hit.noFreeze&&(r.element==='冰霜'||local?.has('全伤冻结')||mod(p,r.element+'冻结')))freeze+=dealt*combat.freezeScale/target.poise*
      factor(mod(p,'冻结积累%')+(hit.attack?mod(p,'攻击冻结积累%'):0))*factor(val('active_skill_hit_damage_freeze_multiplier_+%_final'))
  }
  // Only unconditioned damage can start a new electrocution.
  const allCharge=local?.has('全伤触电')
  let charge=0
  if(hit.canElectrocute||allCharge||mod(p,'混沌触电'))for(const [el,v] of byType)
    if(allCharge||el==='闪电'&&hit.canElectrocute||el==='混沌'&&mod(p,'混沌触电'))charge+=v.dealt
  const electrocute=hit.allowElectrocute?charge*combat.electrocuteScale/target.poise*
    factor(mod(p,'触电积蓄%'))*factor(val('active_skill_electrocutes_as_though_dealt_damage_+%_final')):0
  const elementalDuration=mod(p,'元素异常持续时间%')
  const electrocuteSeconds=combat.electrocuteSeconds*factor(mod(p,'触电持续时间%')+elementalDuration)*hit.electrocuteDuration
  if(electrocuted&&hand.extraLightning){
    const pen=hand.penetration.闪电
    const previous=byType.get('闪电')
    const raw=hand.extraLightning*criticalMean*electrocuted
    const dealt=nonPhysical('闪电',hand.extraLightning*electrocuted,pen)*factor(-c.lessDamage)
    byType.set('闪电',{raw:raw+(previous?.raw??0),dealt:dealt+(previous?.dealt??0),pen})
    if(!hit.noShock)lightning+=dealt
    stun+=dealt*(hit.melee?1.5:1)*factor(hit.stunInc+hand.localStun)*hit.stunMore*combat.stunScale/target.poise
  }
  const shock=clamp(lightning/target.threshold*combat.shockChance/100*factor(val('active_skill_shock_chance_+%_final'))*
    factor(mod(p,'异常几率%')+mod(p,'感电几率%')))
  const magnitude=mod(p,'异常状态强度%'),damageMagnitude=magnitude+mod(p,'伤害型异常强度%')+
    (criticalMean?mod(p,'暴击伤害型异常强度%')*crit*critical/criticalMean:0)
  const faster=Math.max(0.01,factor(mod(p,'伤害型异常加速%')))
  const dot=mod(p,'无持续伤害')?0:faster
  const damageDuration=mod(p,'异常状态持续时间%')+mod(p,'伤害型异常持续时间%')
  const shockEffect=combat.shockEffect*factor(val('shock_effect_+%')+mod(p,'感电强度%')+magnitude+mod(p,'非伤害型异常强度%'))
  const burn=igniteStats(g,p,set,hit.level,hit.igniteMods,stream.pellets,stream.heated)
  const flammable=fire/target.threshold*burn.flammability/100
  const fireBase=criticalMean?fire/criticalMean:0
  const igniteNormal=fireBase*burn.normal,igniteCritical=fireBase*critical*burn.critical
  const ignite=(igniteNormal*(1-crit)+igniteCritical*crit)*factor(-effectiveResist(target,'火焰',0,exposures))
  const alwaysBleed=set.flags.includes('attacks_inflict_bleeding_on_hit')||local?.has('必定流血')||
    (hand.name?mod(p,hand.name+'伏击流血%'):mod(p,'物理法术流血')&&physical)
  const bleedChance=mod(p,'无法流血')?0:alwaysBleed?1:clamp((mod(p,'流血几率%')+(local?.get('流血几率%')??0)+
    (hit.attack?0:crit*mod(p,'法术暴击流血几率%')))/100)
  const bleedBase=physical+(mod(p,'冰霜流血')?byType.get('冰霜')?.raw??0:0)+(mod(p,'火焰流血')?byType.get('火焰')?.raw??0:0)
  const bleed=bleedChance?
    bleedBase*combat.bleedPercentPerMinute/6000*factor(val('active_skill_bleeding_effect_+%_final'))*
      factor(mod(p,'流血强度%')+damageMagnitude)*dot*(c.moving||mod(p,'恶性流血')||mod(p,'恶性流血%')?combat.movingBleed:1):0
  // Shared per-hit poison, before monster mitigation. Poison ignores hit penetration.
  const alwaysPoison=set.flags.includes('global_poison_on_hit')||local?.has('必定中毒')||hit.attack&&mod(p,'攻击中毒')
  const poisonRoll=clamp((mod(p,'中毒几率%')+mod(p,hit.attack?'攻击中毒几率%':'法术中毒几率%'))/100)
  const poisonChance=mod(p,'无法中毒')?0:alwaysPoison?1:mod(p,'暴击中毒')?crit+(1-crit)*poisonRoll:poisonRoll
  const poisonBase=mod(p,'全伤中毒')?[...byType.values()].reduce((n,v)=>n+v.raw,0):physical+(byType.get('混沌')?.raw??0)
  const poison=poisonChance?poisonBase*0.2*factor(val('active_skill_poison_effect_+%_final'))*factor(damageMagnitude+mod(p,'中毒强度%'))*dot:0
  const parryBonus=parried?factor(combat.parryMore):1
  const packHits=landed+Math.max(0,stream.pack-stream.attempts)*(unblinded*(1-blind)+blinded*blind)
  const corrupted=hand.name?mod(p,hand.name+'伏击腐化之血%')/100:0
  return {corrupted,poison,poisonSeconds:4*factor(damageDuration+mod(p,'中毒持续时间%'))/faster,electrocute,electrocuteSeconds,name:stream.name,hand:hand.name,accuracy,attempts:stream.attempts,landed,packHits,byType,parryBonus,
    stun:stun*parryBonus,physicalStun:physicalStun*parryBonus,freeze,shock,shockEffect,flammable,ignite,bleed,bleedChance,poisonChance,blind:val('global_chance_to_blind_on_hit_%')/100,
    bleedSeconds:combat.bleedSeconds*factor(damageDuration+mod(p,'流血持续时间%'))/faster,
    shockSeconds:combat.shockSeconds*factor(mod(p,'异常状态持续时间%')+elementalDuration+mod(p,'感电持续时间%')),
    igniteSeconds:burn.seconds,igniteNormal,igniteCritical,crit,critical,criticalMean}
}

// Recovery is based on dealt hits, never DoT. The snapshot stores monster
// leech resistance in ten-thousandths. Weapon leech is local to the hitting hand.
export function hitRecovery(p:Profile,level:number,hand:string,physical:number,total:number){
  const local=hand==='主手'||hand==='副手'?p.equipment.handStats[hand]:undefined
  const amount=(kind:string)=>{
    if(mod(p,'无法偷取'+kind)||mod(p,'无法回复'+kind))return 0
    const pct=mod(p,'物理'+kind+'偷取%')+(local?(local.get('物理'+kind+'偷取%')??0)+mod(p,'物理攻击'+kind+'偷取%'):0)
    const spell=hand?0:mod(p,'法术'+kind+'偷取%')
    if(!pct&&!spell)return 0
    return (Math.min(combat.leechCap,physical)*pct+Math.min(combat.leechCap,total)*spell)/100*
      (1-combat.leechResistance[level-1]/10000)*factor(mod(p,kind+'偷取量%'))*factor(mod(p,kind+'偷取总增%'))
  }
  const lifeSpeed=factor(mod(p,'生命偷取速度%'))*factor(mod(p,'生命偷取速度总增%'))
  const blocked=mod(p,'无魔力')||mod(p,'仅魔力再生')
  return {lifeRate:amount('生命')*lifeSpeed,lifeSeconds:lifeSpeed?1/lifeSpeed:0,
    manaRate:blocked?0:amount('魔力'),onHit:hand&&!blocked?mod(p,'击中获得魔力'):0}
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
function rotation(g:Link,p:Profile,c:Conditions,selection:number,continuous:boolean,bonusMana=0,iteration=0):ReturnType<typeof evaluateRotation>{
  const result=evaluateRotation(g,p,c,selection,bonusMana,continuous)
  if(!result)return
  const gained=result.manaLeech+result.manaOnHit
  if(c.manaLimited&&(result.hit.ammo||result.use.rate<result.use.requested)&&iteration<8&&Math.abs(gained-bonusMana)>0.001)
    return rotation(g,p,c,selection,continuous,gained,iteration+1)
  const {use}=result
  use.regen+=gained-bonusMana
  use.depletion=use.demand>use.regen?row(p,'魔力上限')/(use.demand-use.regen):null
  if(!result.ammo)use.manaLeft=clamp(row(p,'魔力上限')+(use.regen-use.demand)*c.seconds,0,row(p,'魔力上限'))
  use.sustained=use.demand?use.requested*clamp(use.regen/use.demand):use.requested
  return result
}
function evaluateRotation(g:Link,p:Profile,c:Conditions,selection:number,bonusMana:number,continuous:boolean){
  if(bonusMana)c={...c,extraMana:c.extraMana+bonusMana}
  const prepared=skillRotation(g,p,c,selection,false,continuous)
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
  const window=prepared.shots&&lines.length===1?ignitionWindow(lines[0],prepared.shots.times,c.seconds):undefined
  const flammable=window?.peak??sum(s=>s.flammable*s.landed)/Math.max(1e-9,applications)*Math.max(1,applications*combat.flammableSeconds)
  const igniteChance=window?.probability??clamp(flammable)
  if(window&&lines[0].flammable){
    detail('首发易燃强度',lines[0].flammable*100,'%')
    detail('单次点燃持续时间',lines[0].igniteSeconds,' 秒')
    detail('观察期点燃覆盖率',window.uptime*100,'%')
  }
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
  const shock=window?.shock??1-lines.reduce((n,s)=>n*(1-coverage(s.shock,s.landed*s.shockSeconds)),1)
  const shockEffect=Math.max(0,...lines.filter(s=>s.shock&&s.landed).map(s=>s.shockEffect))
  const amp=factor(shock*shockEffect+intimidation*10+mod(p,'手填敌人承伤%')+electrocuted*mod(p,'触电承伤%'))
  const attempts=sum(s=>s.attempts),landed=sum(s=>s.landed),packHits=sum(s=>s.packHits)
  const ignite=(window?(window.dps*amp+(window.shockedBurn-window.dps*shock)*shockEffect/100)*factor(-effectiveResist(target,'火焰',0,exposures)):
    strongest(lines.map(s=>({damage:s.ignite,uptime:coverage(igniteChance,s.landed*s.igniteSeconds)})))*amp)*factor(-c.lessDamage)
  const bleedUptime=(s:typeof lines[number])=>s.bleedChance===1?clamp(s.landed*s.bleedSeconds):coverage(s.bleedChance,s.landed*s.bleedSeconds)
  const bleed=strongest(lines.map(s=>({damage:s.bleed,uptime:bleedUptime(s)})))*amp*factor(-c.lessDamage)*factor(-c.extraPhysical)
  if(mod(p,'击退流血敌人几率%')){
    const uptime=c.enemyBleeding?1:1-lines.reduce((n,s)=>s.bleed?n*(1-bleedUptime(s)):n,1)
    detail('每秒击退流血敌人（未计位移）',sum(s=>s.landed)*uptime*clamp(mod(p,'击退流血敌人几率%')/100))
  }
  // Continuous casting approximates the active stacks with the strongest
  // expected applications over one poison duration, including repeated hits by one hand.
  let poison=0
  if(lines.some(s=>s.poison)){
    let slots=g.id===viperStrike&&p.hands.dual?2:1
    for(const s of [...lines].sort((a,b)=>b.poison-a.poison)){
      const count=Math.min(slots,s.landed*s.poisonSeconds*s.poisonChance)
      poison+=count*s.poison
      slots-=count
      if(!slots)break
    }
    poison*=amp*factor(-c.lessDamage)*factor(-target.resist.混沌)
  }
  const broken=c.broken?brokenArmourBonus(p):0
  const stun=sum(s=>(s.stun*amp+s.physicalStun*broken)*s.landed)
  const freeze=sum(s=>s.freeze*s.landed)*amp
  // Increased physical hit damage taken from a full break is additive with shock.
  const byType:DamageTypes=new Map()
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
    const recovery=hitRecovery(p,target.level,s.hand,(s.byType.get('物理')?.dealt??0)*(amp+broken)*s.parryBonus,damage*s.parryBonus)
    return {...s,...recovery,direct,pack:direct+damage*(s.packHits-s.landed)}
  })
  const minions=minionOutput(p,c,target,g,byType,exposures,amp)
  const minionDps=minions.reduce((n,s)=>n+s.dps,0)
  const direct=sources.reduce((n,s)=>n+s.direct,minionDps)
  const packDirect=sources.reduce((n,s)=>n+s.pack,minionDps)
  const applied=sources.reduce((n,s)=>n+s.corrupted*s.direct,0)
  const eligible=sources.reduce((n,s)=>n+(s.corrupted?0:s.direct),0)+ignite+bleed+poison
  const corrupted=target.shield?0:Math.min(applied,eligible,target.life/2/c.seconds)
  if(applied)detail('腐化之血额外生命损失（每秒估算）',corrupted)
  const total=direct+ignite+bleed+poison+corrupted
  const primed=sand&&c.primed&&landed>0
  if(sand){
    detail('致盲覆盖率',blind*100,'%')
    detail('目标平均闪避与命中总降',blind*Math.min(100,20*factor(mod(p,'致盲效果%'))),'%')
    detail('结束姿态',!c.hold?'普通':c.frenzy||primed||(rate>0&&stun/rate>=1)?'沙':'就绪')
  }
  if(cry)detail('震波群体直击秒伤',packDirect)
  const lightning=sources.filter(s=>s.name==='充能之刃')
  if(lightning.length){
    const dps=lightning.reduce((n,s)=>n+s.direct,0)
    detail('刀刃电击秒伤',dps)
    detail('观察期电击伤害',dps*c.seconds)
  }
  const noLife=mod(p,'无法回复生命')||mod(p,'仅生命偷取')
  const lifeOnHit=!noLife&&hit.attack?mod(p,'击中获得生命')*packHits:0
  const lifeOnKill=noLife?0:(p.equipment.totals.life_on_kill+row(p,'生命上限')*mod(p,'击败回复生命%')/100)*c.kills/c.seconds
  const lifePulse=p.equipment.pulse?p.pulseLife*Math.floor(c.seconds/p.equipment.pulse.seconds)/c.seconds:0
  const lifeLeech=strongest(sources.map(s=>({damage:s.lifeRate,uptime:clamp(s.landed*s.lifeSeconds)})))
  const manaLeech=strongest(sources.map(s=>({damage:s.manaRate,uptime:clamp(s.landed)})))
  const manaOnHit=sources.reduce((n,s)=>n+s.onHit*s.packHits,0)
  const life=lifeOnHit+lifeOnKill+use.supply.life+p.regen+lifePulse+lifeLeech
  const breakdown=new Map<string,{hits:number,damage:number,pack:number}>()
  for(const s of sources){
    const b=breakdown.get(s.name)??{hits:0,damage:0,pack:0}
    b.hits+=s.landed
    b.damage+=s.direct
    b.pack+=s.pack
    breakdown.set(s.name,b)
  }
  for(const s of minions)breakdown.set('第 '+s.group+' 组 · '+s.name+' ×'+s.count,{hits:s.hits,damage:s.dps,pack:s.dps})
  return {hit,target,use,details,range:prepared.range,breakdown,byType,minions,exposures,attempts,landed,packHits,accuracy:attempts?landed/attempts:0,
    ammo:prepared.shots&&{...hit.ammo,shots:prepared.shots.times.length,reloads:prepared.shots.reloads,pellets:streams[0]?.pellets,
      igniteSeconds:lines[0]?.igniteSeconds,igniteUptime:window?.uptime},
    shockSeconds:lines[0]?.shockSeconds??combat.shockSeconds,bleedSeconds:lines[0]?.bleedSeconds??combat.bleedSeconds,
    electrocuted,buildup,shock,shockEffect,shockChance:landed?sum(s=>s.landed*s.shock)/landed:0,flammable,igniteChance,ignite,bleed,poison,
    stun,freeze,primed,blind,life,lifeOnHit,lifeOnKill,lifePulse,lifeLeech,manaLeech,manaOnHit,corrupted,packDirect,direct,total,
    firstStun:primed?1/landed:stun?1/stun:null}
}

export function battle(g:Link,p:Profile,c:Conditions=defaults,selection=0,continuous=false){
  if(!Number.isFinite(c.seconds)||c.seconds<=0)throw Error('战斗时长必须大于 0 秒。')
  const start=p.loadout.mode
  p=skillProfile(g,p,c)
  const mode=p.loadout.mode
  const swapTime=start===mode?0:Math.min(c.seconds,c.swapSeconds??0)
  const uptime=1-swapTime/c.seconds
  if(swapTime&&uptime>0)c={...c,seconds:c.seconds-swapTime}
  const banner=g.id===ids.banner?g:equipped(p,ids.banner)
  const base=rotation(g,buffed(p,c),c,selection,continuous)
  const landed=base?.hit.attack?base.packHits:g.id===ids.banner?c.driver:0
  const flag=banner?flagStats(banner,p,c,landed):undefined
  const available=!!banner&&banner.enabled&&p.spirit.left>=0
  const active=available&&flag?(c.banner===2?1:c.banner===1?flag.coverage:0):0
  const boosted=base&&flag&&available&&base.hit.attack&&!minionAttack(g.id)?rotation(g,buffed(p,c,flag),c,selection,continuous):undefined
  const phase=boosted??base
  const weighted=(read:(r:NonNullable<typeof base>)=>number)=>base&&phase?(read(base)*(1-active)+read(phase)*active)*uptime:0
  // Apply pack hits only to direct damage. Ailments use the primary target's
  // uptime per affected unit. Independent minions are already in packDirect.
  const mainDps=weighted(r=>r.total)
  const output=(r:NonNullable<typeof base>)=>c.targets===1?r.total:r.packDirect+(r.total-r.direct)*c.targets
  const total=weighted(output)
  const minions=base?.minions.map((s,i)=>({...s,dps:weighted(r=>r.minions[i].dps),hits:weighted(r=>r.minions[i].hits)}))??[]
  const minionDps=minions.reduce((n,s)=>n+s.dps,0)
  const gain=base&&phase?(output(phase)-output(base))*uptime:0
  const byType=elements.map(element=>({element,raw:weighted(r=>r.byType.get(element)?.raw??0),
    direct:weighted(r=>r.byType.get(element)?.direct??0),pens:[...base?.byType.get(element)?.pens??[]]})).filter(r=>r.raw>0)
  const bleed=weighted(r=>r.bleed),ignite=weighted(r=>r.ignite),poison=weighted(r=>r.poison)
  const chaos=byType.find(r=>r.element==='混沌')?.direct??0
  const kill=base&&uptime>0?timeToKill(base.target.life,base.target.shield,mainDps/uptime,(bleed+poison)/uptime,chaos/uptime):null
  const ttk=kill===null?null:kill+swapTime
  const attempts=weighted(r=>r.attempts)
  const exposures=base?.exposures.map(e=>({...e,uptime:weighted(r=>r.exposures.find(other=>other.element===e.element)?.uptime??0)}))??[]
  return {base,boosted,flag,mode,swapTime,active,total,mainDps,gain,available,byType,bleed,ignite,poison,corrupted:weighted(r=>r.corrupted),ttk,area:base?.range?.scale??null,
    exposures,minions,minionDps,accuracy:attempts?weighted(r=>r.landed)/attempts:minionDps?1:0}
}
