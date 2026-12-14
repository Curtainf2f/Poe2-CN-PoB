import {assessSwap,baseline,type Assessment} from './assessment.ts'
import {elements,type Element} from './affixes.ts'
import {mitigatedPhysical} from './battle.ts'
import {clamp,cooldownRecovery,factor,mod,row,type Profile} from './battleRules.ts'
import {previewHit} from './damage.ts'
import {skills,type Loadout} from './gems.ts'
import {slots,targets,tryEquip,type Gear,type Item} from './equipment.ts'
import {at,combat,effectiveLevel,mechanics} from './mechanics.ts'
import {parseItem} from './parser.ts'

export const ratingDefaults={
  dps:50,defence:35,travel:15,oneShot:40,walk:100,dash:0,blink:0,
  hit:0,element:'全部' as Element|'全部',avoid:true,attackSkill:''
}
export type Preferences=typeof ratingDefaults
export function preferences(source:unknown){
  const opts={...ratingDefaults}
  if(!source||typeof source!=='object')return opts
  const raw=source as Record<string,unknown>
  for(const k of ['dps','defence','travel','oneShot','walk','dash','blink','hit'] as const){
    const n=raw[k]
    if(typeof n==='number'&&Number.isInteger(n)&&n>=0&&n<=(k==='hit'?1e9:100))opts[k]=n
  }
  opts.element=elements.find(e=>e===raw.element)??'全部'
  opts.avoid=raw.avoid!==false
  if(typeof raw.attackSkill==='string')opts.attackSkill=raw.attackSkill
  return opts
}

export function readCandidate(raw:string){
  const text=raw.trim()
  if(!text||text.length>32768||!/^物品类别\s*[:：].+\r?\n\s*稀有度\s*[:：]/.test(text)||
      !/^-{4,}\s*$/m.test(text)||/^物品类别\s*[:：]/m.test(text.slice(1)))return
  const item=parseItem(text)
  if(item.category&&item.rarity&&(item.name||item.base))return item
}
export const unidentified=(item:Item)=>/^\s*未鉴定\s*$/m.test(item.raw)
export function trials(start:ReturnType<typeof baseline>,id:number){
  const {items,plan}=start
  if(unidentified(items[id]))return []
  return targets(items[id]).map(slot=>{
    // A library item stays a single object. Moving a worn ring vacates the old slot.
    const {next,blocked}=tryEquip(plan.gear,items,slot,id)
    const affected=slots.filter(s=>next[s]!==plan.gear[s])
    const result=blocked?null:assessSwap(start,next)
    return {slot,next,affected,blocked,result}
  })
}

// Solve x * (1 - min(cap, A / (A + 10x))) = pool. A fixed reduction
// derived from the average test hit would overstate survival against heavy hits.
export function physicalThreshold(pool:number,armour:number){
  return Math.min(pool/(1-combat.playerPhysicalCap/100),(pool+Math.sqrt(pool*pool+0.4*armour*pool))/2)
}
export function survival(p:Profile,offhand:Item|undefined,level:number,o:Preferences){
  const life=row(p,'生命上限'),shield=row(p,'能量护盾上限')
  const armour=Math.max(0,row(p,'护甲')),evasion=Math.max(0,row(p,'闪避值'))
  const accuracy=combat.monsterAccuracy[level-1],hit=o.hit||combat.monsterDamage[level-1]
  const evade=100-Math.round(100*(1-0.95*evasion/(evasion+4*accuracy)))
  const panel=offhand?.panel.格挡率??offhand?.panel.格挡几率??''
  const block=clamp((parseFloat(panel)||0)*factor(mod(p,'格挡率%')),0,combat.playerBlockCap)
  const through=o.avoid?(1-evade/100)*(1-block/100):1
  const lines=elements.map(type=>{
    const pool=life+shield*(type==='混沌'?0.5:1)
    const resist=type==='物理'?null:Math.min(combat.playerResistanceCap,row(p,type+'抗性'))
    const limit=resist==null?physicalThreshold(pool,armour):pool/(1-resist/100)
    const taken=resist==null?mitigatedPhysical(hit,armour,0,combat.playerPhysicalCap/100):hit*(1-resist/100)
    return {type,limit,taken,resist,pool,included:o.element==='全部'||o.element===type}
  })
  const used=lines.filter(r=>r.included)
  const weakest=used.reduce((a,b)=>a.limit<=b.limit?a:b)
  // Model independent equal-probability pure hits, not five fragments of one hit.
  const meanLoss=through*used.reduce((total,line)=>total+line.taken/line.pool,0)/used.length
  return {life,shield,armour,accuracy,hit,evade,block,lines,weakest,mean:hit/meanLoss}
}

