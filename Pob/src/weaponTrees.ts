import {weaponMasterNode} from './passiveRules.ts'
import {active,emptyRoute,node,readRoute,type Route} from './passives.ts'
import {weaponSets,type WeaponSet} from './equipment.ts'
import type {Plan} from './plans.ts'

export type Trees=Pick<Plan,'route'|'route2'|'route3'>
export function treeFor(plan:Trees,mode:WeaponSet){
  return (mode===3?plan.route3:mode===2?plan.route2:undefined)??plan.route??emptyRoute()
}

// A legacy route contains shared points and both sets' exclusive nodes. Split
// only when editing, so opening an old build never rewrites its allocation.
export function splitTrees(plan:Trees){
  const r=plan.route??emptyRoute()
  function project(mode:WeaponSet){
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
  const third=trees.route3??(weaponSets({route}).includes(3)?trees.route:undefined)
  return {route,route2,...(third?{route3:mode===3?next:syncTree(third,next)}:{})}
}
