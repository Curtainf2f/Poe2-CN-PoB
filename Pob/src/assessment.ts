import {battle} from './battle.ts'
import {fitAttributes,type AttributeShift} from './attributePoints.ts'
import {enemy,row,withPassives,type Conditions,type Profile} from './battleRules.ts'
import {character,round} from './character.ts'
import {simulateCombo,tryCadence,type ComboTiming} from './combo.ts'
import {defaultCombo,type Combo} from './comboSteps.ts'
import {daggerPairIssue,previewHit} from './damage.ts'
import {encounter,restoreFocus} from './encounter.ts'
import {slots,weaponSets,weaponLabel,withGear,type WeaponSet,type Gear,type Item} from './equipment.ts'
import {enabledIn,skillRequirements,skills,type Link} from './gems.ts'
import {minionAttack,partsOf} from './mechanics.ts'
import {areaChange,percent} from './output.ts'
import {sceneConditions,type Library,type Plan} from './plans.ts'

function profile(items:Item[],plan:Plan,mode?:WeaponSet){
  return character({items,plans:[plan],active:0},0,mode)
}

// The character panel and equipment trials use the same main-target rotation.
export function damagePreview(p:Profile,c:Conditions,group?:Link,choice=0,combo?:Combo,timing:ComboTiming='rounds'){
  const rotation=combo?.enabled?simulateCombo(p,c,combo,timing):undefined
  const {active,notice,results}=rotation?{active:undefined,notice:rotation.error,results:[]}:encounter(p,c,group,choice,timing==='cycles')
  const dps=rotation?rotation.dps:active?.sim.total??null
  const area=rotation?.area??active?.sim.area??null
  return {c,active,target:enemy(p,c),notice,combo,timing,rotation,dps,area,available:results.map(r=>r.index)}
}

// Keep the current rotation and target fixed when the other plan has a different
// player level, skill order or weapon set. Never substitute a different attack.
export function compareDamage(current:ReturnType<typeof damagePreview>,other:Profile){
  const {combo,active,target}=current
  const c={...current.c,level:target.level}
  if(combo?.enabled){
    const {dps,area,error}=simulateCombo(other,c,combo,current.timing)
    return {dps,area,error}
  }
  const peers=other.loadout.groups.filter(g=>g.enabled&&g.id===active?.g.id)
  if(!active||peers.length!==1)return {dps:null,area:null,error:peers.length?'同名技能组不唯一。':'未启用相同的输出技能。'}
  const sim=battle(peers[0],other,c,active.selected,current.timing==='cycles')
  return sim.base?{dps:sim.total,area:sim.area,error:''}:{dps:null,area:null,error:'所选技能形态无法计算。'}
}

type Settings=Pick<Library,'conditions'|'mappingConditions'|'weights'>
type Preview=ReturnType<typeof damagePreview>&{before:Profile}

type Output={dps:number|null,area:number|null}
export function outputChange(from?:Output|null,to?:Output|null){
  if(from?.dps==null||!to)return
  return {to:to.dps,area:areaChange(from.area,to.area),percent:to.dps==null?null:percent(from.dps,to.dps)}
}

function scenePreview(before:Profile,c:Conditions,group:Link|undefined,choice:number,combo:Combo|undefined,timing:ComboTiming,notice?:string):Preview{
  // A stale focus invalidates damage only. Keep the scene available for
  // survival and movement without substituting a different output skill.
  if(!combo?.enabled&&notice)return {before,c,active:undefined,target:enemy(before,c),notice,
    combo,timing,rotation:undefined,dps:null,area:null,available:[]}
  return {before,...damagePreview(before,c,group,choice,combo,timing)}
}

// Resolve the other rotation once, keeping its target, effects and timing independent.
export function alternateScene(settings:Settings,plan:Plan,p:Profile,mapping:boolean,timing:ComboTiming){
  const scene=mapping?'boss':'mapping'
  const c=sceneConditions(settings,scene)
  const groups=p.loadout.groups, saved=plan.combat?.[scene]
  const combo=saved?.combo??defaultCombo(groups)
  const {group,choice,notice}=restoreFocus(groups,saved?.focus)
  return scenePreview(withPassives(p,c),c,group,choice,combo,timing,notice)
}

