import alternate from '../data/passiveQuality.json' with {type:'json'}
import raw from '../data/mechanics.json' with {type:'json'}
import {enabledIn,grants,reservation,skills,socketed,type Link,type Loadout} from './gems.ts'
import summons from '../data/minions.json' with {type:'json'}
import {elements,damageIds,type Element} from './affixes.ts'

type Series=number|number[]
export type StatSet={label:string,stats:Record<string,Series>,flags:string[],baseMultiplier?:Series,addedAttackTimeMs?:number}
type Effect={sets:StatSet[],baseMultiplier?:Series,attackSpeedMultiplier?:Series,critChance?:Series,cooldown?:Series}
type GemInfo=Effect&{Mana?:Series,ManaPerMinute?:Series,Life?:Series,Rage?:Series,RagePerMinute?:Series,
  attackTime?:Series,storedUses?:Series,quality:Record<string,number>,extra:(Effect&{id:string})[],lines?:[string,string[]][]}
export const mechanics=raw.gems as unknown as Record<string,GemInfo>
export const combat=raw.combat
export const minionAttack=(id:string)=>Object.hasOwn(summons.attacks,id)?summons.attacks[id as keyof typeof summons.attacks]:undefined
export function groupReservation(g:Link,mods:Map<string,number>){
  const skill=skills.get(g.id)
  const types=skill?.types??grants.get(g.id)!.types
  const minion=types.includes('Minion')
  const efficiency=(types.includes('Meta')?mods.get('元技能保留效能%')??0:0)+(mods.get('精魂保留效能%')??0)+(minion?mods.get('召唤生物保留效能%')??0:0)+
    (types.includes('Herald')?mods.get('捷技能保留效能%')??0:0)
  const quality=qualityStat(g,'base_reservation_efficiency_+%',mods)
  const baseEfficiency=Math.trunc((skill?.efficiency??0)*g.quality)
  const less=minion?0:(mods.get('非召唤保留效能总降%')??0)/100
  const companion=types.includes('Companion')||types.includes('CreatesCompanion')
  const rate=(1-less)*(1+(mods.get(companion?'伙伴保留效能总增%':'非伙伴保留效能总增%')??0)/100)
  const discount=types.includes('Buff')&&types.includes('Persistent')?mods.get('持续增益保留总降%')??0:0
  return reservation(g,minion&&skill?effectiveLevel(g,mods):g.level,(Math.trunc(quality)+efficiency)*rate-baseEfficiency,discount)
}
export function at(s:Series|undefined,level:number){return (Array.isArray(s)?s[level-1]:s)??0}
// Persistent support buffs are global while their host is active. Different
// hosts reserve Spirit separately but grant only the strongest copy.
export function applyReservationSupports(loadout:Loadout,stats:Map<string,number>,sign:1|-1=1,granted:Link[]=[]){
  let precision=0,clarity=0
  for(const group of [...loadout.groups,...granted]){
    if(!enabledIn(group,loadout.mode))continue
    for(const id of group.supports){
      const values=mechanics[id]?.sets[0]?.stats
      if(!values)continue
      precision=Math.max(precision,at(values['support_precision_accuracy_rating_+%'],1))
      clarity=Math.max(clarity,at(values['support_clarity_mana_regeneration_rate_+%'],1))
    }
  }
  if(precision)stats.set('命中值%',(stats.get('命中值%')??0)+sign*precision)
  if(clarity)stats.set('魔力再生率%',(stats.get('魔力再生率%')??0)+sign*clarity)
}
const qualityTable:Record<string,Record<string,number>>=alternate.quality
type Modifiers=ReadonlyMap<string,number>
// The saved group is the key for reservations, duplicate skills and rotations.
// Resolve bonuses on the casting set without changing that key or its gem.
export function effectiveQuality(g:Link,mods?:Modifiers){
  return g.quality+(mods?.get('技能品质')??0)
}
export function extraQuality(g:Link,mods?:Modifiers){
  return mods?.has('技能额外品质')?qualityTable[g.id]:undefined
}
export function qualityStat(g:Link,key:string,mods?:Modifiers){
  const per=(mechanics[g.id]?.quality[key]??0)+(extraQuality(g,mods)?.[key]??0)
  return per*effectiveQuality(g,mods)
}
export function skillValue(g:Link,set:StatSet,level:number,key:string,mods?:Modifiers){
  const total=at(set.stats[key],level)+qualityStat(g,key,mods)
  return key==='number_of_chains'?Math.floor(total):total
}
export function effectiveLevel(g:Link,mods:Map<string,number>){
  const s=skills.get(g.id)!
  let level=g.level+(mods.get('技能等级:')??0)
  for(const [i,key] of ['Strength','Dexterity','Intelligence'].entries())
    if(s.attributes[i]>0)level+=mods.get('需求技能等级:'+key)??0
  if(!s.tags.includes('元素')&&s.tags.some(t=>['火焰','冰霜','闪电'].includes(t)))level+=mods.get('技能等级:元素')??0
  for(const tag of s.tags){
    level+=mods.get('技能等级:'+tag)??0
    if(s.tags.includes('法术')&&elements.includes(tag as Element))level+=mods.get('技能等级:'+tag+'法术')??0
  }
  return level+supportLevels(g)
}
export function supportLevels(g:Pick<Link,'supports'>){
  let level=0
  for(const support of socketed(g))for(const [key,value] of Object.entries(mechanics[support.id].sets[0].stats))
    if(/^supported_\w+_skill_gem_level_\+$/.test(key))level+=at(value,1)
  return level
}
const translated:Record<string,string>={Base:'基本',Projectile:'投射物',Projectiles:'投射物',Explosion:'爆炸',Impact:'冲击',
  Strike:'打击',Strikes:'打击',Fissures:'裂缝',Aftershock:'余震',Shockwave:'震波',Eruption:'喷发','Charged Blades':'充能之刃',
  'Readied Spin':'就绪回旋','Sand Disks':'沙盘','Damage over Time':'持续伤害', 'Final Strike':'最后一击',
  'Normal Strikes':'普通打击','Shade Dash':'幽影冲刺','Virulent Burst':'剧毒爆发',
  Standard:'标准',Stealth:'潜行',Beam:'光束',Wave:'波动','War Banner':'战旗'}
