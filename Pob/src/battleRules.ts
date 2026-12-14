import {at,combat,effectiveLevel,mechanics,qualityStat} from './mechanics.ts'
import {skills,socketed,type Link} from './gems.ts'
import {type character,round} from './character.ts'
import {monsterDefaults,monsterPower,resolveMonster} from './monster.ts'

export type Profile=ReturnType<typeof character>
export const ids={blood:'ChannelledBloodiedBladePlayer',earth:'EarthrendPlayer',charged:'ChargedSlashPlayer',
  sand:'ChannelledSandScourPlayer',cry:'IntimidatePlayer',banner:'WarBannerReservationPlayer'}
export const defaults={
  ...monsterDefaults,seconds:10,stance:0,hold:false,frenzy:false,parry:false,primed:false,
  blades:3,overlap:1,charged:0,projectiles:1,disks:1,contact:100,driver:1,skipCooldown:false,
  intimidate:false,banner:0,glory:0,kills:0,recent:false,flasks:false,fireInterval:0,extraMana:0
}
export type Conditions=typeof defaults
export const factor=(pct:number)=>Math.max(0,1+pct/100)
export const clamp=(v:number,lo=0,hi=1)=>Math.max(lo,Math.min(hi,v))
export const row=(p:Profile,key:string)=>p.rows.find(r=>r.name===key)?.value??0
export const mod=(p:Profile,key:string)=>p.skillStats.get(key)??0
export const duration=(p:Profile)=>factor(mod(p,'技能效果持续时间%'))
export function enemy(p:Profile,c:Conditions){
  return resolveMonster(p.loadout.level,c)
}

// Item recovery already includes quality and local recovery affixes. Model
// non-overlapping uses, continuous charge income and partial final effects.
export function supplies(p:Profile,c:Conditions){
  const rows=p.equipment.consumables.map(({slot,item})=>{
    const panel=item.flask!,charm=item.category==='咒符'
    const stats=item.mods.flatMap(m=>m.stats)
    const amount=(id:string)=>stats.reduce((a,v)=>a+(v.statId===id?v.value??0:0),0)
    const life=panel.life!=null,kind=life?'生命':'魔力'
    const recovery=(panel.life??panel.mana??0)*factor(mod(p,'药剂'+kind+'回复%'))
    const seconds=(panel.seconds??0)/(charm?1:Math.max(0.01,factor(mod(p,'药剂'+kind+'回复速度%'))))
    const onKill=amount('mod:击败敌人时有#%的几率获得一个能量球')/100
    const killCharge=monsterPower(c)*(charm?0.5:[0.5,1,2,2][c.grade])+onKill
    const gain=(amount('charges_per_second')+killCharge*c.kills/c.seconds)*(charm?1:factor(mod(p,'获得的药剂充能%')))
    const capacity=panel.capacity??0,cost=panel.cost??0,initial=panel.charges??capacity
    const resistance=charm?amount('fire_resistance'):0
    const trigger=charm&&resistance!==0&&stats.some(v=>v.raw.includes('受到击中火焰伤害时使用'))
    let uses=0,uptime=0,charges=initial,clock=0,next=trigger?c.fireInterval:0
    if(cost>0&&seconds>0&&capacity>=cost&&(charm?trigger&&c.fireInterval>0:c.flasks)){
      while(next<c.seconds&&uses<1000){
        charges=Math.min(capacity,charges+(next-clock)*gain)
        clock=next
        if(charges+1e-8<cost){
          if(!gain)break
          const wait=(cost-charges)/gain
          next+=charm?Math.ceil(wait/c.fireInterval)*c.fireInterval:wait
          continue
        }
        charges-=cost
        uses++
        uptime+=Math.min(seconds,c.seconds-next)
        next+=charm?Math.ceil(seconds/c.fireInterval)*c.fireInterval:seconds
      }
    }
    const remaining=Math.min(capacity,charges+(c.seconds-clock)*gain)
    return {slot,charm,life,recovery,seconds,gain,uses,uptime,remaining,initial,cost,onKill,trigger,resistance,
      available:cost?Math.floor(initial/cost):0,local:amount('recovery_increased'),
      perSecond:seconds?recovery/seconds:0,rate:seconds?recovery/seconds*uptime/c.seconds:0}
  })
  const manaOnKill=p.equipment.totals.mana_on_kill*c.kills/c.seconds
  const regen=row(p,'魔力上限')*combat.manaPercentPerMinute/6000*factor(mod(p,'魔力再生率%'))+c.extraMana+manaOnKill
  const mana=rows.reduce((s,r)=>s+(!r.life&&!r.charm?r.rate:0),0)
  const life=rows.reduce((s,r)=>s+(r.life?r.rate:0),0)
  return {rows,regen,mana,life,manaOnKill}
}

export function cooldownRecovery(g:Link,p:Profile){
  const support=socketed(g).reduce((total,s)=>total+
    at(mechanics[s.id].sets[0].stats['support_cooldown_reduction_cooldown_recovery_+%'],1),0)
  return Math.max(0.01,factor(mod(p,'冷却回复速度%')+qualityStat(g,'base_cooldown_speed_+%')+support))
}

