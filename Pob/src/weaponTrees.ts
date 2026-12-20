import {weaponMasterNode} from './passiveRules.ts'
import {active,counts,emptyRoute,node,prune,readRoute,sharedOnly,WeaponTreeError,type Mode,type Route} from './passives.ts'
import {weaponLabel,weaponSets,type WeaponSet} from './equipment.ts'
import {campaignPoints} from './campaign.ts'
import {jewelIndex,writeSlot} from './jewelStats.ts'
import type {Plan} from './plans.ts'

export type Trees=Pick<Plan,'route'|'route2'|'route3'>
// Older imports can omit III. Copying I would duplicate every I-only node.
function inheritedThird(first:Route,second:Route){
  const ids=new Set(second.ids)
  return prune({...first,ids:first.ids.filter(id=>!weaponMastery(id)&&ids.has(id)&&first.choices[id]===second.choices[id])})
}
export function treeFor(plan:Trees,mode:WeaponSet){
  if(mode===3&&!plan.route3&&plan.route&&plan.route2&&weaponSets(plan).includes(3))
    return inheritedThird(plan.route,plan.route2)
  return (mode===3?plan.route3:mode===2?plan.route2:undefined)??plan.route??emptyRoute()
}

// A legacy route contains shared points and both sets' exclusive nodes. Split
// only when editing, so opening an old build never rewrites its allocation.
export function splitTrees(plan:Trees){
  const r=plan.route??emptyRoute()
  function project(mode:WeaponSet):Route{
    const ids=r.ids.filter(id=>active(r,id,mode))
    const pick=<T>(map:Record<number,T>)=>Object.fromEntries(ids.filter(id=>id in map).map(id=>[id,map[id]]))
    return {...r,ids,weapons:{},choices:pick(r.choices),jewels:pick(r.jewels)}
  }
  const first=plan.route2?r:project(1)
  const third=plan.route3??(weaponSets(plan).includes(3)?(plan.route2?inheritedThird(first,plan.route2):project(3)):undefined)
  return {route:first,route2:plan.route2??project(2),...(third?{route3:third}:{})}
}

export function weaponMastery(id:number){return node(id).parent===weaponMasterNode}
export function sharedAsc(id:number){return node(id).branch&&!weaponMastery(id)}

// A node reached through separate paths cannot become a shared starting point
// for later allocations. Only keep the connected part of the intersection.
export function combinedTree(plan:Trees){
  const trees=splitTrees(plan),sets=weaponSets(plan)
  const first=trees.route
  const owners=new Map<number,Mode[]>()
  for(const set of sets){
    for(const id of treeFor(trees,set).ids){
      if(!owners.has(id))owners.set(id,[])
      owners.get(id)!.push(set)
    }
  }
  const shared=prune({...first,ids:first.ids.filter(id=>!weaponMastery(id)&&
    owners.get(id)?.length===sets.length&&sets.every(set=>treeFor(trees,set).choices[id]===first.choices[id]))})
  for(const id of shared.ids)owners.set(id,[0])
  // Free weapon masteries may repeat. Paid nodes must be either connected
  // through the shared tree or exclusive to exactly one active set.
  const conflicts:number[]=[]
  for(const [id,list] of owners)if(list.length>1&&!node(id).branch)conflicts.push(id)
  return {trees,sets,owners,shared,conflicts}
}
export type CombinedTree=ReturnType<typeof combinedTree>
export const exclusiveRule='同一节点不能由多个武器组分别点亮。请退回重复点，或在共享天赋中连通并统一属性。'
export function occupied(map:CombinedTree,set:WeaponSet,id:number){
  const owners=map.owners.get(id)
  return !!owners&&owners[0]!==0&&!owners.includes(set)&&!node(id).branch
}
// Merely finding the same socket in each set is insufficient: the entire
// connecting path (including attribute choices) must be shared as well.
function invalidSharedPath({owners}:CombinedTree){
  for(const [id,list] of owners)if(list[0]!==0&&sharedOnly(node(id)))return id
}
// Opening or re-serialising a library must not erase older overlapping
// routes. Keep the existing hard error for illegal sockets and keystones.
export function checkStoredTrees(plan:Trees,context=''){
  if(!plan.route||!plan.route2&&!Object.keys(plan.route.weapons).length)return
  const sets=weaponSets(plan)
  if(!sets.some(set=>treeFor(plan,set).ids.some(id=>sharedOnly(node(id)))))return
  const id=invalidSharedPath(combinedTree(plan))
  if(id!=null)throw new WeaponTreeError(id,context)
}
// An old build can be repaired one branch at a time. A weapon edit cannot
// implicitly promote another set's node even if it completes the intersection.
export function weaponProblem(plan:Trees,previous?:CombinedTree,set?:WeaponSet,context=''){
  if(!plan.route2&&!Object.keys(plan.route?.weapons??{}).length)return
  const map=combinedTree(plan)
  const id=invalidSharedPath(map)
  if(id!=null)return new WeaponTreeError(id,context)
  if(previous&&set){
    const taken=treeFor(map.trees,set).ids.find(k=>occupied(previous,set,k))
    if(taken!=null)return new WeaponTreeError(taken,context,'已由'+ownerLabel(previous,taken)+' 点亮。'+exclusiveRule)
  }
  for(const k of map.conflicts){
    const before=previous?.owners.get(k)
    if(before&&before.length>1&&map.owners.get(k)!.every(mode=>before.includes(mode)))continue
    return new WeaponTreeError(k,context,'在'+ownerLabel(map,k)+' 重复。'+exclusiveRule)
  }
}
export function checkWeaponTrees(plan:Trees,context='',previous?:CombinedTree){
  const error=weaponProblem(plan,previous,undefined,context)
  if(error)throw error
}
export function ownerLabel(map:CombinedTree,id:number){
  const list=map.owners.get(id)
  return !list?'':list[0]===0?'共享':'武器组 '+list.map(i=>weaponLabel(i as WeaponSet)).join('、')
}

