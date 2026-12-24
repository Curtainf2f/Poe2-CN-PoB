import {skills,socketed,type Link} from './gems.ts'
import {elements,damageIds,type Element} from './affixes.ts'
import {weaponTypes,type Item} from './equipment.ts'
import {round,selfBlind} from './character.ts'
import {skillProfile,usage,defaults,type Profile} from './battleRules.ts'
import {at,combat,effectiveLevel,isMelee,mechanics,minionAttack,partsOf,skillValue} from './mechanics.ts'
import summons from '../data/minions.json' with {type:'json'}
import {magazine} from './crossbow.ts'
import {igniteStats} from './ignite.ts'

type Range={min:number,max:number}
// This on-hit roll belongs to one weapon and is absent from its trade panel.
export function levelColdHit(item:Item,level:number):Range|undefined{
  for(const mod of item.mods)for(const stat of mod.stats){
    if(stat.statId!=='mod:使用该武器击中时,每有一级玩家等级,附加#-#的冰霜伤害')continue
    const [low,high]=stat.values??[]
    if(low&&high)return {min:low.value*level,max:high.value*level}
  }
}
const sum=(ranges:Range[])=>ranges.reduce((n,r)=>({min:n.min+r.min,max:n.max+r.max}),{min:0,max:0})
const factor=(n:number)=>Math.max(0,1+n/100)
const types=(fn:(el:Element)=>number)=>Object.fromEntries(elements.map(el=>[el,fn(el)])) as Record<Element,number>
const elemental=(e:Element)=>e!=='物理'&&e!=='混沌'

export function uncappedHitChance(rating:number,distance:number,evasion:number,rules?:AccuracyRules){
  if(rules?.alwaysHit)return 100
  const falloff=rules?.ignoreDistance?0:Math.min(1,Math.max(0,distance-2)/7)
  const adjusted=Math.floor(rating*(100+falloff*combat.maxDistancePenalty)/100)
  return adjusted?Math.max(5,Math.round(125*adjusted/(adjusted+0.3*evasion))):5
}
// The probability of first success after n failures is p(1-p)^n.
// The bonus is halved on each failure, so its expectation is 2p/(1+p).
export const rerollBonus=(pct:number)=>2*pct/(100+pct)
type AccuracyRules={alwaysHit?:boolean,ignoreDistance?:boolean}
export function hitChance(rating:number,distance:number,evasion:number,rules?:AccuracyRules){
  return Math.min(100,uncappedHitChance(rating,distance,evasion,rules))
}

// Same-level normal enemy, with two sample distances as in the CN skill panel.
function accuracyAt(p:Profile,hand:'主手'|'副手',melee:boolean,bow:boolean,alwaysHit:boolean){
  const dex=p.rows.find(r=>r.name==='敏捷')!.value
  const base=(p.loadout.level-1)*combat.accuracyPerLevel+dex*(p.skillStats.get('属性固有加成翻倍')?12:6)
  const flat=(p.skillStats.get('命中值')??0)+p.equipment.weaponAccuracy[hand]+
    (p.skillStats.get('力量提供命中')?p.rows.find(r=>r.name==='力量')!.value:0)+
    (p.skillStats.get('智慧提供命中')?p.rows.find(r=>r.name==='智慧')!.value:0)
  const increased=(p.skillStats.get('命中值%')??0)+(p.skillStats.get(hand+'命中值%')??0)+(bow?p.skillStats.get('弓类命中值%')??0:0)
  const beforeBlind=(base+flat)*(100+increased)/100*(p.skillStats.get('命中值翻倍')?2:1)*factor(p.skillStats.get('窃取视野命中总增%')??0)
  const rating=Math.max(0,Math.floor(beforeBlind*(100+selfBlind(p.skillStats))/100))
  const local=p.equipment.handStats[hand]
  const rules:AccuracyRules={}
  if(alwaysHit||local.has('必定命中')||p.skillStats.get('必定命中')||p.skillStats.get('必定命中%'))rules.alwaysHit=true
  if(local.has('无距离命中惩罚')||p.skillStats.get('无距离命中惩罚'))rules.ignoreDistance=true
  const evasion=combat.evasion[p.loadout.level-1]
  const chances=[0,melee?2.3:9].map(distance=>({distance,chance:hitChance(rating,distance,evasion,rules)}))
  return {rating,chances,...rules}
}