export function usage(g:Link,p:Profile,c:Conditions,baseRate:number){
  const info=mechanics[g.id],level=effectiveLevel(g,p.skillStats)
  const mult=socketed(g).reduce((n,s)=>n*factor(s.cost),1)
  const cost=round(at(info.Mana,level)*mult)
  const upkeep=at(info.ManaPerMinute,level)/60*mult
  const cooldown=at(info.cooldown,level)/cooldownRecovery(g,p)
  const skip=g.id===ids.cry&&c.skipCooldown
  const cap=cooldown&&!skip?1/cooldown:Infinity
  const supply=supplies(p,c),mana=row(p,'魔力上限'),regen=supply.regen+supply.mana
  const pool=mana+c.seconds*regen
  const requested=Math.min(baseRate,cap)
  const demand=cost*requested+(requested?upkeep:0)
  const rate=demand?requested*clamp(pool/(demand*c.seconds)):requested
  const sustained=demand?requested*clamp(regen/demand):requested
  return {cost,upkeep,cooldown,skip,rate,requested,sustained,demand,regen,supply,
    manaLeft:clamp(pool-demand*c.seconds,0,mana),depletion:demand>regen?mana/(demand-regen):null}
}

export function flagStats(g:Link,p:Profile,c:Conditions,hitsPerSecond:number){
  const set=mechanics[g.id].extra.find(e=>e.id==='WarBannerPlayer')!.sets[0]
  const level=effectiveLevel(g,p.skillStats)
  const stat=(key:string)=>at(set.stats[key],level)
  const cost=stat('active_skill_requires_X_glory')
  const gain=hitsPerSecond*monsterPower(c)*stat('active_skill_generates_mp_%_glory_per_attack_hit')/100*
    (c.grade===3?factor(stat('glory_generated_from_unique_monsters_+%_final')):1)
  const seconds=stat('base_skill_effect_duration')/1000*duration(p)
  const first=c.glory>=cost?0:gain?(cost-c.glory)/gain:Infinity
  const interval=gain?Math.max(seconds,cost/gain):Infinity
  const uses=first<c.seconds?Math.ceil((c.seconds-first)/interval)||1:0
  const last=uses>1?first+(uses-1)*interval:first
  const active=uses?(uses-1)*seconds+Math.min(seconds,c.seconds-last):0
  return {gain,first,interval,seconds,uses,coverage:clamp(active/c.seconds),cost,
    damage:stat('base_skill_buff_attack_damage_+%_final_to_apply'),speed:stat('base_skill_buff_banner_attack_speed_+%_to_apply'),
    accuracy:stat('base_skill_buff_banner_accuracy_+%_to_apply')}
}

export function buffed(p:Profile,c:Conditions,aura?:ReturnType<typeof flagStats>){
  const skillStats=new Map(p.skillStats)
  const add=(key:string,n:number)=>skillStats.set(key,(skillStats.get(key)??0)+n)
  if(c.recent)add('伤害%',p.recentKillDamage)
  if(c.grade>=2){
    add('攻击伤害%',mod(p,'对稀有或传奇攻击伤害%'))
    add('击中伤害%',mod(p,'对稀有或传奇击中伤害%'))
    add('伤害总增%',mod(p,'对稀有或传奇伤害总增%'))
    add('异常几率%',mod(p,'对稀有或传奇异常几率%'))
  }
  if(c.grade===3){
    add('击中伤害%',mod(p,'对传奇击中伤害%'))
    add('暴击伤害加成%',mod(p,'对传奇暴击伤害加成%'))
  }
  if(aura){
    add('攻击伤害总增%',aura.damage)
    add('攻击速度%',aura.speed)
    add('命中值%',aura.accuracy)
  }
  return {...p,skillStats}
}

export function warcry(g:Link,p:Profile,c:Conditions){
  const level=effectiveLevel(g,p.skillStats),info=mechanics[g.id]
  const stat=(key:string)=>at(info.sets[0].stats[key],level)
  const time=skills.get(g.id)!.time/factor(mod(p,'技能速度%')+mod(p,'战吼速度%'))
  const use=usage(g,p,c,time>0?1/time:0)
  const power=Math.min(monsterPower(c)*c.targets*factor(mod(p,'战吼计算威力%')),stat('warcry_empowers_per_X_monster_power_mp_cap'))
  const empowered=power?Math.max(1,Math.floor(power/stat('warcry_empowers_per_X_monster_power'))):0
  const attacks=Math.min(c.driver,empowered*use.rate)
  const maxHits=Math.min(c.targets,stat('insulting_cry_max_triggered_shockwaves_per_action'))
  const seconds=stat('warcry_intimidate_for_ms')/1000*duration(p)
  return {time,use,power,empowered,attacks,maxHits,seconds,coverage:clamp(use.rate*seconds),
    charges:use.skip&&use.cooldown?Math.max(0,use.rate-1/use.cooldown):0}
}
