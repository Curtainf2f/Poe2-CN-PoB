import {useOption} from './usePreferences'
import {useLayoutEffect,useRef,useState} from 'react'
import {autoSearch,liveBudget,MarketFailure,tradeRequest,type Session,type Progress,type LiveMode} from './tradeAuto'
import {searchModes,searchRounds,type Search,type Scored} from './tradeRounds'
import {discoveryBudget,type Discovery} from './tradeDiscovery'
import {TradeSession} from './TradeSession'
import type {Listing} from './tradeListings'

type Props={league:string,part:string,search?:Search,discovery?:Discovery,error:string,update:(items:Listing[])=>void,
  score:(items:Listing[],probe?:boolean,signal?:AbortSignal)=>Promise<Scored[]>,busy:boolean,setBusy:(state:boolean)=>void,traveling:boolean}
export function AutoTrade({league,part,search,discovery,error,update,score,busy,setBusy,traveling}:Props){
  const [savedMode,setMode]=useOption<LiveMode>('guide','live',discovery?'adaptive':'normal')
  const mode=savedMode==='adaptive'&&!discovery?'normal':savedMode
  const [phase,setPhase]=useState('')
  const [started,setStarted]=useState(0)
  const [ended,setEnded]=useState(0)
  const [history,record]=useState<Progress[]>([])
  const [session,show]=useState<Session>()
  const [editing,edit]=useState(false)
  const [progress,setProgress]=useState<Progress>()
  const [message,report]=useState('')
  const [warning,warn]=useState('')
  const [refresh,reload]=useState(0)
  const current=useRef<AbortController|null>(null)
  const interrupted=useRef(false)
  const rounds=search&&mode!=='adaptive'?searchRounds(search,mode).slice(0,liveBudget[mode]/10):[]
  function failure(e:unknown){
    if(current.current)setPhase('搜索失败')
    if(e instanceof MarketFailure&&e.status===401)show({connected:false,verified:false})
    warn(e instanceof MarketFailure?e.message:'市集请求未完成，请检查本机服务。已取回的候选会保留。')
  }
  useLayoutEffect(()=>{
    const controller=new AbortController()
    setBusy(false)
    if(interrupted.current){
      interrupted.current=false
      setPhase('已停止')
      setEnded(Date.now())
      report('离开市集时已停止搜索，已取回的候选会保留。')
    }
    const check=()=>{
      if(current.current)return
      tradeRequest({action:'status'},controller.signal).then(s=>{
        if(!controller.signal.aborted&&!current.current)show(s)
      }).catch(e=>{if(!controller.signal.aborted&&!current.current)failure(e)})
    }
    check()
    window.addEventListener('focus',check)
    return ()=>{
      window.removeEventListener('focus',check)
      controller.abort()
      if(current.current){
        interrupted.current=true
        current.current.abort()
      }
      current.current=null
    }
  },[refresh,setBusy])
  async function run(){
    if(current.current||!session?.connected||!search)return
    const controller=current.current=new AbortController(),signal=controller.signal
    setStarted(Date.now())
    setEnded(0)
    setPhase('准备筛选条件')
    setBusy(true)
    report('')
    warn('')
    setProgress(undefined)
    record([])
    try{
      let last:Listing[]=[]
      const count=await autoSearch({search,discovery,part,league,mode,signal,
        phase:label=>{if(!signal.aborted)setPhase(label)},
        // Replace previous results only when a response has actually arrived.
        score:(items,probe)=>score(items,probe,signal),update:items=>{last=items;update(items)},progress:p=>{
        setProgress(p)
        record(values=>[...values.filter(v=>v.name!==p.name),p])
        if(p.total!=null)show({connected:true,verified:true})
      }})
      if(count&&!signal.aborted){
        setPhase(search.itemRounds?'计算装备分并排名':'汇总试穿结果并排名')
        await score(last,false,signal)
      }
      if(!signal.aborted){
        if(!count)update([])
        setPhase('搜索完成')
      }
      if(!signal.aborted)report(count?count+' 件候选已排名':'没有可用的挂牌，试试提高预算或放宽筛选。')
    }catch(e){if(!signal.aborted)failure(e)}
    finally{
      if(current.current===controller){
        current.current=null
        setEnded(Date.now())
        setBusy(false)
      }
    }
  }
  function cancel(){
    current.current?.abort()
    setPhase('已停止')
    report('已取回的候选会保留。')
  }
  return <div className="guide autoTrade">
    <div className="guideBar">
      <strong>② 自动搜索市集</strong>
      <select aria-label="搜索范围" value={mode} disabled={busy} onChange={e=>{
        setMode(e.target.value as LiveMode)
        setStarted(0)
        warn('')
        record([])
        setProgress(undefined)
        report('')
      }}>
        {discovery&&<option value="adaptive">自适应 · 最多 {discoveryBudget} 轮 × 30 件</option>}
        {Object.entries(searchModes).map(([key,label])=><option key={key} value={key}>{key==='quick'?label:key==='normal'?'分轮 · 每轮 30 件':'深搜 · 每轮最多 100 件'}</option>)}
      </select>
    </div>
    {session&&<div className="guideBar marketSession">
      <small>{!session.connected?'尚未设置登录会话':session.verified?'市集已连接 · 网页与 MCP 共用':'会话已设置 · 首次搜索时验证'}</small>
      <button disabled={busy||traveling} onClick={()=>edit(true)}>POESESSID 设置</button>
      {editing&&<TradeSession session={session} close={()=>edit(false)} apply={result=>{
        show(result)
        update([])
        edit(false)
        setStarted(0)
        setProgress(undefined)
        record([])
        warn('')
        report(result.connected?'':'已断开并清除本机会话。')
      }}/>}
    </div>}
    {error?<em role="alert">{error}</em>:<>
      {mode==='adaptive'&&<small>市集先筛选并排序，每轮最多取前 30 件。按前三件的词缀收益选择补搜方向。</small>}
      {!!(history.length||rounds.length)&&<div className="guideSteps">
        {mode==='adaptive'?history.map(p=>
          <span key={p.round} title={p.note} aria-current={busy&&progress?.round===p.round?'step':undefined}>
            {p.round} · {p.name} {p.total!=null?'+'+p.added:busy?'…':''}
          </span>):rounds.map((r,i)=>{
            const read=history.filter(p=>p.round===i+1&&p.total!=null)
            return <span key={r.name} aria-current={busy&&progress?.round===i+1?'step':undefined}>
              {r.name}{read.length?' +'+read.reduce((n,p)=>n+p.added,0):''}
            </span>
          })}
      </div>}
    </>}
    <div className="guideBar">
      {busy?<button onClick={cancel}>停止搜索</button>:
        session?<button className="primary" disabled={!search||!!error||!session.connected||traveling} onClick={run}>一键搜索并排名</button>:
        warning?<button onClick={()=>{warn('');reload(n=>n+1)}}>重试连接</button>:<small>正在检查本机服务…</small>}
    </div>
    {busy&&progress?.total==null&&!history.some(p=>p.total!=null)&&<small>等待首批结果，原候选暂时保留。</small>}
    {!busy&&!progress&&!warning&&!message&&<small>{search?.itemRounds?'按装备本身打分，同分优先低价。':'自动排序、分批读取并逐件试穿。'}收到首批结果后替换原候选，不会购买或写入存档。</small>}
    {!!started&&<SearchProgress {...{started,ended,phase,progress,mode,busy}} rounds={mode==='adaptive'?discoveryBudget:rounds.length}/>}
    {message&&<div role="status">{message}</div>}
    {warning&&<em role="alert">{warning}</em>}
  </div>
}

