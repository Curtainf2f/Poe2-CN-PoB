import {armourAndAilments,brokenArmourBonus,exposureStats,hitRecovery,mitigatedPhysical} from './battle.ts'
import {clamp,enemy,equipped,factor,ids,mod,type Conditions,type Profile} from './battleRules.ts'
import {partsOf,skillValue} from './mechanics.ts'
import {ignites} from './ignite.ts'
import {hitResistance} from './monster.ts'
import type {Stream} from './skillRotation.ts'
import {dagger,type Effect} from './comboSteps.ts'

type Status=Effect|'触电'|'战旗'|'威吓'|'致盲'|'感电'|'流血'|'火焰'|'冰霜'|'闪电'|'中毒'|'魔力偷取'
type Application={owner:number,value:number,until:number,chance:number,dualViper?:boolean}
const epsilon=1e-8

// Effects live on the shared target, including between uses of different skills.
// A batch is simultaneous. Its own procs can affect the next batch only.
export function comboHits(p:Profile,c:Conditions,credit:(owner:number,damage:number,ignite?:boolean,ground?:boolean,onOil?:boolean,pack?:number)=>void,recoverMana?:(value:number)=>void){
  const target=enemy(p,c)
  const fire=ignites()
  let igniteSeconds=0
  function creditBurn(owner:number,damage:number,ground:boolean,onOil:boolean){
    credit(owner,damage,true,ground,onOil)
    spendBlood(damage)
  }
  const impales:{owner:number,count:number,stored:number,spectral:boolean}[]=[]
  // Maintain the same stable order as a descending sort, once on insertion
  // instead of filtering and sorting every status on every hit and DoT tick.
  const active=new Map<Status,Application[]>()
  // Only subsequent life loss can consume Corrupted Blood. Keep ownership
  // across skills and warm-up cycles. Shield depletion is not tracked here.
  const blood=new Map<number,number>()
  let storedBlood=0
  function spendBlood(loss:number){
    if(!storedBlood||loss<=0)return
    const share=Math.min(1,loss/storedBlood)
    for(const [owner,amount] of blood){
      credit(owner,amount*share)
      blood.set(owner,amount*(1-share))
    }
    storedBlood*=1-share
    if(!storedBlood)blood.clear()
  }
  let now=0,expires=Infinity
  function apply(owner:number,kind:Status,value:number,seconds:number,chance=1,dualViper=false){
    if(!(seconds>0&&chance>0))return
    const list=active.get(kind)??[]
    if(!list.length)active.set(kind,list)
    let i=list.length
    while(i&&list[i-1].value<value)i--
    list.splice(i,0,{owner,value,until:now+seconds,chance,dualViper})
    expires=Math.min(expires,now+seconds)
  }
  function strongest(kind:Status,tick?:number,two=false){
    const list=active.get(kind)
    if(!list)return 0
    let free=1,one=0,result=0
    for(const e of list){
      const expected=(free+one)*e.chance*e.value
      result+=expected
      if(tick){
        credit(e.owner,expected*tick)
        spendBlood(expected*tick)
      }
      if(two)one=one*(1-e.chance)+free*e.chance
      free*=1-e.chance
      if(free+one<epsilon)break
    }
    return result
  }
  const has=(kind:Status)=>active.has(kind)
  let buildup=0,activeSeconds=0
  const electrocuted=()=>c.electrocuted||has('触电')
  const amp=(profile:Profile)=>factor(mod(profile,'手填敌人承伤%')+(electrocuted()?mod(profile,'触电承伤%'):0)+strongest('感电')+(c.intimidate&&equipped(profile,ids.cry)?c.intimidateEffect/10:strongest('威吓'))+strongest('敌人承伤提高'))
  function advance(end:number,profile=p){
    while(now<end){
      const next=Math.min(end,expires)
      if(electrocuted())activeSeconds+=next-now
      const scale=amp(profile)*factor(-c.lessDamage)
      const tick=(next-now)*scale
      if(has('魔力偷取')&&!mod(profile,'仅魔力再生'))recoverMana?.(strongest('魔力偷取')*(next-now))
      igniteSeconds+=fire.tick(now,next,scale*factor(strongest('火焰')-target.resist.火焰),creditBurn)
      strongest('流血',tick*factor(-c.extraPhysical))
      const poisons=active.get('中毒')
      if(poisons)strongest('中毒',tick*factor(-target.resist.混沌),poisons.some(e=>e.dualViper))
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
    const extraPhysical=broken?brokenArmourBonus(profile):0
    const exposures=(['火焰','冰霜','闪电'] as const).flatMap(element=>{
      const amount=strongest(element)
      return amount?[{element,uptime:1,exposed:target.resist[element]-amount}]:[]
    })
    const charged=electrocuted()
    let noIgnite=1,hits=0,damage=0,secondary=0,miss=1,duration=0
    let deposited=0,extracted=0,inflicted=0,eligible=0
    const previous=fire.flammability(now)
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
        const stored=physical*0.3*factor(value('active_skill_impale_magnitude_+%_final'))*factor(mod(profile,'穿刺强度%'))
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
          credit(stack.owner,extra*count*factor(-c.lessDamage)*(taken+(stack.spectral?0:extraPhysical)))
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
      let dealt=0
      for(const [type,v] of h.byType)dealt+=v.dealt*(taken+(type==='物理'?extraPhysical:0))
      // Parry belongs to the primary target. Extra projectiles can hit other
      // units even when none connect with the primary.
      secondary+=dealt*(h.packHits-h.landed)
      dealt*=h.parryBonus
      damage+=dealt*h.landed
      if(h.corrupted)inflicted+=dealt*h.landed*h.corrupted
      else eligible+=dealt*h.landed
      if(stream.hit.attack)hits+=h.packHits
      const proc=(chance:number)=>h.attempts>0?1-(1-clamp(chance)*h.accuracy)**h.attempts:0
      if(recoverMana&&h.packHits){
        const phys=(h.byType.get('物理')?.dealt??0)*(taken+extraPhysical)*h.parryBonus
        const recovery=hitRecovery(profile,target.level,h.hand,phys,dealt)
        if(recovery.onHit)recoverMana(recovery.onHit*h.packHits)
        if(recovery.manaRate)apply(owner,'魔力偷取',recovery.manaRate,1,proc(1))
      }
      if(stream.hit.melee&&stream.hit.attack)miss*=1-proc(1)
      const ignite=fire.strike(now,owner,h,h.attempts,previous)
      if(h.igniteSeconds>0&&(h.igniteNormal||h.igniteCritical))noIgnite*=1-ignite
      const shock=proc(h.shock)
      apply(owner,'致盲',1,4,proc(h.blind))
      apply(owner,'感电',h.shockEffect,h.shockSeconds,shock)
      if(stream.oil){
        const {seconds,bonus,exposure}=stream.oil
        fire.oil(now,owner,seconds,mod(profile,'无持续伤害')?0:bonus)
        if(!c.disableAutoExposure)for(const [element,resist] of [['火焰',target.fire],['冰霜',target.cold],['闪电',target.lightning]] as const){
          const amount=target.resist[element]-(resist-exposure)
          if(amount>0)apply(owner,element,amount,seconds)
        }
      }
      if(h.bleed)apply(owner,'流血',h.bleed,h.bleedSeconds,proc(h.bleedChance))
      if(h.poison)apply(owner,'中毒',h.poison,h.poisonSeconds,proc(h.poisonChance),g.id===dagger.viper&&profile.hands.dual)
      if(!c.disableAutoExposure&&stream.g.supports.length){
        for(const {element,exposed,seconds} of exposureStats(stream.g,profile,target)){
          const chance=element==='火焰'?ignite:element==='闪电'?shock:clamp(h.freeze*h.landed)
          apply(owner,element,target.resist[element]-exposed,seconds,chance)
        }
      }
    }
    spendBlood(eligible)
    if(inflicted&&!target.shield){
      const added=Math.min(inflicted,Math.max(0,target.life/2-storedBlood))
      storedBlood+=added
      blood.set(owner,(blood.get(owner)??0)+added)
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
    credit(owner,damage,false,false,false,damage+secondary)
    return {hits,ignited:1-noIgnite,connected:1-miss,extracted,deposited}
  }
  return {advance,apply,strike,has,strongest,relay:fire.relay,get electrocutedSeconds(){return activeSeconds},get igniteSeconds(){return igniteSeconds},
    get damageUntil(){
      let end=Math.max(now,fire.damageUntil)
      for(const kind of ['流血','中毒'] as const)
        for(const effect of active.get(kind)??[])end=Math.max(end,effect.until)
      return end
    },
    get manaUntil(){return active.get('魔力偷取')?.[0]?.until??now}}
}
