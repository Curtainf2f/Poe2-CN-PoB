import grantData from '../data/passiveGrants.json' with {type:'json'}
import weaponData from '../data/weaponSkills.json' with {type:'json'}
import type {WeaponSet} from './equipment.ts'
import snapshot from '../data/gems.json' with {type:'json'}
import summons from '../data/minions.json' with {type:'json'}

type Gem={id:string,name:string,en:string,path:string,color:number,tier:number,tags:string[]}
export type Skill=Gem&{support?:false,types:string[],minions:string[],time:number,weapon:string,req:number[],attributes:[number,number,number],
  efficiency:number,spirit?:number[],mana?:number[],crit?:number[],element?:string,hits?:[number,number,number][]}
const attributeNames=['力量','敏捷','智慧'] as const
export function attributeRequirement(base:number,stats?:ReadonlyMap<string,number>,martial=false,rounding=Math.floor){
  const reduction=(stats?.get('装备与技能宝石属性需求降低%')??0)+(martial?stats?.get('战斗武器属性需求降低%')??0:0)
  return rounding(base*Math.max(0,100-reduction)/100)
}
// Gems.lua supplies percentages. Use the base gem's required character level,
// including zero for tier 1. Keep the low-level 4 and 7 shown by PoE2DB.
export function skillRequirements(s:Skill,level:number,stats?:ReadonlyMap<string,number>){
  const required=s.req[level-1]
  return attributeNames.flatMap((name,i)=>{
    const weight=s.attributes[i]
    if(!weight)return []
    const base=4+Math.round((5+(required-3)*1.7)*(weight/100)**0.9)
    return [{name:attributeNames[stats?.get('最高属性索引')??i]??name,value:attributeRequirement(base,stats)}]
  })
}
export type Support=Gem&{support:true,need:string[],ban:string[],add:string[],ignore:boolean,family:string[],
  reserve:number,extra:number,cost:number,spell?:{speed:number,speedMore:number,damageMore:number,noCrit:boolean}}
export type Link={id:string,level:number,quality:number,enabled:boolean,count:number,autoCount?:boolean,supports:string[],override?:number,weaponSet?:WeaponSet}
export const nativeSkills=weaponData.skills
export type NativeId=keyof typeof nativeSkills
export type GrantLink={id:string,supports:string[]}
export const grants=new Map(Object.entries(grantData.table).map(([en,g])=>[g.id,{...g,en}]))
export type WeaponLink={mode:WeaponSet,slot:'主手'|'副手',id:NativeId,supports:string[]}
export const weaponKey=(w:Omit<WeaponLink,'supports'>)=>[w.mode,w.slot,w.id].join('/')
export type SkillReference={source:'升华'|'技能槽',name:string,level:number,sockets:string[],reserve?:number,
  levels?:number[],count?:number,spark?:boolean,hits?:number}
