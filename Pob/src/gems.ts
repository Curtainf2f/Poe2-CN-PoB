import snapshot from '../data/gems.json' with {type:'json'}

type Gem={id:string,name:string,en:string,path:string,color:number,tier:number,tags:string[]}
export type Skill=Gem&{support?:false,types:string[],minions:string[],time:number,weapon:string,req:number[],attributes:[number,number,number],
  efficiency:number,spirit?:number[],mana?:number[],crit?:number[],element?:string,hits?:[number,number,number][]}
const attributeNames=['力量','敏捷','智慧'] as const
// Gems.lua supplies percentages. Use the base gem's required character level,
// including zero for tier 1. Keep the low-level 4 and 7 shown by PoE2DB.
export function skillRequirements(s:Skill,level:number){
  const required=s.req[level-1]
  return attributeNames.flatMap((name,i)=>{
    const weight=s.attributes[i]
    return weight?[{name,value:4+Math.round((5+(required-3)*1.7)*(weight/100)**0.9)}]:[]
  })
}
export type Support=Gem&{support:true,need:string[],ban:string[],add:string[],ignore:boolean,family:string[],
  reserve:number,extra:number,cost:number,spell?:{speed:number,speedMore:number,damageMore:number,noCrit:boolean}}
export type Link={id:string,level:number,quality:number,enabled:boolean,count:number,supports:string[],override?:number,weaponSet?:1|2}
export type Loadout={version:string,spirit:number,level:number,mode:1|2,groups:Link[]}
const gems=snapshot.gems as unknown as (Skill|Support)[]
export const skills=new Map(gems.filter((g):g is Skill=>!g.support).map(g=>[g.id,g]))
export const supports=new Map(gems.filter((g):g is Support=>!!g.support).map(g=>[g.id,g]))
export const emptyLoadout=():Loadout=>({version:snapshot.version,spirit:0,level:1,mode:1,groups:[]})
export const link=(skill:Skill):Link=>({id:skill.id,level:skill.tier,quality:0,enabled:true,count:1,supports:[]})
export const isMulti=(skill:Skill)=>skill.types.includes('MultipleReservation')
export const socketed=(group:Link)=>group.supports.map(id=>supports.get(id)!)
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
export function conflict(g:Link,candidate:Support){
  const main=skills.get(g.id)!, existing=socketed(g)
  if(g.supports.includes(candidate.id)) return '已连接'
  const same=existing.find(s=>s.family.some(f=>candidate.family.includes(f)))
  if(same) return '和「'+same.name+'」同组'
  const all=[...existing,candidate]
  // Never use a support's own added types to satisfy its requirements.
  for(const support of all){
    const types=new Set([...main.types,...all.filter(s=>s!==support).flatMap(s=>s.add)])
    const who=support===candidate?'':'会令「'+support.name+'」失效 · '
    if(matches(support.ban,types)) return who+'命中排除条件'
    if(!support.ignore) for(const type of main.minions) types.add(type)
    if(support.need.length&&!matches(support.need,types)) return who+'技能类型不符'
  }
  return g.supports.length>=5?'已有 5 个辅助':''
}
export function detach(g:Link,id:string){
  const next:Link={...g,supports:[]}
  for(const s of socketed(g)) if(s.id!==id&&!conflict(next,s)) next.supports.push(s.id)
  if(!canReserve(next)) delete next.override
  return next
}
export function reservation(g:Link){
  const skill=skills.get(g.id)!, links=socketed(g)
  const base=skill.spirit?.[g.level-1]
  const extra=links.reduce((total,s)=>total+s.extra,0)
  const multiplier=Math.floor(links.reduce((n,s)=>n*(1+s.reserve/100),1)*10000+1e-7)/10000
  const efficiency=Math.trunc(skill.efficiency*g.quality)
  const each=base===undefined&&skill.types.includes('HasReservation')?null:
    Math.round(((base??0)+extra)*multiplier/(1+efficiency/100))
  const estimate=each===null?null:each*g.count
  return {base,extra,multiplier,efficiency,each,estimate,total:g.override??estimate}
}
export const enabledIn=(g:Link,mode:1|2)=>g.enabled&&(!g.weaponSet||g.weaponSet===mode)

export function ledger(plan:Loadout){
  let used=0,unknown=0
  for(const group of plan.groups){
    if(!enabledIn(group,plan.mode)) continue
    const value=reservation(group).total
    if(value===null) unknown++
    else used+=value
  }
  return {used,unknown,left:plan.spirit-used}
}
function invalid():never{throw new Error('技能组合或数据版本不兼容')}
const int=(n:number,lo:number,hi:number)=>Number.isInteger(n)&&n>=lo&&n<=hi
export function readLoadout(data:Loadout):Loadout{
  if(data?.version!==snapshot.version||!int(data.level,1,100)||!int(data.spirit,0,99999)||
     ![1,2].includes(data.mode)||!Array.isArray(data.groups)) invalid()
  const groups=data.groups.map(g=>{
    const skill=skills.get(g?.id)
    if(!skill||!int(g.level,skill.tier,20)||!int(g.quality,0,20)||!int(g.count,1,isMulti(skill)?99:1)||
       typeof g.enabled!=='boolean'||!Array.isArray(g.supports)) invalid()
    const next:Link={id:g.id,level:g.level,quality:g.quality,count:g.count,enabled:g.enabled,supports:[]}
    if(g.weaponSet!==undefined){
      if(g.weaponSet!==1&&g.weaponSet!==2)invalid()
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
  return {version:snapshot.version,mode:data.mode,level:data.level,spirit:data.spirit,groups}
}