// Reuse the same target, rotation and baseline across all legal destinations.
export function baseline(items:Item[],plan:Plan,c:Conditions,group?:Link,choice=0,mode?:WeaponSet,combo?:Combo,timing:ComboTiming='rounds',settings?:Settings){
  const p=profile(items,plan,mode),before=withPassives(p,c)
  const other=settings&&alternateScene(settings,plan,p,c.scene==='mapping',timing)
  const focus=plan.combat?.[c.scene]?.focus
  const saved=settings&&focus&&!combo?.enabled?restoreFocus(p.loadout.groups,focus):undefined
  const notice=saved?.notice&&saved.group===group&&saved.choice===choice?saved.notice:undefined
  return {items,plan,...scenePreview(before,c,group,choice,combo,timing,notice),settings,other}
}
type Baseline=ReturnType<typeof baseline>
const spiritFromGear=(p:Profile)=>p.equipment.bonuses.get('精魂')??0

type Deficit={key:string,amount:number,message:string}
function reporter(issues:string[],deficits?:Deficit[]){
  return (message:string,key=message,amount=1)=>{
    issues.push(message)
    deficits?.push({key,amount,message})
  }
}
export function gearRequirements(items:Item[],plan:Plan,p:Profile,deficits?:Deficit[]){
  const issues:string[]=[],notes:string[]=[]
  const report=reporter(issues,deficits)
  // One attribute increase counts towards all slots. Only the largest deficit matters.
  const gaps:Record<string,number>={力量:0,敏捷:0,智慧:0}
  const gear=p.gear

  if(gear.头盔!=null&&gear.胸甲!=null&&p.skillStats.has('不能使用胸甲'))report('头盔限制，不能使用胸甲')
  if(gear.左戒!=null&&gear.右戒!=null&&p.skillStats.has('不能使用其他戒指'))report('戒指限制，不能使用其他戒指')
  if(!plan.skills)notes.push('角色等级未设置，穿戴需求需核对。')
  for(const slot of slots){
    const item=items[gear[slot]!]
    if(!item)continue
    if(item.simulation?.review||item.simulation?.status==='pending'||item.unknownElements.length||item.unmatched.length)
      notes.push(slot+'有待核对的装备数据')
  }
  for(const {slot,message,attribute,gap} of p.failures){
    if(attribute&&gap){
      gaps[attribute]=Math.max(gaps[attribute],gap)
      report(message,'item:'+gear[slot]+':'+attribute,gap)
    }else report(message)
  }
  return {issues,notes,gaps}
}

type Steps=NonNullable<Baseline['rotation']>['rows']
function usedBy(steps:Steps|undefined,g:Link,index:number,mode:WeaponSet){
  return !steps||!!minionAttack(g.id)||steps.some(s=>s.enabled&&s.group===index+1&&(s.mixed||s.mode===mode))
}
export function checkRequirements(items:Item[],plan:Plan,p:Profile,previous:Profile,steps?:Steps,deficits?:Deficit[]){
  const {issues,notes,gaps}=gearRequirements(items,plan,p,deficits)
  const report=reporter(issues,deficits)
  for(const [index,g] of p.loadout.groups.entries()){
    if(!enabledIn(g,p.loadout.mode))continue
    if(!usedBy(steps,g,index,p.loadout.mode))continue
    const s=skills.get(g.id)!,level=s.req[g.level-1]
    if(level>p.loadout.level)report(s.name+'需要角色等级 '+level)
    for(const {name,value} of skillRequirements(s,g.level,p.skillStats)){
      const available=row(p,name)
      if(available<value){
        report(s.name+'需要'+name+' '+value+'，当前 '+available,'skill:'+index+':'+name,value-available)
        gaps[name]=Math.max(gaps[name],value-available)
      }
    }
    const pairIssue=daggerPairIssue(s.weapon,p.hands)
    if(pairIssue)report(s.name+pairIssue)
    else if(g.id==='DuplicityPlayer')notes.push('双面诡诈需敌人即将击中才可反制，连续输出按每次都能触发估算。')
    const hit=previewHit(g,p)
    if(hit?.reason&&previewHit(g,previous)?.reason===null)notes.push(s.name+'无法继续计算，'+hit.reason)
  }
  const delta=spiritFromGear(p)-spiritFromGear(previous)
  if(p.loadout.spirit&&delta){
    const estimate=p.spirit.left+delta
    notes.push('精魂总量固定为 '+p.spiritTotal+'，装备精魂变化 '+(delta>0?'+':'')+delta+
      '。试穿按手填总量计算，剩余 '+p.spirit.left+'。'+(delta<0?'若原总量包含卸下的装备，预计'+
        (estimate<0?'缺少 '+(-estimate):'剩余 '+estimate)+'。':'')+'请在技能页复核。')
  }
  if(p.spirit.left<0)report('精魂不足，缺少 '+(-p.spirit.left),'spirit',-p.spirit.left)
  if(p.spirit.unknown)notes.push('有未确定的精魂保留')
  const uncertain=new Set(p.excluded.filter(e=>['unknown','hiddenPrefix','hiddenSuffix','missing','unverified','condition','unsupported'].includes(e.code)).map(e=>e.slot))
  if(uncertain.size)notes.push([...uncertain].join('、')+'含未计入的条件或未识别效果')
  return {issues,notes,gaps}
}

