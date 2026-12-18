import {createContext,useContext,useEffect,useMemo,useState,type ReactNode} from 'react'
import {Scenario} from './BattlePanel'
import {useRating} from './GlobalRating'
import {round} from './character'
import type {Library} from './plans'
import {nodeScorer} from './treePlanning'

type Scorer=ReturnType<typeof nodeScorer>
const Scores=createContext<{score:Scorer,attr:number,picked?:number,option?:number}|null>(null)

// Yield between batches so opening a long list doesn't block map interaction.
const pending=new Set<()=>void>()
function flush(){
  const end=performance.now()+8
  for(const calculate of pending){
    pending.delete(calculate)
    calculate()
    if(performance.now()>=end)break
  }
  if(pending.size)setTimeout(flush,0)
}

export function NodeScores({library,attr,picked,option,children,shared}:{
  library:Library,attr:number,picked?:number,option?:number,children:ReactNode,shared:boolean
}){
  const {c,group,choice,combo}=useContext(Scenario)
  const {opts}=useRating()
  const score=useMemo(()=>{
    let calculate:Scorer|undefined
    return (id:number,attr?:number,option?:number)=>
      (calculate??=nodeScorer(library,c,opts,group,choice,combo,shared))(id,attr,option)
  },[library,c,opts,group,choice,combo,shared])
  return <Scores.Provider value={{score,attr,picked,option}}>{children}</Scores.Provider>
}

function delta(value:number|null){
  return value==null?'无法评分':(round(value)>0?'+':'')+round(value)+'%'
}

export function NodeScore({id,compact=false,detail=false}:{id:number,compact?:boolean,detail?:boolean}){
  const context=useContext(Scores),score=context?.score,attr=context?.attr
  const option=context?.picked===id?context.option:undefined
  const calculate=useMemo(()=>score?()=>score(id,attr,option):null,[score,id,attr,option])
  const [result,set]=useState<{calculate:typeof calculate,value:ReturnType<Scorer>|null}>()
  useEffect(()=>{
    if(!calculate)return
    const run=()=>{
      try{set({calculate,value:calculate()})}
      catch{set({calculate,value:null})}
    }
    if(!compact){run();return}
    if(!pending.size)setTimeout(flush,0)
    pending.add(run)
    return ()=>{pending.delete(run)}
  },[calculate,compact])
  if(!calculate)return null
  if(result?.calculate!==calculate)return <small>正在试算评分…</small>
  if(!result.value)return <small>无法试算评分</small>
  const {single,total,count,removing}=result.value
  const partial=single.missing||total?.missing
  const action=removing?'退回':'点亮',related=removing?'依赖':'前置'
  if(compact)return <small className="nodeScore">{action}单点 {delta(single.score)} · 含{related} {total?delta(total.score):'未解锁'}{partial?' *':''}{single.omitted.length?' · 有未计入效果':''}</small>
  return <div className="nodeScore">
    <b>{action}后综合评分变化</b>
    <div>仅本节点 <b>{delta(single.score)}</b></div>
    {single.omitted.map((line,i)=><small key={i}>当前场景未计入 · {line}</small>)}
    <div>{total?'本节点 + '+(count-1)+' 个'+related+'节点':'完整路线'} <b>{total?delta(total.score):'未解锁'}</b></div>
    {detail&&count>1&&<small>{removing?'单点试算保留其他节点的效果，实际退回以合计为准。':'单点试算只计本节点效果，合计包含当前路线尚未点亮的前置节点。'}</small>}
    {partial&&<small>部分指标无法计算，仅按可用权重评分。</small>}
    {detail&&total?.issues.map(issue=><small key={issue} className="loss">{issue}</small>)}
  </div>
}
