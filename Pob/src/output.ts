import {at,mechanics,minionAttack,partsOf,skillValue} from './mechanics.ts'
import {skills,socketed,type Link} from './gems.ts'
import {factor,mod,type Profile} from './battleRules.ts'

// Area relative to the unmodified skill. A melee reach or a projectile's
// travel distance does not determine the area it covers.
export function skillArea(g:Link,p:Profile,index:number,level:number,ready:boolean){
  const skill=skills.get(g.id)!,part=partsOf(g.id)[index]
  const radius=skillValue(g,part.set,level,'active_skill_base_area_of_effect_radius')
  if(!skill.types.includes('Area')&&!part.set.flags.includes('is_area_damage'))return null
  let inc=minionAttack(g.id)?mod(p,'召唤生物效果区域%'):mod(p,'范围效果%')+mod(p,'效果区域%')+mod(p,part.attack?'攻击范围效果%':'法术范围效果%')+
    skillValue(g,part.set,level,'base_skill_area_of_effect_+%')
  if(skill.types.includes('Slam'))inc+=mod(p,'猛击范围效果%')
  if(skill.types.includes('Grenade'))inc+=mod(p,'榴弹范围效果%')
  if(skill.tags.includes('剑类'))inc+=mod(p,'剑类范围效果%')
  if(skill.types.includes('Warcry'))inc+=mod(p,'战吼范围效果%')
  if(part.set.label==='Sand Disks')inc+=mod(p,'沙盘范围效果%')
  if(skill.tags.includes('旗帜'))inc+=mod(p,'旗帜范围效果%')
  if(skill.tags.includes('诅咒'))inc+=mod(p,'诅咒范围效果%')
  if(ready&&skill.types.includes('ReadiedSkill'))inc+=mod(p,'就绪范围效果%')
  let more=1
  for(const s of socketed(g)){
    const stats=mechanics[s.id].sets[0].stats
    if(s.id.startsWith('SupportMagnifiedAreaPlayer'))inc+=at(stats['base_skill_area_of_effect_+%'],1)
    more*=factor(at(stats['support_concentrated_effect_skill_area_of_effect_+%_final'],1))
  }
  const scale=factor(inc)*more
  return {scale,radius:radius>0?areaRadius(radius,scale):null}
}
export const areaRadius=(base:number,scale:number)=>Math.floor(base*Math.sqrt(scale)+1e-8)/10
export const areaText=(scale:number|null)=>scale==null?'—':Math.round(scale*10000)/100+'%'

export function percent(from:number,to:number){
  return from>0&&Number.isFinite(from)&&Number.isFinite(to)?100*(to/from-1):null
}
export function weighted(entries:[number|null,number][]){
  let sum=0,weight=0
  for(const [value,w] of entries)if(value!=null&&Number.isFinite(value)&&w>0){
    sum+=value*w
    weight+=w
  }
  return weight?sum/weight:null
}
export function areaChange(from:number|null,to:number|null){
  return {from,to,percent:from!=null&&to!=null?percent(from,to):null}
}
export function outputGain(dps:number|null,area:number|null,areaWeight:number){
  if(areaWeight===0)return dps
  if(areaWeight===100)return area
  return weighted([[dps,100-areaWeight],[area,areaWeight]])
}
