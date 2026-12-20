import {at,mechanics,skillValue} from './mechanics.ts'
import {socketed,type Link} from './gems.ts'
import {chargeOutcomes,durationOfCharge} from './passiveMechanics.ts'
import type {Conditions} from './battleRules.ts'

// Keep charge timing on the shared combat clock. The duration is set by
// the generating weapon set and a later gain refreshes all held charges.
export function frenzyPool(){
  // Each successful gain refreshes all charges in that outcome. A miss
  // keeps the previous expiry. Probabilities below are unconditional.
  let buckets:{until:number,weights:Map<number,number>}[]=[],cap=0
  function read(time:number){
    const weights=new Map<number,number>()
    let chance=0
    for(const bucket of buckets)if(bucket.until>time)for(const [n,p] of bucket.weights){
      chance+=p
      weights.set(n,(weights.get(n)??0)+p)
    }
    // Strike count and attack time are conditional on a cast being possible.
    // The combo applies the hit probability to the damage streams once.
    for(const [n,p] of weights)weights.set(n,p/chance)
    const count=weights.size?Math.min(...weights.keys()):0
    return {count,chance:Math.min(1,chance),cap:count?cap:0,full:count===cap?0:weights.get(cap)??0,weights}
  }
  function gain(time:number,amount:number,success:number,stats:ReadonlyMap<string,number>){
    if(stats.get('狂怒球改为暴击球')||stats.get('能量球转给在场友军'))return
    if(amount<=0||success<=0)return
    const held=read(time)
    cap=3+(stats.get('狂怒球上限')??0)
    success=Math.min(1,success)
    const weights=new Map<number,number>()
    const gainFrom=(before:number,prob:number)=>{
      if(prob<=0)return
      for(const [n,p] of chargeOutcomes(stats,'狂怒',before,amount))
        if(n>0)weights.set(n,(weights.get(n)??0)+success*prob*p)
    }
    gainFrom(0,1-held.chance)
    for(const [n,p] of held.weights)gainFrom(n,p*held.chance)
    buckets=success===1?[]:buckets.filter(b=>b.until>time)
    for(const b of buckets)for(const [n,p] of b.weights)b.weights.set(n,p*(1-success))
    buckets.push({until:time+durationOfCharge(stats),weights})
  }
  // Skipping consumption preserves the original expiry. It is not a new gain.
  function spend(keep=0){
    if(keep<=0){buckets=[];cap=0;return}
    for(const bucket of buckets)for(const [n,p] of bucket.weights)bucket.weights.set(n,p*Math.min(1,keep))
  }
  return {gain,read,spend}
}

// Mean totals, not the square of the mean: a double proc creates twice
// as many strikes and the later strikes have a higher damage multiplier.
export function eviscerateBurst(g:Link,level:number,charges:number,cap=charges,full=0,
  kills?:Pick<Conditions,'eviscerateNormal'|'eviscerateMagic'|'eviscerateRare'>,
  weights?:ReadonlyMap<number,number>,passiveDouble=0,mods?:ReadonlyMap<string,number>){
  const part=mechanics[g.id].sets[0]
  const val=(key:string)=>skillValue(g,part,level,key,mods)
  const per=Math.floor(val('eviscerate_number_of_flickers_per_frenzy_charges_consumed'))
  const count=per*charges
  const double=Math.min(1,socketed(g).reduce((n,s)=>n+
    at(mechanics[s.id].sets[0].stats['chance_%_to_double_effect_of_removing_charges'],1),passiveDouble)/100)
  const speed=1+val('eviscerate_attack_speed_+%_final_while_flickering')/100
  const gain=val('skill_kill_zone_damage_+%_final_per_flicker')/100
  const damage=(n:number)=>n*(1+gain*(n-1)/2)
  // These are confirmed kills during one use, not recent kills or the
  // number of nearby targets. Heightened Charges doubles only the charge part.
  const normal=kills?.eviscerateNormal??0,magic=kills?.eviscerateMagic??0,rare=kills?.eviscerateRare??0
  const extra=count?normal*val('eviscerate_additional_flickers_from_normal_kills')+
    magic*val('eviscerate_additional_flickers_from_magic_kills')+
    rare*val('eviscerate_additional_flickers_from_rare_and_unique_kills'):0
  const growth=extra?Math.min(val('eviscerate_radius_+%_per_kill_maximum'),
    (normal+magic+rare)*val('eviscerate_radius_+%_per_kill')):0
  const radius=val('eviscerate_base_zone_radius')/10*(1+growth/100)
  const total=(n:number)=>(1-double)*damage(n+extra)+double*damage(2*n+extra)
  const outcomes=weights??[[charges,1-full],[cap,full]] as const
  let strikes=0,damageSum=0
  for(const [n,p] of outcomes){
    strikes+=p*(n*per*(1+double)+extra)
    damageSum+=p*total(n*per)
  }
  const keep=Math.max(0,Math.min(1,val('base_frenzy_charge_skip_consume_chance_%')/100))
  return {count,double,keep,strikes,extra,radius,intervals:1+(strikes-1)/speed,
    scale:strikes?damageSum/strikes:1}
}
