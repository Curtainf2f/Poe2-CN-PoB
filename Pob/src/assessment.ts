import {battle} from './battle.ts'
import {enemy,row,type Conditions,type Profile} from './battleRules.ts'
import {character,round} from './character.ts'
import {simulateCombo} from './combo.ts'
import type {Combo} from './comboSteps.ts'
import {previewHit} from './damage.ts'
import {encounter} from './encounter.ts'
import {slots,type Gear,type Item} from './equipment.ts'
import {emptyLoadout,skills,type Link} from './gems.ts'
import {partsOf} from './mechanics.ts'
import {areaChange} from './output.ts'
import type {Plan} from './plans.ts'

function profile(items:Item[],plan:Plan,mode?:1|2){
  const selected=mode&&mode!==plan.skills?.mode?{...plan,skills:{...plan.skills??emptyLoadout(),mode}}:plan
  return character({items,plans:[selected],active:0})
}

// The character panel and equipment trials use the same main-target rotation.
export function damagePreview(p:Profile,c:Conditions,group?:Link,choice=0,combo?:Combo){
  const rotation=combo?.enabled?simulateCombo(p,c,combo):undefined
  const {active,notice,results}=rotation?{active:undefined,notice:rotation.error,results:[]}:encounter(p,c,group,choice)
  const dps=rotation?rotation.dps:active?.sim.total??null
  const area=rotation?.area??active?.sim.area??null
  return {c,active,target:enemy(p,c),notice,combo,rotation,dps,area,available:results.map(r=>r.index)}
}

// Keep the current rotation and target fixed when the other plan has a different
// player level, skill order or weapon set. Never substitute a different attack.
export function compareDamage(current:ReturnType<typeof damagePreview>,other:Profile){
  const {combo,active,target}=current
  const c={...current.c,level:target.level}
  if(combo?.enabled){
    const {dps,area,error}=simulateCombo(other,c,combo)
    return {dps,area,error}
  }
  const peers=other.loadout.groups.filter(g=>g.enabled&&g.id===active?.g.id)
  if(!active||peers.length!==1)return {dps:null,area:null,error:peers.length?'同名技能组不唯一。':'未启用相同的输出技能。'}
  const sim=battle(peers[0],other,c,active.selected)
  return sim.base?{dps:sim.total,area:sim.area,error:''}:{dps:null,area:null,error:'所选技能形态无法计算。'}
}

// Reuse the same target, rotation and baseline across all legal destinations.
export function baseline(items:Item[],plan:Plan,c:Conditions,group?:Link,choice=0,mode?:1|2,combo?:Combo){
  const before=profile(items,plan,mode)
  return {items,plan,before,...damagePreview(before,c,group,choice,combo)}
}
type Baseline=ReturnType<typeof baseline>
const attributes={力量:'strength',敏捷:'dexterity',智慧:'intelligence'} as const
const spiritFromGear=(p:Profile)=>p.equipment.bonuses.get('精魂')??0

export function gearRequirements(items:Item[],plan:Plan,p:Profile){
  const issues:string[]=[],notes:string[]=[]
  // One attribute increase counts towards all slots. Only the largest deficit matters.
  const gaps:Record<string,number>={力量:0,敏捷:0,智慧:0}
  const gear=plan.gear
  if(!plan.skills)notes.push('角色等级未设置，穿戴需求需核对。')
  if(items[gear.副手!]?.category==='箭袋'&&gear.主手==null)issues.push('箭袋需要弓作为主手')
  for(const slot of slots){
    const item=items[gear[slot]!]
    if(!item)continue
    if(item.simulation?.review||item.simulation?.status==='pending'||item.unknownElements.length||item.unmatched.length)
      notes.push(slot+'有待核对的装备数据')
    if(!plan.skills)continue
    if(item.requiredLevel!=null&&item.requiredLevel>p.loadout.level)
      issues.push(slot+'需要等级 '+item.requiredLevel+'，当前 '+p.loadout.level)
    for(const [key,id] of Object.entries(attributes)){
      const needed=item.requirements[key]
      if(!needed)continue
      const stat=p.rows.find(r=>r.name===key)!
      // The item being checked cannot supply its own required attributes.
      const own=p.equipment.sources.reduce((n,s)=>n+(s.slot===slot&&s.key===id?s.value:0),0)
      const available=Math.floor((stat.base+stat.gear-own+stat.flat+stat.story)*(100+stat.inc+stat.storyInc)/100)
      if(available<needed){
        gaps[key]=Math.max(gaps[key],needed-available)
        issues.push(slot+'需要'+key+' '+needed+'，其他来源提供 '+available)
      }
    }
  }
  return {issues,notes,gaps}
}

