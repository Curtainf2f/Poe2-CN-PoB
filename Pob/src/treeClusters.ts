import {node,type paths} from './passives.ts'

export const clusterDefaults={horizon:30,spacing:7}
const maxAverage=8, maxTargets=5
export const maxTrials=128
const minShare=0.1
export type ClusterSort='notables'|'perPoint'|'total'
export type Cluster={
  milestones:{id:number,step:number,gain:number}[]
  efficiency:number
}
type MapFromTree=ReturnType<typeof paths>
type Proposal={path:number[],targets:number[],estimate:number}
type Settings={horizon:number,spacing:number,limit:number,sort:ClusterSort,core?:number,preferCore?:boolean,disjoint?:boolean}

// Measure proximity in the unallocated graph. Two distant branches must not
// become neighbours just because both can be reached from the current build.
function neighbours(start:number,map:MapFromTree,values:Map<number,number>,spacing:number){
  const seen=new Set([start]),queue=[[start]],links:number[][]=[]
  for(const path of queue){
    if(path.length>spacing)continue
    for(const id of node(path.at(-1)!).links){
      if(seen.has(id)||!map.distance.get(id))continue
      seen.add(id)
      const next=[...path,id]
      if(values.has(id))links.push(next)
      else queue.push(next)
    }
  }
  return links
}

export function searchClusters(map:MapFromTree,{horizon,spacing,limit,sort,disjoint,core,preferCore}:Settings,
  benefit:(id:number)=>number|null,score:(path:number[])=>number|null){
  let scanned=0
  const values=new Map<number,number>()
  for(const [id,cost] of map.distance){
    if(!cost||cost>horizon||node(id).kind!=='notable')continue
    scanned++
    const value=benefit(id)
    if(id===core||value!=null&&value>0)values.set(id,value??0)
  }
  const nearby=new Map<number,number[][]>()
  for(const id of values.keys()){
    const links=neighbours(id,map,values,spacing)
    if(links.length)nearby.set(id,links)
  }

  // Try every useful starting point, including distant ones. Keep the two
  // strongest extensions per seed at each depth, even if the first pair is
  // too expensive. A third or fourth target can amortise the initial travel.
  const proposals=new Map<string,Proposal>()
  const priority=(p:Proposal)=>sort==='total'?p.estimate:p.estimate/p.path.length
  const priorityCore=(targets:number[])=>core!=null&&targets.includes(core)?1:0
  const byEstimate=(a:Proposal,b:Proposal)=>priorityCore(b.targets)-priorityCore(a.targets)||priority(b)-priority(a)||a.path.length-b.path.length
  function consider(pool:Map<string,Proposal>,p:Proposal){
    const key=[...p.targets].sort((a,b)=>a-b).join(',')
    const old=pool.get(key)
    if(!old||p.path.length<old.path.length)pool.set(key,p)
  }
  for(const id of nearby.keys()){
    let frontier:Proposal[]=[{path:map.to(id),targets:[id],estimate:values.get(id)!}]
    for(let depth=2;depth<=maxTargets&&frontier.length;depth++){
      const next=new Map<string,Proposal>()
      for(const {path,targets,estimate} of frontier){
        for(const from of targets){
          for(const link of nearby.get(from)??[]){
            const to=link.at(-1)!
            if(path.includes(to))continue
            // Reuse paid junctions. Only append the unpaid branch in order.
            let cut=link.length-1
            while(!path.includes(link[cut]))cut--
            const tail=link.slice(cut+1)
            if(path.length+tail.length>horizon)continue
            consider(next,{path:[...path,...tail],targets:[...targets,to],estimate:estimate+values.get(to)!})
          }
        }
      }
      frontier=[...next.values()].sort(byEstimate).slice(0,2)
      for(const p of frontier)if((core==null||preferCore||priorityCore(p.targets))&&p.path.length<=maxAverage*depth)consider(proposals,p)
    }
  }

  // Screen on isolated effects only to limit expensive combat simulations.
  // Give distinct areas a first pass so one dense group cannot fill the cap.
  const covered=new Set<number>(),first:Proposal[]=[],rest:Proposal[]=[]
  for(const p of [...proposals.values()].sort(byEstimate)){
    if(p.targets.every(id=>covered.has(id)))rest.push(p)
    else{
      first.push(p)
      for(const id of p.targets)covered.add(id)
    }
  }
  const trials=[...first,...rest].sort((a,b)=>priorityCore(b.targets)-priorityCore(a.targets)).slice(0,maxTrials)
  const scores=new Map<string,number|null>()
  function at(path:number[],length:number){
    if(!length)return 0
    const prefix=path.slice(0,length),key=prefix.join(',')
    if(!scores.has(key))scores.set(key,score(prefix))
    return scores.get(key)!
  }
  const ranked:{path:number[],cluster:Cluster,total:number,rank:number}[]=[]
  for(const {path,targets} of trials){
    const milestones:Cluster['milestones']=[]
    for(const id of targets){
      const step=path.indexOf(id)+1
      const before=at(path,step-1),after=at(path,step)
      if(before==null||after==null||id!==core&&after<=before)break
      milestones.push({id,step,gain:after-before})
    }
    if(milestones.length!==targets.length)continue
    // A negligible second effect must not qualify a lone, powerful target.
    const strongest=Math.max(...milestones.map(m=>m.gain))
    if(milestones.some(m=>m.id!==core&&m.gain<strongest*minShare))continue
    const total=at(path,path.length)
    if(total==null||total<=0)continue
    const efficiency=milestones.reduce((sum,m)=>sum+m.gain,0)/path.length
    const rank=sort==='notables'?efficiency:sort==='total'?total:total/path.length
    ranked.push({path,cluster:{milestones,efficiency},total,rank})
  }
  ranked.sort((a,b)=>Number(core!=null&&b.path.includes(core))-Number(core!=null&&a.path.includes(core))||b.rank-a.rank||b.total-a.total||a.path.length-b.path.length)
  const selected=new Set<number>()
  // consider() already deduplicates the full set of targets. Different
  // combinations can share a strong node unless explicitly filtered out.
  const eligible=disjoint?ranked.filter(({cluster:{milestones}})=>{
    if(milestones.some(m=>selected.has(m.id)))return false
    for(const m of milestones)selected.add(m.id)
    return true
  }):ranked
  return {best:eligible.slice(0,limit),search:{eligible:eligible.length,scanned,positive:[...values.values()].filter(v=>v>0).length,linked:nearby.size,horizon,spacing,maxAverage,minShare,
    bounded:true,compared:trials.length}}
}