const weaponClass:Record<string,string>={单手剑:'剑类',双手剑:'剑类',单手锤:'锤类',双手锤:'锤类',单手斧:'斧类',双手斧:'斧类',弓:'弓类'}
// Skill conversion precedes equipment. No destination feeds another in the same stage.
function convertGear(pool:Range[],stat:(name:string)=>number,weapon:string){
  const result=pool.map(()=>({min:0,max:0}))
  for(const [i,source] of elements.entries()){
    const weights=elements.map(dest=>stat(source+'转'+dest)+stat('全部转'+dest)+
      (elemental(source)?stat('元素转'+dest):0)+(weapon?stat(weapon+source+'转'+dest):0))
    const total=weights.reduce((n,v)=>n+v,0)
    weights[i]+=Math.max(0,100-total)
    for(const [j,weight] of weights.entries())if(weight>0){
      const share=weight/Math.max(100,total)
      result[j].min+=pool[i].min*share
      result[j].max+=pool[i].max*share
    }
  }
  return result
}
// Expected maximum of two independent integer rolls.
export function rollMean(r:Range,lucky=false){
  const n=r.max-r.min+1
  return (r.min+r.max)/2+(lucky?(n-1/n)/6:0)
}

function baseIgnite(fire:Range,level:number,burn:ReturnType<typeof igniteStats>){
  const threshold=combat.threshold[level-1]
  const magnitude=(n:number)=>Math.round(n*burn.flammability/threshold)
  const perSecond=(n:number)=>round(n*burn.normal)
  return {low:magnitude(fire.min),high:magnitude(fire.max),min:perSecond(fire.min),max:perSecond(fire.max)}
}

function linkEffects(g:Link,attack:boolean,areaHit:boolean){
  const onHit={rage:0,belowMaxSpeed:0,closeCombat:0,ancestralInterval:0}
  const igniteMods={more:1,chance:1,faster:0}
  let penetration=0
  let more=1,speed=0,speedMore=1,critMore=1,bonus=0,noCrit=false,stunMore=1
  const gain=types(()=>0),damage=types(()=>1),ignored:string[]=[]
  for(const s of socketed(g)){
    if(!attack&&s.spell){
      more*=factor(s.spell.damageMore)
      speed+=s.spell.speed
      speedMore*=factor(s.spell.speedMore)
      noCrit||=s.spell.noCrit
      continue
    }
    const stats=mechanics[s.id].sets[0].stats
    let used=mechanics[s.id].sets[0].flags.includes('base_lightning_damage_can_electrocute'),partial=false
    for(const [key,val] of Object.entries(stats)){
      const v=at(val,1)
      const convert=elements.find(el=>key==='non_skill_base_all_damage_%_to_gain_as_'+damageIds[el])
      const pair=key.match(/^support_(fire|cold|lightning)_and_(fire|cold|lightning)_damage_\+%_final$/)
      if(convert)gain[convert]+=v
      else if(pair){
        for(const e of elements)if(pair.slice(1).includes(damageIds[e]))damage[e]*=factor(v)
      }else if(key==='support_steel_infusion_elemental_damage_+%_final'||key==='support_gem_elemental_damage_+%_final'||
        attack&&key==='support_attack_skills_elemental_damage_+%_final'){
        for(const e of elements)if(elemental(e))damage[e]*=factor(v)
      }else if(key==='support_area_concentrate_area_damage_+%_final'){
        if(areaHit)more*=factor(v)
      }else if(key==='support_concentrated_effect_skill_area_of_effect_+%_final'||
        key==='base_skill_area_of_effect_+%'&&s.id.startsWith('SupportMagnifiedAreaPlayer'))used=true
      else if(attack&&key==='attack_speed_+%')speed+=v
      else if(key==='base_penetrate_elemental_resistances_%')penetration+=v
      else if(['inflict_exposure_for_x_ms_on_ignite','inflict_exposure_for_x_ms_on_shock','support_apply_exposure_for_X_ms_on_freeze',
        'active_skill_electrocute_duration_+%_final','exposure_effect_+%'].includes(key))used=true // Applied by the encounter, never to the panel.
      else if(key==='base_critical_strike_multiplier_+')bonus+=v
      else if(key==='support_critical_damage_critical_strike_chance_+%_final')critMore*=factor(v)
      else if(key==='support_stronger_ignites_hit_damage_+%_final')more*=factor(v)
      else if(key==='support_stronger_ignites_ignite_effect_+%_final')igniteMods.more*=factor(v)
      else if(key==='support_ignition_chance_to_ignite_+%_final')igniteMods.chance*=factor(v)
      else if(key==='faster_burn_%')igniteMods.faster+=v
      else if(['ignite_duration_+%','reload_speed_+%','support_double_barrel_number_of_crossbow_bolts_+',
        'support_precision_accuracy_rating_+%','support_clarity_mana_regeneration_rate_+%',
        'support_double_barrel_crossbow_reload_speed_-%_final','support_ammo_conservation_crossbow_reload_speed_+%_final',
        'support_auto_shotgun_reload_speed_+%_final','support_inspiration_cost_+%_final',
        'base_skill_cost_life_instead_of_mana_%','blood_magic_skill_life_cost_+%_final',
        'support_cooldown_reduction_cooldown_recovery_+%'].includes(key))used=true
      else if(attack&&key==='gain_x_rage_on_melee_hit')onHit.rage+=v
      else if(attack&&key==='support_rage_attack_speed_+%_while_not_at_maximum_rage')onHit.belowMaxSpeed+=v
      else if(attack&&key==='support_rage_attack_damage_+%_final')more*=factor(v)
      else if(attack&&key==='support_close_combat_attack_damage_+%_final_from_distance')onHit.closeCombat+=v
      else if(attack&&key==='ancestral_call_spirit_strike_interval_ms')onHit.ancestralInterval=v/1000
      else if(key==='support_multiple_damage_+%_final')more*=factor(v)
      else if(key==='support_overpower_damage_+%_final')more*=factor(v)
      else if(key==='support_deliberation_damage_+%_final')more*=factor(v)
      else if(/^support_(overpower|brink|fury)_hit_damage_stun_multiplier_\+%_final$/.test(key))stunMore*=factor(v)
      else if(key==='support_scattershot_skill_speed_+%_final')speedMore*=factor(v)
      else if(key==='support_auto_shotgun_attack_speed_+%_final')speedMore*=factor(v)
      else if(key==='support_auto_shotgun_damage_+%_final')more*=factor(v)
      else if(key==='support_auto_shotgun_projectile_count_+%_final'&&v===0)used=true
      else if(!/^supported_\w+_skill_gem_level_\+$/.test(key)){
        partial=true
        continue
      }
      used=true
    }
    if(!used||partial)ignored.push(s.name+(used?'（部分）':''))
  }
  return {more,speed,speedMore,critMore,bonus,noCrit,damage,gain,ignored,stunMore,penetration,igniteMods,onHit}
}

