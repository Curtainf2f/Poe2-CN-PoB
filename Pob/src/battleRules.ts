import {applyReservationSupports,groupReservation} from './mechanics.ts'
import {at,combat,effectiveLevel,mechanics,qualityStat,skillValue} from './mechanics.ts'
import {conditionalBonuses,hasSceneScaling} from './passiveExpansion.ts'
import {presenceRadius} from './passiveMechanics.ts'
import {canReserve,enabledIn,skillRequirements,skills,socketed,spiritBudget,type Link} from './gems.ts'
import {type character,deflectionBase,lifeRecovery,movementFromPenalties,round,rowValue} from './character.ts'
import {blindImmune,normalizePassiveOptions,passiveCounters,passiveDefaults,passiveValue} from './passiveConditions.ts'
import {passiveAdjustment,validAdjustment,type PassiveAdjustment} from './passives.ts'
import {penaltyMultiplier} from './passiveMechanics.ts'
import {bossSettings,mappingSettings,monsterDefaults,monsterPower,resolveMonster,type Scene} from './monster.ts'

type BaseProfile=ReturnType<typeof character>
export type Profile=BaseProfile&{passiveState?:{base:BaseProfile,c:Conditions}}
export const viperStrike='ViperStrikePlayer'
export const windDancerId='WindDancerPlayer'
const windStats=mechanics[windDancerId].sets[0]
export const windDancerMax=at(windStats.stats.wind_dancer_maximum_number_of_stages,1)
export const ids={blood:'ChannelledBloodiedBladePlayer',earth:'EarthrendPlayer',charged:'ChargedSlashPlayer',
  sand:'ChannelledSandScourPlayer',cry:'IntimidatePlayer',banner:'WarBannerReservationPlayer',
  dash:'RendingDashPlayer',berserk:'BerserkPlayer'}
const baseConditions={
  ...monsterDefaults,scene:'boss' as Scene,grade:3,seconds:10,rounds:1,swapSeconds:0,stance:0,hold:false,frenzy:false,parry:false,primed:false,
  blades:3,overlap:1,charged:0,projectiles:1,disks:1,contact:100,driver:1,skipCooldown:false,
  simple:true,bannerEffect:100,intimidateEffect:100,berserkEffect:100,offeringEffect:100,rageEnabled:false,dynamicRage:false,rage:30,berserk:false,empowered:0,dashInterval:0,
  includeMinions:true,painOffering:false,danseMacabre:false,
  hindered:false,maimed:false,skillMovePenalty:0,windDancerStages:windDancerMax,
  eviscerateNormal:0,eviscerateMagic:0,eviscerateRare:0,ancestorHits:2,
  intimidate:false,banner:0,glory:0,kills:0,manaLimited:false,flasks:false,fireInterval:0,coldInterval:0,lightningInterval:0,freezeInterval:0,bleedInterval:0,extraMana:0,
  critIncomingBonus:100,
  ...passiveDefaults
}
// Keep per-skill assumptions flat so snapshots and CLI overrides use the same keys.
type SkillOption=`${'hits'|'more'|'area'|'speed'|'taken'|'effect'|'enabled'}:${string}`
export type Conditions=typeof baseConditions & Partial<Record<SkillOption|PassiveAdjustment,number>>
export const defaults:Conditions=baseConditions
export const mappingDefaults:Conditions={...defaults,...mappingSettings({}),scene:'mapping',rounds:10}
export const sceneDefaults=(scene:Scene)=>scene==='mapping'?mappingDefaults:defaults
export const effectScale=(c:Conditions,id:string)=>c[`enabled:${id}`]===0?0:(c[`effect:${id}`]??100)/100
export function isSkillOption(key:string,v:unknown):key is SkillOption{
  const [kind,id,...rest]=key.split(':')
  return !rest.length&&skills.has(id)&&!Object.values(ids).includes(id)&&typeof v==='number'&&Number.isFinite(v)&&
    (kind==='hits'?v>=0.1&&v<=100:kind==='enabled'?v===0||v===1:kind==='effect'?Number.isInteger(v)&&v>=0&&v<=100:
      ['more','area','speed','taken'].includes(kind)&&Number.isInteger(v)&&v>=-99&&v<=500)
}
export const conditionRanges:Record<string,number[]>={
  windDancerStages:[0,windDancerMax],
  eviscerateNormal:[0,100],eviscerateMagic:[0,100],eviscerateRare:[0,100],ancestorHits:[0,2],
  critIncomingBonus:[0,1000],
  ...Object.fromEntries(passiveCounters.map(k=>[k,[0,k.endsWith('BaseLife')||k==='blockedAmount'||k==='corpseLife'?1e9:1000]])),
  bannerEffect:[0,100],intimidateEffect:[0,100],berserkEffect:[0,100],offeringEffect:[0,100],
  rounds:[1,300],seconds:[1,300],swapSeconds:[0,10],kills:[0,10000],stance:[0,3],blades:[1,10],charged:[0,10],overlap:[1,100],
  projectiles:[0,100],disks:[0,3],contact:[0,100],driver:[0,1000],banner:[0,2],glory:[0,100],
  fireInterval:[0,300],coldInterval:[0,300],lightningInterval:[0,300],freezeInterval:[0,300],bleedInterval:[0,300],
  extraMana:[0,10000],rage:[0,100],empowered:[0,100],dashInterval:[0,300],skillMovePenalty:[0,100]
}
export function normalizeNumber(key:string,value:number){
  const [min,max]=conditionRanges[key]
  const decimal=key.endsWith('Interval')||['driver','extraMana','swapSeconds'].includes(key)
  return clamp(decimal?value:Math.round(value),min,max)
}
export function readConditions(source:unknown,monster:unknown=source,scene:Scene='boss'):Conditions{
  const next={...sceneDefaults(scene)}
  if(source&&typeof source==='object'){
    for(const [key,value] of Object.entries(source)){
      if(isSkillOption(key,value)||validAdjustment(key,value))next[key]=Number(value)
      else if(Object.hasOwn(defaults,key)&&typeof value===typeof defaults[key as keyof Conditions]&&
        (typeof value==='boolean'||Number.isFinite(value))){
        const normalized=typeof value==='number'&&conditionRanges[key]?normalizeNumber(key,value):value
        Object.assign(next,{[key]:normalized})
      }
    }
  }
  if(next.banner===1)next.simple=false
  return normalizePassiveOptions({...next,...(scene==='mapping'?mappingSettings(monster):bossSettings(monster))})
}
export const factor=(pct:number)=>Math.max(0,1+pct/100)
export const clamp=(v:number,lo=0,hi=1)=>Math.max(lo,Math.min(hi,v))
export const row=(p:Profile,key:string)=>p.rows.find(r=>r.name===key)?.value??0
export const mod=(p:Profile,key:string)=>p.skillStats.get(key)??0
export const equipped=(p:Profile,id:string)=>p.loadout.groups.find(g=>enabledIn(g,p.loadout.mode)&&g.id===id&&
  !(mod(p,'无法使用战吼')&&skills.get(id)?.types.includes('Warcry')))