export const isZealot=(r:SkillReference)=>/^灵体[：:]混沌狂热者$/.test(r.name)
export const isMagus=(r:SkillReference)=>r.source==='升华'&&r.name==='恶魔术士'
export type Loadout={version:string,spirit:number,level:number,mode:WeaponSet,groups:Link[],weaponLinks?:WeaponLink[],grantLinks?:GrantLink[],references?:SkillReference[]}
const gems=snapshot.gems as unknown as (Skill|Support)[]
export const skills=new Map(gems.filter((g):g is Skill=>!g.support).map(g=>[g.id,g]))
export const supports=new Map(gems.filter((g):g is Support=>!!g.support).map(g=>[g.id,g]))
export const emptyLoadout=():Loadout=>({version:snapshot.version,mode:1,level:1,spirit:0,groups:[]})
export const link=(skill:Skill):Link=>({id:skill.id,level:skill.tier,quality:0,count:1,enabled:true,supports:[]})
export const isMulti=(skill:Skill)=>skill.types.includes('MultipleReservation')
export const countLimit=(skill:Skill)=>skill.id==='RaiseZombiePlayer'?10:isMulti(skill)?99:1
export const socketed=(group:Pick<Link,'supports'>)=>group.supports.map(id=>supports.get(id)!)
export const canReserve=(g:Link)=>!!skills.get(g.id)?.types.includes('HasReservation')||socketed(g).some(s=>s.extra>0)
export function matches(tokens:string[],types:Set<string>){
  // The upstream expressions are postfix. Independent results form an implicit OR.
  const stack:boolean[]=[]
  for(const t of tokens){
    if(t==='NOT') stack.push(!stack.pop())
    else if(t==='AND'||t==='OR'){
      const b=stack.pop()!,a=stack.pop()!
      stack.push(t==='AND'?a&&b:a||b)
    }else stack.push(types.has(t))
  }
  return stack.some(Boolean)
}
export type SupportTarget=Pick<Skill,'types'|'minions'>
// Check a built-in effect separately from its parent. A leap's Hit tag
// and the triggered mark's Mark tag cannot satisfy a single AND expression.
const triggeredHit=['Attack','Hit','Area','Triggerable','Triggered','InbuiltTrigger','AttackInPlace']
const triggeredEffects=new Map<string,SupportTarget>([
  ['IntimidatePlayer',{types:[...triggeredHit,'Melee'],minions:[]}],
  ['WindDancerPlayer',{types:[...triggeredHit,'Cooldown','NoAttackOrCastTime'],minions:[]}],
  // WolfPounceMarkPlayer, act_str.lua. Pounce itself has no Mark or Duration tag.
  ['WolfPouncePlayer',{types:['Triggered','InbuiltTrigger','Triggerable','Mark','Limit','Duration','AttackInPlace','Wolf'],minions:[]}]
])
function supportConflict(target:SupportTarget,support:Support,added:string[]){
  const types=new Set([...target.types,...added])
  if(matches(support.ban,types))return '命中排除条件'
  if(!support.ignore)for(const type of target.minions)types.add(type)
  return support.need.length&&!matches(support.need,types)?'技能类型不符':''
}
export function conflict(g:Pick<Link,'id'|'supports'>,candidate:Support,main:SupportTarget=skills.get(g.id)!,limit=5){
  const existing=socketed(g)
  if(g.supports.includes(candidate.id)) return '已连接'
  const same=existing.find(s=>s.family.some(f=>candidate.family.includes(f)))
  if(same) return '和「'+same.name+'」同组'
  const all=[...existing,candidate]
  // Never use a support's own added types to satisfy its requirements.
  for(const support of all){
    const added=all.filter(s=>s!==support).flatMap(s=>s.add)
    // Ammo skills describe the reload. The fired bolt also supplies the gem's area tag.
    if(main.types.includes('CrossbowAmmoSkill')&&skills.get(g.id)?.tags.includes('效果区域'))added.push('Area')
    const reason=supportConflict(main,support,added)
    if(!reason)continue
    const triggered=triggeredEffects.get(g.id)
    if(triggered&&!supportConflict(triggered,support,added))continue
    return (support===candidate?'':'会令「'+support.name+'」失效 · ')+reason
  }
  return g.supports.length>=limit?'已有 '+limit+' 个辅助':''
}

