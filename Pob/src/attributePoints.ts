import {character,plannedStats,requiredFlatAttribute,rowValue,wearAttributes,wearRequirement,type Row} from './character.ts'
import {slots,weaponLabel,weaponSets,type Item,type WeaponSet} from './equipment.ts'
import {attributeRequirement,enabledIn,skillRequirements,skills,type Link} from './gems.ts'
import {active,attributes,attributeStep,node,type Mode,type Route} from './passives.ts'
import type {Plan} from './plans.ts'
import {combinedTree,splitTrees,treeFor} from './weaponTrees.ts'

type Profile=ReturnType<typeof character>
type SkillFilter=(g:Link,index:number,mode:WeaponSet)=>boolean
type Change={mode:Mode,from:string,to:string,ids:number[]}
export type AttributeShift={changes:Change[],count:number,note:string}
type Fit={plan:Plan,profile:Profile,shift?:AttributeShift}
type Options={
  modes?:readonly WeaponSet[],useSkill?:SkillFilter,
  accept?:(plan:Plan,profile:Profile)=>boolean
}

export function attributePoints(r:Route,mode:Mode){
  return r.ids.filter(id=>active(r,id,mode)&&node(id).kind==='attribute')
}

// A shared choice is made once, even when each set has a separate saved tree.
// Never split a shared point into new weapon specialisation points.
export function applyAttributeShift(plan:Plan,shift?:AttributeShift):Plan{
  if(!shift)return plan
  const {changes}=shift
  function update(r:Route,mode?:WeaponSet){
    const choices={...r.choices}
    for(const change of changes){
      if(mode&&change.mode&&change.mode!==mode)continue
      for(const id of change.ids)choices[id]=attributes.indexOf(change.to)
    }
    return {...r,choices}
  }
  if(!plan.route2)return {...plan,route:update(plan.route!)}
  const trees=splitTrees(plan)
  return {...plan,route:update(trees.route,1),route2:update(trees.route2,2),
    ...trees.route3&&weaponSets(plan).includes(3)&&{route3:update(trees.route3,3)}}
}

function pool(mode:Mode,r:Route,ids:number[]){
  const byStat=attributes.map((_,i)=>ids.filter(id=>r.choices[id]===i))
  return {mode,byStat,counts:byStat.map(a=>a.length),size:ids.length}
}
type Pool=ReturnType<typeof pool>
type Allocation={pool:Pool,delta:number[],cost:number}
function allocation(pool:Pool,delta:number[]):Allocation{
  return {pool,delta,cost:delta.reduce((sum,d)=>sum+Math.max(d,0),0)}
}
function describe(allocations:Allocation[]):AttributeShift{
  const changes:Change[]=[]
  let count=0
  for(const {pool:{mode,byStat},delta,cost} of allocations){
    count+=cost
    const left=delta.slice()
    for(let from=0;from<3;from++){
      let end=byStat[from].length
      for(let to=0;to<3;to++){
        const n=Math.min(-left[from],left[to])
        if(n<=0)continue
        changes.push({mode,from:attributes[from],to:attributes[to],ids:byStat[from].slice(end-n,end)})
        end-=n
        left[from]+=n
        left[to]-=n
      }
    }
  }
  const note='过路属性点需调整 '+count+' 点 · '+changes.map(c=>
    (c.mode?'组 '+weaponLabel(c.mode):'共享')+' '+c.from+'→'+c.to+' ×'+c.ids.length).join('，')
  return {changes,count,note}
}

function skillMinimum(p:ReturnType<typeof plannedStats>,useSkill?:SkillFilter){
  const need=[0,0,0]
  const {mode,groups}=p.loadout
  for(const [i,g] of groups.entries()){
    if(!enabledIn(g,mode)||useSkill&&!useSkill(g,i,mode))continue
    for(const {name,value} of skillRequirements(skills.get(g.id)!,g.level,p.skillStats)){
      const k=attributes.indexOf(name)
      need[k]=Math.max(need[k],value)
    }
  }
  return need
}
function missing(p:Profile,useSkill?:SkillFilter){
  return p.failures.some(f=>f.attribute)||skillMinimum(p,useSkill).some((n,i)=>n>p.rows.find(r=>r.name===attributes[i])!.value)
}

