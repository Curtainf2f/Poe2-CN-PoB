import type {TreeCandidate} from './treePlanning.ts'
import {active,node,sharedOnly,tree,type Mode,type Route} from './passives.ts'

export const rankLabels={branch:'支路每点',crossing:'两侧连通',single:'单点价值',perPoint:'铺路效率'}
export type RankMetric=keyof typeof rankLabels

// Multi-source BFS. The first element is the entry on the attribute network,
// kept for drawing but excluded from the cost. Preserve equally short paths.
function shortest(starts:number[],neighbors:(id:number)=>number[]){
  const paths=new Map(starts.map(id=>[id,[[id]]]))
  for(const [id,ways] of paths){
    for(const k of neighbors(id)){
      const known=paths.get(k)
      if(known&&known[0].length!==ways[0].length+1)continue
      const next=ways.map(path=>[...path,k])
      if(known)known.push(...next)
      else paths.set(k,next)
    }
  }
  return paths
}

export type Crossing={path:number[],spur:number[],bypass:number[]|undefined}
export function branchPaths(route:Route,mode:Mode,weapon=!!mode,blocked?:(id:number)=>boolean){
  const allowed=new Set([...tree.values()].filter(n=>!n.branch&&n.kind!=='start'&&!n.parent&&!n.specialCost&&
    !(weapon&&sharedOnly(n))&&!blocked?.(n.id)&&active(route,n.id,mode)&&(!n.variant||route.choices[n.variant[0]]===n.variant[1])).map(n=>n.id))
  const road=(id:number)=>node(id).kind==='attribute'
  const links=(id:number)=>node(id).links.filter(k=>allowed.has(k))
  const entries=[...allowed].filter(road)
  const paths=shortest(entries,links)
  const crossings=new Map<number,Crossing>()
  // Only travel through a local branch, stopping at the first other trunk.
  // A side pickup must be closer to the crossing than to a trunk on its own.
  for(const a of entries){
    const ways=shortest([a],id=>id===a?links(a).filter(k=>!road(k)):road(id)?[]:links(id))
    const trunk=new Map<number,number[]>([[a,[a]]])
    for(const [id,path] of trunk)for(const k of links(id)){
      if(road(k)&&!trunk.has(k))trunk.set(k,[...path,k])
    }
    for(const [b,alternatives] of ways){
      if(b<=a||!road(b))continue
      for(const path of alternatives){
        const nearby=shortest(path.slice(1,-1),id=>links(id).filter(k=>!road(k)))
        for(const [id,[spur]] of nearby){
          if(!['notable','key'].includes(node(id).kind)||spur.length>=paths.get(id)![0].length)continue
          const prev=crossings.get(id)
          if(prev&&(prev.spur.length<spur.length||prev.spur.length===spur.length&&prev.path.length<=path.length))continue
          crossings.set(id,{path,spur,bypass:trunk.get(b)})
        }
      }
    }
  }
  return {paths,crossings}
}

type Value={score:number|null,output:number|null,defence:number|null,travel:number|null,omitted:string[],issues:string[]}
export type SingleValue=Value&{state:'allocated'|'available'|'locked',effects:string[]}
export type BranchValue=Value&{entry:number,ids:number[],perPoint:number|null}
export type CrossingValue=Crossing&BranchValue&{
  bypassScore:number|null,vsBypass:number|null,pickupScore:number|null
}
type Ranked={id:number,cost:number,single?:SingleValue,branch?:BranchValue,crossing?:CrossingValue,full:{perPoint:number|null}}
function rankScore(v:Ranked,metric:RankMetric){
  if(metric==='branch'||metric==='crossing')return v[metric]?.perPoint??null
  return metric==='single'?v.single?.score??null:v.full.perPoint
}
export function compareRanks(a:Ranked,b:Ranked,metric:RankMetric){
  const score=(v:Ranked)=>rankScore(v,metric)??-Infinity
  const cost=(v:Ranked)=>metric==='branch'||metric==='crossing'?v[metric]?.ids.length??Infinity:v.single?.state==='locked'?Infinity:v.cost
  return score(b)-score(a)||cost(a)-cost(b)||a.id-b.id
}

export type RankMark={
  position:number,rank:number,color:string,heat:number,locked:boolean,
  value:number|null,efficiency:number|null,omitted:boolean,branch?:BranchValue,crossing?:CrossingValue
}

// Rank only positive results on the red scale. Otherwise a build with many
// irrelevant or unsupported nodes could show a large, misleading red region.
export function rankMarks(sorted:TreeCandidate[],metric:RankMetric){
  const score=(v:TreeCandidate)=>rankScore(v,metric)
  const positive=sorted.filter(v=>(score(v)??0)>0).length
  const marks=new Map<number,RankMark>()
  let rank=1
  for(const [i,v] of sorted.entries()){
    const value=score(v)
    if(i&&value!==score(sorted[i-1]))rank=i+1
    const t=Math.sqrt(Math.min(1,(rank-1)/Math.max(1,positive-1)))
    const color=value==null?'#677482':value<0?'#73b9f4':value===0?'#83909c':
      'rgb('+[220+35*t,40+191*t,70+165*t].map(Math.round).join(',')+')'
    const locked=v.single?.state==='locked'
    const heat=!locked&&value!=null&&value>0?Math.max(0,1-(rank-1)/(positive*.2)):0
    const view=metric==='perPoint'?v.full:v[metric]
    marks.set(v.id,{rank,position:i+1,color,heat,locked,value,efficiency:v.full.perPoint,
      branch:v.branch,crossing:v.crossing,omitted:!!view?.omitted.length})
  }
  return marks
}