// Check in save-file order. A replacement may keep a dependent gem working,
// but must never silently drop it or move it ahead of its prerequisite.
export function supportChange(g:Link,s:Support,replace?:number,main?:SupportTarget,limit=5){
  const slot=replace??g.supports.length
  if(replace!=null&&(!g.supports[slot]||slot>=limit))return {reason:'孔位未解锁'}
  if(g.supports.includes(s.id))return {reason:'已连接'}
  const next={...g,supports:g.supports.slice(0,slot)}
  const reason=conflict(next,s,main,limit)
  if(reason)return {reason}
  next.supports.push(s.id)
  for(const id of g.supports.slice(slot+1)){
    const rest=supports.get(id)!
    const error=conflict(next,rest,main)
    if(error)return {reason:'会令「'+rest.name+'」失效 · '+error}
    next.supports.push(id)
  }
  if(!canReserve(next))delete next.override
  return {reason:'',next}
}
export function detach(g:Link,id:string,main?:SupportTarget){
  const next:Link={...g,supports:[]}
  for(const s of socketed(g)) if(s.id!==id&&!conflict(next,s,main)) next.supports.push(s.id)
  if(!canReserve(next)) delete next.override
  return next
}
export function reservation(g:Link,level=g.level,bonusEfficiency=0,discount=0){
  const skill=skills.get(g.id), links=socketed(g)
  const extraLevels:Record<string,number[]>=summons.spirit
  // Granted skills in this snapshot have no intrinsic Spirit cost.
  const base=grants.has(g.id)?0:level>20&&skill?.spirit?extraLevels[g.id]?.[level-21]:skill?.spirit?.[level-1]
  const extra=links.reduce((total,s)=>total+s.extra,0)
  const multiplier=Math.floor(links.reduce((n,s)=>n*(1+s.reserve/100),1)*10000+1e-7)/10000
  const efficiency=Math.trunc((skill?.efficiency??0)*g.quality)+bonusEfficiency
  const each=base===undefined&&skill?.types.includes('HasReservation')?null:
    Math.round(((base??0)+extra)*multiplier*(1-discount/100)/(1+efficiency/100))
  const estimate=each===null?null:each*(skill&&isMulti(skill)?g.count:1)
  return {base,extra,multiplier,efficiency,each,estimate,total:g.override??estimate}
}
export const enabledIn=(g:Link,mode:WeaponSet)=>g.enabled&&(!g.weaponSet||g.weaponSet===mode)

