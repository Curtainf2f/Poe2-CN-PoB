import {useLayoutEffect,useRef,useState} from 'react'
import {autoSearch,MarketFailure,tradeRequest,type Session,type Progress,type LiveMode} from './tradeAuto'
import {searchModes,searchRounds,type Search,type Scored} from './tradeRounds'
import {discoveryBudget,type Discovery} from './tradeDiscovery'
import {TradeSession} from './TradeSession'
import type {Listing} from './tradeListings'

type Props={league:string,part:string,search?:Search,discovery?:Discovery,error:string,update:(items:Listing[])=>void,
  score:(items:Listing[],probe?:boolean,signal?:AbortSignal)=>Promise<Scored[]>,busy:boolean,setBusy:(state:boolean)=>void,traveling:boolean}
export function AutoTrade({league,part,search,discovery,error,update,score,busy,setBusy,traveling}:Props){
  const [mode,setMode]=useState<LiveMode>(discovery?'adaptive':'normal')
  const [history,record]=useState<Progress[]>([])
  const [session,show]=useState<Session>()
  const [editing,edit]=useState(false)
  const [progress,setProgress]=useState<Progress>()
  const [message,report]=useState('')
  const [warning,warn]=useState('')
  const [refresh,reload]=useState(0)
  const current=useRef<AbortController|null>(null)
  const rounds=search&&mode!=='adaptive'?searchRounds(search,mode):[]
  function failure(e:unknown){
    if(e instanceof MarketFailure&&e.status===401)show({connected:false,verified:false})
    warn(e instanceof MarketFailure?e.message:'市集请求未完成，请检查本机服务。已取回的候选会保留。')
  }
  useLayoutEffect(()=>{
    const controller=new AbortController()
    setBusy(false)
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
      current.current?.abort()
      current.current=null
    }
  },[refresh,setBusy])
  async function run(){
    if(current.current||!session?.connected||!search)return
    const controller=current.current=new AbortController(),signal=controller.signal
    setBusy(true)
    report('')
    warn('')
    setProgress(undefined)
    record([])
    try{
      let last:Listing[]=[]
      const count=await autoSearch({search,discovery,part,league,mode,signal,
        score:(items,probe)=>score(items,probe,signal),update:items=>{last=items;update(items)},progress:p=>{
        setProgress(p)
        if(mode==='adaptive')record(values=>[...values.slice(0,p.round-1),p])
        if(p.total!=null)show({connected:true,verified:true})
      }})
      if(count&&!signal.aborted)await score(last)
      if(!signal.aborted)report(count?'搜索完成 · '+count+' 件候选已排名':'没有可用的挂牌，试试提高预算或放宽筛选。')
    }catch(e){if(!signal.aborted)failure(e)}
    finally{
      if(current.current===controller){
        current.current=null
        setBusy(false)
      }
    }
  }
  function cancel(){
    current.current?.abort()
    report('已停止，已取回的候选会保留。')
  }
  return <div className="guide autoTrade">
    <div className="guideBar">
      <strong>② 自动搜索市集</strong>
      <select aria-label="搜索范围" value={mode} disabled={busy} onChange={e=>{
        setMode(e.target.value as LiveMode)
        record([])
        setProgress(undefined)
        report('')
      }}>
        {discovery&&<option value="adaptive">自适应 · 最多 {discoveryBudget} 轮 × 30 件</option>}
        {Object.entries(searchModes).map(([key,label])=><option key={key} value={key}>{key==='normal'?'传统 · 每轮 30 件':label}</option>)}
      </select>
    </div>
    {session&&<div className="guideBar marketSession">
      <small>{!session.connected?'尚未设置登录会话':session.verified?'市集已连接 · 网页与 MCP 共用':'会话已设置 · 首次搜索时验证'}</small>
      <button disabled={busy||traveling} onClick={()=>edit(true)}>POESESSID 设置</button>
      {editing&&<TradeSession session={session} close={()=>edit(false)} apply={result=>{
        show(result)
        update([])
        edit(false)
        warn('')
        report(result.connected?'':'已断开并清除本机会话。')
      }}/>}
    </div>}
    {error?<em role="alert">{error}</em>:mode==='adaptive'?<>
      <small>先取样试穿，再逐条移除高分装备的词缀复算，按收益与重复程度选择下一轮条件。前十连续两轮不变时停止。</small>
      {!!history.length&&<div className="guideSteps">{history.map(p=>
        <span key={p.round} title={p.note} aria-current={busy&&progress?.round===p.round?'step':undefined}>
          {p.round} · {p.name} {p.total!=null?'+'+p.added:'…'}
        </span>)}</div>}
    </>:<div className="guideSteps">
      {rounds.map((r,i)=><span key={r.name} aria-current={busy&&progress?.round===i+1?'step':undefined}>{r.name}</span>)}
    </div>}
    <div className="guideBar">
      {busy?<button onClick={cancel}>停止搜索</button>:
        session?<button className="primary" disabled={!search||!!error||!session.connected||traveling} onClick={run}>一键搜索并排名</button>:
        warning?<button onClick={()=>{warn('');reload(n=>n+1)}}>重试连接</button>:<small>正在检查本机服务…</small>}
    </div>
    {!progress&&!warning&&!message&&<small>自动排序、分批读取并逐件试穿。每次搜索用新结果替换原候选，不会购买或写入存档。</small>}
    <div role="status" aria-live="polite">
      {progress&&<small>{progress.name} · {progress.total==null?'查询中…':'匹配 '+progress.total+' 件，已取 '+progress.read+' 件'} · 累计 {progress.unique} 件
        {!!progress.duplicates&&' · 重复 '+progress.duplicates}{!!progress.skipped&&' · 无效或已下架 '+progress.skipped}</small>}
      {message&&<strong>{message}</strong>}
    </div>
    {warning&&<em role="alert">{warning}</em>}
  </div>
}