export function windDancerBuff(g:Link,stats:Map<string,number>,stages:number){
  const level=effectiveLevel(g,stats)
  const value=(key:string)=>skillValue(g,windStats,level,'wind_dancer_'+key,stats)
  const count=clamp(Math.round(stages),0,value('maximum_number_of_stages'))
  return {stages:count,more:count*value('evasion_rating_+%_final_per_stage'),seconds:value('stages_gained_every_x_ms')/1000}
}
export function skillProfile(g:Link,p:Profile,c=p.passiveState?.c){
  const base=g.weaponSet&&g.weaponSet!==p.loadout.mode?p.alternate(g.weaponSet):p
  return c?withPassives(base,c):base
}
// Tooltips show the gem's base requirement even on a character with reduced
// requirements. Keep the viewed weapon set distinct from the bound casting set.
export function gemRequirements(g:Link,p:Profile){
  const skill=skills.get(g.id)!,cast=skillProfile(g,p)
  const base=skillRequirements(skill,g.level)
  const sets=p.sets.map(mode=>{
    const profile=p.alternate(mode)
    const attributes=skillRequirements(skill,g.level,profile.skillStats).map(({name,value})=>{
      const current=row(profile,name)
      return {name,value,current,missing:Math.max(0,value-current)}
    })
    return {mode,effectiveLevel:effectiveLevel(g,profile.skillStats),attributes}
  })
  return {level:skill.req[g.level-1]||1,base,cast:cast.loadout.mode,sets}
}
export const rageCap=(p:Profile)=>Math.max(0,Math.floor((30+mod(p,'怒火上限')+mod(p,'怒火额外上限%'))*factor(mod(p,'怒火上限总增%'))))
const rageStacks=(c:Conditions,cap:number)=>c.rageEnabled?clamp(c.dynamicRage?c.rage:Math.round(c.rage),0,cap):0
export const lifeDelaySeconds=4
// Restraint counts actual Rage, independently of modifiers to its effects.
const delayedLife=(stacks:number,perRage:number)=>Math.min(50,stacks*perRage)
// Combat, travel and survival must use the same conditional values. The original
// character stays available for the unbuffed in-game single-hit comparison.
export function withPassives(p:Profile,c:Conditions):Profile{
  if(p.passiveState?.c===c)return p
  const perRage=mod(p,'每点怒火延后生命损失%')
  const rageDefence=mod(p,'每点怒火护甲%')||mod(p,'每点怒火晕眩阈值%')||mod(p,'每点怒火闪避值%')
  const wind=equipped(p,windDancerId)
  const scaling=hasSceneScaling(p.skillStats)||c.incomingCrit||p.passiveState?.c.incomingCrit
  if(!wind&&!scaling&&!p.conditional.length&&!perRage&&!rageDefence&&!p.passiveState&&!c.hindered&&!c.maimed&&!c.skillMovePenalty)return p
  const delay=perRage?delayedLife(rageStacks(c,rageCap(p)),perRage):0
  if(p.passiveState){
    const previous=p.passiveState.c
    if(!scaling&&!rageDefence&&(!wind||previous.windDancerStages===c.windDancerStages)&&
      previous.grade===c.grade&&previous.maimed===c.maimed&&previous.hindered===c.hindered&&
      previous.skillMovePenalty===c.skillMovePenalty&&delay===mod(p,'击中生命损失延后%')&&p.conditional.every(e=>
      passiveValue(e,previous)===passiveValue(e,c)))return p
    p=p.passiveState.base
  }
  const delta=new Map<string,number>()
  if(delay)delta.set('击中生命损失延后',delay)
  for(const e of p.conditional){
    const value=passiveValue(e,c)
    if(!value)continue
    for(const key of e.stat.split('/')){
      const previous=delta.get(key)??0
      delta.set(key,key.endsWith('总增')?(factor(previous)*factor(value)-1)*100:previous+value)
    }
  }
  if(rageDefence&&c.rageEnabled){
    const rage=effectiveRage(p,c,rageStacks(c,rageCap(p)),mod(p,'怒火效果%')+(delta.get('怒火效果')??0))
    for(const key of ['护甲','晕眩阈值','闪避值']){
      const inc=rage*mod(p,'每点怒火'+key+'%')
      if(inc)delta.set(key,(delta.get(key)??0)+inc)
    }
  }
  conditionalBonuses(p,c,delta)
  const maimed=c.maimed&&!mod(p,'免疫瘫痪')&&!delta.get('条件免疫瘫痪'),hindered=c.hindered&&!mod(p,'免疫缓速')
  if(maimed)delta.set('闪避值',(delta.get('闪避值')??0)-15)
  if((maimed||hindered)&&!mod(p,'免疫减速'))delta.set('移动速度',(delta.get('移动速度')??0)-
    30*(Number(maimed)+Number(hindered))*factor(mod(p,'受到减速强度%')+(delta.get('受到减速强度')??0)))
  if(!delta.size&&!c.skillMovePenalty&&!(wind&&c.windDancerStages&&p.spirit.left>=0))return p
  const skillStats=new Map(p.skillStats)
  for(const [stat,n] of delta){
    const key=stat+'%',base=mod(p,key)
    skillStats.set(key,stat.endsWith('总增')?(factor(base)*factor(n)-1)*100:base+n)
  }
  const budget=delta.has('精魂保留效能')?spiritBudget({...p.loadout,spirit:p.spiritTotal},g=>groupReservation(g,skillStats),p.grantGroups):undefined
  if(budget&&(budget.spirit.left>=0)!==(p.spirit.left>=0))
    applyReservationSupports(p.loadout,skillStats,budget.spirit.left>=0?1:-1,p.grantGroups)
  // A persistent buff needs no rotation step. Use the selected state on this
  // weapon set, without feeding final Evasion back into extra Armour.
  if(wind&&c.windDancerStages&&(budget?.spirit??p.spirit).left>=0){
    const {stages,more}=windDancerBuff(wind,skillStats,c.windDancerStages)
    skillStats.set('风舞者层数',stages)
    skillStats.set('闪避值总增%',(100+(skillStats.get('闪避值总增%')??0))*(100+more)/100-100)
  }
  const evasionChanged=delta.has('闪避值总增')||delta.has('闪避值')||delta.has('固定闪避值')||
    delta.has('自身免疫致盲')||skillStats.has('风舞者层数')
  const speed=delta.get('移动速度')??0
  if(p.equipment.preventIncreasedRarity)skillStats.set('物品稀有度%',Math.min(0,skillStats.get('物品稀有度%')??0))
  let movement=speed?movementFromPenalties(p.movement,p.movement.increased+speed):p.movement
  if(c.skillMovePenalty){
    const keep=1-clamp(c.skillMovePenalty*penaltyMultiplier(skillStats)/100)
    movement={...movement,value:round((100+movement.value)*keep-100),raw:round((100+movement.raw)*keep-100)}
  }
  if(speed||c.skillMovePenalty)skillStats.set('移动速度%',movement.value)
  const rows=p.rows.map(r=>{
    if((speed||c.skillMovePenalty)&&r.name==='移动速度修正')return {...r,flat:r.flat+speed,inc:movement.increased,value:movement.value}
    const change=delta.get(r.name)??0,flatBonus=delta.get('固定'+r.name)??0
    if(r.evasionForArmour&&delta.has('固定闪避值')){
      const sources=r.evasionForArmour
      r={...r,evasionForArmour:{...sources,global:sources.global+delta.get('固定闪避值')!}}
    }else if(!change&&!flatBonus&&!delta.has(r.name+'总增')&&!(r.name==='闪避值'&&evasionChanged))return r
    const next={...r,inc:r.inc+(r.percent?0:change),flat:r.flat+flatBonus+(r.percent?change:0)}
    return {...next,value:r.name==='闪避值'&&mod(p,'闪避转护甲')?0:rowValue(next,skillStats)}
  })
  const index=rows.findIndex(r=>r.name==='偏转值')
  if(index>=0&&(evasionChanged||delta.has('护甲')||delta.has('护甲总增')||delta.has('固定护甲'))){
    const next={...rows[index],base:deflectionBase(rows,skillStats)}
    rows[index]={...next,value:rowValue(next,skillStats)}
  }
  const recovery=lifeRecovery(p.equipment,skillStats,rows.find(r=>r.name==='生命上限')!.value)
  recovery.regen*=factor(skillStats.get('生命回复速度%')??0)
  return {...p,passiveState:{base:p,c},skillStats,rows,movement,...recovery,...budget}
}

