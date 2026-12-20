import {clamp,factor,mod,type Profile} from './battleRules.ts'
import {at,combat,mechanics,skillValue,type StatSet} from './mechanics.ts'
import {socketed,type Link} from './gems.ts'

export function igniteStats(g:Link,p:Profile,set:StatSet,level:number,links:{faster:number,more:number,chance:number},
  pellets=1,heated=false){
  const value=(key:string)=>skillValue(g,set,level,key,p.skillStats)
  const speed=Math.max(0.01,factor(mod(p,'伤害型异常加速%')+mod(p,'点燃加速%')+links.faster)*
    factor(value('active_skill_faster_burn_%_final')))
  let durationInc=0,durationMore=1,ailmentMore=1
  for(const s of socketed(g)){
    const stats=mechanics[s.id].sets[0].stats
    durationInc+=at(stats['ignite_duration_+%'],1)
    durationMore*=factor(at(stats['support_swift_affliction_skill_effect_and_damaging_ailment_duration_+%_final'],1))
    ailmentMore*=factor(at(stats['support_swift_affliction_damaging_ailment_effect_+%_final'],1))
  }
  const duration=mod(p,'异常状态持续时间%')+mod(p,'伤害型异常持续时间%')+mod(p,'元素异常持续时间%')+
    mod(p,'点燃持续时间%')+value('ignite_duration_+%_per_shotgun_pellet_hit')*pellets+durationInc
  const seconds=combat.igniteSeconds*factor(duration)*durationMore*factor(mod(p,'点燃持续时间总增%'))*
    factor(value('active_skill_ignite_duration_+%_final'))*
    factor(value('incendiary_shot_ignite_duration_+%_final_per_shotgun_pellet_hit')*pellets)/speed
  const magnitude=mod(p,'点燃强度%')+mod(p,'异常状态强度%')+mod(p,'伤害型异常强度%')
  const base=mod(p,'无持续伤害')?0:combat.ignitePercentPerMinute/6000*speed*links.more*ailmentMore*
    factor(value('active_skill_ignite_effect_+%_final'))*factor(heated?value('ignite_effect_+%_final_if_heat_is_consumed'):0)
  const flammability=combat.igniteChance*factor(value('active_skill_ignite_chance_+%_final'))*
    factor(mod(p,'异常几率%'))*factor(mod(p,'易燃强度%'))*links.chance
  return {seconds,speed,flammability,normal:base*factor(magnitude),critical:base*factor(magnitude+mod(p,'暴击伤害型异常强度%'))}
}

type Source={flammable:number,igniteSeconds:number,igniteNormal:number,igniteCritical:number,
  crit:number,critical:number,criticalMean:number,accuracy:number}
type Burn={owner:number,damage:number,chance:number,until:number,groundUntil:number}

// Separate counterfactual for a bystander. Assume the first successful ignition
// locks the pool, and each subsequent pool touches the previous one. Branches
// are mutually exclusive, including normal vs critical hits from one attack.
function connectedOil(){
  let dryAt=0,duration=0,bonus=0,free=0
  let paths:{chance:number,damage:number,until:number}[]=[]
  let source=0,extra=0,seconds=0
  function catchFire(now:number,damage:number,chance:number){
    if(now>=dryAt||free<=1e-12||!damage||!chance)return
    paths.push({chance:free*chance,damage,until:now+duration})
    free*=1-chance
  }
  function lay(now:number,length:number,added:number,burns:Burn[]){
    duration=length
    dryAt=now+length
    bonus=added
    // Transfer the original magnitude only. Never feed a pool's added fire
    // back into the next. All carried branches now have the same expiry.
    let weight=0,sum=0
    for(const p of paths)if(p.until>now+1e-8){
      weight+=p.chance
      sum+=p.chance*p.damage
    }
    paths=weight?[{chance:weight,damage:sum/weight,until:dryAt}]:[]
    free=clamp(1-weight)
    // Without a connected flame, take the strongest live direct ignite.
    // A failed catch on a still-present pool cannot roll the same hit again.
    for(const b of burns)if(b.until>now&&b.groundUntil<=now)catchFire(now,b.damage,b.chance)
  }
  function tick(start:number,end:number){
    for(const p of paths){
      const dt=Math.max(0,Math.min(end,p.until)-start)*p.chance
      seconds+=dt
      source+=dt*p.damage
      extra+=dt*bonus
    }
  }
  return {lay,catchFire,tick,reset(){source=extra=seconds=0},
    result(elapsed:number){
      const rate=elapsed>0?1/elapsed:0
      return {sourceRawDps:source*rate,bonusRawDps:extra*rate,totalRawDps:(source+extra)*rate,uptime:seconds*rate}
    }}
}