export function daggerPairIssue(weapon:string,hands:Profile['hands']){
  if(!weapon.includes('Dagger & Parrying Shield'))return
  if(hands.main?.category!=='匕首'||!(hands.parryingShield||hands.off?.category==='匕首'))
    return '需要匕首和招架盾（轻盾）或双持匕首。'
}

// A summon owns its attack. Only explicitly scoped bonuses and linked
// supports apply. Player weapons, attack modifiers and on-hit effects do not.
function summonHit(g:Link,p:Profile,level:number,actor:NonNullable<ReturnType<typeof minionAttack>>){
  const stat=(name:string)=>p.skillStats.get('召唤生物'+name+'%')??0
  const melee=!actor.radius,links=linkEffects(g,true,!melee)
  const base=summons.base[level-1]*actor.damage
  const low=Math.floor(base*(1-actor.spread)),high=Math.floor(base*(1+actor.spread))
  const buff=(key:string)=>p.skillStats.get(key+'%')??0
  const skill=skills.get(g.id)!,companion=skill.tags.includes('伙伴')
  const increased=stat('伤害')+buff('在场友军伤害')+(companion?buff('伙伴伤害'):0)+
    (skill.types.includes('CommandableMinion')&&skill.tags.includes('指令')?stat('指令伤害'):0)
  const more=links.more*factor(buff('巨型召唤物总增'))
  const weaponShare=(buff('友军获得主手伤害')+(companion?buff('伙伴获得主手伤害'):0))/100
  const ranges=elements.flatMap(element=>{
    const share=element==='物理'?100-actor.fire:element==='火焰'?actor.fire:0
    const gain=(share+links.gain[element]+(companion?buff('伙伴额外'+element):0))/100
    const scale=factor(increased+stat(element+'伤害'))*more*links.damage[element]
    const weapon=p.hands.main?.damage[element]
    const min=Math.round((low*gain+(weapon?.min??0)*weaponShare+(p.skillStats.get('召唤生物附加'+element+'下限')??0))*scale)
    const max=Math.round((high*gain+(weapon?.max??0)*weaponShare+(p.skillStats.get('召唤生物附加'+element+'上限')??0))*scale)
    return max?[{element,min,max}]:[]
  })
  const speed=stat('攻击速度')+(companion?buff('伙伴攻击速度'):0)+buff('在场友军攻击速度')+links.speed,speedMore=links.speedMore
  const rate=round(factor(speed)*speedMore/actor.time)
  const crit=links.noCrit?0:Math.min(100,actor.crit*factor(stat('暴击率'))*links.critMore)
  const criticalBonus=(summons.critBonus+links.bonus)*factor(stat('暴击伤害加成'))
  const {min,max}=sum(ranges),average=round((min+max)/2*(1+crit*criticalBonus/10000))
  const penetration=types(el=>elemental(el)?links.penetration:0)
  const stun=ranges.map(({element})=>{
    const mult=(melee?1.5:1)*(element==='物理'?1.5:1)*links.stunMore*factor(stat('眩晕积累'))
    return {element,mult,modifier:Math.round(mult*100)-100}
  })
  const hand={name:'' as const,extraLightning:0,crit,criticalBonus,min,max,average,ranges,accuracy:null,ignite:null,
    stun,localStun:0,penetration,lucky:false,physicalLucky:false}
  return {level,attack:true,hands:[hand],average,baseTime:actor.time,addedTime:0,time:rate?round(1/rate):null,
    rate,dps:round(average*rate),increased,multiplier:1,more,dualSpeed:0,dualDamage:0,withBoth:false,triggered:false,
    conversionText:actor.fire?[actor.fire+'% 物理转火焰']:[],igniteMods:links.igniteMods,ignored:links.ignored,speed,speedMore,melee,panelRate:rate,onHit:undefined,
    stunInc:0,stunMore:links.stunMore,rarity:0,allowElectrocute:false,canElectrocute:false,electrocuteDuration:1,
    noShock:true,noFreeze:true,canIgnite:false,noAilments:true,ammo:undefined,igniteSeconds:0,reason:null}
}

