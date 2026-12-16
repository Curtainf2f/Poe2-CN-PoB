import {localService} from './runtime'
import {useContext,useEffect,useMemo,useState} from 'react'
import {Scenario} from './BattlePanel'
import {useRating} from './GlobalRating'
import {encode,type Library} from './plans'
import type {Target} from './saveFiles'

let pending=Promise.resolve()
export function AssistantSync({state,target}:{state:Library,target?:Target}){
  const {c,group,choice,combo}=useContext(Scenario)
  const {opts}=useRating()
  const [failure,mark]=useState('')
  const [retry,refresh]=useState(0)
  const library=useMemo(()=>encode(state),[state])
  const skill=group?state.plans[state.active].skills!.groups.indexOf(group)+1:null
  const steps=JSON.stringify(combo)
  useEffect(()=>{
    if(!localService)return
    let active=true
    function sync(){
      if(document.hidden)return
      pending=pending.then(async()=>{
        if(!active)return
        const file=target?.kind==='file'?target.name:null
        const original=file?Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',
          new TextEncoder().encode(target!.original))),b=>b.toString(16).padStart(2,'0')).join(''):null
        const post=(weights:Partial<typeof opts>)=>fetch('/api/context',{method:'POST',headers:{'Content-Type':'application/json'},
          body:JSON.stringify({library,file,original,conditions:c,weights,skill,part:choice+1,combo:JSON.parse(steps)}),
          signal:AbortSignal.timeout(10000)})
        let response=await post(opts)
        // Older tray services only accept scalar preferences. The identical
        // affix map is already present in the encoded library.
        if(active&&response.status===400&&state.weights?.affixWeights===opts.affixWeights){
          const {affixWeights,...scalar}=opts
          response=await post(scalar)
        }
        if(active)mark(response.ok?'':response.status===413?'草稿超过同步大小限制':
          response.status===400?'服务未接受配置，请在托盘重启服务':'服务返回 HTTP '+response.status)
      }).catch(()=>{if(active)mark('请检查本机服务是否运行')})
    }
    const timer=setTimeout(sync,250)
    document.addEventListener('visibilitychange',sync)
    return ()=>{active=false;clearTimeout(timer);document.removeEventListener('visibilitychange',sync)}
  },[library,target,c,opts,skill,choice,steps,retry,state.weights])
  return failure?<small role="alert">助手配置同步失败，MCP 可能读到旧配置。{failure}。<button onClick={()=>refresh(n=>n+1)}>重试同步</button></small>:null
}
