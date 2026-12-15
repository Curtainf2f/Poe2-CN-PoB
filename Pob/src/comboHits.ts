import {armourAndAilments,exposureStats,mitigatedPhysical} from './battle.ts'
import {clamp,enemy,equipped,factor,ids,mod,type Conditions,type Profile} from './battleRules.ts'
import {combat,partsOf,skillValue} from './mechanics.ts'
import {hitResistance} from './monster.ts'
import type {Stream} from './skillRotation.ts'
import {dagger,type Effect} from './comboSteps.ts'

type Status=Effect|'触电'|'战旗'|'威吓'|'致盲'|'感电'|'流血'|'易燃'|'点燃'|'火焰'|'冰霜'|'闪电'|'中毒'
type Application={owner:number,value:number,until:number,chance:number}
const epsilon=1e-8

// Effects live on the shared target, including between uses of different skills.
// A batch is simultaneous. Its own procs can affect the next batch only.
export function comboHits(p:Profile,c:Conditions,credit:(owner:number,damage:number)=>void){
  const target=enemy(p,c)
  const impales:{owner:number,count:number,stored:number,spectral:boolean}[]=[]
  // Maintain the same stable order as a descending sort, once on insertion
  // instead of filtering and sorting every status on every hit and DoT tick.
  const active=new Map<Status,Application[]>()
  let now=0,expires=Infinity
  function apply(owner:number,kind:Status,value:number,seconds:number,chance=1){
    if(!(seconds>0&&chance>0))return
    const list=active.get(kind)??[]
    if(!list.length)active.set(kind,list)
    let i=list.length
    if(kind!=='易燃')while(i&&list[i-1].value<value)i--
    list.splice(i,0,{owner,value,until:now+seconds,chance})
    expires=Math.min(expires,now+seconds)
  }
  function strongest(kind:Status,tick?:number,two=false){
    const list=active.get(kind)
    if(!list)return 0
    let free=1,one=0,result=0
    for(const e of list){
      const expected=(free+one)*e.chance*e.value
      result+=expected
      if(tick)credit(e.owner,expected*tick)
      if(two)one=one*(1-e.chance)+free*e.chance
      free*=1-e.chance
      if(free+one<epsilon)break
    }
    return result
  }
  const has=(kind:Status)=>active.has(kind)
  let buildup=0,activeSeconds=0
  const electrocuted=()=>c.electrocuted||has('触电')
  const amp=(profile:Profile)=>factor((electrocuted()?mod(profile,'触电承伤%'):0)+strongest('感电')+(c.intimidate&&equipped(profile,ids.cry)?10:strongest('威吓'))+strongest('敌人承伤提高'))
  function advance(end:number,profile=p){
    while(now<end){
      const next=Math.min(end,expires)
      if(electrocuted())activeSeconds+=next-now
      const tick=(next-now)*amp(profile)*factor(-c.lessDamage)
      strongest('点燃',tick)
      strongest('流血',tick*factor(-c.extraPhysical))
      if(has('中毒'))strongest('中毒',tick*factor(-target.resist.混沌),profile.hands.dual)
      now=next
      if(expires<=now+epsilon){
        expires=Infinity
        for(const [kind,list] of active){
          let kept=0
          for(const effect of list)if(effect.until>now+epsilon){
            list[kept++]=effect
            expires=Math.min(expires,effect.until)
          }
          if(!kept)active.delete(kind)
          else list.length=kept
        }
      }
    }
  }

  function strike(owner:number,streams:Stream[],profile:Profile){
    const blind=mod(profile,'免疫致盲')?0:mod(profile,'手动致盲')?1:strongest('致盲')
    const taken=amp(profile),broken=c.broken||has('护甲完全粉碎')
    const foe=broken?{...target,armour:0}:target
    const exposures=(['火焰','冰霜','闪电'] as const).flatMap(element=>{
      const amount=strongest(element)
      return amount?[{element,uptime:1,exposed:target.resist[element]-amount}]:[]
    })
    const charged=electrocuted()
    let hits=0,damage=0,miss=1,duration=0
    let deposited=0,extracted=0
    const previous=active.get('易燃')?.reduce((n,s)=>n+s.value,0)??0
    for(const stream of streams){
      const h=armourAndAilments(stream,profile,c,foe,blind,exposures,Number(charged))
      const {g,hit,hand,index}=stream
      const set=partsOf(g.id)[index].set
      const value=(key:string)=>skillValue(g,set,hit.level,key)
      const physical=h.byType.get('物理')?.raw??0
      if(g.id===dagger.knives){
        // A spectral projectile stores its would-be hit without dealing it,
        // rolling accuracy, triggering ailments or generating glory.
        const spectral=set.flags.includes('impales_are_spectral')
        const count=(spectral?stream.attempts:h.landed)*value('inflict_impale_X_times_on_hit')
        const stored=physical*0.3*factor(value('active_skill_impale_magnitude_+%_final'))
        if(count>0&&stored>0){
          impales.push({owner,count,stored,spectral})
          deposited+=count
        }
        if(spectral)continue
      }else if(hit.attack&&impales.length&&!value('inflict_impale_X_times_on_hit')){
        // Spend one stack per landed hit on the focus target. Credit only
        // the extracted damage to the original knife step.
        let remaining=h.landed
        while(remaining>epsilon&&impales.length){
          const stack=impales[0],count=Math.min(remaining,stack.count)
          const extra=stack.spectral?stack.stored*1.6*factor(-hitResistance(target.resist.混沌,hand.penetration.混沌)):
            mitigatedPhysical(physical+stack.stored,foe.armour,c.extraPhysical)-mitigatedPhysical(physical,foe.armour,c.extraPhysical)
          credit(stack.owner,extra*count*factor(-c.lessDamage)*(taken+(broken&&!stack.spectral?0.25:0)))
          extracted+=count
          remaining-=count
          stack.count-=count
          if(stack.count<epsilon)impales.shift()
        }
      }
      if(!charged&&h.electrocute&&buildup<1){
        buildup+=Math.min(1,h.electrocute)*h.landed
        if(buildup>=1)duration=h.electrocuteSeconds
      }
      for(const [type,v] of h.byType){
        damage+=v.dealt*(taken+(broken&&type==='物理'?0.25:0))*h.landed*h.parryBonus
      }
      if(stream.hit.attack)hits+=h.packHits
      const proc=(chance:number)=>h.attempts>0?1-(1-clamp(chance)*h.accuracy)**h.attempts:0
      if(stream.hit.melee&&stream.hit.attack)miss*=1-proc(1)
      const ignite=h.flammable?proc(previous+h.flammable):0
      const shock=proc(h.shock)
      apply(owner,'致盲',1,4,proc(h.blind))
      apply(owner,'感电',h.shockEffect,h.shockSeconds,shock)
      if(h.flammable)apply(owner,'易燃',h.flammable*h.landed,combat.flammableSeconds)
      if(h.ignite)apply(owner,'点燃',h.ignite,h.igniteSeconds,ignite)
      if(h.bleed)apply(owner,'流血',h.bleed,h.bleedSeconds,proc(1))
      if(g.id===dagger.viper){
        const poison=(physical+(h.byType.get('混沌')?.raw??0))*0.2*factor(value('active_skill_poison_effect_+%_final'))*
          factor(mod(profile,'异常状态强度%')+mod(profile,'伤害型异常强度%'))
        apply(owner,'中毒',poison,4*factor(mod(profile,'异常状态持续时间%')+mod(profile,'伤害型异常持续时间%')),proc(1))
      }
      if(!c.disableAutoExposure&&stream.g.supports.length){
        for(const {element,exposed,seconds} of exposureStats(stream.g,profile,target)){
          const chance=element==='火焰'?ignite:element==='闪电'?shock:clamp(h.freeze*h.landed)
          apply(owner,element,target.resist[element]-exposed,seconds,chance)
        }
      }
    }
    if(deposited){
      impales.sort((a,b)=>b.stored-a.stored)
      let free=20
      for(const s of impales){s.count=Math.min(free,s.count);free-=s.count}
      while(impales.length&&!impales.at(-1)!.count)impales.pop()
    }
    if(duration){
      apply(owner,'触电',1,duration)
      buildup=0
    }
    credit(owner,damage)
    return {hits,connected:1-miss,extracted,deposited}
  }
  return {advance,apply,strike,has,strongest,get electrocutedSeconds(){return activeSeconds}}
}