function effectiveRage(p:Profile,c:Conditions,stacks:number,inc:number){
  if(!stacks||mod(p,'无怒火效果'))return 0
  const buff=c.berserk&&p.spirit.left>=0&&equipped(p,ids.berserk)
  const effect=buff?skillValue(buff,mechanics[buff.id].sets[0],effectiveLevel(buff,p.skillStats),'skill_base_rage_effect_+%_to_apply',p.skillStats)*c.berserkEffect/100:0
  return stacks*factor(effect+inc)*Math.max(0,100+mod(p,'怒火效果总增%'))/100
}
export function rageStats(p:Profile,c:Conditions){
  const cap=rageCap(p),stacks=rageStacks(c,cap),effective=effectiveRage(p,c,stacks,mod(withPassives(p,c),'怒火效果%'))
  const perRage=mod(p,'每点怒火延后生命损失%')
  return {stacks,cap,attackMore:effective,fireIncreased:effective*mod(p,'每点怒火火焰伤害%'),
    delayedLifePercent:delayedLife(stacks,perRage),delaySeconds:perRage?lifeDelaySeconds:0}
}
export const rageBonus=(p:Profile,c:Conditions)=>rageStats(p,c).attackMore
export const duration=(p:Profile)=>factor(mod(p,'技能效果持续时间%'))
export function enemy(p:Profile,c:Conditions){
  const target=resolveMonster(p.loadout.level,c)
  if(!c.enemyFrozen&&!c.enemyIgnited&&!c.enemyCursed&&!mod(p,'在场敌人曝露'))return target
  const current=withPassives(p,c)
  target.fire+=mod(current,'敌人火焰抗性%')
  target.cold+=mod(current,'敌人冰霜抗性%')
  target.chaos+=mod(current,'敌人混沌抗性%')
  target.resist.混沌=Math.min(75,target.chaos)
  target.life*=1-mod(current,'敌人保留生命%')/100
  const aura=mod(current,'在场敌人曝露')&&c.distance<=presenceRadius(current.skillStats)
  target.resist.火焰=Math.min(75,target.fire-(aura||c.exposeFire?target.exposure:0))
  target.resist.冰霜=Math.min(75,target.cold-(aura||c.exposeCold?target.exposure:0))
  target.resist.闪电=Math.min(75,target.lightning-(aura||c.exposeLightning?target.exposure:0))
  return target
}

