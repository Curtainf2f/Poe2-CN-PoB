import {skills,socketed,type Link} from './gems.ts'
import {elements,damageIds,type Element} from './affixes.ts'
import {weaponTypes,type Item} from './equipment.ts'
import {round,type character} from './character.ts'
import {at,combat,effectiveLevel,mechanics,partsOf,skillValue} from './mechanics.ts'

type Profile=ReturnType<typeof character>
type Range={min:number,max:number}
const sum=(ranges:Range[])=>ranges.reduce((n,r)=>({min:n.min+r.min,max:n.max+r.max}),{min:0,max:0})
const factor=(n:number)=>Math.max(0,1+n/100)
const types=(fn:(el:Element)=>number)=>Object.fromEntries(elements.map(el=>[el,fn(el)])) as Record<Element,number>
const elemental=(e:Element)=>e!=='物理'&&e!=='混沌'

export function hitChance(rating:number,distance:number,evasion:number){
  const falloff=Math.min(1,Math.max(0,distance-2)/(9-2))
  const adjusted=Math.floor(rating*(100+falloff*combat.maxDistancePenalty)/100)
  if(!adjusted)return 5
  return Math.min(100,Math.max(5,Math.round(125*adjusted/(adjusted+0.3*evasion))))
}

// Same-level normal enemy, with two sample distances as in the CN skill panel.
function accuracyAt(p:Profile,hand:'主手'|'副手',melee:boolean){
  const dex=p.rows.find(r=>r.name==='敏捷')!.value
  const base=(p.loadout.level-1)*combat.accuracyPerLevel+dex*6
  const flat=(p.skillStats.get('命中值')??0)+p.equipment.weaponAccuracy[hand]
  const increased=p.skillStats.get('命中值%')??0
  const rating=Math.max(0,Math.floor((base+flat)*(100+increased)/100))
  const evasion=combat.evasion[p.loadout.level-1]
  const chances=[0,melee?2.3:9].map(distance=>({distance,chance:hitChance(rating,distance,evasion)}))
  return {rating,chances}
}

function baseIgnite(fire:Range,level:number){
  const threshold=combat.threshold[level-1]
  const magnitude=(n:number)=>Math.round(n*combat.igniteChance/threshold)
  const perSecond=(n:number)=>round(n*combat.ignitePercentPerMinute/6000)
  return {low:magnitude(fire.min),high:magnitude(fire.max),min:perSecond(fire.min),max:perSecond(fire.max)}
}

function linkEffects(g:Link,attack:boolean,areaHit:boolean){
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
    let used=false,partial=false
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
        'exposure_effect_+%'].includes(key))used=true // Applied by the encounter, never to the panel.
      else if(key==='base_critical_strike_multiplier_+')bonus+=v
      else if(key==='support_critical_damage_critical_strike_chance_+%_final')critMore*=factor(v)
      else if(key==='support_multiple_damage_+%_final')more*=factor(v)
      else if(key==='support_overpower_damage_+%_final')more*=factor(v)
      else if(/^support_(overpower|brink|fury)_hit_damage_stun_multiplier_\+%_final$/.test(key))stunMore*=factor(v)
      else if(key==='support_scattershot_skill_speed_+%_final')speedMore*=factor(v)
      else if(!/^supported_\w+_skill_gem_level_\+$/.test(key)){
        partial=true
        continue
      }
      used=true
    }
    if(!used||partial)ignored.push(s.name+(used?'（部分）':''))
  }
  return {more,speed,speedMore,critMore,bonus,noCrit,damage,gain,ignored,stunMore,penetration}
}

