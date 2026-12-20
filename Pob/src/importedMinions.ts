import {isMagus,isZealot,skills,type SkillReference} from './gems.ts'
import {at,mechanics} from './mechanics.ts'
import {factor,mod,type Profile} from './battleRules.ts'
import summons from '../data/minions.json' with {type:'json'}

// PoB 868135ae, CalcActiveSkill.lua. For each minionLevelTable entry:
// round(1.25 * monsterAllyDamageTable[level] / monsterDamageTable[level], 2).
const scaling=[0.54,0.73,0.88,1.02,1.15,1.26,1.37,1.48,1.58,1.69,1.79,1.9,2.01,2.12,2.23,2.34,2.46,2.58,2.7,2.83,
  2.97,3.1,3.24,3.39,3.54,3.7,3.86,4.03,4.21,4.39,4.58,4.78,4.98,5.19,5.41,5.64,5.88,6.13,6.39,6.65]
const spells=new Map([['瘟疫','ContagionPlayer'],['精华吸取','EssenceDrainPlayer']])

export function importedMinion(r:SkillReference,p:Profile){
  if(!isMagus(r)&&!isZealot(r)||r.count===0)return
  const count=r.count??1
  const stat=(key:string)=>mod(p,'召唤生物'+key+'%')
  const speed=factor(stat('施法速度')+mod(p,'在场友军施法速度%'))
  const crit=(base:number)=>1+Math.min(100,base*factor(stat('暴击率')))*summons.critBonus*factor(stat('暴击伤害加成'))/10000
  const result={name:r.name,level:r.level,count,hits:0,raw:0,reason:'',ignored:[] as string[],
    element:isMagus(r)?'混沌' as const:'闪电' as const}
  const skip=(reason:string)=>({...result,reason})
  if(!speed)return skip('无法施法')
  if(isZealot(r)){
    if(!r.spark)return skip('请在技能页确认是否为电火花型')
    if(r.reserve===undefined||p.spirit.left<0)return skip('精魂保留未知或不足')
    const level=r.level+mod(p,'技能等级:')+mod(p,'技能等级:召唤生物')
    if(!r.level||!scaling[level-1])return skip('灵体有效等级超出 1–40')
    // VaalFlayedSpearLightningUltimatium_ / VaalZealotLightningSpark.
    // Type 3 interpolation from CalcTools.lua, actor level = 2 × gem level.
    const n=2*level-1
    const base=3.885209*2.8499999046326*(1+0.10000000149012*n)*1.017500000074506**n
    const mean=(Math.round(base*0.5)+Math.round(base*1.5))/2
    const hits=count*(r.hits??1)/Math.max(0.2,1.2/speed)
    const raw=mean*scaling[level-1]*factor(stat('伤害')+stat('闪电伤害')+mod(p,'在场友军伤害%'))*factor(mod(p,'巨型召唤物总增%'))*crit(7)*hits
    result.ignored=r.sockets.filter(s=>s!=='狂野碎片 I'&&s!=='穿透 I')
    return {...result,level,hits,raw,reason:'连续电火花，每次对首个目标命中 '+(r.hits??1)+' 次，未计新星与其他动作'}
  }
  if(!p.route.ids.includes(13174))return skip('未点科塔席家臣')
  if(!r.sockets.length)return skip('未镶嵌法术')
  // One shared cast cycle. Reapplying either debuff refreshes its duration.
  let time=0,hit=0,casts=0
  const dots=new Map<string,{damage:number,seconds:number}>()
  for(const [i,name] of r.sockets.entries()){
    const id=spells.get(name),level=r.levels?.[i]
    if(!id||!level)return skip('缺少可计算的法术或等级：'+name)
    const info=mechanics[id],stats=info.sets[0].stats,dot=info.sets.at(-1)!.stats
    time+=skills.get(id)!.time/speed
    const max=at(stats.spell_maximum_base_chaos_damage,level)
    if(max){
      casts++
      hit+=(at(stats.spell_minimum_base_chaos_damage,level)+max)/2*crit(at(info.critChance,level))
    }
    dots.set(id,{damage:at(dot.base_chaos_damage_to_deal_per_minute,level)/60,seconds:at(dot.base_skill_effect_duration,level)/1000})
  }
  const more=factor(15*dots.size)
  const dot=[...dots.values()].reduce((sum,d)=>sum+d.damage*Math.min(1,d.seconds/time),0)
  const raw=(hit/time+dot)*factor(stat('伤害')+stat('混沌伤害')+mod(p,'在场友军伤害%'))*factor(mod(p,'巨型召唤物总增%'))*more
  return {...result,raw,hits:casts/time,reason:'轮流施放，含击中及不叠加的持续伤害，假定魔力充足，未计扩散和腐蚀'}
}