export function assessSwap(start:Baseline,next:Gear){
  const candidate=withGear(start.plan,next,start.before.loadout.mode)
  // A no-op is also used to inspect the saved build. Keep those diagnostics exact.
  if(!slots.some(s=>next[s]!==start.before.gear[s]))return assessPlan(start,candidate)
  const fit=fitSwap(start,candidate)
  return evaluatePlan(start,fit.plan,withPassives(fit.profile,start.c),fit.shift)
}

export function otherModes(start:Baseline){
  const {before}=start
  return before.sets.filter(mode=>mode!==before.loadout.mode&&[start,start.other].some(view=>
    view?.active?.sim.mode===mode||view?.rotation?.rows.some(s=>s.enabled&&s.mode===mode)||view?.rotation?.timeline.some(s=>s.mode===mode)))
}

function rotationSteps(start:Baseline){
  return start.rotation?.rows&&start.other?.rotation?.rows?
    [...start.rotation.rows,...start.other.rotation.rows]:start.other?.active?undefined:start.rotation?.rows
}

export function fitSwap(start:Baseline,candidate:Plan){
  const mode=start.before.loadout.mode,others=otherModes(start)
  const steps=others.length?rotationSteps(start):undefined
  const current=candidate===start.plan?start.before.passiveState?.base??start.before:profile(start.items,candidate,mode)
  return fitAttributes(start.items,candidate,current,{
    modes:[mode,...others],useSkill:(g,i,m)=>usedBy(steps,g,i,m)
  })
}

function requirements(start:Baseline,candidate:Plan,after:Profile,deficits:Deficit[]){
  const {items,c,before}=start
  const steps=rotationSteps(start)
  const others=otherModes(start)
  const mixed=others.length>0
  const {issues,notes,gaps}=checkRequirements(items,candidate,after,before,mixed?steps:undefined,deficits)
  for(const mode of others){
    if(!after.sets.includes(mode))continue
    const other=withPassives(after.alternate(mode),c)
    const alternate:Deficit[]=[]
    const extra=checkRequirements(items,candidate,other,withPassives(before.alternate(mode),c),steps,alternate)
    const prefix='武器组 '+weaponLabel(other.loadout.mode)+' · '
    for(const d of alternate)deficits.push({...d,key:prefix+d.key,message:prefix+d.message})
    issues.push(...extra.issues.map(s=>prefix+s))
    notes.push(...extra.notes.map(s=>prefix+s))
    for(const key of Object.keys(gaps))gaps[key]=Math.max(gaps[key],extra.gaps[key])
  }
  return {issues,notes,gaps}
}

export function currentRequirements(start:Baseline){
  const deficits:Deficit[]=[]
  requirements(start,start.plan,start.before,deficits)
  return deficits
}