function checkRequirements(items:Item[],plan:Plan,p:Profile,previous:Profile){
  const {issues,notes,gaps}=gearRequirements(items,plan,p)
  for(const g of p.loadout.groups){
    if(!g.enabled)continue
    const s=skills.get(g.id)!,level=s.req[g.level-1],int=s.hits?.[g.level-s.tier]?.[2]
    if(level>p.loadout.level)issues.push(s.name+'需要角色等级 '+level)
    if(int&&int>row(p,'智慧'))issues.push(s.name+'需要智慧 '+int)
    const hit=previewHit(g,p)
    if(hit?.reason&&previewHit(g,previous)?.reason===null)notes.push(s.name+'无法继续计算，'+hit.reason)
  }
  const delta=spiritFromGear(p)-spiritFromGear(previous)
  if(p.loadout.spirit&&delta){
    const estimate=p.spirit.left+delta
    notes.push('精魂总量固定为 '+p.spiritTotal+'，装备精魂变化 '+(delta>0?'+':'')+delta+
      '。若原总量包含装备，预计'+(estimate<0?'缺少 '+(-estimate):'剩余 '+estimate)+'，请在技能页复核。')
  }
  if(p.spirit.left<0)issues.push('精魂不足，缺少 '+(-p.spirit.left))
  if(p.spirit.unknown)notes.push('有未确定的精魂保留')
  const uncertain=new Set(p.excluded.filter(e=>['unknown','hiddenPrefix','hiddenSuffix','missing','unverified','condition','unsupported'].includes(e.code)).map(e=>e.slot))
  if(uncertain.size)notes.push([...uncertain].join('、')+'含未计入的条件或未识别效果')
  return {issues,notes,gaps}
}

export function assessSwap(start:Baseline,next:Gear){
  return assessPlan(start,{...start.plan,gear:next})
}

export function assessPlan(start:Baseline,candidate:Plan){
  const {items,c,before,active,target,notice}=start
  const after=profile(items,candidate,before.loadout.mode)
  const {issues,notes,gaps}=checkRequirements(items,candidate,after,before)
  if(notice)notes.push(notice)
  const rows=before.rows.flatMap(r=>{
    const to=row(after,r.name),delta=round(to-r.value)
    return delta?[{name:r.name,from:r.value,to,delta,unit:r.percent?'%':''}]:[]
  })
  if(before.spirit.left!==after.spirit.left){
    rows.push({name:'剩余精魂',from:before.spirit.left,to:after.spirit.left,delta:after.spirit.left-before.spirit.left,unit:''})
  }
  let damage
  const rotation=start.combo?.enabled?simulateCombo(after,c,start.combo):undefined
  if(rotation&&start.rotation){
    const from=start.rotation.dps,to=rotation.dps
    if(rotation.error&&rotation.error!==notice)notes.push('试穿后 · '+rotation.error)
    notes.push(...new Set([...start.rotation.notes,...rotation.notes]))
    const part=start.rotation.rows.filter(r=>r.enabled).map(r=>r.name).join(' → ')
    if(from!==null)damage={name:'技能连招',part,index:-1,from,to,area:areaChange(start.area,rotation.area),
      percent:to!==null&&from>0?(to-from)*100/from:null}
  }else if(active){
    const {g,sim,selected}=active
    const result=battle(g,after,c,selected)
    const to=result.base?result.total:null
    const name=skills.get(g.id)!.name
    const part=partsOf(g.id)[selected]?.name
    const ignored=result.base?.hit.ignored
    if(ignored?.length)notes.push('辅助未完整计入 · '+ignored.join('、'))
    damage={name,part,index:active.index,from:sim.total,to,area:areaChange(start.area,result.area),
      percent:to!=null&&sim.total>0?(to-sim.total)*100/sim.total:null}
  }
  return {after,rows,issues,notes,gaps,damage,rotation,target,mode:before.loadout.mode,seconds:c.seconds}
}
export type Assessment=ReturnType<typeof assessSwap>