export function manaRegeneration(p:Profile){
  const base=(mod(p,'无固有魔力再生')?0:row(p,'魔力上限')*combat.manaPercentPerMinute/6000)+
    row(p,'生命上限')*mod(p,'生命提供魔力再生%')/100
  return (base+row(p,'魔力上限')*mod(p,'每秒再生魔力上限%')/100)*factor(mod(p,'魔力再生率%'))*
    factor(mod(p,'魔力再生速度总增%'))*factor(mod(p,'魔力回复速度%'))*factor(mod(p,'魔力回复速度总增%'))
}

// Item recovery already includes quality and local recovery affixes. Model
// non-overlapping uses, continuous charge income and partial final effects.
export function supplies(p:Profile,c:Conditions){
  p=withPassives(p,c)
  const noLife=!!(mod(p,'无法回复生命')||mod(p,'仅生命偷取')),noMana=!!(mod(p,'仅魔力再生')||mod(p,'无魔力'))
  const rows=p.equipment.consumables.map(({slot,item})=>{
    const panel=item.flask!,charm=item.category==='咒符'
    const stats=item.mods.flatMap(m=>m.stats)
    const amount=(id:string)=>stats.reduce((a,v)=>a+(v.statId===id?v.value??0:0),0)
    const life=panel.life!=null,kind=life?'生命':'魔力'
    const lowLife=c.lowLife||c.lowLife20s&&!!mod(p,'视为低血持续秒数')
    const low=life?lowLife?amount('mod:恢复效果在低血状态下使用时总增#%'):0:c.lowMana?amount('mod:回复效果在低魔下使用时总增#%'):0
    const blocked=life?noLife||mod(p,'药剂无法回复生命'):noMana
    const recovery=blocked?0:(panel.life??panel.mana??0)*factor(mod(p,'药剂'+kind+'回复%')+(!life&&mod(p,'药剂受魔力再生影响')?mod(p,'魔力再生率%'):0)+(life&&lowLife?mod(p,'低血药剂生命回复%'):0))*
      factor(mod(p,kind+'药剂回复总增%'))*factor(mod(p,'药剂回复总增%'))*factor(low)*factor(life?-mod(p,'药剂生命回复总降%'):0)
    const seconds=(panel.seconds??0)*factor(mod(p,charm?'咒符持续时间%':'药剂持续时间%'))/
      (charm?1:Math.max(0.01,factor(mod(p,'药剂'+kind+'回复速度%'))))
    const instant=(life?lowLife&&mod(p,'低血药剂瞬回'):c.lowMana&&mod(p,'低魔药剂瞬回'))||stats.some(v=>v.statId==='mod:立即回复')?
      1:clamp((amount('mod:立即回复#%回复量')+mod(p,'药剂立即回复%')+(life&&lowLife?mod(p,'低血药剂额外瞬回%'):0))/100)
    const onKill=(amount('charge_on_kill')+amount('mod:击败敌人时有#%的几率获得一个能量球'))/100
    const killCharge=monsterPower(c)*(charm?0.5:[0.5,1,2,2][c.grade])+onKill
    const killRate=killCharge*c.kills/c.seconds
    const flat=amount('charges_per_second')+(charm?mod(p,'咒符每秒充能'):mod(p,'药剂每秒充能')+mod(p,kind+'药剂每秒充能'))
    const gain=(flat+killRate)*(charm?factor(mod(p,'咒符充能总增%')):1)*factor(amount('mod:获得的充能提高#%')+(charm?mod(p,'获得的咒符充能%'):mod(p,'获得的药剂充能%')+mod(p,'获得的'+kind+'药剂充能%')))+
      (charm?0:killRate*mod(p,'击杀药剂充能%')/100)
    const free=charm&&!!mod(p,'咒符不消耗充能')
    const capacity=panel.capacity??0,initial=panel.charges??capacity
    const cost=free?0:panel.cost?Math.max(1,Math.floor(panel.cost*factor(mod(p,charm?'使用的咒符充能%':'使用的药剂充能%')+
      (!charm&&!life?mod(p,'使用的魔力药剂充能%'):0)))):0
    const event=charm?([
      ['火焰','fire_resistance',c.fireInterval,'当你受到击中火焰伤害时使用'],
      ['冰霜','cold_resistance',c.coldInterval,'当你受到击中冰霜伤害时使用'],
      ['闪电','lightning_resistance',c.lightningInterval,'当你受到击中闪电伤害时使用'],
      ['冻结','',c.freezeInterval,'陷入冻结时自动使用'],
      ['流血','',c.bleedInterval,'你开始流血时自动使用']
    ] as const).find(([, , ,description])=>stats.some(v=>v.statId==='mod:'+description)):undefined
    const immune=event?.[0]==='冻结'?mod(p,'免疫冻结')||mod(p,'免疫冻结冰缓%'):
      event?.[0]==='流血'&&(mod(p,'免疫流血')||mod(p,'免疫混沌与流血')||mod(p,'条件免疫流血%'))
    const trigger=!!event&&!immune&&!mod(p,'无法使用咒符'),interval=event?.[2]??0
    const effect=factor(mod(p,'咒符效果%')),resistance=event&&!(event[0]==='闪电'&&mod(p,'无闪电抗性'))?amount(event[1])*effect:0
    let uses=0,uptime=0,charges=initial,clock=0,next=trigger?interval:0
    if((cost>0||free)&&seconds>0&&capacity>=cost&&(charm?trigger&&interval>0:c.flasks)){
      while(next<c.seconds&&uses<1000){
        charges=Math.min(capacity,charges+(next-clock)*gain)
        clock=next
        if(charges+1e-8<cost){
          if(!gain)break
          const wait=(cost-charges)/gain
          next+=charm?Math.ceil(wait/interval)*interval:wait
          continue
        }
        charges-=cost
        uses++
        uptime+=Math.min(seconds,c.seconds-next)
        next+=charm?Math.ceil(seconds/interval)*interval:seconds
      }
    }
    const remaining=Math.min(capacity,charges+(c.seconds-clock)*gain)
    const perSecond=seconds?recovery*(1-instant)/seconds:0
    const guards=panel.mana&&uses?p.equipment.manaGuards.map(g=>({seconds:g.seconds,amount:recovery*g.percent/100*factor(mod(p,'获得防卫%'))})):[]
    if(!charm&&uses&&mod(p,kind+'药剂提供防卫%'))guards.push({seconds:4,amount:recovery*mod(p,kind+'药剂提供防卫%')/100*factor(mod(p,'获得防卫%'))})
    const guard=charm&&uses?amount('mod:同时获得#防卫')*effect*factor(mod(p,'获得防卫%')):0
    if(guard)guards.push({seconds,amount:guard})
    const manaLost=uses*recovery*amount('mod:使用时会移除魔力,等同于生命回复值的#%')/100
    const lifeLost=uses*recovery*amount('mod:使用时会扣除生命,等同于魔力回复值的#%')/100
    const frenzyGained=charm&&stats.some(s=>s.statId==='mod:使用时给予一个狂怒球')?uses:0
    const freezeImmune=charm&&stats.some(s=>s.statId==='mod:可以免疫冻结')?uptime:0
    const bleedImmune=charm&&stats.some(s=>s.statId==='mod:可以免疫流血')?uptime:0
    return {slot,charm,life,recovery,seconds,gain,uses,uptime,remaining,initial,cost,onKill,trigger,resistance,element:event?.[0],free,guards,bleedImmune,immune:!!immune,
      frenzyGained,freezeImmune,lifeUsed:noLife?0:amount('mod:使用时回复#生命')*effect*uses,manaUsed:noMana?0:amount('mod:使用时回复#魔力')*effect*uses,
      lifeLost,manaLost,available:cost?Math.floor(initial/cost):0,local:amount('recovery_increased')+amount('mod:'+kind+'回复提高#%'),
      perSecond,rate:(perSecond*uptime+recovery*instant*uses)/c.seconds}
  })
  const manaOnKill=noMana?0:((p.equipment.totals.mana_on_kill+mod(p,'击败回复魔力')+row(p,'魔力上限')*mod(p,'击败回复魔力%')/100)*c.kills+
    Math.min(c.kills,c.killsCrit)*mod(p,'暴击击杀回魔'))/c.seconds
  const regen=manaRegeneration(p)+c.extraMana+manaOnKill-row(p,'魔力上限')*mod(p,'每秒损失魔力%')/100
  const manaShare=noMana?0:mod(p,'药剂生命同时回复魔力%')/100
  const lifeShare=noLife||mod(p,'药剂无法回复生命')?0:mod(p,'药剂魔力同时回复生命%')/100
  const mana=rows.reduce((s,r)=>s+(r.charm?0:r.rate*(r.life?manaShare:1))+(r.manaUsed-r.manaLost)/c.seconds,0)
  const life=rows.reduce((s,r)=>s+(r.charm?0:r.rate*(r.life?1:lifeShare))+(r.lifeUsed-r.lifeLost)/c.seconds,0)
  return {rows,regen,mana,life,manaOnKill}
}