// Signed change in whole points. Evaluate against the unrounded row, including
// the item's own % exclusion, so rounding and reductions match wearFailures.
function pointDelta(stat:Row,n:number,stats:Map<string,number>){
  if(!n)return -Infinity
  const ratio=(100+stat.inc+stat.storyInc)/100*(100+(stats.get(stat.name+'总增%')??0))/100
  if(ratio<=0)return Infinity
  const flat=stat.base+stat.gear+stat.flat+stat.story+stat.penalty
  const d=Math.ceil((requiredFlatAttribute(n,ratio)-flat)/attributeStep)
  return rowValue({...stat,flat:stat.flat+d*attributeStep},stats)>=n?d:d+1
}
function minimums(items:Item[],plan:Plan,p:Profile,useSkill?:SkillFilter){
  const mode=p.loadout.mode
  const all=p.failures.length?plannedStats(items,plan,mode):p
  const points=(stat:Row,n:number)=>pointDelta(stat,n,all.skillStats)
  const need=[-Infinity,-Infinity,-Infinity]
  for(const slot of slots){
    const item=items[p.gear[slot]!]
    if(!item)continue
    for(const {key,needed,stat,other} of wearAttributes(all,slot,item)){
      const i=attributes.indexOf(key)
      let min=points(other,needed)
      // An alternate set might only be able to put the item on AFTER the
      // shared change. Check its initial requirement without the item first.
      const keep=points(stat,needed)
      if(slot!=='主手'&&slot!=='副手'&&keep<min)for(const m of p.sets){
        if(m===mode)continue
        const alt=p.alternate(m)
        if(alt.activeGear[slot]===p.gear[slot]){min=keep;break}
        const row=alt.rows.find(r=>r.name===key)!
        const initial=wearRequirement(item,key,alt)
        min=Math.max(keep,Math.min(min,pointDelta(row,initial,alt.skillStats)))
      }
      need[i]=Math.max(need[i],min)
    }
  }
  const gems=skillMinimum(all,useSkill)
  const rows=attributes.map(k=>all.rows.find(r=>r.name===k)!)
  // The highest stat can change when moving a point.
  if(all.skillStats.has('最高属性索引')&&gems.some(Boolean)){
    const n=Math.max(...gems)
    return rows.map((r,i)=>need.map((d,j)=>i===j?Math.max(d,points(r,n)):d))
  }
  return [need.map((d,i)=>Math.max(d,points(rows[i],gems[i])))]
}

// Enumerate counts, never individual node permutations. For a given shared
// distribution each set only needs to move the points its own minima lack.
function localChoice(pool:Pool,shared:number[],limits:number[][]){
  let best:Allocation|undefined
  for(const min of limits){
    const floor=min.map((n,i)=>Math.max(-pool.counts[i],n-shared[i]))
    const delta=floor.map(n=>Math.max(n,0))
    let left=delta[0]+delta[1]+delta[2]
    if(left>pool.size||best&&left>=best.cost)continue
    // On ties keep strength (life), then dexterity (accuracy).
    for(let i=2;i>=0&&left;i--){
      const take=Math.min(left,Math.max(0,-floor[i]))
      delta[i]-=take
      left-=take
    }
    if(!left)best=allocation(pool,delta)
  }
  return best
}

