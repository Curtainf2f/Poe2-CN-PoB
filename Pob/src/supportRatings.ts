import {assessPlan,baseline,currentRequirements,type Assessment} from './assessment.ts'
import {skillProfile,type Profile} from './battleRules.ts'
import {ignoredInCombo} from './combo.ts'
import type {Combo} from './comboSteps.ts'
import {previewHit} from './damage.ts'
import {captureFocus,restoreFocus,type Focus} from './encounter.ts'
import {weaponLabel,type WeaponSet} from './equipment.ts'
import {detach,socketed,supportChange,supports,type Link,type Support} from './gems.ts'
import type {Plan} from './plans.ts'
import {measures,rate,type Preferences} from './rating.ts'
import {setWeaponLinks,weaponSkills,type NativeSkill} from './weaponSkills.ts'

type Start=ReturnType<typeof baseline>
export type SupportTarget={index:number,weapon?:string,replace?:number}

// A focus includes the signatures of ALL groups of the same skill. Editing
// one link in place must keep both scenes attached to their original indices.
export function editSkillGroup(plan:Plan,index:number,next:Link){
  const skills=plan.skills!,old=skills.groups
  const groups=old.map((g,i)=>index===i?next:g)
  const bind=(f:Focus)=>{
    if(f.id!==next.id)return f
    const {group,notice}=restoreFocus(old,f)
    return group&&!notice?captureFocus(groups,groups[old.indexOf(group)],f.choice):f
  }
  const rebind=(combo:Combo):Combo=>({...combo,steps:combo.steps.map(s=>s.skill?{...s,skill:bind(s.skill)}:s)})
  const combat=plan.combat&&{...plan.combat}
  if(combat)for(const scene of ['boss','mapping'] as const){
    const choice=combat[scene]
    if(choice)combat[scene]={...choice,focus:choice.focus&&bind(choice.focus),combo:choice.combo&&rebind(choice.combo)}
  }
  return {skills:{...skills,groups},combat,rebind}
}

function scene(d:Assessment['damage']){
  return d&&{from:d.from,to:d.to,dps:d.percent,area:d.area.percent}
}

export function supportRatings(start:Start,opts:Preferences,{index,weapon,replace}:SupportTarget,options:Iterable<Support>=supports.values()){
  const {plan,before,items}=start
  const native=weapon?.startsWith('grant/')?before.grantedSkills.find(w=>w.key===weapon):weapon?weaponSkills(plan,items,n=>before.alternate(n).activeGear).find(w=>w.key===weapon):undefined
  if(weapon&&!native)throw Error('找不到武器自带技能')
  const g:Link=native?weaponGroup(native):before.loadout.groups[index]
  const base=measures(before,before.gear,items,start,opts)
  const existing=new Map(currentRequirements(start).map(d=>[d.key,d.amount]))
  const views=[start,start.other]
  const casts=new Set<WeaponSet>()
  for(const view of views){
    if(view?.active?.index===index)casts.add(view.active.sim.mode)
    for(const step of view?.rotation?.rows??[])
      if(step.enabled&&step.group===index+1&&step.mode)casts.add(step.mode)
    for(const minion of view?.rotation?.minions??[])if(minion.group===index+1)casts.add(minion.mode)
    if(view?.active?.sim.minions.some(m=>m.group===index+1))casts.add(view.active.sim.mode)
  }
  const combo=casts.size>0&&!views.some(v=>v?.active?.index===index)
  const modes=casts.size?[...casts]:[g.weaponSet??before.loadout.mode]
  function ignored(p:Profile,group:Link,s:Support){
    return modes.some(mode=>{
      const hit=previewHit(group,p.alternate(mode))
      return hit?.reason===null&&hit.ignored.some(name=>(name===s.name||name===s.name+'（部分）')&&(!combo||ignoredInCombo(g.id,name)))
    })
  }
  const linked=socketed(g)
  const original=native?[]:linked.filter(s=>ignored(before,g,s)).map(s=>s.name)
  const notices=views.flatMap(v=>!v||v.dps!=null?[]:[
    (v.c.scene==='mapping'?'刷图':'首领战')+' · '+(v.notice||'缺少可计算的输出技能')
  ])
  if(!native&&g.enabled&&!casts.size&&!notices.length)
    notices.push('本组未直接参与输出，仅计入对当前方案的间接影响。可在战斗设置中调整。')
  function score(next:Link,removed?:Support,added?:Support){
    const edit=native?{skills:setWeaponLinks(before.loadout,native,next.supports),rebind:undefined}:editSkillGroup(plan,index,next)
    const result=assessPlan(start,{...plan,skills:edit.skills},edit.rebind)
    const {after,damage,dual}=result
    const measuresAfter=measures(after,after.gear,items,start,opts)
    const rating=rate(base,measuresAfter,result,opts)
    const {score,scenes,output,travel,defence,missing,lethal,unavailable}=rating
    const issues=result.deficits.filter(d=>d.amount>(existing.get(d.key)??0)).map(d=>d.message)
    const warnings:string[]=[]
    if(unavailable.length)issues.push(unavailable.join('、')+'无法计算输出')
    if(lethal.length)issues.push('新增一击风险')
    if(missing)warnings.push('部分评分')
    if(removed&&original.includes(removed.name))warnings.push('原辅助未完整计入')
    if(!native&&added&&ignored(after,next,added))warnings.push('新辅助未完整计入')
    const cast=native?after:skillProfile(next,after)
    const from=native?before:skillProfile(g,before)
    if((!native||'node' in native)&&g.enabled){
      if(cast.spirit.left<0&&!issues.some(s=>s.includes('精魂不足')))
        issues.push('武器组 '+weaponLabel(cast.loadout.mode)+' · 精魂不足，缺少 '+(-cast.spirit.left))
      if(cast.spirit.unknown||next.override!=null)warnings.push('精魂保留需复核')
    }
    const recommended=score!=null&&score>0.005&&!issues.length&&!warnings.length&&g.enabled
    return {score,scenes,output,travel,defence,recommended,issues,warnings,
      mapping:scene(dual?.mapping?damage:dual?.alternate),boss:scene(dual?.mapping?dual.alternate:damage),
      spirit:{from:from.spirit.left,to:cast.spirit.left}}
  }
  const removals=linked.map(s=>{
    const next=detach(g,s.id,native?.skill)
    return {count:linked.length-next.supports.length,rating:score(next,s)}
  })
  const candidates=new Map<string,ReturnType<typeof score>>()
  // Weapon links only affect colours. Granted skills may also reserve Spirit.
  const colors=new Map<number,ReturnType<typeof score>>()
  if(replace!=null||g.supports.length<(native?.limit??5))for(const s of options){
    const {next}=supportChange(g,s,replace,native?.skill,native?.limit)
    if(!next)continue
    const result=colors.get(s.color)??score(next,replace==null?undefined:linked[replace],s)
    if(native&&'slot' in native)colors.set(s.color,result)
    candidates.set(s.id,result)
  }
  return {candidates,removals,notices,original}
}

export function weaponGroup(w:NativeSkill):Link{
  return {id:w.id,level:w.level,count:1,enabled:w.enabled,quality:0,supports:w.supports}
}
export type SupportRating=ReturnType<typeof supportRatings>['removals'][number]['rating']

export function compareSupports(a?:SupportRating,b?:SupportRating){
  return Number(!!b?.recommended)-Number(!!a?.recommended)||
    Number(!!a?.issues.length)-Number(!!b?.issues.length)||
    (b?.score??-Infinity)-(a?.score??-Infinity)||0
}
