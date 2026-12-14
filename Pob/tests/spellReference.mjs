// Independent v0.5 reference for the six spells with verified base hit tables.
import {skills,socketed} from '../src/gems.ts'

export function spellHit(g,totals){
  const skill=skills.get(g.id),at=g.level-1
  if(!skill.hits||!skill.crit||!skill.time) return
  const [lo,hi,int]=skill.hits[g.level-skill.tier]
  const bonus=(key)=>totals.get(key+'%')??0
  const keys=['伤害','法术伤害',skill.element+'伤害']
  if(skill.element!=='混沌') keys.push('元素伤害')
  if(skill.types.includes('Projectile')) keys.push('投射物伤害')
  const inc=keys.reduce((total,name)=>total+bonus(name),0)
  let more=1,speed=bonus('施法速度')+bonus('技能速度'),speedMore=1,canCrit=true
  const ignored=[]
  for(const support of socketed(g)){
    const mod=support.spell
    if(!mod){ignored.push(support.name);continue}
    more*=1+mod.damageMore/100
    speed+=mod.speed
    speedMore*=1+mod.speedMore/100
    if(mod.noCrit) canCrit=false
  }
  const crit=canCrit?Math.max(0,Math.min(100,skill.crit[at]*(100+bonus('暴击率'))/100)):0
  const criticalBonus=100+bonus('暴击伤害加成')
  const factor=(1+inc/100)*more
  const average=(lo+hi)/2*factor*(1+crit/100*criticalBonus/100)
  const rate=(1+speed/100)*speedMore/skill.time
  return {lo,hi,int,inc,more,crit,criticalBonus,rate,speed,speedMore,average,dps:average*rate,ignored,keys}
}