// Keep unmitigated DPS. Resistance, exposure and damage taken can change
// between ignition and expiration. A shot can be critical OR normal, never both.
export function ignites(){
  const relay=connectedOil()
  const stacks:{value:number,until:number}[]=[]
  const burns:Burn[]=[]
  let oilUntil=0,oilOwner=0,oilBonus=0
  function expire(now:number){
    while(stacks.length&&stacks[0].until<=now+1e-8)stacks.shift()
    let kept=0
    for(const burn of burns)if(Math.max(burn.until,burn.groundUntil)>now+1e-8)burns[kept++]=burn
    burns.length=kept
  }
  function flammability(now:number){
    expire(now)
    return stacks.reduce((n,s)=>n+s.value,0)
  }
  function oil(now:number,owner:number,seconds:number,bonus:number){
    expire(now)
    relay.lay(now,seconds,bonus,burns)
    oilUntil=now+seconds
    oilOwner=owner
    oilBonus=bonus
    // A fresh pool can catch an existing ignite. Never feed the added fire
    // back into another pool, or roll the same ground bonus on every hit.
    for(const b of burns)if(b.until>now)b.groundUntil=oilUntil
  }
  function strike(now:number,owner:number,h:Source,attempts=1,prior=flammability(now)){
    if(!h.flammable||!h.accuracy||!attempts)return 0
    const added=h.flammable/h.criticalMean
    const normal=(1-h.crit)*clamp(prior+added)*h.accuracy
    const critical=h.crit*clamp(prior+added*h.critical)*h.accuracy
    const proc=(p:number)=>1-(1-clamp(p))**attempts
    const chance=proc(normal+critical)
    stacks.push({value:h.flammable*attempts*h.accuracy,until:now+combat.flammableSeconds})
    function apply(damage:number,probability:number){
      if(!damage||probability<=0||h.igniteSeconds<=0)return
      relay.catchFire(now,damage,probability)
      let i=burns.length
      while(i&&burns[i-1].damage<damage)i--
      burns.splice(i,0,{owner,damage,chance:clamp(probability),until:now+h.igniteSeconds,groundUntil:oilUntil})
    }
    const critFirst=h.igniteCritical>=h.igniteNormal
    const high=proc(critFirst?critical:normal)
    apply(Math.max(h.igniteNormal,h.igniteCritical),high)
    if(high<1)apply(Math.min(h.igniteNormal,h.igniteCritical),(chance-high)/(1-high))
    return chance
  }
  function tick(start:number,end:number,scale:number,credit:(owner:number,amount:number,ground:boolean,onOil:boolean)=>void){
    relay.tick(start,end)
    let covered=0
    while(start<end){
      expire(start)
      if(!burns.length)break
      let next=oilUntil>start?Math.min(oilUntil,end):end
      for(const b of burns)next=Math.min(next,Math.max(b.until,b.groundUntil))
      const dt=next-start
      let free=1
      for(const b of burns){
        credit(b.owner,free*b.chance*b.damage*scale*dt,false,oilUntil>start)
        free*=1-b.chance
        if(free<1e-10)break
      }
      covered+=(1-free)*dt
      if(oilUntil>start&&oilBonus)credit(oilOwner,(1-free)*oilBonus*scale*dt,true,true)
      start=next
    }
    return covered
  }
  return {flammability,strike,tick,oil,relay,
    get damageUntil(){return burns.reduce((end,b)=>Math.max(end,b.until,b.groundUntil),0)}}
}

export function ignitionWindow(source:Source&{shock:number,shockSeconds:number},times:number[],seconds:number){
  const fire=ignites()
  let damage=0,covered=0,probability=0,peak=0,shockHits=0,shockedBurn=0,first=0
  const shock=(count:number)=>1-(1-source.shock*source.accuracy)**count
  for(const [i,time] of times.entries()){
    while(first<i&&times[first]+source.shockSeconds<=time+1e-8)first++
    shockHits+=shock(i-first)
    probability+=fire.strike(time,0,source)
    peak=Math.max(peak,fire.flammability(time))
    const end=times[i+1]??seconds
    // A shock cannot amplify its own hit. It can amplify subsequent burn
    // ticks immediately, including during reload and mana waits.
    let start=time
    while(start<end){
      const until=first<=i?Math.min(end,times[first]+source.shockSeconds):end
      const chance=shock(i+1-first)
      covered+=fire.tick(start,until,1,(_,v)=>{damage+=v;shockedBurn+=v*chance})
      if(until<end)first++
      start=until
    }
  }
  return {peak,probability:probability/(times.length*source.accuracy||1),uptime:covered/seconds,
    dps:damage/seconds,shockedBurn:shockedBurn/seconds,shock:shockHits/(times.length||1)}
}