export function movementSkills(loadout:Loadout){
  return loadout.groups.flatMap((g,i)=>{
    const skill=skills.get(g.id)!
    return g.enabled&&skill.tags.includes('攻击')&&skill.types.some(t=>t==='Movement'||t==='Travel')?
      [{g,key:i+'-'+g.id,name:skill.name,index:i}]:[]
  })
}

export function travel(p:Profile,attackSkill=''){
  const walk=Math.max(0,100+p.movement.value)
  const {main,off}=p.hands
  const aps=main?.attacksPerSecond,other=off?.attacksPerSecond
  const weapon=aps&&(!off||other)?(other?2/(1/aps+1/other):aps):null
  const speed=factor(mod(p,'攻击速度%')+mod(p,'技能速度%'))
  const chosen=movementSkills(p.loadout).find(s=>s.key===attackSkill)
  let dash:number|null=(weapon??1)*speed
  if(chosen){
    const g=chosen.g,hit=previewHit(g,p)
    if(hit?.reason===null&&hit.panelRate>0){
      const effect=mechanics[g.id]
      const cd=at(effect.cooldown,hit.level)/cooldownRecovery(g,p)
      const minimum=at(effect.sets[0].stats.skill_minimum_use_time_ms,hit.level)/1000
      dash=1/Math.max(1/hit.panelRate,cd,minimum)
    }else dash=null
  }
  const teleport=p.loadout.groups.find(g=>g.enabled&&g.id==='BlinkReservationPlayer')
  const blink=100*(teleport?cooldownRecovery(teleport,p):factor(mod(p,'冷却回复速度%')))
  let distance=0,cooldown=0
  if(teleport){
    const effect=mechanics[teleport.id].extra.find(e=>e.id==='BlinkPlayer')!
    const level=effectiveLevel(teleport,p.skillStats)
    distance=at(effect.sets[0].stats.blink_travel_distance,level)/10
    cooldown=at(effect.cooldown,level)*100/blink
  }
  const blinkRate=teleport?(cooldown&&distance?distance/cooldown:null):blink
  return {walk,weapon,dash,chosen,blink,distance,cooldown,blinkRate,teleport}
}
export function measures(profile:Profile,gear:Gear,items:Item[],level:number,o:Preferences){
  return {survival:survival(profile,items[gear.副手!],level,o),travel:travel(profile,o.attackSkill)}
}
type Measures=ReturnType<typeof measures>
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

export function rate(before:Measures,after:Measures,r:Assessment,o:Preferences){
  const a=before.survival,b=after.survival
  const mean=percent(a.mean,b.mean),limit=percent(a.weakest.limit,b.weakest.limit)
  const defence=weighted([[mean,100-o.oneShot],[limit,o.oneShot]])
  const left=before.travel,right=after.travel
  const walk=percent(left.walk,right.walk)
  const blink=left.blinkRate!=null&&right.blinkRate!=null?percent(left.blinkRate,right.blinkRate):null
  const comparable=left.chosen||(left.weapon==null)===(right.weapon==null)
  const dash=comparable&&left.dash!=null&&right.dash!=null?percent(left.dash,right.dash):null
  const travel=weighted([[walk,o.walk],[dash,o.dash],[blink,o.blink]])
  const dps=r.damage?.percent??null
  const score=weighted([[dps,o.dps],[defence,o.defence],[travel,o.travel]])
  const lost=b.lines.filter((v,i)=>v.included&&v.limit<a.lines[i].limit-1e-6)
  const lethal=lost.filter(v=>v.limit<=b.hit&&a.lines.find(l=>l.type===v.type)!.limit>a.hit)
  const missing=(dps==null&&o.dps>0)||(o.travel>0&&(travel==null||dash==null&&o.dash>0||blink==null&&o.blink>0||walk==null&&o.walk>0))
  const tradeoff=lost.length>0||[dps,defence,travel,mean].some(n=>n!=null&&n< -0.005)
  const verdict=r.issues.length?'暂不可用':score==null||r.damage?.to===null?'资料不足':
    lethal.length?'有一击风险':missing?'部分评分':score< -0.005?'综合下降':tradeoff?'有取舍':
    score>0.005?'推荐换上':'基本持平'
  return {dps,mean,limit,defence,walk,dash,blink,travel,score,verdict,missing,lost,lethal}
}
