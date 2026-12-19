import {assessSwap,baseline,currentRequirements,type Assessment} from './assessment.ts'
import {elements,type Element} from './affixes.ts'
import {mitigatedPhysical} from './battle.ts'
import {resistanceCap} from './character.ts'
import {clamp,cooldownRecovery,equipped,factor,lifeDelaySeconds,mod,row,skillProfile,withPassives,type Profile} from './battleRules.ts'
import {previewHit} from './damage.ts'
import {skills,type Loadout} from './gems.ts'
import {slots,targets,tryEquip,type Gear,type Item,type Slot} from './equipment.ts'
import {at,combat,effectiveLevel,mechanics} from './mechanics.ts'
import {parseItem} from './parser.ts'
import {outputGain,percent,weighted} from './output.ts'
import {corrections,readAffixWeights} from './affixWeights.ts'
import {hasEffect,speedId,trialItem} from './tradeScoring.ts'
export {percent,weighted}

export const ratingDefaults={
  dps:50,area:10,mappingArea:60,mappingShare:60,defence:35,travel:15,oneShot:40,walk:100,dash:0,blink:0,attackSpeedAffix:100,affixWeights:{} as Record<string,number>,
  hit:0,element:'全部' as Element|'全部',avoid:true,attackSkill:''
}
export type Preferences=typeof ratingDefaults
export function preferences(source:unknown){
  const opts={...ratingDefaults}
  if(!source||typeof source!=='object')return opts
  const raw=source as Record<string,unknown>
  opts.affixWeights=readAffixWeights(raw.affixWeights)
  const speed=raw.attackSpeedAffix
  if(typeof speed==='number'&&Number.isInteger(speed)&&speed>=0&&speed<=200)opts.attackSpeedAffix=speed
  for(const k of ['dps','area','mappingArea','mappingShare','defence','travel','oneShot','walk','dash','blink','hit'] as const){
    const n=raw[k]
    if(typeof n==='number'&&Number.isInteger(n)&&n>=0&&n<=(k==='hit'?1e9:100))opts[k]=n
  }
  opts.element=elements.find(e=>e===raw.element)??'全部'
  opts.avoid=raw.avoid!==false
  if(typeof raw.attackSkill==='string')opts.attackSkill=raw.attackSkill
  return opts
}

// Keep the persisted boss weight intact. Calculators consume the active area share.
export function scenePreferences(source:Partial<Preferences>|undefined,scene:'mapping'|'boss'='boss',override?:Partial<Preferences>){
  const opts=preferences({...source,...override})
  if(scene==='mapping'&&override?.area==null)opts.area=opts.mappingArea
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
  const {items,before:{gear}}=start
  if(unidentified(items[id]))return []
  return targets(items[id]).map(slot=>{
    // A library item stays a single object. Moving a worn ring vacates the old slot.
    const {next,blocked}=tryEquip(gear,items,slot,id)
    const affected=slots.filter(s=>next[s]!==gear[s])
    const result=blocked?null:assessSwap(start,next)
    return {slot,next,affected,blocked,result}
  })
}