function SearchProgress({started,ended,phase,progress:p,mode,busy,rounds}:{
  started:number,ended:number,phase:string,progress?:Progress,mode:LiveMode,busy:boolean,rounds:number
}){
  const [now,tick]=useState(Date.now)
  useLayoutEffect(()=>{
    if(!busy)return
    const timer=window.setInterval(()=>tick(Date.now()),1000)
    return ()=>window.clearInterval(timer)
  },[busy])
  const seconds=Math.max(0,Math.floor(((ended||now)-started)/1000))
  const target=p?.total==null?undefined:Math.min(p.total,p.limit)
  const reading=busy&&p&&target!=null&&p.read<target
  return <div className="marketProgress">
    <div className="guideBar">
      <strong role="status">{phase}</strong>
      <small>用时 {seconds} 秒</small>
    </div>
    {p&&<div className="guideBar">
      <strong>第 {p.round} / {rounds} 轮 · {p.name}</strong>
      {target!=null&&<small>匹配 {p.total} 件 · 本轮已读 {p.read} / {target} 件</small>}
    </div>}
    {busy&&<progress aria-label="本轮读取进度" max={reading?target:1} value={reading?p.read:undefined}/>}
    {p&&<small>累计读取 {p.readTotal} 件（上限 {liveBudget[mode]}） · 去重后 {p.unique} 件
      {!!p.duplicates&&' · 重复 '+p.duplicates+' 件'}{!!p.skipped&&' · 无效或已下架 '+p.skipped+' 件'}
      {!!p.outside&&' · 超预算或无法折算 '+p.outside+' 件'}</small>}
  </div>
}
