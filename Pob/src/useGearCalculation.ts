import {useEffect,useState} from 'react'
import GearWorker from './gear.worker?worker&inline'
import {calculate,type Job,type Input,type Output} from './gearCalculations'
import {trialLibrary} from './plans'

// One inline worker for the local service, static page and single-file build.
// Keep the queue here so obsolete requests can be skipped before copying data.
let worker:Worker|undefined
let available=typeof Worker!=='undefined'
let queue=Promise.resolve()
function dispatch<K extends Job>(job:K,input:Input<K>){
  return new Promise<Output<K>>((resolve,reject)=>{
    const fallback=()=>{
      worker?.terminate()
      worker=undefined
      available=false
      try{resolve(calculate(job,input))}catch(e){reject(e)}
    }
    if(!available)return fallback()
    try{
      const channel=worker??=new GearWorker()
      channel.onmessage=({data})=>{
        channel.onmessage=channel.onerror=channel.onmessageerror=null
        if(data.failed)reject(Error('试算失败，请检查方案和连招。'))
        else resolve(data.value)
      }
      channel.onerror=channel.onmessageerror=fallback
      channel.postMessage({job,input:job==='tree'?input:{...input,library:trialLibrary(input.library)}})
    }catch{fallback()}
  })
}
export function runCalculation<K extends Job>(job:K,input:Input<K>,signal?:AbortSignal){
  const result=queue.then(()=>{
    signal?.throwIfAborted()
    return dispatch(job,input)
  })
  queue=result.then(()=>{},()=>{})
  return result
}

export function useGearCalculation<K extends Job>(job:K,input:Input<K>,enabled=true){
  const [result,set]=useState<{input:Input<K>,value?:Output<K>,error?:string}>()
  useEffect(()=>{
    if(!enabled||result?.input===input)return
    const controller=new AbortController()
    const {signal}=controller
    runCalculation(job,input,signal).then(value=>{
      if(!signal.aborted)set({input,value})
    }).catch(()=>{if(!signal.aborted)set({input,error:'试算失败，请检查方案和连招。'})})
    return ()=>controller.abort()
  },[job,input,result,enabled])
  return result?.input===input?result:undefined
}

// Planning runs separately so a long search cannot delay gear previews.
// Terminate obsolete searches, including when the user leaves the page.
export function useTreeCalculation(input:Input<'tree'>,valid:boolean){
  type Result={input:typeof input,value?:Output<'tree'>,error?:string}
  const [result,set]=useState<Result>()
  const [paused,pause]=useState<typeof input>()
  const [revision,retry]=useState(0)
  const cancelled=input===paused
  useEffect(()=>{
    if(!valid||cancelled)return
    let active=true,worker:Worker|undefined
    const done=(reply:Omit<Result,'input'>)=>{
      worker?.terminate()
      if(active)set({input,...reply})
    }
    const fallback=()=>{
      if(!active)return
      worker?.terminate()
      try{done({value:calculate('tree',input)})}
      catch(e){done({error:e instanceof Error?e.message:'规划失败，请检查天赋与技能。'})}
    }
    if(typeof Worker==='undefined'){fallback();return}
    const timer=setTimeout(()=>{
      try{
        worker=new GearWorker()
        worker.onmessage=({data})=>done(data.failed?{error:'规划失败，请检查天赋与技能。'}:{value:data.value})
        worker.onerror=worker.onmessageerror=fallback
        worker.postMessage({job:'tree',input})
      }catch{fallback()}
    },120)
    return ()=>{active=false;clearTimeout(timer);worker?.terminate()}
  },[input,valid,cancelled,revision])
  const current=result?.input===input&&valid&&!cancelled?result:undefined
  return {value:current?.value,error:current?.error,cancelled,
    cancel:()=>pause(input),restart:()=>{pause(undefined);set(undefined);retry(n=>n+1)}}
}
