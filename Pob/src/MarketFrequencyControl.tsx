import {useEffect,useRef,useState} from 'react'
import {frequencies,type Frequency} from './marketFrequency'
import {localService} from './runtime'
import {MarketFailure,tradeRequest,type Session} from './tradeAuto'

// Status is read from the local service only. A tab never pushes its old
// setting when it gains focus, when a plan changes or when a save is opened.
export function MarketFrequency(){
  const [state,show]=useState<Session>()
  const [failure,warn]=useState('')
  const [saving,setSaving]=useState(false)
  const pending=useRef<AbortController|null>(null)
  async function sync(mode?:Frequency){
    if(!mode&&pending.current)return
    pending.current?.abort()
    const c=new AbortController()
    pending.current=c
    if(mode)setSaving(true)
    try{
      const result=await tradeRequest(mode?{action:'frequency',mode}:{action:'status'},c.signal)
      if(!result.traffic||!Object.hasOwn(frequencies,result.traffic.mode))throw Error()
      if(c.signal.aborted)return
      show(result)
      warn('')
    }catch(e){
      if(!c.signal.aborted)warn(e instanceof MarketFailure?e.message:'请检查本机市集服务版本或连接')
    }finally{
      if(pending.current===c){pending.current=null;setSaving(false)}
    }
  }
  useEffect(()=>{
    if(!localService||!window.fetch)return
    const refresh=()=>{if(document.visibilityState!=='hidden')void sync()}
    void sync()
    const timer=window.setInterval(refresh,4000)
    window.addEventListener('focus',refresh)
    document.addEventListener('visibilitychange',refresh)
    return ()=>{
      window.removeEventListener('focus',refresh)
      document.removeEventListener('visibilitychange',refresh)
      window.clearInterval(timer)
      pending.current?.abort()
      pending.current=null
    }
  },[])
  if(!localService)return null
  const t=state?.traffic
  const status=failure?'':t?.mode==='paused'?'仅使用缓存':state?.retryAfter?'冷却 '+state.retryAfter+' 秒':
    t?.queued?'等待 '+t.queued+' 项':t?.active?'查询中':t?.wait?'间隔 '+t.wait+' 秒':''
  return <div className="marketFrequency">
    <label title="本机所有标签页、助手和后台查价共享。每次搜索、读取详情、传送分别计时，市集限制更严时自动延长。">
      <span className="frequencyCaption">
        市集频率
        <small role="status" title={status}>{status}</small>
      </span>
      <select aria-label="全局市集频率" value={t?.mode??''} disabled={!t||saving} onChange={e=>void sync(e.target.value as Frequency)}>
        {!t&&<option value="">读取中</option>}
        {Object.entries(frequencies).map(([key,{label,ms}])=>
          <option key={key} value={key}>{label}{ms?' · ≥'+ms/1000+' 秒':''}</option>)}
      </select>
    </label>
    {failure&&<small className="loss" role="alert">{failure}</small>}
  </div>
}
