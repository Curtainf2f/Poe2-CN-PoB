import {weaponMasterNode} from './passiveRules.ts'
import {active,counts,emptyRoute,node,prune,readRoute,type Mode,type Route} from './passives.ts'
import {weaponLabel,weaponSets,type WeaponSet} from './equipment.ts'
import {campaignPoints} from './campaign.ts'
import type {Plan} from './plans.ts'

export type Trees=Pick<Plan,'route'|'route2'|'route3'>
export function treeFor(plan:Trees,mode:WeaponSet){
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
  const third=plan.route3??(weaponSets(plan).includes(3)?(plan.route2?first:project(3)):undefined)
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
  return {trees,sets,owners,shared}
}
export type CombinedTree=ReturnType<typeof combinedTree>
export function ownerLabel(map:CombinedTree,id:number){
  const list=map.owners.get(id)
  return !list?'':list[0]===0?'共享':'武器组 '+list.map(i=>weaponLabel(i as WeaponSet)).join('、')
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
    for(const id of next.ids)if(next.jewels[id]!==shared.jewels[id])jewels[id]=next.jewels[id]
    const updated={...r,ids:[...r.ids.filter(id=>!removed.has(id)),...added.filter(id=>!r.ids.includes(id))],choices,jewels}
    return isolated?updated:prune(updated)
  }
  return {route:apply(trees.route),route2:apply(trees.route2),
    ...(trees.route3?{route3:map.sets.includes(3)?apply(trees.route3):trees.route3}:{})}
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
  return {levelPoints,story,granted,ordinary,converted,weapon,perSet,sets,asc,shared,spent,total,
    mastery:map.shared.ids.includes(weaponMasterNode)?1:0,
    left:Math.max(0,ordinary-total),excess,weaponExcess,over:!!(excess||weaponExcess||asc>8)}
}
export type PassiveBudget=ReturnType<typeof passiveBudget>
export function pointWarnings(b:PassiveBudget){
  const messages:string[]=[]
  if(b.excess)messages.push('普通天赋超出 '+b.excess+' 点')
  for(const s of b.sets)if(s.over)messages.push('武器组 '+weaponLabel(s.mode)+' 专属超出 '+s.over+' 点')
  if(b.asc>8)messages.push('升华超出 '+(b.asc-8)+' 点')
  return messages
}
function ascendancy(r:Route){
  return r.ids.filter(sharedAsc).sort((a,b)=>a-b).map(id=>[id,r.choices[id],r.jewels[id]])
}
export function checkTrees(first:Route,second:Route){
  if(first.role!==second.role||first.asc!==second.asc||first.budget!==second.budget||
    Object.keys(first.weapons).length||Object.keys(second.weapons).length||
    JSON.stringify(ascendancy(first))!==JSON.stringify(ascendancy(second)))
    throw Error('各组独立天赋树须共用职业、升华及预算，且不能再包含分组标记')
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
export function editTree(plan:Trees,mode:WeaponSet,next:Route):Trees{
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
  return {route,route2,...(third?{route3:mode===3?next:syncTree(third,next)}:{})}
}