// Cheap base-only estimate for the loot filter after taking the old item off.
export function baseAttributeCost(items:Item[],plan:Plan,p:Profile,martial:boolean){
  const mode=p.loadout.mode
  const available=pool(mode,p.route,attributePoints(p.route,mode))
  const limits=minimums(items,plan,p)
  const rows=attributes.map(k=>p.rows.find(r=>r.name===k)!)
  return (base:{str:number,dex:number,int:number,category?:string})=>{
    if(base.category==='手套'&&p.skillStats.has('手套免属性需求'))return 0
    const extra=[base.str,base.dex,base.int].map((v,i)=>{
      const need=attributeRequirement(v*(p.giant&&martial?3:1),p.skillStats,martial)
      return pointDelta(rows[i],need,p.skillStats)
    })
    if(extra.every(v=>v<=0))return 0
    const combined=limits.map(limit=>limit.map((n,i)=>Math.max(n,extra[i])))
    return localChoice(available,[0,0,0],combined)?.cost
  }
}

export function fitAttributes(items:Item[],plan:Plan,profile:Profile,options:Options={}):Fit{
  const original={plan,profile}
  if(!plan.skills)return original
  const {modes=[profile.loadout.mode],useSkill,accept}=options
  if(!modes.some(m=>missing(profile.alternate(m),useSkill))&&(!accept||accept(plan,profile)))return original
  if(!plan.route)return original
  const first=plan.route
  const common=plan.route2?combinedTree(plan).shared:first
  const shared=pool(0,common,attributePoints(common,0))
  const ids=new Set(shared.byStat.flat())
  // Changing a shared point must not disable a previously usable reserve set.
  const required=shared.size?[...modes,...profile.sets.filter(m=>!modes.includes(m)&&
    !missing(profile.alternate(m),useSkill))]:modes
  const locals=required.map(m=>{
    const r=treeFor(plan,m)
    return pool(m,r,attributePoints(r,m).filter(id=>!ids.has(id)))
  })
  if(!shared.size&&!locals.some(g=>g.size))return original
  const sets=locals.map((local,i)=>({local,limits:minimums(items,plan,profile.alternate(required[i]),useSkill)}))
  function verify(allocations:Allocation[]):Fit|undefined{
    const shift=describe(allocations)
    const next=applyAttributeShift(plan,shift)
    const after=character({items,plans:[next],active:0},0,profile.loadout.mode)
    for(const mode of required){
      const p=after.alternate(mode)
      if(missing(p,useSkill)||p.spirit.left<Math.min(0,profile.alternate(mode).spirit.left))return
    }
    if(accept&&!accept(next,after))return
    return {plan:next,profile:after,shift}
  }
  // Most builds only have shared travel points. Solve their joint minimum
  // directly before considering alternative distributions for wear order.
  if(sets.every(s=>!s.local.size&&s.limits.length===1)){
    const min=attributes.map((_,i)=>Math.max(...sets.map(s=>s.limits[0][i])))
    const closest=localChoice(shared,[0,0,0],[min])
    if(!closest)return original
    if(closest.cost){
      const fit=verify([closest])
      if(fit)return fit
    }
  }
  const lower=shared.counts.map((n,i)=>Math.max(-n,...sets.map(({limits,local})=>
    Math.min(...limits.map(a=>a[i]))-local.size+local.counts[i])))
  const choices:{cost:number,allocations:Allocation[]}[]=[]
  for(let s=-lower[1]-lower[2];s>=lower[0];s--){
    for(let d=-s-lower[2];d>=lower[1];d--){
      const delta=[s,d,-s-d]
      const sharedChoice=allocation(shared,delta)
      const allocations=[sharedChoice]
      let cost=sharedChoice.cost
      for(const {local,limits} of sets){
        const choice=localChoice(local,delta,limits)
        if(!choice)break
        allocations.push(choice)
        cost+=choice.cost
      }
      if(cost&&allocations.length===sets.length+1)choices.push({cost,allocations})
    }
  }
  choices.sort((a,b)=>a.cost-b.cost||a.allocations[0].cost-b.allocations[0].cost)
  for(const {allocations} of choices){
    const fit=verify(allocations)
    if(fit)return fit
  }
  return original
}