export type Part={name:string,set:StatSet,effect:Effect,triggered:boolean,attack?:Series,spell:Element[]}
// The snapshot does not change during a session. Each rotation reads a part
// many times (per hand, target and affix); only its level-dependent values vary.
const partCache=new Map<string,readonly Part[]>()
export function isMelee(id:string,set:StatSet){
  return (skills.get(id)!.types.includes('Melee')||set.flags.includes('attack_is_melee_override'))&&!set.flags.includes('attack_is_not_melee_override')
}
export function partsOf(id:string):readonly Part[]{
  const cached=partCache.get(id)
  if(cached)return cached
  const info=mechanics[id],skill=skills.get(id)!
  const parts:Part[]=[]
  const summon=minionAttack(id)
  if(summon){
    const name=summon.radius?'投掷火焰炸弹':'普通攻击'
    const set:StatSet={label:name,stats:{active_skill_base_area_of_effect_radius:summon.radius,
      'active_skill_base_physical_damage_%_to_convert_to_fire':summon.fire},flags:summon.radius?['is_area_damage']:[]}
    parts.push({name,set,effect:info,triggered:false,spell:[]})
  }
  for(const effect of [info,...info.extra])for(const [i,set] of effect.sets.entries()){
    const spell=elements.filter(el=>set.stats['spell_minimum_base_'+damageIds[el]+'_damage']!=null&&
      at(set.stats['spell_maximum_base_'+damageIds[el]+'_damage'],skill.tier)>0)
    if(id==='EarthrendPlayer'&&effect===info&&i===1)continue // Display the actual triggered blade instead.
    const attack=set.baseMultiplier??(!i?effect.baseMultiplier:undefined)
    if(!attack&&!spell.length||set.flags.includes('base_deal_no_damage')||['Damage over Time','Ignited Ground','Wall','Blood Ground'].includes(set.label))continue
    const name=translated[set.label]??(set.label===skill.en?'基本':set.label)
    parts.push({name,set,effect,triggered:effect!==info&&skill.weapon!=='Crossbow',attack,spell})
  }
  partCache.set(id,parts)
  return parts
}
export const gemLines=(id:string)=>mechanics[id].lines?.flatMap(([title,lines])=>[title,...lines])??[]
export function statLines(id:string,level:number){
  const info=mechanics[id]
  const lines:string[]=[]
  for(const group of [info,...info.extra]) for(const set of group.sets){
    const rows=Object.entries(set.stats).map(([key,val])=>key+' = '+at(val,level))
    if(rows.length||set.flags.length)lines.push('〔'+set.label+'〕',...rows,...set.flags)
  }
  if(Object.keys(info.quality).length)lines.push('〔每 1% 品质〕',...Object.entries(info.quality).map(([k,n])=>k+' = '+n))
  return lines
}