// Keep the saved count as the manual setting. Only this weapon set's
// effective reservations participate, and no allocation mutates the loadout.
export function spiritBudget(plan:Loadout,reserve:(group:Link)=>ReturnType<typeof reservation>=reservation,granted:Link[]=[]){
  let used=0,unknown=0
  // The share gives the actual per-spectre reservation after modifiers.
  // The ascendancy grants a free companion. Its spells consume mana instead.
  for(const r of plan.references??[]){
    if(!/^灵体[：:]/.test(r.name)||r.count===0)continue
    if(r.reserve===undefined)unknown++
    else used+=r.reserve*(r.count??1)
  }
  const reservations=new Map<Link,ReturnType<typeof reservation>&{auto:boolean,count:number}>()
  const multi=plan.groups.filter(g=>enabledIn(g,plan.mode)&&isMulti(skills.get(g.id)!))
  for(const group of [...granted,...plan.groups]){
    const r=reserve(group)
    // Legacy imports stored 1 even if the share did not supply a count.
    // Preserve explicit counts and mixed rosters unless the user opts in.
    const auto=group.override===undefined&&!grants.has(group.id)&&isMulti(skills.get(group.id)!)&&
      (group.autoCount??(group.count===1&&multi.length===1&&multi[0]===group))
    reservations.set(group,{...r,auto,count:group.count})
    if(!enabledIn(group,plan.mode))continue
    if(r.total===null)unknown++
    else if(!auto)used+=r.total
  }
  // Fixed reservations have priority regardless of their position. Multiple
  // explicitly automatic groups draw from the remaining pool in list order.
  for(const group of multi){
    const r=reservations.get(group)!
    if(!r.auto)continue
    r.count=!unknown&&r.each&&r.each>0?Math.min(countLimit(skills.get(group.id)!),Math.max(0,Math.floor((plan.spirit-used)/r.each))):0
    r.total=r.estimate=unknown||!r.each?null:r.count*r.each
    used+=r.total??0
  }
  return {reservations,spirit:{used,unknown,left:plan.spirit-used}}
}
export const ledger=(plan:Loadout)=>spiritBudget(plan).spirit
function invalid():never{throw new Error('技能组合或数据版本不兼容')}
const int=(n:number,lo:number,hi:number)=>Number.isInteger(n)&&n>=lo&&n<=hi
export function readLoadout(data:Loadout,third=false):Loadout{
  if(data?.version!==snapshot.version||!int(data.level,1,100)||!int(data.spirit,0,99999)||
     ![1,2].includes(data.mode)&&!(third&&data.mode===3)||!Array.isArray(data.groups)) invalid()
  const groups=data.groups.map(g=>{
    const skill=skills.get(g?.id)
    if(!skill||!int(g.level,skill.tier,20)||!int(g.quality,0,20)||!int(g.count,1,countLimit(skill))||
       typeof g.enabled!=='boolean'||!Array.isArray(g.supports)) invalid()
    const next:Link={id:g.id,level:g.level,quality:g.quality,count:g.count,enabled:g.enabled,supports:[]}
    if(g.autoCount!==undefined){
      if(!isMulti(skill)||typeof g.autoCount!=='boolean'||g.autoCount&&g.override!==undefined)invalid()
      next.autoCount=g.autoCount
    }
    if(g.weaponSet!==undefined){
      if(g.weaponSet!==1&&g.weaponSet!==2&&!(third&&g.weaponSet===3))invalid()
      next.weaponSet=g.weaponSet
    }
    for(const id of g.supports){
      const s=supports.get(id)
      if(!s||conflict(next,s)) invalid()
      next.supports.push(id)
    }
    if(g.override!==undefined){
      if(!canReserve(next)||!int(g.override,0,99999)) invalid()
      next.override=g.override
    }
    return next
  })
  const result:Loadout={version:snapshot.version,mode:data.mode,level:data.level,spirit:data.spirit,groups}
  if(data.references!==undefined){
    if(!Array.isArray(data.references))invalid()
    result.references=data.references.map(row=>{
      if(!row||!['升华','技能槽'].includes(row.source)||typeof row.name!=='string'||!int(row.level,0,100)||
        !Array.isArray(row.sockets)||row.sockets.some(s=>typeof s!=='string')||
        row.reserve!==undefined&&!int(row.reserve,0,99999))invalid()
      const {source,name,level,sockets,reserve,levels,count,spark,hits}=row
      if(levels!==undefined&&(!Array.isArray(levels)||levels.length!==sockets.length||levels.some(n=>!int(n,0,40)))||
        count!==undefined&&!int(count,0,isMagus(row)?1:99)||spark!==undefined&&typeof spark!=='boolean'||
        hits!==undefined&&!int(hits,1,20))invalid()
      const result:SkillReference={source,name,level,sockets}
      if(reserve!==undefined)result.reserve=reserve
      if(levels!==undefined)result.levels=levels
      if(count!==undefined)result.count=count
      if(spark!==undefined)result.spark=spark
      if(hits!==undefined)result.hits=hits
      return result
    })
  }
  if(data.grantLinks!==undefined){
    if(!Array.isArray(data.grantLinks))invalid()
    const seen=new Set<string>()
    result.grantLinks=data.grantLinks.map(w=>{
      const skill=grants.get(w?.id)
      if(!skill||!Array.isArray(w.supports)||seen.has(w.id))invalid()
      seen.add(w.id)
      const next:GrantLink={id:w.id,supports:[]}
      for(const id of w.supports){
        const s=supports.get(id)
        if(!s||conflict(next,s,skill))invalid()
        next.supports.push(id)
      }
      return next
    })
  }
  if(data.weaponLinks!==undefined){
    if(!Array.isArray(data.weaponLinks))invalid()
    const seen=new Set<string>()
    result.weaponLinks=data.weaponLinks.map(w=>{
      if(!w||![1,2,3].includes(w.mode)||!['主手','副手'].includes(w.slot)||typeof w.id!=='string'||
        !Object.hasOwn(nativeSkills,w.id)||!Array.isArray(w.supports)||seen.has(weaponKey(w)))invalid()
      seen.add(weaponKey(w))
      const next:WeaponLink={mode:w.mode,slot:w.slot,id:w.id,supports:[]}
      for(const id of w.supports){
        const s=supports.get(id)
        if(!s||conflict(next,s,nativeSkills[w.id]))invalid()
        next.supports.push(id)
      }
      return next
    })
  }
  return result
}