export function cooldownModifiers(g:Link,p:Profile){
  let speed=mod(p,'冷却回复速度%')+qualityStat(g,'base_cooldown_speed_+%',p.skillStats),more=1
  if(skills.get(g.id)?.types.includes('Warcry'))speed+=mod(p,'战吼冷却回复速度%')
  if(skills.get(g.id)?.types.includes('Grenade'))speed+=mod(p,'榴弹冷却回复速度%')
  if(skills.get(g.id)?.types.includes('Spell'))speed+=mod(p,'法术冷却回复速度%')
  if(skills.get(g.id)?.tags.includes('陷阱'))speed+=mod(p,'陷阱冷却回复速度%')
  if(skills.get(g.id)?.types.includes('CommandableMinion'))speed+=mod(p,'指令冷却回复速度%')
  for(const s of socketed(g)){
    const stats=mechanics[s.id].sets[0].stats
    speed+=at(stats['support_cooldown_reduction_cooldown_recovery_+%'],1)
    more*=factor(at(stats['base_cooldown_speed_+%_final'],1))
  }
  return {speed,more}
}
export function cooldownRecovery(g:Link,p:Profile){
  const {speed,more}=cooldownModifiers(g,p)
  return Math.max(0.01,factor(speed)*more)
}

export function usage(g:Link,p:Profile,c:Conditions,baseRate:number){
  const info=mechanics[g.id],level=effectiveLevel(g,p.skillStats)
  const supports=socketed(g)
  const mult=supports.reduce((n,s)=>n*factor(s.cost)*
    factor(at(mechanics[s.id].sets[0].stats['support_inspiration_cost_+%_final'],1)),factor(-mod(p,'技能消耗总降%')))
  const types=skills.get(g.id)!.types,spell=types.includes('Spell')
  const totem=skills.get(g.id)!.tags.includes('图腾')
  const attackEfficiency=mod(p,'技能消耗效能%')+(types.includes('Attack')?mod(p,'攻击消耗效能%'):0)+(totem?mod(p,'图腾消耗效能%'):0)
  const efficiency=mod(p,'魔力消耗效能%')+(spell?mod(p,'法术消耗效能%'):0)+attackEfficiency+
    (types.includes('Attack')?mod(p,'攻击魔力消耗效能%'):0)+
    (totem?mod(p,'图腾魔力消耗效能%'):0)+(types.includes('CommandableMinion')?mod(p,'指令消耗效能%'):0)+
    (types.includes('Channel')?mod(p,'引导消耗效能%'):0)
  const supportConversion=supports.reduce((n,s)=>n+at(mechanics[s.id].sets[0].stats['base_skill_cost_life_instead_of_mana_%'],1),0)
  const converted=mod(p,'全部魔力消耗转生命')?1:clamp((supportConversion+mod(p,'魔力消耗转生命%')+(spell?mod(p,'法术魔力消耗转生命%'):0))/100)
  const nature=spell&&mod(p,'风暴植物法术')&&(types.includes('Storm')||types.includes('Plant'))
  const manaMult=mult*(mod(p,'无盾技能魔力消耗总增%')&&!row(p,'能量护盾上限')?1.5:1)*(nature?0.5:1)*(mod(p,'魔力费用翻倍')?2:1)*factor(mod(p,'魔力消耗%'))/Math.max(0.01,factor(efficiency))
  const lifeMult=mult*(nature?0.5:1)*factor(mod(p,'生命消耗%'))/Math.max(0.01,factor(attackEfficiency))
  const baseLife=at(info.Life,level)+(mod(p,'额外基础生命消耗')?at(info.Mana,level):0)
  const lifeMore=supports.reduce((n,s)=>n*factor(at(mechanics[s.id].sets[0].stats['blood_magic_skill_life_cost_+%_final'],1)),1)
  const lifeCost=round((baseLife*lifeMult+at(info.Mana,level)*manaMult*(converted+mod(p,'额外生命消耗%')/100))*lifeMore)
  const cost=round(at(info.Mana,level)*manaMult*(1-converted))
  const upkeep=at(info.ManaPerMinute,level)/60*manaMult*(1-converted)
  const cooldown=types.includes('Warcry')&&mod(p,'战吼不消耗冷却')?0:Math.max(at(info.cooldown,level)/cooldownRecovery(g,p),g.id===ids.dash?c.dashInterval:0)
  const skip=g.id===ids.cry&&c.skipCooldown
  const cap=cooldown&&!skip?1/cooldown:Infinity
  const supply=supplies(p,c),mana=row(p,'魔力上限'),regen=supply.regen+supply.mana
  const pool=mana+c.seconds*regen
  const requested=Math.min(baseRate,cap)
  const demand=cost*requested+(requested?upkeep:0)
  const rate=c.manaLimited&&demand?requested*clamp(pool/(demand*c.seconds)):requested
  const sustained=demand?requested*clamp(regen/demand):requested
  return {cost,lifeCost,upkeep,cooldown,skip,rate,requested,sustained,demand,regen,supply,
    manaLeft:clamp(pool-demand*c.seconds,0,mana),depletion:demand>regen?mana/(demand-regen):null}
}

