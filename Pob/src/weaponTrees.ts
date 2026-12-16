import {active,emptyRoute,node,readRoute,type Route} from './passives.ts'
import type {Plan} from './plans.ts'

type Trees=Pick<Plan,'route'|'route2'>
export function treeFor(plan:Trees,mode:1|2){
  return (mode===2?plan.route2:undefined)??plan.route??emptyRoute()
}

// A legacy route contains shared points and both sets' exclusive nodes. Split
// only when editing, so opening an old build never rewrites its allocation.
export function splitTrees(plan:Trees){
  if(plan.route&&plan.route2)return {route:plan.route,route2:plan.route2}
  const r=plan.route??emptyRoute()
  function project(mode:1|2){
    const ids=r.ids.filter(id=>active(r,id,mode))
    const pick=<T>(map:Record<number,T>)=>Object.fromEntries(ids.filter(id=>id in map).map(id=>[id,map[id]]))
    return {...r,ids,weapons:{},choices:pick(r.choices),jewels:pick(r.jewels)}
  }
  return {route:project(1),route2:project(2)}
}

export function weaponMastery(id:number){return node(id).parent===50042}
function sharedAsc(id:number){return node(id).branch&&!weaponMastery(id)}
function ascendancy(r:Route){
  return r.ids.filter(sharedAsc).sort((a,b)=>a-b).map(id=>[id,r.choices[id],r.jewels[id]])
}
export function checkTrees(first:Route,second:Route){
  if(first.role!==second.role||first.asc!==second.asc||first.budget!==second.budget||
    Object.keys(first.weapons).length||Object.keys(second.weapons).length||
    JSON.stringify(ascendancy(first))!==JSON.stringify(ascendancy(second)))
    throw Error('两棵独立天赋树须共用职业、升华及预算，且不能再包含分组标记')
}

// Both trees belong to one character. Keep the other tree's ordinary nodes,
// including its own attribute choices and jewel notes.
export function editTree(plan:Trees,mode:1|2,next:Route){
  if(!plan.route2)return {route:next}
  if(Object.keys(next.weapons).length)throw Error('独立天赋树不需要额外的分组标记')
  const other=treeFor(plan,mode===1?2:1)
  const local=other.role===next.role?other.ids.filter(id=>!node(id).branch||
    (weaponMastery(id)&&next.ids.includes(50042))):[]
  const branch=next.ids.filter(sharedAsc)
  function merge<T>(a:Record<number,T>,b:Record<number,T>){
    return Object.fromEntries([...local.filter(id=>id in a).map(id=>[id,a[id]]),
      ...branch.filter(id=>id in b).map(id=>[id,b[id]])])
  }
  const synced=other.role===next.role&&other.asc===next.asc&&other.budget===next.budget&&
    JSON.stringify(ascendancy(other))===JSON.stringify(ascendancy(next))?other:
    readRoute({...next,ids:[...local,...branch],choices:merge(other.choices,next.choices),jewels:merge(other.jewels,next.jewels)})
  return mode===1?{route:next,route2:synced}:{route:synced,route2:next}
}