export function previewHit(g:Link,p:Profile,selection=0,ready=false,mode:'normal'|'ambush'|'impale'|'oilGround'='normal',consumeFrenzy=false){
  if(g.weaponSet&&g.weaponSet!==p.loadout.mode)p=skillProfile(g,p)
  const skill=skills.get(g.id)!,info=mechanics[g.id],level=effectiveLevel(g,p.skillStats)
  const part=partsOf(g.id)[selection]
  if(!part)return
  // Ambushing shares the primary multiplier. Keep the saved secondary part
  // index for Grasp of Darkness, which only explodes under separate conditions.
  const effect=part.effect
  const set=mode==='ambush'&&g.id==='BladeOfNightPlayer'&&!selection||mode==='oilGround'&&g.id==='OilGrenadePlayer'?info.sets[1]:part.set
  const actor=minionAttack(g.id)
  const attack=!!part.attack||!!actor,kind=attack?'攻击':'法术'
  const fail=(reason:string,weaponBlocked=false)=>({reason,level,attack,weaponBlocked} as const)
  if(actor)return level<1||level>summons.base.length?fail('召唤生物有效等级超出 1–40 级数据范围。'):summonHit(g,p,level,actor)
  if(skill.types.includes('Warcry')&&p.skillStats.get('无法使用战吼'))return fail('装备限制，无法使用战吼。')
  if(attack&&(skill.types.includes('Projectile')||set.flags.includes('base_is_projectile'))&&p.skillStats.get('无法使用投射物攻击'))return fail('装备限制，无法使用投射物攻击。')
  if(skill.types.includes('CrossbowAmmoSkill')&&(p.hands.main?.base==='特拉珊火炮'||p.skillStats.get('无法使用弹药')))return fail('战弩无法装填或发射弹药。')
  if(set.flags.includes('impales_are_spectral')&&mode!=='impale')
    return fail('潜行匕首不直接击中。在「战斗设置 → 技能连招」用后续攻击拔除灵体穿刺。')
  if(level<1||level>40)return fail('有效等级超出 1–40 级数据范围。')
  const {main,off,dual}=p.hands
  const weapons=attack?[main,...off?[off]:[]]:[]
  if(attack){
    if(skill.weapon==='Armoured Shield')return fail('盾牌攻击需要盾牌专属伤害规则。')
    const pairIssue=daggerPairIssue(skill.weapon,p.hands)
    if(pairIssue)return fail(pairIssue,true)
    const allowed=skill.weapon.split(', ')
    if(!main||!weaponTypes[main.category])return fail('需要先装备符合技能要求的主手武器。',true)
    if(skill.weapon&&weapons.some(w=>!allowed.includes(weaponTypes[w.category])&&!allowed.includes('Any Martial Weapon')&&
       !(dual&&allowed.includes('Dual Swords')&&w.category==='单手剑')&&
       !(dual&&allowed.includes('Dual Daggers')&&w.category==='匕首')&&
       !(allowed.includes('Dagger & Parrying Shield')&&w.category==='匕首'&&p.hands.main===w)))
      return fail('当前武器类型不符合技能要求。',true)
    if(weapons.some(w=>w.unknownElements.length))return fail('武器有未能区分类型的元素伤害，请核对各元素面板。')
    if(weapons.some(w=>!Object.keys(w.damage).length||w.criticalChance==null||!w.attacksPerSecond))
      return fail('需要武器伤害、暴击率和每秒攻击次数。')
  }
  const value=(key:string)=>skillValue(g,set,level,key,p.skillStats)
  // Required charge skills cannot produce this hit without consuming. For
  // optional spenders use this action's choice, never the recent-spend flag.
  const consumed=value('active_skill_requires_X_frenzy_charges')>0||
    consumeFrenzy&&skill.types.includes('SkillConsumesFrenzyChargesOnUse')
  const stat=(key:string)=>p.skillStats.get(key+'%')??0
  const readied=ready&&skill.types.includes('ReadiedSkill')
  const gems=socketed(g)
  const linked=(name:string,color:number)=>stat(name)*gems.filter(s=>s.color===color).length
  const links=linkEffects(g,attack,set.flags.includes('is_area_damage'))
  if(!p.skillStats.get('已达怒火上限'))links.speed+=links.onHit.belowMaxSpeed
  // Eviscerate hits separately with both weapons, but the snapshot omits the display flag.
  const withBoth=attack&&dual&&(g.id==='EvisceratePlayer'||set.flags.includes('display_skill_hits_with_both_weapons_when_dual_wielding'))
  const dualDamage=attack&&dual?value('active_skill_damage_+%_final_while_dual_wielding'):0
  const dualSpeed=attack&&dual?value('active_skill_attack_speed_+%_final_while_dual_wielding'):0
  const hasType=(type:string)=>skill.types.includes(type)
  const melee=isMelee(g.id,set)
  const speed=stat(kind+'速度')+stat('技能速度')+linked('绿色辅助技能速度',2)+links.speed+(attack?value('attack_speed_+%'):0)+
    (skill.tags.includes('图腾')?stat('图腾'+kind+'速度'):0)+
    (attack&&hasType('TotemsAreBallistae')?stat('弩炮攻击速度'):0)+
    (!attack&&hasType('Mark')?stat('印记施法速度'):0)+(!attack&&hasType('Curse')?stat('诅咒施法速度'):0)+
    (attack&&melee?stat('近战攻击速度'):0)+(hasType('Channel')?stat('引导技能速度'):0)+(hasType('Cold')&&!attack?stat('冰霜技能施法速度'):0)+
    (hasType('Lightning')?stat('闪电技能攻击与施法速度'):0)+(['Cold','Lightning','Fire'].some(hasType)?stat('元素技能攻击与施法速度'):0)
  const speedMore=factor(at(effect.attackSpeedMultiplier,level))*factor(value('supplementary_stat_container_attack_speed_+%_final'))*
    factor(dualSpeed)*links.speedMore*(attack?(set.label==='Ambushing'?factor(value('active_skill_attack_speed_+%_final')):1):factor(value('active_skill_cast_speed_+%_final')))
  // CN Blade of Night normal strikes match the mean weapon APS. Other
  // dual-wield actions retain their existing interval-based calibration.
  const meanRate=dual&&g.id==='BladeOfNightPlayer'&&set.label==='Normal Strikes'
  const baseTime=attack?at(info.attackTime,level)/1000||(meanRate
    ?weapons.length/weapons.reduce((n,w)=>n+w.attacksPerSecond!,0)
    :weapons.reduce((n,w)=>n+1/w.attacksPerSecond!,0)/weapons.length):skill.time
  const addedTime=attack?(set.addedAttackTimeMs??0)/1000:0
  const speedFactor=factor(speed)*speedMore
  const hasUsage=!part.triggered&&!set.flags.includes('display_statset_hide_usage_stats')
  let rawRate=hasUsage&&baseTime>0&&speedFactor>0?speedFactor/(baseTime+addedTime):0
  if(rawRate&&attack&&dual&&(stat('主手攻击速度')||stat('副手攻击速度'))){
    const rates=weapons.map((w,i)=>factor(speed+stat(i?'副手攻击速度':'主手攻击速度'))*speedMore/
      ((at(info.attackTime,level)/1000||1/w.attacksPerSecond!)+addedTime))
    rawRate=meanRate?(rates[0]+rates[1])/2:2/(1/rates[0]+1/rates[1])
  }
  // CN ammunition sample: Rapid Shot at 96 ms matches the displayed DPS.
  // Keep the millisecond interval for simulation, separate from the time label.
  const shotMs=attack&&hasType('CrossbowAmmoSkill')&&rawRate>0?Math.max(1,Math.round(1000/rawRate)):0
  const minimumMs=g.id==='WolfPouncePlayer'?value('skill_minimum_use_time_ms'):0
  const panelRate=shotMs?1000/shotMs:attack?round(minimumMs?Math.min(rawRate,1000/minimumMs):rawRate):rawRate
  const ammo=shotMs?magazine(g,p,level,shotMs/1000,speed,links.speedMore):undefined
  const time=shotMs?shotMs/1000:panelRate>0?(attack?round(1/panelRate):1/panelRate):null
  const projectile=set.flags.includes('base_is_projectile')||(!melee&&skill.types.includes('Projectile')&&selection===0)
  const boost=attack&&!!stat('先祖加持')
  const nature=!attack&&p.skillStats.has('风暴植物法术')&&(hasType('Storm')||hasType('Plant'))
  const fireSpell=!attack&&hasType('Fire')&&stat('火焰法术转混沌')
  const archon=!attack?stat('元素执政官'):0
  const bloodCost=(attack?stat('生命费用提供攻击物理'):stat('耗血法术伤害'))?usage(g,p,p.passiveState?.c??defaults,1).lifeCost:0
  const increased=stat('伤害')+stat('击中伤害')+stat(kind+'伤害')+(melee?stat('近战伤害'):0)+(projectile?stat('投射物伤害'):0)+
    (!attack&&bloodCost?stat('耗血法术伤害'):0)+(boost?stat('先祖加持攻击伤害'):0)+(attack&&p.hands.main?.category==='弓'&&p.skillStats.get('投射物速度提供弓伤害')?stat('投射物速度'):0)+
    (attack&&p.skillStats.get('法术伤害作用于攻击')?stat('法术伤害'):0)+
    (set.flags.includes('is_area_damage')?stat('范围伤害')+stat(kind+'范围伤害'):0)+
    (hasType('Channel')?stat('引导技能伤害'):0)+
    (!attack&&part.triggered?stat('触发法术伤害'):0)+(hasType('Grenade')?stat('榴弹伤害'):0)+
    (hasType('Herald')?stat('捷技能伤害'):0)+(skill.tags.includes('陷阱')?stat('陷阱伤害'):0)+linked('红色辅助伤害',1)+
    (skill.tags.includes('碎片')?stat('碎片技能伤害'):0)+(skill.tags.includes('图腾')?stat('图腾伤害'):0)+
    (skill.tags.includes('危害')?stat('危害伤害'):0)+
    (hasType('CreatesFissure')?stat('裂隙技能伤害'):0)+(hasType('TotemsAreBallistae')?stat('弩炮伤害'):0)+
    (hasType('Plant')?stat('植物技能伤害'):0)+(hasType('ShieldSkill')?stat('盾牌技能伤害'):0)+(hasType('Warcry')?stat('战吼伤害'):0)
  const multiplier=attack?at(part.attack,level):1
  const more=links.more*factor(dualDamage)*factor(stat('伤害总增'))*(attack?factor(stat('攻击伤害总增')):factor(stat('法术伤害总增')))*
    (projectile?factor(stat('投射物距离总增')):1)*(boost&&!hasType('Strike')?1.3:1)*(nature?1.5:1)*(!attack&&p.rows.find(r=>r.name==='能量护盾上限')?.value?factor(stat('完整献祭法术总增')):1)
  const conversion=types(e=>value('active_skill_base_physical_damage_%_to_convert_to_'+damageIds[e])/100)
  const converted=Object.values(conversion).reduce((n,v)=>n+v,0)
  if(converted>1)return fail('多重伤害转化比例需要额外核对。')
  const critBase=100+stat('额外暴击伤害加成')+stat(kind+'额外暴击伤害加成')+links.bonus+(skill.tags.includes('危害')?stat('危害暴击加成'):0)
  const critBonusInc=stat('暴击伤害加成')+stat(kind+'暴击伤害加成')+(hasType('TotemsAreBallistae')?stat('弩炮暴击伤害加成'):0)+
    (projectile?stat('投射物暴击伤害加成')+(p.hands.main?.category==='弓'?stat('箭矢暴击伤害'):0):0)+(readied?stat('就绪暴击伤害加成'):0)
  const flags=new Set([...set.flags,...socketed(g).flatMap(s=>mechanics[s.id].sets[0].flags)])
  const noElemental=!!p.skillStats.get('无元素异常')||flags.has('cannot_inflict_elemental_ailments')
  const noAilments=noElemental||flags.has('active_skill_never_freeze_shock_ignite')
  const allowElectrocute=!noElemental&&!flags.has('cannot_electrocute')
  const canElectrocute=allowElectrocute&&(flags.has('base_lightning_damage_can_electrocute')||stat('闪电可触电')>0)
  const electrocuteDuration=socketed(g).reduce((n,s)=>n*factor(at(mechanics[s.id].sets[0].stats['active_skill_electrocute_duration_+%_final'],1)),1)
  const canIgnite=!noAilments&&!flags.has('never_ignite')&&!p.skillStats.get('无法点燃')
  const burn=igniteStats(g,p,set,level,links.igniteMods)
  const noShock=noAilments||flags.has('never_shock')||!!p.skillStats.get('无法感电')
  const noFreeze=noAilments||flags.has('never_freeze')||!!p.skillStats.get('无法冻结')
  const rarity=stat('物品稀有度')
  const stunMore=links.stunMore*factor(value('active_skill_hit_damage_stun_multiplier_+%_final'))
  const stunInc=stat('眩晕积累')+(melee?stat('近战眩晕积累'):0)+(projectile?stat('投射物眩晕积累'):0)+stat('定身积累')+
    (hasType('TotemsAreBallistae')?stat('弩炮定身积累'):0)+(skill.tags.includes('图腾')?stat('图腾眩晕积累'):0)
  function hand(name:'主手'|'副手'|'',item?:Item){
    const category=item?(weaponClass[item.category]??item.category):''
    const local=name?p.equipment.handStats[name]:undefined
    const handStat=(key:string)=>name?stat(name+key):0
    const normalBonus=p.skillStats.get('固定暴击伤害加成%')??(critBase+handStat('额外暴击伤害加成'))*factor(critBonusInc+handStat('暴击伤害加成'))
    const lucky=!!(stat('击中幸运')||name&&stat(name+'伏击幸运')),physicalLucky=lucky||!!local?.get('物理幸运')||!!p.skillStats.get('物理幸运')
    let criticalBonus=p.skillStats.get('无暴击伤害加成')||local?.get('无暴击伤害加成')?0:normalBonus
    const pen=(el:string)=>stat(el+'穿透')+stat(kind+el+'穿透')+(name?p.equipment.weaponPenetration[name].get(el)??0:0)
    const penetration=types(el=>el==='物理'?0:pen(el)+(elemental(el)?pen('元素')+links.penetration:0))
    const baseCrit=(!attack&&stat('固定法术基础暴击率')?stat('固定法术基础暴击率'):item?.criticalChance??at(effect.critChance,level))+stat('基础暴击率')+stat(kind+'基础暴击率')+
      (hasType('Herald')?stat('捷技能基础暴击率'):0)
    const critInc=(!attack&&hasType('Bone')?stat('骨骸暴击率'):0)+stat('暴击率')+stat(kind+'暴击率')+handStat('暴击率')+linked('蓝色辅助暴击率',3)+(!attack&&hasType('Fire')?stat('火焰法术暴击率'):0)
    let crit=links.noCrit||p.skillStats.get('无法暴击')||flags.has('never_crit')?0:stat('必定暴击')?100:
      round(Math.max(0,Math.min(100,local?.get('固定暴击率%')??baseCrit*factor(critInc)*links.critMore)))
    if(crit>0&&p.skillStats.has('必然暴击重掷')){criticalBonus*=rerollBonus(crit);crit=100}
    const basis=elements.map(el=>{
      const amounts:Range[]=[]
      if(attack&&el==='物理'){
        const flat=Math.floor(bloodCost*stat('生命费用提供攻击物理')/100)+
          (name&&item?Math.floor(p.equipment.weaponAccuracy[name]*stat('武器命中提供附加物理')/100):0)
        if(flat)amounts.push({min:flat,max:flat})
      }
      if(item&&item.damage[el])amounts.push(item.damage[el]!)
      else if(!item&&part.spell.includes(el))amounts.push({min:value('spell_minimum_base_'+damageIds[el]+'_damage'),
        max:value('spell_maximum_base_'+damageIds[el]+'_damage')})
      if(attack&&item&&el==='冰霜'){
        const extra=levelColdHit(item,p.loadout.level)
        if(extra)amounts.push(extra)
      }
      if(attack&&melee&&el==='物理'&&p.skillStats.has('碎片物理下限'))
        amounts.push({min:p.skillStats.get('碎片物理下限')!,max:p.skillStats.get('碎片物理上限')!})
      if(attack&&p.skillStats.has('攻击附加'+el+'下限'))
        amounts.push({min:p.skillStats.get('攻击附加'+el+'下限')!,max:p.skillStats.get('攻击附加'+el+'上限')!})
      for(const a of p.equipment.added)if(a.scope===(attack?'attack':'spell')&&a.element===el)amounts.push({min:a.low!.value,max:a.high!.value})
      return sum(amounts)
    })
    const all=sum(basis)
    const skillPool=converted?basis.map((r,i)=>{
      const v=i===0?-converted:conversion[elements[i]]
      return {min:r.min+basis[0].min*v,max:r.max+basis[0].max*v}
    }):basis
    const pool=p.equipment.hasConversion||stat('全部转火焰')?convertGear(skillPool,stat,category):[...skillPool]
    if(g.id==='ShadowAssaultPlayer'&&selection===1&&p.skillStats.has('灵体幽影')){
      const chaos=elements.indexOf('混沌')
      pool[chaos]=sum([pool[chaos],pool[0]])
      pool[0]={min:0,max:0}
    }
    if(fireSpell){
      const fire=elements.indexOf('火焰'),chaos=elements.indexOf('混沌')
      pool[chaos]=sum([pool[chaos],pool[fire]])
      pool[fire]={min:0,max:0}
    }
    const elementalBase=sum(basis.slice(1,4))
    let extraLightning=0
    const ranges=elements.map((element,i)=>{
      const forbidden=(archon&&!elemental(element))||(elemental(element)&&p.skillStats.get('无法造成元素伤害'))||p.skillStats.get('无法造成'+element+'伤害')||
        (element!=='火焰'&&p.skillStats.get('仅火焰伤害'))
      const inc=increased+handStat('伤害')+stat(element+'伤害')+(attack?stat('攻击'+element+'伤害')+stat(category+'伤害'):0)+
        (elemental(element)?stat('元素伤害')+(attack?stat('攻击元素伤害'):0):0)
      const scale=forbidden?0:multiplier*factor(inc)*more*links.damage[element]*factor(value('active_skill_'+damageIds[element]+'_damage_+%_final'))*
        (attack?1:factor(stat('法术'+element+'伤害总增'))*factor(archon/4))
      // Convert physical damage once. "Gain as extra" uses the same unmodified pool
      // for each element so the result is independent of support order.
      const gainAll=links.gain[element]+value('non_skill_base_all_damage_%_to_gain_as_'+damageIds[element])+
        value('active_skill_base_all_damage_%_to_gain_as_'+damageIds[element])+stat('全部额外'+element)+
        stat(kind+'全部额外'+element)+(readied&&element==='物理'?stat('就绪额外物理'):0)+
        (consumed?stat('消耗狂怒球额外'+element):0)+(elemental(element)?stat('全部额外随机元素')/3:0)
      const gainPhys=stat('物理额外'+element)+stat(kind+'物理额外'+element)+value('active_skill_base_physical_damage_%_to_gain_as_'+damageIds[element])+
        (elemental(element)?local?.get('物理额外每种元素%')??0:0)
      const gainEle=stat('元素额外'+element)+stat(kind+'元素额外'+element)
      const gainCold=stat('冰霜额外'+element)
      const endpoint=(k:'min'|'max')=>(pool[i][k]+
        (all[k]*gainAll+basis[0][k]*gainPhys+basis[elements.indexOf('冰霜')][k]*gainCold+
          basis[elements.indexOf('闪电')][k]*stat('闪电额外'+element)+elementalBase[k]*gainEle)/100)*scale
      const display=(n:number)=>attack?Math.round(n):n
      // Round the complete lightning range per hand before taking its delta.
      if(element==='闪电'&&stat('对触电敌人物理额外闪电')){
        const gain=stat('对触电敌人物理额外闪电')/100
        const delta=(k:'min'|'max')=>display(endpoint(k)+basis[0][k]*gain*scale)-display(endpoint(k))
        extraLightning=(delta('min')+delta('max'))/2
      }
      return {element,min:display(endpoint('min')),max:display(endpoint('max')*(element==='闪电'?factor(stat('闪电伤害上限总增')):1))}
    }).filter(d=>d.max>0)
    const totals=sum(ranges)
    const min=Math.round(totals.min),max=Math.round(totals.max)
    // The crit roll applies to the whole hit. Round once per hand, after
    // summing its integer damage ranges, before averaging dual-wield hits.
    const expected=ranges.reduce((s,r)=>{
      const guaranteed=r.element==='物理'?physicalLucky:lucky
      const chance=Math.min(100,stat('击中幸运几率')+(r.element==='闪电'?stat('闪电幸运几率'):0))/100
      return s+rollMean(r,guaranteed)*(1-chance)+rollMean(r,true)*chance
    },0)*(1+crit/100*criticalBonus/100)
    const average=attack?round(expected):expected
    const accuracy=name?accuracyAt(p,name,melee,category==='弓类',flags.has('global_always_hit')):null
    const fire=ranges.find(r=>r.element==='火焰')
    const ignite=canIgnite&&fire?baseIgnite(fire,p.loadout.level,burn):null
    // The weapon suffix is local. Apply physical and melee bonuses independently.
    const localStun=name?p.equipment.weaponStun[name]+handStat('眩晕积累')+(category==='锤类'?stat('锤类眩晕积累'):0):0
    const stun=ranges.map(({element})=>{
      const mult=(melee?1.5:1)*(element==='物理'?1.5:1)*factor(stunInc+localStun)*stunMore
      return {element,mult,modifier:Math.round(mult*100+1e-8)-100}
    })
    return {name,extraLightning,crit,criticalBonus,min,max,average,ranges,accuracy,ignite,stun,localStun,penetration,lucky,physicalLucky}
  }
  const hands=attack?weapons.map((w,i)=>hand(i?'副手':'主手',w)):[hand('')]
  const average=attack?Math.round(hands.reduce((n,h)=>n+Math.round(h.average*100),0)/hands.length)/100:hands[0].average
  // Use panel precision for attacks. A conditional hit has no independent rate.
  const averageOnly=set.flags.includes('base_skill_show_average_damage_instead_of_dps')
  // Only the tooltip multiplies by displayed APS (64 ms → 15.63).
  // Combat uses panelRate at full precision to keep reloads aligned.
  const rate=time==null||averageOnly?null:shotMs?round(panelRate):panelRate
  const dps=rate==null?null:attack?round(average*rate*(withBoth?2:1)):average*rate
  const conversionText=elements.filter(e=>conversion[e]).map(e=>round(conversion[e]*100)+'% 物理转'+e)
  return {level,allowElectrocute,canElectrocute,electrocuteDuration,attack,hands,average,baseTime,addedTime,time,rate,dps,increased,multiplier,more,dualSpeed,dualDamage,withBoth,noShock,noFreeze,triggered:part.triggered,onHit:links.onHit,
    conversionText,igniteMods:links.igniteMods,igniteSeconds:burn.seconds,ammo,ignored:links.ignored,speed,speedMore,melee,panelRate,stunInc,stunMore,rarity,canIgnite,noAilments,reason:null}
}