export function flagStats(g:Link,p:Profile,c:Conditions,hitsPerSecond:number){
  const set=mechanics[g.id].extra.find(e=>e.id==='WarBannerPlayer')!.sets[0]
  const level=effectiveLevel(g,p.skillStats)
  const stat=(key:string)=>at(set.stats[key],level)
  const cost=stat('active_skill_requires_X_glory')
  const scale=factor(mod(p,'荣耀产生速度%')+mod(p,'旗帜荣耀产生速度%'))
  const hitGain=monsterPower(c)*stat('active_skill_generates_mp_%_glory_per_attack_hit')/100*
    (c.grade===3?factor(stat('glory_generated_from_unique_monsters_+%_final')):1)*scale
  const killGain=((mod(p,'击败荣耀')*c.kills+mod(p,'加持获得荣耀%'))/c.seconds+mod(p,'每秒荣耀')+mod(p,'旗帜每秒荣耀')+mod(p,'在场精英每秒荣耀%'))*scale
  const capacity=cost*(mod(p,'双倍荣耀上限')?2:1)
  const gain=hitsPerSecond*hitGain+killGain
  const durationMultiplier=socketed(g).reduce((mult,s)=>{
    const stats=mechanics[s.id].sets[0].stats
    return mult*factor(at(stats['support_more_duration_skill_effect_duration_+%_final'],1))*
      factor(at(stats['support_reduced_duration_skill_effect_duration_+%_final'],1))
  },1)
  const seconds=stat('base_skill_effect_duration')/1000*factor(mod(p,'技能效果持续时间%')+mod(p,'旗帜持续时间%'))*durationMultiplier
  const first=c.glory>=cost?0:gain?(cost-c.glory)/gain:Infinity
  const refund=mod(p,'旗帜结束返还荣耀%')/100
  const interval=gain?Math.max(seconds,cost*(1-refund)/gain):Infinity
  const uses=first<c.seconds?Math.ceil((c.seconds-first)/interval)||1:0
  const last=uses>1?first+(uses-1)*interval:first
  const active=uses?(uses-1)*seconds+Math.min(seconds,c.seconds-last):0
  const aura=factor(mod(p,'光环强度%')+mod(p,'旗帜光环强度%'))
  return {gain,hitGain,killGain,first,interval,seconds,uses,coverage:clamp(active/c.seconds),cost,capacity,refund,
    damage:stat('base_skill_buff_attack_damage_+%_final_to_apply')*aura,speed:stat('base_skill_buff_banner_attack_speed_+%_to_apply')*aura,
    accuracy:stat('base_skill_buff_banner_accuracy_+%_to_apply')*aura}
}