// The parked third set keeps its own paths, but has no separate inventory.
// A refunded socket must not restore a stale item on the next unlock.
export function syncJewels(other:Route,shared:Route){
  const jewels={...other.jewels}
  for(const id of other.ids){
    const item=jewelIndex(shared.jewels[id])
    if(item===jewelIndex(jewels[id]))continue
    writeSlot(jewels,id,item)
  }
  return {...other,jewels}
}

// Apply just the changes to the shared ordinary path. Keep local choices,
// jewel notes and free masteries, pruning newly disconnected branches per set.
export function editShared(map:CombinedTree,next:Route,isolated=false):Trees{
  const {shared,trees}=map
  const ids=new Set(next.ids)
  const removed=new Set(shared.ids.filter(id=>!ids.has(id)))
  const added=next.ids.filter(id=>!map.owners.has(id)||map.owners.get(id)![0]!==0)
  function apply(r:Route){
    const choices={...r.choices,...next.choices},jewels={...r.jewels}
    for(const id of next.ids)if(next.jewels[id]!==shared.jewels[id]){
      if(id in next.jewels)jewels[id]=next.jewels[id]
      else delete jewels[id]
    }
    const updated={...r,ids:[...r.ids.filter(id=>!removed.has(id)),...added.filter(id=>!r.ids.includes(id))],choices,jewels}
    return isolated?updated:prune(updated)
  }
  return {route:apply(trees.route),route2:apply(trees.route2),
    ...(trees.route3?{route3:map.sets.includes(3)?apply(trees.route3):syncJewels(trees.route3,next)}:{})}
}

