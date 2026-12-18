import {counts,node,price,refund,type Mode,type Route} from './passives.ts'

export function inRefundScope(r:Route,id:number,mode:Mode,ascendancy:boolean){
  return !!node(id).branch===ascendancy&&(r.weapons[id]??0)===mode
}

type State={route:Route,removed:number[]}
type Rating={score:number|null,omitted:string[],filled:number,issues:string[]}
export const maxCombinations=512

// Every edge refunds exactly one paid node. The only companions allowed are
// its free child choices. Removing those first makes every preview prefix legal.
export function searchRefunds<T extends Rating>(r:Route,points:number,mode:Mode,ascendancy:boolean,
  keep:number[],evaluate:(route:Route,cost:number)=>T,limit:number,notes:string[],minGrant:number,
  preservesSets?:(after:Route)=>boolean){
  const scope=r.ids.filter(id=>inRefundScope(r,id,mode,ascendancy))
  const locked=new Set(keep)
  for(const id of locked)if(!scope.includes(id))throw Error('保留节点 #'+id+' 未点亮或不属于退点范围')
  const paid=scope.filter(id=>price(node(id))&&!locked.has(id)&&!node(id).specialCost)
  if(scope.some(id=>node(id).specialCost))notes.push('特殊费用节点暂不参与退点。')
  if(mode)notes.push('按本武器组退回的点数计算，普通总占用取两组较大值，可能不变。')
  // Losing an ascendancy grant must not force an extra ordinary refund.
  const moves=new Map<number,{needs:number[],children:number[]}>()
  for(const id of paid){
    const after=refund(r,id)
    const remaining=new Set(after.ids)
    const lost=r.ids.filter(k=>k!==id&&!remaining.has(k))
    // Removing other nodes can never restore a path that is already broken.
    if(lost.some(k=>!scope.includes(k)||locked.has(k)||node(k).specialCost))continue
    if(node(id).grants&&counts(after).granted<minGrant)continue
    if(preservesSets&&!preservesSets(after))continue
    moves.set(id,{needs:lost.filter(k=>price(node(k))),children:lost.filter(k=>node(k).parent===id)})
  }
  let available=Math.min(points,moves.size)
  type Scored=State&{view:T}
  function rank(states:State[],cost:number):Scored[]{
    return states.map(s=>({...s,view:evaluate(s.route,cost)})).sort(({view:a},{view:b})=>
      (b.score??-Infinity)-(a.score??-Infinity)||b.filled-a.filled||
      a.issues.length-b.issues.length||a.omitted.length-b.omitted.length)
  }
  function expand(states:State[],cap:number,prioritize=false){
    const next=new Map<string,State>()
    // In a bounded search try newly exposed nodes and previously high-ranked
    // alternatives before falling back to the order of IDs in the save.
    const known=new Set(prioritize?states.map(s=>s.removed.at(-1)!):[])
    const ids=[...[...moves.keys()].filter(id=>!known.has(id)),...known]
    for(const {route,removed} of states){
      for(const id of ids){
        const {needs,children}=moves.get(id)!
        if(removed.includes(id)||needs.some(k=>!removed.includes(k)))continue
        const order=[...removed,...children,id]
        const key=[...order].sort((a,b)=>a-b).join(',')
        if(next.has(key))continue
        // A previously redundant connection can become essential after a
        // different branch is removed. Recheck the whole tree, including both sets.
        const after=refund(route,id)
        if(after.ids.length!==r.ids.length-order.length||counts(after).granted<minGrant)continue
        if(preservesSets&&!preservesSets(after))continue
        next.set(key,{route:after,removed:order})
        if(next.size>cap)return [...next.values()]
      }
    }
    return [...next.values()]
  }

  let frontier:State[]=[{route:r,removed:[]}]
  let bounded=false,visited=0,width=maxCombinations
  let results:Scored[]=[]
  if(points>available)notes.push('所选范围最多可退 '+available+' 点，无法退回 '+points+' 点。请减少点数或检查保留节点和前置条件。')
  else for(let cost=1;cost<=points;cost++){
    // Enumerate distinct sets, not permutations. If the frontier grows too
    // large, continue from the best partial plans, always scored against r.
    // Keep more final choices without widening every intermediate frontier.
    if(bounded&&cost===points)width=maxCombinations
    let next=expand(frontier,width,bounded)
    visited+=next.length
    if(!bounded&&(next.length>maxCombinations||visited>4096)){
      bounded=true
      // Share a single evaluation budget across the remaining depths.
      width=Math.max(12,Math.floor(maxCombinations/(points-cost+1)))
      if(cost>1)next=expand(rank(frontier,cost-1),width,true)
    }
    if(bounded)next=next.slice(0,width)
    if(!next.length){
      available=cost-1
      notes.push('没有找到恰好退回 '+points+' 点并保留其他分组的路线。请检查保留节点、前置条件和额外普通点数。')
      break
    }
    if(cost===points){
      results=rank(next,cost).filter(s=>s.view.score!=null)
      if(!results.length)notes.push('当前目标无法评分，请检查技能、战斗条件和权重。')
    }else frontier=bounded?rank(next,cost):next
  }
  if(bounded)notes.push('组合较多，已按中间步骤评分限制搜索范围，结果可能不是全局最优。')
  return {available,bounded,compared:results.length,best:results.slice(0,limit)}
}