export function buffed(p:Profile,c:Conditions,aura?:ReturnType<typeof flagStats>){
  p=withPassives(p,c)
  const skillStats=new Map(p.skillStats)
  const offering=mod(p,'奉献改为作用自身')&&c.painOffering&&equipped(p,'PainOfferingPlayer')
  if(offering){
    const level=effectiveLevel(offering,skillStats),set=mechanics[offering.id].sets[0]
    for(const [k,source] of [['伤害%','pain_offering_damage_+%'],['攻击速度%','pain_offering_attack_and_cast_speed_+%'],['施法速度%','pain_offering_attack_and_cast_speed_+%']])
      skillStats.set(k,mod(p,k)+skillValue(offering,set,level,source,p.skillStats)*c.offeringEffect/100)
  }
  if(blindImmune(c))skillStats.set('免疫致盲',1)
  else if(c.enemyBlinded&&p.conditional.some(e=>e.key==='enemyBlinded'))skillStats.set('手动致盲',1)
  const add=(key:string,n:number)=>skillStats.set(key,(skillStats.get(key)??0)+n)
  const multiply=(key:string,n:number)=>skillStats.set(key,(factor(skillStats.get(key)??0)*factor(n)-1)*100)
  if(c.rageEnabled){
    const {attackMore,fireIncreased,stacks,cap}=rageStats(p,c)
    if(stacks>=cap-1e-8)skillStats.set('已达怒火上限',1)
    if(attackMore)multiply('攻击伤害总增%',attackMore)
    if(fireIncreased)add('火焰伤害%',fireIncreased)
    if(attackMore){
      const scale=attackMore/stacks
      for(const stat of ['法术伤害','召唤生物伤害','图腾伤害','图腾眩晕积累']){
        const n=mod(p,'每点怒火'+stat+'%')
        if(n)add(stat+'%',attackMore*n)
      }
      add('召唤生物攻击速度%',Math.floor(stacks/5)*scale*mod(p,'每5怒火召唤生物攻击速度%'))
      add('物理伤害%',Math.floor(stacks/10)*scale*mod(p,'每10怒火物理伤害%'))
      multiply('法术伤害总增%',Math.floor(stacks/2)*scale*mod(p,'每2怒火法术伤害总增%'))
    }
  }
  for(const {id} of p.extra){
    const more=c[passiveAdjustment(p.route,id)]
    if(more)multiply('伤害总增%',more)
  }
  for(const id of new Set(p.loadout.groups.filter(g=>enabledIn(g,p.loadout.mode)&&(p.spirit.left>=0||!canReserve(g))).map(g=>g.id))){
    const scale=effectScale(c,id)
    if(!scale)continue
    const more=c[`more:${id}`],area=c[`area:${id}`],speed=c[`speed:${id}`],taken=c[`taken:${id}`]
    if(more)multiply('伤害总增%',more*scale)
    if(area)add('范围效果%',area*scale)
    if(speed)add('攻击速度%',speed*scale)
    if(taken)add('手填敌人承伤%',taken*scale)
  }
  if(c.grade>=2){
    add('攻击伤害%',mod(p,'对稀有或传奇攻击伤害%'))
    add('击中伤害%',mod(p,'对稀有或传奇击中伤害%'))
    const elite=mod(p,'对稀有或传奇伤害总增%')
    if(elite)multiply('伤害总增%',elite)
    add('异常几率%',mod(p,'对稀有或传奇异常几率%'))
  }
  if(c.grade===3){
    add('击中伤害%',mod(p,'对传奇击中伤害%'))
    add('暴击伤害加成%',mod(p,'对传奇暴击伤害加成%'))
  }
  if(aura){
    const scale=c.simple?c.bannerEffect/100:1
    multiply('攻击伤害总增%',aura.damage*scale)
    add('攻击速度%',aura.speed*scale)
    add('命中值%',aura.accuracy*scale)
  }
  return {...p,skillStats}
}