export function assessPlan(start:Baseline,candidate:Plan,rebind?:(combo:Combo)=>Combo){
  const {items,c,before}=start
  const mode=weaponSets(candidate).includes(before.loadout.mode)?before.loadout.mode:1
  const after=withPassives(profile(items,candidate,mode),c)
  return evaluatePlan(start,candidate,after,undefined,rebind)
}

function evaluatePlan(start:Baseline,candidate:Plan,after:Profile,attributeShift?:AttributeShift,rebind?:(combo:Combo)=>Combo){
  const {c,before,target,notice}=start
  const deficits:Deficit[]=[]
  const {issues,notes,gaps}=requirements(start,candidate,after,deficits)
  if(attributeShift)notes.unshift(attributeShift.note)
  if(notice)notes.push(notice)
  const rows=before.rows.flatMap(r=>{
    const to=row(after,r.name),delta=round(to-r.value)
    return delta?[{name:r.name,from:r.value,to,delta,unit:r.percent?'%':''}]:[]
  })
  if(before.spirit.left!==after.spirit.left){
    rows.push({name:'剩余精魂',from:before.spirit.left,to:after.spirit.left,delta:after.spirit.left-before.spirit.left,unit:''})
  }
  const {damage,rotation,reference}=evaluateDamage(start,after,notes,rebind)
  const otherNotes:string[]=[]
  const alternate=start.other&&evaluateDamage(start.other,withPassives(after.passiveState?.base??after,start.other.c),otherNotes,rebind).damage
  const otherLabel=c.scene==='mapping'?'首领战':'刷图'
  notes.push(...otherNotes.map(note=>otherLabel+' · '+note))
  const dual=start.settings&&{mapping:c.scene==='mapping',bossArea:start.settings.weights?.area,alternate}
  return {after,rows,deficits,issues,notes,gaps,attributeShift,damage,dual,rotation,reference,target,mode:before.loadout.mode,seconds:rotation?.seconds??c.seconds}
}

function evaluateDamage(start:Preview,after:Profile,notes:string[],rebind?:(combo:Combo)=>Combo){
  const {before,c,active,notice}=start
  let damage
  const combo=start.combo?.enabled&&rebind?rebind(start.combo):start.combo
  let rotation=combo?.enabled?simulateCombo(after,c,combo,start.timing):undefined
  let reference=start.rotation
  if(rotation&&reference&&start.combo&&combo){
    if(start.timing==='cycles'){
      const original=reference
      reference=tryCadence(before,c,start.combo,original,rotation)
      rotation=tryCadence(after,c,combo,rotation,original)
    }
    const from=reference.dps,to=rotation.dps
    if(rotation.error&&rotation.error!==notice)notes.push('试穿后 · '+rotation.error)
    notes.push(...new Set([...reference.notes,...rotation.notes]))
    const part=reference.rows.filter(r=>r.enabled).map(r=>r.name).join(' → ')
    if(from!==null)damage={efficiency:rotation.efficiency/reference.efficiency,name:'技能连招',part,index:-1,from,to,area:areaChange(reference.area,rotation.area),
      minions:reference.minions.length||rotation.minions.length?{from:reference.minionDamage/reference.seconds,
        to:to===null?null:rotation.minionDamage/rotation.seconds}:undefined,
      percent:to!==null&&from>0?(to-from)*100/from:null}
  }else if(active){
    const {g,sim,selected}=active
    const result=battle(after.loadout.groups[active.index]??g,after,c,selected,start.timing==='cycles')
    const to=result.base?result.total:null
    const name=skills.get(g.id)!.name
    const part=partsOf(g.id)[selected]?.name
    const ignored=result.base?.hit.ignored
    if(ignored?.length)notes.push('辅助未完整计入 · '+ignored.join('、'))
    damage={efficiency:result.efficiency/sim.efficiency,name,part,index:active.index,from:sim.total,to,area:areaChange(start.area,result.area),
      minions:sim.minions.length||result.minions.length?{from:sim.minionDps,to:to===null?null:result.minionDps}:undefined,
      percent:to!=null&&sim.total>0?(to-sim.total)*100/sim.total:null}
  }
  return {damage,rotation,reference}
}
export type Assessment=ReturnType<typeof assessSwap>
