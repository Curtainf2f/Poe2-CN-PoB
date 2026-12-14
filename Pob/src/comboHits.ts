import {armourAndAilments,exposureStats} from './battle.ts'
import {clamp,enemy,factor,type Conditions,type Profile} from './battleRules.ts'
import {combat} from './mechanics.ts'
import type {Stream} from './skillRotation.ts'
import type {Effect} from './comboSteps.ts'

type Status=Effect|'战旗'|'威吓'|'致盲'|'感电'|'流血'|'易燃'|'点燃'|'火焰'|'冰霜'|'闪电'
type Application={owner:number,kind:Status,value:number,until:number,chance:number}
const epsilon=1e-8

// Effects live on the shared target, including between uses of different skills.
// A batch is simultaneous. Its own procs can affect the next batch only.
export function comboHits(p:Profile,c:Conditions,credit:(owner:number,damage:number)=>void){
  const target=enemy(p,c)
  let active:Application[]=[],now=0
  function apply(owner:number,kind:Status,value:number,seconds:number,chance=1){
    if(seconds>0&&chance>0)active.push({owner,kind,value,until:now+seconds,chance})
  }
  function strongest(kind:Status,tick?:number){
    let free=1,result=0
    for(const e of active.filter(a=>a.kind===kind).sort((a,b)=>b.value-a.value)){
      const expected=free*e.chance*e.value
      result+=expected
      if(tick)credit(e.owner,expected*tick)
      free*=1-e.chance
      if(free<epsilon)break
    }
    return result
  }
  const has=(kind:Status)=>active.some(e=>e.kind===kind)
  const amp=()=>factor(strongest('感电')+strongest('威吓')+strongest('敌人承伤提高'))
  function advance(end:number){
    while(now<end){
      let next=end
      for(const a of active)next=Math.min(a.until,next)
      const tick=(next-now)*amp()*factor(-c.lessDamage)
      strongest('点燃',tick)
      strongest('流血',tick*factor(-c.extraPhysical))
      now=next
      active=active.filter(e=>e.until>now+epsilon)
    }
  }

  function strike(owner:number,streams:Stream[],profile:Profile){
    const blind=strongest('致盲'),taken=amp(),broken=c.broken||has('护甲完全粉碎')
    const foe=broken?{...target,armour:0}:target
    const exposures=(['火焰','冰霜','闪电'] as const).flatMap(element=>{
      const amount=strongest(element)
      return amount?[{element,uptime:1,exposed:target.resist[element]-amount}]:[]
    })
    let hits=0,damage=0,miss=1
    const previous=active.reduce((n,s)=>n+(s.kind==='易燃'?s.value:0),0)
    for(const stream of streams){
      const h=armourAndAilments(stream,profile,c,foe,blind,exposures)
      for(const [type,v] of h.byType){
        damage+=v.dealt*(taken+(broken&&type==='物理'?0.25:0))*h.landed*h.parryBonus
      }
      if(stream.hit.attack)hits+=h.packHits
      const proc=(chance:number)=>h.attempts>0?1-(1-clamp(chance)*h.accuracy)**h.attempts:0
      if(stream.hit.melee&&stream.hit.attack)miss*=1-proc(1)
      const ignite=h.flammable?proc(previous+h.flammable):0
      const shock=proc(h.shock)
      apply(owner,'致盲',1,4,proc(h.blind))
      apply(owner,'感电',h.shockEffect,combat.shockSeconds,shock)
      if(h.flammable)apply(owner,'易燃',h.flammable*h.landed,combat.flammableSeconds)
      if(h.ignite)apply(owner,'点燃',h.ignite,h.igniteSeconds,ignite)
      if(h.bleed)apply(owner,'流血',h.bleed,combat.bleedSeconds,proc(1))
      if(!c.disableAutoExposure&&stream.g.supports.length){
        for(const {element,exposed,seconds} of exposureStats(stream.g,profile,target)){
          const chance=element==='火焰'?ignite:element==='闪电'?shock:clamp(h.freeze*h.landed)
          apply(owner,element,target.resist[element]-exposed,seconds,chance)
        }
      }
    }
    credit(owner,damage)
    return {hits,connected:1-miss}
  }
  return {advance,apply,strike,has,strongest}
}