export function warcryRecovery(p:Profile){
  return {
    life:mod(p,'无法回复生命')||mod(p,'仅生命偷取')?0:row(p,'生命上限')*mod(p,'战吼回复生命%')/100,
    mana:mod(p,'仅魔力再生')||mod(p,'无魔力')||mod(p,'无法回复魔力')?0:row(p,'魔力上限')*mod(p,'战吼回复魔力%')/100
  }
}
export function warcry(g:Link,p:Profile,c:Conditions){
  const level=effectiveLevel(g,p.skillStats),info=mechanics[g.id]
  const stat=(key:string)=>at(info.sets[0].stats[key],level)
  const time=skills.get(g.id)!.time/factor(mod(p,'技能速度%')+mod(p,'战吼速度%'))
  const use=usage(g,p,c,time>0?1/time:0)
  const power=Math.min(Math.max(mod(p,'战吼最低威力'),monsterPower(c)*c.targets*factor(mod(p,'战吼计算威力%'))),stat('warcry_empowers_per_X_monster_power_mp_cap'))
  const empowered=power?Math.max(1,Math.floor(power/stat('warcry_empowers_per_X_monster_power')))+mod(p,'战吼额外强化'):0
  const attacks=Math.min(c.driver,empowered*use.rate)
  const maxHits=Math.min(c.targets,stat('insulting_cry_max_triggered_shockwaves_per_action'))
  const seconds=stat('warcry_intimidate_for_ms')/1000*factor(mod(p,'技能效果持续时间%')+mod(p,'战吼持续时间%'))
  return {time,use,power,empowered,attacks,maxHits,seconds,coverage:clamp(use.rate*seconds),
    charges:use.skip&&use.cooldown?Math.max(0,use.rate-1/use.cooldown):0}
}