export function passiveBudget(plan:Pick<Plan,'skills'|'campaign'>&Trees,map=combinedTree(plan)){
  const story=campaignPoints(plan.campaign)
  const levelPoints=(plan.skills?.level??1)-1
  const {shared,asc,granted}=counts(map.shared)
  const ordinary=levelPoints+story.total+granted
  // Manifold Master and Weapon Master convert existing points, never grant them.
  const converted=Math.min(levelPoints+story.ordinary+granted,
    (map.shared.ids.includes(weaponMasterNode)?6:0)+(map.shared.ids.includes(8272)?100:0))
  const weapon=story.weapon+converted
  const perSet=Math.max(0,Math.min(weapon,ordinary-shared))
  const sets=map.sets.map(mode=>{
    const route=treeFor(map.trees,mode),total=counts(route).total
    const used=total-shared
    const mastery=route.ids.some(weaponMastery)?1:0
    return {mode,total,used,mastery,remaining:weapon-used,left:Math.max(0,perSet-used),over:Math.max(0,used-weapon)}
  })
  const spent=Math.max(...sets.map(s=>s.used))
  const total=shared+spent
  const excess=Math.max(0,total-ordinary),weaponExcess=Math.max(0,spent-weapon)
  return {levelPoints,story,granted,ordinary,converted,weapon,perSet,sets,asc,shared,spent,total,conflicts:map.conflicts,
    mastery:map.shared.ids.includes(weaponMasterNode)?1:0,
    left:Math.max(0,ordinary-total),excess,weaponExcess,over:!!(excess||weaponExcess||asc>8)}
}
export type PassiveBudget=ReturnType<typeof passiveBudget>
export function pointWarnings(b:PassiveBudget){
  const messages:string[]=[]
  if(b.excess)messages.push('普通天赋超出 '+b.excess+' 点')
  for(const s of b.sets)if(s.over)messages.push('武器组 '+weaponLabel(s.mode)+' 专属超出 '+s.over+' 点')
  if(b.asc>8)messages.push('升华超出 '+(b.asc-8)+' 点')
  if(b.conflicts.length)messages.push('武器组有 '+b.conflicts.length+' 个重复节点（#'+b.conflicts.join('、#')+'）。'+exclusiveRule)
  return messages
}
function ascendancy(r:Route){
  return r.ids.filter(sharedAsc).sort((a,b)=>a-b).map(id=>[id,r.choices[id],r.jewels[id]])
}
export function checkTrees(first:Route,second:Route,third?:Route,restore=false){
  for(const other of third?[second,third]:[second]){
    if(first.role!==other.role||first.asc!==other.asc||first.budget!==other.budget||
      Object.keys(first.weapons).length||Object.keys(other.weapons).length||
      JSON.stringify(ascendancy(first))!==JSON.stringify(ascendancy(other)))
      throw Error('各组独立天赋树须共用职业、升华及预算，且不能再包含分组标记')
  }
  const plan={route:first,route2:second,route3:third}
  if(restore)checkStoredTrees(plan)
  else checkWeaponTrees(plan)
}

// Keep local ordinary nodes and free mastery while synchronising the shared ascendancy.
function syncTree(other:Route,next:Route){
  const local=other.role===next.role?other.ids.filter(id=>!node(id).branch||
    (weaponMastery(id)&&next.ids.includes(weaponMasterNode))):[]
  const branch=next.ids.filter(sharedAsc)
  function merge<T>(a:Record<number,T>,b:Record<number,T>){
    return Object.fromEntries([...local.filter(id=>id in a).map(id=>[id,a[id]]),
      ...branch.filter(id=>id in b).map(id=>[id,b[id]])])
  }
  const synced=other.role===next.role&&other.asc===next.asc&&other.budget===next.budget&&
    JSON.stringify(ascendancy(other))===JSON.stringify(ascendancy(next))?other:
    readRoute({...next,ids:[...local,...branch],choices:merge(other.choices,next.choices),jewels:merge(other.jewels,next.jewels)})
  return synced
}
// Intermediate trees used for isolated scoring or a multi-set import may
// temporarily disagree. Validate the completed edit before committing it.
export function projectTree(plan:Trees,mode:WeaponSet,next:Route):Trees{
  if(!plan.route2&&mode!==3)return {route:next}
  if(Object.keys(next.weapons).length)throw Error('独立天赋树不需要额外的分组标记')
  const trees=splitTrees(plan)
  const route=mode===1?next:syncTree(trees.route,next)
  const route2=mode===2?next:syncTree(trees.route2,next)
  // A newly unlocked set starts on the shared path, without spending I's
  // specialisation points. An existing (possibly parked) III keeps its choices.
  const unlocking=weaponSets({route}).includes(3)&&!weaponSets(trees).includes(3)
  const third=unlocking&&!trees.route3?.ids.some(id=>!node(id).branch)
    ?combinedTree(trees).shared:trees.route3
  return {route,route2,...(third?{route3:mode===3?next:syncTree(unlocking?syncJewels(third,route):third,next)}:{})}
}
export function editTree(plan:Trees,mode:WeaponSet,next:Route):Trees{
  const result=projectTree(plan,mode,next)
  const error=weaponProblem(result,result.route2?combinedTree(plan):undefined,mode)
  if(error)throw error
  return result
}
