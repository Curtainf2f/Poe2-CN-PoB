import data from '../data/monsters.json' with {type:'json'}
import {combat} from './mechanics.ts'

export const bosses=data.bosses
export const grades=['普通','魔法','稀有','传奇']
export const models=['普通怪物','魔法怪物','稀有怪物','传奇怪物','地图首领','巅峰首领']
export const levelBoss='同级首领'
export const resKeys=['fire','cold','lightning','chaos'] as const
export const damageTypes=['火焰','冰霜','闪电','混沌'] as const
export const monsterFields={
  level:['怪物等级',1,100],power:['每只威力',0.1,100],
  life:['生命',1,1e12],shield:['能量护盾',0,1e12],
  armour:['护甲',0,1e9],evasion:['闪避值',0,1e9],
  threshold:['异常阈值',1,1e10],poise:['晕眩、冻结与触电阈值',1,1e10],
  fire:['火焰抗性 %',-200,300],cold:['冰霜抗性 %',-200,300],
  lightning:['闪电抗性 %',-200,300],chaos:['混沌抗性 %',-200,300]
} as const
export type Field=keyof typeof monsterFields
export const fields=Object.keys(monsterFields) as Field[]
const auto=Object.fromEntries(fields.map(k=>[k,null])) as Record<Field,number|null>
export const monsterDefaults={
  ...auto,grade:0,model:'',targets:1,distance:0,moving:false,electrocuted:false,broken:false,
  exposeFire:false,exposeCold:false,exposeLightning:false,exposure:30,disableAutoExposure:false,
  extraPhysical:0,lessDamage:0
}
export type MonsterSettings=typeof monsterDefaults
export const monsterKey='poe2-cn-monster-v1'
export const bossName=(b:typeof bosses[number])=>b.name+(b.form?' · '+b.form:'')
const powers=[1,2,5,20]
export const monsterPower=(c:MonsterSettings)=>c.power??powers[c.grade]

export function preset(model:string,grade=0):MonsterSettings{
  if(model==='map'||model==='pinnacle'||bosses.some(b=>b.key===model))
    return {...monsterDefaults,model,grade:3}
  return {...monsterDefaults,grade:grades[grade]?grade:0}
}

export function monsterSettings(source:unknown){
  if(!source||typeof source!=='object')return monsterDefaults
  const v=source as Record<string,unknown>
  const c=preset(typeof v.model==='string'?v.model:'',typeof v.grade==='number'?v.grade:0)
  for(const k of fields){
    const [,min,max]=monsterFields[k],n=v[k]
    if(typeof n==='number'&&n>=min&&n<=max)c[k]=k==='power'?n:Math.round(n)
  }
  for(const k of ['moving','electrocuted','broken','exposeFire','exposeCold','exposeLightning','disableAutoExposure'] as const)c[k]=v[k]===true
  for(const k of ['targets','distance','exposure','extraPhysical','lessDamage'] as const){
    const n=v[k]
    if(typeof n==='number'&&n>=(k==='targets'?1:0)&&n<=(k==='extraPhysical'?75:100))
      c[k]=k==='distance'?n:Math.round(n)
  }
  return c
}

export type Scene='boss'|'mapping'
export const scenes={boss:'首领战',mapping:'刷图'}
export const mappingTargets=5
export function mappingSettings(source:unknown){
  const c=monsterSettings(source)
  const count=(source as Partial<MonsterSettings>)?.targets
  return {...c,model:'',grade:c.grade<3?c.grade:0,
    targets:Number.isFinite(count)?Math.max(1,Math.min(100,Math.round(count!))):mappingTargets}
}

// Legacy saves used conditions for the boss even when old target counts remained.
export function bossSettings(source:unknown){
  const c=monsterSettings(source)
  return {...c,grade:3,targets:1}
}

// Profiles use effective monster levels, not area or item levels. Named forms
// replace generic boss stats. Never infer a damage resistance from rarity.
export function resolveMonster(playerLevel:number,c:MonsterSettings){
  const boss=bosses.find(b=>b.key===c.model)
  const map=c.model==='map',pinnacle=c.model==='pinnacle'
  const stage=boss?.stage??(map?'地图':pinnacle?'巅峰':'')
  const name=boss?bossName(boss):map?models[4]:pinnacle?models[5]:c.grade===3&&!c.level?levelBoss:models[c.grade]
  const autoLevel=boss?.level??(pinnacle?82:map?80:Math.min(85,playerLevel))
  const level=c.level||autoLevel,i=level-1,grade=c.grade
  const ele=pinnacle?50:map?30:0
  const [fire,cold,lightning,chaos]=boss?.res??[ele,ele,ele,0]
  const baseLife=data.life[i]*(boss?.life??100)/100
  const poiseMult=stage==='地图'?3.13:stage==='巅峰'?9.38:1
  const suggested={
    level:autoLevel,power:powers[grade],
    life:Math.round(baseLife*(100+data.lifeMore[grade])/100),
    shield:Math.round(baseLife*(boss?.shield??0)*(100+data.shieldMore[grade])/10000),
    armour:Math.round(combat.armour[i]*(100+(boss?.armour??0))/100),
    evasion:Math.round(combat.evasion[i]*(100+(boss?.evasion??0))/100),
    threshold:combat.threshold[i],poise:Math.floor(combat.poise[i]*(100+data.poiseMore[grade])/100*poiseMult),
    fire,cold,lightning,chaos
  }
  const values={...suggested}
  for(const k of fields)if(c[k]!=null)values[k]=c[k]
  const exposure=c.exposure*(100+data.exposureMore[grade])/100
  const resist={
    火焰:Math.min(75,values.fire-(c.exposeFire?exposure:0)),
    冰霜:Math.min(75,values.cold-(c.exposeCold?exposure:0)),
    闪电:Math.min(75,values.lightning-(c.exposeLightning?exposure:0)),
    混沌:Math.min(75,values.chaos)
  }
  return {...values,level,name,stage,boss,grade,suggested,exposure,resist,
    armour:c.broken?0:values.armour,lifeMore:data.lifeMore[grade],poiseMult,
    poiseMore:data.poiseMore[grade],exposureMore:data.exposureMore[grade]}
}

// Penetration only changes positive resistance for the hit, after the cap.
export const hitResistance=(resist:number,pen:number)=>resist-Math.min(Math.max(0,resist),Math.max(0,pen))

// Steady throughput equivalent. Bleeding and poison bypass ES, direct chaos depletes it twice as fast.
export function timeToKill(life:number,shield:number,total:number,bypass:number,chaos:number){
  if(total<=0)return null
  const shieldDps=total-bypass+chaos
  if(!shield)return life/total
  if(shieldDps<=0)return life/bypass
  const delay=shield/shieldDps
  if(bypass*delay>=life)return life/bypass
  return delay+(life-bypass*delay)/total
}