export function previewHit(g:Link,p:Profile,selection=0){
  const skill=skills.get(g.id)!,info=mechanics[g.id],level=effectiveLevel(g,p.skillStats)
  const part=partsOf(g.id)[selection]
  if(!part)return
  const {set,effect}=part
  const attack=!!part.attack,kind=attack?'攻击':'法术'
  const fail=(reason:string)=>({reason,level,attack} as const)
  if(level<1||level>40)return fail('有效等级超出 1–40 级数据范围。')
  const {main,off,dual}=p.hands
  const weapons=attack?[main,...off?[off]:[]]:[]
  if(attack){
    if(skill.weapon==='Armoured Shield')return fail('盾牌攻击需要盾牌专属伤害规则。')
    const allowed=skill.weapon.split(', ')
    if(!main||!weaponTypes[main.category])return fail('需要先装备符合技能要求的主手武器。')
    if(skill.weapon&&weapons.some(w=>!allowed.includes(weaponTypes[w.category])&&!allowed.includes('Any Martial Weapon')&&
       !(dual&&allowed.includes('Dual Swords')&&w.category==='单手剑')&&
       !(dual&&allowed.includes('Dual Daggers')&&w.category==='匕首')&&
       !(allowed.includes('Dagger & Parrying Shield')&&w.category==='匕首'&&p.hands.main===w)))
      return fail('当前武器类型不符合技能要求。')
    if(weapons.some(w=>w.unknownElements.length))return fail('武器有未能区分类型的元素伤害，请核对各元素面板。')
    if(weapons.some(w=>!Object.keys(w.damage).length||w.criticalChance==null||!w.attacksPerSecond))
      return fail('需要武器伤害、暴击率和每秒攻击次数。')
  }
  const value=(key:string)=>skillValue(g,set,level,key)
  const stat=(key:string)=>p.skillStats.get(key+'%')??0
  const links=linkEffects(g,attack,set.flags.includes('is_area_damage'))
  const withBoth=attack&&dual&&set.flags.includes('display_skill_hits_with_both_weapons_when_dual_wielding')
  const dualDamage=attack&&dual?value('active_skill_damage_+%_final_while_dual_wielding'):0
  const dualSpeed=attack&&dual?value('active_skill_attack_speed_+%_final_while_dual_wielding'):0
  const speed=stat(kind+'速度')+stat('技能速度')+links.speed+(attack?value('attack_speed_+%'):0)
  const speedMore=factor(at(effect.attackSpeedMultiplier,level))*factor(value('supplementary_stat_container_attack_speed_+%_final'))*
    factor(dualSpeed)*links.speedMore*(attack?1:factor(value('active_skill_cast_speed_+%_final')))
  const baseTime=attack?at(info.attackTime,level)/1000||weapons.reduce((n,w)=>n+1/w.attacksPerSecond!,0)/weapons.length:skill.time
  const addedTime=attack?(set.addedAttackTimeMs??0)/1000:0
  const speedFactor=factor(speed)*speedMore
  const hasUsage=!part.triggered&&!set.flags.includes('display_statset_hide_usage_stats')
  const rawRate=hasUsage&&baseTime>0&&speedFactor>0?speedFactor/(baseTime+addedTime):0
  // The CN panel uses a two-decimal attack rate for both time and DPS.
  const panelRate=attack?round(rawRate):rawRate
  const time=panelRate>0?(attack?round(1/panelRate):1/panelRate):null
  const melee=(skill.types.includes('Melee')||set.flags.includes('attack_is_melee_override'))&&!set.flags.includes('attack_is_not_melee_override')
  const projectile=set.flags.includes('base_is_projectile')||(!melee&&skill.types.includes('Projectile')&&selection===0)
  const increased=stat('伤害')+stat('击中伤害')+stat(kind+'伤害')+(melee?stat('近战伤害'):0)+(projectile?stat('投射物伤害'):0)+
    (set.flags.includes('is_area_damage')?stat('范围伤害'):0)+(skill.tags.includes('剑类')?stat('剑类伤害'):0)+
    (skill.weapon==='Bow'?stat('弓类伤害'):0)
  const multiplier=attack?at(part.attack,level):1
  const more=links.more*factor(dualDamage)*factor(stat('伤害总增'))*(attack?factor(stat('攻击伤害总增')):factor(stat('法术伤害总增')))
  const conversion=types(e=>value('active_skill_base_physical_damage_%_to_convert_to_'+damageIds[e])/100)
  const converted=Object.values(conversion).reduce((n,v)=>n+v,0)
  if(converted>1)return fail('多重伤害转化比例需要额外核对。')
  const criticalBonus=(100+stat('额外暴击伤害加成')+links.bonus)*factor(stat('暴击伤害加成')+stat(kind+'暴击伤害加成'))
  const flags=new Set([...set.flags,...socketed(g).flatMap(s=>mechanics[s.id].sets[0].flags)])
  const noAilments=flags.has('cannot_inflict_elemental_ailments')||flags.has('active_skill_never_freeze_shock_ignite')
  const canIgnite=!noAilments&&!flags.has('never_ignite')
  const noShock=noAilments||flags.has('never_shock')
  const rarity=stat('物品稀有度')
  const stunMore=links.stunMore*factor(value('active_skill_hit_damage_stun_multiplier_+%_final'))
  const stunInc=stat('眩晕积累')+(melee?stat('近战眩晕积累'):0)
  function hand(name:'主手'|'副手'|'',item?:Item){
    const pen=(el:string)=>stat(el+'穿透')+stat(kind+el+'穿透')+(name?p.equipment.weaponPenetration[name].get(el)??0:0)
    const penetration=types(el=>el==='物理'?0:pen(el)+(elemental(el)?pen('元素')+links.penetration:0))
    const baseCrit=item?.criticalChance??at(effect.critChance,level)
    const crit=links.noCrit?0:round(Math.max(0,Math.min(100,(baseCrit+stat('基础暴击率'))*factor(stat('暴击率')+stat(kind+'暴击率'))*links.critMore)))
    const basis=elements.map(el=>{
      const amounts:Range[]=[]
      if(item&&item.damage[el])amounts.push(item.damage[el]!)
      else if(!item&&part.spell.includes(el))amounts.push({min:value('spell_minimum_base_'+damageIds[el]+'_damage'),
        max:value('spell_maximum_base_'+damageIds[el]+'_damage')})
      for(const a of p.equipment.added)if(a.scope===(attack?'attack':'spell')&&a.element===el)amounts.push({min:a.low!.value,max:a.high!.value})
      return sum(amounts)
    })
    const all=sum(basis)
    const ranges=elements.map((element,i)=>{
      const inc=increased+stat(element+'伤害')+(elemental(element)?stat('元素伤害')+(attack?stat('攻击元素伤害'):0):0)
      const scale=multiplier*factor(inc)*more*links.damage[element]*factor(value('active_skill_'+damageIds[element]+'_damage_+%_final'))
      // Convert physical damage once. "Gain as extra" uses the same unmodified pool
      // for each element so the result is independent of support order.
      const endpoint=(k:'min'|'max')=>(basis[i][k]+basis[0][k]*(element==='物理'?-converted:conversion[element])+
        all[k]*(links.gain[element]+value('non_skill_base_all_damage_%_to_gain_as_'+damageIds[element]))/100)*scale
      const display=(n:number)=>attack?Math.round(n):n
      return {element,min:display(endpoint('min')),max:display(endpoint('max'))}
    }).filter(d=>d.max>0)
    const totals=sum(ranges)
    const min=Math.round(totals.min),max=Math.round(totals.max)
    // The crit roll applies to the whole hit. Round once per hand, after
    // summing its integer damage ranges, before averaging dual-wield hits.
    const expected=(totals.min+totals.max)/2*(1+crit/100*criticalBonus/100)
    const average=attack?round(expected):expected
    const accuracy=name?accuracyAt(p,name,melee):null
    const fire=ranges.find(r=>r.element==='火焰')
    const ignite=canIgnite&&fire?baseIgnite(fire,p.loadout.level):null
    // The weapon suffix is local. Apply physical and melee bonuses independently.
    const localStun=name?p.equipment.weaponStun[name]:0
    const stun=ranges.map(({element})=>{
      const mult=(melee?1.5:1)*(element==='物理'?1.5:1)*factor(stunInc+localStun)*stunMore
      return {element,mult,modifier:Math.round(mult*100+1e-8)-100}
    })
    return {name,crit,criticalBonus,min,max,average,ranges,accuracy,ignite,stun,localStun,penetration}
  }
  const hands=attack?weapons.map((w,i)=>hand(i?'副手':'主手',w)):[hand('')]
  const average=attack?Math.round(hands.reduce((n,h)=>n+Math.round(h.average*100),0)/hands.length)/100:hands[0].average
  // Use panel precision for attacks. A conditional hit has no independent rate.
  const averageOnly=set.flags.includes('base_skill_show_average_damage_instead_of_dps')
  const rate=time==null||averageOnly?null:panelRate
  const dps=rate==null?null:attack?round(average*rate*(withBoth?2:1)):average*rate
  const conversionText=elements.filter(e=>conversion[e]).map(e=>round(conversion[e]*100)+'% 物理转'+e)
  return {level,attack,hands,average,baseTime,addedTime,time,rate,dps,increased,multiplier,more,dualDamage,withBoth,noShock,triggered:part.triggered,
    conversionText,ignored:links.ignored,speed,speedMore,melee,panelRate,stunInc,stunMore,rarity,canIgnite,noAilments,reason:null}
}