// Solve x * (1 - min(cap, A / (A + 10x))) = pool. A fixed reduction
// derived from the average test hit would overstate survival against heavy hits.
export function physicalThreshold(pool:number,armour:number,extra=0,cap=combat.playerPhysicalCap/100){
  const remaining=1-extra/100
  if(remaining<=0)return pool/(1-cap)
  const b=pool+armour*extra/1000
  return Math.min(pool/(1-cap),(b+Math.sqrt(b*b+0.4*armour*pool*remaining))/(2*remaining))
}
export function deflectChance(rating:number,accuracy:number){
  if(rating<1)return 0
  return clamp(100-Math.round(150*accuracy/(accuracy+0.12*rating)-50),0,95)
}
export function survival(p:Profile,offhand:Item|undefined,level:number,o:Preferences){
  const life=row(p,'生命上限'),shield=row(p,'能量护盾上限')
  const delayedLifePercent=mod(p,'击中生命损失延后%'),delay=delayedLifePercent/100
  const armour=Math.max(0,row(p,'护甲')),evasion=Math.max(0,row(p,'闪避值'))
  const accuracy=combat.monsterAccuracy[level-1],hit=o.hit||combat.monsterDamage[level-1]
  const chance=mod(p,'无法闪避')?0:Math.min(p.skillStats.get('固定闪避上限%')??95,100-Math.round(100*(1-0.95*evasion/(evasion+4*accuracy))))
  const evade=mod(p,'闪避不幸')?chance*chance/100:chance
  const panel=offhand?.panel.格挡率??offhand?.panel.格挡几率??''
  const block=mod(p,'无法格挡')?0:clamp((parseFloat(panel)||0)*factor(mod(p,'格挡率%')),0,Math.min(90,combat.playerBlockCap+mod(p,'格挡率上限%')))
  const deflection=row(p,'偏转值'),baseChance=deflectChance(deflection,accuracy)
  const deflect=mod(p,'必定偏转%')?100:mod(p,'偏转幸运%')?baseChance*(2-baseChance/100):baseChance
  const elementalArmour=mod(p,'护甲作用于元素%')+Math.floor(baseChance/5)*mod(p,'每5%偏转元素护甲%')
  const prevented=clamp(40+mod(p,'偏转阻挡%'),0,100)
  const deflectReduction=deflect*prevented/100
  const through=o.avoid?(1-evade/100)*(1-block/100)*(1-deflectReduction/100):1
  const lines=elements.map(type=>{
    const shieldPool=shield*(type==='混沌'?0.5:1),pool=life+shieldPool
    const elemental=type!=='物理'&&type!=='混沌'
    const maxRes=resistanceCap(p,type)
    const resist=type==='物理'?null:Math.min(maxRes,row(p,type+'抗性'))
    const fraction=1-(resist??0)/100
    const applied=type==='物理'?armour:armour*(mod(p,'护甲作用于'+type+'%')+(elemental?elementalArmour:0))/100
    const extra=type==='物理'?mod(p,'额外物理减免%'):0
    const cap=(type==='物理'?p.skillStats.get('固定物理减免上限%')??combat.playerPhysicalCap:combat.playerPhysicalCap)/100
    // Only the life portion can be deferred. The full loss still enters the mean.
    const limit=physicalThreshold(life/(1-delay)+shieldPool,applied,extra,cap)/fraction
    const taken=mitigatedPhysical(hit*fraction,applied,extra,cap)
    const lifeLoss=Math.max(0,taken-shieldPool),delayedLife=lifeLoss*delay
    return {type,limit,taken,resist,maxRes,pool,instantLife:lifeLoss-delayedLife,delayedLife,
      delayedPerSecond:delayedLife/lifeDelaySeconds,included:o.element==='全部'||o.element===type}
  })
  const used=lines.filter(r=>r.included)
  const weakest=used.reduce((a,b)=>a.limit<=b.limit?a:b)
  // Model independent equal-probability pure hits, not five fragments of one hit.
  const meanLoss=through*used.reduce((total,line)=>total+line.taken/line.pool,0)/used.length
  return {life,shield,armour,accuracy,hit,evade,block,deflection,deflect,prevented,deflectReduction,delayedLifePercent,lines,weakest,mean:hit/meanLoss}
}

export function movementSkills(loadout:Loadout){
  return loadout.groups.flatMap((g,i)=>{
    const skill=skills.get(g.id)!
    return g.enabled&&skill.tags.includes('攻击')&&skill.types.some(t=>t==='Movement'||t==='Travel')?
      [{g,key:i+'-'+g.id,name:skill.name,index:i}]:[]
  })
}

