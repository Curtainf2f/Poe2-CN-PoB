import {useContext,useEffect,useMemo,useState} from 'react'
import {Scenario} from './BattlePanel'
import {useRating} from './GlobalRating'
import {encode,type Library} from './plans'
import type {Target} from './saveFiles'

let pending=Promise.resolve()
export function AssistantSync({state,target}:{state:Library,target?:Target}){
  const {c,group,choice,combo}=useContext(Scenario)
  const {opts}=useRating()
  const [failed,mark]=useState(false)
  const library=useMemo(()=>encode(state),[state])
  const skill=group?state.plans[state.active].skills!.groups.indexOf(group)+1:null
  const steps=JSON.stringify(combo)
  useEffect(()=>{
    if(location.hostname!=='127.0.0.1'||location.protocol!=='http:')return
    let active=true
    function sync(){
      if(document.hidden)return
      pending=pending.then(async()=>{
        if(!active)return
        const file=target?.kind==='file'?target.name:null
        const original=file?Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',
          new TextEncoder().encode(target!.original))),b=>b.toString(16).padStart(2,'0')).join(''):null
        const response=await fetch('/api/context',{method:'POST',headers:{'Content-Type':'application/json'},
          body:JSON.stringify({library,file,original,conditions:c,weights:opts,skill,part:choice+1,combo:JSON.parse(steps)}),
          signal:AbortSignal.timeout(10000)})
        if(active)mark(!response.ok)
      }).catch(()=>{if(active)mark(true)})
    }
    const timer=setTimeout(sync,250)
    document.addEventListener('visibilitychange',sync)
    return ()=>{active=false;clearTimeout(timer);document.removeEventListener('visibilitychange',sync)}
  },[library,target,c,opts,skill,choice,steps])
  return failed?<small role="alert">助手配置同步失败，MCP 可能读到旧配置。</small>:null
}
