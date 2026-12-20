import {armourAndAilments,brokenArmourBonus,exposureStats,hitRecovery,mitigatedPhysical} from './battle.ts'
import {clamp,enemy,equipped,factor,ids,mod,type Conditions,type Profile} from './battleRules.ts'
import {partsOf,skillValue} from './mechanics.ts'
import {ignites} from './ignite.ts'
import {hitResistance} from './monster.ts'
import {engageParries,killIntimidation,parryDuration,parryMore,type Stream} from './skillRotation.ts'
import {buffExpiryRate} from './passiveMechanics.ts'
import {dagger,type Effect} from './comboSteps.ts'

type Status=Effect|'触电'|'战旗'|'威吓'|'致盲'|'自身致盲'|'感电'|'流血'|'火焰'|'冰霜'|'闪电'|'中毒'|'魔力偷取'
type Application={owner:number,value:number,until:number,chance:number,dualViper?:boolean}
export const personalBuff=(kind:Status)=>kind==='伤害总增'||kind==='攻击速度提高'
const epsilon=1e-8

// Effects live on the shared target, including between uses of different skills.
// A batch is simultaneous. Its own procs can affect the next batch only.
export function comboHits(p:Profile,c:Conditions,credit:(owner:number,damage:number,ignite?:boolean,ground?:boolean,onOil?:boolean,pack?:number)=>void,recoverMana?:(value:number)=>void){
  const target=enemy(p,c)
  const fire=ignites()
  let igniteSeconds=0
  function creditBurn(owner:number,damage:number,ground:boolean,onOil:boolean){
    credit(owner,damage,true,ground,onOil)
    if(!fever)spendBlood(damage)
  }
  const impales:{owner:number,count:number,stored:number,spectral:boolean}[]=[]
  // Maintain the same stable order as a descending sort, once on insertion
  // instead of filtering and sorting every status on every hit and DoT tick.
  const active=new Map<Status,Application[]>()
  // Only subsequent life loss can consume Corrupted Blood. Keep ownership
  // across skills and warm-up cycles. Shield depletion is not tracked here.
  const blood=new Map<number,number>()
  let storedBlood=0,feverBank=0,fever=false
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
  let now=0,expires=Infinity,removedArmour=0,armourUntil=0
  let expiryRate=buffExpiryRate(p.skillStats)
  let parry:{until:number,chance:number,more:number}|undefined
  // A checked condition supplies the opening state. Once an actual debuff
  // replaces it, consuming or expiring that debuff cannot restore the checkbox.
  let manualParry=c.parry
  const currentParry=()=>parry&&parry.until>now+epsilon?parry:undefined
  function apply(owner:number,kind:Status,value:number,seconds:number,chance=1,dualViper=false){
    if(!(seconds>0&&chance>0))return
    if(personalBuff(kind))seconds/=expiryRate
    const list=active.get(kind)??[]
    if(!list.length)active.set(kind,list)
    let i=list.length
    while(i&&list[i-1].value<value)i--
    list.splice(i,0,{owner,value,until:now+seconds,chance,dualViper})
    expires=Math.min(expires,now+seconds)
  }
  function strongest(kind:Status,tick?:number,slots=1){
    const list=active.get(kind)
    if(!list)return 0
    const probabilities:number[]=Array.from({length:slots},(_,i)=>i===0?1:0)
    let result=0
    for(const e of list){
      const expected=probabilities.reduce((sum,n)=>sum+n,0)*e.chance*e.value
      result+=expected
      if(tick){
        credit(e.owner,expected*tick)
        if(!fever)spendBlood(expected*tick)
      }
      for(let i=slots-1;i>=0;i--)probabilities[i]=probabilities[i]*(1-e.chance)+(i?probabilities[i-1]*e.chance:0)
      if(probabilities.every(n=>n<epsilon))break
    }
    return result
  }
  const has=(kind:Status)=>active.has(kind)
  let buildup=0,activeSeconds=0
  const electrocuted=()=>c.electrocuted||has('触电')
  function amp(profile:Profile){
    const fixed=c.intimidate&&equipped(profile,ids.cry)?c.intimidateEffect/10:0
    const intimidation=Math.max(fixed,strongest('威吓'),10*killIntimidation(profile,c),Math.min(10,mod(profile,'条件威吓%')))
    return factor(mod(profile,'手填敌人承伤%')+(electrocuted()?mod(profile,'触电承伤%'):0)+
      strongest('感电')+intimidation*factor(mod(profile,'威吓效果%'))+strongest('敌人承伤提高'))
  }
  function advance(end:number,profile=p,cover?:(index:number,from:number,to:number)=>void){
    // Only the remaining duration of buffs on the player follows the active
    // set. A banner is a placed object, and enemy debuffs have their own clock.
    if(has('伤害总增')||has('攻击速度提高')){
      const rate=buffExpiryRate(profile.skillStats)
      for(const [kind,list] of active)if(personalBuff(kind)){
        for(const e of list){
          if(rate!==expiryRate)e.until=now+(e.until-now)*expiryRate/rate
          expires=Math.min(expires,e.until)
          cover?.(e.owner,now,Math.min(end,e.until))
        }
      }
      expiryRate=rate
    }
    fever=!!mod(profile,'血热每秒腐化之血%')
    if(fever&&!target.shield)feverBank=Math.min(Math.max(0,target.life/2-storedBlood),
      feverBank+(end-now)*target.life*mod(profile,'血热每秒腐化之血%')/100)
    while(now<end){
      const next=Math.min(end,expires)
      if(electrocuted())activeSeconds+=next-now
      const scale=amp(profile)*factor(-c.lessDamage)
      const tick=(next-now)*scale
      if(has('魔力偷取')&&!mod(profile,'仅魔力再生'))recoverMana?.(strongest('魔力偷取')*(next-now))
      igniteSeconds+=fire.tick(now,next,scale*factor(strongest('火焰')-target.resist.火焰),creditBurn)
      strongest('流血',tick*factor(-c.extraPhysical))
      const poisons=active.get('中毒')
      if(poisons)strongest('中毒',tick*factor(-target.resist.混沌),
        ((poisons.some(e=>e.dualViper)?2:1)+mod(profile,'中毒上限'))*(mod(profile,'中毒上限翻倍')?2:1))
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
    const reflected=mod(profile,'自身免疫致盲%')?0:strongest('自身致盲')
    const taken=amp(profile)
    if(now>=armourUntil)removedArmour=0
    const broken=c.broken||has('护甲完全粉碎')||removedArmour>0&&removedArmour>=target.armour
    const foe=broken?{...target,armour:Math.min(0,target.armour-removedArmour)}:removedArmour?{...target,armour:target.armour-removedArmour}:target
    const extraPhysical=broken?brokenArmourBonus(profile):0
    const exposures=(['火焰','冰霜','闪电'] as const).flatMap(element=>{
      const amount=strongest(element)
      return amount?[{element,uptime:1,exposed:target.resist[element]-amount}]:[]
    })
    const charged=electrocuted()
    let noIgnite=1,hits=0,damage=0,secondary=0,miss=1,duration=0
    let landed=0,breakAmount=0
    let deposited=0,extracted=0,inflicted=0,eligible=0
    const previous=fire.flammability(now)
    // Snapshot the applying set's debuff. Do not grant it to the applying
    // hit, secondary targets, or a manually parried attack a second time.
    const activeParry=currentParry()
    let engageMiss=1,consume=false
    for(const stream of streams){
      // Cached actions may have been prepared before a swap or expiration.
      // Use the source's chance and magnitude at impact, including on refresh.
      const affected=stream.hit.attack&&(activeParry||stream.parried&&!manualParry)?
        {...stream,parried:false,parryEffect:activeParry}:stream
      const h=armourAndAilments(affected,profile,c,foe,blind,exposures,Number(charged),reflected)
      const {g,hit,hand,index}=stream
      const set=partsOf(g.id)[index].set
      if(g.id==='EngagePlayer'&&index===0&&engageParries(profile))
        engageMiss*=(1-h.accuracy)**h.attempts
      if(activeParry&&h.attempts>0&&!mod(profile,'保留被招架')&&
        (set.stats.consume_parry_debuff_on_hit_to_gain_X_frenzy_charges||g.supports.includes('SupportFrenziedRipostePlayer')))consume=true
      const value=(key:string)=>skillValue(g,set,hit.level,key,profile.skillStats)
      const physical=h.byType.get('物理')?.raw??0
      if(g.id===dagger.knives){
        // A spectral projectile stores its would-be hit without dealing it,
        // rolling accuracy, triggering ailments or generating glory.
        const spectral=set.flags.includes('impales_are_spectral')||!!mod(profile,'灵体穿刺')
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
        let remaining=h.landed*factor(mod(profile,'额外拔除穿刺%'))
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
      const impale=hit.attack&&g.id!==dagger.knives&&mod(profile,'穿刺几率%')
      if(impale&&physical>0&&h.landed){
        const count=h.landed*clamp(impale/100)
        impales.push({owner,count,stored:physical*0.3*factor(mod(profile,'穿刺强度%')),spectral:!!mod(profile,'灵体穿刺')})
        deposited+=count
      }
      if(!charged&&h.electrocute&&buildup<1){
        buildup+=Math.min(1,h.electrocute)*h.landed
        if(buildup>=1)duration=h.electrocuteSeconds
      }
      let dealt=0
      for(const [type,v] of h.byType)dealt+=v.dealt*(taken+(type==='物理'||mod(profile,'破甲提高全承伤')||type==='火焰'&&mod(profile,'破甲提高火焰承伤')?extraPhysical:0))
      // Parry belongs to the primary target. Extra projectiles can hit other
      // units even when none connect with the primary.
      secondary+=dealt*(h.packHits-h.landed)
      dealt*=h.parryBonus
      damage+=dealt*h.landed
      landed+=h.landed
      breakAmount+=(dealt*mod(profile,'击中破甲比例%')/100+(hit.attack&&!hit.triggered?mod(profile,'强化击中破甲'):0))*h.landed*factor(mod(profile,'破甲量%')+hand.crit*mod(profile,'暴击破甲量%')/100)
      if(h.corrupted)inflicted+=dealt*h.landed*h.corrupted
      else eligible+=dealt*h.landed
      if(stream.hit.attack)hits+=h.packHits
      const proc=(chance:number)=>h.attempts>0?1-(1-clamp(chance)*h.accuracy)**h.attempts:0
      if(recoverMana&&h.packHits){
        const phys=(h.byType.get('物理')?.dealt??0)*(taken+extraPhysical)*h.parryBonus
        const recovery=hitRecovery(profile,target.level,h.hand,phys,dealt,h.vampiric,0,
          (h.byType.get('混沌')?.dealt??0)*(taken+(mod(profile,'破甲提高全承伤')?extraPhysical:0))*h.parryBonus)
        if(recovery.onHit)recoverMana(recovery.onHit*h.packHits)
        if(recovery.manaRate)apply(owner,'魔力偷取',recovery.manaRate,recovery.manaSeconds,proc(1))
      }
      if(stream.hit.melee&&stream.hit.attack)miss*=1-proc(1)
      const conversion=h.chaosBurn?factor(-foe.resist.混沌)/Math.max(0.01,factor(strongest('火焰')-foe.resist.火焰)):1
      const ignite=fire.strike(now,owner,conversion===1?h:{...h,igniteNormal:h.igniteNormal*conversion,igniteCritical:h.igniteCritical*conversion},h.attempts,previous)
      if(h.igniteSeconds>0&&(h.igniteNormal||h.igniteCritical))noIgnite*=1-ignite
      const shock=proc(h.shock)
      apply(owner,'致盲',1,4,proc(h.blind))
      if(h.blind&&mod(profile,'击中致盲反射')&&!mod(profile,'免疫致盲')&&!mod(profile,'自身免疫致盲%'))apply(owner,'自身致盲',1,4,proc(h.blind))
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
    if(consume)parry=undefined
    if(engageMiss<1){
      manualParry=false
      parry={until:now+parryDuration(profile),chance:1-engageMiss,more:parryMore(profile)}
    }
    if(feverBank){
      const added=Math.min(feverBank,Math.max(0,target.life/2-storedBlood))
      storedBlood+=added
      blood.set(owner,(blood.get(owner)??0)+added)
      feverBank=0
    }
    spendBlood(eligible)
    if(inflicted&&!target.shield){
      const added=Math.min(inflicted,Math.max(0,target.life/2-storedBlood))
      storedBlood+=added
      blood.set(owner,(blood.get(owner)??0)+added)
    }
    if(deposited){
      impales.sort((a,b)=>b.stored-a.stored)
      let free=20+mod(profile,'穿刺上限')
      for(const s of impales){s.count=Math.min(free,s.count);free-=s.count}
      while(impales.length&&!impales.at(-1)!.count)impales.pop()
    }
    if(duration){
      apply(owner,'触电',1,duration)
      buildup=0
    }
    credit(owner,damage,false,false,false,damage+secondary)
    if(breakAmount>0&&target.armour){
      removedArmour=Math.min(target.armour*(mod(profile,'允许负护甲')?2:1),removedArmour+breakAmount)
      armourUntil=now+12*factor(mod(profile,'破甲持续时间%'))
    }
    return {landed,hits,ignited:1-noIgnite,connected:1-miss,extracted,deposited}
  }
  return {advance,apply,strike,has,strongest,relay:fire.relay,get electrocutedSeconds(){return activeSeconds},get igniteSeconds(){return igniteSeconds},
    get parried(){return manualParry||!!currentParry()},
    get damageUntil(){
      let end=Math.max(now,fire.damageUntil)
      for(const kind of ['流血','中毒'] as const)
        for(const effect of active.get(kind)??[])end=Math.max(end,effect.until)
      return end
    },
    get manaUntil(){return active.get('魔力偷取')?.[0]?.until??now}}
}