export function movementKey(loadout:Loadout,key=''){
  if(!key)return ''
  const choices=movementSkills(loadout)
  const same=choices.filter(s=>s.g.id===key.replace(/^\d+-/,''))
  return same.length===1?same[0].key:key
}
export function travel(p:Profile,attackSkill=''){
  const walk=Math.max(0,100+p.movement.value)
  const {main,off}=p.hands
  const aps=main?.attacksPerSecond,other=off?.attacksPerSecond
  const weapon=aps&&(!off||other)?(other?2/(1/aps+1/other):aps):null
  const speed=factor(mod(p,'攻击速度%')+mod(p,'技能速度%'))
  const key=movementKey(p.loadout,attackSkill)
  const chosen=movementSkills(p.loadout).find(s=>s.key===key)
  let dash:number|null=(weapon??1)*speed
  if(chosen){
    const g=chosen.g,hit=previewHit(g,p)
    if(hit?.reason===null&&hit.panelRate>0){
      const effect=mechanics[g.id]
      const cd=at(effect.cooldown,hit.level)/cooldownRecovery(g,skillProfile(g,p))
      const minimum=at(effect.sets[0].stats.skill_minimum_use_time_ms,hit.level)/1000
      dash=1/Math.max(1/hit.panelRate,cd,minimum)
    }else dash=null
  }
  const teleport=equipped(p,'BlinkReservationPlayer')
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
export function measures(profile:Profile,_gear:Gear,items:Item[],target:number|ReturnType<typeof baseline>,o:Preferences){
  // Keep shared score components independent of the tab used to inspect damage.
  const level=typeof target==='number'?target:target.c.scene==='mapping'&&target.other?target.other.target.level:target.target.level
  const other=typeof target==='number'?undefined:target.other
  const alternate=other&&withPassives(profile.passiveState?.base??profile,other.c)
  const boss=alternate&&other?.c.scene==='boss'?alternate:profile
  const mapping=alternate&&other?.c.scene==='mapping'?alternate:profile
  return {survival:survival(boss,items[boss.activeGear.副手!],level,o),travel:travel(mapping,o.attackSkill)}
}
type Measures=ReturnType<typeof measures>
export function removalRatings(start:ReturnType<typeof baseline>,o:Preferences,current=currentRequirements(start)){
  const existing=new Map(current.map(d=>[d.key,d.amount]))
  const {items,before:{gear}}=start
  const before=measures(start.before,gear,items,start,o)
  const ratings=new Map<Slot,{rating:ReturnType<typeof rate>,issues:string[],single:boolean,weaponError?:string}>()
  for(const slot of slots){
    if(gear[slot]==null)continue
    const {next}=tryEquip(gear,items,slot)
    // Compare either remaining weapon as a single wielder, only in this preview.
    const single=slot==='主手'&&start.before.hands.dual
    if(single){
      next.主手=next.副手
      delete next.副手
    }
    const result=assessSwap(start,next)
    const after=measures(result.after,next,items,start,o)
    let weaponError:string|undefined
    if((slot==='主手'||slot==='副手')&&result.damage?.to===null&&result.damage.from>0){
      if(result.rotation?.weaponBlocked)weaponError=result.rotation.error
      else if(start.active){
        const hit=previewHit(start.active.g,result.after,start.active.selected)
        if(hit?.reason&&hit.weaponBlocked)weaponError=hit.reason
      }
    }
    // A missing weapon only stops rotations that use it. combinedOutput
    // accounts for each lost scene separately, including zero-weight scenes.
    const rating=weaponError&&!result.dual?rate(before,after,{issues:result.issues,weaponBlocked:true},o):
      rateSwap(start,next,before,after,result,o)
    const issues=result.deficits.filter(d=>d.amount>(existing.get(d.key)??0)).map(d=>d.message)
    ratings.set(slot,{rating,issues,single,weaponError})
  }
  return ratings
}
type DamageChange=Pick<NonNullable<Assessment['damage']>,'to'|'percent'|'area'>
type RatingInput={issues:Assessment['issues'],weaponBlocked?:boolean,damage?:DamageChange,
  dual?:{mapping:boolean,bossArea?:number,alternate?:DamageChange}}

// Keep recommendations and eligibility independent of the visible scene.
function outputRisks({damage,dual}:RatingInput,o:Preferences){
  const relevant:[string,DamageChange|undefined][]=[]
  if(!dual)relevant.push(['当前',damage])
  else{
    if(o.mappingShare>0)relevant.push(['刷图',dual.mapping?damage:dual.alternate])
    if(o.mappingShare<100)relevant.push(['首领战',dual.mapping?dual.alternate:damage])
  }
  const unavailable=relevant.filter(([,d])=>d?.to===null).map(([name])=>name)
  const losses=relevant.filter(([,d])=>(d?.percent??0)< -0.005||(d?.area.percent??0)< -0.005).map(([name])=>name)
  return {unavailable,losses}
}

// Relative changes are comparable across targets. Absolute pack and boss DPS are not.
export function combinedOutput(r:Pick<RatingInput,'damage'|'dual'>,o:Preferences){
  const {damage,dual}=r
  const gain=(d:DamageChange|undefined,weight:number)=>d?.to===null?-100:
    outputGain(d?.percent??null,d?.area.percent??null,weight)
  if(!dual)return {output:outputGain(damage?.percent??null,damage?.area.percent??null,o.area),scenes:undefined,partial:false}
  const mapping=dual.mapping?gain(damage,o.area):gain(dual.alternate,o.mappingArea)
  const boss=dual.mapping?gain(dual.alternate,dual.bossArea??ratingDefaults.area):gain(damage,o.area)
  const share=o.mappingShare
  const output=share===0?boss:share===100?mapping:weighted([[mapping,share],[boss,100-share]])
  const partial=share>0&&mapping==null||share<100&&boss==null
  return {output,scenes:{mapping,boss},partial}
}
// Only a gear change can change an affix. Keep the actual combat simulation,
// including passive speed, for the displayed DPS and all eligibility checks.
export function rateSwap(start:ReturnType<typeof baseline>,next:Gear,before:Measures,after:Measures,r:RatingInput,o:Preferences){
  const weights=corrections(o)
  if(!weights.length)return rate(before,after,r,o)
  const gear=start.before.gear
  const changed=new Set(slots.filter(s=>gear[s]!==next[s]).flatMap(s=>[gear[s],next[s]]))
  const ids=[...changed].filter((id):id is number=>id!=null)
  // Remove equal weights together, lowest first. Each interaction is counted
  // once, and ignored effects are absent from every later comparison.
  const groups=new Map<number,string[]>()
  for(const [effect,n] of weights.sort((a,b)=>a[1]-b[1])){
    if(ids.some(id=>hasEffect(start.items[id],effect)))groups.set(n,[...groups.get(n)??[],effect])
  }
  if(!groups.size)return rate(before,after,r,o)
  return rate(before,after,r,o,standard=>{
    let previous=standard,weightedGain=0,speedAdjustment=0
    const effects=new Set<string>()
    for(const [n,group] of groups){
      for(const effect of group)effects.add(effect)
      const items=start.items.slice()
      for(const id of ids)if([...effects].some(effect=>hasEffect(items[id],effect)))
        items[id]=trialItem(items[id],{effects})
      const base=baseline(items,start.plan,start.c,start.active?.g,start.active?.selected,start.before.loadout.mode,start.combo,start.timing,start.settings)
      const swap=assessSwap(base,next)
      const neutral=rate(measures(base.before,gear,items,base,o),
        measures(swap.after,next,items,base,o),swap,o).score
      if(neutral==null)break
      const gain=previous-neutral
      weightedGain+=gain*n/100
      if(group.length===1&&group[0]===speedId)speedAdjustment=gain*n/100-gain
      previous=neutral
    }
    return {score:previous+weightedGain,speedAdjustment}
  })
}
export function rate(before:Measures,after:Measures,r:RatingInput,o:Preferences,adjust?:(score:number)=>{score:number,speedAdjustment:number}){
  const a=before.survival,b=after.survival
  const mean=percent(a.mean,b.mean),limit=percent(a.weakest.limit,b.weakest.limit)
  const defence=weighted([[mean,100-o.oneShot],[limit,o.oneShot]])
  const left=before.travel,right=after.travel
  const walk=percent(left.walk,right.walk)
  const blink=left.blinkRate!=null&&right.blinkRate!=null?percent(left.blinkRate,right.blinkRate):null
  const comparable=left.chosen||(left.weapon==null)===(right.weapon==null)
  const dash=comparable&&left.dash!=null&&right.dash!=null?percent(left.dash,right.dash):null
  const travel=weighted([[walk,o.walk],[dash,o.dash],[blink,o.blink]])
  const dps=r.weaponBlocked?-100:r.damage?.percent??null
  const area=r.damage?.area.percent??null
  const {output:baseOutput,scenes,partial}=combinedOutput(r,o)
  const output=r.weaponBlocked?-100:baseOutput
  const standard=weighted([[output,o.dps],[defence,o.defence],[travel,o.travel]])
  const {score,speedAdjustment}=standard!=null&&adjust?adjust(standard):{score:standard,speedAdjustment:0}
  const affixAdjustment=standard!=null&&score!=null?score-standard:0
  const lost=b.lines.filter((v,i)=>v.included&&v.limit<a.lines[i].limit-1e-6)
  const lethal=lost.filter(v=>v.limit<=b.hit&&a.lines.find(l=>l.type===v.type)!.limit>a.hit)
  const missing=(o.dps>0&&(output==null||partial||!scenes&&dps==null&&o.area<100))||(o.travel>0&&(travel==null||dash==null&&o.dash>0||blink==null&&o.blink>0||walk==null&&o.walk>0))
  const {unavailable,losses}=outputRisks(r,o)
  const tradeoff=lost.length>0||losses.length>0||[defence,travel,mean].some(n=>n!=null&&n< -0.005)
  const verdict=r.issues.length?'暂不可用':score==null||unavailable.length>0?'资料不足':
    lethal.length?'有一击风险':missing?'部分评分':score< -0.005?'综合下降':tradeoff?'有取舍':
    score>0.005?'推荐换上':'基本持平'
  return {output,scenes,dps,area,mean,limit,defence,walk,dash,blink,travel,score,speedAdjustment,affixAdjustment,verdict,missing,lost,lethal,unavailable,losses}
}
